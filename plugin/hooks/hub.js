// Praten met de hub, en wat deze computer onthoudt. De sleutel komt hier nooit uit: niet in een bericht, toolantwoord of log.
import { UITGAVE } from './uitgave.js';

// Geen antwoord waar de chat iets mee kan. Zei de hub waarom, bijvoorbeeld door het netwerk, dan staat dat erin.
export class HubWeg extends Error {}

// Een test speelt meer mensen op één computer: elk met een eigen kastje.
export async function plek($, wat) {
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

// Alleen het soort systeem en welke AI: daar maakt de hub de plek achter je naam van. Weet Claude Code het niet, dan niets.
const SYSTEEM = { macos: 'apple', windows: 'windows', linux: 'linux', wsl: 'linux' };
export async function dezePlek($) {
  try {
    const systeem = SYSTEEM[(await $.session.info()).platform];
    return systeem && `${systeem}-claude`;
  } catch {
    return undefined;
  }
}

// Over gewoon http gaat de sleutel leesbaar over de lijn. Op je eigen computer of thuisnetwerk mag dat, naar buiten niet.
// We kijken naar de naam zoals URL hem leest: 0x7f000001 is dan al 127.0.0.1.
export function onveilig(adres) {
  const { protocol, hostname } = new URL(adres);
  if (protocol !== 'http:') return false;
  const naam = hostname.toLowerCase().replace(/\.$/, '');
  if (naam.startsWith('[')) return !/^\[(::1|f[cd][0-9a-f]{2}:.*|fe[89ab][0-9a-f]:.*)\]$/.test(naam);
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(naam);
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])];
    return !(a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127));
  }
  // Een naam zonder punt bestaat alleen op het eigen netwerk. Een los getal is geen naam.
  if (!naam.includes('.')) return /^(0x[0-9a-f]*|\d+)$/.test(naam);
  return !/\.(localhost|local|lan|home|internal|home\.arpa)$/.test(naam);
}

// Een andere hub deelt een andere plugin uit, en gaat dus niet over deze versie.
const versieVoor = (hub) => (hub === UITGAVE.van ? UITGAVE.versie : 'los');

async function koppen($, hub) {
  const eigen = await sleutelVoor($, hub);
  const waar = await dezePlek($);
  return { 'X-Lobby-Versie': versieVoor(hub), ...(waar && { 'X-Lobby-Plek': waar }), ...(eigen && { 'X-Lobby-Sleutel': eigen.sleutel }) };
}

async function haal($, hub, pad, invoer, timeoutMs) {
  const mee = await koppen($, hub);
  let antwoord;
  let waarom;
  try {
    antwoord = await $.http.fetch(hub + pad, {
      timeoutMs,
      redirect: 'manual', // de sleutel gaat alleen naar de hub zelf
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...mee },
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

async function rpc($, hub, method, params, timeoutMs = 10_000) {
  const { result } = await haal($, hub, '/mcp', { jsonrpc: '2.0', id: 1, method, params }, timeoutMs);
  if (!result) throw new HubWeg();
  return result;
}

// Je netwerk mag even niet: dat gaat over, dus de chat blijft bij de lobby.
const EVEN_NIET = ['ip', 'ip_onbekend', 'proxy'];

export async function roep($, hub, name, args, timeoutMs) {
  const uit = await rpc($, hub, 'tools/call', { name, arguments: args }, timeoutMs);
  const reden = uit._meta?.['lobby/reden'];
  const tekst = uit.content[0].text;
  if (EVEN_NIET.includes(reden)) throw new HubWeg(tekst);
  return { tekst, isFout: uit.isError === true, reden };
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

// --- De routes voor beelden, naast /mcp. Dezelfde sleutel, en ook hier volgen we niet door naar een ander adres.

// null: een oudere hub kent de route niet. Een weigering komt terug zoals de hub hem zegt.
function uitslag(status, tekst) {
  let inhoud;
  try {
    inhoud = JSON.parse(tekst);
  } catch {}
  const onze = typeof inhoud?.ok === 'boolean';
  if (status === 404 && !onze) return null;
  if (status === 413) throw new HubWeg('De hub, of een server ervoor, neemt zulke stukken niet aan.');
  if (!onze || EVEN_NIET.includes(inhoud.reden) || status >= 500) throw new HubWeg(inhoud?.tekst);
  return inhoud;
}

// json: een gewone vraag. base64: een stuk van een bestand.
export async function beeldRoep($, hub, pad, { json, base64 }) {
  const mee = await koppen($, hub);
  let antwoord;
  try {
    antwoord = await $.http.fetch(hub + pad, {
      timeoutMs: 120_000,
      redirect: 'manual',
      method: 'POST',
      headers: { 'Content-Type': json ? 'application/json' : 'application/octet-stream', ...mee },
      body: json ? JSON.stringify(json) : { base64 },
    });
  } catch {
    throw new HubWeg();
  }
  return uitslag(antwoord.status, antwoord.text);
}

// Een stuk van een beeld ophalen. $.http.fetch geeft alleen tekst, daarom als stroom van bytes.
export async function beeldStuk($, hub, id, van) {
  const mee = await koppen($, hub);
  const delen = [];
  let status;
  try {
    const stroom = $.http.stream(`${hub}/beeld?id=${encodeURIComponent(id)}&van=${van}`, { timeoutMs: 120_000, redirect: 'manual', headers: mee }, { as: 'bytes' });
    for await (const { base64 } of stroom) delen.push(Uint8Array.fromBase64(base64));
    ({ status } = await stroom.result);
  } catch {
    throw new HubWeg();
  }
  const bytes = new Uint8Array(delen.reduce((n, d) => n + d.length, 0));
  let vanaf = 0;
  for (const d of delen) {
    bytes.set(d, vanaf);
    vanaf += d.length;
  }
  if (status === 200) return { status, bytes };
  const uit = uitslag(status, new TextDecoder().decode(bytes));
  return uit && { status, bytes: new Uint8Array(), reden: uit.reden, tekst: uit.tekst };
}
