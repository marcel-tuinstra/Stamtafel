// Eén persoon met meer computers. Rechten en besluiten horen bij de persoon, taken en wakker worden bij de computer.
// Welke computers van iemand zijn, zegt alleen de sleutel (zie koppelen.mjs). Een naam, adres of IP bewijst niets.
import { naamVan } from './namen.mjs';

const DAG = 24 * 60 * 60 * 1000;
const LANG = 10 * 60 * 1000;

// Een computer die een maand niets deed, telt niet meer mee.
export const computersVan = ({ db, nu, email }) => db.prepare(`SELECT s.id, c.naam FROM sleutels s LEFT JOIN computers c ON c.id = s.id
  WHERE s.wie = ? AND s.ingetrokken_op IS NULL AND coalesce(s.laatst_gebruikt_op, s.gemaakt_op) > ? ORDER BY s.gemaakt_op, s.rowid`)
  .all(email, nu - 30 * DAG).map((c, i) => ({ id: c.id, naam: c.naam ?? `computer-${i + 1}` }));

// Een programma zonder lobby-plugin, zoals Codex met alleen het adres van de hub. Dat zegt het zelf bij het verbinden.
// Wat het over zichzelf zegt, maakt het alleen strenger: nooit ruimer.
export const programmaVan = ({ db, computerId }, id = computerId) => db.prepare('SELECT soort, venster FROM programmas WHERE computer_id = ?').get(id) ?? null;
export const isCodex = (ctx, id) => programmaVan(ctx, id)?.soort === 'codex';

// name uit initialize, zoals Codex die stuurt.
export function noteerProgramma({ db, computerId, nu }, { clientInfo, capabilities }) {
  db.prepare(`INSERT INTO programmas (computer_id, soort, venster, op) VALUES (:id, :soort, :venster, :nu)
    ON CONFLICT (computer_id) DO UPDATE SET venster = excluded.venster, op = excluded.op, soort = excluded.soort`)
    .run({ id: computerId, soort: clientInfo?.name === 'codex-mcp-client' ? 'codex' : 'ander', venster: Number(Boolean(capabilities?.elicitation)), nu });
}

const pluginSporen = ({ db }, id) => Boolean(db.prepare(`SELECT 1 FROM plugins WHERE computer_id = :id AND versie <> ''
  UNION ALL SELECT 1 FROM wekplekken WHERE computer_id = :id LIMIT 1`).get({ id }));

// Werkt deze computer met de lobby-plugin? Alleen die houdt tegen wat een AI zonder zijn gebruiker niet mag, en alleen die weet of er een gebruiker bij is.
// Een nieuwe plugin zegt zijn versie bij elk verzoek. Een oudere meldt een chat aan (hoortBij in wekken.mjs) voordat zijn AI iets kan. Een ander programma doet geen van beide.
export const heeftPlugin = (ctx, id = ctx.computerId) => !programmaVan(ctx, id) && pluginSporen(ctx, id);

// Moet wat deze computer als keuze van de gebruiker meldt, eerst door een mens bevestigd worden? Ja voor een ander programma van iemand
// die ook de plugin heeft. Anders zou de plugin daar doorgeven wat een AI zelf kan verzinnen.
// Zonder versie en zonder sporen van de plugin telt ook als ander programma: een Codex die nog openstond toen de hub vernieuwd werd.
export function moetBevestigen(ctx) {
  if (!programmaVan(ctx) && !(ctx.plugin?.hier === '' && !pluginSporen(ctx, ctx.computerId))) return false;
  // Ook een computer die lang stil was: stilte maakt een ander programma niet betrouwbaarder.
  return ctx.db.prepare('SELECT id FROM sleutels WHERE wie = ? AND ingetrokken_op IS NULL AND id <> ?')
    .all(ctx.email, ctx.computerId).some(({ id }) => heeftPlugin(ctx, id));
}

export const heeftMeer = (ctx) => computersVan(ctx).length > 1;

