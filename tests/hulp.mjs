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
// Tests schrijven {nieuweCode}, net als het ontwerp in §5.
const nieuweCode = (adres) => `Vraag de beheerder om een nieuwe. Vul die zelf in, in een eigen terminal, en zet hem nooit in dit gesprek. De opdracht staat op ${adres}.`;
export const weiger = (tekst, adres) =>
  `Geweigerd door de lobby-hub: ${tekst.replace('{nieuweCode}', nieuweCode(adres))} Inloggen of autoriseren in je AI-programma (zoals via /mcp) helpt niet.`;

export function tijdelijk(t) {
  const map = mkdtempSync(join(tmpdir(), 'lobby-test-'));
  t.after(() => rmSync(map, { recursive: true, force: true }));
  return map;
}

// Midden op de dag, zodat een paar uur verder niet ineens een andere dag is.
export function maakKlok(begin = new Date(2027, 0, 15, 12).getTime()) {
  let nu = begin;
  const klok = () => nu;
  klok.verder = (ms) => { nu += ms; };
  return klok;
}

export function persoon(naam, extra = {}) {
  return {
    email: `${naam}@voorbeeld.nl`,
    computer: `laptop-${naam}`,
    kenmerk: `kenmerk-${naam}-`.padEnd(32, '0'),
    ...extra,
  };
}

function koppenVan(wie) {
  const koppen = {};
  if (wie.email !== undefined) koppen['x-lobby-email'] = wie.email;
  if (wie.code !== undefined) koppen['x-lobby-code'] = wie.code;
  if (wie.computer !== undefined) koppen['x-lobby-computer'] = encodeURIComponent(wie.computer);
  if (wie.kenmerk !== undefined) koppen['x-lobby-computer-id'] = wie.kenmerk;
  if (wie.xff !== undefined) koppen['x-forwarded-for'] = wie.xff;
  return koppen;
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
      res.on('end', () => ok({ status: res.statusCode, koppen: res.headers, tekst: Buffer.concat(delen).toString() }));
      res.on('error', fout);
    });
    // Bij een te grote body sluit de hub soms al terwijl we nog schrijven.
    r.on('error', (e) => { if (!beantwoord) fout(e); });
    r.setTimeout(5000, () => r.destroy(new Error('geen antwoord van de hub')));
    r.end(body);
  });
}

export async function startHub(t, env = {}, { klok = maakKlok(), tls } = {}) {
  const logregels = [];
  const instellingen = leesInstellingen({ LOBBY_POORT: '0', LOBBY_DATA: ':memory:', ...env });
  const hub = maakHub(instellingen, { klok, log: (...delen) => logregels.push(delen.map(String).join(' ')) });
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

  // Eigenaar start de lobby; de rest wordt uitgenodigd en doet mee.
  async function lobby(eigenaar, { naam = 'VER-12', doel = 'Verplaatsen bouwen', meepraten = [], meekijken = [], uitgenodigd = [] } = {}) {
    const tekst = await goed(eigenaar, 'start', { naam, doel, van: 'persoon' });
    const lobbyId = tekst.match(/Id: ([a-z2-7]{8})\./)?.[1];
    assert.ok(lobbyId, tekst);
    const rollen = [['meepraten', meepraten], ['meekijken', meekijken], ['meepraten', uitgenodigd]];
    for (const [rol, mensen] of rollen) {
      for (const wie of mensen) {
        await goed(eigenaar, 'nodig_uit', { lobby: lobbyId, email: wie.email, rol });
        if (mensen !== uitgenodigd) await goed(wie, 'join', { lobby: lobbyId });
      }
    }
    return lobbyId;
  }

  // Toegang toetsen zonder iets te veranderen.
  const probeer = (wie) => roep(wie, 'nieuws', {});
  const toegelaten = async (wie) => assert.deepEqual(await probeer(wie), { tekst: 'Geen nieuws.', isFout: false });
  const geweigerd = async (wie, tekst) => assert.deepEqual(await probeer(wie), { tekst: weiger(tekst, instellingen.adres), isFout: true });

  const status = async () => JSON.parse((await haal('/status.json')).tekst);

  return { hub, instellingen, poort, klok, logregels, sluit, haal, mcp, roep, goed, mis, lobby, probeer, toegelaten, geweigerd, status };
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
    !r.startsWith('| ') || /^\| (Doel|Verdeling|Afspraken|Open vragen|Beantwoord|Besluiten|Deelnemers|(Deelnemers|Vervallen|Besloten vragen): .*)$/.test(r));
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
    execFileSync(programma, [programma === 'openssl' ? 'version' : '--version'], { stdio: 'ignore' });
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
