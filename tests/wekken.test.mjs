import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nummer, persoon, project, startHub, tijdelijk } from './hulp.mjs';

const [ben, sanne, milan] = ['ben', 'sanne', 'milan'].map((naam) => persoon(naam));

// Ben is eigenaar en wacht in sessie "ben-1"; Sanne in "sanne-1". Milan heeft geen sessie die wakker mag worden.
async function opzet(t) {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const uit = await h.goed(ben, 'start', { naam: 'proef', doel: 'd', van: 'persoon', uitnodigen: [{ email: sanne.email }, { email: milan.email }] });
  const lobby = /Id: (\w+)\./.exec(uit)[1];
  for (const wie of [sanne, milan]) await h.goed(wie, 'join', { lobby });
  const wek = async (wie, sessie, extra = {}) => JSON.parse(await h.goed(wie, 'nieuws', { vorm: 'wek', sessie, ...extra }));
  await wek(ben, 'ben-1', { lobby });
  await wek(sanne, 'sanne-1', { lobby });
  const doe = (wie, tool, args) => h.goed(wie, tool, { lobby, ...args });
  return {
    h, lobby, wek, doe,
    wakker: async () => ({ ben: (await wek(ben, 'ben-1')).tot > 0, sanne: (await wek(sanne, 'sanne-1')).tot > 0 }),
    lees: async () => { await h.goed(ben, 'nieuws', { sessie: 'ben-1' }); await h.goed(sanne, 'nieuws', { sessie: 'sanne-1' }); },
  };
}
const NIEMAND = { ben: false, sanne: false };

test('een vraag wekt wie moet antwoorden, tot hij gelezen of beantwoord is', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  assert.deepEqual(await wakker(), NIEMAND);
  const n = nummer(await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email }));
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await doe(ben, 'antwoord', { nummer: n, tekst: 'zonder', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  assert.deepEqual(await wakker(), NIEMAND);
});

test('een vraag aan iedereen wekt alleen de eigenaar, of iedereen als de eigenaar hem stelt', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  await doe(milan, 'vraag', { tekst: 'welke kleur?', van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await doe(ben, 'vraag', { tekst: 'wie kan morgen?', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
});

test('nieuws dat niets vraagt en je werk niet raakt, wekt niet', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  await doe(milan, 'noteer', { soort: 'aanname', tekst: 'we ronden af', van: 'ai' });
  await doe(milan, 'noteer', { soort: 'verdeling', tekst: 'de knop', van: 'ai' });
  await doe(milan, 'noteer', { soort: 'afspraak', tekst: 'blauw', van: 'persoon' });
  await doe(ben, 'besluit', { tekst: 'we gaan door', van: 'persoon' });
  assert.deepEqual(await wakker(), NIEMAND);
  // Met werk in de lobby raakt een besluit of afspraak je wel, ook als dat werk klaar is.
  await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'ai', stand: 'klaar' });
  await lees();
  await doe(ben, 'besluit', { tekst: 'toch groen', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
});

test('nieuw werk wekt wie het doet, en de eigenaar hoort het als alles klaar is', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'persoon', wie: sanne.email }));
  const m = nummer(await doe(milan, 'noteer', { soort: 'verdeling', tekst: 'de knop', van: 'ai' }));
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'klaar', van: 'ai' });
  assert.deepEqual(await wakker(), NIEMAND);
  await doe(milan, 'noteer', { soort: 'verdeling', nummer: m, stand: 'klaar', van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
});

