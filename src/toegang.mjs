// Wie mag erin: netwerk en sleutel, de rem op raden en de weigerteksten. Bij twijfel weigeren.
import { createHash } from 'node:crypto';
import { ipSleutel, klantIp, maakIpLijst, normaalIp, THUISREEKSEN } from './netwerk.mjs';

const KWARTIER = 15 * 60 * 1000;

export const startTekst = ({ domeinen }) => (domeinen.length ? 'Alleen met een e-mailadres van een vast domein' : 'Iedereen die hier kan komen');

export function netwerkTekst({ ipLijst, bereik }) {
  if (ipLijst) return 'Vaste lijst van IP-adressen';
  return bereik === 'openbaar' ? 'Geen beperking op IP-adres' : 'Alleen eigen netwerk';
}

// Vol = de oudste eruit, zodat het geheugen niet kan vollopen.
function bewaar(map, sleutel, waarde, max) {
  if (!map.has(sleutel) && map.size >= max) map.delete(map.keys().next().value);
  map.set(sleutel, waarde);
}

const vingerafdruk = (tekst) => createHash('sha256').update(tekst).digest('hex');

const dagVan = (tijd) => {
  const d = new Date(tijd);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((deel) => String(deel).padStart(2, '0')).join('-');
};

export function maakToegang({ instellingen, db, sleutels, klok, log }) {
  const { adres, proxies, bereik } = instellingen;
  // Een hub voor het eigen netwerk blijft dicht, ook als de router een poort doorzet.
  const ipLijst = instellingen.ipLijst ?? (bereik === 'openbaar' ? null : maakIpLijst(THUISREEKSEN));
  const fouten = new Map();
  const perAdres = new Map();
  let proxyGemeld = false;

  function venster(teller) {
    const sleutel = ipSleutel(teller);
    const v = fouten.get(sleutel);
    if (v && klok() - v.sinds >= KWARTIER) {
      fouten.delete(sleutel);
      return undefined;
    }
    return v;
  }

  // Elke foute code of sleutel telt één keer, hoe vaak hij ook terugkomt.
  function telFout({ teller }, waarde) {
    let v = venster(teller);
    if (!v) {
      v = { sinds: klok(), gezien: new Set() };
      bewaar(fouten, ipSleutel(teller), v, 10_000);
    }
    v.gezien.add(vingerafdruk(waarde));
  }

  const teksten = {
    proxy: `Deze hub werkt alleen via ${adres}.`,
    ip_onbekend: 'Deze lobby werkt alleen vanaf bepaalde netwerken, en kan niet zien op welk netwerk jij zit. Dat ligt niet aan jou. Meld het aan degene die de lobby-server beheert: de proxy geeft geen IP-adres door.',
    ip: 'Deze lobby werkt alleen vanaf bepaalde netwerken, zoals dat van je werk. Jij zit nu op een ander netwerk. Verbind met dat netwerk of met de VPN en probeer het opnieuw.',
    sleutel: 'Deze computer heeft geen toegang meer. Vraag om een nieuwe link en plak die achter /lobby.',
  };

  return {
    // Voor elk verzoek. teller = het adres waarop we pogingen tellen.
    ipVan(req) {
      const remote = normaalIp(req.socket.remoteAddress);
      const ip = klantIp({ remote, xff: req.headers['x-forwarded-for'], proxies });
      if (!ip && !proxyGemeld && proxies?.bevat(remote)) {
        proxyGemeld = true;
        log('Let op: de proxy stuurt geen bruikbare X-Forwarded-For. Alle bezoekers tellen nu als één adres.');
      }
      let reden = null;
      if (proxies && !proxies.bevat(remote)) reden = 'proxy';
      else if (ipLijst && !ip) reden = 'ip_onbekend';
      else if (ipLijst && !ipLijst.bevat(ip)) reden = 'ip';
      return { ip, teller: ip ?? remote, reden };
    },

    // Wie je bent, komt alleen uit de sleutel. Een foute telt mee bij het raden, maar een goede gaat altijd door.
    keur(bron, koppen) {
      if (bron.reden) return { ok: false, reden: bron.reden };
      const kop = koppen['x-lobby-sleutel'] ?? '';
      const houder = sleutels.zoek(kop);
      if (houder) return { ok: true, email: houder.wie, computerId: houder.id, computerNaam: '', host: houder.host };
      if (kop) telFout(bron, kop);
      return { ok: false, reden: 'sleutel' };
    },

    // Na 10 foute codes of sleutels in een kwartier neemt de hub van dit adres geen code meer aan.
    geraden: ({ teller }) => (venster(teller)?.gezien.size ?? 0) >= 10,
    telFout,

    weigertekst: (reden) => teksten[reden],

    // Dezelfde fout bij elk bericht telt één keer per dag. wat = de code of sleutel, alleen voor die vergelijking.
    tel(reden, bron, wat = '') {
      const dag = dagVan(klok());
      db.prepare('DELETE FROM weigeringen WHERE dag <> ?').run(dag);
      // Eén adres krijgt hooguit 100 plekken, anders zet het de telling en het log voor iedereen dicht.
      const vanAdres = `${dag} ${ipSleutel(bron.teller)}`;
      const eerder = perAdres.get(vanAdres) ?? 0;
      const vandaag = db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dag).n;
      if (eerder >= 100 || vandaag >= 10_000) return;
      const sleutel = vingerafdruk(JSON.stringify([ipSleutel(bron.teller), reden, wat]));
      if (!db.prepare('INSERT OR IGNORE INTO weigeringen (dag, sleutel) VALUES (?, ?)').run(dag, sleutel).changes) return;
      bewaar(perAdres, vanAdres, eerder + 1, 10_000);
      const tijd = new Date(klok()).toISOString();
      log(`${tijd} geweigerd: ${reden}, IP ${bron.ip ?? 'onbekend'}`);
      if (eerder + 1 === 100) log(`${tijd} grens: 100 weigeringen van IP ${bron.ip ?? 'onbekend'}. Vandaag logt de hub dit adres niet meer.`);
      if (vandaag + 1 === 10_000) log(`${tijd} grens: 10000 weigeringen. Vandaag logt de hub geen weigeringen meer.`);
    },

    geweigerdVandaag() {
      return db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dagVan(klok())).n;
    },
  };
}
