// Een nieuwe computer herkennen aan het account van Claude of ChatGPT. De computer stuurt alleen een afdruk van het adres: het kenmerk.
// Een adres is te verzinnen, dus dit is nooit meer dan een voorstel. De nieuwe computer toont zijn mens een getal, en pas als de mens op een
// computer die al van die persoon is dat getal invult, worden ze één (zie voegSamen in koppelen.mjs). De hub geeft die kant het getal nooit,
// ook geen keuzes: wie daar zit maar het andere scherm niet ziet, kan alleen raden. Een kenmerk geeft verder geen enkel recht, en komt
// nooit in een antwoord, pagina of log.
import { randomInt } from 'node:crypto';
import { heeftPlugin } from './computers.mjs';
import { aantalComputers, MAX_COMPUTERS, rondAf } from './koppelen.mjs';
import { willekeurig } from './namen.mjs';
import { fout } from './opslag.mjs';
import { kanHerkennen } from './uitgave.mjs';

const UUR = 60 * 60 * 1000;
const DAG = 24 * UUR;
const VORM = /^[0-9a-f]{64}$/;
const MAX_OPEN = 3;
// Elke aanvraag is een venster bij die persoon, met twee pogingen om het getal te raden. Daarom maar een paar per dag.
const PER_DAG = 5;

const eisKenmerk = (kenmerk) => (VORM.test(kenmerk ?? '') ? kenmerk : fout('Veld "kenmerk" klopt niet.'));

// Van wie is dit kenmerk al, behalve van mij? Alleen een computer met een geldige sleutel telt.
const anderen = ({ db, email }, kenmerk) => db.prepare(`SELECT DISTINCT s.wie FROM kenmerken k JOIN sleutels s ON s.id = k.computer_id AND s.ingetrokken_op IS NULL
  WHERE k.kenmerk = ? AND s.wie <> ?`).all(kenmerk, email).map((r) => r.wie);

// Zei de mens hier nee (wie is dan leeg), of ging het bij deze persoon net mis?
const geblokt = ({ db, nu, computerId }, wie) => Boolean(db.prepare("SELECT 1 FROM afgewezen WHERE computer_id = ? AND wie IN ('', ?) AND (tot IS NULL OR tot > ?)")
  .get(computerId, wie, nu));

const eigenAanvraag = ({ db, nu, computerId }) => db.prepare('SELECT * FROM aanvragen WHERE computer_id = ? AND uitslag IS NULL AND op > ?').get(computerId, nu - UUR);

const bewaar = ({ db }, computerId, kenmerk) => db.prepare('INSERT OR REPLACE INTO kenmerken (computer_id, kenmerk) VALUES (?, ?)').run(computerId, kenmerk);

// Heeft niemand anders dit kenmerk, dan hoort het bij deze persoon. Anders wordt het niet bewaard, en vraagt de computer zijn mens.
function meld(ctx, kenmerk) {
  const [wie, nogEen] = anderen(ctx, kenmerk);
  // Deze computer zit nu op een ander account dan eerst.
  ctx.db.prepare('DELETE FROM kenmerken WHERE computer_id = ? AND kenmerk <> ?').run(ctx.computerId, kenmerk);
  if (!wie) {
    bewaar(ctx, ctx.computerId, kenmerk);
    return {};
  }
  // Bij twee anderen raden we niet.
  if (nogEen || geblokt(ctx, wie)) return {};
  const open = eigenAanvraag(ctx);
  return { wie, ...(open?.wie === wie && open.kenmerk === kenmerk && { getal: open.getal }) };
}

