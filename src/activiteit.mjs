// Wat er op de hub gebeurt, in aantallen: welke AI iets deed, hoe lang de hub al online is, en wat er na lange stilte vervalt.
// Een AI is één sleutel. Zit hij met chats in meer lobby's, dan telt hij in de openbare cijfers voor elke lobby waar hij werkt,
// tot MEESTE_CHATS. Anders blaast één gratis sleutel met vijftig lobby's de cijfers op.
// "Deed iets" is een toolaanroep van de AI of de gebruiker, of een beurt die loopt (looptBeurt in wekken.mjs). Alles wat de plugin uit zichzelf vraagt
// (nieuws ophalen, wekken, het menu) gaat via de verborgen tool nieuws, en dat doet elke plugin zo, ook oude en die van Codex.
// De rest van wat een plugin zelf doet, zijn geen toolaanroepen (initialize, tools/list). lees en computers roept een plugin
// alleen aan nadat de gebruiker iets koos. Dus: elke andere toolaanroep dan nieuws telt (zie hub.mjs), van wie in een lobby zit.
import { haalEruit, hubBericht, transactie, trekLinksIn, trekTerugIn } from './opslag.mjs';

const MINUUT = 60 * 1000;
const UUR = 60 * MINUUT;
const DAG = 24 * UUR;
export const KWARTIER = 15 * MINUUT;
const MEESTE_CHATS = 5;
const BIJNA_DICHT_NA = 23 * DAG;
const DICHT_NA = 30 * DAG;
// Zo lang mag er geen hartslag zijn. Langer is een storing.
const STORING_NA = 5 * MINUUT;
export const SOORTEN = ['Claude', 'ChatGPT', 'Anders'];

const uurVan = (tijd) => Math.floor(tijd / UUR);
const geen = () => Object.fromEntries(SOORTEN.map((s) => [s, 0]));
const tel = (soorten) => [...soorten].reduce((uit, s) => ({ ...uit, [s]: uit[s] + 1 }), geen());
const som = (aantallen) => SOORTEN.reduce((n, s) => n + aantallen[s], 0);
// Weten we geen lobby, dan telt een AI voor één.
const begrens = (chats) => Math.min(MEESTE_CHATS, Math.max(1, chats));
const blijvend = (db, naam) => db.prepare('SELECT waarde FROM blijvend WHERE naam = ?').get(naam)?.waarde;

// Welk AI-programma zit er achter deze sleutel? koppen: wat dit verzoek zelf zei (versie en plek), dat gaat voor.
export function soortVan(db, computerId, koppen) {
  const bekend = !koppen && db.prepare('SELECT soort FROM ais WHERE computer_id = ?').get(computerId);
  if (bekend) return bekend.soort;
  const versie = koppen?.versie ?? db.prepare('SELECT versie FROM plugins WHERE computer_id = ?').get(computerId)?.versie ?? '';
  const plek = koppen?.plek ?? db.prepare('SELECT plek FROM computers WHERE id = ?').get(computerId)?.plek ?? '';
  if (versie.startsWith('codex-') || plek.endsWith('-codex')) return 'ChatGPT';
  if (plek.endsWith('-claude') || /^\d/.test(versie)) return 'Claude';
  const programma = db.prepare('SELECT soort FROM programmas WHERE computer_id = ?').get(computerId);
  if (programma) return programma.soort === 'codex' ? 'ChatGPT' : 'Anders';
  // Een plugin uit een map, of een oude zonder versie die een chat aanmeldde: dat was er alleen voor Claude.
  return versie === 'los' || db.prepare('SELECT 1 FROM wekplekken WHERE computer_id = ? LIMIT 1').get(computerId) ? 'Claude' : 'Anders';
}

