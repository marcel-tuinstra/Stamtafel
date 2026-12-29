import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { leesInstellingen } from '../src/instellingen.mjs';
import { maakHub } from '../src/hub.mjs';

export const project = fileURLToPath(new URL('..', import.meta.url));
export const MINUUT = 60_000;
export const UUR = 60 * MINUUT;
export const GEEN_TOEGANG = 'Fout: Deze lobby bestaat niet, of je hebt geen toegang.';
export const GEEN_SLEUTEL = 'Deze computer heeft geen toegang meer. Vraag om een nieuwe link en plak die achter /lobby.';

export function tijdelijk(t) {
  const map = mkdtempSync(join(tmpdir(), 'lobby-test-'));
  t.after(() => rmSync(map, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return map;
}

// Midden op de dag, zodat een paar uur verder niet ineens een andere dag is.
export function maakKlok(begin = new Date(2027, 0, 15, 12).getTime()) {
  let nu = begin;
  const klok = () => nu;
  klok.verder = (ms) => { nu += ms; };
  return klok;
}

// Een mens aan een computer. startHub geeft hem bij het eerste gebruik een sleutel met host; hetzelfde adres op een
// andere computer (kenmerk) krijgt een tweede sleutel. Met sleutel: '...' gaat die mee, met '' niets.
export function persoon(naam, extra = {}) {
  return {
    email: `${naam}@voorbeeld.nl`,
    computer: `laptop-${naam}`,
    kenmerk: `kenmerk-${naam}`,
    ...extra,
  };
}

// node:http, want fetch mag de Host-kop niet zetten.
export function verzoek(poort, { methode = 'GET', pad = '/', koppen = {}, body, tls } = {}) {
  return new Promise((ok, fout) => {
    let beantwoord = false;
    const opties = { host: '127.0.0.1', port: poort, method: methode, path: pad, headers: koppen, agent: false, ...tls };
    const r = (tls ? https : http).request(opties, (res) => {
      beantwoord = true;
      const delen = [];
      res.on('data', (d) => delen.push(d));
      res.on('end', () => ok({ status: res.statusCode, koppen: res.headers, tekst: Buffer.concat(delen).toString(), body: Buffer.concat(delen) }));
      res.on('error', fout);
    });
    // Bij een te grote body sluit de hub soms al terwijl we nog schrijven.
    r.on('error', (e) => { if (!beantwoord) fout(e); });
    r.setTimeout(5000, () => r.destroy(new Error('geen antwoord van de hub')));
    r.end(body);
  });
}

export async function startHub(t, env = {}, { klok = maakKlok(), tls, grenzen, wachttijd, beeldSchrijf } = {}) {
  const logregels = [];
  const instellingen = leesInstellingen({ LOBBY_POORT: '0', LOBBY_DATA: ':memory:', ...env });
  const hub = maakHub(instellingen, { klok, grenzen, wachttijd, beeldSchrijf, log: (...delen) => logregels.push(delen.map(String).join(' ')) });
  const { poort } = await hub.luister();
  let dicht = false;
  const sluit = async () => {
    if (dicht) return;
    dicht = true;
    await hub.sluit();
  };
  t.after(sluit);

  const host = new URL(instellingen.adres).host;
  const haal = (pad, opties = {}) =>
    verzoek(poort, { tls, ...opties, pad, koppen: { host, ...opties.koppen } });

  const uitgegeven = new Map();
  function sleutel(wie) {
    if (wie.sleutel !== undefined || wie.email === undefined) return wie.sleutel;
    const computer = `${wie.email} ${wie.kenmerk}`;
    if (!uitgegeven.has(computer)) uitgegeven.set(computer, hub.sleutels.geef({ wie: wie.email, host: wie.host ?? true }).sleutel);
    return uitgegeven.get(computer);
  }

  function koppenVan(wie) {
    const koppen = {};
    if (sleutel(wie)) koppen['x-lobby-sleutel'] = sleutel(wie);
    // Een plugin uit een map. Met versie: null stuurt hij niets mee, zoals een oude plugin.
    if (wie.versie !== null) koppen['x-lobby-versie'] = wie.versie ?? 'los';
    if (wie.xff !== undefined) koppen['x-forwarded-for'] = wie.xff;
    if (wie.plek !== undefined) koppen['x-lobby-plek'] = wie.plek;
    return koppen;
  }

  let id = 0;
  async function mcp(methode, params, wie = {}, extra = {}) {
    const res = await haal('/mcp', {
      methode: 'POST',
      koppen: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...koppenVan(wie),
        ...extra,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: methode, params }),
    });
    let json;
    try { json = JSON.parse(res.tekst); } catch { json = undefined; }
    return { ...res, json };
  }

  // POST /meedoen en /host, zoals de plugin ze doet.
  async function post(pad, inhoud, { sleutel: kop, koppen = {} } = {}) {
    const res = await haal(pad, {
      methode: 'POST',
      koppen: { 'content-type': 'application/json', ...(kop && { 'x-lobby-sleutel': kop }), ...koppen },
      body: typeof inhoud === 'string' ? inhoud : JSON.stringify(inhoud),
    });
    let json;
    try { json = JSON.parse(res.tekst); } catch { json = undefined; }
    return { ...res, json };
  }

  const meedoen = async (code, naam, opties) => {
    const res = await post('/meedoen', { code, naam }, opties);
    assert.equal(res.status, 200, res.tekst);
    return res.json;
  };

  async function roep(wie, naam, args = {}) {
    const res = await mcp('tools/call', { name: naam, arguments: args }, wie);
    assert.equal(res.status, 200, `tools/call ${naam} gaf ${res.status}: ${res.tekst}`);
    assert.ok(res.json?.result, `geen resultaat bij ${naam}: ${res.tekst}`);
    const { content, isError } = res.json.result;
    assert.equal(content.length, 1);
    return { tekst: content[0].text, isFout: isError === true };
  }

  async function goed(wie, naam, args) {
    const r = await roep(wie, naam, args);
    assert.equal(r.isFout, false, `${naam} mislukte: ${r.tekst}`);
    return r.tekst;
  }

  async function mis(wie, naam, args) {
    const r = await roep(wie, naam, args);
    assert.equal(r.isFout, true, `${naam} had moeten mislukken: ${r.tekst}`);
    return r.tekst;
  }

  const binnen = async (wie, lobbyId, rol, door) => {
    const uit = await meedoen(hub.sleutels.maakLink({ lobby: lobbyId, rol, door: door.email }).code, undefined, { sleutel: sleutel(wie) });
    assert.equal(uit.ok, true, uit.tekst);
  };

  // Uitnodigen op naam kan alleen met iemand die je al uit een andere lobby kent.
  const bekenden = new Set();
  async function kennen(eigenaar, wie) {
    const paar = `${eigenaar.email} ${wie.email}`;
    if (bekenden.has(paar)) return;
    bekenden.add(paar);
    const id = await lobby(eigenaar, { naam: 'kennismaking', meepraten: [wie] });
    await goed(eigenaar, 'sluit', { lobby: id });
  }

  // Eigenaar start de lobby; de rest doet mee met een link, of is alleen uitgenodigd.
  async function lobby(eigenaar, { naam = 'VER-12', doel = 'Verplaatsen bouwen', meepraten = [], meekijken = [], uitgenodigd = [] } = {}) {
    const tekst = await goed(eigenaar, 'start', { naam, doel, van: 'persoon' });
    const lobbyId = tekst.match(/Id: ([a-z2-7]{8})\./)?.[1];
    assert.ok(lobbyId, tekst);
    for (const wie of meepraten) await binnen(wie, lobbyId, 'meepraten', eigenaar);
    for (const wie of meekijken) await binnen(wie, lobbyId, 'meekijken', eigenaar);
    for (const wie of uitgenodigd) {
      await kennen(eigenaar, wie);
      await goed(eigenaar, 'nodig_uit', { lobby: lobbyId, wie: wie.email });
    }
    return lobbyId;
  }

  // Toegang toetsen zonder iets te veranderen.
  const probeer = (wie) => roep(wie, 'nieuws', { vorm: 'menu' });
  const toegelaten = async (wie) => {
    const r = await probeer(wie);
    assert.equal(r.isFout, false, r.tekst);
    return JSON.parse(r.tekst);
  };
  const geweigerd = async (wie, tekst) => {
    const r = await probeer(wie);
    assert.equal(r.isFout, true, r.tekst);
    if (tekst instanceof RegExp) assert.match(r.tekst, tekst);
    else assert.equal(r.tekst, tekst);
  };

  const status = async () => JSON.parse((await haal('/status.json')).tekst);

  return { hub, instellingen, poort, klok, logregels, sluit, haal, sleutel, kennen, mcp, post, meedoen, roep, goed, mis, lobby, probeer, toegelaten, geweigerd, status };
}

