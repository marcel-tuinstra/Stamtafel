// SQLite en alle lobbyregels. De aanroeper zorgt voor de transactie.
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { join as pad } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { domeinToegestaan, willekeurig } from './codes.mjs';
import { kort } from './nieuws.mjs';

const DAG = 24 * 60 * 60 * 1000;
const NIVEAU = { meekijken: 1, meepraten: 2, eigenaar: 3 };

export class LobbyFout extends Error {
  name = 'LobbyFout';
}

const fout = (tekst) => {
  throw new LobbyFout(tekst);
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS codes (
  id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, email TEXT NOT NULL, naam TEXT NOT NULL,
  gemaakt_op INTEGER NOT NULL, verloopt_op INTEGER NOT NULL, computer_id TEXT, computer_naam TEXT,
  gekoppeld_op INTEGER, laatst_gebruikt_op INTEGER, ingetrokken_op INTEGER
) STRICT;
CREATE TABLE IF NOT EXISTS verbindingen (
  email TEXT NOT NULL, computer_id TEXT NOT NULL, computer_naam TEXT NOT NULL,
  eerst_op INTEGER NOT NULL, laatst_op INTEGER NOT NULL, PRIMARY KEY (email, computer_id)
) STRICT;
CREATE TABLE IF NOT EXISTS lobbys (
  id TEXT PRIMARY KEY, naam TEXT NOT NULL, eigenaar TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'gesloten')),
  volgend_nummer INTEGER NOT NULL, gemaakt_op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS deelnemers (
  lobby_id TEXT NOT NULL REFERENCES lobbys, email TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('eigenaar', 'meepraten', 'meekijken')),
  status TEXT NOT NULL CHECK (status IN ('uitgenodigd', 'actief')),
  PRIMARY KEY (lobby_id, email)
) STRICT;
CREATE TABLE IF NOT EXISTS regels (
  lobby_id TEXT NOT NULL REFERENCES lobbys, nummer INTEGER NOT NULL,
  soort TEXT NOT NULL CHECK (soort IN ('doel', 'verdeling', 'afspraak', 'vraag', 'besluit')),
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, gewijzigd_op INTEGER NOT NULL,
  vervallen INTEGER NOT NULL DEFAULT 0 CHECK (vervallen IN (0, 1)),
  wie TEXT, stand TEXT CHECK (stand IN ('te doen', 'bezig', 'klaar')),
  voor TEXT, aanname INTEGER NOT NULL DEFAULT 0 CHECK (aanname IN (0, 1)),
  status TEXT CHECK (status IN ('open', 'beantwoord', 'besloten')),
  reden TEXT, vraag_nummer INTEGER,
  PRIMARY KEY (lobby_id, nummer),
  CHECK (soort <> 'afspraak' OR van = 'persoon'),
  CHECK (soort <> 'besluit' OR (van = 'persoon' AND length(coalesce(reden, '')) > 0)),
  CHECK (aanname = 0 OR soort = 'vraag')
) STRICT;
CREATE TABLE IF NOT EXISTS antwoorden (
  id INTEGER PRIMARY KEY, lobby_id TEXT NOT NULL REFERENCES lobbys, vraag_nummer INTEGER NOT NULL,
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS gebeurtenissen (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lobby_id TEXT NOT NULL REFERENCES lobbys, soort TEXT NOT NULL,
  nummer INTEGER, tekst TEXT, van TEXT, door TEXT NOT NULL, computer_id TEXT NOT NULL,
  voor_email TEXT, op INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS gebeurtenissen_lobby ON gebeurtenissen (lobby_id, id);
CREATE TABLE IF NOT EXISTS gelezen (
  email TEXT NOT NULL, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
  laatste_id INTEGER NOT NULL, gezien_op INTEGER NOT NULL, herinnerd_op INTEGER,
  PRIMARY KEY (email, computer_id, sessie)
) STRICT;
CREATE TABLE IF NOT EXISTS weigeringen (
  dag TEXT NOT NULL, sleutel TEXT NOT NULL, PRIMARY KEY (dag, sleutel)
) STRICT;
`;

export function transactie(db, werk) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const uit = werk();
    db.exec('COMMIT');
    return uit;
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw e;
  }
}

export function openOpslag(map) {
  let bestand = ':memory:';
  if (map !== ':memory:') {
    // Alleen een map die we zelf maken krijgt nieuwe rechten.
    if (mkdirSync(map, { recursive: true, mode: 0o700 })) chmodSync(map, 0o700);
    bestand = pad(map, 'lobby.db');
    closeSync(openSync(bestand, 'a', 0o600));
    chmodSync(bestand, 0o600);
  }
  const db = new DatabaseSync(bestand);
  db.exec('PRAGMA busy_timeout = 5000');
  if (db.prepare('PRAGMA user_version').get().user_version > 1) {
    db.close();
    throw new Error('De database is van een nieuwere versie van de hub. Werk de hub bij.');
  }
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL');
  transactie(db, () => db.exec(`${SCHEMA}; PRAGMA user_version = 1`));
  return db;
}

export function noteerVerbinding(db, { email, computerId, computerNaam }, nu) {
  db.prepare('DELETE FROM verbindingen WHERE laatst_op < ?').run(nu - 30 * DAG);
  db.prepare(`INSERT INTO verbindingen (email, computer_id, computer_naam, eerst_op, laatst_op) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (email, computer_id) DO UPDATE SET computer_naam = excluded.computer_naam, laatst_op = excluded.laatst_op`)
    .run(email, computerId, computerNaam, nu, nu);
}

export function tellingen(db, nu) {
  const aantal = (sql, ...waarden) => db.prepare(sql).get(...waarden).n;
  return {
    verbonden: aantal('SELECT count(*) AS n FROM verbindingen WHERE laatst_op > ?', nu - 15 * 60 * 1000),
    lobbysOpen: aantal("SELECT count(*) AS n FROM lobbys WHERE status = 'open'"),
    vragenOpen: aantal(`SELECT count(*) AS n FROM regels r JOIN lobbys l ON l.id = r.lobby_id AND l.status = 'open'
      WHERE r.soort = 'vraag' AND r.status = 'open' AND r.vervallen = 0`),
  };
}

// Alleen eigen lobby's en uitnodigingen: over de rest komt niets terug.
const mijnLobbys = ({ db, email }) => db.prepare(`SELECT l.id, l.naam, l.eigenaar, l.status, d.rol, d.status AS deelname
  FROM deelnemers d JOIN lobbys l ON l.id = d.lobby_id WHERE d.email = ? ORDER BY l.gemaakt_op, l.rowid`).all(email);

export const openLobbys = (ctx) => mijnLobbys(ctx).filter((l) => l.status === 'open' && l.deelname === 'actief');

const opsomming = (lobbys) => lobbys.map((l) => `"${l.naam}" (${l.id})`).join(', ');

export function vindLobby(ctx, verwijzing) {
  const mijn = mijnLobbys(ctx);
  const gezocht = verwijzing.toLowerCase();
  const opId = mijn.find((l) => l.id === gezocht);
  if (opId) return opId;
  const opNaam = mijn.filter((l) => l.naam.toLowerCase() === gezocht);
  if (!opNaam.length) fout('Deze lobby bestaat niet, of je hebt geen toegang.');
  if (opNaam.length > 1) fout(`Deze naam komt vaker voor. Gebruik het id: ${opsomming(opNaam)}`);
  return opNaam[0];
}

export function kiesLobby(ctx, verwijzing) {
  if (verwijzing) return vindLobby(ctx, verwijzing);
  const open = openLobbys(ctx);
  if (!open.length) fout('Je zit nog niet in een lobby.');
  if (open.length > 1) fout(`Kies een lobby: ${opsomming(open)}`);
  return open[0];
}

export function eisRol(lobby, nodig) {
  if (lobby.deelname !== 'actief') fout('Je bent uitgenodigd, maar doet nog niet mee. Gebruik eerst join.');
  if (NIVEAU[lobby.rol] >= NIVEAU[nodig]) return;
  fout(nodig === 'eigenaar' ? 'Alleen de eigenaar van de lobby kan dit.' : 'Je kijkt mee in deze lobby. Alleen wie meepraat, kan dit.');
}

const eisOpen = (lobby) => {
  if (lobby.status !== 'open') fout('Deze lobby is gesloten.');
};

// Kies de lobby en controleer in één keer of je dit mag.
function voorSchrijven(ctx, verwijzing, rol) {
  const lobby = kiesLobby(ctx, verwijzing);
  eisRol(lobby, rol);
  eisOpen(lobby);
  return lobby;
}

function eisDeelnemer({ db }, lobby, email) {
  const rij = db.prepare("SELECT 1 FROM deelnemers WHERE lobby_id = ? AND email = ? AND status = 'actief'").get(lobby.id, email);
  if (!rij) fout(`${email} doet niet mee in deze lobby.`);
}

function gebeurtenis(ctx, lobbyId, { soort, nummer = null, tekst = null, van = null, voorEmail = null }) {
  ctx.db.prepare(`INSERT INTO gebeurtenissen (lobby_id, soort, nummer, tekst, van, door, computer_id, voor_email, op)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(lobbyId, soort, nummer, tekst && kort(tekst, 300), van, ctx.email, ctx.computerId, voorEmail, ctx.nu);
}

function nieuweRegel(ctx, lobby, { soort, tekst, van, ...rest }) {
  const { db, nu, email } = ctx;
  if (db.prepare('SELECT count(*) AS n FROM regels WHERE lobby_id = ?').get(lobby.id).n >= 500) fout('Deze lobby zit vol.');
  const { nummer } = db.prepare('UPDATE lobbys SET volgend_nummer = volgend_nummer + 1 WHERE id = ? RETURNING volgend_nummer - 1 AS nummer')
    .get(lobby.id);
  const rij = {
    lobby_id: lobby.id, nummer, soort, tekst, van, door: email, gemaakt_door: email, gemaakt_op: nu, gewijzigd_op: nu,
    wie: null, stand: null, voor: null, aanname: 0, status: null, reden: null, vraag_nummer: null, ...rest,
  };
  const kolommen = Object.keys(rij);
  db.prepare(`INSERT INTO regels (${kolommen.join(', ')}) VALUES (${kolommen.map((k) => `:${k}`).join(', ')})`).run(rij);
  gebeurtenis(ctx, lobby.id, { soort, nummer, van, tekst: rij.aanname ? `aanname: ${tekst}` : tekst });
  return nummer;
}

const openVraag = (ctx, lobby, velden) => nieuweRegel(ctx, lobby, { soort: 'vraag', status: 'open', ...velden });

function zoekRegel({ db }, lobby, nummer) {
  return db.prepare('SELECT * FROM regels WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer)
    ?? fout(`Nummer #${nummer} bestaat niet.`);
}

function zoekSoort(ctx, lobby, nummer, soort) {
  const regel = zoekRegel(ctx, lobby, nummer);
  if (regel.soort !== soort) fout(`Nummer #${nummer} is geen ${soort}.`);
  return regel;
}

function zetDeelnemer(ctx, lobby, { email, rol }) {
  const { db, domeinen } = ctx;
  if (email === lobby.eigenaar) fout('Je bent zelf de eigenaar.');
  if (rol === 'geen') {
    db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email = ?').run(lobby.id, email);
    return { email, rol, was: 'weg' };
  }
  if (!domeinToegestaan(domeinen, email)) fout('Dit e-maildomein mag niet in deze hub.');
  const oud = db.prepare('SELECT rol, status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobby.id, email);
  if (oud) {
    db.prepare('UPDATE deelnemers SET rol = ? WHERE lobby_id = ? AND email = ?').run(rol, lobby.id, email);
  } else {
    if (db.prepare('SELECT count(*) AS n FROM deelnemers WHERE lobby_id = ?').get(lobby.id).n >= 50) fout('Deze lobby zit vol.');
    db.prepare("INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, ?, 'uitgenodigd')").run(lobby.id, email, rol);
  }
  if (oud?.status !== 'actief' && oud?.rol !== rol) gebeurtenis(ctx, lobby.id, { soort: 'uitnodiging', voorEmail: email });
  return { email, rol, was: oud?.status === 'actief' ? 'actief' : 'uitgenodigd' };
}

export function start(ctx, { naam, doel, van, uitnodigen = [] }) {
  const { db, nu, email } = ctx;
  const open = db.prepare("SELECT count(*) AS n FROM lobbys WHERE eigenaar = ? AND status = 'open'").get(email).n;
  if (open >= 50) fout("Je hebt te veel open lobby's. Sluit er eerst een.");
  let id = willekeurig(8);
  while (db.prepare('SELECT 1 FROM lobbys WHERE id = ?').get(id)) id = willekeurig(8);
  db.prepare("INSERT INTO lobbys (id, naam, eigenaar, status, volgend_nummer, gemaakt_op) VALUES (?, ?, ?, 'open', 1, ?)")
    .run(id, naam, email, nu);
  db.prepare("INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, 'eigenaar', 'actief')").run(id, email);
  const lobby = { id, naam, eigenaar: email };
  nieuweRegel(ctx, lobby, { soort: 'doel', tekst: doel, van });
  const gasten = uitnodigen.map(({ email: gast, rol = 'meepraten' }) => zetDeelnemer(ctx, lobby, { email: gast, rol }));
  return { id, naam, gasten };
}

export function join(ctx, { lobby: verwijzing }) {
  const lobby = vindLobby(ctx, verwijzing);
  if (lobby.deelname === 'actief') return lobby;
  eisOpen(lobby);
  ctx.db.prepare("UPDATE deelnemers SET status = 'actief' WHERE lobby_id = ? AND email = ?").run(lobby.id, ctx.email);
  gebeurtenis(ctx, lobby.id, { soort: 'meedoen' });
  return { ...lobby, deelname: 'actief' };
}

export function nodigUit(ctx, { lobby: verwijzing, email, rol = 'meepraten' }) {
  return zetDeelnemer(ctx, voorSchrijven(ctx, verwijzing, 'eigenaar'), { email, rol });
}

// Een afspraak van een AI is nooit een afspraak: hij wordt een aanname bij de open vragen.
export function noteer(ctx, velden) {
  const { soort, tekst, van, nummer, wie, stand, vervallen } = velden;
  const lobby = voorSchrijven(ctx, velden.lobby, soort === 'doel' ? 'eigenaar' : 'meepraten');
  if (soort !== 'verdeling' && wie !== undefined) fout('Veld "wie" klopt niet.');
  if (soort !== 'verdeling' && stand !== undefined) fout('Veld "stand" klopt niet.');
  if (soort === 'doel' && vervallen) fout('Veld "vervallen" klopt niet.');
  if (wie) eisDeelnemer(ctx, lobby, wie);
  const voorstel = soort === 'afspraak' && van === 'ai';

  if (nummer === undefined) {
    if (vervallen) fout('Veld "vervallen" klopt niet.');
    if (!tekst) fout('Veld "tekst" ontbreekt.');
    if (voorstel) return { uitkomst: 'voorstel', nummer: openVraag(ctx, lobby, { tekst, van, aanname: 1 }) };
    if (soort === 'aanname') return { uitkomst: 'aanname', nummer: openVraag(ctx, lobby, { tekst, van, aanname: 1 }) };
    const werk = soort === 'verdeling' ? { wie: wie ?? ctx.email, stand: stand ?? 'te doen' } : {};
    return { uitkomst: 'nieuw', soort, nummer: nieuweRegel(ctx, lobby, { soort, tekst, van, ...werk }) };
  }

  const regel = zoekRegel(ctx, lobby, nummer);
  const zelfdeSoort = soort === 'aanname' ? regel.aanname === 1 : regel.soort === soort;
  if (!zelfdeSoort) fout(`Nummer #${nummer} is geen ${soort}.`);
  if (tekst === undefined && wie === undefined && stand === undefined && vervallen === undefined) fout('Veld "tekst" ontbreekt.');

  if (voorstel) {
    if (tekst === undefined && !vervallen) fout('Veld "tekst" ontbreekt.');
    const inhoud = `Voorstel bij #${nummer}: ${tekst ?? 'laten vervallen'}`;
    return { uitkomst: 'voorstel', nummer: openVraag(ctx, lobby, { tekst: inhoud, van, aanname: 1 }) };
  }

  const eigen = regel.gemaakt_door === ctx.email || (regel.soort === 'verdeling' && regel.wie === ctx.email);
  if (!eigen && lobby.rol !== 'eigenaar') {
    fout(`Deze regel is van ${regel.gemaakt_door}. Alleen die persoon of de eigenaar kan hem wijzigen.`);
  }
  if (regel.status === 'besloten') fout(`Vraag #${nummer} is al besloten.`);

  // "van" en "door" horen bij de tekst.
  const andereTekst = tekst !== undefined && tekst !== regel.tekst;
  const nieuw = {
    tekst: andereTekst ? tekst : regel.tekst,
    van: andereTekst ? van : regel.van,
    door: andereTekst ? ctx.email : regel.door,
    wie: wie ?? regel.wie,
    stand: stand ?? regel.stand,
    vervallen: vervallen === undefined ? regel.vervallen : Number(vervallen),
  };
  if (Object.entries(nieuw).some(([kolom, waarde]) => regel[kolom] !== waarde)) {
    ctx.db.prepare(`UPDATE regels SET tekst = :tekst, van = :van, door = :door, wie = :wie, stand = :stand,
      vervallen = :vervallen, gewijzigd_op = :nu WHERE lobby_id = :lobby AND nummer = :nummer`)
      .run({ ...nieuw, nu: ctx.nu, lobby: lobby.id, nummer });
    const melding = `${nieuw.vervallen ? 'vervallen: ' : ''}${kort(nieuw.tekst, 250)}${nieuw.stand ? ` [${nieuw.stand}]` : ''}`;
    gebeurtenis(ctx, lobby.id, { soort: regel.soort, nummer, van, tekst: melding });
  }
  return { uitkomst: 'bijgewerkt', nummer };
}

export function vraag(ctx, { lobby: verwijzing, tekst, van, voor }) {
  const lobby = voorSchrijven(ctx, verwijzing, 'meepraten');
  if (voor) eisDeelnemer(ctx, lobby, voor);
  return openVraag(ctx, lobby, { tekst, van, voor: voor ?? null });
}

export function antwoord(ctx, { lobby: verwijzing, nummer, tekst, van }) {
  const { db, nu, email } = ctx;
  const lobby = voorSchrijven(ctx, verwijzing, 'meepraten');
  const regel = zoekSoort(ctx, lobby, nummer, 'vraag');
  if (regel.vervallen) fout(`Nummer #${nummer} bestaat niet.`);
  if (regel.status === 'besloten') fout(`Vraag #${nummer} is al besloten.`);
  const aantal = db.prepare('SELECT count(*) AS n FROM antwoorden WHERE lobby_id = ? AND vraag_nummer = ?').get(lobby.id, nummer).n;
  if (aantal >= 50) fout('Deze lobby zit vol.');
  db.prepare('INSERT INTO antwoorden (lobby_id, vraag_nummer, tekst, van, door, gemaakt_op) VALUES (?, ?, ?, ?, ?, ?)')
    .run(lobby.id, nummer, tekst, van, email, nu);
  // Een aanname blijft open tot de eigenaar besluit.
  if (!regel.aanname) db.prepare("UPDATE regels SET status = 'beantwoord', gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?").run(nu, lobby.id, nummer);
  gebeurtenis(ctx, lobby.id, { soort: 'antwoord', nummer, tekst, van });
  return { nummer, aanname: regel.aanname === 1 };
}

export function besluit(ctx, { lobby: verwijzing, tekst, reden, van, vraag: vraagNummer, vervangt }) {
  const { db, nu } = ctx;
  const lobby = voorSchrijven(ctx, verwijzing, 'eigenaar');
  if (van !== 'persoon') fout('Een besluit komt van de eigenaar zelf. Stel het voor met vraag.');
  const oud = vervangt === undefined ? null : zoekSoort(ctx, lobby, vervangt, 'besluit');
  if (oud?.vervallen) fout('Veld "vervangt" klopt niet.');
  const bij = vraagNummer ?? oud?.vraag_nummer ?? null;
  if (vraagNummer !== undefined) {
    const regel = zoekSoort(ctx, lobby, vraagNummer, 'vraag');
    if (regel.vervallen) fout('Veld "vraag" klopt niet.');
    if (regel.status === 'besloten' && vraagNummer !== oud?.vraag_nummer) fout(`Vraag #${vraagNummer} is al besloten.`);
  }
  const nummer = nieuweRegel(ctx, lobby, { soort: 'besluit', tekst, van, reden, vraag_nummer: bij });
  const zet = db.prepare('UPDATE regels SET status = ?, gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?');
  if (bij !== null) zet.run('besloten', nu, lobby.id, bij);
  if (oud) {
    db.prepare('UPDATE regels SET vervallen = 1, gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?').run(nu, lobby.id, vervangt);
    // Gaat het nieuwe besluit over een andere vraag, dan staat de oude weer open.
    if (oud.vraag_nummer !== null && oud.vraag_nummer !== bij) zet.run('open', nu, lobby.id, oud.vraag_nummer);
  }
  return nummer;
}

export function sluit(ctx, { lobby: verwijzing }) {
  const lobby = voorSchrijven(ctx, verwijzing, 'eigenaar');
  ctx.db.prepare("UPDATE lobbys SET status = 'gesloten' WHERE id = ?").run(lobby.id);
  gebeurtenis(ctx, lobby.id, { soort: 'gesloten' });
  return lobby;
}

export function leesDossier(ctx, lobby) {
  eisRol(lobby, 'meekijken');
  const { db } = ctx;
  return {
    regels: db.prepare('SELECT * FROM regels WHERE lobby_id = ? AND vervallen = 0 ORDER BY nummer').all(lobby.id),
    antwoorden: db.prepare('SELECT * FROM antwoorden WHERE lobby_id = ? ORDER BY id').all(lobby.id),
    deelnemers: db.prepare("SELECT * FROM deelnemers WHERE lobby_id = ? ORDER BY rol <> 'eigenaar', email").all(lobby.id),
  };
}

// Eén regel met alles erbij, ook als hij vervallen is.
export function leesRegel(ctx, lobby, nummer) {
  eisRol(lobby, 'meekijken');
  const regel = zoekRegel(ctx, lobby, nummer);
  return {
    regel,
    antwoorden: ctx.db.prepare('SELECT * FROM antwoorden WHERE lobby_id = ? AND vraag_nummer = ? ORDER BY id').all(lobby.id, nummer),
    besluiten: ctx.db.prepare("SELECT * FROM regels WHERE lobby_id = ? AND soort = 'besluit' AND vraag_nummer = ? AND vervallen = 0")
      .all(lobby.id, nummer),
  };
}
