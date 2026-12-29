// Een computer kwijt, en een computer die er op jouw naam bij kwam. Wat erbij hoort rekent de hub elke keer opnieuw uit:
// zo haalt een oude keuze nooit iets anders weg dan wat de gebruiker zag.
import { createHash } from 'node:crypto';
import { soortVan } from './activiteit.mjs';
import { laatst, neemAf, NIEUW_DUURT } from './koppelen.mjs';
import { fout } from './opslag.mjs';

const UUR = 60 * 60 * 1000;
const SYSTEMEN = { apple: 'Mac', mac: 'Mac', windows: 'Windows', linux: 'Linux' };
const NAAM = /^(apple|mac|windows|linux)(?:-(claude|codex))?(?:-\d+)?$/;
const AI = { claude: 'Claude', codex: 'ChatGPT' };

// Elke computer die er nu in kan, ook als hij lang stil is: een laptop die weg is, doet vaak niets meer.
function alle(db, wie) {
  return db.prepare(`SELECT s.id, c.naam, c.plek, s.laatst_gebruikt_op AS op FROM sleutels s LEFT JOIN computers c ON c.id = s.id
    WHERE s.wie = ? AND s.ingetrokken_op IS NULL ORDER BY s.gemaakt_op, s.rowid`).all(wie).map((c, i) => {
    const naam = c.naam ?? `computer-${i + 1}`;
    // Een zelfgekozen naam (plek leeg) zegt niets over het systeem.
    const [, systeem, ai] = (c.plek !== '' && NAAM.exec(c.plek ?? naam)) || [];
    const soort = AI[ai] ?? soortVan(db, c.id);
    return { id: c.id, naam, op: c.op, systeem: SYSTEMEN[systeem] ?? null, ai: soort === 'Anders' ? 'ander programma' : soort };
  });
}

// 'Mac', 'Windows', 'Linux' of null, alleen voor een eigen computer.
export const systeemVan = ({ db, email }, id) => alle(db, email).find((c) => c.id === id)?.systeem ?? null;

const kenmerk = (soort, wie, leden) => createHash('sha256').update([soort, wie, ...leden.map((c) => c.id).sort()].join('\n')).digest('base64url').slice(0, 22);
const aisVan = (leden) => [...new Set(leden.map((c) => c.ai))].sort((a, b) => (b === 'Claude') - (a === 'Claude')).join(' en ');

// Wat je kwijt kunt zijn. Een heel soort computer alleen als dat niet te verwarren is: hoogstens één Claude en één
// ChatGPT erop, en deze computer zit er niet bij. Anders elke AI apart. Of die Claude en die ChatGPT echt op dezelfde
// computer staan, weet de hub niet: wie twee Macs heeft met elk één AI, kan daarom ook één van de twee kiezen.
function groepen(ctx) {
  const uit = [];
  const groep = (naam, leden, kort = naam) => uit.push({ id: kenmerk('groep', ctx.email, leden), naam, leden, kort });
  for (const [systeem, leden] of Map.groupBy(alle(ctx.db, ctx.email), (c) => c.systeem)) {
    const samen = systeem && !leden.some((c) => c.id === ctx.computerId)
      && Object.values(AI).every((ai) => leden.filter((c) => c.ai === ai).length <= 1);
    if (samen && leden.length > 1) {
      groep(`Hele ${systeem}`, leden, systeem);
      for (const c of leden) groep(`${systeem}: alleen ${c.ai}`, [c], `${c.ai} op ${systeem}`);
    } else if (samen) groep(systeem, leden);
    else for (const c of leden.filter((l) => l.id !== ctx.computerId)) groep(systeem ? `${systeem}: ${c.naam}` : c.naam, [c]);
  }
  return uit;
}

export const kwijtLijst = (ctx) => groepen(ctx).map(({ id, naam, leden }) => ({
  id, naam, ais: aisVan(leden), laatst: laatst(ctx.nu, Math.max(0, ...leden.map((c) => c.op ?? 0))),
}));

