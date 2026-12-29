// Nog een computer van dezelfde persoon. De computer die er al is, zegt ja: die maakt een link voor één computer, een kwartier geldig.
// De nieuwe computer zegt alleen dat hij het zelf is. Zonder zo'n link wordt niemand dezelfde persoon, wat hij ook opgeeft.
import { heeftMeer, heeftPlugin, INHOUD, isCodex, noemComputer } from './computers.mjs';
import { hernoemOok, PLEKKEN } from './hernoemen.mjs';
import { naamVan } from './namen.mjs';
import { fout, gebeurtenis, nieuweLink, openLobbys, trekLinksIn } from './opslag.mjs';
import { heeftCodexPlugin, isAnders } from './uitgave.mjs';

const MINUTEN = 15;
export const MAX_COMPUTERS = 10;

const geldige = (db, wie) => db.prepare(`SELECT s.id, c.naam, s.laatst_gebruikt_op FROM sleutels s LEFT JOIN computers c ON c.id = s.id
  WHERE s.wie = ? AND s.ingetrokken_op IS NULL ORDER BY s.gemaakt_op, s.rowid`).all(wie).map((c, i) => ({ ...c, naam: c.naam ?? `computer-${i + 1}` }));

const trekKoppelsIn = (db, nu, wie) => db.prepare(`UPDATE links SET ingetrokken_op = ? WHERE wie = ? AND ingetrokken_op IS NULL
  AND code IN (SELECT code FROM koppels)`).run(nu, wie);

// Is dit een link voor een andere computer, en geen link van de beheerder?
export const koppelVan = (db, code) => db.prepare('SELECT * FROM koppels WHERE code = ?').get(code);

export const aantalComputers = (db, wie) => geldige(db, wie).length;
export const zitVol = (db, wie) => aantalComputers(db, wie) >= MAX_COMPUTERS;

function geefNaam(ctx, id, naam) {
  if (naam || !ctx.db.prepare('SELECT 1 FROM computers WHERE id = ?').get(id)) return noemComputer(ctx, id, naam);
  return ctx.db.prepare('SELECT naam FROM computers WHERE id = ?').get(id).naam;
}

// lobby: daar gaat de andere computer meteen in verder.
export function maakKoppelLink(ctx, { naam, deze, lobby }) {
  const { db, nu, email, computerId } = ctx;
  if (zitVol(db, email)) fout(`Je hebt al ${MAX_COMPUTERS} computers. Haal er eerst een weg.`);
  if (!db.prepare('SELECT 1 FROM computers WHERE id = ?').get(computerId)) geefNaam(ctx, computerId, deze);
  // Hooguit één tegelijk.
  trekKoppelsIn(db, nu, email);
  const link = nieuweLink(db, nu, { wie: email, door: email, duur: MINUTEN * 60_000 });
  db.prepare('INSERT INTO koppels (code, naam, computer_id, lobby_id) VALUES (?, ?, ?, ?)')
    .run(link.code.replace('-', ''), naamVan(naam) || null, computerId, lobby ?? null);
  return { link, minuten: MINUTEN };
}

const RANG = { meekijken: 1, meepraten: 2, eigenaar: 3 };

