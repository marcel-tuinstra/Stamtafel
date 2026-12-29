// Beheer voor de host. Elke lobby heeft een sessie met een lobbycode en een host-sleutel. Met die twee opent de host het
// beheerscherm in de browser. Alles daar geldt alleen voor die ene lobby, met dezelfde regels als in de chat.
// Een nieuwe sessie zet iedereen eruit; wie terug mag, krijgt een eigen link (zie komTerug in sleutels.mjs).
import { createHash } from 'node:crypto';
import { hierBij, KWARTIER, kwamNog, lobbyStand, standIn } from './activiteit.mjs';
import { heet } from './adresboek.mjs';
import { computersVan } from './computers.mjs';
import { gezien, kwijtWeg, nieuweComputer } from './kwijt.mjs';
import { linkNaar, naamVan, willekeurig, zonderPlek } from './namen.mjs';
import { ipSleutel } from './netwerk.mjs';
import {
  eisRol, fout, foutSinds, gebeurtenis, geldigeLink, heropen, HUB, inTransactie, kiesLobby, LobbyFout, lobbyVol, nieuweLink,
  nodigLinkUit, nodigUit, sluit, toonCode, trekLinksIn, trekTerugIn, voorSchrijven,
} from './opslag.mjs';
import { maakNamen } from './plek.mjs';
import { leesCode } from './sleutels.mjs';

