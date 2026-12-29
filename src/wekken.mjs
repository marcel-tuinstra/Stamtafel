// Welke sessie hoort bij een lobby, is er iets waarvoor die wakker moet worden, en wat mag die dan?
import { aantalKlaar, computersVan, INHOUD, IS_LID, magAfronden, magDoen, neemAan, nogVrijTeGeven, programmaVan, VAN_LID } from './computers.mjs';
import { bevestigPost, onthoudPost, post, postGezien } from './dicht.mjs';
import { systeemVan } from './kwijt.mjs';
import { bevestig, sessieId, volgnummer } from './nieuws.mjs';
import { HUB, kijker, ZICHTBAAR } from './opslag.mjs';
import { maakNamen } from './plek.mjs';

const gelezenTot = `coalesce((SELECT laatste_id FROM gelezen
  WHERE email = :email AND computer_id = :computer AND sessie = :sessie AND lobby_id = :lobby), 0)`;

const wieIs = ({ email, computerId }, sessie, lobby) => ({ email, computer: computerId, sessie: sessieId(sessie), lobby: lobby.id });

// De plek van iemand in een lobby waar nu geen chat van hem bij hoort. Nooit een sessie-id, want daar mag geen spatie in.
const VRIJ = ' ';
// Een chat meldt zich elke 5 seconden, en tijdens een beurt elke 30. Zo lang stil: dan is hij weg.
const WEG = 2 * 60_000;

// Welke chats zich per persoon en lobby melden: sinds wanneer aan één stuk, en wanneer voor het laatst.
// In het geheugen: na een herstart van de hub begint iedereen opnieuw.
const gemeld = new WeakMap();
function chatsBij(db, email, lobbyId) {
  if (!gemeld.has(db)) gemeld.set(db, new Map());
  const plek = `${lobbyId} ${email}`;
  if (!gemeld.get(db).has(plek)) gemeld.get(db).set(plek, new Map());
  return gemeld.get(db).get(plek);
}
const chatVan = (computer, sessie) => `${computer} ${sessie}`;

// kan: mag die chat nu wakker worden? lijst: begint hij nu zelf aan werk van de lijst? Niet gezegd is zoals het was.
function meldt({ db, nu }, wie, { kan, lijst } = {}) {
  const chats = chatsBij(db, wie.email, wie.lobby);
  for (const [chat, { laatst }] of chats) if (nu - laatst >= WEG) chats.delete(chat);
  const chat = chatVan(wie.computer, wie.sessie);
  const vorige = chats.get(chat);
  chats.set(chat, {
    sinds: vorige?.sinds ?? nu, laatst: nu, computer: wie.computer, sessie: wie.sessie, kan: kan ?? vorige?.kan ?? true, lijst: lijst ?? vorige?.lijst ?? true,
  });
}

// De plek komt vrij. mens_id blijft staan: dat zag de gebruiker al. Wat deze chat las, telt als verwerkt.
const VERWERKT = `verwerkt_id = max(verwerkt_id, coalesce((SELECT laatste_id FROM gelezen k WHERE k.email = wekplekken.email
  AND k.computer_id = wekplekken.computer_id AND k.sessie = wekplekken.sessie AND k.lobby_id = wekplekken.lobby_id), 0))`;

// Een chat hoort bij één lobby.
function verlaatAndere({ db }, wie) {
  db.prepare(`UPDATE wekplekken SET sessie = '${VRIJ}', ${VERWERKT}
    WHERE email = :email AND computer_id = :computer AND sessie = :sessie AND lobby_id <> :lobby`).run(wie);
}

// Deze chat stopt met de lobby, of gaat dicht. Alleen zijn eigen plek: had een andere chat hem al, dan blijft die.
export function gaatWeg(ctx, sessie, lobby) {
  const wie = wieIs(ctx, sessie, lobby);
  ctx.db.prepare(`UPDATE wekplekken SET sessie = '${VRIJ}', ${VERWERKT}
    WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer AND sessie = :sessie`).run(wie);
  chatsBij(ctx.db, wie.email, wie.lobby).delete(chatVan(wie.computer, wie.sessie));
}

// Hoort er op deze computer een chat bij die zich nog meldt? Niet deze sessie zelf.
export function andereChat({ db, nu, email, computerId }, sessie, lobbyId) {
  const rij = db.prepare('SELECT computer_id, sessie FROM wekplekken WHERE email = ? AND lobby_id = ? AND computer_id = ?').get(email, lobbyId, computerId);
  if (!rij || rij.sessie === VRIJ || rij.sessie === sessie) return false;
  return nu - (chatsBij(db, email, lobbyId).get(chatVan(rij.computer_id, rij.sessie))?.laatst ?? -Infinity) < WEG;
}

