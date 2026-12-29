// Beelden delen van begin tot eind: de echte hub, de plugin voor Claude en die voor Codex, tussen twee mensen.
// De mod-tests doen alles na; hier gaan bestanden echt over de lijn en draaien de shellregels. Claude zelf is er niet:
// zijn hooks-bestanden draaien in Node, met een $ die doet wat de types zeggen.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, open, readdir, readFile, realpath, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { TOOL_LIJST } from '../src/tools.mjs';
import { persoon, project, startHub, tijdelijk } from './hulp.mjs';

const MB = 1024 * 1024;

const blok = (naam, data) => {
  const inhoud = Buffer.concat([Buffer.from(naam, 'latin1'), data]);
  const uit = Buffer.alloc(inhoud.length + 8);
  uit.writeUInt32BE(data.length, 0);
  inhoud.copy(uit, 4);
  uit.writeUInt32BE(crc32(inhoud), inhoud.length + 4);
  return uit;
};
// Een echt plaatje, met ruis zodat het niet kleiner wordt.
function png(breed, hoog) {
  const kop = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  kop.writeUInt32BE(breed, 0);
  kop.writeUInt32BE(hoog, 4);
  const regels = Array.from({ length: hoog }, () => Buffer.concat([Buffer.from([0]), randomBytes(breed * 3)]));
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), blok('IHDR', kop), blok('IDAT', deflateSync(Buffer.concat(regels))), blok('IEND', Buffer.alloc(0))]);
}
const mp4 = () => Buffer.concat([Buffer.from('\0\0\0\x18ftypisom\0\0\x02\0isomiso2', 'latin1'), randomBytes(2000)]);

// Een $ voor de hooks van Claude, met echte bestanden, programma's en HTTP.
function claude({ hub, sleutel, lobby, map }) {
  const c = { vensters: [], antwoorden: [] };
  const vast = (pad) => resolve(map, pad);
  const winkel = new Map([[`sleutel ${hub}`, { sleutel }]]);
  const staat = new Map();
  const soort = (s) => (s.isFile() ? 'file' : s.isDirectory() ? 'dir' : 'other');
  const teGroot = (n) => {
    if (n > 4 * MB) throw new Error('over 4 MiB');
  };
  const $ = {
    env: { get: async (naam) => ({ HOME: map })[naam] },
    session: { id: async () => 'claude-s1', cwd: async () => map, info: async () => ({ platform: 'macos', scratchpadDir: join(map, 'kladje') }) },
    store: { get: async (k) => winkel.get(k), set: async (k, v) => winkel.set(k, v), delete: async (k) => winkel.delete(k), keys: async () => [...winkel.keys()] },
    state: { get: async ({ key }) => ({ value: staat.get(key) }), set: async ({ key }, v) => staat.set(key, v) },
    tool: { check: async () => ({ decision: 'ask' }) },
    clock: { now: async () => Date.now(), after: (ms, doe) => setTimeout(doe, ms) },
    ui: {
      ask: async (vraag) => {
        c.vensters.push(vraag);
        if (!c.antwoorden.length) throw new Error('weggeklikt');
        return c.antwoorden.shift();
      },
    },
    fs: {
      async read(pad, { offset = 0, length } = {}) {
        const bestand = await open(vast(pad), 'r');
        try {
          const n = length ?? (await bestand.stat()).size - offset;
          teGroot(n);
          const uit = Buffer.alloc(n);
          const { bytesRead } = await bestand.read(uit, 0, n, offset);
          return { base64: uit.subarray(0, bytesRead).toString('base64') };
        } finally {
          await bestand.close();
        }
      },
      async write(pad, data) {
        const inhoud = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data.base64, 'base64');
        teGroot(inhoud.length);
        await mkdir(dirname(vast(pad)), { recursive: true });
        await writeFile(vast(pad), inhoud, { mode: 0o600 });
      },
      async stat(pad, { resolve: echt } = {}) {
        const zelf = await lstat(vast(pad));
        const s = await stat(vast(pad));
        return { kind: soort(s), size: s.size, mtimeMs: s.mtimeMs, isLink: zelf.isSymbolicLink(), ...(echt && { realPath: await realpath(vast(pad)) }) };
      },
      async list(pad) {
        return Promise.all((await readdir(vast(pad))).map(async (name) => {
          const s = await lstat(join(vast(pad), name));
          return { name, kind: soort(s), size: s.isFile() ? s.size : 0, mtimeMs: s.isFile() ? s.mtimeMs : 0, isLink: s.isSymbolicLink() };
        }));
      },
      remove: async (pad) => ((await lstat(vast(pad))).isDirectory() ? rmdir(vast(pad)) : unlink(vast(pad))),
    },
    process: {
      run: ([programma, ...args], { cwd = map, timeoutMs } = {}) => new Promise((ok, mis) => {
        execFile(programma === 'ffmpeg' ? join(map, 'bin', 'ffmpeg') : programma, args, { cwd, timeout: timeoutMs }, (fout, stdout, stderr) => {
          if (typeof fout?.code === 'string') mis(fout);
          else ok({ exitCode: fout?.code ?? 0, stdout, stderr });
        });
      }),
    },
    http: {
      async fetch(url, { method, headers, body, redirect }) {
        const res = await fetch(url, { method, headers, redirect, body: typeof body === 'object' ? Buffer.from(body.base64, 'base64') : body });
        return { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers), text: await res.text() };
      },
      stream(url, { headers, redirect }) {
        const antwoord = fetch(url, { headers, redirect });
        return {
          result: antwoord.then((res) => ({ status: res.status, ok: res.ok })),
          async* [Symbol.asyncIterator]() {
            for await (const deel of (await antwoord).body) yield { base64: Buffer.from(deel).toString('base64') };
          },
        };
      },
    },
  };
  c.$ = $;
  c.k = { hub, lobby, naam: 'Folder', sessie: 'claude-s1' };
  return c;
}