const UUR = 60 * 60 * 1000;
const DAG = 24 * UUR;
const POGINGEN = 3;
const LINK_TEKENS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const hashVan = (tekst) => createHash('sha256').update(tekst).digest();
// Zo vergelijken we een overgetypte host-sleutel: hoofdletters, spaties en streepjes doen er niet toe.
const kaal = (tekst) => String(tekst ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function nieuweCode(db) {
  let code = willekeurig(8, LINK_TEKENS);
  while (db.prepare('SELECT 1 FROM links WHERE code = :code UNION ALL SELECT 1 FROM sessies WHERE code = :code').get({ code })) {
    code = willekeurig(8, LINK_TEKENS);
  }
  return code;
}

function sessieVan(db, lobbyId) {
  const rij = db.prepare('SELECT * FROM sessies WHERE lobby_id = ?').get(lobbyId);
  if (rij) return rij;
  const { gemaakt_op: begonnen } = db.prepare('SELECT gemaakt_op FROM lobbys WHERE id = ?').get(lobbyId);
  return db.prepare('INSERT INTO sessies (lobby_id, nummer, begonnen_op, code) VALUES (?, 1, ?, ?) RETURNING *').get(lobbyId, begonnen, nieuweCode(db));
}

// Elke keer een nieuwe host-sleutel van 100 bits, een uur geldig. De vorige werkt dan niet meer.
function nieuweHost({ db, nu, adres }, lobby, computerId) {
  const { code } = sessieVan(db, lobby.id);
  const hostsleutel = `host-${willekeurig(20).match(/.{5}/g).join('-')}`;
  const tot = nu + UUR;
  db.prepare('UPDATE sessies SET host_hash = ?, tot = ?, computer_id = ? WHERE lobby_id = ?').run(hashVan(kaal(hostsleutel)), tot, computerId, lobby.id);
  const lobbysleutel = toonCode(code);
  // Achter het hekje: dat stuurt een browser nooit naar de server.
  return { lobby: { id: lobby.id, naam: lobby.naam }, lobbysleutel, hostsleutel, link: `${adres}/beheer#${lobbysleutel}.${hostsleutel}`, tot };
}

export function openBeheer(ctx, verwijzing) {
  return inTransactie(ctx.db, () => {
    const lobby = kiesLobby(ctx, verwijzing);
    eisRol(lobby, 'eigenaar');
    // Een nieuwe link sluit ook een scherm dat al openstaat: wie de oude link had, beheert niet door.
    ctx.db.prepare('DELETE FROM koekjes WHERE lobby_id = ?').run(lobby.id);
    return nieuweHost(ctx, lobby, ctx.computerId);
  });
}

// Het deel voor de @, met een hoofdletter.
const toonNaam = (wie) => wie.split('@')[0].replace(/^./u, (letter) => letter.toUpperCase());
// Een oude naam met de computer erin, zoals kim-windows-claude, klopt maar voor één computer. Hier staan de computers er
// los onder, dus boven staat alleen Kim.
const toonPersoon = (wie) => toonNaam(zonderPlek(wie) || wie);

// Vanuit het beheerscherm staat wat er gebeurt op naam van de hub: dan hoort ook de computer die om beheer vroeg het.
function begin(ctx, verwijzing, mee, { behoud = null, computerId = ctx.computerId } = {}) {
  const { db, nu, email, adres } = ctx;
  const lobby = voorSchrijven(ctx, verwijzing, 'eigenaar');
  const binnen = new Map(db.prepare('SELECT email, rol FROM deelnemers WHERE lobby_id = ? AND email <> ?').all(lobby.id, email).map((d) => [d.email, d.rol]));
  const terugMag = [...new Set(mee.map((wie) => {
    const gezegd = String(wie).trim();
    return binnen.has(gezegd) ? gezegd : heet(ctx, gezegd.includes('@') ? gezegd.toLowerCase() : naamVan(gezegd, 80));
  }))].filter((wie) => wie !== email);
  for (const wie of terugMag) if (!binnen.has(wie)) fout(`${wie} zit nu niet in deze lobby.`);

  const vorige = sessieVan(db, lobby.id);
  trekLinksIn(db, nu, lobby.id);
  trekTerugIn(db, nu, lobby.id);
  db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email <> ?').run(lobby.id, email);
  for (const tabel of ['lijst', 'eruit', 'verdacht', 'terug']) db.prepare(`DELETE FROM ${tabel} WHERE lobby_id = ?`).run(lobby.id);
  db.prepare('DELETE FROM koekjes WHERE lobby_id = ? AND hash IS NOT ?').run(lobby.id, behoud);
  db.prepare('UPDATE sessies SET nummer = ?, begonnen_op = ?, code = ?, host_hash = NULL, tot = 0 WHERE lobby_id = ?')
    .run(vorige.nummer + 1, nu, nieuweCode(db), lobby.id);

  const links = terugMag.map((wie) => {
    const rol = binnen.get(wie);
    const { code } = nieuweLink(db, nu, { lobby: lobby.id, rol, door: email, duur: DAG, max: 1 });
    db.prepare('INSERT INTO terug (code, lobby_id, wie, rol) VALUES (?, ?, ?, ?)').run(leesCode(code), lobby.id, wie, rol);
    return { wie, naam: toonNaam(wie), rol, link: linkNaar(adres, code) };
  });
  gebeurtenis(ctx, lobby.id, { soort: 'sessie' });
  return { lobby: { id: lobby.id, naam: lobby.naam }, links, beheer: nieuweHost(ctx, lobby, computerId) };
}

// Nieuwe sleutels en links, dezelfde lobby: afspraken, vragen en taken blijven. mee: wie er nu in zit en terug mag.
export const nieuweSessie = (ctx, verwijzing, mee = []) => inTransactie(ctx.db, () => begin(ctx, verwijzing, mee));

export function maakBeheer({ db, klok, toegang, adres }) {
  // Foute pogingen per adres, in het geheugen.
  const fouten = new Map();

  // Eén plek waar je dicht zit: na drie keer fout een kwartier.
  function teller(sleutel) {
    const v = fouten.get(sleutel);
    if (v && klok() >= v.tot) fouten.delete(sleutel);
    return fouten.get(sleutel);
  }

  // Welke lobby hoort bij deze twee sleutels? Als lobbycode telt ook een link uit deze sessie: die staat in wat de host deelt.
  function zoek(lobby, host) {
    const code = leesCode(String(lobby).split('/u/').at(-1));
    return db.prepare(`SELECT l.id, s.computer_id, k.wie FROM sessies s JOIN lobbys l ON l.id = s.lobby_id
      JOIN sleutels k ON k.id = s.computer_id AND k.ingetrokken_op IS NULL AND k.wie = l.eigenaar
      WHERE s.host_hash = :host AND s.tot > :nu AND (s.code = :code
        OR EXISTS (SELECT 1 FROM links u WHERE u.code = :code AND u.lobby_id = s.lobby_id AND u.gemaakt_op >= s.begonnen_op))`)
      .get({ code, host: hashVan(kaal(host)), nu: klok() });
  }

  const ctxVan = ({ wie, computerId }) => ({ db, nu: klok(), email: wie, computerId, adres, host: true });

  function houder(koekje) {
    if (!koekje) return null;
    const hash = hashVan(String(koekje));
    const rij = db.prepare(`SELECT c.lobby_id, c.computer_id, c.tot, k.wie FROM koekjes c JOIN lobbys l ON l.id = c.lobby_id
      JOIN sleutels k ON k.id = c.computer_id AND k.ingetrokken_op IS NULL AND k.wie = l.eigenaar
      WHERE c.hash = ? AND c.tot > ?`).get(hash, klok());
    if (!rij) return null;
    // De hash is niet te zien voor wie dit doorgeeft of toont.
    return Object.defineProperty({ lobbyId: rij.lobby_id, wie: rij.wie, computerId: rij.computer_id, tot: rij.tot }, 'hash', { value: hash });
  }

  // Van wie er niet in zit, ziet de host niet wat zijn AI elders doet: van een genodigde niets, en van wie eruit is
  // alleen de computers die er toen al waren.
  function aisVan(lobbyId, wie, plek, toen, namen, nu) {
    if (plek === 'uitgenodigd') return [];
    const bestond = db.prepare('SELECT 1 FROM sleutels WHERE id = ? AND gemaakt_op <= ?');
    const computers = new Map(computersVan({ db, nu, email: wie }).map((c) => [c.id, c.naam]));
    const ids = [...computers.keys()].filter((id) => plek === 'binnen' || bestond.get(id, toen));
    const gekozen = db.prepare("SELECT 1 FROM computers WHERE id = ? AND plek = ''");
    return hierBij(db, lobbyId, ids).map((id) => {
      // Bij een e-mailadres past de computer niet in de handle: zet hem erachter, anders staat er twee keer hetzelfde.
      const computer = namen.los(wie, id);
      const naam = computer ? `${wie} (${computer})` : namen.wie(wie, id);
      // computer: de naam ervan, ook als die al in de handle zit. eigen: de gebruiker koos die zelf (zie plek.mjs).
      // kenmerk: blijft bij deze computer, ook als computer-2 na het weghalen van een andere computer-1 gaat heten.
      const toestand = { ...standIn(db, nu, lobbyId, id), ...(plek !== 'binnen' && { stand: 'weg', sinds: toen }) };
      return { naam, computer: computers.get(id), eigen: Boolean(gekozen.get(id)), kenmerk: hashVan(id).toString('hex').slice(0, 12), ...toestand };
    });
  }

  function mensen(lobby, sessie, nu) {
    const perNaam = (rijen, veld) => new Map(rijen.map((r) => [r[veld], r]));
    const alle = (sql) => db.prepare(sql).all(lobby.id);
    const leden = perNaam(alle('SELECT email, rol, status FROM deelnemers WHERE lobby_id = ?'), 'email');
    const eruit = perNaam(alle('SELECT * FROM eruit WHERE lobby_id = ?'), 'wie');
    const terug = perNaam(alle('SELECT t.*, k.ingetrokken_op, k.verloopt_op FROM terug t JOIN links k ON k.code = t.code WHERE t.lobby_id = ?'), 'wie');
    const vreemd = new Set(alle('SELECT wie FROM verdacht WHERE lobby_id = ? AND bekend = 0').map((v) => v.wie));
    const namen = maakNamen(db);
    const wies = [...new Set([...leden.keys(), ...eruit.keys(), ...terug.keys()])];
    // Heten er zo twee hetzelfde, dan houden ze hun hele naam: anders haalt de host de verkeerde eruit.
    const anderen = wies.filter((wie) => wie !== lobby.eigenaar).map(toonPersoon);
    const korter = (wie) => wie === lobby.eigenaar || anderen.filter((naam) => naam === toonPersoon(wie)).length === 1;
    return wies
      // Een onbekende meteen onder de host: daar gaat de waarschuwing over.
      .sort((a, b) => (b === lobby.eigenaar) - (a === lobby.eigenaar) || vreemd.has(b) - vreemd.has(a) || a.localeCompare(b))
      .map((wie) => {
        const [lid, oud, link] = [leden.get(wie), eruit.get(wie), terug.get(wie)];
        const wacht = !lid && link && link.gebruikt_op === null && link.ingetrokken_op === null && link.verloopt_op > nu;
        const plek = lid ? (lid.status === 'actief' ? 'binnen' : 'uitgenodigd') : wacht ? 'wacht op terug' : 'eruit';
        const ais = aisVan(lobby.id, wie, plek, oud?.op ?? sessie.begonnen_op, namen, nu);
        return {
          wie, naam: ais.length && korter(wie) ? toonPersoon(wie) : toonNaam(wie), host: wie === lobby.eigenaar, rol: (lid ?? oud ?? link).rol, plek,
          terugOp: lid ? link?.gebruikt_op ?? null : null,
          link: wacht ? linkNaar(adres, toonCode(link.code)) : null,
          verdacht: vreemd.has(wie),
          ais,
        };
      });
  }

  function stand({ lobbyId, tot, computerId }) {
    const nu = klok();
    const lobby = db.prepare('SELECT * FROM lobbys WHERE id = ?').get(lobbyId);
    const sessie = sessieVan(db, lobbyId);
    const open = lobby.status === 'open';
    const { activiteit, sluitOp } = lobbyStand(db, nu, lobby);
    const { heropend } = db.prepare("SELECT max(op) AS heropend FROM gebeurtenissen WHERE lobby_id = ? AND soort = 'heropend'").get(lobbyId);
    const foutVandaag = foutSinds(db, new Date(nu).setHours(0, 0, 0, 0));
    const vreemd = db.prepare(`SELECT v.wie, v.computer_id, v.op FROM verdacht v JOIN deelnemers d ON d.lobby_id = v.lobby_id AND d.email = v.wie
      WHERE v.lobby_id = ? AND v.bekend = 0 ORDER BY v.op DESC LIMIT 1`).get(lobbyId);
    const link = open ? geldigeLink(db, nu, lobbyId, 'meepraten') ?? geldigeLink(db, nu, lobbyId, 'meekijken') : null;
    return {
      lobby: { naam: lobby.naam, status: lobby.status, openSinds: heropend ?? lobby.gemaakt_op, activiteit, sluitOp: open ? sluitOp : null },
      host: { naam: toonPersoon(lobby.eigenaar) },
      tot,
      sessieSinds: sessie.begonnen_op,
      nieuweSessie: sessie.nummer > 1 && nu - sessie.begonnen_op < DAG,
      mensen: mensen(lobby, sessie, nu),
      verdacht: vreemd ? { wie: vreemd.wie, ai: maakNamen(db).wie(vreemd.wie, vreemd.computer_id), sinds: vreemd.op } : null,
      // Alleen van de host zelf: de computers van een ander gaan hem niet aan.
      nieuweComputer: nieuweComputer({ db, nu, email: lobby.eigenaar, computerId }, { beheer: true }),
      foutVandaag,
      uitnodiging: link ? { link: linkNaar(adres, link.code), gebruikt: link.gebruikt, max: link.max, verlooptOp: link.verlooptOp } : null,
    };
  }

  const eisWie = (wie) => (typeof wie === 'string' && wie ? wie : fout('Veld "wie" ontbreekt.'));
  const eisId = (id) => (typeof id === 'string' && id ? id : fout('Veld "id" ontbreekt.'));

  const DOE = {
    verwijder: (ctx, lobby, { wie }) => void nodigUit(ctx, { lobby, wie: eisWie(wie), rol: 'geen' }),
    zet_terug: (ctx, lobby, { wie }) => {
      voorSchrijven(ctx, lobby, 'eigenaar');
      const { nu } = ctx;
      const oud = db.prepare('SELECT rol, status FROM eruit WHERE lobby_id = ? AND wie = ?').get(lobby, eisWie(wie))
        ?? db.prepare("SELECT rol, 'uitgenodigd' AS status FROM terug WHERE lobby_id = ? AND wie = ?").get(lobby, wie)
        ?? fout(`${wie} is niet uit deze lobby gehaald.`);
      if (db.prepare('SELECT 1 FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobby, wie)) return;
      if (lobbyVol(db, lobby)) fout('Deze lobby zit vol.');
      // Zonder contact haalt het opruimen hem er binnen een uur weer uit (zie activiteit.mjs). Een uitnodiging vervalt niet.
      const status = kwamNog(db, nu, lobby, wie) ? oud.status : 'uitgenodigd';
      db.prepare('INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, ?, ?)').run(lobby, wie, oud.rol, status);
      trekTerugIn(db, nu, lobby, wie);
      for (const tabel of ['eruit', 'terug']) db.prepare(`DELETE FROM ${tabel} WHERE lobby_id = ? AND wie = ?`).run(lobby, wie);
    },
    bekend: (ctx, lobby, { wie }) => {
      voorSchrijven(ctx, lobby, 'eigenaar');
      if (!db.prepare('UPDATE verdacht SET bekend = 1 WHERE lobby_id = ? AND wie = ?').run(lobby, eisWie(wie)).changes) {
        fout(`Over ${wie} was er geen vraag.`);
      }
    },
    link_maak: (ctx, lobby) => void nodigLinkUit(ctx, voorSchrijven(ctx, lobby, 'eigenaar')),
    link_intrek: (ctx, lobby) => void trekLinksIn(db, ctx.nu, voorSchrijven(ctx, lobby, 'eigenaar').id),
    sluit: (ctx, lobby) => void sluit(ctx, { lobby }),
    heropen: (ctx, lobby) => void heropen(ctx, { lobby }),
    // ctx is hier de hub. Welke computer koos, telt wel: die zelf nieuw is, drukt niets weg (zie kwijt.mjs).
    computer_van_mij: (ctx, lobby, { id }, { computerId }) => gezien({ ...ctx, computerId }, eisId(id)),
    computer_weg: (ctx, lobby, { id }, { computerId }) => void kwijtWeg({ ...ctx, computerId }, eisId(id)),
  };

  return {
    houder,
    stand,

    open({ lobby, host } = {}, bron) {
      const adresSleutel = ipSleutel(bron.teller);
      const dicht = () => {
        const om = teller(adresSleutel).tot;
        const tijd = new Date(om).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
        return { ok: false, reden: 'dicht', nog: 0, om, tekst: `Te vaak fout. Probeer het om ${tijd} weer, of kies Beheren in het menu in je chat.` };
      };
      const gevuld = (waarde) => typeof waarde === 'string' && waarde.trim() !== '';
      if (!gevuld(lobby) || !gevuld(host)) {
        return { ok: false, reden: 'leeg', nog: POGINGEN - (teller(adresSleutel)?.aantal ?? 0), om: null, tekst: 'Vul beide sleutels in.' };
      }
      // Eerst kijken of het klopt: de goede sleutels werken altijd, ook als een ander op hetzelfde adres het verprutste.
      // Raden helpt niet, een host-sleutel heeft 100 bits.
      const goed = zoek(lobby, host);
      if (!goed) {
        toegang.telFout(bron, JSON.stringify(['beheer', leesCode(lobby), kaal(host)]));
        const v = teller(adresSleutel) ?? { aantal: 0, tot: klok() + KWARTIER };
        if (v.aantal >= POGINGEN) return dicht();
        v.aantal += 1;
        // Na de laatste begint het kwartier opnieuw.
        if (v.aantal === POGINGEN) v.tot = klok() + KWARTIER;
        if (!fouten.has(adresSleutel) && fouten.size >= 10_000) fouten.delete(fouten.keys().next().value);
        fouten.set(adresSleutel, v);
        if (v.aantal === POGINGEN) return dicht();
        const nog = POGINGEN - v.aantal;
        return { ok: false, reden: 'fout', nog, om: null, tekst: `Deze sleutels horen niet bij elkaar. Je kunt het nog ${nog} keer proberen.` };
      }
      const koekje = willekeurig(32);
      const tot = klok() + UUR;
      db.prepare('INSERT INTO koekjes (hash, lobby_id, computer_id, tot) VALUES (?, ?, ?, ?)').run(hashVan(koekje), goed.id, goed.computer_id, tot);
      return { ok: true, koekje, tot, stand: stand({ lobbyId: goed.id, tot, computerId: goed.computer_id }) };
    },

    doe(wie, invoer = {}) {
      const { doe, mee = [] } = invoer;
      const ctx = { ...ctxVan(wie), computerId: HUB };
      let links;
      try {
        inTransactie(db, () => {
          if (doe === 'nieuwe_sessie') {
            if (!Array.isArray(mee) || mee.length > 50 || mee.some((m) => typeof m !== 'string')) fout('Veld "mee" klopt niet.');
            ({ links } = begin(ctx, wie.lobbyId, mee, { behoud: wie.hash ?? null, computerId: wie.computerId }));
          } else if (Object.hasOwn(DOE, doe)) DOE[doe](ctx, wie.lobbyId, invoer, wie);
          else fout('Dat kan hier niet.');
        });
      } catch (e) {
        if (!(e instanceof LobbyFout)) throw e;
        return { ok: false, reden: 'kan_niet', tekst: e.message, stand: stand(wie) };
      }
      return { ok: true, stand: stand(wie), ...(links && { links }) };
    },

    sluit(koekje) {
      if (koekje) db.prepare('DELETE FROM koekjes WHERE hash = ?').run(hashVan(String(koekje)));
    },
  };
}