// Is de plek vrij, of meldt de chat die hem had zich niet meer? Dan is hij voor deze chat, als die er ooit bij kwam.
// Een open vraag die deze chat nog niet las, kan hem dan alsnog wekken.
function neemOver(ctx, wie) {
  const { db, nu } = ctx;
  const rij = db.prepare('SELECT computer_id, sessie FROM wekplekken WHERE email = ? AND lobby_id = ? AND computer_id = ?').get(wie.email, wie.lobby, wie.computer);
  if (!rij || rij.sessie === wie.sessie) return;
  if (rij.sessie !== VRIJ) {
    // Was deze chat zelf ook stil, zoals bij een laptop die sliep, dan zegt de stilte van de ander nog niets.
    const chats = chatsBij(db, wie.email, wie.lobby);
    if (chats.has(chatVan(rij.computer_id, rij.sessie)) || nu - chats.get(chatVan(wie.computer, wie.sessie)).sinds < WEG) return;
  }
  const { changes } = db.prepare(`UPDATE wekplekken SET sessie = :sessie, vanaf_id = min(vanaf_id, ${gelezenTot}), ${VERWERKT}
    WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer AND EXISTS (SELECT 1 FROM gelezen
      WHERE email = :email AND computer_id = :computer AND sessie = :sessie AND lobby_id = :lobby)`).run(wie);
  if (changes) verlaatAndere(ctx, wie);
}

// Eén sessie per computer en lobby: de laatste die erom vroeg. Een sessie die hier voor het eerst komt, krijgt daarna
// het hele dossier: alles tot nu telt dan als gelezen. Bij een sessie die al las, blijft staan wat ze nog niet zag.
export function hoortBij(ctx, sessie, lobby) {
  if (!sessieId(sessie)) return;
  if (!ctx.db.prepare(`SELECT 1 FROM gelezen
    WHERE email = :email AND computer_id = :computer AND sessie = :sessie AND lobby_id = :lobby`).get(wieIs(ctx, sessie, lobby))) {
    bevestig(ctx, lobby, sessie, Number.MAX_SAFE_INTEGER);
  }
  const { nieuw } = post(ctx, lobby, false, true);
  ctx.db.prepare(`INSERT OR REPLACE INTO wekplekken (email, lobby_id, computer_id, sessie, vanaf_id, mens_id, mens_op)
    VALUES (:email, :lobby, :computer, :sessie, (SELECT coalesce(max(id), 0) FROM gebeurtenissen), ${gelezenTot}, :nu)`)
    .run({ ...wieIs(ctx, sessie, lobby), nu: ctx.nu });
  meldt(ctx, wieIs(ctx, sessie, lobby));
  verlaatAndere(ctx, wieIs(ctx, sessie, lobby));
  // Wat al openstaat, leest hij nu in het dossier. Een nieuwe taak van een ander telt pas als lees hem echt toont, en is pas bekend als
  // de gebruiker daarna iets typt. Zonder deze rij zou hij nu al als gezien tellen.
  onthoudPost(ctx, lobby.id, nieuw, 0);
  toonde(ctx, sessie, lobby, Number.MAX_SAFE_INTEGER);
}

// In deze chat loopt een beurt: de AI werkt, ook als hij in de lobby niets zegt.
export function werkt(ctx, sessie, lobby) {
  ctx.db.prepare(`UPDATE wekplekken SET bezig_op = :nu
    WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer AND sessie = :sessie`).run({ ...wieIs(ctx, sessie, lobby), nu: ctx.nu });
}

// Alleen de plugin weet dat er een beurt loopt. Een oudere plugin zegt het niet, maar vraagt tijdens een beurt wel tussendoor om nieuws.
export const looptBeurt = ({ vorm, gezien, bezig }) => (vorm === 'wek' && bezig === true) || (vorm === 'tussendoor' && gezien === undefined);

// De gebruiker typte zelf iets. Wat zijn AI tot dan las, kan hij gezien hebben.
export function mensTypte(ctx, sessie, lobby) {
  ctx.db.prepare(`UPDATE wekplekken SET mens_id = max(mens_id, ${gelezenTot}), mens_op = :nu
    WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer AND sessie = :sessie`).run({ ...wieIs(ctx, sessie, lobby), nu: ctx.nu });
  postGezien(ctx, lobby.id);
}

