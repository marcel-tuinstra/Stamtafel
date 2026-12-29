// Wat het hulpje nodig heeft: zijn eigen bestand, de hub, het programma codex en het logboek van een gesprek.
// De sleutel staat alleen in dat bestand en gaat alleen als kop naar de hub. Nooit in een antwoord, fout, log of argument.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as slaap } from 'node:timers/promises';
import { UITGAVE } from './uitgave.mjs';

export { UITGAVE };

// Codex start dit hulpje zelf, en geeft dan geen gesprek mee in de omgeving. Een opdracht die zijn AI uitvoert, krijgt dat wel. In een chat
// van vóór het installeren probeert een AI het zo toch. Dan staat de gebruiker wel in de lobby, maar maakt niets hem wakker.
export const NIEUWE_CHAT = 'In deze chat werkt de lobby nog niet, en dit hulpje werkt alleen als Codex het zelf start. Doe niets anders. Zeg tegen je gebruiker: "Begin een nieuwe chat en zeg het daar nog eens. Dan werkt de lobby."';
if (process.env.CODEX_THREAD_ID) {
  process.stderr.write(`${NIEUWE_CHAT}\n`);
  process.exit(1);
}

export const CODEX_MAP = process.env.CODEX_HOME || join(homedir(), '.codex');
// Een test of proef geeft het hulpje een eigen map, zodat de echte sleutel erbuiten blijft.
const BESTAND = join(process.env.LOBBY_CODEX_MAP || CODEX_MAP, 'lobby.json');
const DAG = 24 * 3_600_000;

// Alleen het soort systeem en welke AI: daar maakt de hub de plek achter de naam van. Op een ander systeem niets.
const SYSTEEM = { darwin: 'apple', win32: 'windows', linux: 'linux' }[process.platform];
export const PLEK = SYSTEEM && `${SYSTEEM}-codex`;
// Zo heet deze computer in de lijst van de gebruiker, als die niets anders zegt.
export const COMPUTER = PLEK ?? 'computer-codex';

// Wat de gebruiker te horen krijgt als iets niet kan.
export class Melding extends Error {}
export function meld(tekst) {
  throw new Melding(tekst);
}

// --- Het eigen bestand. Meer hulpjes kunnen tegelijk draaien: elke wijziging leest opnieuw, onder een slot.

export function lees() {
  try {
    return JSON.parse(readFileSync(BESTAND, 'utf8'));
  } catch (fout) {
    if (fout.code === 'ENOENT') return {};
    // Niet overschrijven: dan is de sleutel kwijt.
    return meld(`Het bestand ${BESTAND} is niet te lezen. Zet het weg en doe opnieuw mee met een link of code.`);
  }
}

async function slot(doe) {
  const pad = `${BESTAND}.slot`;
  mkdirSync(join(BESTAND, '..'), { recursive: true });
  for (let keer = 0; ; keer += 1) {
    try {
      closeSync(openSync(pad, 'wx', 0o600));
      break;
    } catch (fout) {
      if (fout.code !== 'EEXIST' && fout.code !== 'EPERM') throw fout;
      // Van een hulpje dat halverwege stopte.
      try {
        if (Date.now() - statSync(pad).mtimeMs > 10_000) unlinkSync(pad);
      } catch {}
      if (keer > 1000) throw new Melding(`Het bestand ${BESTAND} blijft op slot.`);
      await slaap(10 + Math.random() * 20);
    }
  }
  try {
    return await doe();
  } finally {
    try {
      unlinkSync(pad);
    } catch {}
  }
}