// Een eigen naam per computer. Is die bij deze persoon al in gebruik, dan komt er een nummer achter.
export function noemComputer({ db, nu, email }, id, gevraagd) {
  const basis = naamVan(gevraagd).slice(0, 24).replace(/-$/, '') || 'computer';
  // "elke" betekent bij een taak: geen bepaalde computer (zie wijsAan).
  const bezet = new Set([ELKE, ...db.prepare('SELECT c.naam FROM computers c JOIN sleutels s ON s.id = c.id WHERE s.wie = ? AND c.id <> ? AND s.ingetrokken_op IS NULL')
    .all(email, id).map((c) => c.naam)]);
  let naam = basis;
  for (let n = 2; bezet.has(naam); n += 1) naam = `${basis}-${n}`;
  db.prepare('INSERT INTO computers (id, naam, op) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET naam = excluded.naam').run(id, naam, nu);
  return naam;
}

// --- Wie is er met een taak bezig, en wie mag hem oppakken?
// werk.bij: de computer waar de tekst vandaan komt of waar de gebruiker hem goedkeurde. werk.bezig: de computer die hem doet.
// werk.vrij: 1 = elke computer van de gebruiker mag hem oppakken, 2 = alleen de computer in bij. werk.tot: bij en vrij golden voor de tekst tot dat bericht. Is de tekst
// daarna anders, dan gelden ze niet meer, ook als een oudere hub hem wijzigde. eigen_werk: de gebruiker nam de taak zelf aan (zie wekken.mjs).
// werk.voor: de computer die de gebruiker voor deze taak aanwees. Dat geeft nooit een ja, het laat alleen de andere computers afvallen.

const rijVan = ({ db }, lobbyId, nummer) => db.prepare('SELECT * FROM werk WHERE lobby_id = ? AND nummer = ?').get(lobbyId, nummer);

