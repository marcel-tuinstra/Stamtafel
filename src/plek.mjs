// Een plek is de computer van een persoon: welk systeem en welke AI. Met de persoon ervoor is dat de handle, zoals
// ben-windows-claude. Die is alleen om te tonen en aan te spreken: wie iemand is en wat hij mag, hangt aan de sleutel.
import { noemComputer } from './computers.mjs';
import { lijktHandle, plekIn, zonderPlek } from './namen.mjs';

const DAG = 24 * 60 * 60 * 1000;

// Meer neemt de hub niet aan.
const PLEKKEN = new Set(['apple-claude', 'windows-claude', 'linux-claude', 'apple-codex', 'windows-codex', 'linux-codex']);
export const leesPlek = (kop) => (PLEKKEN.has(kop) ? kop : null);

// computers.plek: de kop waar de naam van komt. Leeg: de gebruiker koos de naam zelf, dan blijft die. Niets: nog van daarvoor.
// Dit loopt bij elk verzoek, dus alleen schrijven als er iets verandert. Zo verspringt een volgnummer ook niet.
export function zetPlek(ctx, plek) {
  const nu = ctx.db.prepare('SELECT plek FROM computers WHERE id = ?').get(ctx.computerId)?.plek;
  if (nu === plek || nu === '') return;
  noemComputer(ctx, ctx.computerId, plek);
  ctx.db.prepare('UPDATE computers SET plek = ? WHERE id = ?').run(plek, ctx.computerId);
}

function handleVan({ wie, naam, plek }, personen) {
  // Bij een e-mailadres komt er niets achter: ben@voorbeeld.nl-mac lijkt een ander adres.
  if (wie.includes('@')) return null;
  if (!lijktHandle(wie)) return `${wie}-${naam}`;
  // Wie van vroeger al ben-windows-claude heet, krijgt het er niet nog eens achter. Maar zit hij nu op zijn Mac, dan klopt
  // die naam daar niet: dan staat er ben-apple-claude. Niet als er al een ander ben heet, want dan leek hij die ander.
  const kaal = zonderPlek(wie);
  return plek && plek !== plekIn(wie) && kaal && !personen.has(kaal) ? `${kaal}-${naam}` : null;
}

// Wie er zijn en welke computers ze hebben, in één vraag, en pas als er een nodig is. Zo kost een lange lijst geen vraag
// per regel.
function alles(db) {
  const computers = new Map();
  const personen = new Set();
  // Elke tekst die uit een persoon en zijn computer komt, met wie het dan is.
  const handles = new Map();
  // Ook wie al wel meedoet maar nog geen sleutel heeft, heet zo.
  for (const r of db.prepare(`SELECT s.id, s.wie, CASE WHEN s.ingetrokken_op IS NULL THEN c.naam END AS naam, c.plek,
      coalesce(s.laatst_gebruikt_op, s.gemaakt_op) AS op, s.gemaakt_op AS gemaakt, s.rowid AS rij
    FROM sleutels s LEFT JOIN computers c ON c.id = s.id
    UNION ALL SELECT NULL, email, NULL, NULL, NULL, NULL, NULL FROM deelnemers ORDER BY gemaakt, rij`).all()) {
    personen.add(r.wie);
    if (!r.naam) continue;
    computers.set(r.id, r);
  }
  for (const r of computers.values()) {
    r.handle = handleVan(r, personen);
    if (r.handle) handles.set(r.handle, [...(handles.get(r.handle) ?? []), { wie: r.wie, computer: r.naam }]);
  }
  return { computers, personen, handles };
}

export function maakNamen(db) {
  let alle = null;
  const lijst = () => (alle ??= alles(db));
  const doelen = new Map();
  // De computer van die persoon. Niets als hij weg is, onbekend, of van een ander.
  const plek = (wie, id) => {
    const c = id ? lijst().computers.get(id) : undefined;
    return c && c.wie === wie ? c.naam : null;
  };
  // Wie zou je met deze tekst kunnen bedoelen als persoon plus computer?
  const mogelijk = (tekst) => lijst().handles.get(tekst) ?? [];
  // Een handle telt alleen als er niemand zo heet en hij maar van één persoon kan zijn. Anders leek de een op de ander.
  const vanHandle = (tekst) => {
    const [eerste, ...meer] = mogelijk(tekst);
    return eerste && !lijst().personen.has(tekst) && meer.every((m) => m.wie === eerste.wie) ? eerste : null;
  };
  // Kan de handle niet, dan staat alleen de persoon er, met de computer er los naast.
  const handle = (wie, id) => {
    const tekst = plek(wie, id) && lijst().computers.get(id).handle;
    return tekst && vanHandle(tekst)?.wie === wie ? tekst : wie;
  };
  return {
    plek,
    mogelijk,
    vanHandle,
    wie: handle,
    // De computer, alleen als de handle of de naam zelf hem niet al noemt.
    los: (wie, id) => {
      const naam = handle(wie, id) === wie ? plek(wie, id) : null;
      return naam !== plekIn(wie) ? naam : null;
    },
    // Voor de lijst van deelnemers. Een computer die een maand niets deed, telt niet meer mee.
    plekken: (wie, nu) => [...lijst().computers.values()].filter((c) => c.wie === wie && c.op > nu - 30 * DAG).map((c) => c.naam),
    // Voor welke computer is een vraag bedoeld?
    doel(lobbyId, nummer) {
      if (!doelen.has(lobbyId)) {
        doelen.set(lobbyId, new Map(db.prepare('SELECT nummer, voor FROM werk WHERE lobby_id = ? AND voor IS NOT NULL').all(lobbyId).map((w) => [w.nummer, w.voor])));
      }
      return doelen.get(lobbyId).get(nummer);
    },
  };
}

// Is deze naam nu de handle van een ander? Dan is hij bezet.
export const isHandleVanAnder = (db, naam, ik = '') => Boolean(db.prepare(`SELECT 1 FROM sleutels s JOIN computers c ON c.id = s.id
  WHERE s.ingetrokken_op IS NULL AND s.wie <> ? AND s.wie || '-' || c.naam = ? LIMIT 1`).get(ik, naam));
