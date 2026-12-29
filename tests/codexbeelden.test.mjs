// Beelden delen en ophalen in de plugin voor Codex: het hulpje echt als los programma, tegen een kleine nep-hub die het contract volgt,
// met een nagemaakte ffmpeg. Welke bestanden de computer verlaten, wat er op schijf komt, en wanneer er een venster komt.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { project, tijdelijk } from './hulp.mjs';

const STUK = 1000;
const SLEUTEL = 'lob_heel_geheim_123';
const LOBBY = 'abcd2345';
const sha = (data) => createHash('sha256').update(data).digest('hex');
// Een png-kop van 1 bij 1 (of zoals gevraagd), en daarachter willekeurige bytes. Samen 8 + n, maar minstens 24 bytes.
const png = (n = 100, breed = 1, hoog = 1) => {
  const kop = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000', 'hex');
  kop.writeUInt32BE(breed, 16);
  kop.writeUInt32BE(hoog, 20);
  return Buffer.concat([kop, randomBytes(Math.max(0, n - 16))]);
};
// Een jpg van 1 bij 1, met daarna wat je meegeeft.
const JPG_KOP = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x01, 0x00, 0x01];
const jpg = (rest = '') => Buffer.concat([Buffer.from(JPG_KOP), Buffer.from(rest)]);
const mp4 = (n = 100) => Buffer.concat([Buffer.from('\0\0\0\x18ftypisom', 'latin1'), randomBytes(n)]);
const EXT = { png: 'image/png', mp4: 'video/mp4', jpg: 'image/jpeg' };

// Wat de hub weet, en wat een test eraan verdraait.
async function nepHub(t) {
  const s = { beelden: [], verzoeken: [], mcp: [], klaar: [], anderen: [], druk: 0, aan: true, oud: false, breek: 0, stuk: STUK, maxStuk: Infinity, bijStuk: null, bijBeeld: null, volgende: 1 };
  const json = (res, status, inhoud) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(inhoud));
  };
  const zoek = (nummer) => s.beelden.find((b) => b.nummer === nummer && b.stand === 'klaar');
  const toon = (b) => ({
    id: b.id, nummer: b.nummer, naam: b.naam, soort: b.soort, grootte: b.data.length, sha256: b.sha256, bijschrift: b.bijschrift, van: 'daan', tot: '2027-02-14',
    beeldjes: s.beelden.filter((x) => x.stand === 'klaar' && x.bijschrift?.startsWith(`video ${b.nummer},`)).map((x) => x.nummer),
  });
  const server = createServer(async (req, res) => {
    const stukken = [];
    for await (const d of req) stukken.push(d);
    const body = Buffer.concat(stukken);
    const url = new URL(req.url, 'http://x');
    const pad = url.pathname;
    s.verzoeken.push({ pad, methode: req.method, koppen: req.headers, zoek: Object.fromEntries(url.searchParams), grootte: body.length });
    if (pad === '/mcp') {
      const vraag = JSON.parse(body);
      const tekst = (t2) => json(res, 200, { jsonrpc: '2.0', id: vraag.id, result: { content: [{ type: 'text', text: t2 }] } });
      if (vraag.method === 'initialize') return json(res, 200, { result: { instructions: 'DE REGELS' } });
      if (vraag.params.name === 'nieuws') return tekst('{}');
      if (vraag.params.name === 'beeld') s.mcp.push(vraag.params);
      if (vraag.params.name === 'beeld') return tekst(`WEG ${JSON.stringify(vraag.params.arguments)}`);
      return tekst('HET DOSSIER');
    }
    if (s.oud) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Niet gevonden.');
    }
    if (req.headers['x-lobby-sleutel'] !== SLEUTEL) return json(res, 403, { ok: false, reden: 'sleutel', tekst: 'Geen toegang.' });
    if (pad === '/beeld' && req.method === 'GET') {
      const b = s.beelden.find((x) => x.id === url.searchParams.get('id'));
      if (!b) return json(res, 404, { ok: false, reden: 'niet_gevonden', tekst: 'Dit beeld is er niet (meer).' });
      s.bijBeeld?.(b, res);
      if (res.destroyed) return undefined;
      if (s.druk > 0) {
        s.druk -= 1;
        return json(res, 429, { ok: false, reden: 'druk', tekst: 'TE DRUK' });
      }
      const data = (b.verstuur ?? b.data).subarray(Number(url.searchParams.get('van'))).subarray(0, STUK);
      res.writeHead(200, { 'content-type': b.soort, 'content-length': data.length, 'x-beeld-grootte': b.data.length, 'x-beeld-sha256': b.sha256 });
      return res.end(data);
    }
    if (pad === '/beeld/stuk') {
      if (s.druk > 0) {
        s.druk -= 1;
        return json(res, 429, { ok: false, reden: 'druk', tekst: 'TE DRUK' });
      }
      const b = s.beelden.find((x) => x.id === url.searchParams.get('id'));
      s.bijStuk?.(b, Number(url.searchParams.get('van')));
      if (s.breek > 0) {
        s.breek -= 1;
        return req.socket.destroy();
      }
      // Te groot voor de lijn: de tien seconden zijn om.
      if (body.length > s.maxStuk) {
        res.writeHead(408);
        return res.end();
      }
      if (Number(url.searchParams.get('van')) !== b.data.length) return json(res, 200, { ok: false, reden: 'van', ontvangen: b.data.length, tekst: 'Verkeerde plek.' });
      b.data = Buffer.concat([b.data, body]);
      return json(res, 200, { ok: true, ontvangen: b.data.length });
    }
    const invoer = JSON.parse(body);
    s.verzoeken.at(-1).invoer = invoer;
    if (pad === '/beeld/zoek') {
      return json(res, 200, {
        ok: true, stuk: s.stuk, aan: s.aan, lobby: { id: LOBBY, naam: 'Knop', open: true }, anderen: s.anderen,
        beelden: (invoer.nummers ?? []).map(zoek).filter(Boolean).map(toon),
        mislukt: (invoer.nummers ?? []).filter((n) => !zoek(n)).map((nummer) => ({ nummer, tekst: `${nummer} is er niet (meer).` })),
      });
    }
    if (pad === '/beeld/begin') {
      s.bijBegin?.();
      return json(res, 200, {
        ok: true, stuk: s.stuk, lobby: { id: LOBBY, naam: 'Knop' }, anderen: s.anderen,
        beelden: invoer.beelden.map((x) => {
          if (/geheim/.test(x.naam)) return { tekst: `${x.naam}: dat lijkt op een geheim.` };
          const n = s.volgende++;
          const b = { id: `id${n}-${randomUUID()}`, nummer: `B${n}`, naam: x.naam, soort: EXT[x.naam.split('.').pop()] ?? 'image/png', grootte: x.grootte, opgave: x.sha256, bijschrift: x.bijschrift, bij: invoer.bij, data: Buffer.alloc(0), stand: 'onderweg' };
          s.beelden.push(b);
          return { id: b.id, nummer: b.nummer };
        }),
      });
    }
    if (pad === '/beeld/klaar') {
      s.klaar.push(invoer);
      const nieuw = s.bijKlaar?.();
      if (nieuw) return json(res, 200, { ok: false, reden: 'iemand_erbij', tekst: 'ER ZIT IEMAND', anderen: s.anderen, nieuw });
      const beelden = [];
      const mislukt = [];
      for (const id of invoer.ids) {
        const b = s.beelden.find((x) => x.id === id);
        if (b.data.length !== b.grootte || sha(b.data) !== b.opgave) mislukt.push({ id, nummer: b.nummer, tekst: `${b.nummer} is niet helemaal aangekomen.` });
        else {
          Object.assign(b, { stand: 'klaar', sha256: b.opgave });
          beelden.push({ id, nummer: b.nummer, naam: b.naam, soort: b.soort, grootte: b.data.length, sha256: b.sha256, bijschrift: b.bijschrift });
        }
      }
      return json(res, 200, beelden.length ? { ok: true, tot: '2027-02-14', beelden, mislukt } : { ok: false, reden: 'mislukt', tekst: 'Niets is aangekomen.', mislukt });
    }
    return undefined;
  });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  s.adres = `http://127.0.0.1:${server.address().port}`;
  // Een beeld dat er al staat, van een ander.
  s.zet = (nummer, naam, data, extra = {}) => {
    const b = { id: `id-${nummer}`, nummer, naam, soort: EXT[naam.split('.').pop()] ?? 'image/png', data, sha256: sha(data), stand: 'klaar', ...extra };
    s.beelden.push(b);
    return b;
  };
  return s;
}

