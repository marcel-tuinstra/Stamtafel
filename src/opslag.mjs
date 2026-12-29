// SQLite en alle lobbyregels. De aanroeper zorgt voor de transactie.
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { join as pad } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ELKE, heeftPlugin, invloedVan, pakTaak, richtVraag, schreefEenAnder, volgTaak, voorWelke, waarBezig, wijsAan, zoekComputer } from './computers.mjs';
import { post } from './dicht.mjs';
import { BEZETTE_NAMEN, naamVan, willekeurig } from './namen.mjs';
import { afbakenen, eenRegel, kort } from './nieuws.mjs';

const DAG = 24 * 60 * 60 * 1000;
// Versie 2: gebeurtenissen.ingekort en regels.vervangt. Versie 3: een besluit mag zonder reden.
// Versie 4: sleutels en links in plaats van codes per computer, en gelezen per lobby.
const VERSIE = 4;
const NIVEAU = { meekijken: 1, meepraten: 2, eigenaar: 3 };
const LINK_TEKENS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
// Alleen als de hub een lijst heeft van wie mag starten.
export const STARTEN_MAG_NIET = 'Een lobby starten kan hier alleen met een e-mailadres dat op de lijst staat. Vraag een collega met zo\'n adres om de lobby te starten en jou uit te nodigen. Meedoen met een uitnodiging kan altijd.';

export class LobbyFout extends Error {
  name = 'LobbyFout';
}

export const fout = (tekst) => {
  throw new LobbyFout(tekst);
};

// Wat de hub zelf in een lobby zet, staat op naam van de eigenaar met deze "computer". Is het ook voor hem bedoeld,
// dan ziet niemand anders het, ook niet aan de nummering.
export const HUB = 'hub';
export const ZICHTBAAR = (g) => `(${g}.computer_id <> '${HUB}' OR ${g}.voor_email IS NULL OR ${g}.voor_email = :kijker)`;
export const kijker = (lobby) => (lobby.rol === 'eigenaar' ? lobby.eigenaar : '');

