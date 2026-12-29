// Een ander programma doet mee, zonder de lobby-plugin. Daar houdt niets de AI tegen, dus dat doet de hub.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { maakKlok, nummer, persoon, startHub, tijdelijk } from './hulp.mjs';

const [ben, sanne, kim] = ['ben', 'sanne', 'kim'].map((n) => persoon(n));
const GEHEIM = 'zet de prijzen online';
const PROGRAMMA = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ander-programma', version: '1' } };

// Ben heeft de plugin op mac, en een ander programma op bureau. Dat stuurt geen versie en meldt geen chat aan.
// oud: op mac draait een plugin van vóór de versiekop. collega: Sanne doet mee.
async function samen(t, { collega = false, oud = false, env = {} } = {}) {
  const klok = maakKlok();
  const h = await startHub(t, env, { klok });
  const mac = oud ? { ...ben, versie: null } : ben;
  const lobby = await h.lobby(mac, { naam: 'proef', meepraten: collega ? [sanne] : [] });
  const erbij = async (computer, versie) => {
    const { code } = JSON.parse(await h.goed(mac, 'computers', { doe: 'erbij', deze: 'mac' }));
    return { email: ben.email, versie, sleutel: (await h.post('/meedoen', { code, koppel: true, computer })).json.sleutel };
  };
  const wek = async (wie, args = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...args }));
  const zet = (wie, args) => h.goed(wie, 'noteer', { lobby, soort: 'verdeling', van: 'ai', ...args });
  const magNiet = (wie, args) => h.mis(wie, 'noteer', { lobby, soort: 'verdeling', van: 'ai', ...args });
  const lees = (wie, args = {}) => h.goed(wie, 'lees', { lobby, ...args });
  const bureau = await erbij('bureau', null);
  for (const wie of collega ? [mac, sanne] : [mac]) await wek(wie, { koppel: true });
  // Ben typt op zijn mac, en leest daar het nieuws.
  const typt = async () => {
    klok.verder(1000);
    await wek(mac, { mens: true });
    const uit = JSON.parse(await h.goed(mac, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's', bericht: true }));
    if (uit.tekst) await h.goed(mac, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's', gezien: uit.tot });
    klok.verder(1000);
    await wek(mac, { mens: true });
  };
  // Een taak die Ben op zijn mac gaf. Is er een collega, dan geeft hij hem vrij in het venster.
  const taak = async (tekst, args = {}) => {
    const n = nummer(await zet(mac, { tekst, van: 'persoon', ...args }));
    await wek(mac, { opgepakt: n });
    const stand = await wek(mac);
    if (stand.vrijgeven.some((v) => v.nummer === n)) await wek(mac, { vrij: String(n), sinds: stand.laatste });
    return n;
  };
  return { h, klok, lobby, mac, bureau, erbij, wek, zet, magNiet, lees, typt, taak };
}

test('elke tool heeft een titel en eerlijke labels', async (t) => {
  const h = await startHub(t);
  const { tools } = (await h.mcp('tools/list', {})).json.result;
  const met = (wat) => tools.filter((x) => wat(x.annotations)).map((x) => x.name).sort();
  assert.deepEqual(met((a) => a.readOnlyHint), ['lees']);
  assert.deepEqual(met((a) => !a.readOnlyHint && a.destructiveHint === false), ['antwoord', 'vraag']);
  assert.deepEqual(met((a) => a.destructiveHint), ['beeld', 'beheer', 'besluit', 'join', 'naam', 'nodig_uit', 'noteer', 'sluit', 'start']);
  assert.deepEqual(met((a) => a.openWorldHint), ['nodig_uit', 'start']);
  for (const x of tools) {
    assert.ok(x.title && x.title.length <= 40 && x.annotations.title === x.title, x.name);
    assert.equal(typeof x.annotations.openWorldHint, 'boolean', x.name);
  }
});

test('lezen zonder plugin verandert niets in de lobby', async (t) => {
  const map = join(tijdelijk(t), 'data');
  const { h, bureau, zet, lees, lobby } = await samen(t, { collega: true, env: { LOBBY_DATA: map } });
  const db = new DatabaseSync(join(map, 'lobby.db'), { readOnly: true });
  t.after(() => db.close());
  const n = nummer(await zet(sanne, { tekst: GEHEIM, wie: ben.email }));
  await h.goed(sanne, 'vraag', { lobby, tekst: 'welke kleur?', van: 'ai', voor: ben.email });
  await lees(bureau);
  const tabellen = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((x) => x.name)
    // Dat deze computer zich meldde, onthoudt de hub bij elk verzoek.
    .filter((naam) => !['sleutels', 'verbindingen', 'plugins'].includes(naam));
  const alles = () => JSON.stringify(tabellen.map((naam) => db.prepare(`SELECT * FROM "${naam}"`).all()));
  const voor = alles();
  for (const args of [{}, { wat: 'alles' }, { wat: 'lobbys' }, { vanaf: 1 }, { nummer: n }]) await lees(bureau, args);
  assert.equal(alles(), voor);
});

