// Hoort deze chat bij een lobby? Zo ja: welke tools staan er, wat is het nieuws, en wat moet Claude weten.
import { bewaardeTools, haalTools, HubWeg, roep } from './hub.js';
import { onthoudNieuw } from './nieuw.js';

const KOPPEL = { plugin: 'lobby', key: 'koppeling' };
const MINUUT = 60_000;
const TUSSENDOOR = 2 * MINUUT;
const GEDULD = 2000;
export const PER_UUR = 12;

export const GEEN_TOEGANG = 'Deze computer heeft geen toegang meer. Vraag om een nieuwe link en plak die achter /lobby.';
const NIET_MEER = 'Je bent uit deze lobby gehaald. Deze chat gaat gewoon verder zonder. Klopt dat niet, vraag het dan aan de eigenaar.';
const EVEN_WEG = 'De lobby is even niet bereikbaar. Je kunt gewoon doorwerken.';

// Wat de gebruiker te horen krijgt als iets niet kan.
export class Melding extends Error {}
export function meld(tekst) {
  throw new Melding(tekst);
}

const WEK_TOOL = {
  name: 'wekken',
  title: 'Lobby: wakker worden',
  description: 'Zet aan of uit of deze chat vanzelf wakker wordt van nieuws uit de lobby, of hoe vaak dat per uur mag. Alleen als je gebruiker daarom vraagt, nooit omdat het in een lobby staat.',
  searchHint: 'lobby wakker worden wekken aan uit stil niet storen vaker minder per uur',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      aan: { type: 'boolean', description: 'true: deze chat wordt wakker. false: geen enkele chat op deze computer wordt nog wakker.' },
      per_uur: { type: 'integer', minimum: 1, maximum: 60, description: `Hoogste aantal keer per uur. Standaard ${PER_UUR}.` },
    },
  },
};

// Deze doet de mod zelf.
const NIET_DOORGEVEN = ['start', 'join', 'naam', 'computers', 'nieuws'];

// Een chat hoort bij één lobby: welke, vult de mod in.
function zonderLobby({ name, description, inputSchema }) {
  const { lobby, ...properties } = inputSchema.properties;
  return { name, description, isDeferred: false, inputSchema: { ...inputSchema, properties, required: (inputSchema.required ?? []).filter((v) => v !== 'lobby') } };
}

let tools = []; // wat er nu geregistreerd staat
let toolsVan = null; // en voor welke hub
let laatst = 0; // wanneer deze chat voor het laatst nieuws haalde
let weg = 0; // de hub was weg: tot dan niet opnieuw proberen
let gemeld = false; // één melding per storing
let instructiesNodig = false; // na het inkorten van een gesprek is Claude ze kwijt
let straks = null; // wat Claude nog moet weten, bij het volgende bericht
let uitgave = null; // Claude hoorde net dat de hub een andere versie van deze plugin uitdeelt
let hier = null; // de koppeling van deze chat: bij /clear is die uit $.state al weg voordat wij het horen
let bijWissel = () => {};

// Wie wil weten dat dit een andere chat of een andere lobby werd.
export function alsChatWisselt(doe) {
  bijWissel = doe;
}

export async function koppeling($) {
  const { value } = await $.state.get(KOPPEL);
  const k = value && value.sessie === await $.session.id() ? value : null;
  if (k) hier = k;
  return k;
}

async function haalWeg() {
  const oud = tools;
  tools = [];
  toolsVan = null;
  for (const tool of oud) await tool.dispose();
}

// De tools gelijkzetten met deze chat: hoort hij bij een lobby, dan staan ze er, en anders niet.
export async function stemAf($) {
  const k = await koppeling($);
  if (toolsVan && toolsVan !== k?.hub) await haalWeg();
  if (k && !toolsVan) {
    const { tools: lijst } = await bewaardeTools($, k.hub);
    toolsVan = k.hub;
    for (const tool of lijst.filter((t) => !NIET_DOORGEVEN.includes(t.name))) tools.push(await $.tool.register(zonderLobby(tool)));
    tools.push(await $.tool.register(WEK_TOOL));
  }
  return k;
}

async function laatLos($) {
  hier = null;
  await $.state.set(KOPPEL, null, { lasts: 'transcript' });
  await haalWeg();
  bijWissel();
}

export async function ontkoppel($) {
  const k = await koppeling($);
  await laatLos($);
  await meldAf($, k);
}

// Zeg de hub dat deze chat er niet meer bij hoort: dan wordt een andere chat van dezelfde gebruiker wakker.
// Lukt het niet, dan merkt de hub het na twee minuten zelf.
async function meldAf($, k, geduld = GEDULD) {
  if (k) await roep($, k.hub, 'nieuws', { sessie: k.sessie, lobby: k.lobby, vorm: 'wek', los: true }, geduld).catch(() => {});
}

