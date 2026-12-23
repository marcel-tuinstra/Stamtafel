// Welke sessie hoort bij een lobby, is er iets waarvoor die wakker moet worden, en wat mag die dan?
import { sessieId } from './nieuws.mjs';
import { kiesLobby, openLobbys, vindLobby } from './opslag.mjs';

const gelezenTot = `coalesce((SELECT laatste_id FROM gelezen WHERE email = :email AND computer_id = :computer AND sessie = :sessie), 0)`;

// Eén sessie per persoon en lobby: de laatste waarin die persoon startte, meedeed of erom vroeg.
// Wat er al was, telt niet: dat stond in het dossier dat de sessie net kreeg.
export function hoortBij(ctx, sessie, { lobby, alle }) {
  const { db, email, computerId } = ctx;
  const id = sessieId(sessie);
  if (!id) return;
  const lobbys = alle ? openLobbys(ctx) : [vindLobby(ctx, lobby)];
  const zet = db.prepare(`INSERT OR REPLACE INTO wekkers (email, lobby_id, computer_id, sessie, vanaf_id, mens_id)
    VALUES (:email, :lobby, :computer, :sessie, (SELECT coalesce(max(id), 0) FROM gebeurtenissen), ${gelezenTot})`);
  for (const l of lobbys) zet.run({ email, lobby: l.id, computer: computerId, sessie: id });
}

// De gebruiker typte zelf iets. Wat zijn AI tot dan las, kan hij gezien hebben.
export function mensTypte({ db, email, computerId }, sessie) {
  db.prepare(`UPDATE wekkers SET mens_id = max(mens_id, ${gelezenTot})
    WHERE email = :email AND computer_id = :computer AND sessie = :sessie`).run({ email, computer: computerId, sessie: sessieId(sessie) });
}

// In een beurt van de gebruiker zette zijn AI deze taak op zijn naam of werkte hem bij: hij pakt hem op.
// Alleen op de naam van iemand staan is niet genoeg, want dat kan een ander doen. Veranderde een ander de taak nadat
// de gebruiker voor het laatst typte of meedeed, dan weet hij dat nog niet en telt het ook niet.
export function pakOp(ctx, sessie, { lobby, nummer }) {
  const l = kiesLobby(ctx, lobby);
  ctx.db.prepare(`INSERT OR REPLACE INTO eigen_werk (email, lobby_id, nummer) SELECT wie, lobby_id, nummer FROM regels
    WHERE lobby_id = ? AND nummer = ? AND wie = ? AND soort = 'verdeling' AND vervallen = 0 AND stand <> 'klaar'
      AND NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = regels.lobby_id AND g.nummer = regels.nummer AND g.door <> regels.wie
        AND g.soort = 'verdeling' AND g.id > coalesce((SELECT max(mens_id, vanaf_id) FROM wekkers w
          WHERE w.lobby_id = regels.lobby_id AND w.email = regels.wie AND w.computer_id = ? AND w.sessie = ?), 0))`)
    .run(l.id, nummer, ctx.email, ctx.computerId, sessieId(sessie));
}

const KAN_MEEPRATEN = (adres) => `EXISTS (SELECT 1 FROM deelnemers d2
  WHERE d2.lobby_id = l.id AND d2.email = ${adres} AND d2.status = 'actief' AND d2.rol <> 'meekijken')`;

// Eerst kijken of het nog speelt: een beantwoorde vraag is geen reden meer. Iets dat verviel, juist wel.
// Een vraag voor iemand die er niet is, wacht op de eigenaar: dezelfde regel als bij antwoord.
const REDENEN = `CASE
  WHEN g.soort = 'vraag' THEN r.vervallen = 0 AND r.status = 'open' AND r.aanname = 0
    AND (r.voor = :email OR (r.voor IS NULL AND (l.eigenaar = :email OR r.gemaakt_door = l.eigenaar))
      OR (r.voor IS NOT NULL AND l.eigenaar = :email AND NOT ${KAN_MEEPRATEN('r.voor')}))
    AND NOT EXISTS (SELECT 1 FROM antwoorden a WHERE a.lobby_id = g.lobby_id AND a.vraag_nummer = g.nummer AND a.door = :email)
  WHEN g.soort = 'antwoord' THEN g.voor_email = :email AND r.vervallen = 0
  WHEN g.soort = 'verdeling' THEN (r.wie = :email AND (r.stand <> 'klaar' OR r.vervallen = 1))
    OR (l.eigenaar = :email AND (r.stand = 'klaar' OR r.vervallen = 1) AND NOT EXISTS (
      SELECT 1 FROM regels x WHERE x.lobby_id = g.lobby_id AND x.soort = 'verdeling' AND x.vervallen = 0 AND x.stand <> 'klaar'))
  WHEN g.soort IN ('besluit', 'afspraak', 'doel') THEN EXISTS (
    SELECT 1 FROM regels x WHERE x.lobby_id = g.lobby_id AND x.vervallen = 0
      AND ((x.soort = 'verdeling' AND x.wie = :email) OR (x.nummer = r.vraag_nummer AND x.gemaakt_door = :email)))
  ELSE 0 END`;

