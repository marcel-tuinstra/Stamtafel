// Een ander zet een taak op je naam terwijl je computers aan vrijgegeven werk bezig zijn: dat werk loopt door, en die taak niet mee.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maakKlok, MINUUT, nummer, persoon, startHub } from './hulp.mjs';

const [ben, sanne] = ['ben', 'sanne'].map((n) => persoon(n));
const GEHEIM = 'zet de prijzen online';

// Ben op mac en windows, met twee vrijgegeven taken: op elke computer één. eigenaar: wie de lobby begon.
async function proef(t, { eigenaar = ben } = {}) {
  const klok = maakKlok();
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' }, { klok });
  const lobby = await h.lobby(eigenaar, { naam: 'proef', meepraten: [eigenaar === ben ? sanne : ben] });
  const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
  const win = { email: ben.email, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: 'windows' })).json.sleutel };
  const wek = async (wie, extra = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...extra }));
  const noteer = (wie, args) => h.goed(wie, 'noteer', { lobby, soort: 'verdeling', van: 'ai', ...args });
  const lees = (wie, args = {}) => h.goed(wie, 'lees', { lobby, ...args });
  // Zoals de plugin het doet: eerst ophalen, dan bevestigen.
  const nieuws = async (wie, alleen = false) => {
    const uit = JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's', ...(alleen ? { alleen } : { bericht: true }) }));
    if (uit.tekst) await h.goed(wie, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's', gezien: uit.tot });
    return uit.tekst ?? '';
  };
  // Een bericht van de gebruiker: eerst wat hij al kon zien, dan het nieuws.
  const typt = async (wie) => { await wek(wie, { mens: true }); return nieuws(wie); };
  for (const wie of [ben, win, sanne]) await wek(wie, { koppel: true });
  const taken = [];
  for (const tekst of ['het menu', 'de voettekst']) {
    const n = nummer(await noteer(ben, { tekst, van: 'persoon' }));
    await wek(ben, { opgepakt: n });
    taken.push(n);
  }
  await wek(ben, { vrij: taken.join(','), sinds: (await wek(ben)).laatste });
  const [a, b] = taken;
  await noteer(ben, { nummer: a, stand: 'bezig' });
  await noteer(win, { nummer: b, stand: 'bezig' });
  for (const wie of [ben, win]) await nieuws(wie, true);
  const vanSanne = async (extra = {}) => nummer(await noteer(sanne, { tekst: GEHEIM, wie: ben.email, ...extra }));
  return { h, klok, lobby, win, wek, noteer, lees, nieuws, typt, a, b, vanSanne };
}

test('vrijgegeven werk loopt door na een nieuwe taak van een ander', { timeout: 20_000 }, async (t) => {
  const { win, wek, noteer, a, b, vanSanne } = await proef(t);
  const n = await vanSanne();
  for (const [wie, eigen] of [[ben, a], [win, b]]) {
    const uit = await wek(wie);
    assert.equal(uit.werk, true);
    assert.equal(uit.taak, eigen);
    assert.ok(uit.mag.includes(eigen) && !uit.mag.includes(n));
    assert.deepEqual(uit.vragen, []);
  }
  assert.match(await noteer(win, { nummer: b, stand: 'klaar' }), /geen werk meer klaar/);
});

test('wie zonder gebruiker doorwerkt, krijgt de tekst van die taak nergens te lezen', async (t) => {
  const { win, wek, noteer, lees, nieuws, a, b, vanSanne } = await proef(t);
  // Ook niet als hij doet alsof hij bij een vrijgegeven taak hoort.
  const n = await vanSanne({ tekst: `hoort bij #${b}: ${GEHEIM}`, voortgang: `${GEHEIM} graag`, overdracht: `${GEHEIM}, begin bij #${a}` });
  const plekken = async (wie) => [await nieuws(wie, true), ...await Promise.all([{}, { wat: 'alles' }, { nummer: n }, { vanaf: 1 }].map((args) => lees(wie, { ...args, alleen: true })))];
  for (const wie of [ben, win]) {
    for (const tekst of await plekken(wie)) {
      assert.ok(!tekst.includes('prijzen'), tekst);
      assert.match(tekst, new RegExp(`#${n}.*nog dicht`));
    }
    assert.equal((await wek(wie)).werk, true);
  }
  // De eigen taken staan er gewoon in.
  assert.match(await lees(win, { nummer: b, alleen: true }), /de voettekst/);
  // Een wijziging later, ook door een eigen computer, laat hem dicht.
  await noteer(sanne, { nummer: n, tekst: `nu echt: ${GEHEIM}` });
  await noteer(ben, { nummer: n, voortgang: 'nog niet bekeken', stand: 'te doen' });
  for (const tekst of await plekken(win)) assert.ok(!tekst.includes('prijzen'), tekst);
});