// Zoveel foute sleutels en codes in een dag, en een nieuw gezicht: dan hoort de host het.
const VERDACHT_VANAF = 30;
// foute_pogingen: alles wat geraden is. raad_pogingen: daarvan hooguit tien per adres per dag, alleen voor de drempel.
export const foutSinds = (db, tijd, tabel = 'foute_pogingen') => db.prepare(`SELECT coalesce(sum(aantal), 0) AS n FROM ${tabel} WHERE uur >= ?`)
  .get(Math.floor(tijd / 3_600_000)).n;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sleutels (
  id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, wie TEXT NOT NULL, host INTEGER NOT NULL CHECK (host IN (0, 1)),
  gemaakt_op INTEGER NOT NULL, laatst_gebruikt_op INTEGER, ingetrokken_op INTEGER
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
CREATE TABLE IF NOT EXISTS links (
  code TEXT PRIMARY KEY, lobby_id TEXT REFERENCES lobbys, rol TEXT NOT NULL CHECK (rol IN ('meepraten', 'meekijken')),
  wie TEXT, door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, verloopt_op INTEGER NOT NULL,
  max INTEGER NOT NULL, gebruikt INTEGER NOT NULL DEFAULT 0, ingetrokken_op INTEGER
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
  reden TEXT, vraag_nummer INTEGER, vervangt INTEGER,
  PRIMARY KEY (lobby_id, nummer),
  CHECK (soort <> 'afspraak' OR van = 'persoon'),
  CHECK (soort <> 'besluit' OR van = 'persoon'),
  CHECK (aanname = 0 OR soort = 'vraag')
) STRICT;
CREATE TABLE IF NOT EXISTS voortgang (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, tekst TEXT NOT NULL,
  van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')), door TEXT NOT NULL, op INTEGER NOT NULL, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE IF NOT EXISTS hernoemd (
  oud TEXT PRIMARY KEY, nu TEXT NOT NULL, op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS antwoorden (
  id INTEGER PRIMARY KEY, lobby_id TEXT NOT NULL REFERENCES lobbys, vraag_nummer INTEGER NOT NULL,
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS gebeurtenissen (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lobby_id TEXT NOT NULL REFERENCES lobbys, soort TEXT NOT NULL,
  nummer INTEGER, tekst TEXT, van TEXT, door TEXT NOT NULL, computer_id TEXT NOT NULL,
  voor_email TEXT, op INTEGER NOT NULL, ingekort INTEGER NOT NULL DEFAULT 0 CHECK (ingekort IN (0, 1))
) STRICT;
CREATE TABLE IF NOT EXISTS gelezen (
  email TEXT NOT NULL, computer_id TEXT NOT NULL, sessie TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys,
  laatste_id INTEGER NOT NULL, gezien_op INTEGER NOT NULL, herinnerd_op INTEGER,
  PRIMARY KEY (email, computer_id, sessie, lobby_id)
) STRICT;
CREATE TABLE IF NOT EXISTS wekkers (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
  vanaf_id INTEGER NOT NULL, mens_id INTEGER NOT NULL, verwerkt_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, lobby_id)
) STRICT;
CREATE TABLE IF NOT EXISTS wekplekken (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
  vanaf_id INTEGER NOT NULL, mens_id INTEGER NOT NULL, verwerkt_id INTEGER NOT NULL DEFAULT 0, mens_op INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, lobby_id, computer_id)
) STRICT;
CREATE TABLE IF NOT EXISTS computers (
  id TEXT PRIMARY KEY, naam TEXT NOT NULL, op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS koppels (
  code TEXT PRIMARY KEY, naam TEXT, computer_id TEXT NOT NULL, lobby_id TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS programmas (
  computer_id TEXT PRIMARY KEY, soort TEXT NOT NULL CHECK (soort IN ('codex', 'ander')),
  venster INTEGER NOT NULL DEFAULT 0 CHECK (venster IN (0, 1)), gekoppeld INTEGER NOT NULL DEFAULT 0 CHECK (gekoppeld IN (0, 1)), op INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS werk (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, bij TEXT, bezig TEXT,
  vrij INTEGER NOT NULL DEFAULT 0 CHECK (vrij IN (0, 1, 2)), tot INTEGER NOT NULL DEFAULT 0, klaar_op INTEGER, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE IF NOT EXISTS overdrachten (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, tekst TEXT NOT NULL,
  van TEXT NOT NULL, door TEXT NOT NULL, computer_id TEXT NOT NULL, op INTEGER NOT NULL, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE IF NOT EXISTS via (
  gebeurtenis_id INTEGER NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, wie TEXT NOT NULL,
  PRIMARY KEY (gebeurtenis_id, wie)
) STRICT;
CREATE TABLE IF NOT EXISTS getoond (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, email TEXT NOT NULL, computer_id TEXT NOT NULL,
  PRIMARY KEY (lobby_id, nummer, email, computer_id)
) STRICT;
CREATE TABLE IF NOT EXISTS taakpost (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, email TEXT NOT NULL, computer_id TEXT NOT NULL,
  tot INTEGER NOT NULL, stand INTEGER NOT NULL CHECK (stand IN (0, 1, 2, 3)), PRIMARY KEY (lobby_id, nummer, email, computer_id)
) STRICT;
CREATE TABLE IF NOT EXISTS plugins (
  computer_id TEXT PRIMARY KEY, versie TEXT NOT NULL, op INTEGER NOT NULL,
  gemeld TEXT, verteld INTEGER NOT NULL DEFAULT 0 CHECK (verteld IN (0, 1)), sessie TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS eigen_werk (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys, nummer INTEGER NOT NULL, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE IF NOT EXISTS lijst (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, adres TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('meepraten', 'meekijken')),
  wie TEXT, vanzelf INTEGER NOT NULL DEFAULT 0 CHECK (vanzelf IN (0, 1)), ook TEXT, PRIMARY KEY (lobby_id, adres)
) STRICT;
CREATE TABLE IF NOT EXISTS adresboek (
  eigenaar TEXT NOT NULL, wie TEXT NOT NULL, adres TEXT NOT NULL, sinds INTEGER NOT NULL, PRIMARY KEY (eigenaar, wie, adres)
) STRICT;
CREATE TABLE IF NOT EXISTS weigeringen (
  dag TEXT NOT NULL, sleutel TEXT NOT NULL, PRIMARY KEY (dag, sleutel)
) STRICT;
-- Alleen nieuwe tabellen en zonder verwijzing naar lobbys: een oudere hub kent ze niet en moet lobby's kunnen blijven opruimen.
-- Een computer die er op iemands naam bij kwam, tot die iemand kiest (zie kwijt.mjs). niet: welke computers het al weten.
CREATE TABLE IF NOT EXISTS nieuwe_computers (computer_id TEXT PRIMARY KEY, niet TEXT NOT NULL, op INTEGER NOT NULL) STRICT;
-- Wat elke AI per uur deed (zie activiteit.mjs). samen: uren met twee of meer AI's, dat blijft staan.
CREATE TABLE IF NOT EXISTS activiteit (
  uur INTEGER NOT NULL, computer_id TEXT NOT NULL, soort TEXT NOT NULL, laatst_op INTEGER NOT NULL, PRIMARY KEY (uur, computer_id)
) STRICT;
CREATE TABLE IF NOT EXISTS ais (
  computer_id TEXT PRIMARY KEY, soort TEXT NOT NULL, actief_sinds INTEGER NOT NULL, actief_op INTEGER NOT NULL
) STRICT;
-- In welke lobby's hij dat deed: per chat het laatst, en per uur. Zo telt dezelfde AI in twee lobby's voor twee.
CREATE TABLE IF NOT EXISTS chats (
  computer_id TEXT NOT NULL, lobby_id TEXT NOT NULL, actief_op INTEGER NOT NULL, PRIMARY KEY (computer_id, lobby_id)
) STRICT;
CREATE TABLE IF NOT EXISTS chaturen (
  uur INTEGER NOT NULL, computer_id TEXT NOT NULL, lobby_id TEXT NOT NULL, PRIMARY KEY (uur, computer_id, lobby_id)
) STRICT;
CREATE TABLE IF NOT EXISTS samen (uur INTEGER PRIMARY KEY) STRICT;
CREATE TABLE IF NOT EXISTS foute_pogingen (uur INTEGER PRIMARY KEY, aantal INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS raad_pogingen (uur INTEGER PRIMARY KEY, aantal INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS blijvend (naam TEXT PRIMARY KEY, waarde INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS hartslag (id INTEGER PRIMARY KEY CHECK (id = 1), sinds INTEGER NOT NULL, laatst INTEGER NOT NULL) STRICT;
-- Iemand kwam binnen terwijl er veel geraden werd. Alleen de host ziet dit.
CREATE TABLE IF NOT EXISTS verdacht (
  lobby_id TEXT NOT NULL, wie TEXT NOT NULL, computer_id TEXT NOT NULL, op INTEGER NOT NULL, aantal INTEGER NOT NULL,
  bekend INTEGER NOT NULL DEFAULT 0 CHECK (bekend IN (0, 1)), PRIMARY KEY (lobby_id, wie)
) STRICT;
-- Wie eruit ging, met wat hij was: zo kan de host hem terugzetten.
CREATE TABLE IF NOT EXISTS eruit (
  lobby_id TEXT NOT NULL, wie TEXT NOT NULL, rol TEXT NOT NULL, status TEXT NOT NULL, op INTEGER NOT NULL, PRIMARY KEY (lobby_id, wie)
) STRICT;
-- Beheer (zie sessie.mjs). Van de host-sleutel en het koekje alleen de hash.
CREATE TABLE IF NOT EXISTS sessies (
  lobby_id TEXT PRIMARY KEY, nummer INTEGER NOT NULL, begonnen_op INTEGER NOT NULL, code TEXT NOT NULL,
  host_hash BLOB, tot INTEGER NOT NULL DEFAULT 0, computer_id TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS koekjes (hash BLOB PRIMARY KEY, lobby_id TEXT NOT NULL, computer_id TEXT NOT NULL, tot INTEGER NOT NULL) STRICT;
-- Een link waarmee iemand terugkomt na een nieuwe sessie. Met opzet niet links.wie: die link zou een sleutel als die persoon geven.
CREATE TABLE IF NOT EXISTS terug (
  code TEXT PRIMARY KEY, lobby_id TEXT NOT NULL, wie TEXT NOT NULL, rol TEXT NOT NULL, gebruikt_op INTEGER
) STRICT;
-- Een nieuwe sleutel die nog niet gebruikt is (zie sleutels.mjs), en van vervangen sleutels de hash.
CREATE TABLE IF NOT EXISTS wissels (computer_id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, op INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS oude_sleutels (hash BLOB PRIMARY KEY) STRICT;
-- Beheer van de hele hub (zie lijsten.mjs en hubbeheer.mjs). Van de link en het apparaat alleen de hash.
CREATE TABLE IF NOT EXISTS hub_lijsten (soort TEXT NOT NULL CHECK (soort IN ('wie', 'net')), regel TEXT NOT NULL, PRIMARY KEY (soort, regel)) STRICT;
CREATE TABLE IF NOT EXISTS hub_links (hash BLOB PRIMARY KEY, tot INTEGER NOT NULL, gebruikt_op INTEGER, apparaat TEXT) STRICT;
CREATE TABLE IF NOT EXISTS hub_apparaten (
  id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, naam TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, laatst_op INTEGER NOT NULL
) STRICT;
-- Herkennen aan het account (zie herkennen.mjs). Per computer hooguit één kenmerk; van wie het is, zegt de sleutel.
CREATE TABLE IF NOT EXISTS kenmerken (computer_id TEXT PRIMARY KEY, kenmerk TEXT NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS kenmerken_kenmerk ON kenmerken (kenmerk);
CREATE TABLE IF NOT EXISTS aanvragen (
  id TEXT PRIMARY KEY, computer_id TEXT NOT NULL, van TEXT NOT NULL, wie TEXT NOT NULL, kenmerk TEXT NOT NULL,
  getal INTEGER NOT NULL, pogingen INTEGER NOT NULL DEFAULT 0, op INTEGER NOT NULL, uitslag TEXT CHECK (uitslag IN ('ja', 'nee', 'weg'))
) STRICT;
CREATE TABLE IF NOT EXISTS afgewezen (computer_id TEXT NOT NULL, wie TEXT NOT NULL, tot INTEGER, PRIMARY KEY (computer_id, wie)) STRICT;
CREATE TABLE IF NOT EXISTS herken_gemeld (
  aanvraag TEXT NOT NULL, computer_id TEXT NOT NULL, sessie TEXT NOT NULL, verteld INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (aanvraag, computer_id)
) STRICT;
-- Beelden (zie beelden.mjs). Zonder verwijzing naar lobbys, om dezelfde reden als hierboven. Het bestand staat naast de database.
CREATE TABLE IF NOT EXISTS beelden (
  id TEXT PRIMARY KEY, lobby_id TEXT NOT NULL, nummer INTEGER NOT NULL, naam TEXT NOT NULL, soort TEXT, grootte INTEGER NOT NULL,
  sha256 TEXT NOT NULL, bijschrift TEXT, bij INTEGER, door TEXT NOT NULL, computer_id TEXT NOT NULL,
  gemaakt_op INTEGER NOT NULL, verloopt_op INTEGER NOT NULL,
  stand TEXT NOT NULL CHECK (stand IN ('onderweg', 'klaar', 'weg')), ontvangen INTEGER NOT NULL DEFAULT 0
) STRICT;
-- Zo komt een nummer nooit terug, ook niet als de rij weg is.
CREATE TABLE IF NOT EXISTS beeld_tellers (lobby_id TEXT PRIMARY KEY, volgend INTEGER NOT NULL) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS beelden_nummer ON beelden (lobby_id, nummer);
CREATE INDEX IF NOT EXISTS beelden_door ON beelden (door, gemaakt_op);
CREATE INDEX IF NOT EXISTS beelden_stand ON beelden (stand, verloopt_op);
CREATE INDEX IF NOT EXISTS activiteit_op ON activiteit (laatst_op);
CREATE INDEX IF NOT EXISTS gebeurtenissen_lobby ON gebeurtenissen (lobby_id, id);
CREATE INDEX IF NOT EXISTS gebeurtenissen_door ON gebeurtenissen (door);
CREATE INDEX IF NOT EXISTS gebeurtenissen_voor ON gebeurtenissen (voor_email);
CREATE INDEX IF NOT EXISTS deelnemers_email ON deelnemers (email);
CREATE INDEX IF NOT EXISTS sleutels_wie ON sleutels (wie);
CREATE INDEX IF NOT EXISTS links_wie ON links (wie);
CREATE INDEX IF NOT EXISTS lobbys_eigenaar ON lobbys (eigenaar);
CREATE INDEX IF NOT EXISTS antwoorden_vraag ON antwoorden (lobby_id, vraag_nummer);
CREATE INDEX IF NOT EXISTS links_lobby ON links (lobby_id);
CREATE INDEX IF NOT EXISTS gelezen_lobby ON gelezen (lobby_id);
CREATE INDEX IF NOT EXISTS wekkers_lobby ON wekkers (lobby_id);
CREATE INDEX IF NOT EXISTS wekplekken_lobby ON wekplekken (lobby_id);
CREATE INDEX IF NOT EXISTS via_lobby ON via (lobby_id);
-- Een computer weghalen zoekt hierop. Zonder deze staat een volle hub seconden stil bij alles intrekken.
CREATE INDEX IF NOT EXISTS wekkers_computer ON wekkers (computer_id);
CREATE INDEX IF NOT EXISTS wekplekken_computer ON wekplekken (computer_id);
CREATE INDEX IF NOT EXISTS getoond_computer ON getoond (computer_id);
CREATE INDEX IF NOT EXISTS taakpost_computer ON taakpost (computer_id);
CREATE INDEX IF NOT EXISTS koekjes_computer ON koekjes (computer_id);
CREATE INDEX IF NOT EXISTS aanvragen_computer ON aanvragen (computer_id);
CREATE INDEX IF NOT EXISTS herken_gemeld_computer ON herken_gemeld (computer_id);
CREATE INDEX IF NOT EXISTS eigen_werk_email ON eigen_werk (email);
CREATE INDEX IF NOT EXISTS hernoemd_nu ON hernoemd (nu);
CREATE INDEX IF NOT EXISTS lijst_adres ON lijst (adres);
CREATE UNIQUE INDEX IF NOT EXISTS adresboek_adres ON adresboek (eigenaar, adres) WHERE adres <> '';
`;

// Voor wie ook vanuit een tool wordt aangeroepen: die heeft al een transactie.
export const inTransactie = (db, werk) => (db.isTransaction ? werk() : transactie(db, werk));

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
  // Hooguit 2 GB: wat er ook misgaat, de schijf van de server loopt niet vol.
  db.exec(`PRAGMA max_page_count = ${(2 * 1024 ** 3) / 4096}`);
  if (db.prepare('PRAGMA user_version').get().user_version > VERSIE) {
    db.close();
    throw new Error('De database is van een nieuwere versie van de hub. Werk de hub bij.');
  }
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL');
  transactie(db, () => {
    // Pas in de transactie kijken: twee processen kunnen de database tegelijk openen.
    const versie = db.prepare('PRAGMA user_version').get().user_version;
    if (versie === 1) {
      db.exec(`ALTER TABLE gebeurtenissen ADD COLUMN ingekort INTEGER NOT NULL DEFAULT 0 CHECK (ingekort IN (0, 1));
        ALTER TABLE regels ADD COLUMN vervangt INTEGER;
        UPDATE gebeurtenissen SET ingekort = 1 WHERE tekst LIKE '%…' OR tekst LIKE '%… (%)'`);
    }
    // SQLite kan een CHECK niet wijzigen: zet de regels over naar een nieuwe tabel.
    const over = versie === 1 || versie === 2;
    if (over) db.exec('ALTER TABLE regels RENAME TO regels_oud');
    // Oude codes werken niet meer. Wat gelezen is, hing aan het kenmerk van een computer en zegt niets meer.
    if (versie && versie < 4) {
      db.exec(`DROP TABLE IF EXISTS codes; DROP TABLE IF EXISTS gelezen;
        DELETE FROM gebeurtenissen WHERE soort = 'uitnodiging'`);
    }
    db.exec(SCHEMA);
    // Het vaste ja op pushen verdween samen met de rem.
    db.exec('DROP TABLE IF EXISTS pushrechten');
    // Later bij versie 4 gekomen. Een oudere hub van versie 4 merkt er niets van, dus het nummer blijft gelijk.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('werk') WHERE name = 'terug'").get()) db.exec('ALTER TABLE werk ADD COLUMN terug TEXT');
    if (!db.prepare("SELECT 1 FROM pragma_table_info('werk') WHERE name = 'voor'").get()) db.exec('ALTER TABLE werk ADD COLUMN voor TEXT');
    // Wanneer liep er in deze chat voor het laatst een beurt (zie werkt in wekken.mjs)?
    if (!db.prepare("SELECT 1 FROM pragma_table_info('wekplekken') WHERE name = 'bezig_op'").get()) db.exec('ALTER TABLE wekplekken ADD COLUMN bezig_op INTEGER');
    // Voor welk programma is deze koppelcode? Een oudere hub noemt zijn kolommen en merkt er niets van.
    if (!db.prepare("SELECT 1 FROM pragma_table_info('koppels') WHERE name = 'soort'").get()) db.exec('ALTER TABLE koppels ADD COLUMN soort TEXT');
    if (!db.prepare("SELECT 1 FROM pragma_table_info('wekkers') WHERE name = 'verwerkt_id'").get()) {
      db.exec('ALTER TABLE wekkers ADD COLUMN verwerkt_id INTEGER NOT NULL DEFAULT 0');
    }
    // Sinds iemand meer computers kan hebben, is er een wekplek per computer. De oude tabel blijft staan voor een oudere hub.
    db.exec(`INSERT OR IGNORE INTO wekplekken (email, lobby_id, computer_id, sessie, vanaf_id, mens_id, verwerkt_id)
      SELECT email, lobby_id, computer_id, sessie, vanaf_id, mens_id, verwerkt_id FROM wekkers`);
    // Werk dat iemand onder een oudere hub aannam, hoort bij de computer waar zijn chat toen was.
    db.exec(`INSERT OR IGNORE INTO werk (lobby_id, nummer, bij, bezig, tot)
      SELECT o.lobby_id, o.nummer, w.computer_id, CASE WHEN r.stand = 'bezig' THEN w.computer_id END, (SELECT coalesce(max(id), 0) FROM gebeurtenissen)
      FROM eigen_werk o JOIN regels r ON r.lobby_id = o.lobby_id AND r.nummer = o.nummer
      LEFT JOIN wekkers w ON w.lobby_id = o.lobby_id AND w.email = o.email`);
    if (over) {
      const kolommen = db.prepare('PRAGMA table_info(regels)').all().map((k) => k.name).join(', ');
      db.exec(`INSERT INTO regels (${kolommen}) SELECT ${kolommen} FROM regels_oud; DROP TABLE regels_oud`);
    }
    // Ook later bij versie 4. Pas na het overzetten hierboven: regels_oud heeft deze kolom niet.
    // plek: waar de naam van een computer van komt (zie plek.mjs). computer_id: vanaf welke computer iets geschreven is.
    for (const [tabel, kolom] of [['computers', 'plek'], ['regels', 'computer_id'], ['voortgang', 'computer_id'], ['antwoorden', 'computer_id']]) {
      if (!db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} ADD COLUMN ${kolom} TEXT`);
    }
    db.exec(`PRAGMA user_version = ${VERSIE}`);
  });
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

export const heeftUitnodiging = (ctx) => mijnLobbys(ctx).some((l) => l.status === 'open' && l.deelname === 'uitgenodigd');

// Wat de keuze achter /lobby nodig heeft, nieuwste eerst.
export const menu = (ctx) => ({
  wie: ctx.email,
  host: ctx.host,
  lobbys: mijnLobbys(ctx).filter((l) => l.status === 'open').reverse().slice(0, 20)
    .map(({ id, naam, eigenaar, rol, deelname }) => ({ id, naam, eigenaar, rol, uitgenodigd: deelname === 'uitgenodigd' })),
});

export const toonCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

const alsLink = (rij) => ({
  code: toonCode(rij.code), rol: rij.rol, wie: rij.wie, max: rij.max, gebruikt: rij.gebruikt, verlooptOp: rij.verloopt_op,
});

// Een link voor een lobby is voor 10 mensen, een persoonlijke link (zonder lobby) werkt één keer.
export function nieuweLink(db, nu, { lobby = null, rol = 'meepraten', wie = null, door, duur = DAG, max = lobby ? 10 : 1 }) {
  let code = willekeurig(8, LINK_TEKENS);
  while (db.prepare('SELECT 1 FROM links WHERE code = ?').get(code)) code = willekeurig(8, LINK_TEKENS);
  return alsLink(db.prepare(`INSERT INTO links (code, lobby_id, rol, wie, door, gemaakt_op, verloopt_op, max)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`).get(code, lobby, rol, wie, door, nu, nu + duur, max));
}

export function geldigeLink(db, nu, lobbyId, rol) {
  const rij = db.prepare(`SELECT * FROM links WHERE lobby_id = ? AND rol = ? AND ingetrokken_op IS NULL AND verloopt_op > ? AND gebruikt < max
    AND code NOT IN (SELECT code FROM terug) ORDER BY gemaakt_op DESC, rowid DESC`).get(lobbyId, rol, nu);
  return rij ? alsLink(rij) : null;
}

// Alle links om te delen van een lobby, of alleen die van één rol. Een terug-link hoort bij één persoon (zie trekTerugIn).
export const trekLinksIn = (db, nu, lobbyId, rol = null) => db.prepare(`UPDATE links SET ingetrokken_op = :nu
  WHERE lobby_id = :lobby AND ingetrokken_op IS NULL AND rol = coalesce(:rol, rol) AND code NOT IN (SELECT code FROM terug)`)
  .run({ nu, lobby: lobbyId, rol }).changes;

// De terug-links van een lobby, of die van één persoon. Haal een rij uit terug nooit weg zonder dit: dan was het een gewone link.
export const trekTerugIn = (db, nu, lobbyId, wie = null) => db.prepare(`UPDATE links SET ingetrokken_op = :nu
  WHERE ingetrokken_op IS NULL AND code IN (SELECT code FROM terug WHERE lobby_id = :lobby AND wie = coalesce(:wie, wie))`)
  .run({ nu, lobby: lobbyId, wie });

// Iemand gaat eruit, ook als hij alleen nog terug kon komen. Wat hij was, blijft bewaard. Geeft false als hij er niet was.
export function haalEruit(db, nu, lobbyId, wie) {
  const oud = db.prepare('SELECT rol, status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobbyId, wie)
    ?? db.prepare("SELECT rol, 'uitgenodigd' AS status FROM terug WHERE lobby_id = ? AND wie = ? AND gebruikt_op IS NULL").get(lobbyId, wie);
  if (!oud) return false;
  db.prepare('INSERT OR REPLACE INTO eruit (lobby_id, wie, rol, status, op) VALUES (?, ?, ?, ?, ?)').run(lobbyId, wie, oud.rol, oud.status, nu);
  db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email = ?').run(lobbyId, wie);
  trekTerugIn(db, nu, lobbyId, wie);
  db.prepare('DELETE FROM terug WHERE lobby_id = ? AND wie = ?').run(lobbyId, wie);
  return true;
}

export const lobbyVol = (db, lobbyId) => db.prepare('SELECT count(*) AS n FROM deelnemers WHERE lobby_id = ?').get(lobbyId).n >= 50;

// Namen komen van anderen, dus de lijst staat binnen de afbakening.
const opsomming = (lobbys) => afbakenen(lobbys.map((l) => `"${l.naam}" (${l.id}), eigenaar ${l.eigenaar}${
  l.deelname === 'actief' ? '' : ', uitnodiging'}${l.status === 'open' ? '' : ', gesloten'}`));

const liefst = (lijst, past) => (lijst.some(past) ? lijst.filter(past) : lijst);

export function vindLobby(ctx, verwijzing, { meedoen = false } = {}) {
  const mijn = mijnLobbys(ctx);
  const gezocht = verwijzing.toLowerCase();
  const opId = mijn.find((l) => l.id === gezocht);
  if (opId) return opId;
  let opNaam = mijn.filter((l) => l.naam.toLowerCase() === gezocht);
  // Een uitnodiging mag je eigen lobby niet in de weg zitten, en een gesloten lobby de open niet.
  // Bij join niet kiezen: je mag nooit ongemerkt in de lobby van een ander stappen.
  if (!meedoen) opNaam = liefst(liefst(opNaam, (l) => l.deelname === 'actief'), (l) => l.status === 'open');
  if (!opNaam.length) fout('Deze lobby bestaat niet, of je hebt geen toegang.');
  if (opNaam.length > 1) fout(`Deze naam komt vaker voor. Gebruik het id:\n${opsomming(opNaam)}`);
  return opNaam[0];
}

// Bij welke open lobby hoort dit verzoek? Niet te zeggen: niets.
export function lobbyBij(ctx, verwijzing) {
  const open = openLobbys(ctx);
  if (typeof verwijzing !== 'string' || !verwijzing) return open.length === 1 ? open[0].id : undefined;
  const gezocht = verwijzing.toLowerCase();
  const opNaam = open.filter((l) => l.naam.toLowerCase() === gezocht);
  return (open.find((l) => l.id === gezocht) ?? (opNaam.length === 1 ? opNaam[0] : undefined))?.id;
}

export function kiesLobby(ctx, verwijzing) {
  if (verwijzing) return vindLobby(ctx, verwijzing);
  const open = openLobbys(ctx);
  if (!open.length) {
    const dicht = mijnLobbys(ctx).filter((l) => l.status === 'gesloten' && l.deelname === 'actief').slice(-10);
    fout(dicht.length ? `Je hebt geen open lobby. Gesloten lobby's lees je met het id:\n${opsomming(dicht)}` : 'Je zit nog niet in een lobby.');
  }
  if (open.length > 1) fout(`Kies een lobby:\n${opsomming(open)}`);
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
export function voorSchrijven(ctx, verwijzing, rol) {
  const lobby = kiesLobby(ctx, verwijzing);
  eisRol(lobby, rol);
  eisOpen(lobby);
  return lobby;
}

// Uitgenodigd is genoeg: je verdeelt het werk al voordat de ander binnen is. De eigenaar mag ook een naam noemen die
// er nog niet is: de eerste die zo binnenkomt, krijgt het. Dan komt die naam terug, zodat het erbij gezegd wordt.
function eisDeelnemer({ db, email }, lobby, wie) {
  const rij = db.prepare('SELECT rol FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobby.id, wie);
  if (rij?.rol === 'meekijken') fout(`${wie} kijkt alleen mee en kan dit niet oppakken.`);
  if (rij) return null;
  if (lobby.eigenaar === email && wie.includes('@')) {
    fout(`${wie} doet nog niet mee. Gebruik hier een voornaam: wie onder die naam binnenkomt, krijgt het.`);
  }
  if (lobby.eigenaar !== email || BEZETTE_NAMEN.has(wie)) fout(`${wie} doet niet mee in deze lobby.`);
  return wie;
}

// De hub zet zijn eigen woorden in voorop en erbij. Alleen de vrije tekst ertussen wordt korter, en dat onthouden we.
export function gebeurtenis(ctx, lobbyId, { soort, nummer = null, tekst = null, voorop = '', erbij = '', van = null, voorEmail = null }) {
  const ruimte = 500 - voorop.length - erbij.length;
  const heel = tekst === null ? null : eenRegel(tekst);
  // Van wie kan dit eigenlijk komen? Ook bij wie nog maar één computer heeft: hij kan er later een koppelen.
  const via = nummer !== null ? invloedVan(ctx, lobbyId) : [];
  const { lastInsertRowid } = ctx.db.prepare(`INSERT INTO gebeurtenissen (lobby_id, soort, nummer, tekst, van, door, computer_id, voor_email, op, ingekort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(lobbyId, soort, nummer, heel === null ? null : `${voorop}${kort(heel, ruimte)}${erbij}`, van, ctx.email, ctx.computerId, voorEmail, ctx.nu,
      Number(heel !== null && [...heel].length > ruimte));
  for (const wie of via) ctx.db.prepare('INSERT INTO via (gebeurtenis_id, lobby_id, wie) VALUES (?, ?, ?)').run(lastInsertRowid, lobbyId, wie);
}

// Waar iemand nu mee bezig is, of wat eruit kwam. Alleen het laatste blijft staan.
function zetVoortgang({ db, nu, email, computerId }, lobbyId, nummer, tekst, van) {
  db.prepare('INSERT OR REPLACE INTO voortgang (lobby_id, nummer, tekst, van, door, op, computer_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(lobbyId, nummer, tekst, van, email, nu, computerId);
}

// Wat een ander nodig heeft om een taak over te nemen. Er is er één per taak: wie verdergaat, werkt dezelfde bij.
export const overdrachtVan = (db, lobbyId, nummer) => db.prepare('SELECT * FROM overdrachten WHERE lobby_id = ? AND nummer = ?').get(lobbyId, nummer);

function zetOverdracht({ db, nu, email, computerId }, lobbyId, nummer, tekst, van) {
  db.prepare('INSERT OR REPLACE INTO overdrachten (lobby_id, nummer, tekst, van, door, computer_id, op) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(lobbyId, nummer, tekst, van, email, computerId, nu);
}

function nieuweRegel(ctx, lobby, { soort, tekst, van, erbij, ...rest }) {
  const { db, nu, email } = ctx;
  // De laatste 100 regels zijn voor de eigenaar: een ander mag de lobby niet voor hem op slot zetten.
  const max = lobby.eigenaar === email ? 500 : 400;
  if (db.prepare('SELECT count(*) AS n FROM regels WHERE lobby_id = ?').get(lobby.id).n >= max) fout('Deze lobby zit vol.');
  const { nummer } = db.prepare('UPDATE lobbys SET volgend_nummer = volgend_nummer + 1 WHERE id = ? RETURNING volgend_nummer - 1 AS nummer')
    .get(lobby.id);
  const rij = {
    lobby_id: lobby.id, nummer, soort, tekst, van, door: email, gemaakt_door: email, gemaakt_op: nu, gewijzigd_op: nu,
    wie: null, stand: null, voor: null, aanname: 0, status: null, reden: null, vraag_nummer: null, vervangt: null, computer_id: ctx.computerId, ...rest,
  };
  const kolommen = Object.keys(rij);
  db.prepare(`INSERT INTO regels (${kolommen.join(', ')}) VALUES (${kolommen.map((k) => `:${k}`).join(', ')})`).run(rij);
  const voorop = rij.aanname ? 'aanname: ' : rij.stand ? `[${rij.stand}] ` : '';
  gebeurtenis(ctx, lobby.id, { soort, nummer, van, voorEmail: rij.wie ?? rij.voor, tekst, voorop, erbij });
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

// De hub kent iemand als er een sleutel voor is. Je moet hem ook zelf kennen, van een lobby waar je samen in zat of uit je adresboek:
// iedereen mag hier een lobby starten, en een vreemde hoort niet wie er nog meer zijn.
export const kent = ({ db, email }, wie) => Boolean(db.prepare('SELECT 1 FROM sleutels WHERE wie = ? AND ingetrokken_op IS NULL').get(wie))
  && Boolean(db.prepare(`SELECT 1 FROM deelnemers a JOIN deelnemers b ON b.lobby_id = a.lobby_id
    WHERE a.email = :ik AND b.email = :wie AND b.status = 'actief'
    UNION ALL SELECT 1 FROM adresboek WHERE eigenaar = :ik AND wie = :wie AND adres <> ''`).get({ ik: email, wie }));

// Noemt iemand een naam van vroeger, dan bedoelt hij wie nu anders heet. Alleen als hij die persoon kent.
export function nuHeet(ctx, wie) {
  const nu = ctx.db.prepare('SELECT nu FROM hernoemd WHERE oud = ?').get(wie)?.nu;
  return nu && (nu === ctx.email || kent(ctx, nu)) ? nu : wie;
}

// Heet iemand die je kent hier net anders, zoals ben-2? Alleen uit je eigen lobby's.
export const lijktOp = ({ db, email }, naam) => db.prepare(`SELECT DISTINCT b.email AS wie FROM deelnemers a
  JOIN deelnemers b ON b.lobby_id = a.lobby_id AND b.status = 'actief' AND b.email <> a.email WHERE a.email = ? ORDER BY b.email`).all(email)
  .map((d) => d.wie).filter((wie) => wie.startsWith(`${naam}-`) && /^\d+$/.test(wie.slice(naam.length + 1))).slice(0, 3);

function zetDeelnemer(ctx, lobby, { wie, rol }) {
  const { db, nu } = ctx;
  if (wie === lobby.eigenaar) fout('Je bent zelf de eigenaar.');
  if (rol === 'geen') {
    if (!haalEruit(db, nu, lobby.id, wie)) fout(`${wie} staat niet in deze lobby.`);
    db.prepare('DELETE FROM lijst WHERE lobby_id = ? AND wie = ?').run(lobby.id, wie);
    // Anders is diegene met een oude link zo weer binnen.
    trekLinksIn(db, nu, lobby.id);
    return { wie, rol, was: 'weg' };
  }
  const oud = db.prepare('SELECT status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobby.id, wie);
  if (oud) {
    db.prepare('UPDATE deelnemers SET rol = ? WHERE lobby_id = ? AND email = ?').run(rol, lobby.id, wie);
  } else {
    if (!kent(ctx, wie)) fout(`Ik ken hier geen "${wie}". Deel de link met diegene.`);
    if (lobbyVol(db, lobby.id)) fout('Deze lobby zit vol.');
    db.prepare("INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, ?, 'uitgenodigd')").run(lobby.id, wie, rol);
  }
  db.prepare('DELETE FROM eruit WHERE lobby_id = ? AND wie = ?').run(lobby.id, wie);
  return { wie, rol, was: oud?.status === 'actief' ? 'actief' : 'uitgenodigd' };
}

export function start(ctx, { naam, doel, van }) {
  const { db, nu, email } = ctx;
  if (!ctx.host) fout(STARTEN_MAG_NIET);
  const open = db.prepare("SELECT count(*) AS n FROM lobbys WHERE eigenaar = ? AND status = 'open'").get(email).n;
  if (open >= 50) fout("Je hebt te veel open lobby's. Sluit er eerst een.");
  let id = willekeurig(8);
  while (db.prepare('SELECT 1 FROM lobbys WHERE id = ?').get(id)) id = willekeurig(8);
  db.prepare("INSERT INTO lobbys (id, naam, eigenaar, status, volgend_nummer, gemaakt_op) VALUES (?, ?, ?, 'open', 1, ?)")
    .run(id, naam, email, nu);
  db.prepare("INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, 'eigenaar', 'actief')").run(id, email);
  nieuweRegel(ctx, { id, naam, eigenaar: email }, { soort: 'doel', tekst: doel, van });
  // Lege lobby's worden later opgeruimd. Zo loopt het aantal gestarte lobby's nooit terug.
  db.prepare("INSERT INTO blijvend (naam, waarde) VALUES ('lobbys', 1) ON CONFLICT (naam) DO UPDATE SET waarde = waarde + 1").run();
  return { id, naam, link: nieuweLink(db, nu, { lobby: id, door: email }) };
}

// Zet iemand als deelnemer in de lobby, via join of via een link. Wie al is uitgenodigd, houdt die rol.
export function komtBinnen(ctx, lobbyId, rol) {
  const { db, email } = ctx;
  const oud = db.prepare('SELECT rol, status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobbyId, email);
  if (oud?.status === 'actief') return oud.rol;
  const nieuwGezicht = !db.prepare("SELECT 1 FROM gebeurtenissen WHERE lobby_id = ? AND soort = 'meedoen' AND door = ?").get(lobbyId, email);
  db.prepare('DELETE FROM eruit WHERE lobby_id = ? AND wie = ?').run(lobbyId, email);
  db.prepare(`INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, ?, 'actief')
    ON CONFLICT (lobby_id, email) DO UPDATE SET status = 'actief'`).run(lobbyId, email, oud?.rol ?? rol);
  gebeurtenis(ctx, lobbyId, { soort: 'meedoen' });
  if (!oud) neemWerkOver(ctx, lobbyId);
  if (nieuwGezicht) meldVerdacht(ctx, lobbyId);
  return oud?.rol ?? rol;
}

// De host krijgt alleen de feiten. Zijn AI vertelt het in eigen woorden.
export const hubBericht = (db, nu, lobby, { soort, tekst = null, voorEmail = null }) =>
  gebeurtenis({ db, nu, email: lobby.eigenaar, computerId: HUB }, lobby.id, { soort, tekst, voorEmail });

function meldVerdacht({ db, nu, email, computerId }, lobbyId) {
  const lobby = db.prepare('SELECT id, eigenaar FROM lobbys WHERE id = ?').get(lobbyId);
  // De laatste 24 uur, dit uur meegeteld.
  const sinds = nu - 23 * 3_600_000;
  if (lobby.eigenaar === email || foutSinds(db, sinds, 'raad_pogingen') < VERDACHT_VANAF) return;
  const aantal = foutSinds(db, sinds);
  db.prepare('INSERT OR REPLACE INTO verdacht (lobby_id, wie, computer_id, op, aantal) VALUES (?, ?, ?, ?, ?)').run(lobbyId, email, computerId, nu, aantal);
  hubBericht(db, nu, lobby, {
    soort: 'verdacht', voorEmail: lobby.eigenaar,
    tekst: `${email} kwam binnen en zat hier nog nooit. In de 24 uur daarvoor is ${aantal} keer een foute sleutel of code geprobeerd op deze hub.`,
  });
}

const deedMee = (db, lobbyId, wie) => Boolean(db.prepare(`SELECT 1 FROM deelnemers WHERE lobby_id = :lobby AND email = :wie
  UNION ALL SELECT 1 FROM gebeurtenissen WHERE lobby_id = :lobby AND soort = 'meedoen' AND door = :wie LIMIT 1`).get({ lobby: lobbyId, wie }));

// De eigenaar zette werk klaar voor "sanne", maar elders in de hub was er al een Sanne, dus deze heet sanne-2.
function neemWerkOver({ db, email }, lobbyId) {
  const bedoeld = email.replace(/-\d+$/, '');
  if (bedoeld === email || deedMee(db, lobbyId, bedoeld)) return;
  for (const [tabel, veld] of [['regels', 'wie'], ['regels', 'voor'], ['gebeurtenissen', 'voor_email']]) {
    db.prepare(`UPDATE ${tabel} SET ${veld} = ? WHERE lobby_id = ? AND ${veld} = ?`).run(email, lobbyId, bedoeld);
  }
}

export function join(ctx, { lobby: verwijzing }) {
  const lobby = vindLobby(ctx, verwijzing, { meedoen: true });
  if (lobby.deelname === 'actief') return lobby;
  eisOpen(lobby);
  komtBinnen(ctx, lobby.id, lobby.rol);
  return { ...lobby, deelname: 'actief' };
}

export const nodigLinkUit = ({ db, nu, email }, lobby, rol = 'meepraten') =>
  geldigeLink(db, nu, lobby.id, rol) ?? nieuweLink(db, nu, { lobby: lobby.id, rol, door: email });

// Zonder wie: de link om te delen. Met wie: iemand die de hub al kent uitnodigen, een rol wijzigen of weghalen.
export function nodigUit(ctx, { lobby: verwijzing, wie, rol, nieuw }) {
  const { db, nu } = ctx;
  const lobby = voorSchrijven(ctx, verwijzing, 'eigenaar');
  if (!wie) {
    if (rol === 'geen') fout('Veld "wie" ontbreekt.');
    const als = rol ?? 'meepraten';
    if (nieuw) trekLinksIn(db, nu, lobby.id, als);
    return { link: nodigLinkUit(ctx, lobby, als) };
  }
  if (nieuw) fout('Veld "nieuw" klopt niet.');
  const uit = zetDeelnemer(ctx, lobby, { wie, rol: rol ?? 'meepraten' });
  if (uit.rol === 'meepraten') {
    const heeftWerk = db.prepare("SELECT 1 FROM regels WHERE lobby_id = ? AND soort = 'verdeling' AND vervallen = 0 AND wie = ?").get(lobby.id, wie);
    return { ...uit, zonderWerk: uit.was === 'uitgenodigd' && !heeftWerk };
  }
  // Wie weg is of alleen meekijkt, maakt zijn werk niet meer af. De eigenaar hoort meteen wat er blijft liggen.
  const blijftLiggen = (waar) => db.prepare(`SELECT nummer FROM regels WHERE lobby_id = ? AND vervallen = 0 AND ${waar} ORDER BY nummer`)
    .all(lobby.id, wie).map((r) => r.nummer);
  return { ...uit, werk: blijftLiggen("stand <> 'klaar' AND wie = ?"), vragen: blijftLiggen("status = 'open' AND voor = ?") };
}

const MET_OVERDRACHT = 'met overdracht';
const metErbij = (...delen) => ({ erbij: delen.filter(Boolean).map((deel) => ` | ${deel}`).join('') });

// Een afspraak van een AI is nooit een afspraak: hij wordt een aanname bij de open vragen.
export function noteer(ctx, velden) {
  const { soort, tekst, van, wie, stand, voortgang, overdracht, computer, vervallen } = velden;
  let { nummer } = velden;
  const lobby = voorSchrijven(ctx, velden.lobby, soort === 'doel' ? 'eigenaar' : 'meepraten');
  if (soort !== 'verdeling' && wie !== undefined) fout('Veld "wie" klopt niet.');
  if (soort !== 'verdeling' && stand !== undefined) fout('Veld "stand" klopt niet.');
  if (soort !== 'verdeling' && voortgang !== undefined) fout('Veld "voortgang" klopt niet.');
  if (soort !== 'verdeling' && overdracht !== undefined) fout('Veld "overdracht" klopt niet.');
  if (soort !== 'verdeling' && computer !== undefined) fout('Veld "computer" klopt niet.');
  if (soort === 'doel' && vervallen) fout('Veld "vervallen" klopt niet.');
  const nogNiet = wie ? eisDeelnemer(ctx, lobby, wie) : null;
  const wijs = (n, voorWie, hoe) => {
    if (computer === undefined) return null;
    if (voorWie !== ctx.email) fout('Een computer aanwijzen kan alleen bij een taak van je gebruiker zelf.');
    return wijsAan(ctx, lobby.id, n, computer, hoe, fout);
  };
  const voorstel = soort === 'afspraak' && van === 'ai';
  // Er is precies één doel: zonder nummer vervang je het.
  if (soort === 'doel' && nummer === undefined && tekst) {
    nummer = ctx.db.prepare("SELECT max(nummer) AS n FROM regels WHERE lobby_id = ? AND soort = 'doel'").get(lobby.id).n ?? undefined;
  }

  if (nummer === undefined) {
    if (vervallen) fout('Veld "vervallen" klopt niet.');
    if (!tekst) fout('Veld "tekst" ontbreekt.');
    if (voorstel) return { uitkomst: 'voorstel', nummer: openVraag(ctx, lobby, { tekst, van, aanname: 1 }) };
    if (soort === 'aanname') return { uitkomst: 'aanname', nummer: openVraag(ctx, lobby, { tekst, van, aanname: 1 }) };
    const werk = soort === 'verdeling' ? { wie: wie ?? ctx.email, stand: stand ?? 'te doen' } : {};
    const nieuwe = nieuweRegel(ctx, lobby, { soort, tekst, van, ...werk, ...metErbij(overdracht && MET_OVERDRACHT) });
    if (soort === 'verdeling') {
      wijs(nieuwe, werk.wie, werk.stand);
      volgTaak(ctx, lobby.id, nieuwe, { ...werk, inhoud: true });
      if (werk.wie === ctx.email && werk.stand === 'bezig') pakTaak(ctx, lobby.id, nieuwe, fout);
    }
    if (voortgang) zetVoortgang(ctx, lobby.id, nieuwe, voortgang, van);
    if (overdracht) zetOverdracht(ctx, lobby.id, nieuwe, overdracht, van);
    return { uitkomst: 'nieuw', soort, nogNiet, nummer: nieuwe };
  }

  const regel = zoekRegel(ctx, lobby, nummer);
  const zelfdeSoort = soort === 'aanname' ? regel.aanname === 1 : regel.soort === soort;
  if (!zelfdeSoort) fout(`Nummer #${nummer} is geen ${soort}.`);
  if (tekst === undefined && wie === undefined && stand === undefined && voortgang === undefined && overdracht === undefined && computer === undefined && vervallen === undefined) fout('Veld "tekst" ontbreekt.');

  const eigen = regel.gemaakt_door === ctx.email || (regel.soort === 'verdeling' && regel.wie === ctx.email);
  const magWijzigen = eigen || lobby.rol === 'eigenaar';

  if (voorstel) {
    if (tekst === undefined && !vervallen) fout('Veld "tekst" ontbreekt.');
    const wat = vervallen ? ['laten vervallen', tekst].filter(Boolean).join(': ') : tekst;
    const vanAnder = magWijzigen ? null : regel.gemaakt_door;
    return { uitkomst: 'voorstel', bij: nummer, vanAnder, nummer: openVraag(ctx, lobby, { tekst: `Voorstel bij #${nummer}: ${wat}`, van, aanname: 1 }) };
  }

  // Een taak die de gebruiker nog niet zag, is hier dicht. Dan kan zijn AI er hier ook niets mee.
  if (soort === 'verdeling' && !heeftPlugin(ctx) && post(ctx, lobby, false).dicht.has(nummer)) {
    fout(`Je gebruiker zag #${nummer} nog niet. Dat kan alleen in een chat op een computer met de lobby-plugin.`);
  }
  if (!magWijzigen) {
    fout(`Deze regel is van ${regel.gemaakt_door}. Alleen die persoon of de eigenaar kan hem wijzigen.`);
  }
  if (regel.status === 'besloten') fout(`Vraag #${nummer} is al besloten.`);

  const andereTekst = tekst !== undefined && tekst !== regel.tekst;
  // Een antwoord hoort bij de tekst zoals die was. Anders staat iemands akkoord ineens onder iets anders.
  if (andereTekst && regel.aanname
    && ctx.db.prepare('SELECT 1 FROM antwoorden WHERE lobby_id = ? AND vraag_nummer = ?').get(lobby.id, nummer)) {
    fout(`Op #${nummer} is al geantwoord. Zet een nieuwe aanname neer.`);
  }

  // "van" en "door" horen bij wat er staat: de tekst, en bij een taak ook wie hem doet.
  // Dezelfde tekst met van "persoon" op een regel van een AI is het ja van de gebruiker.
  const volgt = andereTekst || (wie !== undefined && wie !== regel.wie)
    || (van === 'persoon' && regel.van === 'ai' && tekst === regel.tekst);
  const nieuw = {
    tekst: tekst ?? regel.tekst,
    van: volgt ? van : regel.van,
    door: volgt ? ctx.email : regel.door,
    computer_id: volgt ? ctx.computerId : regel.computer_id,
    wie: wie ?? regel.wie,
    stand: stand ?? regel.stand,
    vervallen: vervallen === undefined ? regel.vervallen : Number(vervallen),
  };
  const bedoeld = wijs(nummer, nieuw.wie, nieuw.stand);
  // Eraan beginnen kan ook als de stand al op bezig stond, bijvoorbeeld door een computer die nu weg is.
  const begint = regel.soort === 'verdeling' && stand === 'bezig' && nieuw.wie === ctx.email && !nieuw.vervallen && pakTaak(ctx, lobby.id, nummer, fout);
  const verder = voortgang !== undefined
    && ctx.db.prepare('SELECT tekst FROM voortgang WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer)?.tekst !== voortgang;
  const vorige = overdrachtVan(ctx.db, lobby.id, nummer);
  const over = overdracht !== undefined && vorige?.tekst !== overdracht;
  // Kan er iets van een ander in staan, dan telt het als een andere tekst: een eerder ja geldt dan niet meer (zie computers.mjs).
  const andereInhoud = andereTekst || (over && (ctx.losProgramma || schreefEenAnder(ctx, lobby.id)));
  if (!verder && !over && !begint && !bedoeld && Object.entries(nieuw).every(([kolom, waarde]) => regel[kolom] === waarde)) return { uitkomst: 'niets', nummer, vorige };
  if (verder) zetVoortgang(ctx, lobby.id, nummer, voortgang, van);
  if (over) zetOverdracht(ctx, lobby.id, nummer, overdracht, van);
  ctx.db.prepare(`UPDATE regels SET tekst = :tekst, van = :van, door = :door, computer_id = :computer_id, wie = :wie, stand = :stand,
    vervallen = :vervallen, gewijzigd_op = :nu WHERE lobby_id = :lobby AND nummer = :nummer`)
    .run({ ...nieuw, nu: ctx.nu, lobby: lobby.id, nummer });
  if (regel.soort === 'verdeling') {
    volgTaak(ctx, lobby.id, nummer, { wie: nieuw.wie, stand: nieuw.stand, inhoud: andereInhoud || nieuw.wie !== regel.wie });
  }
  // Is het af, of veranderde een ander het, dan is het niet meer het werk dat de gebruiker oppakte (zie wekken.mjs).
  ctx.db.prepare('DELETE FROM eigen_werk WHERE lobby_id = ? AND nummer = ? AND (email <> ? OR ? = 1)')
    .run(lobby.id, nummer, ctx.email, Number(nieuw.stand === 'klaar' || nieuw.vervallen === 1 || nieuw.wie !== ctx.email));
  // De stand vóór de vrije tekst, anders is die na te maken.
  const voorop = `${andereInhoud ? 'gewijzigd: ' : ''}${nieuw.vervallen ? 'vervallen: ' : ''}${nieuw.stand ? `[${nieuw.stand}] ` : ''}`;
  gebeurtenis(ctx, lobby.id, { soort: regel.soort, nummer, van, voorEmail: nieuw.wie ?? regel.voor, tekst: verder ? `${kort(nieuw.tekst, 150)} | voortgang: ${voortgang}` : nieuw.tekst, voorop, ...metErbij(over && MET_OVERDRACHT, bedoeld) });
  return { uitkomst: 'bijgewerkt', nummer, nogNiet, vorige };
}

// bij: de taak waar de vraag over gaat. Zo komt hij bij de computer die daaraan werkt.
// computer: de vraag is voor die ene computer, van wie in voor staat. Zonder voor is dat de gebruiker zelf.
export function vraag(ctx, { lobby: verwijzing, tekst, van, voor, bij, computer }) {
  const lobby = voorSchrijven(ctx, verwijzing, 'meepraten');
  if (bij !== undefined) zoekSoort(ctx, lobby, bij, 'verdeling');
  const eenComputer = computer !== undefined && naamVan(computer) !== ELKE;
  const wie = voor ?? (eenComputer ? ctx.email : null);
  const nogNiet = wie ? eisDeelnemer(ctx, lobby, wie) : null;
  const gekozen = eenComputer ? zoekComputer(ctx, wie, computer, fout) : null;
  const erbij = metErbij(gekozen && `voor computer ${gekozen.naam}`);
  const nummer = openVraag(ctx, lobby, { tekst, van, voor: wie, vraag_nummer: bij ?? null, ...erbij });
  if (gekozen) richtVraag(ctx, lobby.id, nummer, gekozen.id);
  return { nummer, nogNiet };
}

export function antwoord(ctx, { lobby: verwijzing, nummer, tekst: kaal, van, aanname }) {
  const { db, nu, email } = ctx;
  const lobby = voorSchrijven(ctx, verwijzing, 'meepraten');
  const regel = zoekSoort(ctx, lobby, nummer, 'vraag');
  if (regel.vervallen) fout(`Nummer #${nummer} bestaat niet.`);
  if (regel.status === 'besloten') fout(`Vraag #${nummer} is al besloten.`);
  const tekst = aanname ? `Aanname: ${kaal}` : kaal;
  // Een aanname blijft open tot de eigenaar besluit. Een vraag voor één persoon sluit alleen een antwoord van dat adres,
  // ook van zijn AI: een feit mag die zelf beantwoorden. Is die persoon er nog niet, weg of kijkt hij alleen mee, dan de eigenaar.
  const kan = regel.voor
    && db.prepare("SELECT 1 FROM deelnemers WHERE lobby_id = ? AND email = ? AND rol <> 'meekijken' AND status = 'actief'").get(lobby.id, regel.voor);
  const wacht = regel.voor && (kan ? regel.voor : lobby.eigenaar);
  const aantal = db.prepare(`SELECT count(*) AS alle, count(*) FILTER (WHERE door = ?) AS eigen FROM antwoorden
    WHERE lobby_id = ? AND vraag_nummer = ?`).get(email, lobby.id, nummer);
  // Eén persoon mag een vraag niet voor de rest op slot zetten.
  if (aantal.eigen >= 20) fout(`Je hebt al 20 keer geantwoord op #${nummer}.`);
  // Op wie de vraag wacht, kan er altijd nog bij: anders houden anderen hem voorgoed open.
  if (aantal.alle >= 50 && email !== wacht) fout('Deze lobby zit vol.');
  db.prepare('INSERT INTO antwoorden (lobby_id, vraag_nummer, tekst, van, door, gemaakt_op, computer_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(lobby.id, nummer, tekst, van, email, nu, ctx.computerId);
  // Een antwoord dat zelf een aanname is, sluit niets: er koos nog geen mens.
  const sluit = !aanname && !regel.aanname && (!wacht || wacht === email);
  if (sluit) db.prepare("UPDATE regels SET status = 'beantwoord', gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?").run(nu, lobby.id, nummer);
  // Een antwoord is vooral nieuws voor wie de vraag stelde.
  gebeurtenis(ctx, lobby.id, { soort: 'antwoord', nummer, tekst, van, voorEmail: regel.gemaakt_door === email ? null : regel.gemaakt_door });
  return { nummer, aanname: regel.aanname === 1, alsAanname: aanname === true && regel.status === 'open', wachtOp: !sluit && regel.status === 'open' ? wacht : null };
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
  // Zonder dit ziet een ander in het nieuws niet wat er nu niet meer geldt.
  const erbij = [bij !== null && `bij #${bij}`, oud && `vervangt #${vervangt}`].filter(Boolean).join(', ');
  const nummer = nieuweRegel(ctx, lobby, {
    soort: 'besluit', tekst, van, reden: reden ?? null, vraag_nummer: bij, vervangt: oud && vervangt, erbij: erbij && ` (${erbij})`,
  });
  // De vraag bij het oude besluit blijft besloten: het nieuwe besluit geldt daar ook voor.
  if (bij !== null) db.prepare("UPDATE regels SET status = 'besloten', gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?").run(nu, lobby.id, bij);
  if (oud) db.prepare('UPDATE regels SET vervallen = 1, gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?').run(nu, lobby.id, vervangt);
  return nummer;
}

export function sluit(ctx, { lobby: verwijzing }) {
  const lobby = voorSchrijven(ctx, verwijzing, 'eigenaar');
  ctx.db.prepare("UPDATE lobbys SET status = 'gesloten' WHERE id = ?").run(lobby.id);
  trekLinksIn(ctx.db, ctx.nu, lobby.id);
  trekTerugIn(ctx.db, ctx.nu, lobby.id);
  gebeurtenis(ctx, lobby.id, { soort: 'gesloten' });
  return lobby;
}

export function heropen(ctx, { lobby: verwijzing } = {}) {
  const { db, email } = ctx;
  let lobby;
  if (verwijzing) lobby = vindLobby(ctx, verwijzing);
  else {
    const dicht = mijnLobbys(ctx).filter((l) => l.status === 'gesloten' && l.eigenaar === email);
    if (dicht.length > 1) fout(`Kies een lobby:\n${opsomming(dicht)}`);
    lobby = dicht[0] ?? fout('Je hebt geen gesloten lobby.');
  }
  eisRol(lobby, 'eigenaar');
  if (lobby.status === 'open') fout('Deze lobby is al open.');
  if (db.prepare("SELECT count(*) AS n FROM lobbys WHERE eigenaar = ? AND status = 'open'").get(email).n >= 50) {
    fout("Je hebt te veel open lobby's. Sluit er eerst een.");
  }
  db.prepare("UPDATE lobbys SET status = 'open' WHERE id = ?").run(lobby.id);
  gebeurtenis(ctx, lobby.id, { soort: 'heropend' });
  return { ...lobby, status: 'open' };
}

// Staat werk of een vraag op naam van iemand die er niet is, dan moet je dat zien: anders wacht iedereen op diegene.
function metPlek({ db }, lobby, regels) {
  const wieIsEr = new Map(db.prepare('SELECT email, rol, status FROM deelnemers WHERE lobby_id = ?').all(lobby.id).map((d) => [d.email, d]));
  const waar = waarBezig(db, lobby.id);
  const voor = voorWelke(db, lobby.id);
  return regels.map((r) => {
    if (r.stand === 'bezig' && waar.has(r.nummer)) r = { ...r, waar: waar.get(r.nummer) };
    if ((r.stand === 'te doen' || r.soort === 'vraag') && voor.has(r.nummer)) r = { ...r, bedoeld: voor.get(r.nummer) };
    const naam = r.wie ?? r.voor;
    if (!naam || r.stand === 'klaar' || (r.status && r.status !== 'open')) return r;
    const d = wieIsEr.get(naam);
    const nogNiet = !d && !naam.includes('@') && !deedMee(db, lobby.id, naam);
    const plek = !d ? `doet ${nogNiet ? 'nog ' : ''}niet mee` : d.status !== 'actief' ? 'uitgenodigd' : d.rol === 'meekijken' ? 'kijkt alleen mee' : undefined;
    return plek ? { ...r, plek } : r;
  });
}

export function leesDossier(ctx, lobby) {
  eisRol(lobby, 'meekijken');
  const { db } = ctx;
  return {
    regels: metPlek(ctx, lobby, db.prepare('SELECT * FROM regels WHERE lobby_id = ? AND vervallen = 0 ORDER BY nummer').all(lobby.id)),
    voortgang: new Map(db.prepare('SELECT * FROM voortgang WHERE lobby_id = ?').all(lobby.id).map((v) => [v.nummer, v])),
    overdrachten: new Map(db.prepare('SELECT nummer FROM overdrachten WHERE lobby_id = ?').all(lobby.id).map((o) => [o.nummer, overdrachtVan(db, lobby.id, o.nummer)])),
    antwoorden: db.prepare('SELECT * FROM antwoorden WHERE lobby_id = ? ORDER BY id').all(lobby.id),
    vervallen: db.prepare('SELECT nummer FROM regels WHERE lobby_id = ? AND vervallen = 1 ORDER BY nummer').all(lobby.id).map((r) => r.nummer),
    deelnemers: db.prepare("SELECT * FROM deelnemers WHERE lobby_id = ? ORDER BY rol <> 'eigenaar', email").all(lobby.id),
  };
}

// Eén regel met alles erbij, ook als hij vervallen is.
export function leesRegel(ctx, lobby, nummer) {
  eisRol(lobby, 'meekijken');
  const [regel] = metPlek(ctx, lobby, [zoekRegel(ctx, lobby, nummer)]);
  return {
    regel,
    voortgang: ctx.db.prepare('SELECT * FROM voortgang WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer),
    overdracht: overdrachtVan(ctx.db, lobby.id, nummer),
    antwoorden: ctx.db.prepare('SELECT * FROM antwoorden WHERE lobby_id = ? AND vraag_nummer = ? ORDER BY id').all(lobby.id, nummer),
    // Het besluit dat nu geldt, ook als het eerste besluit intussen vervangen is.
    besluiten: ctx.db.prepare(`WITH RECURSIVE keten (nummer) AS (
        SELECT nummer FROM regels WHERE lobby_id = :lobby AND soort = 'besluit' AND (vraag_nummer = :nummer OR nummer = :nummer)
        UNION SELECT r.nummer FROM regels r JOIN keten k ON r.vervangt = k.nummer WHERE r.lobby_id = :lobby)
      SELECT * FROM regels WHERE lobby_id = :lobby AND nummer IN (SELECT nummer FROM keten) AND nummer <> :nummer AND vervallen = 0`)
      .all({ lobby: lobby.id, nummer }),
  };
}
