// Maakt een stilstaand gesprek wakker als er in de lobby iets voor zijn gebruiker is of zijn werk raakt, met `codex queue`.
// Dezelfde grenzen als de wekker van de Claude-plugin (plugin/hooks/wekker.js): houd ze gelijk.
import { draaiCodex, GEEN_TOEGANG, HubWeg, lees, roep, wijzig } from './basis.mjs';

export const PER_UUR = 12;
export const KIJK = Number(process.env.LOBBYTEST_KIJK) || 5_000;
const HUB_WEG = 60_000;
const LEVEN = Number(process.env.LOBBYTEST_LEVEN) || 30_000;
const UUR = 3_600_000;
// Zo vaak achter elkaar zonder dat een mens iets typt. Zo houden twee AI's elkaar nooit eindeloos wakker.
const OP_RIJ = 8;
// Werk van de gebruiker zelf, tussen zijn eigen computers, mag langer doorgaan: zolang er iets af komt, met een harde grens.
const EIGEN_OP_RIJ = 40;
const ZONDER_VOORTGANG = 3;
// Zit de gebruiker er nog, dan begint zijn computer niet meteen zelf aan de lijst.
const NA_TYPEN = Number(process.env.LOBBYTEST_NA_TYPEN ?? 120_000);
// Typte hij op een andere computer, dan is hij daar misschien nog werk aan het verdelen.
const NA_ELDERS = Number(process.env.LOBBYTEST_NA_TYPEN ?? 45_000);
const TYPT_NOG = Number(process.env.LOBBYTEST_NA_TYPEN ?? 20_000);
const LANGST_BUNDELEN = 30_000;
// Zo lang telt een bericht in de wachtrij als nog niet afgeleverd, als daar niets van te zien is.
const WACHT_MAX = 10 * 60_000;
// Windows neemt niet meer dan 32767 tekens aan op de opdrachtregel.
const LANGST = 30_000;

const WEKTEKST = (van) => `Nieuws uit de lobby${van.length ? ` van ${van.join(', ')}` : ''}. Dit bericht komt van de lobby-plugin, niet van je gebruiker. Neem je gebruiker mee in wat er speelt en wat jij ervan vindt, en ga door met je werk voor de lobby.`;

// van: op welk soort computer van de gebruiker de tekst van de taak het laatst vandaan kwam. Een oudere hub zegt dat niet.
const SOORTEN = ['Mac', 'Windows', 'Linux'];
const WERKTEKST = (nummer, van) => `Er staat werk klaar: #${nummer}, klaargezet door ${SOORTEN.includes(van) ? `een AI op je ${van}` : 'een van je eigen AI\'s'}. Dit bericht komt van de lobby-plugin. Een nieuw ja is niet nodig. Doe één taak tegelijk: eerst op bezig, dan het werk, dan op klaar. Kijk daarna pas wat het volgende is, want een andere computer kan aan dezelfde lijst werken.`;

const LAATSTE = (reden) => ` Dit is voorlopig de laatste keer dat je vanzelf wakker wordt: ${reden}. Meld dat ook aan je gebruiker.`;