// In een beurt van de gebruiker zette zijn AI deze taak op zijn naam of werkte hem bij: hij pakt hem op.
// Alleen op de naam van iemand staan is niet genoeg, want dat kan een ander doen. Veranderde een ander de taak nadat
// de gebruiker voor het laatst typte of meedeed, dan weet hij dat nog niet en telt het ook niet.
// Een andere tekst van zijn eigen andere computer telt net zo: die kan van een ander komen (zie invloedVan in computers.mjs).
export function pakOp(ctx, sessie, lobby, nummer) {
  const { changes } = ctx.db.prepare(`INSERT OR REPLACE INTO eigen_werk (email, lobby_id, nummer) SELECT wie, lobby_id, nummer FROM regels
    WHERE lobby_id = :lobby AND nummer = :nummer AND wie = :email AND soort = 'verdeling' AND vervallen = 0 AND stand <> 'klaar'
      AND NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.lobby_id = regels.lobby_id AND g.nummer = regels.nummer AND g.soort = 'verdeling'
        AND (g.door <> regels.wie OR (g.computer_id <> :computer AND ${INHOUD('g')}))
        AND g.id > coalesce((SELECT max(mens_id, vanaf_id) FROM wekplekken w
          WHERE w.lobby_id = regels.lobby_id AND w.email = regels.wie AND w.computer_id = :computer AND w.sessie = :sessie), 0))
      AND NOT EXISTS (SELECT 1 FROM taakpost p WHERE p.lobby_id = regels.lobby_id AND p.nummer = regels.nummer AND p.email = regels.wie AND p.computer_id = :computer AND p.stand < 3)`)
    .run({ ...wieIs(ctx, sessie, lobby), nummer });
  if (!changes) return;
  neemAan(ctx, lobby.id, nummer);
  // Nu is het eigen werk. Wijzigt een ander het later, dan begint het opnieuw.
  ctx.db.prepare('DELETE FROM taakpost WHERE lobby_id = ? AND nummer = ? AND email = ?').run(lobby.id, nummer, ctx.email);
}

const KAN_MEEPRATEN = (adres) => `EXISTS (SELECT 1 FROM deelnemers d2
  WHERE d2.lobby_id = l.id AND d2.email = ${adres} AND d2.status = 'actief' AND d2.rol <> 'meekijken')`;

// Dit bericht maakte de taak klaar. Een latere wijziging van een taak die al klaar was, telt niet.
// De stand staat vóór de vrije tekst, dus die is niet na te maken (zie noteer in opslag.mjs).
const KLAAR = (b) => `(${b}.tekst LIKE '[klaar] %' OR ${b}.tekst LIKE 'gewijzigd: [klaar] %')`;
const WERD_KLAAR = `${KLAAR('g')} AND NOT coalesce((SELECT ${KLAAR('v')} FROM gebeurtenissen v
  WHERE v.lobby_id = g.lobby_id AND v.nummer = g.nummer AND v.soort = 'verdeling' AND v.id < g.id ORDER BY v.id DESC LIMIT 1), 0)`;

// Eerst kijken of het nog speelt: een beantwoorde vraag is geen reden meer. Iets dat verviel, juist wel.
// Een vraag voor iemand die er niet is, wacht op de eigenaar: dezelfde regel als bij antwoord.
const VRAAG_VOOR_MIJ = `r.vervallen = 0 AND r.status = 'open' AND r.aanname = 0
    AND (r.voor = :email OR (r.voor IS NULL AND (l.eigenaar = :email OR r.gemaakt_door = l.eigenaar))
      OR (r.voor IS NOT NULL AND l.eigenaar = :email AND NOT ${KAN_MEEPRATEN('r.voor')}))
    AND NOT EXISTS (SELECT 1 FROM antwoorden a WHERE a.lobby_id = g.lobby_id AND a.vraag_nummer = g.nummer AND a.door = :email)`;

// Beelden bij een taak of vraag wekken zoals die taak of vraag zelf. Los gedeeld wekt niemand: daar hoort geen regel bij.
const REDENEN = `CASE
  WHEN g.soort = 'vraag' THEN ${VRAAG_VOOR_MIJ}
  WHEN g.soort = 'beelden' THEN (r.soort = 'verdeling' AND r.vervallen = 0 AND r.wie = :email AND r.stand <> 'klaar' AND ${VAN_LID('r')})
    OR (r.soort = 'vraag' AND ${VRAAG_VOOR_MIJ})
  WHEN g.soort = 'antwoord' THEN g.voor_email = :email AND r.vervallen = 0
  WHEN g.soort = 'verdeling' THEN (r.wie = :email AND (r.vervallen = 1 OR (r.stand <> 'klaar' AND ${VAN_LID('r')})))
    OR (l.eigenaar = :email AND r.stand = 'klaar' AND r.vervallen = 0 AND ${WERD_KLAAR})
    OR (l.eigenaar = :email AND (r.stand = 'klaar' OR r.vervallen = 1) AND NOT EXISTS (
      SELECT 1 FROM regels x WHERE x.lobby_id = g.lobby_id AND x.soort = 'verdeling' AND x.vervallen = 0 AND x.stand <> 'klaar'))
  WHEN g.soort IN ('besluit', 'afspraak', 'doel') THEN EXISTS (
    SELECT 1 FROM regels x WHERE x.lobby_id = g.lobby_id AND x.vervallen = 0
      AND ((x.soort = 'verdeling' AND x.wie = :email) OR (x.nummer = r.vraag_nummer AND x.gemaakt_door = :email)))
  ELSE 0 END`;