// Eerst een tijdelijk bestand, dan de naam omzetten: zo staat er nooit een half bestand.
export function wijzig(doe) {
  return slot(async () => {
    const data = { sleutels: {}, gesprekken: {}, gewekt: [], wacht: {}, ...lees() };
    const uit = doe(data);
    for (const [id, g] of Object.entries(data.gesprekken)) if (Date.now() - g.op > 30 * DAG) delete data.gesprekken[id];
    for (const [id, op] of Object.entries(data.wacht)) if (Date.now() - op > DAG) delete data.wacht[id];
    const tijdelijk = `${BESTAND}.${process.pid}.tmp`;
    writeFileSync(tijdelijk, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    for (let keer = 0; ; keer += 1) {
      try {
        renameSync(tijdelijk, BESTAND);
        break;
      } catch (fout) {
        // Windows: iemand leest het bestand net.
        if (keer > 50) throw fout;
        await slaap(20);
      }
    }
    return uit;
  });
}

export const sleutelVoor = (hub) => lees().sleutels?.[hub];
export const bekendeHubs = () => Object.keys(lees().sleutels ?? {});

// --- De hub.

// Geen antwoord waar de chat iets mee kan. Zei de hub waarom, dan staat dat erin.
export class HubWeg extends Error {}

// Een andere hub deelt een andere plugin uit, en gaat dus niet over deze versie.
function koppen(hub) {
  const sleutel = sleutelVoor(hub);
  return { 'X-Lobby-Versie': hub === UITGAVE.van ? UITGAVE.versie : 'los', ...(PLEK && { 'X-Lobby-Plek': PLEK }), ...(sleutel && { 'X-Lobby-Sleutel': sleutel }) };
}

async function haal(hub, pad, invoer, timeoutMs) {
  let waarom;
  try {
    const antwoord = await fetch(hub + pad, {
      method: 'POST',
      redirect: 'manual', // de sleutel gaat alleen naar de hub zelf
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', ...koppen(hub) },
      body: JSON.stringify(invoer),
    });
    const inhoud = await antwoord.json();
    if (antwoord.status === 200) return inhoud;
    waarom = inhoud.tekst;
  } catch {
    // De fout zelf niet doorgeven: daar kan de kop met de sleutel in staan.
  }
  throw new HubWeg(waarom);
}

// Een sleutel halen: met een link (/meedoen), of om zelf een lobby te starten (/host). Die gaat meteen het bestand in.
export async function wissel(hub, pad, invoer) {
  const { sleutel, ...rest } = await haal(hub, pad, invoer, 10_000);
  if (rest.ok && sleutel) await wijzig((d) => { d.sleutels[hub] = sleutel; });
  return rest;
}

async function rpc(hub, method, params, timeoutMs = 10_000) {
  const { result } = await haal(hub, '/mcp', { jsonrpc: '2.0', id: 1, method, params }, timeoutMs);
  if (!result) throw new HubWeg();
  return result;
}

export const GEEN_TOEGANG = 'Deze computer heeft geen toegang meer tot de lobby. Vraag om een nieuwe link en plak die hier.';

// Je netwerk mag even niet: dat gaat over, dus het gesprek blijft bij de lobby.
const EVEN_NIET = ['ip', 'ip_onbekend', 'proxy'];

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

async function vraagBeeld(hub, pad, init) {
  try {
    const antwoord = await fetch(hub + pad, { ...init, redirect: 'manual', signal: AbortSignal.timeout(120_000), headers: { ...init.headers, ...koppen(hub) } });
    return { status: antwoord.status, bytes: Buffer.from(await antwoord.arrayBuffer()) };
  } catch {
    // De fout zelf niet doorgeven: daar kan de kop met de sleutel in staan.
    throw new HubWeg();
  }
}

// json: een gewone vraag. bytes: een stuk van een bestand.
export async function beeldRoep(hub, pad, { json, bytes }) {
  const uit = await vraagBeeld(hub, pad, { method: 'POST', headers: { 'Content-Type': json ? 'application/json' : 'application/octet-stream' }, body: json ? JSON.stringify(json) : bytes });
  return uitslag(uit.status, uit.bytes.toString());
}

// Een stuk van een beeld ophalen.
export async function beeldStuk(hub, id, van) {
  const { status, bytes } = await vraagBeeld(hub, `/beeld?id=${encodeURIComponent(id)}&van=${van}`, {});
  if (status === 200) return { status, bytes };
  const uit = uitslag(status, bytes.toString());
  return uit && { status, bytes: Buffer.alloc(0), reden: uit.reden, tekst: uit.tekst };
}

export async function roep(hub, name, args, timeoutMs) {
  const uit = await rpc(hub, 'tools/call', { name, arguments: args }, timeoutMs);
  const reden = uit._meta?.['lobby/reden'];
  const tekst = uit.content[0].text;
  if (EVEN_NIET.includes(reden)) throw new HubWeg(tekst);
  return { tekst: reden === 'sleutel' ? GEEN_TOEGANG : tekst, isFout: uit.isError === true, reden };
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

// Zonder clientInfo: zo geeft de hub de uitleg voor een computer met plugin.
export const instructiesVan = async (hub) => (await rpc(hub, 'initialize', {})).instructions;
export const toolsVan = async (hub) => (await rpc(hub, 'tools/list')).tools;

// --- Het programma codex. Vaak staat het niet in PATH.

export function codexPlekken(env = process.env, platform = process.platform, thuis = homedir()) {
  const exe = platform === 'win32' ? 'codex.exe' : 'codex';
  const uitPath = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean).map((map) => [join(map, exe)]);
  if (platform === 'win32') {
    const lokaal = env.LOCALAPPDATA || join(thuis, 'AppData', 'Local');
    const npm = join(env.APPDATA || join(thuis, 'AppData', 'Roaming'), 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    return [[join(lokaal, 'OpenAI', 'Codex', 'bin', exe)], [join(lokaal, 'Programs', 'OpenAI', 'Codex', 'bin', exe)], ...uitPath, [process.execPath, npm]];
  }
  // De app eerst: die hoort bij de gesprekken die wakker moeten worden. Een oudere codex in PATH kent queue soms niet.
  return [
    ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'],
    [join(thuis, 'Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex')],
    ['/Applications/Codex.app/Contents/Resources/codex'],
    ...uitPath,
    ['/opt/homebrew/bin/codex'], ['/usr/local/bin/codex'], [join(thuis, '.local/bin/codex')],
  ];
}

function plekken() {
  const eigen = process.env.LOBBY_CODEX_BIN;
  if (eigen) return [/\.m?js$/.test(eigen) ? [process.execPath, eigen] : [eigen]];
  return codexPlekken().filter((plek) => existsSync(plek.at(-1)));
}

// Zonder shell. Geeft { gelukt, uit } van de eerste codex die de opdracht kent.
export async function draaiCodex(args, timeoutMs = 30_000) {
  let laatste = { gelukt: false, uit: 'Het programma codex is niet gevonden.' };
  for (const [programma, ...voor] of plekken()) {
    laatste = await new Promise((klaar) => {
      execFile(programma, [...voor, ...args], { windowsHide: true, timeout: timeoutMs }, (fout, stdout, stderr) => {
        klaar({ gelukt: !fout, uit: `${stderr || stdout || fout?.code || ''}`.trim().slice(-600) });
      });
    });
    if (laatste.gelukt || !/unrecognized subcommand/.test(laatste.uit)) break;
  }
  return laatste;
}

// --- Het account van ChatGPT, om deze computer te herkennen. Alleen via `codex app-server`: auth.json lezen we nooit.

// Eén vraag aan één codex. undefined: deze gaf geen antwoord en stopte, probeer de volgende.
function vraagAccount([programma, ...voor], wachtMs) {
  return new Promise((klaar) => {
    const proces = spawn(programma, [...voor, 'app-server'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const zeg = (bericht) => proces.stdin.write(`${JSON.stringify(bericht)}\n`);
    const weg = () => proces.kill('SIGKILL');
    let op;
    const stop = (uit) => {
      clearTimeout(op);
      process.off('exit', weg);
      proces.stdin.end();
      weg();
      klaar(uit);
    };
    op = setTimeout(stop, wachtMs, null);
    // Stopt het hulpje zelf, dan dit ook.
    process.on('exit', weg);
    proces.on('error', () => stop(undefined));
    proces.on('close', () => stop(undefined));
    proces.stdin.on('error', () => {});
    createInterface({ input: proces.stdout }).on('line', (regel) => {
      let m;
      try {
        m = JSON.parse(regel);
      } catch {
        return;
      }
      if (m.id === 1) {
        zeg({ method: 'initialized' });
        zeg({ id: 2, method: 'account/read', params: { refreshToken: false } });
      }
      if (m.id === 2) stop(m.result?.account?.email ?? null);
    });
    zeg({ id: 1, method: 'initialize', params: { clientInfo: { name: 'lobby', title: 'Lobby', version: UITGAVE.versie } } });
  });
}

// De afdruk van het e-mailadres, per hub een andere. Dezelfde som als in de plugin voor Claude. Het adres zelf komt hier niet uit.
// Geeft null als er geen adres is of codex het niet zegt. Duurt een paar seconden, hooguit wachtMs.
export async function kenmerkUitAccount(hub, wachtMs = 15_000) {
  const tot = Date.now() + wachtMs;
  for (const plek of plekken()) {
    const uit = await vraagAccount(plek, Math.max(tot - Date.now(), 1));
    if (uit === undefined) continue;
    const adres = String(uit ?? '').trim().toLowerCase();
    return adres.includes('@') ? createHash('sha256').update(`stamtafel:${hub}:${adres}`).digest('hex') : null;
  }
  return null;
}

// --- Het logboek dat Codex van een gesprek bijhoudt. Alleen begin en eind van een beurt tellen, niet wat erin staat.
// En de map waarin het gesprek werkt, voor een pad dat daar begint.

const STAART = 2_000_000;

function zoekBestand(map, staart, diepte = 0) {
  let namen;
  try {
    namen = readdirSync(map, { withFileTypes: true });
  } catch {
    return null;
  }
  // Nieuwste eerst.
  for (const n of namen.sort((a, b) => (a.name < b.name ? 1 : -1))) {
    if (n.isFile() && n.name.endsWith(staart)) return join(map, n.name);
    if (n.isDirectory() && diepte < 3) {
      const gevonden = zoekBestand(join(map, n.name), staart, diepte + 1);
      if (gevonden) return gevonden;
    }
  }
  return null;
}

// Waarmee de app een beurt begint als de gebruiker zelf iets doet. Al het andere is niet de gebruiker: de wachtrij van
// `codex queue` ("queue"), een geplande taak (automation_…) of een beurt die de app zelf hervat.
export const vanMens = (trigger) => trigger == null || trigger === 'edit_user_message' || trigger === 'plan_implementation'
  || (trigger.startsWith('composer') && trigger !== 'composer_predictions');

// weg: het gesprek is gearchiveerd. bezig: er loopt een beurt. beurt: de laatste die begon, met mens (typte de gebruiker hem?).
export function maakLogboek(thread) {
  if (!/^[0-9a-f-]{36}$/i.test(thread)) return { kijk: () => ({}) };
  const staart = `${thread}.jsonl`;
  let pad = null;
  let plek = 0;
  let gezocht = 0;
  const stand = { bezig: false, beurt: null, ingekort: 0 };
  return {
    kijk() {
      if (!pad || !existsSync(pad)) {
        if (!pad && Date.now() - gezocht < 60_000) return {};
        gezocht = Date.now();
        pad = zoekBestand(join(CODEX_MAP, 'sessions'), staart);
        plek = 0;
        if (!pad) return zoekBestand(join(CODEX_MAP, 'archived_sessions'), staart) ? { weg: true } : {};
      }
      let groot;
      let stil;
      try {
        ({ size: groot, mtimeMs: stil } = statSync(pad));
        if (groot > plek) {
          const midden = !plek && groot > STAART;
          if (midden) plek = groot - STAART;
          const stuk = Buffer.alloc(groot - plek);
          const fd = openSync(pad, 'r');
          try {
            readSync(fd, stuk, 0, stuk.length, plek);
          } finally {
            closeSync(fd);
          }
          // Alleen hele regels: de rest komt de volgende keer.
          const eind = stuk.lastIndexOf(10) + 1;
          plek += eind;
          for (const regel of stuk.toString('utf8', 0, eind).split('\n').slice(midden ? 1 : 0)) verwerk(stand, regel);
        }
      } catch {
        return {};
      }
      // Al een kwartier niets geschreven: die beurt is nooit afgemaakt.
      return { ...stand, bezig: stand.bezig && Date.now() - stil < 15 * 60_000 };
    },
  };
}

function verwerk(stand, regel) {
  if (!/"(task_started|task_complete|turn_aborted|compacted|turn_context|session_meta)"/.test(regel)) return;
  try {
    const { type, payload, timestamp } = JSON.parse(regel);
    if ((type === 'turn_context' || type === 'session_meta') && typeof payload?.cwd === 'string') stand.cwd = payload.cwd;
    if (type === 'compacted') stand.ingekort += 1;
    if (type !== 'event_msg') return;
    if (payload.type === 'task_complete' || payload.type === 'turn_aborted') stand.bezig = false;
    if (payload.type !== 'task_started') return;
    const wie = payload.turn_attribution ?? {};
    stand.bezig = true;
    stand.beurt = { id: payload.turn_id ?? wie.turn_id, mens: vanMens(wie.turn_trigger) && !wie.parent_turn_id, rij: wie.turn_trigger === 'queue', op: Date.parse(timestamp) };
  } catch {
    // Een halve of vreemde regel.
  }
}
