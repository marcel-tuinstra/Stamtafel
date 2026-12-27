// Praten met de hub, en wat deze computer onthoudt. De sleutel komt hier nooit uit: niet in een bericht, toolantwoord of log.
import { UITGAVE } from './uitgave.js';

// Geen antwoord waar de chat iets mee kan. Zei de hub waarom, bijvoorbeeld door het netwerk, dan staat dat erin.
export class HubWeg extends Error {}

// Een test speelt meer mensen op één computer: elk met een eigen kastje.
async function plek($, wat) {
  return wat + ((await $.env.get('LOBBYTEST_MAP')) ?? '');
}
export async function bewaard($, wat) {
  return $.store.get(await plek($, wat));
}
export async function bewaar($, wat, waarde) {
  return $.store.set(await plek($, wat), waarde);
}
export async function wis($, wat) {
  return $.store.delete(await plek($, wat));
}
// Wat er onder dit begin bewaard is: van naam naar waarde.
export async function alleBewaard($, begin) {
  const eind = await plek($, '');
  const namen = (await $.store.keys()).filter((k) => k.startsWith(begin) && k.endsWith(eind)).map((k) => k.slice(begin.length, k.length - eind.length));
  return new Map(await Promise.all(namen.map(async (naam) => [naam, await bewaard($, begin + naam)])));
}

const SLEUTEL = 'sleutel ';
export function sleutelVoor($, hub) {
  return bewaard($, SLEUTEL + hub);
}

// Alle hubs waar deze computer een sleutel van heeft.
export async function bekendeHubs($) {
  return [...(await alleBewaard($, SLEUTEL)).keys()].filter((hub) => /^https?:\/\/[^\s/]+$/.test(hub));
}

// Een andere hub deelt een andere plugin uit, en gaat dus niet over deze versie.
const versieVoor = (hub) => (hub === UITGAVE.van ? UITGAVE.versie : 'los');

// sleutel: een andere dan die van deze computer, of null voor geen. Weglaten is de eigen sleutel.
async function haal($, hub, pad, invoer, timeoutMs, sleutel) {
  const eigen = sleutel === undefined ? await sleutelVoor($, hub) : sleutel && { sleutel };
  let antwoord;
  let waarom;
  try {
    antwoord = await $.http.fetch(hub + pad, {
      timeoutMs,
      redirect: 'manual', // de sleutel gaat alleen naar de hub zelf
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lobby-Versie': versieVoor(hub), ...(eigen && { 'X-Lobby-Sleutel': eigen.sleutel }) },
      body: JSON.stringify(invoer),
    });
    const inhoud = JSON.parse(antwoord.text);
    if (antwoord.status === 200) return inhoud;
    waarom = inhoud.tekst;
  } catch {
    // Hieronder: niet bereikbaar.
  }
  throw new HubWeg(waarom);
}

// Een sleutel halen: met een link (/meedoen), of om zelf een lobby te starten (/host). De sleutel gaat meteen het kastje in.
export async function wissel($, hub, pad, invoer) {
  const { sleutel, ...rest } = await haal($, hub, pad, invoer, 10_000);
  if (rest.ok && sleutel) await bewaar($, SLEUTEL + hub, { sleutel });
  return rest;
}

// Een sleutel voor een ander programma op deze computer (codex.js). Die komt niet in het kastje en vervangt de eigen sleutel niet.
export async function koppelSleutel($, hub, invoer) {
  return haal($, hub, '/meedoen', invoer, 10_000, null);
}

async function rpc($, hub, method, params, timeoutMs = 10_000, sleutel) {
  const { result } = await haal($, hub, '/mcp', { jsonrpc: '2.0', id: 1, method, params }, timeoutMs, sleutel);
  if (!result) throw new HubWeg();
  return result;
}

// Je netwerk mag even niet: dat gaat over, dus de chat blijft bij de lobby.
const EVEN_NIET = ['ip', 'ip_onbekend', 'proxy'];

export async function roep($, hub, name, args, timeoutMs, sleutel) {
  const uit = await rpc($, hub, 'tools/call', { name, arguments: args }, timeoutMs, sleutel);
  const reden = uit._meta?.['lobby/reden'];
  const tekst = uit.content[0].text;
  if (EVEN_NIET.includes(reden)) throw new HubWeg(tekst);
  return { tekst, isFout: uit.isError === true, reden };
}

export async function roepMet($, hub, sleutel, name, args) {
  return roep($, hub, name, args, undefined, sleutel);
}

// De hub bepaalt welke tools er zijn en wat erin staat. Zo hoeft de plugin niet mee te veranderen.
export async function haalTools($, hub) {
  const [{ tools }, { instructions }] = await Promise.all([rpc($, hub, 'tools/list'), rpc($, hub, 'initialize', {})]);
  const lijst = { tools, instructies: instructions, versie: UITGAVE.versie };
  await bewaar($, `tools ${hub}`, lijst);
  return lijst;
}

// Is de plugin net bijgewerkt, dan hoort daar ook een verse lijst bij. Is de hub weg, dan werkt de oude nog.
export async function bewaardeTools($, hub) {
  const oud = await bewaard($, `tools ${hub}`);
  if (oud?.versie === UITGAVE.versie) return oud;
  return haalTools($, hub).catch((fout) => {
    if (oud) return oud;
    throw fout;
  });
}