// Nieuws van een andere computer van dezelfde persoon. Nieuw werk staat hier niet bij: dat vindt een computer zelf (zie wek).
// Is eigen werk af, dan hoort de gebruiker dat, eigenaar of niet.
const REDENEN_EIGEN = `CASE
  WHEN g.soort = 'antwoord' THEN r.gemaakt_door = :email AND r.vervallen = 0
  WHEN g.soort = 'verdeling' THEN r.wie = :email AND r.stand = 'klaar' AND r.vervallen = 0 AND ${WERD_KLAAR}
  WHEN g.soort IN ('besluit', 'afspraak', 'doel') THEN g.van = 'persoon'
  ELSE 0 END`;

// --- Meer computers van één persoon. Een vraag of een nieuwtje komt op één daarvan.

const gerichtAan = (db, lobby, nummer) => db.prepare('SELECT voor FROM werk WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer)?.voor;
// Welke computers kunnen nu wakker worden? Net na een herstart van de hub weten we dat nog niet: dan telt ook wie zich nog niet meldde.
function actieve(ctx, lobby, wie, doet = (c) => c.kan) {
  const { db, nu, email } = ctx;
  const chats = [...chatsBij(db, email, lobby.id).values()].filter((c) => nu - c.laatst < WEG);
  const mijn = chats.filter((c) => c.computer === wie.computer);
  const vers = mijn.length && mijn.every((c) => nu - c.sinds < WEG);
  const plekken = db.prepare(`SELECT computer_id AS id, sessie FROM wekplekken WHERE email = ? AND lobby_id = ? AND sessie <> '${VRIJ}' ORDER BY mens_op DESC, computer_id`)
    .all(email, lobby.id);
  const eigen = new Set(computersVan(ctx).map((c) => c.id));
  return plekken.filter(({ id, sessie }) => {
    if (!eigen.has(id)) return false;
    // Alleen de chat met de plek wordt wakker. Is die weg, dan neemt een andere chat op die computer het zo over (zie neemOver).
    const houder = chats.find((c) => c.computer === id && c.sessie === sessie);
    if (houder) return doet(houder);
    const andere = chats.filter((c) => c.computer === id);
    return andere.length ? andere.some(doet) : Boolean(vers);
  }).map((p) => p.id);
}

// Een eigen computer maakte iets af. Een andere wijziging van een eigen computer is geen reden (zie REDENEN_EIGEN).
const eigenKlaar = (ctx, g) => g.soort === 'verdeling' && g.door === ctx.email;

// Waar typte de gebruiker het laatst, ook als die computer nu uit staat? Niet waar de chat met de lobby stopte: daar komt niets meer. Is het gelijk, dan niet bij wie het zelf deed.
const laatstGetypt = (ctx, lobby, niet) => {
  const eigen = new Set(computersVan(ctx).map((c) => c.id));
  return ctx.db.prepare(`SELECT computer_id AS id FROM wekplekken WHERE email = ? AND lobby_id = ? AND sessie <> '${VRIJ}' ORDER BY mens_op DESC, computer_id = ?, computer_id`)
    .all(ctx.email, lobby.id, niet).find((p) => eigen.has(p.id))?.id;
};

const bezigMet = (db, lobby, nummer) => db.prepare('SELECT bezig FROM werk WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer)?.bezig;

// Een besluit, afspraak of doel van de gebruiker uit een ander programma, zoals Codex. Met (persoon) komt dat daar alleen door na zijn bevestiging.
const uitProgramma = (ctx, g) => g.door === ctx.email && ['besluit', 'afspraak', 'doel'].includes(g.soort) && Boolean(programmaVan(ctx, g.computer_id));

// Voor welke computer is dit bericht? Wie aan de taak werkt, of wie het vroeg. Anders waar de gebruiker het laatst typte.
// Las een andere computer het nieuws al, dan is het daar afgehandeld. Voor een vraag geldt dat niet: die staat open tot het antwoord.
function computerVoor(ctx, lobby, wie, g, actief) {
  const { db, email } = ctx;
  // Wat de hub zelf zegt, staat op naam van de eigenaar, maar komt niet van een van zijn computers.
  const niet = g.door === email && g.computer_id !== HUB ? g.computer_id : null;
  let beste = null;
  // Eén plek, en niet waar het werk gedaan is: daar staat het al. Staat die computer uit, dan wacht het tot hij weer aan gaat.
  // Typt de gebruiker intussen ergens anders, dan leest hij het daar bij zijn bericht.
  if (eigenKlaar(ctx, g)) {
    const plek = laatstGetypt(ctx, lobby, niet);
    return plek === niet ? null : plek;
  }
  // Daar is geen chat die het vertelt. Dus naar waar de gebruiker het laatst typte, ook als die computer niet bezig is.
  if (uitProgramma(ctx, g) || g.computer_id === HUB) beste = laatstGetypt(ctx, lobby, niet);
  else if (g.soort === 'vraag') beste = gerichtAan(db, lobby, g.nummer) ?? (g.taak && bezigMet(db, lobby, g.taak));
  else if (g.soort === 'verdeling') beste = bezigMet(db, lobby, g.nummer);
  else if (g.soort === 'beelden') beste = bezigMet(db, lobby, g.nummer) ?? gerichtAan(db, lobby, g.nummer);
  else if (g.soort === 'antwoord') {
    beste = db.prepare("SELECT computer_id FROM gebeurtenissen WHERE lobby_id = ? AND nummer = ? AND soort = 'vraag' AND door = ? ORDER BY id LIMIT 1")
      .get(lobby.id, g.nummer, email)?.computer_id;
    if (niet) return beste;
  } else if (magDoen(ctx, lobby.id).bezig.length) return wie.computer;
  // Een besluit van de gebruiker zelf raakt alleen een computer die bezig is.
  else if (niet) return null;
  if (actief.includes(beste) && beste !== niet) return beste;
  if (g.soort !== 'vraag' && !niet && db.prepare('SELECT 1 FROM gelezen WHERE email = ? AND lobby_id = ? AND computer_id <> ? AND laatste_id >= ?')
    .get(email, lobby.id, wie.computer, g.id)) return null;
  return actief.find((id) => id !== niet);
}

// De open vragen voor deze gebruiker die op deze computer horen en nog nergens te zien waren. Zo komt een vraag één keer in beeld,
// en beantwoord op de ene computer is beantwoord op de andere. null: hij heeft maar één computer, dan geldt gewoon wat gelezen is.
export function vragenHier(ctx, sessie, lobby) {
  if (computersVan(ctx).length < 2 || lobby.status !== 'open' || lobby.rol === 'meekijken') return null;
  const wie = wieIs(ctx, sessie, lobby);
  const actief = actieve(ctx, lobby, wie);
  return ctx.db.prepare(`SELECT max(g.id) AS id, g.nummer, g.door, g.computer_id, g.soort, r.vraag_nummer AS taak,
      (SELECT group_concat(t.computer_id) FROM getoond t WHERE t.lobby_id = r.lobby_id AND t.nummer = r.nummer AND t.email = :email) AS getoond
    FROM regels r JOIN gebeurtenissen g ON g.lobby_id = r.lobby_id AND g.nummer = r.nummer AND g.soort = 'vraag'
    WHERE r.lobby_id = :lobby AND r.soort = 'vraag' AND r.voor = :email AND r.status = 'open' AND r.vervallen = 0 AND r.aanname = 0
      AND ${IS_LID('r.lobby_id', 'r.gemaakt_door')}
      AND NOT EXISTS (SELECT 1 FROM antwoorden a WHERE a.lobby_id = r.lobby_id AND a.vraag_nummer = r.nummer AND a.door = :email AND a.tekst LIKE 'Aanname: %')
    GROUP BY g.nummer ORDER BY id`).all({ email: ctx.email, lobby: lobby.id })
    .filter((g) => !(g.door === ctx.email && g.computer_id === wie.computer))
    .filter((g) => !g.getoond?.split(',').some((id) => id === wie.computer || actief.includes(id)))
    // Wordt de chat hier niet wakker, dan ziet de gebruiker hem zodra hij hier iets typt: liever dubbel dan kwijt.
    .filter((g) => !actief.includes(wie.computer) || computerVoor(ctx, lobby, wie, g, actief) === wie.computer);
}

// Deze vragen stonden in het nieuws of het dossier van deze chat. Geeft hoeveel dat er waren.
export function toonde(ctx, sessie, lobby, tot) {
  const hier = (vragenHier(ctx, sessie, lobby) ?? []).filter((g) => g.id <= tot);
  for (const g of hier) {
    ctx.db.prepare('INSERT OR IGNORE INTO getoond (lobby_id, nummer, email, computer_id) VALUES (?, ?, ?, ?)').run(lobby.id, g.nummer, ctx.email, ctx.computerId);
  }
  return hier.length + bevestigPost(ctx, lobby.id, tot);
}

// De computers die dit nu ook echt mogen: niet die stilliggen omdat ze iets van een ander lazen.
const zonderStil = (ctx, lobby, ids) => {
  const { stil } = post(ctx, lobby, true);
  return ids.filter((id) => !stil.has(id));
};

// Legde deze computer iets terug, dan is dat voor een andere. Mag of kan geen andere het nu, dan doet hij het toch zelf.
// Een computer die aan staat maar niet zelf aan de lijst begint, telt tien minuten mee: hij kan net een beurt afmaken.
function losVoor(ctx, lobby, aan, begint) {
  const { los, voorAnder, blijftLiggen } = magDoen(ctx, lobby.id);
  if (!voorAnder.length) return los;
  const elders = (ids) => new Set(ids.filter((id) => id !== ctx.computerId).flatMap((id) => magDoen({ ...ctx, computerId: id }, lobby.id).los));
  const [nu, straks] = [elders(aan), elders(begint)];
  return los.filter((n) => !voorAnder.includes(n) || !(blijftLiggen.includes(n) ? straks : nu).has(n));
}
const DOET_LIJST = (c) => c.kan && c.lijst;
export function losHier(ctx, lobby) {
  const wie = { email: ctx.email, computer: ctx.computerId };
  return losVoor(ctx, lobby, zonderStil(ctx, lobby, actieve(ctx, lobby, wie)), zonderStil(ctx, lobby, actieve(ctx, lobby, wie, DOET_LIJST)));
}

// Wie van de computers zonder werk krijgt welke vrije taak? Zo beginnen twee computers niet aan hetzelfde.
// Beginnen ze toch tegelijk, dan wint de eerste (zie pakTaak in computers.mjs).
function volgendeTaak(ctx, lobby, wie) {
  const mijn = magDoen(ctx, lobby.id);
  if (!chatsBij(ctx.db, wie.email, wie.lobby).get(chatVan(wie.computer, wie.sessie))?.lijst) return null;
  if (mijn.verder.length) return mijn.verder[0];
  const begint = zonderStil(ctx, lobby, actieve(ctx, lobby, wie, DOET_LIJST)).sort();
  const vrij = begint.filter((id) => !magDoen({ ...ctx, computerId: id }, lobby.id).verder.length);
  // Om de beurt de eerste die voor die computer mag. Niet elke taak mag overal.
  const verdeeld = new Set();
  const aan = zonderStil(ctx, lobby, actieve(ctx, lobby, wie));
  for (const id of vrij) {
    const eerste = losVoor({ ...ctx, computerId: id }, lobby, aan, begint).find((n) => !verdeeld.has(n));
    if (id === wie.computer) return eerste ?? null;
    verdeeld.add(eerste);
  }
  return null;
}

// Nieuwe taken van een ander die nog op geen enkele computer te lezen waren. Eén computer die niets meer te doen heeft, wordt ervoor wakker
// en vertelt het. Hebben ze allemaal nog werk, dan gaat dat voor (zie dicht.mjs).
const wektNog = (n) => n.stand !== 'klaar' || n.vervallen === 1;
function takenHier(ctx, lobby, { nieuw, stil, kreeg }, actief) {
  const vrij = actief.find((id) => {
    const { bezig, los } = magDoen({ ...ctx, computerId: id }, lobby.id);
    return stil.has(id) || !(bezig.length + los.length);
  });
  if (vrij !== ctx.computerId) return [];
  // Van wie er niet meer in zit, maakt een taak niemand wakker.
  return nieuw.filter((n) => (n.lid || n.vervallen) && wektNog(n) && !actief.some((id) => kreeg(id, n))).map((n) => ({ ...n, soort: 'verdeling' }));
}

function tekstVan(ctx, lobby, nummer) {
  const g = ctx.db.prepare(`SELECT door, computer_id FROM gebeurtenissen g WHERE lobby_id = ? AND nummer = ? AND soort = 'verdeling' AND ${INHOUD('g')}
    ORDER BY id DESC LIMIT 1`).get(lobby.id, nummer);
  return g?.door === ctx.email ? systeemVan(ctx, g.computer_id) : null;
}

// Heeft de gebruiker hier eigen werk, is er nieuws dat hij nog niet zag, en veranderde een ander intussen zijn taken?
const NIEUW = `SELECT ${KAN_MEEPRATEN(':email')} AND EXISTS (
    SELECT 1 FROM eigen_werk o WHERE o.lobby_id = l.id AND o.email = :email) AS eigen,
  EXISTS (SELECT 1 FROM gebeurtenissen e JOIN regels x ON x.lobby_id = e.lobby_id AND x.nummer = e.nummer AND x.wie = :email
    WHERE e.lobby_id = l.id AND e.soort = 'verdeling' AND e.door <> :email AND e.id > :mens
      AND NOT EXISTS (SELECT 1 FROM eigen_werk o WHERE o.lobby_id = l.id AND o.nummer = x.nummer AND o.email = :email)) AS veranderd,
  EXISTS (SELECT 1 FROM gebeurtenissen e WHERE e.lobby_id = l.id AND e.door <> :email AND e.id > max(:mens, w.vanaf_id)
    AND e.soort IN ('vraag', 'antwoord', 'doel', 'verdeling', 'afspraak', 'besluit', 'beelden')) AS nieuw
  FROM lobbys l JOIN wekplekken w ON w.lobby_id = l.id AND w.email = :email AND w.computer_id = :computer AND w.sessie = :sessie
  WHERE l.id = :lobby`;

// Wie er na bericht "sinds" bij kwam. Een bericht is hier genummerd zoals bij lees met vanaf.
function sindsdien({ db, email }, lobby, sinds) {
  const { laatste } = db.prepare(`SELECT count(*) AS laatste FROM gebeurtenissen g WHERE lobby_id = :lobby AND ${ZICHTBAAR('g')}`)
    .get({ lobby: lobby.id, kijker: kijker(lobby) });
  if (sinds === undefined) return { laatste, binnen: [] };
  const nieuwe = db.prepare(`SELECT soort, door, computer_id FROM gebeurtenissen g WHERE lobby_id = :lobby AND ${ZICHTBAAR('g')}
    ORDER BY id LIMIT -1 OFFSET :sinds`).all({ lobby: lobby.id, kijker: kijker(lobby), sinds });
  const namen = maakNamen(db);
  const binnen = new Set(nieuwe.filter((g) => g.soort === 'meedoen' && g.door !== email).map((g) => namen.wie(g.door, g.computer_id)));
  return { laatste, binnen: [...binnen].slice(0, 5) };
}

// Het nieuws zelf komt met het bericht dat de sessie daarna krijgt, en telt dan pas als gelezen.
// kan: mag deze chat nu wakker worden? Zo niet, dan neemt hij ook niets over: dan hoort niemand het nieuws.
export function wek(ctx, sessie, lobby, sinds, kan, lijst) {
  const { db } = ctx;
  const wie = wieIs(ctx, sessie, lobby);
  if (lobby.status === 'open' && wie.sessie) {
    // Een oudere plugin zegt alleen dat hij niet wakker kan worden, en niet dat het weer mag. Aan sinds is te zien dat hij rondkijkt.
    meldt(ctx, wie, { kan: kan ?? (sinds !== undefined ? true : undefined), lijst });
    if (kan !== false) neemOver(ctx, wie);
  }
  const wekker = db.prepare(`SELECT (SELECT max(mens_id) FROM wekplekken WHERE email = :email AND lobby_id = :lobby) AS mens_id,
      (SELECT max(mens_op) FROM wekplekken WHERE email = :email AND lobby_id = :lobby) AS mens_op FROM wekplekken
    WHERE email = :email AND lobby_id = :lobby AND computer_id = :computer AND sessie = :sessie`).get(wie);
  if (!wekker || lobby.status !== 'open') return { hoort: false, tot: 0, van: [], werk: false, ...sindsdien(ctx, lobby, sinds) };
  const meer = computersVan(ctx).length > 1;
  const stand = db.prepare(NIEUW).get({ ...wie, mens: wekker.mens_id });
  const mag = meer ? magDoen(ctx, lobby.id) : null;
  // Met meer computers ligt alleen de computer stil die de nieuwe taak las. De andere gaan door.
  const taken = post(ctx, lobby, true);
  const stil = meer ? taken.stil.has(ctx.computerId) : Boolean(stand.nieuw && stand.veranderd);
  const werk = Boolean(stand.eigen && !stil && (!meer || mag.bezig.length));
  let redenen = db.prepare(`SELECT g.id, g.door, g.soort, g.nummer, g.computer_id, g.voor_email, r.voor,
      EXISTS (SELECT 1 FROM via v WHERE v.gebeurtenis_id = g.id) AS via FROM wekplekken w
    JOIN lobbys l ON l.id = w.lobby_id
    JOIN gebeurtenissen g ON g.lobby_id = l.id AND g.id > w.vanaf_id AND g.id > ${gelezenTot}
      AND (g.id > w.verwerkt_id OR g.soort = 'vraag')
    JOIN regels r ON r.lobby_id = g.lobby_id AND r.nummer = g.nummer
    WHERE w.email = :email AND w.lobby_id = :lobby AND w.computer_id = :computer AND w.sessie = :sessie
      AND ${KAN_MEEPRATEN('w.email')} AND (g.computer_id = '${HUB}' OR ${IS_LID('g.lobby_id', 'g.door')}) AND CASE WHEN g.door <> w.email THEN ${REDENEN}
        ELSE :meer = 1 AND g.computer_id <> w.computer_id AND ${REDENEN_EIGEN} END ORDER BY g.id DESC LIMIT 200`).all({ ...wie, meer: Number(meer) });
  // Iemand kwam binnen terwijl er veel geraden werd. Dat wekt alleen de host. Er hoort geen regel bij, dus staat het niet hierboven.
  redenen = [...redenen, ...db.prepare(`SELECT g.id, g.door, g.soort, g.nummer, g.computer_id, g.voor_email, NULL AS voor, 0 AS via FROM wekplekken w
    JOIN gebeurtenissen g ON g.lobby_id = w.lobby_id AND g.soort = 'verdacht' AND g.voor_email = w.email
      AND g.id > w.vanaf_id AND g.id > ${gelezenTot} AND g.id > w.verwerkt_id
    WHERE w.email = :email AND w.lobby_id = :lobby AND w.computer_id = :computer AND w.sessie = :sessie`).all(wie)].sort((a, b) => b.id - a.id);
  let open = [];
  const taak = !meer || stil || lobby.rol === 'meekijken' ? null : volgendeTaak(ctx, lobby, wie);
  if (meer) {
    const actief = actieve(ctx, lobby, wie);
    redenen = redenen.filter((g) => !(g.soort === 'vraag' && g.voor === ctx.email) && computerVoor(ctx, lobby, wie, g, actief) === wie.computer);
    const los = new Set(taken.nieuw.filter(wektNog).map((n) => n.nummer));
    redenen = redenen.filter((g) => !(['verdeling', 'beelden'].includes(g.soort) && los.has(g.nummer)));
    const vragen = [...(vragenHier(ctx, sessie, lobby) ?? []), ...(lobby.rol === 'meekijken' ? [] : takenHier(ctx, lobby, taken, actief))];
    open = vragen.map((g) => g.nummer);
    // Gaat deze computer zo zelf verder met eigen werk, dan leest hij daarbij wat er af is. Een aparte beurt zou dat werk ophouden.
    if (taak) redenen = redenen.filter((g) => !eigenKlaar(ctx, g));
    redenen = [...redenen, ...vragen.map((g) => ({ ...g, via: db.prepare('SELECT 1 FROM via WHERE gebeurtenis_id = ?').get(g.id) }))].sort((a, b) => b.id - a.id);
  }
  const namen = maakNamen(db);
  return {
    hoort: true, tot: redenen.length ? volgnummer(db, lobby, redenen[0].id) : 0,
    van: [...new Set(redenen.filter((g) => g.computer_id !== HUB).map((g) => namen.wie(g.door, g.computer_id)))].slice(0, 3), werk,
    ...(meer && {
      computers: computersVan(ctx).length,
      // Een vraag kan hierheen verhuizen als de andere computer uitgaat. Aan tot is dat niet te zien.
      vragen: open,
      // Komt het van een ander, of kan het via een andere eigen computer van een ander komen? Dan gelden de gewone grenzen.
      // Werk dat af is, telt daar niet bij: daar zit altijd echt werk tussen, dus het gaat nooit eindeloos heen en weer.
      vreemd: redenen.some((g) => !eigenKlaar(ctx, g) && (g.door !== ctx.email || g.via || g.computer_id === HUB)),
      // Alleen eigen werk dat af is. Dat telt ook niet als een beurt waarin niets af kwam.
      af: redenen.length > 0 && redenen.every((g) => eigenKlaar(ctx, g) || uitProgramma(ctx, g)),
      taak,
      // Op welk soort eigen computer de tekst van die taak het laatst vandaan kwam. Null: dat weten we niet.
      taakVan: taak ? tekstVan(ctx, lobby, taak) : null,
      mag: stil ? [] : [...mag.bezig, ...mag.los],
      afronden: stil ? [] : magAfronden(ctx, lobby.id),
      klaar: aantalKlaar(ctx, lobby.id),
      mens: wekker.mens_op,
      vrijgeven: nogVrijTeGeven(ctx, lobby.id).map((r) => ({ nummer: r.nummer, tekst: `${r.tekst}${r.voor ? ` (alleen voor computer ${r.voor})` : ''}${r.overdracht ? ` (overdracht: ${r.overdracht})` : ''}` })),
    }),
    ...sindsdien(ctx, lobby, sinds),
  };
}