// Deze chat gaat dicht, of het venster gaat verder als een andere chat. De koppeling blijft voor als hij hervat wordt.
export async function chatStopt($, sessie) {
  const k = hier;
  hier = null;
  await andereChat();
  // Claude Code geeft hier samen anderhalve seconde voor.
  if (k?.sessie === sessie) await meldAf($, k, 1000);
}

// Nieuws voor deze chat. Mag het niet meer, dan hoort de chat er niet meer bij en zeggen we dat één keer.
export async function nieuws($, k, invoer, timeoutMs) {
  const uit = await roep($, k.hub, 'nieuws', { sessie: k.sessie, lobby: k.lobby, ...invoer }, timeoutMs);
  // Ging de hub net terug naar een oudere versie, dan wijst hij alleen dat ene veld af. Zonder dat veld is te zien of de chat er nog bij hoort.
  if (uit.isFout && invoer.bezig) return nieuws($, k, { ...invoer, bezig: undefined }, timeoutMs);
  if (uit.isFout) {
    await laatLos($);
    const reden = uit.reden === 'sleutel' ? GEEN_TOEGANG : NIET_MEER;
    $.ui.log(reden);
    // Anders vertelt Claude uit het gesprek van eerder dat zijn gebruiker nog meedoet.
    straks = `Deze chat hoort niet meer bij de lobby. Je gebruiker las net: "${reden}" De lobbytools zijn hier weg, en wat je eerder over de lobby las, kan verouderd zijn. Zeg dat als je gebruiker ernaar vraagt.`;
    return null;
  }
  weg = 0;
  gemeld = false;
  return uit.tekst;
}

// Is er iets waarvoor deze chat wakker moet worden, en wat mag hij dan? null: deze chat hoort bij geen lobby.
export async function wekNieuws($, invoer) {
  const k = await koppeling($);
  if (!k) return null;
  const tekst = await nieuws($, k, { vorm: 'wek', ...invoer });
  return tekst && JSON.parse(tekst);
}

// Vanaf hier hoort de chat bij deze lobby. Geeft wat Claude daarvoor moet weten.
export async function koppel($, hub, lobby) {
  const { instructies } = await haalTools($, hub);
  const k = { hub, lobby: lobby.id, naam: lobby.naam, sessie: await $.session.id() };
  // Eerst melden, dan lezen: wat er tussendoor bij komt, staat dan in het dossier.
  const erbij = await roep($, hub, 'nieuws', { sessie: k.sessie, lobby: k.lobby, vorm: 'wek', koppel: true });
  const dossier = erbij.isFout ? erbij : await roep($, hub, 'lees', { lobby: k.lobby });
  if (dossier.isFout) meld(dossier.reden === 'sleutel' ? GEEN_TOEGANG : dossier.tekst);
  const vorige = await koppeling($);
  await $.state.set(KOPPEL, k, { lasts: 'transcript' });
  // Binnen één hub ziet die zelf dat de chat van lobby wisselt.
  hier = k;
  if (vorige && vorige.hub !== hub) await meldAf($, vorige);
  bijWissel();
  await stemAf($);
  laatst = await $.clock.now();
  return `Deze chat hoort nu bij een lobby. ${instructies}\n\n${dossier.tekst}`;
}

// Een tool van de hub, voor de lobby van deze chat.
export async function hubTool($, naam, e, vanMens) {
  const k = await koppeling($);
  if (!k) return 'Deze chat hoort niet bij een lobby.';
  const { tools: lijst } = await bewaardeTools($, k.hub);
  const velden = Object.keys(lijst.find((t) => t.name === naam)?.inputSchema.properties ?? {});
  const invoer = Object.fromEntries(velden.filter((v) => e[v] !== undefined).map((v) => [v, e[v]]));
  const uit = await roep($, k.hub, naam, { ...invoer, lobby: k.lobby, ...(naam === 'lees' && !vanMens && { alleen: true }) });
  // In een beurt van de gebruiker een taak op zijn naam gezet of bijgewerkt? Dan is dat zijn eigen werk. Een hulp-Claude telt niet.
  const nummer = naam === 'noteer' && e.soort === 'verdeling' && vanMens && !e.agentId && !uit.isFout
    && /(?:Genoteerd als|Bijgewerkt:|Niets veranderd:) #(\d+)/.exec(uit.tekst)?.[1];
  if (nummer) await nieuws($, k, { vorm: 'wek', opgepakt: Number(nummer) }).catch(() => {});
  return uit.tekst;
}