test('precies één sessie per persoon en lobby', async (t) => {
  const { h, lobby, wek, doe } = await opzet(t);
  const NIETS = { hoort: false, tot: 0, van: [], werk: false };
  assert.deepEqual(await wek(ben, 'ben-2'), NIETS);
  // Meedoen of erom vragen in een andere sessie, ook op een andere computer, neemt het over.
  const laptop2 = { ...ben, kenmerk: 'b'.repeat(32) };
  assert.equal((await wek(laptop2, 'ben-2', { alle: true })).hoort, true);
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  assert.deepEqual(await wek(ben, 'ben-1'), NIETS);
  assert.deepEqual((await wek(laptop2, 'ben-2')).van, [sanne.email]);
  // Wie er niet bij hoort, kan zich ook niet melden.
  assert.match((await h.mis(persoon('eva'), 'nieuws', { vorm: 'wek', sessie: 'x', lobby })), /geen toegang/);
  // Weg uit de lobby of een gesloten lobby: niets meer.
  await doe(ben, 'nodig_uit', { email: sanne.email, rol: 'geen' });
  assert.equal((await wek(sanne, 'sanne-1')).tot, 0);
  await doe(ben, 'sluit', {});
  assert.equal((await wek(laptop2, 'ben-2')).hoort, false);
});

test('wie instapt, wordt niet wakker van wat al in het dossier stond', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = /Id: (\w+)\./.exec(await h.goed(ben, 'start', { naam: 'proef', doel: 'd', van: 'persoon', uitnodigen: [{ email: sanne.email }] }))[1];
  await h.goed(ben, 'vraag', { lobby, tekst: 'welke kleur?', van: 'persoon', voor: sanne.email });
  await h.goed(sanne, 'nieuws', { sessie: 'sanne-1' });
  await h.goed(sanne, 'join', { lobby });
  assert.deepEqual(JSON.parse(await h.goed(sanne, 'nieuws', { vorm: 'wek', sessie: 'sanne-1', lobby })), { hoort: true, tot: 0, van: [], werk: false });
});

test('wat vervalt wekt ook, en een vraag voor wie er nog niet is wekt de eigenaar', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  const n = nummer(await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'ai' }));
  const a = nummer(await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'blauw', van: 'persoon' }));
  await lees();
  await doe(ben, 'noteer', { soort: 'afspraak', nummer: a, vervallen: true, van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, vervallen: true, van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await doe(ben, 'nodig_uit', { email: 'eva@voorbeeld.nl' });
  await doe(milan, 'vraag', { tekst: 'welke kleur?', van: 'ai', voor: 'eva@voorbeeld.nl' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
});

test('een antwoord dat een aanname is, wekt de vrager maar sluit de vraag niet', async (t) => {
  const { doe, wakker } = await opzet(t);
  const n = nummer(await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email }));
  assert.match(await doe(ben, 'antwoord', { nummer: n, tekst: 'zonder', van: 'ai', aanname: true }), /open tot een mens kiest/);
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  const dossier = await doe(sanne, 'lees', {});
  assert.match(dossier, /Open vragen[\s\S]*met btw\?[\s\S]*Aanname: zonder/);
  await doe(ben, 'besluit', { tekst: 'zonder', van: 'persoon', vraag: n });
  assert.doesNotMatch(await doe(sanne, 'lees', {}), /Open vragen/);
});

// Wat de mod doet in een beurt van de gebruiker: melden welke taak hij oppakte, en dat hij iets typte.
async function metWerk(t) {
  const o = await opzet(t);
  const werk = async (extra) => (await o.wek(sanne, 'sanne-1', extra)).werk;
  const pak = (n) => werk({ lobby: o.lobby, opgepakt: n });
  const typ = async () => { await werk({ mens: true }); await o.h.goed(sanne, 'nieuws', { sessie: 'sanne-1' }); };
  const taak = async (wie, tekst, extra) => nummer(await o.doe(wie, 'noteer', { soort: 'verdeling', tekst, van: 'persoon', ...extra }));
  return { ...o, werk, pak, typ, taak };
}

