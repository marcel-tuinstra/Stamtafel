// Links en sleutels: een link laat iemand binnen, een sleutel zegt daarna wie dat is.
import { createHash, randomInt } from 'node:crypto';
import { hoortErbij, moetAdres, noemtAdres } from './adresboek.mjs';
import { GRENS_TEKST } from './grenzen.mjs';
import { BEZETTE_NAMEN, naamVan, normaalEmail, willekeurig } from './namen.mjs';
import { geldigeLink, komtBinnen, lobbyVol, nieuweLink, toonCode, transactie, trekLinksIn } from './opslag.mjs';

// Zo leest de hub wat iemand overtypt: een O is een nul, een I of L een een.
export const leesCode = (tekst) => String(tekst ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');

const hashVan = (sleutel) => createHash('sha256').update(sleutel).digest();

const NIET_GELUKT = {
  onbekend: [404, 'Deze link of code klopt niet. Kopieer hem nog eens helemaal, of vraag om een nieuwe.'],
  verlopen: [410, 'Deze link is verlopen. Vraag om een nieuwe.'],
  ingetrokken: [410, 'Deze link is niet meer geldig. Vraag om een nieuwe.'],
  vol: [410, 'Deze link is al door {max} mensen gebruikt. Vraag om een nieuwe.'],
  gesloten: [410, 'Deze lobby is gesloten. Vraag degene die je uitnodigde of er een nieuwe is.'],
  lobby_vol: [410, 'Deze lobby zit vol. Vraag degene die je uitnodigde om plek te maken.'],
  te_vaak: [429, 'Er is te vaak een verkeerde code geprobeerd. Wacht een kwartier en probeer het dan opnieuw.'],
  ip_druk: [429, GRENS_TEKST.ip_druk],
  hub_vol: [429, GRENS_TEKST.hub_vol],
  // Geen fout van de link: de plugin vraagt de naam en probeert het opnieuw.
  naam: [200, 'Onder welke naam doe je mee?'],
  // Ook geen fout: de eigenaar wacht op iemand van zijn lijst.
  email: [200, 'Met welk e-mailadres ben je uitgenodigd?'],
};

// Dezelfde zinnen op de pagina en in de chat. Nooit de naam van een lobby.
export function linkFout(reden, max) {
  const [status, tekst] = NIET_GELUKT[reden];
  if (reden === 'vol' && max === 1) return { status, tekst: 'Deze link is al gebruikt. Vraag om een nieuwe.' };
  return { status, tekst: tekst.replace('{max}', max) };
}

export function maakSleutels(db, { klok = Date.now } = {}) {
  const zoekLink = (code) => db.prepare(`SELECT k.*, l.naam, l.status, l.eigenaar FROM links k
    LEFT JOIN lobbys l ON l.id = k.lobby_id WHERE k.code = ?`).get(leesCode(code));

  // Waarom een link niet werkt, of null. Sluiten trekt de links ook in, dus dat gaat voor.
  function waaromNiet(link) {
    if (!link) return 'onbekend';
    if (link.status === 'gesloten') return 'gesloten';
    // Een link zonder lobby en zonder naam is een hostlink van een oudere hub. Die is niet meer nodig.
    if (link.ingetrokken_op !== null || (!link.lobby_id && !link.wie)) return 'ingetrokken';
    if (klok() >= link.verloopt_op) return 'verlopen';
    return link.gebruikt >= link.max ? 'vol' : null;
  }

  function zoek(sleutel) {
    if (!sleutel) return null;
    const rij = db.prepare('SELECT id, wie, host FROM sleutels WHERE hash = ? AND ingetrokken_op IS NULL').get(hashVan(sleutel));
    if (!rij) return null;
    db.prepare('UPDATE sleutels SET laatst_gebruikt_op = ? WHERE id = ?').run(klok(), rij.id);
    return { id: rij.id, wie: rij.wie, host: rij.host === 1 };
  }

  // Ook een ingetrokken sleutel houdt zijn naam bezet: een naam komt nooit terug bij een ander.
  // Een naam op een persoonlijke link ook: anders is een vreemde die hem eerder kiest straks dezelfde persoon.
  // Naast ben@voorbeeld.nl uit een oude lobby heet een nieuwe Ben ben-2, anders lijken ze dezelfde.
  // Van "ben@" tot "benA" is alles wat met ben@ begint, en zo gebruikt SQLite de index.
  const BESTAAT = ['sleutels.wie', 'deelnemers.email', 'links.wie'].map((plek) => plek.split('.'))
    .flatMap(([tabel, veld]) => [`${veld} = :wie`, `${veld} >= :wie || '@' AND ${veld} < :wie || 'A'`].map((als) => `SELECT 1 FROM ${tabel} WHERE ${als}`))
    .join(' UNION ALL ');
  const zoekNaam = db.prepare(`${BESTAAT} LIMIT 1`);
  const bestaat = (wie) => Boolean(zoekNaam.get({ wie }));

  function vrijeNaam(gevraagd) {
    const basis = naamVan(gevraagd) || 'gast';
    for (let n = 1; ; n += 1) {
      // Bij een heel gewone naam niet duizenden nummers aflopen.
      const nummer = n === 1 ? '' : `-${n <= 100 ? n : randomInt(101, 1_000_000)}`;
      const naam = `${[...basis].slice(0, 40 - nummer.length).join('').replace(/-$/, '')}${nummer}`;
      if (!BEZETTE_NAMEN.has(naam) && !bestaat(naam)) return naam;
    }
  }

  function nieuweSleutel(wie, host) {
    let id = willekeurig(6);
    while (db.prepare('SELECT 1 FROM sleutels WHERE id = ?').get(id)) id = willekeurig(6);
    // 32 tekens van 5 bits: 160 bits.
    const sleutel = `lob_${willekeurig(32)}`;
    db.prepare('INSERT INTO sleutels (id, hash, wie, host, gemaakt_op) VALUES (?, ?, ?, ?, ?)')
      .run(id, hashVan(sleutel), wie, Number(host), klok());
    return { id, sleutel, wie };
  }

  // Hosten hoort bij de persoon, dus bij al zijn computers.
  const maakHost = (wie) => db.prepare('UPDATE sleutels SET host = 1 WHERE wie = ?').run(wie);

  // email: niet meegestuurd is een oude plugin of een weggeklikte vraag, null is nog niet gevraagd, leeg is liever niet.
  function wissel({ code, sleutel, naam, email, magErbij }) {
    const link = zoekLink(code);
    const reden = waaromNiet(link);
    const nee = (waarom) => ({ ok: false, reden: waarom, max: link?.max });
    if (reden === 'onbekend' || reden === 'gesloten') return nee(reden);

    const houder = zoek(sleutel);
    const deelname = houder && link.lobby_id
      ? db.prepare('SELECT status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(link.lobby_id, houder.wie)
      : undefined;
    // Wie al binnen is, heeft niets meer nodig: nog eens klikken verbruikt niets, ook niet bij een volle of oude link.
    const alBinnen = Boolean(houder && (!link.wie || link.wie === houder.wie)
      && (link.lobby_id ? deelname?.status === 'actief' : houder.host));
    if (reden && !alBinnen) return nee(reden);
    if (link.lobby_id && !deelname && lobbyVol(db, link.lobby_id)) return nee('lobby_vol');
    // Een persoonlijke link komt van de beheerder: daar gelden de grenzen niet voor.
    if (!houder && !link.wie) {
      const grens = magErbij?.();
      if (grens) return nee(grens);
      if (!naamVan(naam)) return nee('naam');
    }

    if (!reden && email === null && moetAdres(db, link, houder?.wie)) return { ...nee('email'), van: link.eigenaar };

    const nieuw = !houder || (link.wie && link.wie !== houder.wie) ? nieuweSleutel(link.wie ?? vrijeNaam(naam), false) : null;
    const { id, wie } = nieuw ?? houder;
    let lobby = null;
    if (link.lobby_id) {
      const opLijst = !reden && typeof email === 'string' ? noemtAdres(db, klok(), link, wie, normaalEmail(email)) : null;
      const rol = komtBinnen({ db, nu: klok(), email: wie, computerId: id }, link.lobby_id, opLijst ?? link.rol);
      if (!reden) hoortErbij(db, link.lobby_id, wie);
      lobby = { id: link.lobby_id, naam: link.naam, rol };
    } else {
      maakHost(wie);
    }
    if (!alBinnen) db.prepare('UPDATE links SET gebruikt = gebruikt + 1 WHERE code = ?').run(link.code);
    const host = db.prepare('SELECT host FROM sleutels WHERE id = ?').get(id).host === 1;
    return { ok: true, ...(nieuw && { sleutel: nieuw.sleutel }), wie, host, lobby };
  }

  return {
    zoek,
    maakLink: (velden) => nieuweLink(db, klok(), velden),
    linkVan: (lobbyId, rol = 'meepraten') => geldigeLink(db, klok(), lobbyId, rol),
    trekLinksIn: (lobbyId) => trekLinksIn(db, klok(), lobbyId),

    // Alleen kijken: dit verbruikt niets.
    bekijk(code) {
      const link = zoekLink(code);
      const reden = waaromNiet(link);
      if (reden) return { ok: false, reden, max: link?.max };
      return {
        ok: true, code: toonCode(link.code), door: link.door, wie: link.wie,
        lobby: link.lobby_id ? { id: link.lobby_id, naam: link.naam } : null, verlooptOp: link.verloopt_op,
      };
    },

    // In een transactie, zodat tien mensen tegelijk niet allemaal de laatste plek krijgen.
    wissel: (velden) => transactie(db, () => wissel(velden)),

    // Zonder link, om zelf een lobby te starten. Met een goede sleutel blijf je wie je was,
    // anders raakt een gast die zelf een lobby start zijn andere lobby's kwijt.
    // host: hij gaf een toegestaan e-maildomein op. Zonder domeinlijst is dat niet nodig en leggen we het niet vast.
    registreer: ({ naam, sleutel, host }) => transactie(db, () => {
      const houder = zoek(sleutel);
      if (houder && host) maakHost(houder.wie);
      if (houder) return { wie: houder.wie };
      const nieuw = nieuweSleutel(vrijeNaam(naam), host);
      return { sleutel: nieuw.sleutel, wie: nieuw.wie };
    }),

    geef: ({ wie, host = false }) => transactie(db, () => nieuweSleutel(wie, host)),

    lijst: () => db.prepare('SELECT * FROM sleutels ORDER BY gemaakt_op, rowid').all().map((rij) => ({
      id: rij.id,
      wie: rij.wie,
      host: rij.host === 1,
      status: rij.ingetrokken_op === null ? 'geldig' : 'ingetrokken',
      laatstGebruiktOp: rij.laatst_gebruikt_op,
    })),

    // Ook de links van zijn lobby's, anders is die computer met dezelfde link zo weer binnen.
    trekIn: (id) => transactie(db, () => {
      const rij = db.prepare('UPDATE sleutels SET ingetrokken_op = ? WHERE id = ? AND ingetrokken_op IS NULL RETURNING wie').get(klok(), String(id));
      if (!rij) return false;
      for (const l of db.prepare("SELECT lobby_id FROM deelnemers WHERE email = ? AND status = 'actief'").all(rij.wie)) trekLinksIn(db, klok(), l.lobby_id);
      return true;
    }),
  };
}
