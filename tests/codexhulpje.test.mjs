// Het hulpje van de plugin voor Codex, echt als los programma: via stdin, tegen een echte hub, met een nagemaakte codex
// die alleen opschrijft wat er in de wachtrij komt. Het logboek van een gesprek schrijft de test zelf.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer as maakHttp } from 'node:http';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as slaap } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { TOOL_LIJST } from '../src/tools.mjs';
import { project, startHub, tijdelijk } from './hulp.mjs';

const vrijePoort = () => new Promise((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => ok(port));
  });
});

// Als `codex app-server` geeft hij het account van NEP_ADRES. NEP_HANGT: dan zegt hij nooit iets, en schrijft hij zijn procesnummer op.
const NEPCODEX = `import { appendFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
if (process.argv[2] !== 'app-server') appendFileSync(process.env.NEP_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
else if (process.env.NEP_HANGT) {
  writeFileSync(process.env.NEP_HANGT, String(process.pid));
  setInterval(() => {}, 1000);
} else {
  const adres = process.env.NEP_ADRES;
  createInterface({ input: process.stdin }).on('line', (regel) => {
    const { id, params } = JSON.parse(regel);
    const account = adres ? { type: 'chatgpt', email: adres, planType: 'plus' } : { type: 'apiKey' };
    if (id !== undefined) process.stdout.write(JSON.stringify({ id, result: id === 2 ? { account } : {} }) + '\\n');
  });
}
`;