// Twee namen blijken één persoon. Alles van oud gaat naar nu: lobby's, taken, berichten en sleutels. Er gaat niets verloren.
function voegSamen(ctx, oud) {
  const { db, nu: tijd, email: nu } = ctx;
  const van = (wie) => db.prepare('SELECT * FROM deelnemers WHERE email = ?').all(wie);
  const mijn = new Map(van(nu).map((d) => [d.lobby_id, d]));
  const zijn = van(oud);
  // Wie iets vroeg of kreeg, is nu iemand anders (zie herkennen.mjs): dat ja is niet meer te geven.
  db.prepare("UPDATE aanvragen SET uitslag = 'weg' WHERE uitslag IS NULL AND (van = :oud OR wie = :oud)").run({ oud });
  // Een ja op de ene computer gold nog niet voor de andere.
  db.prepare('UPDATE werk SET vrij = 0 WHERE EXISTS (SELECT 1 FROM regels r WHERE r.lobby_id = werk.lobby_id AND r.nummer = werk.nummer AND r.wie IN (?, ?))').run(oud, nu);
  for (const d of zijn.filter((r) => mijn.has(r.lobby_id))) {
    const m = mijn.get(d.lobby_id);
    db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email = ?').run(d.lobby_id, oud);
    db.prepare('UPDATE deelnemers SET rol = ?, status = ? WHERE lobby_id = ? AND email = ?')
      .run(RANG[d.rol] > RANG[m.rol] ? d.rol : m.rol, [d.status, m.status].includes('actief') ? 'actief' : 'uitgenodigd', d.lobby_id, nu);
  }
  for (const [tabel, veld] of PLEKKEN) {
    db.prepare(`UPDATE OR IGNORE ${tabel} SET ${veld} = ? WHERE ${veld} = ?`).run(nu, oud);
    // Wat er dan nog staat, had de ander al.
    db.prepare(`DELETE FROM ${tabel} WHERE ${veld} = ?`).run(oud);
  }
  hernoemOok(db, oud, nu);
  // Hadden ze allebei een computer met dezelfde naam, dan krijgt er een een nummer. Anders haal je later de verkeerde weg.
  const namen = new Set();
  for (const c of db.prepare('SELECT c.id, c.naam FROM computers c JOIN sleutels s ON s.id = c.id WHERE s.wie = ? AND s.ingetrokken_op IS NULL ORDER BY c.op, c.id').all(nu)) {
    namen.add(namen.has(c.naam) ? noemComputer(ctx, c.id, c.naam) : c.naam);
  }
  // Je staat niet op je eigen lijst, en iets van jezelf komt niet van een ander.
  db.prepare('DELETE FROM lijst WHERE wie = :nu AND lobby_id IN (SELECT id FROM lobbys WHERE eigenaar = :nu)').run({ nu });
  db.prepare('DELETE FROM adresboek WHERE eigenaar = :nu AND wie = :nu').run({ nu });
  db.prepare('DELETE FROM via WHERE wie = :nu AND gebeurtenis_id IN (SELECT id FROM gebeurtenissen WHERE door = :nu)').run({ nu });
  db.prepare('INSERT OR REPLACE INTO hernoemd (oud, nu, op) VALUES (?, ?, ?)').run(oud, nu, tijd);
  return zijn.filter((d) => d.status === 'actief').map((d) => d.lobby_id);
}

// Zo lang blijft de melding over een nieuwe computer staan (zie kwijt.mjs).
export const NIEUW_DUURT = 14 * 24 * 60 * 60 * 1000;

// Deze computers kwamen er op jouw naam bij. niet: wie het al weet. Ook elke nieuwe zelf.
export function noteerNieuw(db, nu, ids, niet = []) {
  db.prepare('DELETE FROM nieuwe_computers WHERE op <= ?').run(nu - NIEUW_DUURT);
  const weet = [...new Set([...niet, ...ids])].filter(Boolean).join(' ');
  for (const id of ids) db.prepare('INSERT OR REPLACE INTO nieuwe_computers (computer_id, niet, op) VALUES (?, ?, ?)').run(id, weet, nu);
}

// De nieuwe computer hoort er nu bij. was: de naam die hij hier al had, als die er was.
// bevestigd: de computer waar de gebruiker ja zei, als er geen koppelcode was.
export function rondAf({ db, nu, wie, id }, koppel, was, zelf, { houdNaam = false, bevestigd } = {}) {
  const ctx = { db, nu, email: wie, computerId: id };
  // Van die andere naam komen al zijn computers mee.
  const mee = was ? geldige(db, was).map((c) => c.id) : [];
  noteerNieuw(db, nu, [...new Set([id, ...mee])], [koppel.computer_id, bevestigd]);
  const samen = was ? voegSamen(ctx, was) : [];
  const naam = geefNaam(ctx, id, koppel.naam ?? zelf);
  // Alleen wat de gebruiker met noem koos, blijft. Deze naam mag nog plaatsmaken voor de plek.
  if (!houdNaam) db.prepare("UPDATE computers SET plek = NULL WHERE id = ? AND plek <> ''").run(id);
  for (const l of openLobbys(ctx)) {
    if (samen.includes(l.id)) gebeurtenis(ctx, l.id, { soort: 'naam', tekst: was });
    gebeurtenis(ctx, l.id, { soort: 'computer', tekst: naam });
  }
  return naam;
}