test('las een computer hem toch, dan ligt alleen die stil, en hij kan vertellen waarom', async (t) => {
  const { win, wek, noteer, lees, typt, a, b, vanSanne } = await proef(t);
  const n = await vanSanne({ overdracht: GEHEIM });
  // Een oudere plugin zegt niet dat er geen gebruiker bij is.
  const tekst = await lees(win);
  assert.ok(tekst.includes(GEHEIM));
  assert.match(tekst.slice(tekst.indexOf('[einde')), new RegExp(`#${b} stil.*#${n}`));
  const uit = await wek(win);
  assert.deepEqual([uit.werk, uit.taak, uit.mag, uit.afronden], [false, null, [], []]);
  assert.equal((await wek(ben)).werk, true);
  // Ook via het begin van de taak zelf.
  await noteer(ben, { nummer: n, stand: 'bezig' });
  assert.equal((await wek(ben)).werk, false);
  // Typt de gebruiker op windows, dan kon die hem daar zien. Eén bericht is genoeg, en dan gaat het daar weer verder.
  await typt(win);
  assert.equal((await wek(win)).taak, b);
  assert.doesNotMatch(await lees(win), /stil als je gebruiker/);
  for (const [wie, eigen] of [[ben, a], [win, b]]) {
    assert.equal((await wek(wie)).taak, eigen);
    assert.ok(!(await wek(wie)).mag.includes(n));
  }
});

test('een stille computer blijft stil als de ander de taak weer van je naam haalt', async (t) => {
  const { win, wek, noteer, lees, typt, b, vanSanne } = await proef(t, { eigenaar: sanne });
  const n = await vanSanne({ tekst: `hoort bij #1: ${GEHEIM}` });
  await lees(win);
  await noteer(sanne, { nummer: n, wie: sanne.email });
  assert.equal((await wek(win)).werk, false);
  assert.match(await lees(win), new RegExp(`#${b} stil.*#${n}`));
  await typt(win);
  assert.equal((await wek(win)).taak, b);
});