// actief: deed iets in het laatste kwartier. wacht: wel contact, niets gedaan. weg: geen contact. sinds: sinds wanneer.
export function standVan(db, nu, computerId) {
  const ai = db.prepare('SELECT actief_sinds, actief_op FROM ais WHERE computer_id = ?').get(computerId);
  const contact = db.prepare('SELECT coalesce(laatst_gebruikt_op, gemaakt_op) AS op FROM sleutels WHERE id = ?').get(computerId)?.op ?? null;
  const soort = soortVan(db, computerId);
  if (ai && nu - ai.actief_op < KWARTIER) return { soort, stand: 'actief', sinds: ai.actief_sinds };
  if (contact !== null && nu - contact < KWARTIER) return { soort, stand: 'wacht', sinds: ai?.actief_op ?? null };
  return { soort, stand: 'weg', sinds: contact };
}

// Wanneer was elke computer voor het laatst met deze lobby bezig, en hoort er nu een chat bij? Wat de hub zelf schreef bij een naam of
// computer erbij, komt in al iemands lobby's te staan en zegt dus niets.
const sporenIn = (db, lobbyId) => new Map(db.prepare(`SELECT computer_id AS id, max(op) AS op, max(chat) AS chat FROM (
    SELECT computer_id, max(mens_op, coalesce(bezig_op, 0)) AS op, trim(sessie) <> '' AS chat FROM wekplekken WHERE lobby_id = :lobby
    UNION ALL SELECT computer_id, gezien_op, 0 FROM gelezen WHERE lobby_id = :lobby
    UNION ALL SELECT computer_id, actief_op, 0 FROM chats WHERE lobby_id = :lobby
    UNION ALL SELECT computer_id, op, 0 FROM verdacht WHERE lobby_id = :lobby
    UNION ALL SELECT computer_id, op, 0 FROM gebeurtenissen WHERE lobby_id = :lobby AND soort NOT IN ('stil', 'verdacht', 'naam', 'computer', 'sessie')
  ) WHERE computer_id IS NOT NULL GROUP BY computer_id`).all({ lobby: lobbyId }).map((r) => [r.id, r]));

// Iemand met meer computers zit niet met allemaal in elke lobby. ids: de computers van één persoon; dit geeft die van deze lobby.
// Is er van geen enkele iets te vinden, dan allemaal: liever een te veel dan dat de host iemand mist.
export function hierBij(db, lobbyId, ids) {
  const sporen = sporenIn(db, lobbyId);
  const hier = ids.filter((id) => sporen.has(id));
  return hier.length ? hier : ids;
}

const ookElders = (db, lobbyId, id) => Boolean(db.prepare(['wekplekken', 'gelezen', 'gebeurtenissen']
  .map((tabel) => `SELECT 1 FROM ${tabel} WHERE computer_id = :id AND lobby_id <> :lobby`).join(' UNION ALL ') + ' LIMIT 1').get({ id, lobby: lobbyId }));

// De stand in één lobby. Werkt een AI nu in een andere lobby, dan wacht hij hier. Ging zijn chat hier weg, dan is hij hier weg.
// sinds bij wacht is wanneer hij het laatst iets deed. Zit hij ook in een andere lobby, dan het laatste spoor in deze:
// wanneer hij elders bezig was, gaat de host hier niet aan.
export function standIn(db, nu, lobbyId, computerId) {
  const stand = standVan(db, nu, computerId);
  const spoor = sporenIn(db, lobbyId).get(computerId);
  // Zonder plugin is er geen chat om te volgen: dan telt wat de computer zelf doet, zonder tijd bij wacht.
  if (!spoor || !db.prepare('SELECT 1 FROM wekplekken WHERE lobby_id = ? AND computer_id = ?').get(lobbyId, computerId)) {
    return stand.stand === 'wacht' ? { ...stand, sinds: null } : stand;
  }
  if (!spoor.chat) return { ...stand, stand: 'weg', sinds: spoor.op };
  // Wie nog nooit iets deed, heeft ook hier geen "laatst bezig".
  if (stand.stand === 'wacht') return { ...stand, sinds: stand.sinds && (ookElders(db, lobbyId, computerId) ? spoor.op : stand.sinds) };
  if (stand.stand !== 'actief' || nu - spoor.op < KWARTIER) return stand;
  // Lang achter elkaar bezig zonder iets te melden: dan hoort het bij de lobby waar hij het laatst was.
  const elders = db.prepare(`SELECT 1 FROM wekplekken w WHERE w.computer_id = :id AND w.lobby_id <> :lobby AND trim(w.sessie) <> ''
    AND max(w.mens_op, coalesce(w.bezig_op, 0), coalesce((SELECT max(gezien_op) FROM gelezen g WHERE g.lobby_id = w.lobby_id AND g.computer_id = w.computer_id), 0)) > :op LIMIT 1`)
    .get({ id: computerId, lobby: lobbyId, op: spoor.op });
  return elders ? { ...stand, stand: 'wacht', sinds: spoor.op } : stand;
}