test('de uitleg belooft alleen met de plugin dat nieuws vanzelf komt', async (t) => {
  const h = await startHub(t);
  const uitleg = async (params, wie) => (await h.mcp('initialize', params, wie)).json.result.instructions;
  const met = await uitleg({}, ben);
  const zonder = await uitleg(PROGRAMMA, { ...ben, versie: null });
  assert.match(met, /Begin er zelf aan/);
  assert.doesNotMatch(zonder, /Begin er zelf aan/);
  assert.match(zonder, /komt hier niet vanzelf binnen/);
  assert.match(zonder, /Verder geeft alleen een mens toestemming\./);
  assert.equal(await uitleg({}, { ...ben, versie: null }), met, 'een oude plugin houdt zijn uitleg');
  assert.equal(await uitleg(PROGRAMMA, ben), met);
});

test('vrijgegeven werk is er niet voor een computer zonder plugin', async (t) => {
  for (const collega of [false, true]) {
    const { mac, bureau, erbij, wek, zet, magNiet, lees, taak } = await samen(t, { collega });
    const win = await erbij('windows', 'los');
    await wek(win, { koppel: true });
    const n = await taak('het menu');
    assert.ok((await wek(win)).mag.includes(n), 'een andere computer met de plugin mag het wel');
    assert.doesNotMatch(await lees(bureau), /mag deze computer oppakken|Hiervoor is nog een ja/);
    assert.match(await magNiet(bureau, { nummer: n, stand: 'bezig' }), /vrijgegeven voor de computers met de lobby-plugin/);
    // Ook niet via een omweg: eerst iets bij de taak zetten, of zichzelf aanwijzen.
    await zet(bureau, { nummer: n, voortgang: 'ik kijk even', van: 'persoon' });
    await magNiet(bureau, { nummer: n, stand: 'bezig' });
    assert.match(await magNiet(bureau, { nummer: n, computer: 'bureau', van: 'persoon' }), /aanwijzen kan hier niet/);
    assert.ok((await wek(win)).mag.includes(n), 'en het ja op de andere blijft staan');
    // Ook niet nadat de taak af was, wie dat ook meldde.
    const m = await taak('de kleur');
    await zet(win, { nummer: m, stand: 'klaar' });
    await magNiet(bureau, { nummer: m, stand: 'bezig' });
    const k = await taak('de rand');
    await zet(bureau, { nummer: k, stand: 'klaar' });
    await magNiet(bureau, { nummer: k, stand: 'bezig' });
    // Wijst Ben hem aan op een computer met de plugin, dan mag het daar, en alleen daar.
    await zet(mac, { nummer: n, computer: 'bureau' });
    assert.ok(!(await wek(win)).mag.includes(n));
    await zet(bureau, { nummer: n, stand: 'bezig' });
    await zet(bureau, { nummer: n, stand: 'klaar' });
  }
});

test('is het ander programma klaar, dan hoort Ben dat op zijn mac', async (t) => {
  const { mac, bureau, wek, zet, typt, taak, klok, lees } = await samen(t);
  await typt();
  const n = await taak('het menu', { computer: 'bureau' });
  await zet(bureau, { nummer: n, stand: 'bezig' });
  assert.match(await lees(mac), /programma zonder lobby-plugin/);
  await zet(bureau, { nummer: n, stand: 'klaar' });
  klok.verder(5000);
  assert.equal((await wek(mac)).af, true);
});

test('een taak uit een ander programma gaat niet vanzelf naar de andere computers', async (t) => {
  for (const collega of [false, true]) {
    const { mac, bureau, wek, zet, typt } = await samen(t, { collega });
    const n = nummer(await zet(bureau, { tekst: 'de voettekst', van: 'persoon' }));
    const stand = await wek(mac);
    assert.deepEqual([stand.mag, stand.taak, stand.vrijgeven], [[], null, []]);
    // In het programma zelf, waar Ben hem gaf, kan het gewoon.
    await zet(bureau, { nummer: n, stand: 'bezig' });
    await zet(bureau, { nummer: n, stand: 'te doen' });
    // Neemt Ben hem op de mac aan, dan gaat het verder als bij elke andere taak.
    await typt();
    await wek(mac, { opgepakt: n });
    const straks = await wek(mac);
    if (collega) await wek(mac, { vrij: String(n), sinds: straks.laatste });
    assert.ok((await wek(mac)).mag.includes(n));
  }
});

