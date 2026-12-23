// Wie mag erin: de beslistabel, foute pogingen en de weigerteksten. Bij twijfel weigeren.
import { createHash } from 'node:crypto';
import { domeinToegestaan, domeinVan, hashVan, normaalEmail } from './codes.mjs';
import { ipSleutel, klantIp, maakIpLijst, normaalIp, THUISREEKSEN } from './netwerk.mjs';
import { kort, schoneNaam } from './nieuws.mjs';

const KWARTIER = 15 * 60 * 1000;
const KENMERK = /^[A-Za-z0-9_-]{16,64}$/;

export function toegangTekst({ domeinen, codeVerplicht }) {
  const geen = !domeinen.alle && !domeinen.lijst.length;
  if (geen || (domeinen.alle && codeVerplicht)) return 'Alleen met uitnodigingscode';
  if (domeinen.alle) return 'Iedereen die de hub kan bereiken';
  return codeVerplicht ? 'E-maildomein en uitnodigingscode' : 'E-maildomein';
}

export function netwerkTekst({ ipLijst, bereik }) {
  if (ipLijst) return 'Vaste lijst van IP-adressen';
  return bereik === 'openbaar' ? 'Geen beperking op IP-adres' : 'Alleen eigen netwerk';
}

// Vol = de oudste eruit, zodat het geheugen niet kan vollopen.
function bewaar(map, sleutel, waarde, max) {
  if (!map.has(sleutel) && map.size >= max) map.delete(map.keys().next().value);
  map.set(sleutel, waarde);
}

function computerNaam(kop) {
  try {
    const naam = decodeURIComponent(kop ?? '');
    return [...naam].length <= 60 ? schoneNaam(naam) || 'onbekend' : 'onbekend';
  } catch {
    return 'onbekend';
  }
}

const dagVan = (tijd) => {
  const d = new Date(tijd);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((deel) => String(deel).padStart(2, '0')).join('-');
};

