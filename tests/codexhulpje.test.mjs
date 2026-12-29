// Het hulpje van de plugin voor Codex, echt als los programma: via stdin, tegen een echte hub, met een nagemaakte codex
// die alleen opschrijft wat er in de wachtrij komt. Het logboek van een gesprek schrijft de test zelf.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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

const NEPCODEX = `import { appendFileSync } from 'node:fs';
appendFileSync(process.env.NEP_LOG, JSON.stringify(process.argv.slice(2)) + '\\n');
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
  function computer({ eigen, codexMap } = {}) {
    nummer += 1;
    const thuis = join(map, `thuis${nummer}`);
    const sleutelMap = eigen ?? join(thuis, 'lobby');
    const codex = codexMap ?? join(thuis, 'codex');
    mkdirSync(thuis, { recursive: true });
    const log = join(thuis, 'codex.log');
    const proces = spawn(process.execPath, [join(plugin, 'hulpje.mjs')], {
      env: { PATH: process.env.PATH, HOME: thuis, CODEX_HOME: codex, LOBBY_CODEX_MAP: sleutelMap, LOBBY_CODEX_BIN: nep, NEP_LOG: log, LOBBYTEST_KIJK: '50', LOBBYTEST_NA_TYPEN: '0' },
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
        beurt(trigger) {
          const turn = randomUUID();
          const op = Date.now();
          beurt = { thread_id: thread, turn_id: turn, turn_started_at_unix_ms: op, ...(trigger && { turn_trigger: trigger }) };
          const regel = (payload) => `${JSON.stringify({ timestamp: new Date(op).toISOString(), type: 'event_msg', payload })}\n`;
          appendFileSync(bestand, regel({ type: 'task_started', turn_id: turn, turn_attribution: { turn_id: turn, turn_trigger: trigger ?? null, parent_turn_id: null } }) + regel({ type: 'task_complete', turn_id: turn }));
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

  return { h, adres, computer };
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
  assert.deepEqual(keuzesIn(menu), ['Hoe staat het ervoor?', 'Iemand uitnodigen', 'Mijn andere computer', 'Beheren', 'Stoppen, wisselen of bijwerken']);
  assert.deepEqual(keuzesIn(beheren), ['Open het beheerscherm', 'Nieuwe sessie', 'Lobby sluiten']);
  assert.match(link.message, /\/beheer#[0-9A-Z]{4}-[0-9A-Z]{4}\.host-/);
  assert.match(uit, /alleen je gebruiker zag/);
  assert.doesNotMatch(uit, /beheer#|host-/);

  // Wie niet de eigenaar is, krijgt geen Beheren. De rest staat een venster verder.
  kiest(o.b, 'Stoppen, wisselen of bijwerken');
  const meer = await o.ben.zeg('lobby', { doe: 'menu' });
  assert.deepEqual(keuzesIn(o.b.vensters.at(-2)), ['Hoe staat het ervoor?', 'Mijn andere computer', 'Stoppen, wisselen of bijwerken']);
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
