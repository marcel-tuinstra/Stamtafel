// Praten met de hub, en wat deze computer onthoudt. De sleutel komt hier nooit uit: niet in een bericht, toolantwoord of log.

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

const SLEUTEL = 'sleutel ';
export function sleutelVoor($, hub) {
  return bewaard($, SLEUTEL + hub);
}

// Alle hubs waar deze computer een sleutel van heeft.
export async function bekendeHubs($) {
  const eind = await plek($, '');
  return (await $.store.keys()).filter((k) => k.startsWith(SLEUTEL) && k.endsWith(eind)).map((k) => k.slice(SLEUTEL.length, k.length - eind.length))
    .filter((hub) => /^https?:\/\/[^\s/]+$/.test(hub));
}

async function haal($, hub, pad, invoer, timeoutMs) {
  const eigen = await sleutelVoor($, hub);
  let antwoord;
  let waarom;
  try {
    antwoord = await $.http.fetch(hub + pad, {
      timeoutMs,
      redirect: 'manual', // de sleutel gaat alleen naar de hub zelf
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(eigen && { 'X-Lobby-Sleutel': eigen.sleutel }) },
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
  const lijst = { tools, instructies: instructions };
  await bewaar($, `tools ${hub}`, lijst);
  return lijst;
}

export async function bewaardeTools($, hub) {
  return (await bewaard($, `tools ${hub}`)) ?? haalTools($, hub);
}