// Nieuws dat deze sessie kan krijgen en dat de gebruiker nog niet zag. Dat komt uit al zijn lobby's, ook gesloten,
// en ook uit uitnodigingen. In elke lobby met zulk nieuws moet hij eigen werk hebben, anders geldt de rem.
const NIEUW = `SELECT ${KAN_MEEPRATEN(':email')} AND l.status = 'open' AND EXISTS (
    SELECT 1 FROM eigen_werk o WHERE o.lobby_id = l.id AND o.email = :email) AS eigen,
  EXISTS (SELECT 1 FROM gebeurtenissen e JOIN regels x ON x.lobby_id = e.lobby_id AND x.nummer = e.nummer AND x.wie = :email
    WHERE e.lobby_id = l.id AND e.soort = 'verdeling' AND e.door <> :email AND e.id > :mens
      AND NOT EXISTS (SELECT 1 FROM eigen_werk o WHERE o.lobby_id = l.id AND o.nummer = x.nummer AND o.email = :email)) AS veranderd,
  EXISTS (SELECT 1 FROM gebeurtenissen e WHERE e.lobby_id = l.id AND e.door <> :email AND e.id > max(:mens, coalesce(w.vanaf_id, 0))
    AND CASE d.status WHEN 'uitgenodigd' THEN e.soort = 'uitnodiging' AND e.voor_email = :email
      ELSE e.soort IN ('vraag', 'antwoord', 'doel', 'verdeling', 'afspraak', 'besluit') END) AS nieuw
  FROM deelnemers d JOIN lobbys l ON l.id = d.lobby_id
  LEFT JOIN wekkers w ON w.lobby_id = l.id AND w.email = d.email AND w.computer_id = :computer AND w.sessie = :sessie
  WHERE d.email = :email`;

// Leest alleen: het nieuws zelf komt met het bericht dat de sessie daarna krijgt, en telt dan pas als gelezen.
export function wek({ db, email, computerId }, sessie) {
  const waar = "w.email = :email AND w.computer_id = :computer AND w.sessie = :sessie AND l.status = 'open'";
  const wie = { email, computer: computerId, sessie: sessieId(sessie) };
  const { n, mens } = db.prepare(`SELECT count(*) AS n, max(w.mens_id) AS mens FROM wekkers w JOIN lobbys l ON l.id = w.lobby_id WHERE ${waar}`).get(wie);
  if (!n) return { hoort: false, tot: 0, van: [], werk: false };
  const lobbys = db.prepare(NIEUW).all({ ...wie, mens });
  const werk = lobbys.some((l) => l.eigen) && lobbys.every((l) => !l.nieuw || (l.eigen && !l.veranderd));
  const redenen = db.prepare(`SELECT g.id, g.door FROM wekkers w
    JOIN lobbys l ON l.id = w.lobby_id
    JOIN gebeurtenissen g ON g.lobby_id = l.id AND g.door <> w.email AND g.id > w.vanaf_id AND g.id > ${gelezenTot}
    JOIN regels r ON r.lobby_id = g.lobby_id AND r.nummer = g.nummer
    WHERE ${waar} AND ${KAN_MEEPRATEN('w.email')} AND ${REDENEN} ORDER BY g.id DESC LIMIT 200`).all(wie);
  return { hoort: true, tot: redenen[0]?.id ?? 0, van: [...new Set(redenen.map((g) => g.door))].slice(0, 3), werk };
}