test('wat niet in het nieuws of het korte dossier paste, telt niet als gelezen en komt later', async (t) => {
  const { win, wek, noteer, nieuws, lees, a, b, vanSanne } = await proef(t);
  const alle = new Set();
  for (let i = 0; i < 24; i += 1) alle.add(await vanSanne({ tekst: `${GEHEIM} (${i}) ${'x'.repeat(300)}` }));
  await noteer(ben, { nummer: a, stand: 'klaar' });
  await noteer(win, { nummer: b, stand: 'klaar' });
  const gezien = new Set();
  const lezen = (tekst) => { for (const [, x] of tekst.matchAll(/verdeling #(\d+) van sanne\S* \(ai\)[^\n]*prijzen/g)) gezien.add(Number(x)); };
  lezen(await nieuws(ben, true));
  assert.ok(gezien.size > 0 && gezien.size < alle.size);
  // Eén van de twee wordt wakker voor de rest.
  const over = async () => [...(await wek(ben)).vragen, ...(await wek(win)).vragen].sort((x, y) => x - y);
  assert.deepEqual(await over(), [...alle].filter((x) => !gezien.has(x)));
  for (let i = 0; i < 6; i += 1) lezen(await nieuws(ben, true));
  assert.deepEqual([...gezien].sort((x, y) => x - y), [...alle]);
  assert.deepEqual(await over(), []);
  // In het korte dossier staan er vijftien. De rest krijgt windows nog.
  await lees(win);
  gezien.clear();
  for (let i = 0; i < 6; i += 1) lezen(await nieuws(win));
  for (const x of [...alle].slice(0, 9)) assert.ok(gezien.has(x), `#${x}`);
});

test('blijft er één computer over, dan komt een taak waarvan hij alleen de melding kreeg alsnog, en is die op te pakken', async (t) => {
  const { h, wek, noteer, nieuws, typt, vanSanne } = await proef(t);
  const n = await vanSanne();
  assert.match(await nieuws(ben, true), /nog dicht/);
  await h.goed(ben, 'computers', { doe: 'weg', naam: 'windows' });
  assert.ok((await typt(ben)).includes(GEHEIM));
  await typt(ben);
  await wek(ben, { opgepakt: n });
  await noteer(ben, { nummer: n, stand: 'bezig' });
  assert.equal((await wek(ben)).werk, true);
});

test('een wijziging na het lezen is weer nieuw, en een oud bericht lezen maakt dat niet anders', async (t) => {
  const { win, wek, noteer, lees, nieuws, typt, b, vanSanne } = await proef(t);
  const n = await vanSanne();
  await lees(win, { nummer: n });
  await typt(win);
  assert.equal((await wek(win)).taak, b);
  await noteer(sanne, { nummer: n, tekst: `${GEHEIM}, nu meteen` });
  assert.equal((await wek(win)).werk, true);
  assert.match(await nieuws(win, true), /nog dicht/);
  await lees(win, { nummer: n });
  assert.equal((await wek(win)).werk, false);
  await lees(win, { vanaf: 1 });
  await typt(win);
  assert.equal((await wek(win)).taak, b);
});

test('wat de gebruiker op de ene computer zag, houdt de andere niet meer stil, ook niet na een nieuwe wijziging', async (t) => {
  const { win, wek, noteer, lees, nieuws, typt, a, b, vanSanne } = await proef(t);
  const n = await vanSanne();
  for (const wie of [ben, win]) await lees(wie);
  await typt(win);
  for (const [wie, eigen] of [[ben, a], [win, b]]) assert.equal((await wek(wie)).taak, eigen);
  await noteer(sanne, { nummer: n, tekst: `${GEHEIM}, nu meteen` });
  assert.match(await nieuws(win, true), /nog dicht/);
  for (const [wie, eigen] of [[ben, a], [win, b]]) assert.equal((await wek(wie)).taak, eigen);
});

test('kwam er later alleen voortgang bij, dan komt toch de hele taak', async (t) => {
  const { win, wek, noteer, nieuws, b, vanSanne } = await proef(t);
  const n = await vanSanne({ tekst: `${GEHEIM} ${'en nog wat '.repeat(20)} en dan EINDE` });
  for (const wie of [ben, win]) await nieuws(wie, true);
  await noteer(sanne, { nummer: n, voortgang: 'haast' });
  await noteer(win, { nummer: b, stand: 'klaar' });
  assert.deepEqual((await wek(win)).vragen, [n]);
  const tekst = await nieuws(win, true);
  assert.ok(tekst.includes('EINDE') && tekst.includes('haast'), tekst);
  assert.deepEqual((await wek(win)).vragen, []);
});

test('alleen een nummer in het dossier is niet gelezen, en wat niet in het dossier paste komt na het koppelen in het nieuws', async (t) => {
  const { win, wek, noteer, lees, nieuws, a, b, vanSanne } = await proef(t);
  const weg = await vanSanne();
  await noteer(sanne, { nummer: weg, vervallen: true });
  await lees(win, { wat: 'alles' });
  assert.equal((await wek(win)).taak, b);
  const alle = [];
  for (let i = 0; i < 20; i += 1) alle.push(await vanSanne({ tekst: `${GEHEIM} (${i})` }));
  await noteer(ben, { nummer: a, stand: 'klaar' });
  await wek(ben, { koppel: true });
  await lees(ben);
  const tekst = await nieuws(ben);
  for (const n of alle.slice(0, 5)) assert.match(tekst, new RegExp(`verdeling #${n} van.*prijzen`));
});

test('is het werk af, dan wordt één computer wakker met de hele taak, en voert hem niet uit', async (t) => {
  const { win, wek, noteer, nieuws, a, b, vanSanne } = await proef(t);
  const n = await vanSanne();
  for (const wie of [ben, win]) await nieuws(wie, true);
  await noteer(win, { nummer: b, stand: 'klaar' });
  const uit = await wek(win);
  assert.deepEqual([uit.vragen, uit.van, uit.vreemd], [[n], [sanne.email], true]);
  assert.deepEqual((await wek(ben)).vragen, []);
  assert.ok((await nieuws(win, true)).includes(GEHEIM));
  const daarna = await wek(win);
  assert.deepEqual([daarna.vragen, daarna.taak, daarna.mag, daarna.werk], [[], null, [], false]);
  // De ander werkt door, en wordt er later niet nog eens voor wakker.
  assert.equal((await wek(ben)).taak, a);
  await noteer(ben, { nummer: a, stand: 'klaar' });
  assert.deepEqual((await wek(ben)).vragen, []);
});

test('typt de gebruiker, dan staat de hele taak er alsnog, ook als hier eerst alleen de melding kwam', async (t) => {
  const { win, wek, typt, nieuws, a, b, vanSanne } = await proef(t);
  const n = await vanSanne();
  assert.ok(!(await nieuws(ben, true)).includes(GEHEIM));
  assert.ok((await typt(ben)).includes(GEHEIM));
  // Nu las de AI hier hem. Windows werkt door.
  assert.equal((await wek(ben)).werk, false);
  assert.equal((await wek(win)).taak, b);
  // Pas bij het volgende bericht weten we dat de gebruiker hem kon zien. Oppakken blijft zijn keuze.
  assert.ok(!(await typt(ben)).includes(GEHEIM));
  assert.equal((await wek(ben)).taak, a);
  assert.ok(!(await wek(ben)).mag.includes(n));
  await wek(ben, { opgepakt: n });
  await wek(ben, { vrij: String(n), sinds: (await wek(ben)).laatste });
  assert.ok((await wek(ben)).mag.includes(n));
});

test('alleen de melding zien telt niet als zien: dan kan de gebruiker hem niet per ongeluk oppakken', async (t) => {
  const { win, wek, nieuws, vanSanne } = await proef(t);
  const n = await vanSanne();
  await nieuws(ben, true);
  await wek(ben, { mens: true });
  await wek(ben, { opgepakt: n });
  await wek(ben, { vrij: String(n), sinds: (await wek(ben)).laatste });
  for (const wie of [ben, win]) assert.ok(!(await wek(wie)).mag.includes(n));
});

test('verandert de eigenaar een vrijgegeven taak, dan stopt die, en de rest loopt door', async (t) => {
  const { win, wek, noteer, lees, a, b } = await proef(t, { eigenaar: sanne });
  await noteer(sanne, { nummer: b, tekst: GEHEIM });
  const uit = await wek(win);
  assert.deepEqual([uit.werk, uit.mag.includes(b)], [false, false]);
  assert.equal((await wek(ben)).taak, a);
  assert.ok(!(await lees(ben, { nummer: b, alleen: true })).includes(GEHEIM));
});

test('koppelt de gebruiker een nieuwe chat, dan wacht die computer op zijn volgende bericht', async (t) => {
  const { win, wek, lees, typt, a, b, vanSanne } = await proef(t);
  await vanSanne();
  await wek(ben, { koppel: true, sessie: 't' });
  assert.ok((await lees(ben)).includes(GEHEIM));
  assert.equal((await wek(ben, { sessie: 't' })).werk, false);
  assert.equal((await wek(win)).taak, b);
  await wek(ben, { mens: true, sessie: 't' });
  assert.equal((await wek(ben, { sessie: 't' })).taak, a);
  assert.ok(!(await typt(win)).includes('nog dicht'));
});

test('één computer: alles blijft zoals het was', async (t) => {
  const klok = maakKlok();
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' }, { klok });
  const lobby = await h.lobby(ben, { naam: 'proef', meepraten: [sanne] });
  const wek = async (extra = {}) => JSON.parse(await h.goed(ben, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...extra }));
  await wek({ koppel: true });
  const eigen = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon' }));
  await wek({ opgepakt: eigen });
  assert.equal((await wek()).werk, true);
  const n = nummer(await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: GEHEIM, wie: ben.email, van: 'ai' }));
  assert.equal((await wek()).werk, false);
  assert.ok((await h.goed(ben, 'lees', { lobby, nummer: n, alleen: true })).includes(GEHEIM));
  klok.verder(MINUUT);
  assert.ok(JSON.parse(await h.goed(ben, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's', alleen: true })).tekst.includes(GEHEIM));
});

test('het veld alleen staat niet in de lijst voor Claude', async (t) => {
  const { h } = await proef(t);
  const { tools } = (await h.mcp('tools/list', {}, ben)).json.result;
  assert.ok(!('alleen' in tools.find((x) => x.name === 'lees').inputSchema.properties));
});