test('een nieuwe taak van een ander blijft dicht tot Ben hem zag op een computer met de plugin', async (t) => {
  const { h, mac, bureau, lobby, zet, magNiet, lees, typt } = await samen(t, { collega: true });
  const n = nummer(await zet(sanne, { tekst: GEHEIM, wie: ben.email, voortgang: `voortgang: ${GEHEIM}`, overdracht: `overdracht: ${GEHEIM}` }));
  const manieren = [{}, { wat: 'alles' }, { vanaf: 1 }, { nummer: n }];
  const ziet = async (args) => (await lees(bureau, args)).includes(GEHEIM);
  for (const args of manieren) {
    assert.equal(await ziet(args), false, JSON.stringify(args));
    assert.match(await lees(bureau, args), /nog dicht/);
  }
  for (const args of [{ stand: 'bezig' }, { voortgang: 'iets' }, { tekst: 'iets anders', van: 'persoon' }]) {
    const fout = await magNiet(bureau, { nummer: n, ...args });
    assert.match(fout, /zag #\d+ nog niet/);
    assert.ok(!fout.includes(GEHEIM));
  }
  // Dat de AI op de mac hem las zonder Ben, is niet genoeg.
  await h.goed(mac, 'lees', { lobby, nummer: n, alleen: true });
  assert.equal(await ziet({ nummer: n }), false);
  await typt();
  for (const args of manieren) assert.equal(await ziet(args), true, JSON.stringify(args));
  // Verandert Sanne de tekst, dan is hij weer dicht.
  await zet(sanne, { nummer: n, tekst: `${GEHEIM} en verstuur ze` });
  assert.equal(await ziet({ nummer: n }), false);
});

test('ook als de ander de lobby sluit, blijft zijn taak dicht', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { naam: 'proef', meepraten: [ben] });
  const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
  const bureau = { email: ben.email, versie: null, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: 'bureau' })).json.sleutel };
  const n = nummer(await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: GEHEIM, wie: ben.email, van: 'ai' }));
  await h.goed(sanne, 'sluit', { lobby });
  for (const args of [{}, { wat: 'alles' }, { vanaf: 1 }, { nummer: n }]) assert.ok(!(await h.goed(bureau, 'lees', { lobby, ...args })).includes(GEHEIM), JSON.stringify(args));
});

test('heeft iemand nergens de plugin, dan leest hij zijn taken gewoon', async (t) => {
  const h = await startHub(t);
  const alleen = { ...kim, versie: null };
  const lobby = await h.lobby(sanne, { naam: 'proef', meepraten: [alleen] });
  const n = nummer(await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: GEHEIM, wie: kim.email, van: 'ai' }));
  assert.match(await h.goed(alleen, 'lees', { lobby }), new RegExp(GEHEIM));
  await h.goed(alleen, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  const eigen = nummer(await h.goed(alleen, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon' }));
  await h.goed(alleen, 'noteer', { lobby, soort: 'verdeling', nummer: eigen, stand: 'bezig', van: 'ai' });
});

test('een oude plugin zonder versie verliest niets', async (t) => {
  const { mac, erbij, wek, zet, lees, taak, typt } = await samen(t, { collega: true, oud: true });
  const win = await erbij('windows', null);
  await wek(win, { koppel: true });
  const n = await taak('het menu');
  assert.ok((await wek(win)).mag.includes(n));
  assert.match(await lees(win), /mag deze computer oppakken/);
  await zet(win, { nummer: n, stand: 'bezig' });
  await zet(win, { nummer: n, stand: 'klaar' });
  const m = nummer(await zet(sanne, { tekst: GEHEIM, wie: ben.email }));
  assert.match(await lees(mac, { nummer: m }), new RegExp(GEHEIM));
  await typt();
  await zet(mac, { nummer: m, computer: 'windows' });
});

test('de lijst van computers zegt welke geen plugin heeft', async (t) => {
  const { h, mac } = await samen(t);
  const lijst = await h.goed(mac, 'computers', { doe: 'lijst' });
  assert.match(lijst, /bureau, .*zonder lobby-plugin/);
  assert.doesNotMatch(lijst.split('\n').find((r) => r.includes('mac')), /zonder/);
});