// Wat er nog te melden is, de oudste eerst. Claude en ChatGPT die binnen een uur op hetzelfde soort systeem kwamen, zijn er één.
function nieuwe({ db, nu, email }) {
  const rijen = db.prepare(`SELECT n.computer_id AS id, n.niet, n.op FROM nieuwe_computers n
    JOIN sleutels s ON s.id = n.computer_id AND s.wie = ? AND s.ingetrokken_op IS NULL WHERE n.op > ? ORDER BY n.op, n.rowid`).all(email, nu - NIEUW_DUURT);
  if (!rijen.length) return [];
  const van = new Map(alle(db, email).map((c) => [c.id, c]));
  const uit = [];
  for (const r of rijen) {
    const c = van.get(r.id);
    let melding = c.systeem && uit.find((m) => m.systeem === c.systeem && r.op - m.sinds < UUR && !m.leden.some((l) => l.ai === c.ai));
    const niet = new Set(r.niet.split(' '));
    if (!melding) uit.push(melding = { systeem: c.systeem, naam: c.systeem ?? c.naam, sinds: r.op, leden: [], niet, kennen: new Map() });
    melding.leden.push(c);
    melding.kennen.set(c.id, niet);
    // Alleen wie ze allemaal kent, weet het al. Anders verstopt een vreemde computer zich achter een eigen nieuwe.
    melding.niet = new Set([...melding.niet].filter((id) => niet.has(id)));
  }
  return uit.map((m) => ({ ...m, id: kenmerk('nieuw', email, m.leden) }));
}

// Is deze computer zelf nog een melding? Dan op: sinds wanneer hij erbij is.
const zelfNieuw = ({ db, nu, computerId }) => db.prepare('SELECT op FROM nieuwe_computers WHERE computer_id = ? AND op > ?').get(computerId, nu - NIEUW_DUURT);
const overZichzelf = (ctx, m) => m.leden.some((c) => c.id === ctx.computerId);

// Hoogstens één. Wie hem bevestigde of de code maakte, weet het al. In beheer staat hij ook daar, tot iemand kiest.
// Wie zelf nog nieuw is, hoort alleen van wie na hem kwam.
export function nieuweComputer(ctx, { beheer = false } = {}) {
  const zelf = zelfNieuw(ctx);
  const m = nieuwe(ctx).find((n) => !overZichzelf(ctx, n) && (!zelf || n.sinds > zelf.op) && (beheer && !zelf ? !n.niet.has(IN_BEHEER + ctx.computerId) : !n.niet.has(ctx.computerId)));
  return m ? { id: m.id, naam: m.naam, sinds: m.sinds } : null;
}

// Gezien: overal weg. Behalve als een computer het zegt die zelf nog nieuw is, of die de nieuwe binnenliet. Anders drukt
// wie een gestolen laptop heeft de melding over zijn eigen computer weg. Dan verdwijnt hij alleen op die computer.
const IN_BEHEER = 'beheer:';
export function gezien(ctx, id) {
  const m = nieuwe(ctx).find((n) => n.id === id);
  if (!m || overZichzelf(ctx, m)) return;
  const alleenHier = zelfNieuw(ctx) || m.leden.some((c) => m.kennen.get(c.id).has(ctx.computerId));
  const hier = `${ctx.computerId} ${IN_BEHEER}${ctx.computerId}`;
  for (const c of m.leden) {
    if (alleenHier) ctx.db.prepare("UPDATE nieuwe_computers SET niet = niet || ' ' || ? WHERE computer_id = ?").run(hier, c.id);
    else ctx.db.prepare('DELETE FROM nieuwe_computers WHERE computer_id = ?').run(c.id);
  }
}

// id: een groep uit kwijtLijst, of een nieuwe computer. De aanroeper zorgt voor de transactie.
export function kwijtWeg(ctx, id) {
  const groep = groepen(ctx).find((g) => g.id === id) ?? nieuwe(ctx).find((n) => n.id === id && !overZichzelf(ctx, n))
    ?? fout('Dat klopt niet meer. Er is niets veranderd. Kijk opnieuw.');
  const open = groep.leden.flatMap((c) => neemAf(ctx.db, ctx.nu, c.id).open);
  return { naam: groep.kort ?? groep.naam, open: [...new Set(open)] };
}