// De lobby van waaruit de link gemaakt is, als die nog open is en de persoon er nog in zit.
export const lobbyVan = (db, wie, koppel) => db.prepare(`SELECT l.id, l.naam, d.rol FROM lobbys l JOIN deelnemers d ON d.lobby_id = l.id
  WHERE l.id = ? AND d.email = ? AND d.status = 'actief' AND l.status = 'open'`).get(koppel.lobby_id, wie) ?? null;

// Deze computer komt er niet meer in. Hij kende de links van zijn lobby's, dus die werken ook niet meer.
// Wat hij als laatste aanpaste of goedkeurde, wacht weer op een ja: bij diefstal kan dat van een ander zijn.
export function neemAf(db, nu, id, alleLinks = false) {
  const rij = db.prepare('UPDATE sleutels SET ingetrokken_op = ? WHERE id = ? AND ingetrokken_op IS NULL RETURNING wie').get(nu, String(id));
  if (!rij) return null;
  const { wie } = rij;
  // Wie geen eigenaar is, kent alleen de link van zijn eigen soort. Zo haalt een meekijker niet steeds alle uitnodigingen weg.
  for (const l of db.prepare("SELECT lobby_id, rol FROM deelnemers WHERE email = ? AND status = 'actief'").all(wie)) {
    trekLinksIn(db, nu, l.lobby_id, alleLinks || l.rol === 'eigenaar' ? undefined : l.rol);
  }
  trekKoppelsIn(db, nu, wie);
  for (const tabel of ['wekplekken', 'wekkers', 'getoond', 'taakpost', 'wissels', 'koekjes', 'kenmerken', 'afgewezen', 'herken_gemeld', 'nieuwe_computers']) db.prepare(`DELETE FROM ${tabel} WHERE computer_id = ?`).run(id);
  // Niet wissen: een aanvraag telt mee in de grens per dag.
  db.prepare("UPDATE aanvragen SET uitslag = 'weg' WHERE computer_id = ? AND uitslag IS NULL").run(id);
  const open = db.prepare(`DELETE FROM eigen_werk WHERE email = :wie AND (EXISTS (SELECT 1 FROM werk w
      WHERE w.lobby_id = eigen_werk.lobby_id AND w.nummer = eigen_werk.nummer AND w.bij = :id)
    OR (SELECT g.computer_id FROM gebeurtenissen g WHERE g.lobby_id = eigen_werk.lobby_id AND g.nummer = eigen_werk.nummer AND g.door = :wie
      AND ${INHOUD('g')} ORDER BY g.id DESC LIMIT 1) = :id
    OR EXISTS (SELECT 1 FROM overdrachten v WHERE v.lobby_id = eigen_werk.lobby_id AND v.nummer = eigen_werk.nummer AND v.computer_id = :id)) RETURNING lobby_id, nummer`).all({ wie, id });
  for (const r of open) db.prepare('UPDATE werk SET bij = NULL, vrij = 0 WHERE lobby_id = ? AND nummer = ?').run(r.lobby_id, r.nummer);
  // Wat alleen voor deze computer was, gaat niet vanzelf naar een andere: dat vraagt een nieuw ja.
  db.prepare('UPDATE werk SET voor = NULL, bij = NULL, vrij = 0 WHERE voor = ?').run(id);
  // Waar hij mee bezig was, doet nu niemand meer. Dat moet iedereen kunnen zien, en een andere computer kan het dan oppakken.
  for (const r of db.prepare(`SELECT r.lobby_id, r.nummer, r.tekst, r.van FROM werk w JOIN regels r ON r.lobby_id = w.lobby_id AND r.nummer = w.nummer
    WHERE w.bezig = ? AND r.wie = ? AND r.stand = 'bezig' AND r.vervallen = 0`).all(id, wie)) {
    db.prepare("UPDATE regels SET stand = 'te doen', gewijzigd_op = ? WHERE lobby_id = ? AND nummer = ?").run(nu, r.lobby_id, r.nummer);
    gebeurtenis({ db, nu, email: wie, computerId: String(id) }, r.lobby_id, { soort: 'verdeling', nummer: r.nummer, van: r.van, voorEmail: wie, tekst: r.tekst, voorop: '[te doen] ' });
  }
  db.prepare('UPDATE werk SET bezig = NULL WHERE bezig = ? AND klaar_op IS NULL').run(id);
  return { wie, open: open.map((r) => `#${r.nummer} in "${db.prepare('SELECT naam FROM lobbys WHERE id = ?').get(r.lobby_id).naam}"`) };
}