// Doet -version, noemt een lengte, en maakt voor elk beeldje een klein jpg. Schrijft op hoe hij werd aangeroepen.
const NEPFFMPEG = (log) => `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
if (args[0] === '-version') process.exit(0);
if (!args.includes('-y')) { process.stderr.write('  Duration: 00:01:00.00, start: 0.000000\\n'); process.exit(1); }
fs.writeFileSync(args.at(-1), Buffer.concat([Buffer.from(${JSON.stringify(JPG_KOP)}), Buffer.from(args[args.indexOf('-ss') + 1])]));
`;

// Een computer met Codex die al in de lobby zit, met een eigen Codex-map, tijdelijke map en werkmap.
async function opzet(t, { env = {}, vensters: kanVragen = true, ffmpeg = false } = {}) {
  const hub = await nepHub(t);
  const map = tijdelijk(t);
  const plugin = join(map, 'plugin');
  const tools = ['lees', 'beeld'].map((name) => ({ name, description: name, inputSchema: { type: 'object', properties: { lobby: { type: 'string' }, doe: {}, paden: {}, bijschriften: {}, bij: {}, nummers: {} }, required: ['lobby'] } }));
  const repo = maakPluginRepo({ adres: hub.adres, map: join(project, 'plugin'), codexMap: join(project, 'codex-plugin'), tools });
  for (const [pad, inhoud] of repo.codex.bestanden) {
    mkdirSync(dirname(join(plugin, pad)), { recursive: true });
    writeFileSync(join(plugin, pad), inhoud);
  }
  const [thuis, codex, sleutelMap, tmp, werk, bin] = ['thuis', 'codex', 'sleutels', 'tmp', 'werk', 'bin'].map((naam) => {
    mkdirSync(join(map, naam), { recursive: true });
    return join(map, naam);
  });
  const thread = randomUUID();
  writeFileSync(join(sleutelMap, 'lobby.json'), JSON.stringify({
    sleutels: { [hub.adres]: SLEUTEL }, gesprekken: { [thread]: { hub: hub.adres, lobby: LOBBY, naam: 'Knop', op: Date.now() } }, gewekt: [], wacht: {},
  }));
  writeFileSync(join(map, 'nepcodex.mjs'), '');
  const ffmpegLog = join(map, 'ffmpeg.log');
  writeFileSync(join(bin, 'ffmpeg'), NEPFFMPEG(ffmpegLog));
  chmodSync(join(bin, 'ffmpeg'), 0o755);

  const proces = spawn(process.execPath, [join(plugin, 'hulpje.mjs')], {
    env: {
      PATH: `${ffmpeg ? `${bin}:` : ''}${process.env.PATH}`, HOME: thuis, TMPDIR: tmp, CODEX_HOME: codex, LOBBY_CODEX_MAP: sleutelMap,
      LOBBY_CODEX_BIN: join(map, 'nepcodex.mjs'), LOBBYTEST_KIJK: '600000', ...(!ffmpeg && { LOBBY_FFMPEG: join(map, 'geen-ffmpeg') }), ...env,
    },
  });
  t.after(() => proces.kill());
  const o = { hub, map, thuis, tmp, werk, thread, vensters: [], uitvoer: [], mens: () => ({ action: 'cancel' }) };
  const wachten = new Map();
  proces.stderr.on('data', (d) => o.uitvoer.push(String(d)));
  createInterface({ input: proces.stdout }).on('line', (regel) => {
    o.uitvoer.push(regel);
    const m = JSON.parse(regel);
    if (m.method === 'elicitation/create') {
      o.vensters.push(m.params);
      proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: o.mens(m.params) })}\n`);
    } else wachten.get(m.id)?.(m);
  });
  let id = 0;
  const vraag = (method, params) => new Promise((ok) => {
    id += 1;
    wachten.set(id, ok);
    proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  await vraag('initialize', { protocolVersion: '2025-06-18', capabilities: kanVragen ? { elicitation: {} } : {} });

  const logboek = join(codex, 'sessions', '2027', '01', '15', `rollout-2027-01-15T12-00-00-${thread}.jsonl`);
  mkdirSync(dirname(logboek), { recursive: true });
  appendFileSync(logboek, `${JSON.stringify({ type: 'turn_context', payload: { cwd: werk } })}\n`);
  // Zonder trigger typte de mens. hulp: een hulp-agent.
  o.roep = async (naam, args, { trigger, hulp } = {}) => {
    const meta = { thread_id: thread, turn_id: randomUUID(), turn_started_at_unix_ms: Date.now(), ...(trigger && { turn_trigger: trigger }), ...(hulp && { subagent_kind: 'thread_spawn' }) };
    const uit = await vraag('tools/call', { name: naam, arguments: args, _meta: { threadId: thread, 'x-codex-turn-metadata': meta } });
    const [tekst, ...beelden] = uit.result.content;
    return { tekst: tekst.text, beelden };
  };
  o.deel = async (paden, extra = {}, hoe) => (await o.roep('beeld', { doe: 'deel', paden, ...extra }, hoe)).tekst;
  o.haal = (nummers, hoe) => o.roep('beeld', { doe: 'haal', nummers }, hoe);
  o.bestand = (naam, inhoud) => {
    mkdirSync(dirname(join(werk, naam)), { recursive: true });
    writeFileSync(join(werk, naam), inhoud);
    return join(werk, naam);
  };
  o.paden = (soort) => hub.verzoeken.filter((v) => v.pad === soort);
  o.ffmpeg = () => (existsSync(ffmpegLog) ? readFileSync(ffmpegLog, 'utf8').trim().split('\n').map((r) => JSON.parse(r)) : []);
  o.opgehaald = join(tmp, 'stamtafel', LOBBY);
  o.antwoord = (keuze) => { o.mens = () => ({ action: 'accept', content: { antwoord: keuze } }); };
  return o;
}

test('delen: in stukken, met pad vanaf de map van de chat of met ~, en alleen eigen computers vraagt niets', async (t) => {
  const o = await opzet(t);
  const plaatje = png(2500);
  o.bestand('schermen/kaart.png', plaatje);
  writeFileSync(join(o.thuis, 'plein.png'), png(10));
  const uit = await o.deel(['schermen/kaart.png', '~/plein.png'], { bijschriften: ['de kaart', 'het\nplein'], bij: 23 });
  assert.match(uit, /^Gedeeld bij #23:\n- B1 kaart\.png \(3 kB\)\n- B2 plein\.png/);
  assert.match(uit, /Te zien tot 2027-02-14\./);
  assert.equal(o.vensters.length, 0);
  assert.deepEqual(o.hub.beelden[0].data, plaatje);
  assert.deepEqual(o.paden('/beeld/stuk').filter((v) => v.zoek.id === o.hub.beelden[0].id).map((v) => [v.zoek.van, v.grootte]), [['0', 1000], ['1000', 1000], ['2000', 508]]);
  assert.deepEqual(o.paden('/beeld/begin')[0].invoer, {
    lobby: LOBBY, voor: [], bij: 23, beelden: [
      { naam: 'kaart.png', grootte: 2508, sha256: sha(plaatje), bijschrift: 'de kaart' },
      { naam: 'plein.png', grootte: 24, sha256: o.hub.beelden[1].opgave, bijschrift: 'het plein' },
    ],
  });
  assert.equal(o.hub.klaar.length, 1);
  assert.deepEqual([o.hub.klaar[0].bij, o.hub.klaar[0].ids.length], [23, 2]);
  for (const v of o.paden('/beeld/stuk')) {
    assert.equal(v.koppen['x-lobby-sleutel'], SLEUTEL);
    assert.match(v.koppen['x-lobby-versie'], /^codex-/);
    assert.equal(v.koppen.cookie, undefined);
    assert.equal(v.koppen.origin, undefined);
  }
  assert.ok(!o.uitvoer.join('').includes(SLEUTEL), 'de sleutel komt nergens uit');
});

test('een verkeerd bestand verlaat de computer niet, ook niet via een koppeling, en de andere gaan door', async (t) => {
  const o = await opzet(t);
  o.bestand('goed.png', png());
  o.bestand('nep.png', 'dit is een wachtwoord');
  o.bestand('foto.heic', Buffer.from('\0\0\0\x18ftypheic0000', 'latin1'));
  o.bestand('id_rsa', '-----BEGIN KEY----- heel geheim');
  symlinkSync(join(o.werk, 'id_rsa'), join(o.werk, 'link.png'));
  mkdirSync(join(o.werk, 'map.png'));
  o.bestand('groot.png', png());
  truncateSync(join(o.werk, 'groot.png'), 21 * 1024 * 1024);
  o.bestand('geheim.png', png());
  const uit = await o.deel(['nep.png', 'foto.heic', 'link.png', 'map.png', 'groot.png', 'weg.png', 'geheim.png', 'goed.png']);
  assert.match(uit, /- B1 goed\.png/);
  assert.match(uit, /nep\.png: dit is geen plaatje/);
  assert.match(uit, /foto\.heic: dit is geen plaatje/);
  assert.match(uit, /link\.png: dit is geen plaatje/);
  assert.match(uit, /map\.png: dat is geen gewoon bestand/);
  assert.match(uit, /groot\.png: te groot: 22,0 MB, hooguit 20 MB/);
  assert.match(uit, /weg\.png: dat bestand is er niet/);
  assert.match(uit, /geheim\.png: dat lijkt op een geheim/);
  assert.deepEqual(o.paden('/beeld/begin')[0].invoer.beelden.map((b) => b.naam), ['geheim.png', 'goed.png']);
  assert.equal(o.paden('/beeld/stuk').length, 1);
  // Niets goeds: dan ook geen vraag aan de hub.
  const voor = o.hub.verzoeken.filter((v) => v.pad.startsWith('/beeld')).length;
  assert.match(await o.deel(['nep.png']), /^Er is niets gedeeld\./);
  assert.equal(o.hub.verzoeken.filter((v) => v.pad.startsWith('/beeld')).length, voor);
});

test('zit er een ander mens in de lobby, dan beslist de gebruiker in een venster', async (t) => {
  const o = await opzet(t);
  o.hub.anderen = ['daan', 'noor'];
  o.bestand('kaart.png', png());
  symlinkSync(o.bestand('echt.png', png()), join(o.werk, 'snelkoppeling.png'));
  // Weggeklikt.
  assert.match(await o.deel(['kaart.png']), /^Niet gedeeld\. Er zit een ander in de lobby, en het venster/);
  o.antwoord('Niet delen');
  assert.match(await o.deel(['kaart.png', 'snelkoppeling.png']), /^Niet gedeeld: je gebruiker zei geen ja/);
  assert.match(o.vensters.at(-1).message, /^Delen met daan en noor\? 2 beelden: kaart\.png, snelkoppeling\.png \(wijst naar echt\.png\)\./);
  assert.deepEqual(o.vensters.at(-1).requestedSchema.properties.antwoord.enum, ['Deel', 'Deel, en vraag het niet meer in deze chat', 'Niet delen']);
  assert.equal(o.paden('/beeld/begin').length, 0);
  assert.equal(o.paden('/beeld/stuk').length, 0);
  o.antwoord('Deel');
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  o.antwoord('Deel, en vraag het niet meer in deze chat');
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  const aantal = o.vensters.length;
  o.mens = () => ({ action: 'cancel' });
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  assert.equal(o.vensters.length, aantal);
});

const ALTIJD = 'Deel, en vraag het niet meer in deze chat';

test('"vraag het niet meer" geldt niet voor wie er later bij komt', async (t) => {
  const o = await opzet(t);
  o.hub.anderen = ['daan'];
  o.bestand('kaart.png', png());
  o.antwoord(ALTIJD);
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  o.hub.anderen = ['daan', 'noor'];
  o.mens = () => ({ action: 'cancel' });
  assert.match(await o.deel(['kaart.png']), /^Niet gedeeld/);
  assert.match(o.vensters.at(-1).message, /^Delen met noor en daan\?/);
  o.antwoord(ALTIJD);
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  const aantal = o.vensters.length;
  for (const anderen of [['noor'], ['daan', 'noor'], []]) {
    o.hub.anderen = anderen;
    assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  }
  assert.equal(o.vensters.length, aantal);
  assert.deepEqual(o.hub.klaar.at(-2).voor, ['daan', 'noor']);
});

test('komt er iemand bij terwijl het venster openstaat, dan gaat er niets weg voor er opnieuw ja is', async (t) => {
  const o = await opzet(t);
  o.hub.anderen = ['daan'];
  o.bestand('kaart.png', png());
  o.hub.bijBegin = () => { o.hub.anderen = ['daan', 'noor']; };
  const keuzes = ['Deel', 'Niet delen'];
  o.mens = () => ({ action: 'accept', content: { antwoord: keuzes.shift() } });
  assert.equal((await o.deel(['kaart.png'])).split('\n')[0], 'Niet gedeeld: je gebruiker zei geen ja.');
  assert.match(o.vensters.at(-1).message, /^Er kwam iemand bij\. Delen met noor en daan\?/);
  assert.equal(o.paden('/beeld/stuk').length + o.hub.klaar.length, 0);
  assert.ok(o.hub.mcp.some((v) => v.name === 'beeld' && v.arguments.doe === 'weg' && v.arguments.nummers.join() === 'B1'));
  // Ook na het versturen, als de hub bij klaar weigert.
  o.hub.bijBegin = undefined;
  o.hub.anderen = [];
  let keer = 0;
  o.hub.bijKlaar = () => (keer++ ? null : ((o.hub.anderen = ['kim']), ['kim']));
  o.antwoord('Deel');
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  assert.deepEqual(o.hub.klaar.map((k) => k.voor), [[], ['kim']]);
  keer = 0;
  o.hub.anderen = [];
  o.mens = () => ({ action: 'cancel' });
  assert.match(await o.deel(['kaart.png']), /^Niet gedeeld/);
});

test('het venster zegt wat er echt gedeeld wordt, en past het niet, dan komt het in delen', async (t) => {
  const o = await opzet(t);
  o.hub.anderen = ['daan'];
  mkdirSync(join(o.thuis, 'prive'));
  writeFileSync(join(o.thuis, 'prive', 'paspoort.png'), png());
  o.bestand('beeld/kaart.png', png());
  const lang = `schermafdruk-van-${'x'.repeat(90)}.png`;
  symlinkSync(join(o.thuis, 'prive', 'paspoort.png'), join(o.werk, lang));
  symlinkSync(join(o.thuis, 'prive', 'paspoort.png'), join(o.werk, 'paspoort.png'));
  o.mens = () => ({ action: 'cancel' });
  await o.deel(['beeld/kaart.png', lang, 'paspoort.png', '~/prive/paspoort.png']);
  const vraag = o.vensters.at(-1).message;
  assert.match(vraag, /4 beelden: kaart\.png, schermafdruk-van-x+…x+\.png \(wijst naar paspoort\.png\) uit ~\/prive, paspoort\.png \(wijst naar paspoort\.png\) uit ~\/prive, paspoort\.png uit ~\/prive\./);
  assert.ok(!vraag.includes('x'.repeat(40)));

  const paden = Array.from({ length: 20 }, (_, i) => o.bestand(`${'n'.repeat(55)}${i + 10}.png`, png(5)));
  const aantal = o.vensters.length;
  const keuzes = ['Lees verder', 'Niet delen'];
  o.mens = () => ({ action: 'accept', content: { antwoord: keuzes.shift() } });
  assert.match(await o.deel(paden), /^Niet gedeeld/);
  const delen = o.vensters.slice(aantal);
  assert.equal(delen.length, 2);
  assert.deepEqual(delen[0].requestedSchema.properties.antwoord.enum, ['Lees verder', 'Niet delen']);
  assert.ok(delen.every((v) => v.message.length < 2000));
  assert.equal(delen.map((v) => v.message).join(' ').match(/n…n+\d\d\.png/g).length, 20);
  assert.equal(o.paden('/beeld/begin').length, 0);
});

test('een netwerkpad wordt niet eens opgezocht, ook niet achter een koppeling', async (t) => {
  const o = await opzet(t);
  symlinkSync('//server/deel/a.png', join(o.werk, 'link.png'));
  symlinkSync('\\\\server\\deel', join(o.werk, 'map'));
  symlinkSync(join(o.werk, 'link.png'), join(o.werk, 'verder.png'));
  o.bestand('goed.png', png());
  symlinkSync('goed.png', join(o.werk, 'kort.png'));
  const uit = await o.deel(['\\\\server\\deel\\a.png', '//server/deel/b.png', 'link.png', 'map/c.png', 'verder.png', 'kort.png']);
  assert.match(uit, /^Gedeeld:\n- B1 kort\.png/);
  for (const naam of ['a.png', 'b.png', 'link.png', 'c.png', 'verder.png']) assert.match(uit, new RegExp(`- ${naam}: een bestand op het netwerk deel ik niet`));
});

test('heeft de hub het te druk, dan even wachten en opnieuw', async (t) => {
  const o = await opzet(t);
  o.bestand('kaart.png', png());
  o.hub.druk = 2;
  assert.match(await o.deel(['kaart.png']), /^Gedeeld/);
  o.hub.druk = 1;
  assert.match((await o.haal(['B1'])).tekst, /^Opgehaald:/);
  assert.equal(o.hub.druk, 0);
});

test('een heel groot of onleesbaar plaatje komt niet in beeld', async (t) => {
  const o = await opzet(t);
  o.hub.zet('B1', 'bom.png', png(100, 60_000, 60_000));
  o.hub.zet('B2', 'stuk.png', Buffer.from('89504e470d0a1a0a00000000', 'hex'));
  o.hub.zet('B3', 'goed.png', png());
  const uit = await o.haal(['B1', 'B2', 'B3']);
  assert.match(uit.tekst, /B1 staat niet in beeld: het is 60000 bij 60000 punten\./);
  assert.match(uit.tekst, /B2 staat niet in beeld: de maten zijn niet te lezen\./);
  assert.equal(uit.beelden.length, 1);
  assert.doesNotMatch(uit.tekst, /Niet alles staat in beeld/);
});

test('kan er geen venster komen, dan wordt er niet gedeeld', async (t) => {
  const o = await opzet(t, { vensters: false });
  o.hub.anderen = ['daan'];
  o.bestand('kaart.png', png());
  assert.match(await o.deel(['kaart.png']), /^Niet gedeeld\. Er zit een ander in de lobby/);
  assert.equal(o.paden('/beeld/begin').length, 0);
});

test('een hulp-agent mag halen en niet delen of weghalen; zonder mens erbij mag halen en delen, niet weghalen', async (t) => {
  const o = await opzet(t);
  o.hub.volgende = 5;
  o.hub.zet('B1', 'kaart.png', png());
  o.bestand('kaart.png', png());
  assert.match(await o.deel(['kaart.png'], {}, { hulp: true }), /^Alleen het hoofdgesprek kan dit\./);
  assert.match((await o.roep('beeld', { doe: 'weg', nummers: ['B1'] }, { hulp: true })).tekst, /^Alleen het hoofdgesprek kan dit\./);
  assert.equal(o.paden('/beeld/zoek').length, 0);
  assert.match((await o.haal(['B1'], { hulp: true })).tekst, /^Opgehaald:/);
  assert.equal(o.paden('/beeld/zoek').at(-1).invoer.alleen, true);
  assert.match((await o.haal(['B1'], { trigger: 'queue' })).tekst, /^Opgehaald:/);
  assert.match(await o.deel(['kaart.png'], {}, { trigger: 'queue' }), /^Gedeeld/);
  assert.match((await o.roep('beeld', { doe: 'weg', nummers: ['B1'] }, { trigger: 'queue' })).tekst, /^Niet gedaan/);
  // Weghalen door de gebruiker gaat gewoon naar de hub.
  assert.match((await o.roep('beeld', { doe: 'weg', nummers: ['B1'] })).tekst, /^WEG \{"doe":"weg","nummers":\["B1"\],"lobby":"abcd2345"\}/);
});

test('een haperende verbinding: een stuk nog een keer, en valt het weg, dan gaan de andere door', async (t) => {
  const o = await opzet(t);
  o.bestand('een.png', png(1500));
  o.bestand('twee.png', png(10));
  o.hub.breek = 1;
  assert.match(await o.deel(['een.png']), /^Gedeeld/);
  o.hub.breek = 2;
  const uit = await o.deel(['een.png', 'twee.png']);
  assert.match(uit, /- B3 twee\.png/);
  assert.match(uit, /een\.png: de verbinding viel weg/);
  assert.deepEqual(o.hub.klaar.at(-1).ids, [o.hub.beelden.find((b) => b.nummer === 'B3').id]);
});

test('een trage lijn: hooguit 512 kB per stuk, na een afbraak half zo groot, en niet onder 64 kB', async (t) => {
  const o = await opzet(t);
  o.hub.stuk = 1_000_000;
  o.bestand('groot.png', png(599_992));
  const maten = () => o.paden('/beeld/stuk').map((v) => v.grootte);
  o.hub.maxStuk = 100_000;
  assert.match(await o.deel(['groot.png']), /^Gedeeld/);
  assert.deepEqual(maten().slice(0, 4), [512_000, 256_000, 128_000, 64_000]);
  assert.ok(maten().slice(3).every((n) => n <= 64_000));
  assert.equal(o.hub.beelden[0].data.length, 600_000);
  // Lukt het kleinste ook niet, dan na nog één keer klaar.
  o.hub.maxStuk = 60_000;
  o.hub.verzoeken.length = 0;
  assert.match(await o.deel(['groot.png']), /groot\.png: de verbinding viel weg/);
  assert.deepEqual(maten(), [512_000, 256_000, 128_000, 64_000]);
});

test('een bestand dat tijdens het versturen verandert, wordt niet gedeeld', async (t) => {
  const o = await opzet(t);
  const pad = o.bestand('groei.png', png(2500));
  o.hub.bijStuk = (b, van) => {
    if (van === 1000) appendFileSync(pad, 'erbij');
  };
  assert.match(await o.deel(['groei.png']), /groei\.png: het bestand veranderde tijdens het versturen/);
  o.hub.bijStuk = (b, van) => {
    if (van === 1000) truncateSync(pad, 500);
  };
  assert.match(await o.deel(['groei.png']), /groei\.png: het bestand veranderde tijdens het versturen/);
  assert.equal(o.hub.klaar.length, 0);
});

test('van een video gaan er zes beeldjes mee, in één bericht, en zonder ffmpeg staat erbij wat de AI zelf kan doen', async (t) => {
  const o = await opzet(t, { ffmpeg: true });
  o.hub.anderen = ['daan'];
  o.antwoord('Deel');
  o.bestand('opname.mp4', mp4(1200));
  const uit = await o.deel(['opname.mp4'], { bijschriften: ['zo gaat het mis'] });
  assert.match(o.vensters[0].message, /1 beeld: opname\.mp4\. Van een video gaan er ook losse beeldjes mee\./);
  assert.match(uit, /- B1 opname\.mp4/);
  assert.match(uit, /- B7 opname-0m55\.jpg \(1 kB\), beeldje van B1/);
  assert.equal(o.paden('/beeld/begin').length, 2);
  assert.deepEqual(o.paden('/beeld/begin')[1].invoer.beelden.map((b) => b.bijschrift), ['0:05', '0:15', '0:25', '0:35', '0:45', '0:55'].map((op) => `video B1, ${op}`));
  assert.equal(o.hub.klaar.length, 1);
  assert.equal(o.hub.klaar[0].ids.length, 7);
  const [versie, lengte, ...beeldjes] = o.ffmpeg();
  assert.deepEqual(versie.args, ['-version']);
  assert.ok(o.ffmpeg().every((a) => a.cwd.includes('stamtafel')), 'nooit in de map van het project');
  assert.ok(lengte.args.includes('-i'));
  assert.equal(beeldjes.length, 6);
  assert.ok(beeldjes.every((a) => a.args.includes('-protocol_whitelist') && a.cwd.includes('beeldjes-')), 'in een eigen map');
  // ffmpeg krijgt te horen wat het leest, vóór het bestand.
  o.bestand('opname.webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x42, 0x82, 0x84, ...Buffer.from('webm')]));
  await o.deel(['opname.webm']);
  for (const { args } of o.ffmpeg().filter((a) => a.args.includes('-i'))) {
    const i = args.indexOf('-i');
    assert.ok(args.indexOf('-f') < i && args.indexOf('-protocol_whitelist') < i);
    assert.equal(args[args.indexOf('-f') + 1], args[i + 1].endsWith('.webm') ? 'matroska' : 'mov');
    assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'file');
  }
  assert.deepEqual(readdirSync(o.opgehaald), [], 'de beeldjes zijn weer weg');

  const zonder = await opzet(t);
  zonder.bestand('opname.mp4', mp4());
  assert.match(await zonder.deel(['opname.mp4']), /ffmpeg staat niet op deze computer, dus er zijn geen beeldjes gemaakt/);
  assert.equal(zonder.hub.klaar[0].ids.length, 1);
});

test('twintig beelden per bericht: de beeldjes passen ertussen of vervallen', async (t) => {
  const o = await opzet(t, { ffmpeg: true });
  const paden = Array.from({ length: 18 }, (_, i) => o.bestand(`p${i}.png`, png(5)));
  paden.push(o.bestand('film.mp4', mp4()));
  await o.deel(paden);
  assert.equal(o.hub.klaar[0].ids.length, 20);
  assert.equal(o.paden('/beeld/begin')[1].invoer.beelden.length, 1);
  assert.match(await o.deel(Array.from({ length: 21 }, () => paden[0])), /^Hooguit 20 beelden per keer/);
});

test('ophalen: op schijf in de eigen map, alleen voor jou, in beeld, en niet twee keer', async (t) => {
  const o = await opzet(t);
  const plaatje = png(2500);
  o.hub.zet('B1', 'kaart.png', plaatje, { bijschrift: 'de kaart' });
  o.hub.zet('B2', 'opname.mp4', mp4(1500), { bijschrift: 'de opname' });
  o.hub.zet('B3', 'opname-0m05.jpg', jpg('a'), { bijschrift: 'video B2, 0:05' });
  const uit = await o.haal(['B1', 'b2', 'B9']);
  const pad = join(o.opgehaald, 'B1-kaart.png');
  assert.ok(uit.tekst.includes(`- B1 "de kaart", van daan: ${pad}`), uit.tekst);
  assert.ok(uit.tekst.includes(join(o.opgehaald, 'B2-opname.mp4')));
  assert.match(uit.tekst, /De video zelf kun je niet bekijken\. Kijk naar de beeldjes: B3/);
  assert.ok(uit.tekst.includes(join(o.opgehaald, 'B3-opname-0m05.jpg')));
  assert.match(uit.tekst, /Zie je het beeld niet, open het pad dan met view_image\./);
  assert.match(uit.tekst, /- B9 is er niet \(meer\)\./);
  assert.deepEqual(uit.beelden, [
    { type: 'image', data: plaatje.toString('base64'), mimeType: 'image/png' },
    { type: 'image', data: jpg('a').toString('base64'), mimeType: 'image/jpeg' },
  ]);
  assert.deepEqual(readFileSync(pad), plaatje);
  assert.equal(statSync(pad).mode & 0o777, 0o600);
  assert.equal(statSync(o.opgehaald).mode & 0o777, 0o700);
  const gehaald = o.paden('/beeld').length;
  assert.match((await o.haal(['B1'])).tekst, /B1-kaart\.png/);
  assert.equal(o.paden('/beeld').length, gehaald, 'met dezelfde sha256 niet nog eens');
  // Is het bestand hier veranderd, dan komt het opnieuw.
  writeFileSync(pad, png(2500));
  await o.haal(['B1']);
  assert.deepEqual(readFileSync(pad), plaatje);
});

test('de naam van een ander schrijft nooit buiten de eigen map, ook niet op Windows', async (t) => {
  const o = await opzet(t);
  const namen = ['../../weg.png', '..\\..\\weg.png', 'C:\\Windows\\win.png', 'CON', 'nul.png', 'a:stroom.png', '..', '.verstopt', 'x'.repeat(300), 'met spatie & (haakjes) %TEMP%.png', '‮gnp.exe'];
  namen.forEach((naam, i) => o.hub.zet(`B${i + 1}`, naam, png(i + 1), { soort: 'image/png', id: `id-${i}` }));
  // Een nummer of soort die niet kan, komt er niet in.
  o.hub.zet('../B99', 'x.png', png(), { id: 'id-x' });
  o.hub.zet('B50', 'x.html', png(), { soort: 'text/html', id: 'id-y' });
  const uit = await o.haal(namen.map((_, i) => `B${i + 1}`).concat('B50'));
  const gezet = readdirSync(o.opgehaald).sort();
  assert.equal(gezet.length, namen.length);
  assert.ok(gezet.every((n) => /^B\d+(-[\p{L}\p{M}\p{N}._-]+)?\.png$/u.test(n) && n.length < 60), gezet.join(' | '));
  assert.deepEqual(gezet.filter((n) => /^B(1|2|3|4|7)[-.]/.test(n)).sort(), ['B1-weg.png', 'B2-weg.png', 'B3-win.png', 'B4-CON.png', 'B7.png']);
  assert.deepEqual(readdirSync(o.tmp), ['stamtafel']);
  assert.ok(!existsSync(join(o.map, 'weg.png')));
  assert.equal(uit.beelden.length, 6, 'hooguit zes in beeld');
  assert.match(uit.tekst, /Niet alles staat in beeld/);
});

test('wat niet klopt komt niet op schijf, en een afgebroken verbinding laat niets halfs achter', async (t) => {
  const o = await opzet(t);
  const b = o.hub.zet('B1', 'kaart.png', png(2500));
  b.verstuur = Buffer.concat([b.data.subarray(0, 2000), randomBytes(508)]);
  assert.match((await o.haal(['B1'])).tekst, /B1: het kwam niet goed aan \(sha256 klopt niet\)/);
  assert.deepEqual(readdirSync(o.opgehaald), []);
  delete b.verstuur;
  // Halverwege weg, twee keer achter elkaar.
  o.hub.bijBeeld = (_, res) => {
    if (o.paden('/beeld').at(-1).zoek.van === '1000') res.destroy();
  };
  assert.match((await o.haal(['B1'])).tekst, /B1: de verbinding viel weg/);
  assert.deepEqual(readdirSync(o.opgehaald), []);
  // Eén keer is niet erg.
  let keer = 0;
  o.hub.bijBeeld = (_, res) => {
    if (o.paden('/beeld').at(-1).zoek.van === '1000' && !keer++) res.destroy();
  };
  assert.match((await o.haal(['B1'])).tekst, /^Opgehaald:/);
  assert.deepEqual(readFileSync(join(o.opgehaald, 'B1-kaart.png')), b.data);
  // Iets anders dan de hub zei.
  o.hub.bijBeeld = null;
  o.hub.zet('B2', 'x.png', Buffer.from('<html>'), { id: 'id-2' });
  assert.match((await o.haal(['B2'])).tekst, /B2: dit is niet de soort die de hub zei/);
});

test('een koppeling in de eigen map wordt niet gevolgd, en ouder dan een week gaat weg', async (t) => {
  const o = await opzet(t);
  o.hub.zet('B1', 'kaart.png', png(20));
  await o.haal(['B1']);
  const pad = join(o.opgehaald, 'B1-kaart.png');
  const elders = o.bestand('belangrijk.txt', 'laat staan');
  const andere = join(o.tmp, 'stamtafel', 'oudelobby');
  mkdirSync(andere);
  writeFileSync(join(andere, 'B7.png'), 'oud');
  const lang = new Date(Date.now() - 8 * 24 * 3_600_000);
  utimesSync(join(andere, 'B7.png'), lang, lang);
  utimesSync(elders, lang, lang);
  symlinkSync(o.werk, join(o.opgehaald, 'uit'));
  await import('node:fs/promises').then((fs) => fs.unlink(pad));
  symlinkSync(elders, pad);
  await o.haal(['B1']);
  assert.equal(readFileSync(elders, 'utf8'), 'laat staan');
  assert.ok(lstatSync(pad).isFile());
  assert.ok(!existsSync(andere), 'oud en leeg is weg');

  const dicht = await opzet(t);
  dicht.hub.zet('B1', 'kaart.png', png(20));
  mkdirSync(join(dicht.tmp, 'stamtafel'));
  symlinkSync(dicht.werk, dicht.opgehaald);
  assert.match((await dicht.haal(['B1'])).tekst, /is niet van jou of is een koppeling/);
  assert.deepEqual(readdirSync(dicht.werk), []);
  assert.equal(relative(dicht.tmp, dicht.opgehaald), join('stamtafel', LOBBY));
});

test('een oudere hub zonder deze routes geeft een gewone zin, en delen uit ook', async (t) => {
  const o = await opzet(t);
  o.bestand('kaart.png', png());
  o.hub.oud = true;
  assert.equal((await o.deel(['kaart.png'])).split('\n')[0], 'Niet gelukt: Deze hub kan nog geen beelden delen. Wie de hub beheert, moet hem eerst bijwerken.');
  assert.equal((await o.haal(['B1'])).tekst.split('\n')[0], 'Niet gelukt: Deze hub kan nog geen beelden delen. Wie de hub beheert, moet hem eerst bijwerken.');
  o.hub.oud = false;
  o.hub.aan = false;
  assert.match(await o.deel(['kaart.png']), /^Delen staat uit op deze hub\. Ophalen kan nog wel\./);
});