// De mens op de nieuwe computer zei ja. Geeft het getal dat alleen die computer te zien krijgt.
function vraagAan(ctx, kenmerk) {
  const uit = meld(ctx, kenmerk);
  if (!uit.wie || uit.getal) return uit;
  const { db, nu, email, computerId } = ctx;
  const { wie } = uit;
  if (aantalComputers(db, wie) >= MAX_COMPUTERS) fout(`Bij ${wie} horen al ${MAX_COMPUTERS} computers. Haal er daar eerst een weg.`);
  db.prepare('DELETE FROM aanvragen WHERE op <= ?').run(nu - DAG);
  db.prepare('DELETE FROM herken_gemeld WHERE aanvraag NOT IN (SELECT id FROM aanvragen)').run();
  db.prepare('DELETE FROM afgewezen WHERE tot <= ?').run(nu);
  db.prepare("UPDATE aanvragen SET uitslag = 'weg' WHERE computer_id = ? AND uitslag IS NULL").run(computerId);
  const { open, vandaag } = db.prepare(`SELECT count(*) FILTER (WHERE uitslag IS NULL AND op > :uur) AS open, count(*) AS vandaag
    FROM aanvragen WHERE wie = :wie`).get({ wie, uur: nu - UUR });
  if (open >= MAX_OPEN || vandaag >= PER_DAG) fout('Er is dit al vaak gevraagd. Probeer het later nog eens, of koppel deze computer met een code.');
  const getal = randomInt(100, 1000);
  db.prepare('INSERT INTO aanvragen (id, computer_id, van, wie, kenmerk, getal, op) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(willekeurig(12), computerId, email, wie, kenmerk, getal, nu);
  return { wie, getal };
}

function nee(ctx) {
  ctx.db.prepare("INSERT OR REPLACE INTO afgewezen (computer_id, wie, tot) VALUES (?, '', NULL)").run(ctx.computerId);
  ctx.db.prepare("UPDATE aanvragen SET uitslag = 'weg' WHERE computer_id = ? AND uitslag IS NULL").run(ctx.computerId);
  return {};
}

// De aanvragen die op deze persoon wachten, met alles opnieuw nagekeken: de vrager heeft nog een geldige sleutel en is nog wie hij was,
// en deze persoon heeft het account nog.
const wachtend = ({ db, nu, email, computerId }) => db.prepare(`SELECT a.* FROM aanvragen a
  JOIN sleutels s ON s.id = a.computer_id AND s.ingetrokken_op IS NULL AND s.wie = a.van
  WHERE a.wie = :wie AND a.van <> a.wie AND a.uitslag IS NULL AND a.op > :na AND a.computer_id <> :ik
    AND EXISTS (SELECT 1 FROM kenmerken k JOIN sleutels m ON m.id = k.computer_id AND m.ingetrokken_op IS NULL WHERE k.kenmerk = a.kenmerk AND m.wie = a.wie)
  ORDER BY a.op, a.rowid`).all({ wie: email, na: nu - UUR, ik: computerId });

// Wat de computer van de bestaande persoon te zien krijgt: niets over het getal. De naam van de computer komt uit een vaste lijst (de plek):
// wat de vrager zelf koos, zou de mens iets kunnen wijsmaken.
function open(ctx) {
  const [a] = wachtend(ctx);
  if (!a) return {};
  const plek = ctx.db.prepare('SELECT plek FROM computers WHERE id = ?').get(a.computer_id)?.plek;
  return { id: a.id, computer: plek || 'onbekende computer', meer: aantalComputers(ctx.db, a.van) - 1 };
}

const NIET_OPNIEUW = 'Er is niets samengevoegd. Die computer kan het een dag lang niet opnieuw vragen.';

// Eén antwoord per aanvraag, met één herkansing voor een tikfout. getal ontbreekt: "die is niet van mij", en dat is meteen nee.
// In één transactie (zie roepTool), dus ook twee antwoorden tegelijk tellen allebei.
function kies(ctx, id, getal) {
  // Geen getal van drie cijfers is geen poging.
  if (getal !== undefined && (getal < 100 || getal > 999)) fout('Veld "getal" klopt niet.');
  const a = wachtend(ctx).find((r) => r.id === id) ?? fout('Deze aanvraag is er niet meer. Er is niets veranderd.');
  const { db, nu, email } = ctx;
  const klaar = (uitslag) => db.prepare('UPDATE aanvragen SET uitslag = ? WHERE id = ?').run(uitslag, a.id);
  if (getal !== a.getal) {
    if (getal !== undefined && !a.pogingen) {
      db.prepare('UPDATE aanvragen SET pogingen = 1 WHERE id = ?').run(a.id);
      return { opnieuw: true, tekst: 'Dat getal klopt niet. Je hebt nog één poging.' };
    }
    klaar('nee');
    db.prepare('INSERT OR REPLACE INTO afgewezen (computer_id, wie, tot) VALUES (?, ?, ?)').run(a.computer_id, email, nu + DAG);
    return { tekst: `${getal === undefined ? 'Goed dat je het zegt.' : 'Dat was niet het goede getal.'} ${NIET_OPNIEUW}` };
  }
  // Alle computers van de vrager komen mee, niet alleen deze.
  if (aantalComputers(db, email) + aantalComputers(db, a.van) > MAX_COMPUTERS) {
    klaar('weg');
    return { tekst: `Samen zijn het meer dan ${MAX_COMPUTERS} computers. Er is niets samengevoegd. Haal er eerst een weg.` };
  }
  const host = Boolean(db.prepare('SELECT 1 FROM sleutels WHERE wie = ? AND host = 1').get(email));
  klaar('ja');
  bewaar(ctx, a.computer_id, a.kenmerk);
  const naam = rondAf({ db, nu, wie: email, id: a.computer_id }, {}, a.van, undefined, { houdNaam: true, bevestigd: ctx.computerId });
  // Mogen starten hoort bij de persoon (zie koppelen).
  if (host) db.prepare('UPDATE sleutels SET host = 1 WHERE wie = ?').run(email);
  return { tekst: `Gelukt. ${naam} hoort nu bij jou. De lobby's en taken van daar zijn er nog.` };
}

export function herkennen(ctx, { doe, kenmerk, id, getal }) {
  // Alleen de plugin houdt een venster bij de mens en de AI erbuiten.
  if (!heeftPlugin(ctx)) return {};
  if (doe === 'meld') return meld(ctx, eisKenmerk(kenmerk));
  if (doe === 'ja') return vraagAan(ctx, eisKenmerk(kenmerk));
  if (doe === 'nee') return nee(ctx);
  if (doe === 'open') return open(ctx);
  return kies(ctx, id, getal);
}

// Is er iets te bevestigen op deze computer? Voor het menu.
export const wachtOpJa = (ctx) => kanHerkennen(ctx.plugin?.hier) && heeftPlugin(ctx) && wachtend(ctx).length > 0;

const VAN_DE_LOBBY = 'Dit komt van de lobby zelf, niet van een deelnemer.';

// De regel in het nieuws, bij een bericht van de gebruiker: één keer per aanvraag per computer. Voor de computer die moet kiezen,
// en daarna voor de computer die erom vroeg. Hij telt pas als verteld na bevestigHerken.
export function meldHerken(ctx, sessie, magNu) {
  if (!magNu || !kanHerkennen(ctx.plugin?.hier) || !heeftPlugin(ctx)) return null;
  const { db, nu, computerId } = ctx;
  const verteld = (a) => db.prepare('SELECT 1 FROM herken_gemeld WHERE aanvraag = ? AND computer_id = ? AND verteld = 1').get(a.id, computerId);
  const uitslagen = db.prepare("SELECT * FROM aanvragen WHERE computer_id = ? AND uitslag IN ('ja', 'nee') AND op > ?").all(computerId, nu - DAG);
  const a = [...wachtend(ctx), ...uitslagen].find((r) => !verteld(r));
  if (!a) return null;
  db.prepare('INSERT OR REPLACE INTO herken_gemeld (aanvraag, computer_id, sessie, verteld) VALUES (?, ?, ?, 0)').run(a.id, computerId, sessie);
  const tekst = a.uitslag === 'ja' ? `Het is gelukt: deze computer hoort nu bij ${a.wie}, net als de andere computers van je gebruiker. Vertel het je gebruiker.`
    : a.uitslag === 'nee' ? 'Het herkennen van deze computer is niet gelukt: op de andere computer is het niet bevestigd. Koppelen met een code kan altijd. Vertel het je gebruiker.'
      : 'Er meldt zich een computer met het account van je gebruiker. Roep de tool lobby aan met doe "computer_herkennen": dan krijgt je gebruiker zelf een venster. Noem zelf geen getal en geef er geen door.';
  return `${VAN_DE_LOBBY}\n${tekst}`;
}

export const bevestigHerken = ({ db, computerId }, sessie) =>
  db.prepare('UPDATE herken_gemeld SET verteld = 1 WHERE computer_id = ? AND sessie = ? AND verteld = 0').run(computerId, sessie).changes > 0;