// Een hub met de plugin die hij zelf uitdeelt, op schijf.
async function opzet(t) {
  const poort = await vrijePoort();
  const adres = `http://127.0.0.1:${poort}`;
  const h = await startHub(t, { LOBBY_POORT: String(poort), LOBBY_ADRES: adres }, { klok: () => Date.now() });
  const map = tijdelijk(t);
  const plugin = join(map, 'plugin');
  const repo = maakPluginRepo({ adres, map: join(project, 'plugin'), codexMap: join(project, 'codex-plugin'), tools: TOOL_LIJST });
  for (const [pad, inhoud] of repo.codex.bestanden) {
    mkdirSync(dirname(join(plugin, pad)), { recursive: true });
    writeFileSync(join(plugin, pad), inhoud);
  }
  const nep = join(map, 'nepcodex.mjs');
  writeFileSync(nep, NEPCODEX);
  let nummer = 0;

  // Een computer met Codex: een eigen Codex-map, een eigen sleutelbestand en een eigen hulpje.
  function computer({ eigen, codexMap, env = {} } = {}) {
    nummer += 1;
    const thuis = join(map, `thuis${nummer}`);
    const sleutelMap = eigen ?? join(thuis, 'lobby');
    const codex = codexMap ?? join(thuis, 'codex');
    mkdirSync(thuis, { recursive: true });
    const log = join(thuis, 'codex.log');
    const proces = spawn(process.execPath, [join(plugin, 'hulpje.mjs')], {
      env: { PATH: process.env.PATH, HOME: thuis, CODEX_HOME: codex, LOBBY_CODEX_MAP: sleutelMap, LOBBY_CODEX_BIN: nep, NEP_LOG: log, LOBBYTEST_KIJK: '50', LOBBYTEST_NA_TYPEN: '0', ...env },
    });
    const uitvoer = [];
    const wachten = new Map();
    const vensters = [];
    const c = {
      proces, thuis, sleutelMap, codex, uitvoer, vensters, log,
      // Wat de mens in een venster doet. Standaard: wegklikken.
      mens: () => ({ action: 'cancel' }),
    };
    proces.stderr.on('data', (d) => uitvoer.push(String(d)));
    createInterface({ input: proces.stdout }).on('line', (regel) => {
      uitvoer.push(regel);
      const m = JSON.parse(regel);
      if (m.method === 'elicitation/create') {
        vensters.push(m.params);
        proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: c.mens(m.params) })}\n`);
      } else wachten.get(m.id)?.(m);
    });
    let id = 0;
    c.vraag = (method, params) => new Promise((ok) => {
      id += 1;
      wachten.set(id, ok);
      proces.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
    c.klaar = c.vraag('initialize', { protocolVersion: '2025-06-18', capabilities: { elicitation: {} } });
    t.after(() => proces.kill());

    // Een gesprek: elke aanroep hoort bij de laatste beurt.
    c.gesprek = (thread = randomUUID()) => {
      const bestand = join(codex, 'sessions', '2027', '01', '15', `rollout-2027-01-15T12-00-00-${thread}.jsonl`);
      mkdirSync(dirname(bestand), { recursive: true });
      let beurt = null;
      const g = {
        thread, bestand, map: sleutelMap,
        // Een beurt die begint en klaar is. trigger 'queue' is er een uit de wachtrij, zonder trigger typte de mens.
        beurt(trigger, loopt = false) {
          const turn = randomUUID();
          const op = Date.now();
          beurt = { thread_id: thread, turn_id: turn, turn_started_at_unix_ms: op, ...(trigger && { turn_trigger: trigger }) };
          const regel = (payload) => `${JSON.stringify({ timestamp: new Date(op).toISOString(), type: 'event_msg', payload })}\n`;
          appendFileSync(bestand, regel({ type: 'task_started', turn_id: turn, turn_attribution: { turn_id: turn, turn_trigger: trigger ?? null, parent_turn_id: null } }) + (loopt ? '' : regel({ type: 'task_complete', turn_id: turn })));
        },
        async doe(naam, args = {}) {
          const uit = await c.vraag('tools/call', { name: naam, arguments: args, _meta: { threadId: thread, 'x-codex-turn-metadata': beurt } });
          return uit.result.content[0].text;
        },
        // Een beurt van de mens met één aanroep erin.
        async zeg(naam, args) {
          g.beurt();
          return g.doe(naam, args);
        },
        wachtrij: () => c.wachtrij().filter((a) => a[a.indexOf('--thread') + 1] === thread).map((a) => a[a.indexOf('--message') + 1]),
        // Wacht tot er zoveel berichten voor dit gesprek in de wachtrij kwamen.
        async gewekt(aantal = 1) {
          for (let i = 0; i < 200 && g.wachtrij().length < aantal; i += 1) await slaap(25);
          assert.equal(g.wachtrij().length, aantal, `wakker gemaakt: ${JSON.stringify(g.wachtrij())}`);
          return g.wachtrij().at(-1);
        },
      };
      return g;
    };
    c.wachtrij = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((r) => JSON.parse(r)) : []).filter((a) => a[0] === 'queue');
    c.sleutels = () => Object.values(JSON.parse(readFileSync(join(sleutelMap, 'lobby.json'), 'utf8')).sleutels ?? {});
    return c;
  }

  return { h, adres, computer, nep };
}

const linkUit = (tekst) => /http:\/\/127\.0\.0\.1:\d+\/u\/[0-9A-Z-]{8,9}/i.exec(tekst)?.[0] ?? assert.fail(tekst);

// Anna start, Ben doet mee met de link. Elk met een gesprek dat wacht.
async function samen(t) {
  const o = await opzet(t);
  const a = o.computer();
  const b = o.computer();
  await Promise.all([a.klaar, b.klaar]);
  const anna = a.gesprek();
  const ben = b.gesprek();
  const gestart = await anna.zeg('lobby', { doe: 'starten', doel: 'de knop bouwen', naam: 'Knop', van: 'persoon', als: 'anna' });
  assert.match(gestart, /Dit gesprek hoort nu bij een lobby/);
  const link = linkUit(gestart);
  const mee = await ben.zeg('lobby', { doe: 'meedoen', link: `Doe je mee? ${link}`, als: 'ben' });
  assert.match(mee, /Je gebruiker doet mee in "Knop" als ben/);
  assert.match(mee, /de knop bouwen/);
  return { ...o, a, b, anna, ben, link };
}

// Een andere computer van anna erbij, met de code uit het venster.
async function tweede(o) {
  o.a.mens = () => ({ action: 'accept', content: { antwoord: 'Gezien' } });
  const uit = await o.anna.zeg('lobby', { doe: 'computer_erbij' });
  assert.match(uit, /alleen je gebruiker zag/);
  const code = /\/lobby ([0-9A-Z-]{8,9})/i.exec(o.a.vensters.at(-1).message)[1];
  assert.ok(!uit.includes(code), 'de code gaat niet naar de AI');
  const c = o.computer();
  await c.klaar;
  c.mens = (venster) => ({ action: 'accept', content: { antwoord: venster.requestedSchema.properties.antwoord.enum[0] } });
  const daar = c.gesprek();
  assert.match(await daar.zeg('lobby', { doe: 'meedoen', link: code }), /Je gebruiker doet mee in "Knop" als anna/);
  assert.match(c.vensters[0].message, /een van anna/);
  o.a.mens = () => ({ action: 'cancel' });
  c.mens = () => ({ action: 'cancel' });
  return { c, daar };
}

test('het hulpje geeft zijn tools ook zonder sleutel, en zegt dat dit gesprek nog niet in een lobby zit', async (t) => {
  const o = await opzet(t);
  const a = o.computer();
  const start = await a.klaar;
  assert.equal(start.result.serverInfo.name, 'lobby');
  const { result: { tools } } = await a.vraag('tools/list', {});
  const namen = tools.map((tool) => tool.name);
  assert.equal(namen[0], 'lobby');
  assert.ok(namen.includes('lees') && namen.includes('noteer') && !namen.includes('nieuws') && !namen.includes('start'), namen.join());
  assert.ok(tools.every((tool) => !tool.inputSchema.properties.lobby || tool.name === 'lobby'), 'welke lobby vult het hulpje in');
  assert.equal((await a.vraag('server/discover', {})).error.code, -32601);
  assert.match(await a.gesprek().zeg('lees'), /nog niet bij een lobby/);
  assert.ok(!existsSync(join(a.sleutelMap, 'lobby.json')));
});

test('starten, meedoen met een link, en dezelfde persoon op een tweede computer met de code', async (t) => {
  const o = await samen(t);
  await tweede(o);
  const lijst = await o.anna.zeg('lobby', { doe: 'computers' });
  assert.equal((lijst.match(/^- /gm) ?? []).length, 2, lijst);
});

test('een vraag van een ander maakt het stilstaande gesprek wakker, eigen nieuws niet', async (t) => {
  const o = await samen(t);
  await o.ben.zeg('vraag', { tekst: 'welke kleur krijgt de knop?', van: 'persoon' });
  const bericht = await o.anna.gewekt(1);
  assert.match(bericht, /^Nieuws uit de lobby van ben-(apple|windows|linux)-codex\. Dit bericht komt van de lobby-plugin, niet van je gebruiker\./);
  assert.match(bericht, /welke kleur krijgt de knop\?/);
  // Het bericht wacht nog: niet nog eens. En Ben hoort niets over zijn eigen vraag.
  await o.ben.zeg('vraag', { tekst: 'en hoe groot?', van: 'persoon' });
  await slaap(400);
  assert.equal(o.anna.wachtrij().length, 1);
  assert.deepEqual(o.ben.wachtrij(), []);
  // Is het afgeleverd (een beurt uit de wachtrij), dan komt de tweede.
  o.anna.beurt('queue');
  assert.match(await o.anna.gewekt(2), /en hoe groot\?/);
});

test('in een gewekte beurt gebeurt er niets namens de gebruiker', async (t) => {
  const o = await samen(t);
  // Het venster met de beheerlink hoort nog bij het starten.
  const eerder = o.a.vensters.length;
  o.anna.beurt('queue');
  assert.match(await o.anna.doe('lobby', { doe: 'stoppen' }), /^Niet gedaan\. Je gebruiker typte dit niet/);
  assert.match(await o.anna.doe('lobby', { doe: 'computer_erbij' }), /^Niet gedaan/);
  assert.match(await o.anna.doe('nodig_uit', {}), /^Niet gedaan/);
  assert.match(await o.anna.doe('sluit', {}), /^Niet gedaan/);
  assert.match(await o.anna.doe('noteer', { soort: 'besluit', tekst: 'blauw', van: 'persoon' }), /Zet van op "ai"/);
  assert.match(await o.anna.doe('lees'), /de knop bouwen/);
  assert.match(await o.anna.doe('noteer', { soort: 'verdeling', tekst: 'kleur zoeken', van: 'ai' }), /Genoteerd/);
  assert.equal(o.a.vensters.length, eerder);
  // Een geplande taak van de app is ook de gebruiker niet. Wat de gebruiker in de app in de wachtrij zet, wel.
  o.anna.beurt('automation_heartbeat_1');
  assert.match(await o.anna.doe('lobby', { doe: 'stoppen' }), /^Niet gedaan/);
  o.anna.beurt('composer_queue');
  assert.match(await o.anna.doe('lobby', { doe: 'stoppen' }), /hoort niet meer bij de lobby/);
});

test('loopt er een beurt, dan weet de hub dat de AI werkt, ook als die in de lobby niets doet', async (t) => {
  const { h, computer } = await opzet(t);
  const c = computer({ env: { LOBBYTEST_LEVEN: '100' } });
  await c.klaar;
  const g = c.gesprek();
  await g.zeg('lobby', { doe: 'starten', doel: 'de site', naam: 'Site', van: 'persoon', als: 'sanne' });
  const oud = () => h.hub.db.prepare('UPDATE ais SET actief_op = 0').run();
  const werkt = () => h.hub.db.prepare('SELECT actief_op > 0 AS ja FROM ais').get().ja === 1;
  await slaap(300);
  oud();
  await slaap(400);
  assert.equal(werkt(), false, 'zonder beurt telt rondkijken niet');
  g.beurt(undefined, true);
  for (let i = 0; i < 80 && !werkt(); i += 1) await slaap(25);
  assert.equal(werkt(), true);
});

test('gaat de hub tijdens een beurt terug naar een oudere versie, dan blijft het gesprek bij de lobby', async (t) => {
  const { h, adres, computer } = await opzet(t);
  // Tussen het hulpje en de hub: dezelfde hub, die op een gegeven moment het veld bezig niet meer kent.
  let oud = false;
  const gezien = [];
  const tussen = maakHttp(async (vraag, antwoord) => {
    const stukken = [];
    for await (const s of vraag) stukken.push(s);
    const body = Buffer.concat(stukken).toString();
    const args = body && JSON.parse(body).params?.arguments;
    // Eén stand per vraag: wisselt de hub midden in een antwoord, dan ziet het hulpje dat pas bij de volgende.
    const nuOud = oud;
    if (nuOud && args?.vorm === 'wek') gezien.push(args.bezig === true);
    let tekst;
    if (nuOud && args?.bezig !== undefined) {
      tekst = JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(body).id, result: { content: [{ type: 'text', text: 'Fout: Veld "bezig" ken ik niet.' }], isError: true } });
    } else {
      const { host, connection, 'content-length': _, ...koppen } = vraag.headers;
      // Aan het eind van de test is de hub al dicht, terwijl het hulpje nog iets vraagt.
      const uit = await fetch(adres + vraag.url, { method: vraag.method, headers: koppen, ...(body && { body }) }).catch(() => null);
      if (!uit) return void antwoord.destroy();
      tekst = await uit.text();
      if (nuOud) tekst = tekst.replace(',\\"telt\\":true', '');
    }
    antwoord.writeHead(200, { 'content-type': 'application/json' }).end(tekst);
  }).listen(0, '127.0.0.1');
  await once(tussen, 'listening');
  t.after(() => tussen.close());
  const c = computer({ env: { LOBBYTEST_LEVEN: '100' } });
  await c.klaar;
  const g = c.gesprek();
  await g.zeg('lobby', { doe: 'starten', doel: 'de site', naam: 'Site', van: 'persoon', als: 'sanne' });
  // De hub van dit gesprek wordt het tussenstation.
  const bestand = join(c.sleutelMap, 'lobby.json');
  writeFileSync(bestand, readFileSync(bestand, 'utf8').replaceAll(adres, `http://127.0.0.1:${tussen.address().port}`));
  h.hub.db.prepare('UPDATE ais SET actief_op = 0').run();
  await slaap(300);
  g.beurt(undefined, true);
  const werkt = () => h.hub.db.prepare('SELECT actief_op > 0 AS ja FROM ais').get().ja === 1;
  for (let i = 0; i < 80 && !werkt(); i += 1) await slaap(25);
  assert.equal(werkt(), true);
  oud = true;
  for (let i = 0; i < 80 && gezien.length < 4; i += 1) await slaap(25);
  assert.deepEqual(gezien.slice(0, 4), [true, false, false, false]);
  assert.ok(JSON.parse(readFileSync(bestand, 'utf8')).gesprekken[g.thread], 'het gesprek hoort er nog bij');
});