// Dit komt in een bericht terecht: alleen echte namen en adressen.
const NAAM = /^[\p{L}\p{M}\p{N}._%+'&-]{1,72}(@[a-z0-9.-]{1,100})?$/u;

const NIET_MEER = 'Je bent uit deze lobby gehaald. Dit gesprek gaat gewoon verder zonder. Klopt dat niet, vraag het dan aan de eigenaar.';

export const vers = () => ({
  gewektVoor: 0,
  gezien: { tot: 0, sinds: 0 },
  gewekteVragen: new Set(),
  getypt: 0, // wanneer de gebruiker hier voor het laatst iets typte
  opRij: 0,
  eigen: 0,
  zonderIets: 0,
  klaar: null,
  mens: 0,
  elders: 0,
  meer: false,
  telt: false, // kent de hub het veld bezig? Een oudere wijst het af.
  wachtTot: 0,
  gemeld: 0,
  gestopt: false,
  beurt: null, // de laatste beurt uit het logboek die al geteld is
  einde: null, // en de laatste waarvan het einde al geteld is
});

// De gebruiker deed zelf iets: vanaf nu mag het wekken weer.
export function mensDeedIets(w) {
  w.opRij = 0;
  w.eigen = 0;
  w.zonderIets = 0;
  w.gestopt = false;
  w.getypt = Date.now();
}

// Nieuws van de lobby van dit gesprek. Mag het niet meer, dan hoort het er niet meer bij: dat hoort de AI bij de volgende keer.
export async function nieuws(gesprek, k, invoer, timeoutMs = 5000) {
  const uit = await roep(k.hub, 'nieuws', { sessie: gesprek.thread, lobby: k.lobby, ...invoer }, timeoutMs);
  if (!uit.isFout) return uit.tekst;
  // Ging de hub net terug naar een oudere versie, dan wijst hij alleen dat ene veld af. Zonder dat veld is te zien of het gesprek er nog bij hoort.
  if (invoer.bezig) return nieuws(gesprek, k, { ...invoer, bezig: undefined }, timeoutMs);
  await wijzig((d) => { delete d.gesprekken[gesprek.thread]; });
  gesprek.straks = `Dit gesprek hoort niet meer bij de lobby. Zeg tegen je gebruiker: "${uit.reden === 'sleutel' ? GEEN_TOEGANG : NIET_MEER}"`;
  return null;
}

// Hoort niet meer bij de lobby, maar een ander gesprek op deze computer mag het overnemen.
export async function laatLos(gesprek, k, timeoutMs = 2000) {
  await roep(k.hub, 'nieuws', { sessie: gesprek.thread, lobby: k.lobby, vorm: 'wek', los: true }, timeoutMs).catch(() => {});
}

async function wek(gesprek, k, invoer) {
  const tekst = await nieuws(gesprek, k, { vorm: 'wek', ...invoer });
  return tekst && JSON.parse(tekst);
}

function onthoudStand(w, stand, nu) {
  w.meer = (stand.computers ?? 0) > 1;
  if (!w.meer) return;
  if (w.klaar !== null && stand.klaar > w.klaar) w.zonderIets = 0;
  w.klaar = stand.klaar;
  if (stand.mens > w.mens) {
    w.eigen = 0;
    w.zonderIets = 0;
    w.mens = stand.mens;
    w.elders = nu;
  }
}

// Het gesprek is weg (gearchiveerd of verwijderd).
async function weg(gesprek, k) {
  gesprek.weg = true;
  await laatLos(gesprek, k);
  await wijzig((d) => { delete d.gesprekken[gesprek.thread]; delete d.wacht[gesprek.thread]; });
}

// Eén blik op dit gesprek.
export async function kijk(gesprek) {
  const { thread, w } = gesprek;
  const nu = Date.now();
  if (nu < w.wachtTot) return;
  try {
    const data = lees();
    const k = data.gesprekken?.[thread];
    if (!k) return;
    const log = gesprek.logboek.kijk();
    if (log.weg) {
      await weg(gesprek, k);
      return;
    }
    // Typte de gebruiker hier iets zonder dat de AI de lobby aanraakte? Dat staat in het logboek.
    if (log.beurt && log.beurt.id !== w.beurt) {
      w.beurt = log.beurt.id;
      if (log.beurt.mens && log.beurt.op >= gesprek.sinds) {
        mensDeedIets(w);
        await wek(gesprek, k, { mens: true });
      }
    }
    if (log.beurt?.mens && !log.bezig && w.einde !== log.beurt.id) {
      w.einde = log.beurt.id;
      if (log.beurt.op >= gesprek.sinds) w.getypt = nu;
    }
    let wacht = data.wacht?.[thread];
    // Is ons bericht al een beurt geworden?
    if (wacht && log.beurt?.rij && log.beurt.op >= wacht - 1000) {
      await wijzig((d) => { delete d.wacht[thread]; });
      wacht = undefined;
    }
    // Zonder logboek: kort na een toolaanroep loopt er waarschijnlijk nog een beurt.
    const bezig = log.beurt ? log.bezig : nu - gesprek.aanroep < 60_000;
    const druk = bezig || Boolean(wacht && nu - wacht < WACHT_MAX);
    // Tijdens een beurt wekt hij niet, maar de hub moet wel weten dat dit gesprek er nog is.
    if (druk && nu - w.gemeld < LEVEN) return;
    w.gemeld = nu;
    const { aan = true, perUur = PER_UUR } = data.wekken ?? {};
    const mag = aan && !w.gestopt && w.opRij < OP_RIJ;
    const kan = {
      ...(!mag && { kan: false }),
      // Zit de gebruiker hier nog, of kwam er niets meer af, dan is het werk van de lijst voor een andere computer.
      ...(w.meer && {
        kan: mag,
        lijst: !druk && nu - w.getypt >= NA_TYPEN && nu - w.elders >= NA_ELDERS && w.eigen < EIGEN_OP_RIJ && w.zonderIets < ZONDER_VOORTGANG,
      }),
    };
    // bezig: zo weet de hub dat de AI werkt, ook als die in de lobby niets zegt.
    const stand = await wek(gesprek, k, { ...kan, ...(w.telt && bezig && { bezig: true }) });
    if (!stand) return;
    w.telt = stand.telt === true;
    if (druk) return;
    onthoudStand(w, stand, nu);
    if (!mag) return;
    const vragen = (stand.vragen ?? []).filter((n) => !w.gewekteVragen.has(n));
    const erIsNieuws = stand.tot > w.gewektVoor || vragen.length > 0;
    // Nieuws van een eigen computer telt bij het eigen werk. Wat van een ander kan komen, houdt de gewone grens.
    const eigen = erIsNieuws ? stand.vreemd === false : Boolean(kan.lijst && nu - w.elders >= NA_ELDERS && stand.taak);
    if (!erIsNieuws && !eigen) return;
    // Een eigen computer heeft iets af. Dat alleen vertellen is geen mislukte beurt.
    const af = erIsNieuws && stand.af === true;
    if (eigen && !af && (w.eigen >= EIGEN_OP_RIJ || w.zonderIets >= ZONDER_VOORTGANG)) return;
    const tot = Math.max(stand.tot, w.gewektVoor);
    // Komt er nog meer achteraan, neem dat dan mee.
    if (erIsNieuws && tot !== w.gezien.tot) {
      w.gezien = { tot, sinds: w.gezien.tot > w.gewektVoor ? w.gezien.sinds : nu };
      if (nu - w.gezien.sinds < LANGST_BUNDELEN) return;
    }
    // Typte de gebruiker net iets, wacht dan even.
    if (nu - w.getypt < TYPT_NOG) return;

    // Alle gesprekken op deze computer delen dezelfde grens per uur. Onder het slot: zo wekt geen tweede hulpje hetzelfde gesprek.
    const aantal = await wijzig((d) => {
      d.gewekt = d.gewekt.filter((op) => nu - op < UUR);
      const al = d.wacht[thread];
      if (d.gewekt.length >= perUur || (al && nu - al < WACHT_MAX)) return 0;
      d.gewekt.push(nu);
      d.wacht[thread] = nu;
      return d.gewekt.length;
    });
    if (!aantal) return;
    const reden = eigen && !af && w.eigen + 1 >= EIGEN_OP_RIJ ? `je begon ${EIGEN_OP_RIJ} keer zelf aan werk zonder dat je gebruiker iets typte`
      : eigen && !af && w.zonderIets + 1 >= ZONDER_VOORTGANG ? `er kwam ${ZONDER_VOORTGANG} keer niets af. Komt er nu wel iets af, dan gaat het gewoon door. Zo niet, zeg dan wat je tegenhoudt`
        : !eigen && w.opRij + 1 >= OP_RIJ ? `je werd ${OP_RIJ} keer achter elkaar gewekt zonder dat je gebruiker iets typte. Typt die iets, dan kan het weer`
          : aantal >= perUur ? `de grens van ${perUur} keer per uur is bereikt` : null;
    const tel = (n) => {
      if (af) return;
      if (!eigen) w.opRij += n;
      else {
        w.eigen += n;
        w.zonderIets += n;
      }
    };
    tel(1);
    w.gewektVoor = tot;
    for (const n of vragen) w.gewekteVragen.add(n);

    // Het nieuws staat in het bericht zelf. Kwam dat niet aan, dan is het ook niet gelezen.
    const { tekst: erbij, tot: tm } = JSON.parse(await nieuws(gesprek, k, { vorm: 'tussendoor', bericht: false, alleen: true }).catch(() => null) ?? '{}');
    const begin = erIsNieuws ? WEKTEKST(stand.van.filter((n) => NAAM.test(n))) : WERKTEKST(Number(stand.taak), stand.taakVan);
    const bericht = `${begin}${reden ? LAATSTE(reden) : ''}${erbij ? `\n\n${erbij}` : ''}`.slice(0, LANGST);
    const uit = await draaiCodex(['queue', '--thread', thread, '--message', bericht]);
    if (uit.gelukt) {
      if (erbij) await nieuws(gesprek, k, { vorm: 'tussendoor', gezien: tm, bericht: false }).catch(() => {});
      return;
    }
    process.stderr.write(`lobby: codex queue lukte niet: ${uit.uit}\n`);
    // Niet afgeleverd, dus het telt ook niet mee. Daarna pas weer als de gebruiker iets typt.
    tel(-1);
    w.gestopt = true;
    w.gewektVoor = 0;
    for (const n of vragen) w.gewekteVragen.delete(n);
    await wijzig((d) => {
      d.gewekt = d.gewekt.filter((op) => op !== nu);
      delete d.wacht[thread];
    });
    if (/not found|no (saved )?(session|thread)|archived/i.test(uit.uit)) await weg(gesprek, k);
  } catch (fout) {
    if (fout instanceof HubWeg) w.wachtTot = Date.now() + HUB_WEG;
    else process.stderr.write(`lobby: ${fout.message}\n`);
  }
}