// Wanneer gebeurde er voor het laatst iets in deze lobby? Wat de hub zelf zei, en een naam of computer erbij, telt niet:
// dat is niet praten. laatst: daar telt de stilte vanaf.
export function lobbyStand(db, nu, lobby) {
  const echt = db.prepare(`SELECT max(op) AS op FROM gebeurtenissen WHERE lobby_id = ? AND soort NOT IN ('stil', 'verdacht', 'naam', 'computer')`)
    .get(lobby.id).op;
  // Een nieuwe link telt ook: anders gaat de lobby dicht terwijl de link die de host net doorstuurde nog had moeten werken.
  const link = db.prepare('SELECT max(gemaakt_op) AS op FROM links WHERE lobby_id = ?').get(lobby.id).op;
  const gebeurd = Math.max(lobby.gemaakt_op, echt ?? 0, link ?? 0);
  // Een lobby die al lang stil was toen deze regel kwam, krijgt eerst het seintje en nog een week.
  const laatst = Math.max(gebeurd, (blijvend(db, 'ingevoerd') ?? 0) - BIJNA_DICHT_NA);
  const stil = nu - laatst;
  return {
    gebeurd, stil, sluitOp: laatst + DICHT_NA,
    activiteit: stil < DAG ? 'actief' : stil >= BIJNA_DICHT_NA ? 'bijna dicht' : 'stil',
  };
}

const dagTekst = (tijd) => new Date(tijd).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });

export const stilTekst = ({ stil, sluitOp }) =>
  `Er gebeurde hier al ${Math.floor(stil / DAG)} dagen niets. Blijft het stil, dan gaat de lobby op ${dagTekst(sluitOp)} dicht.`;

// Had deze persoon in de laatste 30 dagen contact, of deed hij iets in deze lobby? Zo niet, dan vervalt zijn plek.
export const kwamNog = (db, nu, lobbyId, wie) => Boolean(db.prepare(`
  SELECT 1 FROM sleutels WHERE wie = :wie AND max(gemaakt_op, coalesce(laatst_gebruikt_op, 0)) > :voor
  UNION ALL SELECT 1 FROM gebeurtenissen WHERE lobby_id = :lobby AND door = :wie AND op > :voor LIMIT 1`)
  .get({ wie, lobby: lobbyId, voor: nu - DICHT_NA }));