export function maakToegang({ instellingen, db, codes, klok, log, codeOpdracht }) {
  const { adres, proxies, domeinen, codeVerplicht, bereik } = instellingen;
  // Een hub voor het eigen netwerk blijft dicht, ook als de router een poort doorzet.
  const ipLijst = instellingen.ipLijst ?? (bereik === 'openbaar' ? null : maakIpLijst(THUISREEKSEN));
  const fouten = new Map();
  const goed = new Map();
  const gemeld = new Map();

  function venster(sleutel) {
    const v = fouten.get(sleutel);
    if (v && klok() - v.sinds >= KWARTIER) {
      fouten.delete(sleutel);
      return undefined;
    }
    return v;
  }

  function telFout(sleutel, hash) {
    let v = venster(sleutel);
    if (!v) {
      v = { sinds: klok(), hashes: new Set() };
      bewaar(fouten, sleutel, v, 10_000);
    }
    v.hashes.add(hash);
  }

  const nee = (reden, extra) => ({ ok: false, reden, ...extra });

  function metCode(code, { sleutel, email, opgegeven, computerId, naam }) {
    const hash = hashVan(code).toString('hex');
    const paar = `${sleutel} ${hash}`;
    if ((venster(sleutel)?.hashes.size ?? 0) >= 10 && !goed.has(paar)) return nee('te_veel_pogingen');
    const rij = codes.zoek(code);
    if (!rij) {
      telFout(sleutel, hash);
      return nee('code_fout');
    }
    if (rij.ingetrokken_op !== null) return nee('code_ingetrokken');
    if (rij.computer_id === null && klok() >= rij.verloopt_op) return nee('code_verlopen');
    if (rij.computer_id !== null && rij.computer_id !== computerId) return nee('code_andere_computer');
    if (opgegeven && email !== rij.email) return nee('code_ander_adres');
    if (!domeinToegestaan(domeinen, rij.email)) return nee('domein', { domein: domeinVan(rij.email) });
    if (rij.computer_id === null && !codes.koppel(rij.id, computerId, naam)) return nee('code_andere_computer');
    codes.gebruikt(rij.id);
    bewaar(goed, paar, true, 10_000);
    return { ok: true, email: rij.email, computerId, computerNaam: naam };
  }

  function zonderCode({ email, computerId, naam }) {
    const geenDomeinen = !domeinen.alle && !domeinen.lijst.length;
    if (!email) return nee(geenDomeinen ? 'code_nodig' : 'email');
    if (!domeinToegestaan(domeinen, email)) return nee('domein', { domein: domeinVan(email) });
    // Wie ooit een code kreeg, komt er nooit meer op alleen een e-mailadres in.
    if (codeVerplicht || codes.ooitVoor(email)) return nee('code_nodig');
    return { ok: true, email, computerId, computerNaam: naam };
  }

  const teksten = {
    proxy: () => `deze hub werkt alleen via ${adres}.`,
    ip_onbekend: () => 'je IP-adres is niet vast te stellen. De beheerder moet de proxy nakijken.',
    ip: () => 'je IP-adres mag niet in deze hub.',
    computer: () => 'de plugin stuurt geen goed computerkenmerk mee. Kijk of node is geïnstalleerd en werk de plugin bij.',
    te_veel_pogingen: () => 'er waren te veel foute codes vanaf je netwerk. Probeer het over 15 minuten opnieuw.',
    code_fout: () => 'je uitnodigingscode klopt niet. Vraag de beheerder om een nieuwe.',
    code_ingetrokken: () => 'je uitnodigingscode is ingetrokken. Vraag de beheerder om een nieuwe.',
    code_verlopen: () => 'je uitnodigingscode is verlopen. Vraag de beheerder om een nieuwe.',
    code_andere_computer: () => 'je uitnodigingscode hoort bij een andere computer. Vraag de beheerder om een nieuwe.',
    code_ander_adres: () => 'je uitnodigingscode hoort bij een ander e-mailadres dan je account.',
    email: () => 'je e-mailadres ontbreekt of klopt niet.',
    domein: ({ domein }) => `het e-maildomein "${domein}" mag niet in deze hub. Vraag de beheerder om toegang.`,
    code_nodig: () => `je hebt een uitnodigingscode nodig. Vraag die aan de beheerder en vul hem zelf in, in een eigen terminal:\n${codeOpdracht}\nBegin daarna een nieuwe sessie. Zet de code nooit in dit gesprek.`,
  };

  return {
    // Regel 1 tot en met 3, voor elk verzoek. teller = het adres waarop we pogingen tellen.
    ipVan(req) {
      const remote = normaalIp(req.socket.remoteAddress);
      const ip = klantIp({ remote, xff: req.headers['x-forwarded-for'], proxies });
      let reden = null;
      if (proxies && !proxies.bevat(remote)) reden = 'proxy';
      else if (ipLijst && !ip) reden = 'ip_onbekend';
      else if (ipLijst && !ipLijst.bevat(ip)) reden = 'ip';
      return { ip, teller: ip ?? remote, reden };
    },

    keur(bron, koppen) {
      if (bron.reden) return nee(bron.reden);
      const computerId = koppen['x-lobby-computer-id'] ?? '';
      if (!KENMERK.test(computerId)) return nee('computer');
      const naam = computerNaam(koppen['x-lobby-computer']);
      const code = (koppen['x-lobby-code'] ?? '').trim();
      const opgegeven = (koppen['x-lobby-email'] ?? '').trim();
      const email = normaalEmail(opgegeven);
      if (!code) return zonderCode({ email, computerId, naam });
      return metCode(code, { sleutel: ipSleutel(bron.teller), email, opgegeven, computerId, naam });
    },

    weigertekst(weigering) {
      return `Geweigerd door de lobby-hub: ${teksten[weigering.reden](weigering)} Inloggen of autoriseren in je AI-programma (zoals via /mcp) helpt niet.`;
    },

    // Dezelfde fout bij elk bericht telt één keer per dag.
    tel({ reden }, bron, koppen) {
      const opgegeven = (koppen['x-lobby-email'] ?? '').trim().toLowerCase();
      const dag = dagVan(klok());
      db.prepare('DELETE FROM weigeringen WHERE dag <> ?').run(dag);
      if (db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dag).n >= 10_000) return;
      const sleutel = createHash('sha256').update(JSON.stringify([ipSleutel(bron.teller), reden, opgegeven])).digest('hex');
      if (!db.prepare('INSERT OR IGNORE INTO weigeringen (dag, sleutel) VALUES (?, ?)').run(dag, sleutel).changes) return;
      const email = normaalEmail(opgegeven);
      const domein = email ? kort(domeinVan(email), 100) : '-';
      log(`${new Date(klok()).toISOString()} geweigerd: ${reden}, IP ${bron.ip ?? 'onbekend'}, domein ${domein}`);
    },

    geweigerdVandaag() {
      return db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dagVan(klok())).n;
    },

    // De hook draait bij elk bericht. Eén melding per 12 uur is genoeg.
    eersteMelding(bron, sessie, reden) {
      const sleutel = JSON.stringify([ipSleutel(bron.teller), sessie.slice(0, 100), reden]);
      const vorige = gemeld.get(sleutel);
      if (vorige !== undefined && klok() - vorige < 12 * 60 * 60 * 1000) return false;
      gemeld.delete(sleutel);
      bewaar(gemeld, sleutel, klok(), 5000);
      return true;
    },
  };
}