function zoek(ctx, naam) {
  const lijst = geldige(ctx.db, ctx.email);
  const gevonden = lijst.filter((c) => c.naam === naamVan(naam));
  if (gevonden.length > 1) fout('Er zijn meer computers met die naam. Geef ze eerst elk een andere naam.');
  return gevonden[0] ?? fout(`Je hebt geen computer die zo heet. Je computers: ${lijst.map((c) => c.naam).join(', ')}.`);
}

const DAG = 24 * 60 * 60 * 1000;
export const laatst = (nu, op) => (!op ? 'nog niet gebruikt' : nu - op < DAG ? 'vandaag nog gebruikt' : `${Math.floor((nu - op) / DAG)} dagen niet gebruikt`);

export function computers(ctx, { doe, naam, nieuw, deze, lobby }) {
  if (doe === 'erbij') return maakKoppelLink(ctx, { naam, deze, lobby });
  if (doe !== 'lijst' && !naam) fout('Veld "naam" ontbreekt.');
  if (doe === 'weg') {
    const c = zoek(ctx, naam);
    if (geldige(ctx.db, ctx.email).length === 1) fout('Dit is de enige computer van je gebruiker. Zonder deze computer komt die nergens meer in. Koppel eerst een andere.');
    const { open } = neemAf(ctx.db, ctx.nu, c.id);
    return { tekst: [
      `${c.naam} heeft geen toegang meer.${c.id === ctx.computerId ? ' Dat was deze computer.' : ''} De oude links van je lobby's werken ook niet meer.`,
      open.length && `Je computers gaan niet vanzelf verder met ${open.join(', ')}, want dat kwam van ${c.naam}. Klopt het nog, zeg dan tegen Claude dat hij ermee door mag.`,
    ].filter(Boolean).join(' ') };
  }
  if (doe === 'noem') {
    const c = zoek(ctx, naam);
    if (!naamVan(nieuw)) fout('Veld "nieuw" ontbreekt.');
    const gekozen = noemComputer(ctx, c.id, nieuw);
    // Zelf gekozen: die blijft staan (zie plek.mjs).
    ctx.db.prepare("UPDATE computers SET plek = '' WHERE id = ?").run(c.id);
    return { tekst: `${c.naam} heet nu ${gekozen}.` };
  }
  const lijst = geldige(ctx.db, ctx.email);
  return { tekst: [
    heeftMeer(ctx) ? 'De computers van je gebruiker:' : 'Je gebruiker doet mee met één computer:',
    ...lijst.map((c) => `- ${c.naam}${c.id === ctx.computerId ? ' (deze)' : ''}, ${laatst(ctx.nu, c.laatst_gebruikt_op)}${isAnders(ctx, c.id) ? ', andere versie van de lobby dan de hub uitdeelt' : isCodex(ctx, c.id) || heeftCodexPlugin(ctx, c.id) ? ', Codex' : !heeftPlugin(ctx, c.id) ? ', zonder lobby-plugin' : ''}`),
  ].join('\n') };
}