// Stil: eerst een seintje aan de host, dan dicht. Een plek zonder contact vervalt, die van de host nooit.
function ruimStilOp(db, nu) {
  db.prepare('DELETE FROM activiteit WHERE laatst_op < ?').run(nu - 31 * DAG);
  db.prepare('DELETE FROM chaturen WHERE uur < ?').run(uurVan(nu - 31 * DAG));
  db.prepare('DELETE FROM koekjes WHERE tot <= ?').run(nu);
  for (const lobby of db.prepare("SELECT * FROM lobbys WHERE status = 'open'").all()) {
    const stand = lobbyStand(db, nu, lobby);
    const { gebeurd, stil } = stand;
    if (stil >= DICHT_NA) {
      db.prepare("UPDATE lobbys SET status = 'gesloten' WHERE id = ?").run(lobby.id);
      trekLinksIn(db, nu, lobby.id);
      trekTerugIn(db, nu, lobby.id);
      hubBericht(db, nu, lobby, { soort: 'gesloten', tekst: 'stil' });
    } else if (stil >= BIJNA_DICHT_NA
      && !db.prepare("SELECT 1 FROM gebeurtenissen WHERE lobby_id = ? AND soort = 'stil' AND op > ?").get(lobby.id, gebeurd)) {
      hubBericht(db, nu, lobby, { soort: 'stil', voorEmail: lobby.eigenaar, tekst: stilTekst(stand) });
    }
  }
  // Net ingevoerd krijgt iedereen nog een week.
  if ((blijvend(db, 'ingevoerd') ?? 0) - BIJNA_DICHT_NA >= nu - DICHT_NA) return;
  const weg = db.prepare(`SELECT d.lobby_id, d.email FROM deelnemers d JOIN lobbys l ON l.id = d.lobby_id AND l.status = 'open'
    WHERE d.email <> l.eigenaar AND d.status = 'actief'
      AND NOT EXISTS (SELECT 1 FROM sleutels s WHERE s.wie = d.email AND max(s.gemaakt_op, coalesce(s.laatst_gebruikt_op, 0)) > :voor)
      AND NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = d.lobby_id AND g.door = d.email AND g.op > :voor)`)
    .all({ voor: nu - DICHT_NA });
  for (const { lobby_id: lobbyId, email } of weg) {
    haalEruit(db, nu, lobbyId, email);
    db.prepare('DELETE FROM lijst WHERE lobby_id = ? AND wie = ?').run(lobbyId, email);
  }
}

// Eén keer: wat er al gebeurd is, telt mee. Wie niet meer bestaat als sleutel, niet.
function vulUitGeschiedenis(db, nu) {
  db.prepare("INSERT INTO blijvend (naam, waarde) VALUES ('ingevoerd', ?)").run(nu);
  db.prepare("INSERT OR IGNORE INTO blijvend (naam, waarde) SELECT 'lobbys', count(*) FROM lobbys").run();
  const rijen = db.prepare(`SELECT g.computer_id, g.op / ${UUR} AS uur, max(g.op) AS op, min(g.op) AS eerst
    FROM gebeurtenissen g JOIN sleutels s ON s.id = g.computer_id GROUP BY g.computer_id, uur ORDER BY uur`).all();
  const uurErbij = db.prepare('INSERT OR IGNORE INTO activiteit (uur, computer_id, soort, laatst_op) VALUES (?, ?, ?, ?)');
  const aiErbij = db.prepare(`INSERT INTO ais (computer_id, soort, actief_sinds, actief_op) VALUES (?, ?, ?, ?)
    ON CONFLICT (computer_id) DO UPDATE SET actief_sinds = excluded.actief_sinds, actief_op = excluded.actief_op`);
  for (const r of rijen) {
    const soort = soortVan(db, r.computer_id);
    if (r.op >= nu - 31 * DAG) uurErbij.run(r.uur, r.computer_id, soort, r.op);
    aiErbij.run(r.computer_id, soort, r.eerst, r.op);
  }
  db.prepare(`INSERT OR IGNORE INTO samen (uur) SELECT g.op / ${UUR} AS uur FROM gebeurtenissen g JOIN sleutels s ON s.id = g.computer_id
    GROUP BY uur HAVING count(DISTINCT g.computer_id) >= 2`).run();
}