export const nummer = (tekst) => {
  const n = tekst.match(/#(\d+)/)?.[1];
  assert.ok(n, `geen nummer in: ${tekst}`);
  return Number(n);
};

// De regels onder één kopje van het dossier.
export function sectie(dossier, kop) {
  const regels = dossier.split('\n');
  const begin = regels.indexOf(`| ${kop}`);
  if (begin < 0) return '';
  const rest = regels.slice(begin + 1);
  const eind = rest.findIndex((r) =>
    !r.startsWith('| ') || /^\| (Doel|Verdeling|Afspraken|Open vragen|Beantwoord|Besluiten|Beelden|Deelnemers|(Deelnemers|Vervallen|Besloten vragen): .*)$/.test(r));
  return rest.slice(0, eind < 0 ? undefined : eind).join('\n');
}

// Async, want de hub draait in hetzelfde proces en moet kunnen antwoorden.
export function draai(programma, args, { env, cwd } = {}) {
  return new Promise((ok) => {
    execFile(programma, args, { env, cwd, timeout: 15_000 }, (e, stdout, stderr) =>
      ok({ code: e ? e.code ?? 1 : 0, stdout, stderr }));
  });
}

export function heeft(programma) {
  try {
    execFileSync(programma, [{ openssl: 'version', unzip: '-v' }[programma] ?? '--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function certificaat(map, { naam = 'localhost', san = 'DNS:localhost,IP:127.0.0.1' } = {}) {
  const cert = join(map, `${naam}.cert.pem`);
  const key = join(map, `${naam}.key.pem`);
  const config = join(map, `${naam}.cnf`);
  writeFileSync(config, [
    '[req]', 'distinguished_name=dn', 'x509_extensions=ext', 'prompt=no',
    '[dn]', `CN=${naam}`,
    '[ext]', `subjectAltName=${san}`, 'basicConstraints=critical,CA:TRUE', '',
  ].join('\n'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
    '-keyout', key, '-out', cert, '-config', config], { stdio: 'ignore' });
  return { cert, key };
}