// Het hulpje van Codex als los programma, in een gesprek dat al in de lobby zit.
async function codex(t, { hub, sleutel, lobby, map }) {
  const plugin = join(map, 'plugin');
  const repo = maakPluginRepo({ adres: hub, map: join(project, 'plugin'), codexMap: join(project, 'codex-plugin'), tools: TOOL_LIJST });
  for (const [pad, inhoud] of repo.codex.bestanden) {
    mkdirSync(dirname(join(plugin, pad)), { recursive: true });
    writeFileSync(join(plugin, pad), inhoud);
  }
  const [thuis, huis, sleutels, tmp] = ['thuis', 'codex', 'sleutels', 'tmp'].map((naam) => {
    mkdirSync(join(map, naam), { recursive: true });
    return join(map, naam);
  });
  const thread = randomUUID();
  writeFileSync(join(sleutels, 'lobby.json'), JSON.stringify({
    sleutels: { [hub]: sleutel }, gesprekken: { [thread]: { hub, lobby, naam: 'Folder', op: Date.now() } }, gewekt: [], wacht: {},
  }));
  writeFileSync(join(map, 'nepcodex.mjs'), '');
  const logboek = join(huis, 'sessions', '2027', '01', '15', `rollout-2027-01-15T12-00-00-${thread}.jsonl`);
  mkdirSync(dirname(logboek), { recursive: true });
  appendFileSync(logboek, `${JSON.stringify({ type: 'turn_context', payload: { cwd: map } })}\n`);
  const proces = spawn(process.execPath, [join(plugin, 'hulpje.mjs')], {
    env: { PATH: process.env.PATH, HOME: thuis, TMPDIR: tmp, CODEX_HOME: huis, LOBBY_CODEX_MAP: sleutels, LOBBY_CODEX_BIN: join(map, 'nepcodex.mjs'), LOBBYTEST_KIJK: '600000' },
  });
  t.after(() => proces.kill());
  const c = { vensters: [], antwoorden: [] };
  const wachten = new Map();
  createInterface({ input: proces.stdout }).on('line', (regel) => {
    const m = JSON.parse(regel);
    if (m.method !== 'elicitation/create') return wachten.get(m.id)?.(m);
    c.vensters.push(m.params.message);
    const antwoord = c.antwoorden.shift();
    return proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: antwoord ? { action: 'accept', content: { antwoord } } : { action: 'cancel' } })}\n`);
  });
  let id = 0;
  const vraag = (method, params) => new Promise((ok) => {
    id += 1;
    wachten.set(id, ok);
    proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  await vraag('initialize', { protocolVersion: '2025-06-18', capabilities: { elicitation: {} } });
  c.roep = async (args) => {
    const meta = { thread_id: thread, turn_id: randomUUID(), turn_started_at_unix_ms: Date.now() };
    const uit = await vraag('tools/call', { name: 'beeld', arguments: args, _meta: { threadId: thread, 'x-codex-turn-metadata': meta } });
    const [tekst, ...beelden] = uit.result.content;
    return { tekst: tekst.text, beelden };
  };
  return c;
}

test('twee mensen, Claude en Codex: delen met toestemming, halen en weghalen via de echte hub', { skip: process.platform === 'win32' }, async (t) => {
  // Een vaste poort: de plugins krijgen het adres bij het bouwen mee.
  const vrij = createServer();
  await new Promise((ok) => vrij.listen(0, '127.0.0.1', ok));
  const { port } = vrij.address();
  await new Promise((ok) => vrij.close(ok));
  const adres = `http://127.0.0.1:${port}`;
  const h = await startHub(t, { LOBBY_POORT: String(port), LOBBY_ADRES: adres }, { klok: () => Date.now() });
  const [sanne, daan] = [persoon('sanne'), persoon('daan')];
  const lobby = await h.lobby(sanne, { naam: 'Folder', meepraten: [daan] });

  const map = tijdelijk(t);
  const [bijSanne, bijDaan] = ['sanne', 'daan'].map((naam) => {
    mkdirSync(join(map, naam, 'bin'), { recursive: true });
    return join(map, naam);
  });
  writeFileSync(join(map, 'beeldje.png'), png(2, 2));
  // Een ffmpeg die een lengte noemt en voor elk beeldje een echt plaatje neerzet (de hub keurt ze op de eerste bytes).
  writeFileSync(join(bijSanne, 'bin', 'ffmpeg'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '-version') process.exit(0);
if (!args.includes('-y')) { process.stderr.write('  Duration: 00:00:12.00'); process.exit(1); }
fs.copyFileSync(${JSON.stringify(join(map, 'beeldje.png'))}, args.at(-1));
`);
  chmodSync(join(bijSanne, 'bin', 'ffmpeg'), 0o755);

  // De hooks van Claude, met het nummer dat deze hub uitdeelt.
  cpSync(join(project, 'plugin', 'hooks'), join(map, 'hooks'), { recursive: true });
  const repo = maakPluginRepo({ adres, map: join(project, 'plugin'), tools: TOOL_LIJST });
  writeFileSync(join(map, 'hooks', 'uitgave.js'), `export const UITGAVE = ${JSON.stringify({ versie: repo.versie, van: adres })};\n`);
  writeFileSync(join(map, 'hooks', 'package.json'), '{"type":"module"}');
  const { beeld } = await import(pathToFileURL(join(map, 'hooks', 'beelden.js')));

  const s = claude({ hub: adres, sleutel: h.sleutel(sanne), lobby, map: bijSanne });
  const d = await codex(t, { hub: adres, sleutel: h.sleutel(daan), lobby, map: bijDaan });
  const vanClaude = (invoer) => beeld(s.$, s.k, invoer, false);

  const kaart = png(40, 30);
  writeFileSync(join(bijSanne, 'kaart.png'), kaart);
  writeFileSync(join(bijSanne, 'opname.mp4'), mp4());
  const deel = { doe: 'deel', paden: ['kaart.png', 'opname.mp4'], bijschriften: ['de kaart', 'zo gaat het'] };
  s.antwoorden = ['Niet delen'];
  assert.equal((await vanClaude(deel)).result, 'Niet gedeeld: je gebruiker zei geen ja.');
  assert.match(s.vensters[0], /^Delen met daan@voorbeeld\.nl\? 2 beelden/);
  s.antwoorden = ['Deel'];
  const gedeeld = (await vanClaude(deel)).result;
  assert.match(gedeeld, /- B1 kaart\.png[^]*- B2 opname\.mp4[^]*- B8 opname-0m11\.\w+ \(1 kB\), beeldje van B2/);
  assert.doesNotMatch(gedeeld, /Niet gedeeld/);

  const gehaald = await d.roep({ doe: 'haal', nummers: ['B1', 'B2'] });
  assert.match(gehaald.tekst, /^Opgehaald:\n- B1 "de kaart", van sanne@voorbeeld\.nl: .*B1-kaart\.png/);
  assert.match(gehaald.tekst, /Kijk naar de beeldjes: B3, B4, B5, B6, B7, B8/);
  assert.equal(gehaald.beelden[0].data, kaart.toString('base64'));

  // Terug, en groter dan Claude in één keer mag schrijven.
  const groot = png(1500, 1200);
  assert.ok(groot.length > 5 * MB);
  writeFileSync(join(bijDaan, 'scherm.png'), groot);
  assert.match((await d.roep({ doe: 'deel', paden: ['scherm.png'] })).tekst, /^Niet gedeeld\. Er zit een ander/);
  d.antwoorden = ['Deel'];
  assert.match((await d.roep({ doe: 'deel', paden: ['scherm.png'] })).tekst, /- B9 scherm\.png/);
  assert.match(d.vensters.at(-1), /^Delen met sanne@voorbeeld\.nl\? 1 beeld: scherm\.png\./);
  const terug = (await vanClaude({ doe: 'haal', nummers: ['B9'] })).result;
  const pad = join(bijSanne, 'kladje', 'stamtafel', lobby, 'B9-scherm.png');
  assert.ok(terug.includes(pad), terug);
  assert.ok(readFileSync(pad).equals(groot));
  assert.equal(statSync(pad).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(pad)).mode & 0o777, 0o700);
  assert.deepEqual(await readdir(dirname(pad)), ['B9-scherm.png']);

  // Van een ander haal je niet weg, tenzij je de eigenaar bent. Sanne is de eigenaar.
  assert.match((await d.roep({ doe: 'weg', nummers: ['B1'] })).tekst, /B1 is van sanne@voorbeeld\.nl/);
  assert.match((await h.roep(sanne, 'beeld', { lobby, doe: 'weg', nummers: ['B9'] })).tekst, /^B9 is weggehaald\./);
  assert.match((await d.roep({ doe: 'weg', nummers: ['B9'] })).tekst, /B9 is er niet \(meer\)/);
  assert.equal((await vanClaude({ doe: 'haal', nummers: ['B9'] })).result, 'Niets opgehaald.\nB9 is er niet (meer).');
  assert.ok((await readFile(pad)).equals(groot), 'wat al opgehaald was, blijft staan');
});