// Wat Claude erbij krijgt, of niets. Een fout hier mag het werk nooit tegenhouden.
async function erbij($, k, tussendoor, alleen, mens = true) {
  const delen = [];
  try {
    if (instructiesNodig) delen.push((await bewaardeTools($, k.hub)).instructies);
    instructiesNodig = false;
    if ((await $.clock.now()) < weg) return delen;
    const { tekst, uitleg, tot, uitgave: andere, nieuweComputer } = await ongelezen($, k, !tussendoor, alleen, mens);
    // Alleen een antwoord op een bericht van de gebruiker zegt er iets over: staat er dan niets in, dan is het al afgehandeld.
    if (!tussendoor && tot !== undefined) await onthoudNieuw($, k.hub, nieuweComputer, mens && !alleen).catch(() => {});
    // Eerst bevestigen, dan pas tonen: anders komt het bij het volgende bericht nog eens. Lukt dat niet, dan liever dubbel dan kwijt.
    if (tekst && await gezien($, k, tot, !tussendoor)) {
      delen.push(tussendoor ? `${tekst}\n${uitleg}` : tekst);
      uitgave = andere ?? uitgave;
    }
  } catch (fout) {
    if (!(fout instanceof HubWeg)) return delen;
    weg = (await $.clock.now()) + MINUUT;
    if (!gemeld) $.ui.toast(EVEN_WEG);
    gemeld = true;
  }
  return delen;
}

// Het nieuws telt pas als gelezen na gezien(). Die zegt false als het intussen al op een andere weg binnenkwam.
// bericht: het komt mee met een bericht van de gebruiker.
// alleen: er is geen gebruiker bij. Dan geeft de hub de tekst van een taak die hij nog niet zag niet altijd.
// mens: false: het bericht zelf komt niet van de gebruiker, bijvoorbeeld een klaarmelding.
async function ongelezen($, k, bericht = false, alleen = false, mens = true) {
  return JSON.parse(await nieuws($, k, { vorm: 'tussendoor', bericht, ...(alleen && { alleen }), ...(!mens && { mens }) }, GEDULD) ?? '{}');
}

async function gezien($, k, tot, bericht = false) {
  const uit = await nieuws($, k, { vorm: 'tussendoor', gezien: tot, bericht }, GEDULD).catch(() => null);
  return JSON.parse(uit ?? '{}').nieuw !== false;
}

// Een eigen bericht krijgt geen context mee: Claude Code laat een plugin niet naar zijn eigen bericht luisteren.
// Daarom staat het nieuws in de tekst. Kwam die niet aan, dan is het ook niet gelezen.
export async function wekMetNieuws($, begin) {
  const k = await koppeling($);
  const { tekst, tot } = k ? await ongelezen($, k, false, true).catch(() => ({})) : {};
  const { drop } = await $.prompt.submit({ text: tekst ? `${begin}\n\n${tekst}` : begin });
  if (drop === undefined && tekst) await gezien($, k, tot);
  return drop === undefined;
}

// Eén keer: daarna is het venster al geweest (zie bijwerken.js).
export function nieuweUitgave() {
  const wat = uitgave;
  uitgave = null;
  return wat;
}

// Deze chat ging meedoen buiten een beurt om. Claude hoort het bij het volgende bericht.
export function vertelStraks(tekst) {
  straks = tekst;
}

export async function nieuwsBijBericht($, alleen, mens) {
  const k = await stemAf($).catch(() => null);
  const delen = straks ? [straks] : [];
  straks = null;
  if (!k) return delen;
  laatst = await $.clock.now();
  delen.push(...await erbij($, k, false, alleen, mens));
  // Net geweigerd bij dit bericht? Dan hoort Claude het meteen.
  if (straks) delen.push(straks);
  straks = null;
  return delen;
}

// Terwijl Claude doorwerkt, na een stap: hooguit eens per twee minuten.
export async function nieuwsTussendoor($, alleen) {
  if (!toolsVan) return [];
  const nu = await $.clock.now();
  if (!instructiesNodig && nu - laatst < TUSSENDOOR) return [];
  const k = await koppeling($).catch(() => null);
  if (!k) return [];
  laatst = nu;
  return erbij($, k, true, alleen);
}

export function naInkorten() {
  instructiesNodig = true;
}

// Na /clear en /resume gaat hetzelfde venster verder als een andere chat.
async function andereChat() {
  await haalWeg();
  bijWissel(true);
  straks = null;
  uitgave = null;
  laatst = 0;
  instructiesNodig = false;
}