const zet = ({ db }, lobbyId, nummer, { bij = null, bezig = null, vrij = 0, tot = 0, terug = null, klaar_op = null, voor = null }) =>
  db.prepare('INSERT OR REPLACE INTO werk (lobby_id, nummer, bij, bezig, vrij, tot, terug, klaar_op, voor) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(lobbyId, nummer, bij, bezig, vrij, tot, terug, klaar_op, voor);

const laatsteId = ({ db }) => db.prepare('SELECT coalesce(max(id), 0) AS id FROM gebeurtenissen').get().id;

const ELDERS = 'Dit programma heeft geen lobby-plugin. Je gebruiker kan het zeggen in een chat op een computer die hem wel heeft.';

// Vrijgeven geldt alleen voor computers met de plugin: zonder houdt niets de AI daar tegen. Wil de gebruiker het toch hier,
// dan wijst hij deze computer aan in een chat met de plugin. Waar deze computer nu mee bezig is, mag hier verder.
// Heeft hij nergens meer de plugin, dan kan dat niet, en is er ook geen andere computer die het zou doen.
function eisPlugin(ctx, lobbyId, nummer, rij, af, fout) {
  if (heeftPlugin(ctx) || (!af && rij?.bezig === ctx.computerId) || rij?.voor === ctx.computerId) return;
  if (!computersVan(ctx).some((c) => heeftPlugin(ctx, c.id))) return;
  const { vrij } = ctx.db.prepare(`SELECT ${VRIJ} AS vrij FROM werk w WHERE lobby_id = ? AND nummer = ?`).get(lobbyId, nummer) ?? {};
  if (vrij) fout(`#${nummer} is vrijgegeven voor de computers met de lobby-plugin, en deze heeft die niet. Moet het toch hier, dan kan je gebruiker deze computer aanwijzen in een chat met de plugin.`);
}

// Zo haalt de gebruiker een aanwijzing weer weg.
export const ELKE = 'elke';

// De gebruiker wijst voor een taak een van zijn eigen computers aan, of juist geen. Geeft wat er veranderde, of null.
export function wijsAan(ctx, lobbyId, nummer, naam, stand, fout) {
  if (!heeftPlugin(ctx) && !ctx.bevestigd) fout(`Een computer aanwijzen kan hier niet. ${ELDERS}`);
  const computers = computersVan(ctx);
  const gevraagd = naamVan(naam);
  const gekozen = gevraagd === ELKE ? null : computers.find((c) => c.naam === gevraagd)
    ?? fout(`Je gebruiker heeft geen computer die zo heet. Wel: ${computers.map((c) => c.naam).join(', ')}.`);
  const rij = rijVan(ctx, lobbyId, nummer) ?? {};
  const voor = gekozen?.id ?? null;
  const was = rij.voor ?? null;
  // Zijn ja in het venster gold voor de computer die daar stond, of bij "alleen hier" voor die ene. Voor een andere is een nieuw ja nodig.
  const anders = rij.vrij === 2 ? rij.bij !== voor : rij.vrij === 1 && was !== null && was !== voor;
  if (was === voor && !anders) return null;
  // Is er een computer mee bezig, dan zou die niet verder mogen en een andere er niet aan mogen beginnen.
  const nu = stand === 'bezig' && rij.bezig !== voor && computers.find((c) => c.id === rij.bezig);
  if (nu) fout(`${nu.naam} is al bezig met #${nummer}. Zet hem in dezelfde aanroep op te doen als je gebruiker een andere computer wil. Dan stopt het werk daar.`);
  zet(ctx, lobbyId, nummer, { ...rij, voor, ...(anders && { bij: ctx.computerId, vrij: alleen(ctx, lobbyId) ? 1 : 0 }) });
  return gekozen ? `voor computer ${gekozen.naam}` : 'voor elke computer';
}

// Een vraag kan ook voor één computer zijn, van de gebruiker zelf of van wie hij het vraagt. Van een ander noemen we de computers niet.
export function zoekComputer(ctx, wie, naam, fout) {
  const computers = computersVan({ ...ctx, email: wie });
  const gevraagd = naamVan(naam);
  return computers.find((c) => c.naam === gevraagd) ?? fout(wie === ctx.email
    ? `Je gebruiker heeft geen computer die zo heet. Wel: ${computers.map((c) => c.naam).join(', ')}.`
    : `${wie} heeft geen computer die zo heet.`);
}

// Dezelfde kolom als bij een taak. De nummers van vragen en taken overlappen niet.
export const richtVraag = (ctx, lobbyId, nummer, computer) => zet(ctx, lobbyId, nummer, { voor: computer });

// Voor welke computer is een taak of vraag bedoeld? Geeft het id (zie plek.mjs voor de naam).
export const voorWelke = (db, lobbyId) => new Map(db.prepare(`SELECT w.nummer, c.id FROM werk w JOIN regels r ON r.lobby_id = w.lobby_id AND r.nummer = w.nummer
  JOIN sleutels s ON s.id = w.voor AND s.wie = coalesce(r.wie, r.voor) AND s.ingetrokken_op IS NULL JOIN computers c ON c.id = s.id WHERE w.lobby_id = ?`).all(lobbyId).map((r) => [r.nummer, r.id]));

// Deze computer begint eraan. Een andere computer van dezelfde persoon die er al mee bezig is, gaat voor.
// In dezelfde transactie als het opschrijven, dus twee computers krijgen nooit dezelfde taak.
export function pakTaak(ctx, lobbyId, nummer, fout) {
  const rij = rijVan(ctx, lobbyId, nummer);
  const computers = computersVan(ctx);
  // Is hij al klaar, dan is er niemand meer mee bezig. werk.bezig zegt dan alleen nog wie hem deed.
  const af = ctx.db.prepare('SELECT stand FROM regels WHERE lobby_id = ? AND nummer = ?').get(lobbyId, nummer)?.stand === 'klaar';
  const ander = !af && rij?.bezig !== ctx.computerId && computers.find((c) => c.id === rij?.bezig);
  if (ander) fout(`Je andere computer (${ander.naam}) is al bezig met #${nummer}. Pak iets anders. Wil je gebruiker het toch hier, zet het dan eerst op te doen.`);
  const bedoeld = rij?.voor !== ctx.computerId && computers.find((c) => c.id === rij?.voor);
  if (bedoeld) fout(`#${nummer} is voor je andere computer (${bedoeld.naam}). Pak iets anders. Zei je gebruiker dat het toch hier moet, zet dan bij computer de naam van deze computer.`);
  eisPlugin(ctx, lobbyId, nummer, rij, af, fout);
  zet(ctx, lobbyId, nummer, { ...rij, bezig: ctx.computerId, terug: null });
  return computers.length > 1 && rij?.bezig !== ctx.computerId;
}

// Na elke wijziging van een taak. inhoud: de tekst of de persoon is anders. Wat iemand vrijgaf, gold voor de oude tekst.
export function volgTaak(ctx, lobbyId, nummer, { wie, stand, inhoud }) {
  const rij = rijVan(ctx, lobbyId, nummer) ?? {};
  const ik = wie === ctx.email;
  // Ging de taak naar een ander, dan is de computer van de vorige er niet meer mee bezig, en telt zijn aanwijzing niet meer.
  const vanHem = (id) => ctx.db.prepare('SELECT 1 FROM sleutels WHERE id = ? AND wie = ?').get(id, wie);
  if (rij.bezig && !vanHem(rij.bezig)) rij.bezig = null;
  if (rij.voor && !vanHem(rij.voor)) rij.voor = null;
  const nam = Boolean(ctx.db.prepare('SELECT 1 FROM eigen_werk WHERE lobby_id = ? AND nummer = ?').get(lobbyId, nummer));
  zet(ctx, lobbyId, nummer, {
    ...rij,
    // Bij welke computer hij hoort, blijkt pas als de gebruiker hem aanneemt (neemAan). In een gewekte beurt gebeurt dat niet.
    ...((inhoud || !ik) && { bij: null, vrij: 0 }),
    // Legt een computer half werk terug, dan is het voor een andere (zie voorAnder in magDoen).
    ...(stand === 'te doen' && rij.bezig && { bezig: null, terug: rij.bezig === ctx.computerId ? rij.bezig : null }),
    // Meteen klaar gemeld, zonder eerst bezig: dan deed deze computer het.
    ...(stand === 'klaar' && ik && !rij.bezig && { bezig: ctx.computerId }),
    // Alleen werk dat de gebruiker zelf aannam, telt als voortgang, en één keer.
    ...(stand === 'klaar' && ik && nam && !rij.klaar_op && { klaar_op: ctx.nu }),
  });
}

// Zit er niemand anders in de lobby, en zat er ook nooit iemand? Dan kan een taak ook niet van een ander komen.
const alleen = ({ db, email }, lobbyId) => !db.prepare(`SELECT 1 FROM deelnemers WHERE lobby_id = :lobby AND email <> :email
  UNION ALL SELECT 1 FROM gebeurtenissen WHERE lobby_id = :lobby AND door <> :email LIMIT 1`).get({ lobby: lobbyId, email });

// De gebruiker nam deze taak aan op deze computer. Dat meldt alleen de plugin. Een taak uit een ander programma gaat dus nooit vanzelf naar zijn andere computers.
export function neemAan(ctx, lobbyId, nummer) {
  const rij = rijVan(ctx, lobbyId, nummer) ?? {};
  // Een ja van eerder blijft alleen staan als de tekst nog dezelfde is.
  const { geldig } = ctx.db.prepare(`SELECT ${GELDIG} AS geldig FROM werk w WHERE lobby_id = ? AND nummer = ?`).get(lobbyId, nummer) ?? {};
  // De gebruiker zei "alleen hier" op een andere computer, en die is ermee bezig. Wie hier alleen iets bij de taak zet, neemt hem niet over.
  if (geldig && rij.vrij === 2 && rij.bij !== ctx.computerId && rij.bezig === rij.bij) return;
  const ja = geldig && (rij.vrij === 1 || rij.bij === ctx.computerId) ? rij.vrij : 0;
  zet(ctx, lobbyId, nummer, { ...rij, bij: ctx.computerId, vrij: alleen(ctx, lobbyId) ? 1 : ja, tot: laatsteId(ctx) });
}

// De gebruiker bevestigde deze taak zelf, in het venster van een ander programma (zie bevestig.mjs). Dat is hetzelfde ja als vrijgeven in de plugin.
export function neemBevestigd(ctx, lobbyId, nummer) {
  const regel = ctx.db.prepare(`SELECT 1 FROM regels WHERE lobby_id = ? AND nummer = ? AND wie = ? AND soort = 'verdeling' AND vervallen = 0 AND stand <> 'klaar'`)
    .get(lobbyId, nummer, ctx.email);
  if (!regel) return;
  ctx.db.prepare('INSERT OR REPLACE INTO eigen_werk (email, lobby_id, nummer) VALUES (?, ?, ?)').run(ctx.email, lobbyId, nummer);
  zet(ctx, lobbyId, nummer, { ...rijVan(ctx, lobbyId, nummer), bij: ctx.computerId, vrij: 1, tot: laatsteId(ctx) });
  ctx.db.prepare('DELETE FROM taakpost WHERE lobby_id = ? AND nummer = ? AND email = ?').run(lobbyId, nummer, ctx.email);
}

// De inhoud van een taak staat in een bericht dat nieuw is of met "gewijzigd: " begint. De stand staat vóór de vrije tekst,
// dus dat is niet na te maken (zie noteer in opslag.mjs).
export const INHOUD = (g) => `(${g}.tekst LIKE 'gewijzigd: %' OR NOT EXISTS (SELECT 1 FROM gebeurtenissen e0
  WHERE e0.lobby_id = ${g}.lobby_id AND e0.nummer = ${g}.nummer AND e0.id < ${g}.id))`;

// Wie uit een lobby is gehaald, geeft daar niemand meer werk. In het dossier blijft het staan.
export const IS_LID = (lobby, wie) => `EXISTS (SELECT 1 FROM deelnemers lid WHERE lid.lobby_id = ${lobby} AND lid.email = ${wie} AND lid.status = 'actief')`;
// Komen de tekst van de taak en de overdracht erbij van mensen die er nog in zitten? r: de naam van de tabel met de taak.
export const VAN_LID = (r) => `(coalesce((SELECT ${IS_LID('v.lobby_id', 'v.door')} FROM gebeurtenissen v
    WHERE v.lobby_id = ${r}.lobby_id AND v.nummer = ${r}.nummer AND v.soort = 'verdeling' AND ${INHOUD('v')} ORDER BY v.id DESC LIMIT 1), 1)
  AND NOT EXISTS (SELECT 1 FROM overdrachten ov WHERE ov.lobby_id = ${r}.lobby_id AND ov.nummer = ${r}.nummer AND NOT ${IS_LID('ov.lobby_id', 'ov.door')}))`;

const EIGEN_OPEN = `FROM regels r JOIN eigen_werk o ON o.lobby_id = r.lobby_id AND o.nummer = r.nummer AND o.email = r.wie
  JOIN werk w ON w.lobby_id = r.lobby_id AND w.nummer = r.nummer
  WHERE r.lobby_id = :lobby AND r.wie = :email AND r.soort = 'verdeling' AND r.vervallen = 0 AND r.stand <> 'klaar'`;

// Kwam er na het ja nog een andere tekst, dan geldt het niet meer.
const GELDIG = `NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = w.lobby_id AND g.nummer = w.nummer AND g.id > w.tot AND ${INHOUD('g')})`;
const VRIJ = `CASE WHEN ${GELDIG} THEN w.vrij ELSE 0 END`;
const BIJ = `CASE WHEN ${GELDIG} THEN w.bij END`;

// Taken die nog op een ja van de gebruiker wachten voordat zijn andere computers eraan mogen. Op de computer waar hij ze gaf,
// of waar een taak nu bezig is zonder dat het daar mag. Weten we niet meer waar hij hem gaf, dan op allebei.
export const nogVrijTeGeven = (ctx, lobbyId) => (heeftMeer(ctx) && heeftPlugin(ctx) ? ctx.db.prepare(`SELECT r.nummer, r.tekst, (SELECT tekst FROM overdrachten v WHERE v.lobby_id = r.lobby_id AND v.nummer = r.nummer) AS overdracht,
  (SELECT c.naam FROM computers c WHERE c.id = w.voor) AS voor ${EIGEN_OPEN}
  AND ${VAN_LID('r')} AND ((${VRIJ} = 0 AND r.stand = 'te doen' AND coalesce(${BIJ}, :computer) = :computer) OR (${VRIJ} <> 1 AND w.bezig = :computer AND coalesce(${BIJ}, '') <> :computer)) ORDER BY r.nummer LIMIT 20`)
  .all({ lobby: lobbyId, email: ctx.email, computer: ctx.computerId }) : []);

// De gebruiker zei ja, in een venster van de plugin zelf. tot: het laatste bericht toen hij de tekst zag.
// Veranderde er daarna iets aan een taak, of wees hij een andere computer aan, dan geldt het ja daar niet voor. hier: alleen deze computer mag het.
export function geefVrij(ctx, lobbyId, nummers, tot, hier = false) {
  const mag = new Set(nogVrijTeGeven(ctx, lobbyId).map((r) => r.nummer));
  for (const nummer of nummers.filter((n) => mag.has(n))) {
    // Zegt de gebruiker "alleen hier", dan gaat dat voor op een computer die hij eerder aanwees.
    ctx.db.prepare(`UPDATE werk SET vrij = :vrij, bij = :computer, tot = :tot, voor = CASE WHEN :vrij = 2 THEN NULL ELSE voor END WHERE lobby_id = :lobby AND nummer = :nummer AND NOT EXISTS (
      SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = :lobby AND g.nummer = :nummer AND g.id > :tot
        AND (${INHOUD('g')} OR (g.door = :email AND (g.tekst LIKE '% | voor computer %' OR g.tekst LIKE '% | voor elke computer%'))))`)
      .run({ email: ctx.email, lobby: lobbyId, nummer, tot, vrij: hier ? 2 : 1, computer: ctx.computerId });
  }
}

// Wat deze computer nu zelf mag doen: eerst waar hij al aan begon, dan wat vrij is. Wacht een taak op antwoord, dan slaan we hem over.
export function magDoen(ctx, lobbyId) {
  const ids = new Set(computersVan(ctx).map((c) => c.id));
  const rijen = ctx.db.prepare(`SELECT r.nummer, ${BIJ} AS bij, w.bezig, ${VRIJ} AS vrij, EXISTS (SELECT 1 FROM regels v WHERE v.lobby_id = r.lobby_id AND v.soort = 'vraag'
      AND v.vraag_nummer = r.nummer AND v.gemaakt_door = r.wie AND v.status = 'open' AND v.aanname = 0 AND v.vervallen = 0) AS wacht, w.terug, r.gewijzigd_op,
      (SELECT s.id FROM sleutels s WHERE s.id = w.voor AND s.ingetrokken_op IS NULL) AS voor
    ${EIGEN_OPEN} AND ${VAN_LID('r')} ORDER BY r.nummer`).all({ lobby: lobbyId, email: ctx.email })
    .filter((r) => !r.voor || r.voor === ctx.computerId || r.bezig === ctx.computerId);
  const mij = rijen.filter((r) => r.bezig === ctx.computerId && (r.vrij === 1 || r.bij === ctx.computerId));
  // Zonder plugin begint een computer nergens zelf aan.
  const los = !heeftPlugin(ctx) ? [] : rijen.filter((r) => (r.vrij === 1 || (r.vrij === 2 && r.bij === ctx.computerId)) && !ids.has(r.bezig));
  const nummers = (lijst) => lijst.filter((r) => !r.wacht).map((r) => r.nummer);
  return { bezig: mij.map((r) => r.nummer), verder: heeftPlugin(ctx) ? nummers(mij) : [], los: nummers(los), open: rijen.length,
    voorAnder: nummers(los.filter((r) => r.terug === ctx.computerId)),
    // Ligt er al een poos, en niemand begon eraan.
    blijftLiggen: nummers(los.filter((r) => ctx.nu - r.gewijzigd_op > LANG)) };
}

// Een nieuwe overdracht kan het ja laten vervallen terwijl deze computer met de taak bezig is. Verder werken mag dan niet,
// maar zeggen dat het af is, of het teruggeven, wel. Niet als een ander of een andere computer de tekst wijzigde: dan is het ander werk.
export const magAfronden = (ctx, lobbyId) => ctx.db.prepare(`SELECT r.nummer ${EIGEN_OPEN} AND r.stand = 'bezig' AND w.bezig = :computer
  AND NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = w.lobby_id AND g.nummer = w.nummer AND g.id > w.tot AND ${INHOUD('g')}
    AND (g.door <> :email OR g.computer_id IS NOT :computer)) ORDER BY r.nummer`)
  .all({ lobby: lobbyId, email: ctx.email, computer: ctx.computerId }).map((r) => r.nummer);

// Hoeveel eigen taken maakte deze computer af? Werk van een andere computer is geen voortgang van deze.
export const aantalKlaar = ({ db, email, computerId }, lobbyId) => db.prepare(`SELECT count(*) AS n FROM werk w JOIN regels r ON r.lobby_id = w.lobby_id AND r.nummer = w.nummer
  WHERE w.lobby_id = ? AND r.wie = ? AND w.bezig = ? AND w.klaar_op IS NOT NULL`).get(lobbyId, email, computerId).n;

// Waar zijn de andere computers van de gebruiker mee bezig? op: wanneer die computer zich het laatst meldde. Alleen feiten: of het goed gaat, weet de hub niet.
export const eldersBezig = (ctx, lobbyId) => ctx.db.prepare(`SELECT r.nummer, coalesce(c.naam, 'een andere computer') AS naam, s.laatst_gebruikt_op AS op, r.gewijzigd_op AS taak_op,
    (SELECT op FROM voortgang v WHERE v.lobby_id = r.lobby_id AND v.nummer = r.nummer) AS voortgang_op, s.id
  FROM regels r JOIN werk w ON w.lobby_id = r.lobby_id AND w.nummer = r.nummer JOIN sleutels s ON s.id = w.bezig AND s.wie = r.wie AND s.ingetrokken_op IS NULL
  LEFT JOIN computers c ON c.id = s.id WHERE r.lobby_id = ? AND r.wie = ? AND r.vervallen = 0 AND r.stand = 'bezig' AND w.bezig <> ?
  ORDER BY s.laatst_gebruikt_op, r.nummer LIMIT 10`).all(lobbyId, ctx.email, ctx.computerId);

// Welke computer doet welke taak? Alleen van wie zijn computers koppelde.
export const waarBezig = (db, lobbyId) => new Map(db.prepare(`SELECT w.nummer, c.id FROM werk w JOIN computers c ON c.id = w.bezig
  JOIN sleutels s ON s.id = c.id AND s.ingetrokken_op IS NULL WHERE w.lobby_id = ?`).all(lobbyId).map((r) => [r.nummer, r.id]));

// Schreef er ooit een ander iets in deze lobby? Dan kan wat een AI in eigen woorden overdraagt ook van die ander komen.
// Ook als de gebruiker intussen typte, of als de AI het in het dossier las. Daarom ruimer dan invloedVan.
export const schreefEenAnder = ({ db, email }, lobbyId) => Boolean(db.prepare(`SELECT 1 FROM gebeurtenissen WHERE lobby_id = :lobby AND door <> :email
  AND soort IN ('vraag', 'antwoord', 'doel', 'verdeling', 'afspraak', 'besluit', 'beelden') UNION ALL SELECT 1 FROM via WHERE lobby_id = :lobby AND wie <> :email LIMIT 1`)
  .get({ lobby: lobbyId, email }));

// Van wie las de AI op deze computer iets, sinds zijn gebruiker daar voor het laatst typte? Wat hij daarna in de lobby zet,
// kan daar vandaan komen. Een andere computer van dezelfde persoon hoort dat erbij, ook als het via een derde ging.
export function invloedVan(ctx, lobbyId) {
  const { db, email, computerId } = ctx;
  // Bevestigde de gebruiker de tekst zelf, dan komt die van hem.
  if (ctx.bevestigd) return [];
  // Zonder plugin weet de hub niet wat er gelezen is, en of er een gebruiker bij was. Dan kan het van iedereen komen.
  if (!heeftPlugin(ctx)) {
    return db.prepare(`SELECT DISTINCT door AS wie FROM gebeurtenissen WHERE lobby_id = ? AND door <> ?
      AND soort IN ('vraag', 'antwoord', 'doel', 'verdeling', 'afspraak', 'besluit', 'beelden') ORDER BY door LIMIT 5`).all(lobbyId, email).map((r) => r.wie);
  }
  return db.prepare(`WITH plek AS (
      SELECT coalesce((SELECT mens_id FROM wekplekken WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer), 0) AS mens,
        (SELECT max(k.laatste_id) FROM gelezen k WHERE k.email = :email AND k.computer_id = :computer AND k.lobby_id = :lobby) AS gelezen)
    SELECT DISTINCT wie FROM (
      SELECT g.door AS wie FROM gebeurtenissen g, plek WHERE g.lobby_id = :lobby AND g.id > plek.mens AND g.id <= plek.gelezen AND g.door <> :email
        AND g.soort IN ('vraag', 'antwoord', 'doel', 'verdeling', 'afspraak', 'besluit', 'beelden')
      UNION SELECT v.wie FROM via v JOIN gebeurtenissen g ON g.id = v.gebeurtenis_id, plek
        WHERE v.lobby_id = :lobby AND g.door = :email AND g.computer_id <> :computer AND g.id > plek.mens AND g.id <= plek.gelezen)
    WHERE wie <> :email ORDER BY wie LIMIT 5`).all({ email, computer: computerId, lobby: lobbyId }).map((r) => r.wie);
}