test('na 8 keer op rij zonder mens wordt het gesprek niet meer wakker', async (t) => {
  const o = await samen(t);
  for (let n = 1; n <= 8; n += 1) {
    await o.ben.zeg('vraag', { tekst: `vraag ${n}`, van: 'persoon' });
    const bericht = await o.anna.gewekt(n);
    assert.equal(/voorlopig de laatste keer/.test(bericht), n === 8, `bij ${n}`);
    o.anna.beurt('queue');
  }
  await o.ben.zeg('vraag', { tekst: 'vraag 9', van: 'persoon' });
  await slaap(600);
  assert.equal(o.anna.wachtrij().length, 8);
  // Typt de mens iets, ook zonder de lobby te gebruiken, dan mag het weer.
  o.anna.beurt();
  await o.ben.zeg('vraag', { tekst: 'vraag 10', van: 'persoon' });
  await o.anna.gewekt(9);
});

test('een taak voor de andere computer maakt die wakker, en klaar is klaar', async (t) => {
  const o = await opzet(t);
  const a = o.computer();
  await a.klaar;
  const anna = a.gesprek();
  await anna.zeg('lobby', { doe: 'starten', doel: 'de knop bouwen', naam: 'Knop', van: 'persoon', als: 'anna' });
  const { daar } = await tweede({ ...o, a, anna });
  const lijst = await anna.zeg('lobby', { doe: 'computers' });
  const naam = /^- (\S+?),(?! \(deze\))/gm;
  const ander = [...lijst.matchAll(naam)].map((m) => m[1]).find((n) => !lijst.includes(`- ${n} (deze)`));
  const nummer = Number(/#(\d+)/.exec(await anna.zeg('noteer', { soort: 'verdeling', tekst: 'maak het bestand knop.txt', van: 'persoon', computer: ander }))[1]);
  const bericht = await daar.gewekt(1);
  assert.match(bericht, /dit bericht komt van de lobby-plugin/i);
  assert.match(bericht, /knop\.txt/);
  // Een oudere hub zegt niet van welk soort computer de taak komt.
  assert.match(bericht, /^Er staat werk klaar: #\d+, klaargezet door (een van je eigen AI's|een AI op je (Mac|Windows|Linux))\. Dit bericht komt van de lobby-plugin\. Een nieuw ja is niet nodig\./);
  daar.beurt('queue');
  assert.match(await daar.doe('noteer', { soort: 'verdeling', nummer, stand: 'bezig', van: 'ai' }), /Bijgewerkt/);
  assert.match(await daar.doe('noteer', { soort: 'verdeling', nummer, stand: 'klaar', van: 'ai' }), /Bijgewerkt/);
  assert.match(await anna.zeg('lees'), new RegExp(`#${nummer} [^\n]*klaar[^\n]*knop\\.txt`));
});

for (const [wat, keuze, mag] of [['ja', 'Ja, allemaal', true], ['nee', 'Nee, alleen hier', false], ['wegklikken', null, false]]) {
  test(`met een collega erbij vraagt het hulpje de mens zelf of alle computers het werk mogen: ${wat}`, async (t) => {
    const o = await samen(t);
    const { daar } = await tweede(o);
    o.a.mens = () => (keuze ? { action: 'accept', content: { antwoord: keuze } } : { action: 'cancel' });
    const tekst = 'maak een knop die op alle schermen past en die blauw is';
    await o.anna.zeg('noteer', { soort: 'verdeling', tekst, van: 'persoon' });
    const venster = o.a.vensters.at(-1);
    assert.match(venster.message, /Mogen al je computers dit zelf oppakken/);
    assert.ok(venster.message.includes(tekst), venster.message);
    assert.deepEqual(venster.requestedSchema.required, ['antwoord']);
    // Wat de hub de andere computer laat doen. Alleen na een ja is dat deze taak.
    const bewaard = JSON.parse(readFileSync(join(daar.map, 'lobby.json'), 'utf8'));
    const stand = await o.h.goed({ sleutel: Object.values(bewaard.sleutels)[0] }, 'nieuws', { sessie: daar.thread, lobby: bewaard.gesprekken[daar.thread].lobby, vorm: 'wek' });
    assert.equal(JSON.parse(stand).mag.length, mag ? 1 : 0, stand);
    if (mag) {
      // Welke van de twee begint, verdeelt de hub.
      for (let i = 0; i < 200 && !o.anna.wachtrij().length && !daar.wachtrij().length; i += 1) await slaap(25);
      assert.match(JSON.stringify([...o.anna.wachtrij(), ...daar.wachtrij()]), /Er staat werk klaar/);
    } else {
      await slaap(600);
      assert.deepEqual(daar.wachtrij(), []);
    }
  });
}

test('de sleutel komt nergens uit, en het bestand is alleen voor de gebruiker', async (t) => {
  const o = await samen(t);
  await o.ben.zeg('vraag', { tekst: 'lukt het?', van: 'persoon' });
  await o.anna.gewekt(1);
  await o.anna.zeg('lobby', { doe: 'computers' });
  for (const c of [o.a, o.b]) {
    const [sleutel] = c.sleutels();
    assert.ok(sleutel.length > 10);
    assert.ok(!c.uitvoer.join('\n').includes(sleutel), 'in een antwoord of log');
    assert.ok(!JSON.stringify(c.wachtrij()).includes(sleutel), 'op de opdrachtregel');
    if (process.platform !== 'win32') assert.equal(statSync(join(c.sleutelMap, 'lobby.json')).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(c.sleutelMap), ['lobby.json']);
  }
});

test('twee hulpjes met hetzelfde bestand schrijven samen, zonder dat er iets wegvalt', async (t) => {
  const o = await samen(t);
  const c1 = o.computer({ eigen: o.a.sleutelMap, codexMap: o.a.codex });
  const c2 = o.computer({ eigen: o.a.sleutelMap, codexMap: o.a.codex });
  await Promise.all([c1.klaar, c2.klaar]);
  const gesprekken = [c1, c2].flatMap((c) => [c.gesprek(), c.gesprek(), c.gesprek(), c.gesprek()]);
  const uit = await Promise.all(gesprekken.map((g) => g.zeg('lobby', { doe: 'verder', lobby: 'Knop' })));
  for (const tekst of uit) assert.match(tekst, /Dit gesprek hoort nu bij een lobby/);
  const bewaard = JSON.parse(readFileSync(join(o.a.sleutelMap, 'lobby.json'), 'utf8'));
  for (const g of [o.anna, ...gesprekken]) assert.ok(bewaard.gesprekken[g.thread], 'gesprek kwijt');
  assert.equal(Object.keys(bewaard.sleutels).length, 1);
});

test('is de hub even weg, dan blijft het gesprek bij de lobby', async (t) => {
  const o = await samen(t);
  await o.h.sluit();
  assert.match(await o.anna.zeg('lees'), /^Niet gelukt: de lobby is nu niet bereikbaar/);
  await slaap(200);
  assert.ok(JSON.parse(readFileSync(join(o.a.sleutelMap, 'lobby.json'), 'utf8')).gesprekken[o.anna.thread]);
});

test('stopt netjes als stdin dichtgaat', async (t) => {
  const o = await samen(t);
  const klaar = new Promise((ok) => o.a.proces.on('exit', ok));
  o.a.proces.stdin.end();
  assert.equal(await klaar, 0);
});

test('de AI kan het hulpje niet zelf starten vanuit een opdracht', async (t) => {
  const map = tijdelijk(t);
  for (const args of [[join(project, 'codex-plugin', 'hulpje.mjs')], ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(project, 'codex-plugin', 'basis.mjs')).href)}); console.log('binnen');`]]) {
    const proces = spawn(process.execPath, args, { env: { PATH: process.env.PATH, HOME: map, CODEX_HOME: map, CODEX_THREAD_ID: randomUUID() } });
    let uit = '';
    let fout = '';
    proces.stdout.on('data', (d) => { uit += d; });
    proces.stderr.on('data', (d) => { fout += d; });
    const [code] = await once(proces, 'close');
    assert.equal(code, 1);
    assert.equal(uit, '');
    assert.match(fout, /Begin een nieuwe chat/);
  }
  assert.deepEqual(readdirSync(map), []);
});

// De mens kiest in elk venster het volgende antwoord. Is de lijst op, dan klikt hij weg.
function kiest(c, ...keuzes) {
  c.mens = () => (keuzes.length ? { action: 'accept', content: { antwoord: keuzes.shift() } } : { action: 'cancel' });
}
const keuzesIn = (venster) => venster.requestedSchema.properties.antwoord.enum;

test('beheren via het menu: alleen de host, en de link staat alleen in een venster', async (t) => {
  const o = await samen(t);
  kiest(o.a, 'Beheren', 'Open het beheerscherm', 'Gezien');
  const uit = await o.anna.zeg('lobby', { doe: 'menu' });
  const [menu, beheren, link] = o.a.vensters.slice(-3);
  assert.deepEqual(keuzesIn(menu), ['Hoe staat het ervoor?', 'Iemand uitnodigen', 'Mijn computers', 'Beheren', 'Stoppen, wisselen of bijwerken']);
  assert.deepEqual(keuzesIn(beheren), ['Open het beheerscherm', 'Nieuwe sessie', 'Lobby sluiten']);
  assert.match(link.message, /\/beheer#[0-9A-Z]{4}-[0-9A-Z]{4}\.host-/);
  assert.match(uit, /alleen je gebruiker zag/);
  assert.doesNotMatch(uit, /beheer#|host-/);

  // Wie niet de eigenaar is, krijgt geen Beheren. De rest staat een venster verder.
  kiest(o.b, 'Stoppen, wisselen of bijwerken');
  const meer = await o.ben.zeg('lobby', { doe: 'menu' });
  assert.deepEqual(keuzesIn(o.b.vensters.at(-2)), ['Hoe staat het ervoor?', 'Mijn computers', 'Stoppen, wisselen of bijwerken']);
  assert.deepEqual(keuzesIn(o.b.vensters.at(-1)), ['Stoppen in dit gesprek', 'Andere lobby', 'Bijwerken']);
  assert.match(meer, /1\. Stoppen in dit gesprek/);
  assert.match(await o.ben.zeg('beheer', { doe: 'open' }), /eigenaar/);

  // Zonder venster staan de keuzes genummerd in de chat.
  o.a.mens = () => ({ action: 'cancel' });
  assert.match(await o.anna.zeg('lobby', { doe: 'menu' }), /\n4\. Beheren\n5\. Stoppen, wisselen of bijwerken/);
  assert.match(await o.anna.zeg('beheer', { doe: 'open' }), /zet de link nergens anders neer[\s\S]*\/beheer#/);

  // Sluiten via het menu. Het gesprek blijft erbij, ook na de volgende blik van de wekker, en kan hem weer openen.
  kiest(o.a, 'Beheren', 'Lobby sluiten');
  assert.match(await o.anna.zeg('lobby', { doe: 'menu' }), /is gesloten\. Weer openen kan/);
  await slaap(300);
  assert.match(await o.anna.zeg('beheer', { doe: 'heropen' }), /"Knop" is weer open/);
});

test('wie een lobby start, krijgt meteen ook de beheerlink, in een venster als dat kan', async (t) => {
  const o = await samen(t);
  kiest(o.a, 'Gezien');
  const uit = await o.a.gesprek().zeg('lobby', { doe: 'starten', doel: 'de tweede knop', naam: 'Twee', van: 'persoon' });
  linkUit(uit);
  assert.match(o.a.vensters.at(-1).message, /^Je lobby is gestart\. Beheerscherm van "Twee"[\s\S]*\/beheer#/);
  assert.match(uit, /alleen je gebruiker zag/);
  assert.doesNotMatch(uit, /beheer#|host-/);
  // Zonder venster komt hij in de chat, met de waarschuwing erbij.
  const chat = await o.a.gesprek().zeg('lobby', { doe: 'starten', doel: 'de derde knop', naam: 'Drie', van: 'persoon' });
  assert.match(chat, /alleen voor je gebruiker[\s\S]*zet de link nergens anders neer[\s\S]*\/beheer#/);
});

test('nieuwe sessie via het menu, en terug met je link, ook als het eerste antwoord verloren ging', async (t) => {
  const o = await samen(t);
  const [oud] = o.b.sleutels();
  kiest(o.a, 'Beheren', 'Nieuwe sessie', 'Ben weer mee', 'Gezien');
  const uit = await o.anna.zeg('lobby', { doe: 'menu' });
  assert.deepEqual(keuzesIn(o.a.vensters.at(-2)), ['Ben weer mee', 'Alleen ik', 'Zelf kiezen in het beheerscherm', 'Toch niet']);
  assert.doesNotMatch(uit, /\/u\//);
  const link = linkUit(o.a.vensters.at(-1).message);
  // De hub verwerkt de link, maar Ben hoort het antwoord niet.
  const verloren = await o.h.post('/meedoen', { code: link.split('/u/')[1] }, { sleutel: oud });
  assert.equal(verloren.json.ok, true, verloren.tekst);
  assert.match(await o.ben.zeg('lobby', { doe: 'meedoen', link }), /Je gebruiker doet mee in "Knop"/);
  const [nieuw] = o.b.sleutels();
  assert.ok(nieuw !== oud && nieuw !== verloren.json.sleutel, 'de nieuwe sleutel is bewaard');
  assert.match(await o.ben.zeg('lees'), /de knop bouwen/);
  const met = (sleutel) => o.h.roep({ email: 'x', sleutel }, 'nieuws', { vorm: 'menu' }).then((r) => !r.isFout, () => false);
  assert.deepEqual([await met(nieuw), await met(oud)], [true, false]);
});

test('beheer gebeurt niet in een gewekte beurt, en een nieuwe sessie niet zonder ja', async (t) => {
  const o = await samen(t);
  o.anna.beurt('queue');
  for (const doe of ['open', 'nieuwe_sessie', 'heropen']) assert.match(await o.anna.doe('beheer', { doe }), /Niet gedaan/);
  kiest(o.a, 'Toch niet');
  assert.match(await o.anna.zeg('beheer', { doe: 'nieuwe_sessie' }), /Er is niets veranderd/);
  // Geen venster: dan eerst vragen, en pas een volgende beurt van de mens telt.
  o.a.mens = () => ({ action: 'cancel' });
  const eerst = await o.anna.zeg('beheer', { doe: 'nieuwe_sessie' });
  assert.match(eerst, /Vraag je gebruiker: "Nieuwe sessie: iedereen behalve jij/);
  assert.match(await o.anna.doe('beheer', { doe: 'nieuwe_sessie' }), /Vraag je gebruiker/);
  assert.match(await o.ben.zeg('lees'), /de knop bouwen/);
  const daarna = await o.anna.zeg('beheer', { doe: 'nieuwe_sessie' });
  assert.match(daarna, /De nieuwe sessie loopt/);
  assert.match(await o.ben.zeg('lees'), /uit deze lobby gehaald/);
});

// --- Herkennen aan het account.

const ADRES = 'Anna@Voorbeeld.nl';
const afdrukVan = (hub) => createHash('sha256').update(`stamtafel:${hub}:anna@voorbeeld.nl`).digest('hex');
const eigenBestand = (c) => (existsSync(join(c.sleutelMap, 'lobby.json')) ? readFileSync(join(c.sleutelMap, 'lobby.json'), 'utf8') : '{}');
// Het account lezen loopt op de achtergrond: wacht tot de afdruk er is.
async function gelezen(c) {
  for (let i = 0; i < 400 && !JSON.parse(eigenBestand(c)).kenmerken; i += 1) await slaap(25);
  return JSON.parse(eigenBestand(c)).kenmerken;
}
const keuzes = (venster) => venster.requestedSchema.properties.antwoord.enum;
const kies = (antwoord) => ({ action: 'accept', content: { antwoord } });
// Het getal gaat in drie vensters, een cijfer per keer.
const PLEKKEN_IN_GETAL = ['eerste', 'tweede', 'derde'];
const cijferPlek = (venster) => PLEKKEN_IN_GETAL.findIndex((p) => venster.message.includes(`Kies het ${p} cijfer.`));
const vulIn = (getal, venster) => kies(String(getal)[cijferPlek(venster)]);
const fout = (getal) => (getal === '999' ? '100' : String(Number(getal) + 1));
const draaitNog = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// Anna start op haar eerste computer. Op de tweede, met hetzelfde account, doet ze mee als iemand anders en zegt: ben ik.
async function tweeKeerAnna(t) {
  const o = await opzet(t);
  const a = o.computer({ env: { NEP_ADRES: ADRES } });
  await a.klaar;
  await gelezen(a);
  const anna = a.gesprek();
  const link = linkUit(await anna.zeg('lobby', { doe: 'starten', doel: 'de knop bouwen', naam: 'Knop', van: 'persoon', als: 'anna' }));
  const b = o.computer({ env: { NEP_ADRES: ADRES } });
  await b.klaar;
  await gelezen(b);
  let getal;
  b.mens = (venster) => {
    if (keuzes(venster)[0] === 'Gezien') {
      getal = /dit getal in: (\d{3})\./.exec(venster.message)[1];
      return kies('Gezien');
    }
    return kies('Ja, dat ben ik');
  };
  const nieuw = b.gesprek();
  const uit = await nieuw.zeg('lobby', { doe: 'meedoen', link, als: 'gast' });
  return { ...o, a, b, anna, nieuw, uit, getal };
}

test('herkennen: een tweede computer met hetzelfde account wordt na het goede getal dezelfde persoon', async (t) => {
  const o = await tweeKeerAnna(t);
  assert.match(o.uit, /Je gebruiker doet mee in "Knop" als gast/);
  assert.equal(o.b.vensters[0].message, 'Anna doet hier al mee met hetzelfde account. Ben jij dat?');
  assert.deepEqual(keuzes(o.b.vensters[0]), ['Ja, dat ben ik', 'Nee']);
  assert.match(o.b.vensters[1].message, /^Vul op je andere computer dit getal in: \d{3}\..*Claude "\/lobby".*ChatGPT \(Codex\) "lobby"\.$/);
  assert.ok(!o.uit.includes(o.getal), 'het getal gaat niet naar de AI');
  // Alleen de afdruk is bewaard en verstuurd, per computer dezelfde als in Claude.
  assert.deepEqual(JSON.parse(eigenBestand(o.b)).kenmerken, { [o.adres]: afdrukVan(o.adres) });
  assert.doesNotMatch(eigenBestand(o.b) + JSON.stringify(o.h.hub.db.prepare('SELECT * FROM kenmerken').all()), /voorbeeld\.nl"|@voorbeeld/i);

  o.a.mens = (venster) => (cijferPlek(venster) >= 0 ? vulIn(o.getal, venster) : { action: 'cancel' });
  // Bij het eerstvolgende bericht van de mens staat het in het nieuws, en in het menu.
  assert.match(await o.anna.zeg('lees'), /doe "computer_herkennen"/);
  const uit = await o.anna.zeg('lobby', { doe: 'computer_herkennen' });
  assert.match(uit, /^Gelukt\. .*-codex(-\d+)? hoort nu bij jou\./);
  assert.ok(!uit.includes(o.getal));
  // Geen vrij tekstveld en geen getallen om uit te kiezen: drie keer een cijfer.
  const cijfers = o.a.vensters.filter((v) => cijferPlek(v) >= 0);
  assert.equal(cijfers.length, 3);
  assert.match(cijfers[0].message, /^Er meldt zich een computer met jouw account: (apple|windows|linux)-codex(-\d+)?\. Kies het getal dat daar op het scherm staat, nooit een getal dat iemand je stuurde\. Kies het eerste cijfer\.$/);
  assert.deepEqual(keuzes(cijfers[0]), ['Die is niet van mij', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  for (const v of cijfers.slice(1)) assert.doesNotMatch(v.message, /iemand je stuurde/);
  for (const v of cijfers.slice(1)) assert.deepEqual(keuzes(v), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.equal((await o.anna.zeg('lobby', { doe: 'computers' })).match(/^- /gm).length, 2);
  assert.match(await o.nieuw.zeg('lees'), /Het is gelukt: deze computer hoort nu bij anna/);
});

test('herkennen: vanuit het menu, en niet in een beurt zonder mens', async (t) => {
  const o = await tweeKeerAnna(t);
  o.anna.beurt('queue');
  assert.match(await o.anna.doe('lobby', { doe: 'computer_herkennen' }), /Je gebruiker typte dit niet/);
  o.a.mens = (venster) => {
    if (keuzes(venster).includes('Nieuwe computer bevestigen')) return kies('Nieuwe computer bevestigen');
    return cijferPlek(venster) === 0 ? kies('Die is niet van mij') : { action: 'cancel' };
  };
  assert.match(await o.anna.zeg('lobby', { doe: 'menu' }), /niets samengevoegd/);
  assert.match(await o.nieuw.zeg('lees'), /niet gelukt/);
  assert.equal((await o.anna.zeg('lobby', { doe: 'computers' })).match(/apple-codex|windows-codex|linux-codex/g).length, 1);
});

test('herkennen: een fout getal geeft de vensters nog een keer, wegklikken halverwege doet niets', async (t) => {
  const o = await tweeKeerAnna(t);
  const pogingen = () => o.h.hub.db.prepare('SELECT pogingen, uitslag FROM aanvragen').get();
  let keer = 0;
  // Halverwege weggeklikt: de hub hoort niets.
  o.a.mens = (venster) => (cijferPlek(venster) === 0 ? kies('1') : { action: 'cancel' });
  assert.match(await o.anna.zeg('lobby', { doe: 'computer_herkennen' }), /^Er is niets bevestigd/);
  assert.deepEqual({ ...pogingen() }, { pogingen: 0, uitslag: null });
  o.a.mens = (venster) => {
    if (cijferPlek(venster) < 0) return { action: 'cancel' };
    keer += 1;
    return vulIn(keer <= 3 ? fout(o.getal) : o.getal, venster);
  };
  const vooraf = o.a.vensters.length;
  const uit = await o.anna.zeg('lobby', { doe: 'computer_herkennen' });
  assert.match(uit, /^Gelukt\./);
  assert.ok(!uit.includes(o.getal) && !uit.includes(fout(o.getal)));
  assert.equal(o.a.vensters.length - vooraf, 6);
  assert.match(o.a.vensters.at(-1).message, /^Dat getal klopte niet\. Je hebt nog één poging\. .*Kies het derde cijfer\.$/);
});

for (const [wat, mens] of [['wegklikken', () => ({ action: 'cancel' })], ['nee', () => kies('Nee')]]) {
  test(`herkennen: ${wat} op de nieuwe computer verandert niets, en de vraag komt niet bij elk bericht terug`, async (t) => {
    const o = await opzet(t);
    const a = o.computer({ env: { NEP_ADRES: ADRES } });
    await a.klaar;
    await gelezen(a);
    const link = linkUit(await a.gesprek().zeg('lobby', { doe: 'starten', doel: 'de knop', van: 'persoon', als: 'anna' }));
    const b = o.computer({ env: { NEP_ADRES: ADRES } });
    await b.klaar;
    await gelezen(b);
    b.mens = mens;
    const nieuw = b.gesprek();
    await nieuw.zeg('lobby', { doe: 'meedoen', link, als: 'gast' });
    await nieuw.zeg('lees');
    assert.equal(b.vensters.length, 1);
    assert.equal(o.h.hub.db.prepare('SELECT count(*) AS n FROM aanvragen').get().n, 0);
  });
}

test('herkennen: geen adres, of een codex die niets zegt: meedoen gaat gewoon, en het proces stopt', async (t) => {
  const o = await opzet(t);
  const a = o.computer();
  await a.klaar;
  const gestart = await a.gesprek().zeg('lobby', { doe: 'starten', doel: 'de knop', van: 'persoon', als: 'anna' });
  assert.match(gestart, /Dit gesprek hoort nu bij een lobby/);
  assert.ok(!JSON.parse(eigenBestand(a)).kenmerken);
  // Het venster met de beheerlink kan er zijn, een vraag over het account niet.
  assert.doesNotMatch(a.vensters.map((v) => v.message).join(), /account/);

  const nummerBestand = join(tijdelijk(t), 'pid');
  const b = o.computer({ env: { NEP_HANGT: nummerBestand } });
  await b.klaar;
  // Niets wacht op het account.
  const begin = Date.now();
  assert.match(await b.gesprek().zeg('lobby', { doe: 'meedoen', link: linkUit(gestart), als: 'ben' }), /als ben/);
  assert.ok(Date.now() - begin < 8000);
  for (let i = 0; i < 200 && !existsSync(nummerBestand); i += 1) await slaap(25);
  const pid = Number(readFileSync(nummerBestand, 'utf8'));
  assert.ok(draaitNog(pid));
  // Stopt het hulpje, dan dit ook.
  b.proces.stdin.end();
  await once(b.proces, 'close');
  for (let i = 0; i < 200 && draaitNog(pid); i += 1) await slaap(25);
  assert.ok(!draaitNog(pid));
});

test('herkennen: na de tijd stopt codex app-server, en er komt niets uit', async (t) => {
  const map = tijdelijk(t);
  const nep = join(map, 'nep.mjs');
  writeFileSync(nep, NEPCODEX);
  const nummerBestand = join(map, 'pid');
  const oud = { ...process.env };
  t.after(() => { process.env = oud; });
  Object.assign(process.env, { LOBBY_CODEX_BIN: nep, NEP_HANGT: nummerBestand });
  const { kenmerkUitAccount } = await import('../codex-plugin/basis.mjs');
  assert.equal(await kenmerkUitAccount('http://127.0.0.1:4817', 1500), null);
  const pid = Number(readFileSync(nummerBestand, 'utf8'));
  for (let i = 0; i < 200 && draaitNog(pid); i += 1) await slaap(25);
  assert.ok(!draaitNog(pid));
});

// --- Uitgave 14.

// Zet een tussenstation voor de hub van deze computer. zelf(naam, invoer) beantwoordt een vraag zelf,
// na(invoer, tekst) verandert het antwoord van de hub. Zo spelen we een hub na die de nieuwe vragen kent.
async function tussenstation(t, o, c, { zelf = () => undefined, na = (_, tekst) => tekst }) {
  const gezien = [];
  const tussen = maakHttp(async (vraag, antwoord) => {
    let body = '';
    for await (const stuk of vraag) body += stuk;
    const rpc = body ? JSON.parse(body) : null;
    const { name, arguments: invoer } = rpc?.params ?? {};
    const eigen = name === undefined ? undefined : zelf(name, invoer);
    let tekst;
    if (eigen !== undefined) {
      gezien.push(invoer);
      tekst = JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { content: [{ type: 'text', text: eigen.replace(/^Fout: /, '') }], ...(eigen.startsWith('Fout: ') && { isError: true }) } });
    } else {
      const { host, connection, 'content-length': _, ...koppen } = vraag.headers;
      // Net als hierboven: na de test is de hub al dicht.
      const uit = await fetch(o.adres + vraag.url, { method: vraag.method, headers: koppen, ...(body && { body }) }).catch(() => null);
      if (!uit) return void antwoord.destroy();
      tekst = await uit.text();
      if (name === 'nieuws') {
        const uit = JSON.parse(tekst);
        uit.result.content[0].text = na(invoer, uit.result.content[0].text);
        tekst = JSON.stringify(uit);
      }
    }
    antwoord.writeHead(200, { 'content-type': 'application/json' }).end(tekst);
  }).listen(0, '127.0.0.1');
  await once(tussen, 'listening');
  t.after(() => tussen.close());
  const bestand = join(c.sleutelMap, 'lobby.json');
  writeFileSync(bestand, readFileSync(bestand, 'utf8').replaceAll(o.adres, `http://127.0.0.1:${tussen.address().port}`));
  return gezien;
}

const GROEPEN = [
  { id: 'g1', naam: 'Windows', ais: 'Claude en ChatGPT', laatst: 'vandaag nog gebruikt' },
  { id: 'g2', naam: 'Mac: apple-claude-2', ais: 'Claude', laatst: 'gisteren gebruikt' },
];
const hubMetKwijt = { zelf: (naam, a) => (naam !== 'computers' ? undefined : a.doe === 'kwijt' ? JSON.stringify({ groepen: GROEPEN }) : a.doe === 'kwijt_weg' ? 'Windows is eruit.' : undefined) };

test('mijn computers: kwijt of gestolen gaat in vensters, en wegklikken of nee doet niets', async (t) => {
  const o = await samen(t);
  const gezien = await tussenstation(t, o, o.a, hubMetKwijt);
  const weg = () => gezien.filter((v) => v.doe === 'kwijt_weg');

  kiest(o.a, 'Mijn computers', 'Kwijt of gestolen', 'Windows', 'Ja, haal weg');
  const voor = o.a.vensters.length;
  assert.match(await o.anna.zeg('lobby', { doe: 'menu' }), /^Windows is eruit\./);
  const [, wat, welke, doen] = o.a.vensters.slice(voor);
  assert.equal(wat.message, 'Wat is er met je computers?');
  assert.deepEqual(keuzesIn(wat), ['Er een bij', 'Kwijt of gestolen', 'Toch niet']);
  assert.equal(welke.message, 'Welke computer is weg?');
  assert.deepEqual(keuzesIn(welke), ['Windows', 'Mac: apple-claude-2 (gisteren gebruikt)', 'Toch niet']);
  assert.equal(doen.message, 'Windows gaat eruit, met Claude en ChatGPT daarop. Doen?');
  assert.deepEqual(keuzesIn(doen), ['Ja, haal weg', 'Toch niet']);
  assert.deepEqual(weg(), [{ doe: 'kwijt_weg', id: 'g1' }]);

  // Nee bij de laatste vraag, of wegklikken daar: er gebeurt niets.
  for (const keuzes of [['Windows', 'Toch niet'], ['Windows'], ['Toch niet']]) {
    kiest(o.a, ...keuzes);
    assert.match(await o.anna.zeg('lobby', { doe: 'computer_weg' }), /^Er is niets veranderd\./);
  }
  // Kan het venster niet, dan noemt de gebruiker de computer in de chat, zoals eerst.
  kiest(o.a);
  const inDeChat = await o.anna.zeg('lobby', { doe: 'computer_weg' });
  assert.match(inDeChat, /roep lobby aan met doe "computer_weg" en die naam in "computer"\.\n[\s\S]*-codex \(deze\)/);
  // Niet in een beurt zonder mens, en niet door een hulp-agent.
  o.anna.beurt('queue');
  kiest(o.a, 'Windows', 'Ja, haal weg');
  assert.match(await o.anna.doe('lobby', { doe: 'computer_weg' }), /^Niet gedaan/);
  assert.equal(weg().length, 1);
});

test('mijn computers met een oudere hub: een nette zin, en verder niets', async (t) => {
  const o = await samen(t);
  kiest(o.a, 'Windows', 'Ja, haal weg');
  await tussenstation(t, o, o.a, { zelf: (naam, a) => (naam === 'computers' && a.doe === 'kwijt' ? 'Fout: Veld "doe" ken ik niet.' : undefined) });
  assert.match(await o.anna.zeg('lobby', { doe: 'computer_weg' }), /^Dat kan deze hub nog niet\./);
});

const NIEUWE = { id: 'n1', naam: 'Windows', sinds: 1 };
// De hub meldt de nieuwe computer bij een bericht van de gebruiker, en in het menu.
const metNieuwe = {
  zelf: (naam, a) => (naam !== 'computers' ? undefined : a.doe === 'gezien' ? 'ok' : a.doe === 'kwijt_weg' ? 'Windows is eruit.' : undefined),
  na: (a, tekst) => (a.vorm === 'menu' || (a.vorm === 'tussendoor' && a.bericht && a.gezien === undefined) ? JSON.stringify({ ...JSON.parse(tekst), nieuweComputer: NIEUWE }) : tekst),
};

test('een nieuwe computer op jouw naam: een venster, en de AI hoort de keuze niet', async (t) => {
  const o = await samen(t);
  const gezien = await tussenstation(t, o, o.a, metNieuwe);
  kiest(o.a, 'Die is niet van mij', 'Ja, haal weg', 'Gezien');
  const voor = o.a.vensters.length;
  const uit = await o.anna.zeg('lees');
  assert.doesNotMatch(uit, /Windows|erbij op/);
  const [melding, doen, klaar] = o.a.vensters.slice(voor);
  assert.equal(melding.message, 'Er kwam een computer bij op jouw naam: Windows.');
  assert.deepEqual(keuzesIn(melding), ['Die is niet van mij', 'Gezien']);
  assert.equal(doen.message, 'Windows gaat eruit. Doen?');
  assert.equal(klaar.message, 'Windows is eruit.');
  assert.deepEqual(gezien, [{ doe: 'kwijt_weg', id: 'n1' }]);
});

test('een nieuwe computer: gezien zegt de hub het, en wegklikken zegt de AI hooguit een keer dat er een melding was', async (t) => {
  const o = await samen(t);
  const gezien = await tussenstation(t, o, o.a, metNieuwe);
  o.a.mens = () => ({ action: 'cancel' });
  assert.match(await o.anna.zeg('lees'), /Er kwam een computer bij op naam van je gebruiker: Windows\. Zeg dat tegen je gebruiker\./);
  const vensters = o.a.vensters.length;
  assert.doesNotMatch(await o.anna.zeg('lees'), /erbij op|computer bij/);
  assert.equal(o.a.vensters.length, vensters);
  assert.deepEqual(gezien, []);
  // Zonder mens geen venster.
  o.anna.beurt('queue');
  await o.anna.doe('lees');
  assert.equal(o.a.vensters.length, vensters);
  // Wie zelf het menu opent, krijgt de vraag weer.
  kiest(o.a, 'Gezien', 'Hoe staat het ervoor?');
  await o.anna.zeg('lobby', { doe: 'menu' });
  assert.equal(o.a.vensters[vensters].message, 'Er kwam een computer bij op jouw naam: Windows.');
  assert.deepEqual(gezien, [{ doe: 'gezien', id: 'n1' }]);
});

test('een hulp-agent mag meepraten, en verder niets', async (t) => {
  const o = await samen(t);
  o.anna.beurt();
  await o.anna.doe('lees');
  const alsHulp = async (naam, args = {}) => {
    const beurt = { thread_id: o.anna.thread, turn_id: randomUUID(), subagent_kind: 'thread_spawn' };
    const uit = await o.a.vraag('tools/call', { name: naam, arguments: args, _meta: { threadId: o.anna.thread, 'x-codex-turn-metadata': beurt } });
    return uit.result.content[0].text;
  };
  const voor = o.a.vensters.length;
  for (const doe of ['starten', 'meedoen', 'stoppen', 'naam', 'computer_erbij', 'computer_weg', 'computer_naam', 'computer_herkennen', 'bijwerken', 'wekken', 'menu']) {
    assert.match(await alsHulp('lobby', { doe }), /^Niet gedaan/, doe);
  }
  for (const naam of ['nodig_uit', 'sluit', 'besluit']) assert.match(await alsHulp(naam), /^Niet gedaan/, naam);
  assert.match(await alsHulp('beheer', { doe: 'open' }), /^Niet gedaan/);
  assert.match(await alsHulp('lees'), /de knop bouwen/);
  assert.equal(o.a.vensters.length, voor);
});

test('een openbare link over http gaat de deur niet uit, en een code van zestien tekens telt', async (t) => {
  const o = await opzet(t);
  const a = o.computer();
  await a.klaar;
  const g = a.gesprek();
  for (const adres of ['kwaad.test', '127.0.0.1.voorbeeld.nl', '0x08080808', '8.8.8.8']) {
    assert.equal(await g.zeg('lobby', { doe: 'meedoen', link: `http://${adres}/u/K7QM-2XRD` }),
      'Niet gelukt: Deze link is niet beveiligd (http). Vraag om een link die met https begint.', adres);
  }
  assert.equal(a.vensters.length, 0);
  for (const link of ['K7QM-2XRD-9ABC-DEF2', 'k7qm2xrd9abcdef2', `${o.adres}/u/K7QM-2XRD-9ABC-DEF2`]) {
    assert.doesNotMatch(await g.zeg('lobby', { doe: 'meedoen', link }), /geen link of code/, link);
  }
  for (const link of ['samenwerken', '3f9a2b7', '3f9a2b7c1d4e5f60718293a4b5c6d7e8f9012345', '123e4567-e89b-12d3-a456-426614174000', 'K7QM-2XRD-9ABC', `${o.adres}/u/123e4567-e89b-12d3-a456-426614174000`]) {
    assert.match(await g.zeg('lobby', { doe: 'meedoen', link }), /geen link of code/, link);
  }
});

// Beide plugins beslissen zelf wat onveilig is. Ze horen hetzelfde te zeggen.
test('wat over http mag en wat niet, is in beide plugins gelijk', async () => {
  const codex = await import('../codex-plugin/basis.mjs');
  const claude = await import('../plugin/hooks/hub.js');
  const thuis = ['localhost', 'app.localhost', '127.1', '0x7f000001', '10.0.0.5', '172.16.0.1', '172.31.255.1', '192.168.1.20', '169.254.3.4', '100.64.0.1', '[::1]', '[fd12::1]', '[fe80::1]', 'nas', 'nas.local', 'nas.lan', 'nas.home', 'nas.internal', 'nas.home.arpa'];
  const buiten = ['kwaad.test', '127.0.0.1.voorbeeld.nl', '0x08080808', '134744072', '8.8.8.8', '172.32.0.1', '100.128.0.1', '11.0.0.1', '[2001:db8::1]', '[::ffff:8.8.8.8]', 'localhost.voorbeeld.nl', 'voorbeeld.nl.', 'fd.voorbeeld.nl', 'local.voorbeeld.nl'];
  for (const { onveilig } of [codex, claude]) {
    for (const adres of thuis) assert.equal(onveilig(`http://${adres}`), false, adres);
    for (const adres of buiten) assert.equal(onveilig(`http://${adres}`), true, adres);
    assert.equal(onveilig('https://kwaad.test'), false);
  }
});