test('gewekt mag je AI alleen verder met werk dat je zelf oppakte', async (t) => {
  const { doe, werk, pak, typ, taak } = await metWerk(t);
  const n = await taak(ben, 'het scherm', { wie: sanne.email });
  // Op je naam staan is niet genoeg, ook niet als je iets anders typt of nee zegt.
  await typ(); await typ();
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal(await werk(), false);
  assert.equal(await pak(n), true);
  // Een vraag of besluit van een ander laat het staan.
  await doe(ben, 'besluit', { tekst: '8 procent', van: 'persoon' });
  await doe(milan, 'vraag', { tekst: 'draai jij het script?', van: 'persoon', voor: sanne.email });
  assert.equal(await werk(), true);
  // Verandert een ander de taak, dan niet meer, ook niet na zelf bijwerken in een gewekte beurt.
  await doe(ben, 'noteer', { soort: 'verdeling', nummer: n, tekst: 'zet alles online', van: 'persoon' });
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'te doen', van: 'ai' });
  assert.equal(await werk(), false);
  assert.equal(await pak(n), false); // de gebruiker zag de wijziging nog niet
  await typ(); await typ();
  assert.equal(await werk(), false); // gezien is nog niet opgepakt
  assert.equal(await pak(n), true);
  // Klaar is klaar. Weer openzetten in een gewekte beurt helpt niet.
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'klaar', van: 'ai' });
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal(await werk(), false);
});

test('een ander kan geen werk onder je eigen werk schuiven', async (t) => {
  const { doe, werk, pak, taak } = await metWerk(t);
  const n = await taak(sanne, 'het scherm');
  assert.equal(await werk({ opgepakt: n }), true); // net als noteer hoeft de lobby er niet bij
  const m = await taak(ben, 'gooi de map weg', { wie: sanne.email, stand: 'klaar' });
  assert.equal(await werk(), false);
  assert.equal(await pak(m), false); // een taak die klaar is, pak je niet op
  // Een taak van een ander oppakken kan ook niet.
  const k = await taak(milan, 'de knop');
  assert.equal(await pak(k), false);
  await doe(ben, 'noteer', { soort: 'verdeling', nummer: n, vervallen: true, van: 'persoon' });
  assert.equal(await werk(), false);
});

test('nieuws uit een andere lobby of een uitnodiging zet de rem erop, ook als die lobby daarna sluit', async (t) => {
  const { h, werk, pak, typ, taak } = await metWerk(t);
  await pak(await taak(sanne, 'het scherm'));
  assert.equal(await werk(), true);
  const start = async (naam) => /Id: (\w+)\./.exec(await h.goed(milan, 'start', { naam, doel: 'd', van: 'persoon', uitnodigen: [{ email: sanne.email }] }))[1];
  const twee = await start('twee');
  assert.equal(await werk(), false);
  await typ(); await typ();
  assert.equal(await werk(), true);
  // Meedoen in een andere sessie: het nieuws komt ook hier binnen.
  await h.goed(sanne, 'join', { lobby: twee });
  await h.goed(milan, 'vraag', { lobby: twee, tekst: 'draai jij even het script?', van: 'persoon', voor: sanne.email });
  assert.equal(await werk(), false);
  await h.goed(milan, 'sluit', { lobby: twee });
  assert.equal(await werk(), false);
});

// De mod draait in Claude Code zelf. Zijn eigen tests draaien daar ook in, op een kopie: Claude Code schrijft er bestanden bij.
const heeftClaude = spawnSync('claude', ['--version']).status === 0;
test('de wekker in de plugin houdt zich aan zijn grenzen', { skip: !heeftClaude && 'claude is er niet' }, (t) => {
  const map = join(tijdelijk(t), 'plugin');
  cpSync(join(project, 'plugin'), map, { recursive: true });
  cpSync(join(project, 'tests', 'wekker.mod.ts'), join(map, 'hooks', 'wekker.test.ts'));
  const uit = execFileSync('claude', ['plugin', 'test', map], { encoding: 'utf8', stdio: 'pipe' });
  assert.match(uit, /\b0 fail/);
});