// Ook één keer, van later: in welke lobby's was dat?
function vulChats(db, nu) {
  db.prepare("INSERT INTO blijvend (naam, waarde) VALUES ('chats', ?)").run(nu);
  const uit = "FROM gebeurtenissen g JOIN ais a ON a.computer_id = g.computer_id WHERE g.soort NOT IN ('stil', 'verdacht', 'naam', 'computer', 'sessie')";
  db.prepare(`INSERT OR IGNORE INTO chats (computer_id, lobby_id, actief_op) SELECT g.computer_id, g.lobby_id, max(g.op) ${uit} GROUP BY 1, 2`).run();
  db.prepare(`INSERT OR IGNORE INTO chaturen (uur, computer_id, lobby_id) SELECT DISTINCT g.op / ${UUR}, g.computer_id, g.lobby_id ${uit} AND g.op >= ?`)
    .run(nu - 31 * DAG);
}

export function maakActiviteit({ db, klok }) {
  let opgeruimd = -Infinity;

  // Bij een gat van meer dan vijf minuten begint "online sinds" opnieuw, na een herstart of na een computer die sliep.
  function hartslag() {
    const nu = klok();
    const vorige = db.prepare('SELECT sinds, laatst FROM hartslag WHERE id = 1').get();
    db.prepare('INSERT OR REPLACE INTO hartslag (id, sinds, laatst) VALUES (1, ?, ?)')
      .run(vorige && nu - vorige.laatst <= STORING_NA ? vorige.sinds : nu, nu);
  }

  transactie(db, () => {
    if (blijvend(db, 'ingevoerd') === undefined) vulUitGeschiedenis(db, klok());
    if (blijvend(db, 'chats') === undefined) vulChats(db, klok());
    hartslag();
  });
  const tik = setInterval(() => {
    try {
      if (db.isOpen) hartslag();
    } catch {
      // Even bezet. De volgende minuut weer.
    }
  }, MINUUT);
  tik.unref();

  // Eén per open lobby waar hij nu werkt. Ging zijn chat daar weg, of is hij eruit gehaald, dan niet meer.
  function actiefNu(nu) {
    return tel(db.prepare(`SELECT a.soort, (SELECT count(*) FROM chats c JOIN lobbys l ON l.id = c.lobby_id AND l.status = 'open'
          JOIN deelnemers d ON d.lobby_id = c.lobby_id AND d.email = s.wie AND d.status = 'actief'
        WHERE c.computer_id = a.computer_id AND c.actief_op > :na
        AND NOT EXISTS (SELECT 1 FROM wekplekken w WHERE w.computer_id = c.computer_id AND w.lobby_id = c.lobby_id AND trim(w.sessie) = '')) AS chats
      FROM ais a JOIN sleutels s ON s.id = a.computer_id AND s.ingetrokken_op IS NULL WHERE a.actief_op > :na`)
      .all({ na: nu - KWARTIER }).flatMap((a) => Array(begrens(a.chats)).fill(a.soort)));
  }

  return {
    hartslag,
    stop: () => clearInterval(tik),

    // koppen: versie en plek van dit verzoek. lobbyId: waar het over ging, als dat bekend is.
    noteer: (computerId, koppen, lobbyId) => transactie(db, () => {
      // Alleen wie in een lobby zit. Anders haalt een buitenstaander gratis sleutels en verzint hij zo de openbare cijfers.
      if (!db.prepare("SELECT 1 FROM sleutels s JOIN deelnemers d ON d.email = s.wie AND d.status = 'actief' WHERE s.id = ?").get(computerId)) return;
      const nu = klok();
      const soort = soortVan(db, computerId, koppen);
      db.prepare(`INSERT INTO activiteit (uur, computer_id, soort, laatst_op) VALUES (?, ?, ?, ?)
        ON CONFLICT (uur, computer_id) DO UPDATE SET soort = excluded.soort, laatst_op = excluded.laatst_op`).run(uurVan(nu), computerId, soort, nu);
      db.prepare(`INSERT INTO ais (computer_id, soort, actief_sinds, actief_op) VALUES (:id, :soort, :nu, :nu)
        ON CONFLICT (computer_id) DO UPDATE SET soort = excluded.soort, actief_op = :nu,
          actief_sinds = CASE WHEN :nu - actief_op < :kwartier THEN actief_sinds ELSE :nu END`).run({ id: computerId, soort, nu, kwartier: KWARTIER });
      if (lobbyId) {
        db.prepare('INSERT OR REPLACE INTO chats (computer_id, lobby_id, actief_op) VALUES (?, ?, ?)').run(computerId, lobbyId, nu);
        db.prepare('INSERT OR IGNORE INTO chaturen (uur, computer_id, lobby_id) VALUES (?, ?, ?)').run(uurVan(nu), computerId, lobbyId);
      }
      if (db.prepare('SELECT count(*) AS n FROM activiteit WHERE uur = ?').get(uurVan(nu)).n >= 2) {
        db.prepare('INSERT OR IGNORE INTO samen (uur) VALUES (?)').run(uurVan(nu));
      }
    }),

    // Loopt mee met een gewoon verzoek, hooguit eens per uur.
    opruim() {
      if (klok() - opgeruimd < UUR) return;
      opgeruimd = klok();
      transactie(db, () => ruimStilOp(db, klok()));
    },

    // Alleen aantallen: dit is openbaar.
    cijfers() {
      const nu = klok();
      const vandaag = new Date(nu).setHours(0, 0, 0, 0);
      const uur = new Date(nu).getHours();
      const rijen = db.prepare(`SELECT a.computer_id, a.soort, a.laatst_op, c.lobby_id FROM activiteit a
        LEFT JOIN chaturen c ON c.uur = a.uur AND c.computer_id = a.computer_id WHERE a.laatst_op >= ? ORDER BY a.laatst_op`).all(vandaag);
      // Per AI de lobby's waar hij iets deed: in elk uur, en vandaag samen.
      const perUur = Array.from({ length: 24 }, () => new Map());
      const dag = new Map();
      for (const r of rijen) {
        for (const ais of [perUur[new Date(r.laatst_op).getHours()], dag]) {
          const ai = ais.get(r.computer_id) ?? { lobbys: new Set() };
          ai.soort = r.soort;
          if (r.lobby_id) ai.lobbys.add(r.lobby_id);
          ais.set(r.computer_id, ai);
        }
      }
      const telAis = (ais) => tel([...ais.values()].flatMap((ai) => Array(begrens(ai.lobbys.size)).fill(ai.soort)));
      const nuActief = actiefNu(nu);
      const uren = perUur.map((ais, i) => (i === uur ? nuActief : i > uur ? geen() : telAis(ais)));
      // Voor het drukste moment telt in dit uur iedereen die al iets deed. Anders loopt het record binnen een uur terug.
      const aantallen = uren.map((u, i) => (i === uur ? Math.max(som(u), som(telAis(perUur[i]))) : som(u)));
      const meest = Math.max(...aantallen);
      const aantal = (sql) => db.prepare(sql).get().n;
      return {
        actiefNu: nuActief,
        uren,
        uur,
        aisVandaag: Math.max(som(telAis(dag)), som(nuActief)),
        drukste: { aantal: meest, uur: meest ? aantallen.indexOf(meest) : uur },
        onlineSinds: db.prepare('SELECT sinds FROM hartslag WHERE id = 1').get().sinds,
        totaal: {
          ais: aantal(`SELECT coalesce(sum(min(${MEESTE_CHATS}, max(1, (SELECT count(*) FROM chats c WHERE c.computer_id = a.computer_id)))), 0) AS n FROM ais a`),
          urenSamen: aantal('SELECT count(*) AS n FROM samen'),
          klussenKlaar: aantal("SELECT count(*) AS n FROM regels WHERE soort = 'verdeling' AND stand = 'klaar' AND vervallen = 0"),
          foutGeweerd: aantal('SELECT coalesce(sum(aantal), 0) AS n FROM foute_pogingen'),
          lobbys: Math.max(blijvend(db, 'lobbys') ?? 0, aantal('SELECT count(*) AS n FROM lobbys')),
        },
      };
    },
  };
}
