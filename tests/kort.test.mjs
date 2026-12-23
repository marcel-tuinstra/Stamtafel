// Berichten voorop, een kort dossier, en niets dat stil wegvalt.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openOpslag } from '../src/opslag.mjs';
import { nummer, persoon, sectie, startHub, tijdelijk } from './hulp.mjs';

const [sanne, ben, milan, eva] = ['sanne', 'ben', 'milan', 'eva'].map((n) => persoon(n));

async function opzet(t) {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { meepraten: [ben, milan] });
  const doe = (wie, tool, args) => h.goed(wie, tool, { lobby, ...args });
  const mis = (wie, tool, args) => h.mis(wie, tool, { lobby, ...args });
  const nieuws = (wie, sessie = 's1') => h.goed(wie, 'nieuws', { sessie });
  return { h, lobby, doe, mis, nieuws };
}

const woorden = (n) => Array.from({ length: n }, (_, i) => `woord${i}`).join(' ');

test('nieuws zet het belangrijkste eerst: besluit, dan voor jou, dan de rest', async (t) => {
  const { doe, nieuws } = await opzet(t);
  await nieuws(ben);
  await doe(sanne, 'vraag', { tekst: 'gewoon', van: 'ai' });
  await doe(sanne, 'vraag', { tekst: 'aan ben', voor: ben.email, van: 'ai' });
  await doe(sanne, 'besluit', { tekst: 'eerste besluit', reden: 'r', van: 'persoon' });
  await doe(sanne, 'besluit', { tekst: 'tweede besluit', reden: 'r', van: 'persoon' });
  const volgorde = (await nieuws(ben)).match(/eerste besluit|tweede besluit|aan ben|gewoon/g);
  assert.deepEqual(volgorde, ['eerste besluit', 'tweede besluit', 'aan ben', 'gewoon']);
});

test('een bericht van 60 woorden komt heel aan, een langer bericht zegt dat het is ingekort', async (t) => {
  const { doe, nieuws } = await opzet(t);
  await nieuws(ben);
  const heel = woorden(60);
  assert.equal(await doe(sanne, 'vraag', { tekst: heel, van: 'ai' }), 'Vraag #2 staat open.');
  const eerste = await nieuws(ben);
  assert.ok(eerste.includes(`(ai): ${heel}`));
  assert.doesNotMatch(eerste, /ingekort/);

  const lang = woorden(200);
  assert.equal(await doe(sanne, 'vraag', { tekst: lang, van: 'ai' }),
    'Vraag #3 staat open.\nDit zijn 200 woorden, en alles is bewaard. Houd je volgende bericht op hoogstens 60 woorden.');
  const tweede = await nieuws(ben);
  assert.match(tweede, /vraag #3 van sanne@voorbeeld\.nl \(ai\) \[ingekort\]: woord0 .*…$/m);
  assert.match(tweede, /^\[ingekort\]: lees de hele tekst met lees en nummer\.$/m);
  assert.match(await doe(ben, 'lees', {}), /^\| #3 \(ai, sanne@voorbeeld\.nl\) \[ingekort\] woord0 .*…$/m);
  assert.ok((await doe(ben, 'lees', { nummer: 3 })).includes(lang));
});

test('een lang besluit houdt in het nieuws wat het raakt', async (t) => {
  const { doe, nieuws } = await opzet(t);
  const n = nummer(await doe(ben, 'vraag', { tekst: 'grens?', van: 'ai' }));
  await nieuws(ben);
  await doe(sanne, 'besluit', { tekst: woorden(150), reden: 'r', van: 'persoon', vraag: n });
  assert.match(await nieuws(ben), new RegExp(`\\[ingekort\\]: woord0 .*… \\(bij #${n}\\)$`, 'm'));
});

test('wat niet in het nieuws past, is met vanaf terug te lezen zonder gaten', async (t) => {
  const { h, lobby, doe, mis, nieuws } = await opzet(t);
  const tweede = await h.lobby(milan, { naam: 'andere', meepraten: [ben] });
  await nieuws(ben);
  for (let i = 1; i <= 30; i++) await doe(sanne, 'vraag', { tekst: `v${i}.`, van: 'ai' });
  await h.goed(milan, 'vraag', { lobby: tweede, tekst: 'elders', van: 'ai' });
  // Een uitnodiging telt niet mee in de nummering.
  await doe(sanne, 'nodig_uit', { email: eva.email });
  const tekst = await nieuws(ben);
  const [, aantal, id, vanaf] = tekst.match(/^En nog (\d+) berichten\. Lees ze met lees: lobby ([a-z2-7]{8}) vanaf (\d+)\.$/m);
  assert.equal(id, lobby);
  const gezien = new Set(tekst.match(/v\d+\./g));
  assert.equal(gezien.size + Number(aantal), 30);

  let verder = Number(vanaf);
  let rondes = 0;
  while (verder) {
    const deel = await h.goed(ben, 'lees', { lobby: id, vanaf: verder });
    assert.ok(deel.includes(`| [${verder}] vraag #`), deel);
    for (const v of deel.match(/v\d+\./g)) gezien.add(v);
    verder = Number(deel.match(/^Nog \d+ berichten?\. Verder: lees met vanaf (\d+)\.$/m)?.[1] ?? 0);
    assert.ok(++rondes < 5);
  }
  assert.equal(gezien.size, 30);
  assert.equal(await doe(ben, 'lees', { vanaf: 999 }), 'Geen berichten vanaf 999.');
  const alles = await doe(ben, 'lees', { vanaf: 1 });
  assert.match(alles, /\| \[1\] doel #1 van sanne@voorbeeld\.nl/);
  assert.doesNotMatch(alles, /eva@|elders/);
  assert.equal(await mis(ben, 'lees', { vanaf: 1, nummer: 1 }), 'Fout: Kies één van nummer, vanaf en wat.');
});

test('ook lobby\'s en uitnodigingen die niet passen worden genoemd en zijn op te vragen', async (t) => {
  const { h, nieuws } = await opzet(t);
  for (let i = 0; i < 7; i++) await h.goed(ben, 'start', { naam: `eigen ${i}.`, doel: 'x', van: 'ai' });
  for (let i = 0; i < 5; i++) {
    await h.goed(milan, 'start', { naam: `gast ${i}.`, doel: 'x', van: 'ai', uitnodigen: [{ email: ben.email }, { email: eva.email }] });
  }
  const tekst = await nieuws(ben);
  assert.equal(tekst.match(/\| Lobby "/g).length, 5);
  assert.equal(tekst.match(/\| Uitnodiging: /g).length, 3);
  assert.match(tekst, /^En nog 5 lobby's of uitnodigingen\. Lees ze met lees, wat "lobbys"\.$/m);
  const lijst = await h.goed(ben, 'lees', { wat: 'lobbys' });
  assert.equal(lijst.match(/\| Lobby "/g).length, 8);
  assert.equal(lijst.match(/\| Uitnodiging: /g).length, 5);
  // Wie alleen uitnodigingen heeft, krijgt die ook te zien.
  assert.equal((await h.goed(eva, 'lees', {})).match(/\| Uitnodiging: /g).length, 5);
  assert.equal(await h.mis(persoon('noor'), 'lees', { wat: 'lobbys' }), 'Fout: Je zit nog niet in een lobby.');
});

test('heel veel eigen werk verdringt het nieuws niet', async (t) => {
  const { h, lobby, nieuws } = await opzet(t);
  await nieuws(ben);
  for (let i = 0; i < 300; i++) await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: `taak ${i}`, van: 'ai' });
  await h.goed(sanne, 'besluit', { lobby, tekst: 'grens 36 uur', reden: 'r', van: 'persoon' });
  const tekst = await nieuws(ben, 's2');
  assert.match(tekst, /Jouw werk: #2 \[te doen\], .* en nog 290\./);
  assert.match(tekst, /grens 36 uur/);
});

test('het korte dossier noemt wat er niet bij staat', async (t) => {
  const { doe } = await opzet(t);
  await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'de API', stand: 'bezig', van: 'ai' });
  await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'het ontwerp', stand: 'klaar', van: 'ai' });
  await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'tijden in UTC', van: 'persoon' });
  await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'ai' });
  await doe(milan, 'antwoord', { nummer: 5, tekst: 'blauw', van: 'ai' });
  await doe(ben, 'noteer', { soort: 'aanname', tekst: 'tot 24 uur', van: 'ai' });
  await doe(milan, 'antwoord', { nummer: 6, tekst: 'eerste antwoord', van: 'ai' });
  await doe(milan, 'antwoord', { nummer: 6, tekst: 'tweede antwoord', van: 'ai' });
  await doe(sanne, 'besluit', { tekst: 'oud besluit', reden: 'r', van: 'persoon' });
  await doe(sanne, 'besluit', { tekst: 'nieuw besluit', reden: 'geheime reden', van: 'persoon', vervangt: 7 });
  const kort = await doe(milan, 'lees', {});
  assert.equal(kort.split('\n').slice(2, -3).join('\n'), [
    '| Jij bent milan@voorbeeld.nl.',
    `| ${kort.match(/Lobby "VER-12" \([a-z2-7]{8}\)/)[0]}, open. Eigenaar: sanne@voorbeeld.nl. Jouw rol: meepraten.`,
    '| Doel',
    '| #1 (persoon, sanne@voorbeeld.nl) Verplaatsen bouwen',
    '| Verdeling',
    '| #2 (ai, ben@voorbeeld.nl) ben@voorbeeld.nl [bezig]: de API',
    '| Klaar: #3.',
    '| Afspraken',
    '| #4 (persoon, ben@voorbeeld.nl) tijden in UTC',
    '| Open vragen',
    '| #6 (ai, ben@voorbeeld.nl) aanname: tot 24 uur',
    '|   antwoord (ai, milan@voorbeeld.nl): tweede antwoord',
    '|   nog 1, lees #6',
    '| Besluiten',
    '| #8 (persoon, sanne@voorbeeld.nl) nieuw besluit',
    '| Deelnemers: sanne@voorbeeld.nl (eigenaar), ben@voorbeeld.nl, milan@voorbeeld.nl',
  ].join('\n'));
  assert.ok(kort.includes('\nDit is het korte dossier. Niet getoond: 1 beantwoorde vraag, 1 vervallen regel. Redenen en hele teksten: lees met nummer. Alles: lees met wat "alles".\n'), kort);
  const alles = await doe(milan, 'lees', { wat: 'alles' });
  for (const deel of ['het ontwerp', 'blauw', 'eerste antwoord', 'geheime reden', '| Vervallen: #7. Lees met nummer.']) assert.ok(alles.includes(deel), deel);
});

test('een groot dossier blijft kort: de oudere nummers staan eronder, vragen voor jou gaan voor', async (t) => {
  const { doe } = await opzet(t);
  await doe(sanne, 'vraag', { tekst: 'oude vraag aan ben', voor: ben.email, van: 'ai' });
  for (let i = 0; i < 20; i++) await doe(sanne, 'vraag', { tekst: `vraag ${i}`, van: 'ai' });
  const open = async (wie) => sectie(await doe(wie, 'lees', {}), 'Open vragen').split('\n');
  const vanBen = await open(ben);
  assert.equal(vanBen.length, 16);
  assert.match(vanBen[0], /oude vraag aan ben/);
  assert.equal(vanBen[15], '| Nog 6: #3, #4, #5, #6, #7, #8.');
  assert.equal((await open(milan))[15], '| Nog 6: #2, #3, #4, #5, #6, #7.');
});

test('iedereen die meepraat kan een besluit als achterhaald melden, en het besluit verandert niet', async (t) => {
  const { h, lobby, doe, mis, nieuws } = await opzet(t);
  await doe(sanne, 'nodig_uit', { email: eva.email, rol: 'meekijken' });
  await h.goed(eva, 'join', { lobby });
  const vraag = nummer(await doe(ben, 'vraag', { tekst: 'wat kost reistijd?', van: 'ai' }));
  const n = nummer(await doe(sanne, 'besluit', { tekst: 'reistijd kost 55 euro', reden: 'dat is het tarief', van: 'persoon', vraag }));
  await nieuws(sanne);
  await nieuws(milan);
  const melding = { nummer: n, reden: 'het tarief is nu 60 euro', van: 'ai' };
  assert.equal(await mis(eva, 'twijfel', melding), 'Fout: Je kijkt mee in deze lobby. Alleen wie meepraat, kan dit.');
  assert.equal(await mis(ben, 'twijfel', { nummer: n, van: 'ai' }), 'Fout: Veld "reden" ontbreekt.');
  assert.equal(await mis(ben, 'twijfel', { ...melding, nummer: vraag }), `Fout: Nummer #${vraag} is geen besluit.`);
  assert.equal(await doe(ben, 'twijfel', melding), `Twijfel bij besluit #${n} gemeld. Het besluit blijft gelden tot de eigenaar het vervangt.`);
  assert.equal(await mis(ben, 'twijfel', melding), `Fout: Je hebt al twijfel gemeld bij besluit #${n}.`);

  const kop = `#${n} (persoon, sanne@voorbeeld.nl) [misschien achterhaald] bij #${vraag}: reistijd kost 55 euro`;
  const reden = '  twijfel (ai, ben@voorbeeld.nl): het tarief is nu 60 euro';
  // Iedereen ziet het, op elke manier van lezen.
  for (const wie of [sanne, ben, milan, eva]) {
    assert.equal(sectie(await doe(wie, 'lees', {}), 'Besluiten'), `| ${kop}\n| ${reden}`);
    for (const args of [{ wat: 'alles' }, { nummer: n }]) {
      assert.ok((await doe(wie, 'lees', args)).includes(`| ${kop}. Reden: dat is het tarief.\n| ${reden}`));
    }
    assert.ok((await doe(wie, 'lees', { nummer: vraag })).includes(`|   besluit ${kop}. Reden: dat is het tarief.\n|   ${reden}`));
  }
  assert.ok((await nieuws(sanne)).includes(`twijfel bij besluit #${n} van ben@voorbeeld.nl (ai), voor jou: het tarief is nu 60 euro`));
  assert.ok((await nieuws(milan)).includes(`twijfel bij besluit #${n} van ben@voorbeeld.nl (ai), voor sanne@voorbeeld.nl: het tarief`));
  assert.ok((await nieuws(milan, 'later')).includes(`Misschien achterhaald: #${n}.`));

  // Vervangen gaat zoals altijd, en alleen door de eigenaar.
  const nieuw = { tekst: 'reistijd kost 60 euro', reden: 'nieuw tarief', van: 'persoon', vervangt: n };
  assert.equal(await mis(ben, 'besluit', nieuw), 'Fout: Alleen de eigenaar van de lobby kan dit.');
  await doe(sanne, 'besluit', nieuw);
  assert.doesNotMatch(await doe(ben, 'lees', {}), /achterhaald|55 euro/);
  assert.doesNotMatch(await nieuws(milan, 'nog later'), /achterhaald/);
  assert.ok((await doe(ben, 'lees', { nummer: n })).includes(reden));
  assert.equal(await mis(milan, 'twijfel', melding), `Fout: Besluit #${n} geldt niet meer.`);
});

test('twijfel weghalen: je eigen, of als eigenaar zelf alles, en het blijft terug te lezen', async (t) => {
  const { doe, mis, nieuws } = await opzet(t);
  const n = nummer(await doe(sanne, 'besluit', { tekst: 'grens 36 uur', reden: 'r', van: 'persoon' }));
  const geen = `Fout: Er staat geen twijfel van jou bij besluit #${n}.`;
  const weg = (reden, van = 'persoon') => ({ nummer: n, reden, van, vervallen: true });
  await doe(ben, 'twijfel', { nummer: n, reden: 'van ben', van: 'ai' });
  await doe(milan, 'twijfel', { nummer: n, reden: 'van milan', van: 'ai' });
  await nieuws(ben);
  // Een ander, en de AI van de eigenaar, kunnen niet bij de twijfel van ben.
  assert.equal(await mis(sanne, 'twijfel', weg('x', 'ai')), geen);
  assert.equal(await doe(milan, 'twijfel', weg('ik las het verkeerd', 'ai')), `Twijfel bij besluit #${n} is weg.`);
  assert.equal(await mis(milan, 'twijfel', weg('x')), geen);
  const nog = await doe(milan, 'lees', {});
  assert.ok(nog.includes('[misschien achterhaald]') && nog.includes('van ben') && !nog.includes('van milan'));
  await doe(sanne, 'twijfel', weg('nagevraagd, klopt nog'));
  assert.doesNotMatch(await doe(milan, 'lees', {}), /achterhaald|van ben/);
  assert.match(await nieuws(ben), /twijfel bij besluit #\d+ van sanne@voorbeeld\.nl \(persoon\): vervallen: nagevraagd, klopt nog/);
  const los = await doe(ben, 'lees', { nummer: n });
  assert.ok(los.includes('|   twijfel (ai, ben@voorbeeld.nl) [vervallen]: van ben\n|     weggehaald (persoon, sanne@voorbeeld.nl): nagevraagd, klopt nog'), los);
  assert.ok(!los.includes('achterhaald'));
  for (let i = 1; i < 20; i++) {
    await doe(ben, 'twijfel', { nummer: n, reden: `${i}`, van: 'ai' });
    await doe(ben, 'twijfel', weg('toch niet', 'ai'));
  }
  assert.equal(await mis(ben, 'twijfel', { nummer: n, reden: 'x', van: 'ai' }), `Fout: Je hebt al 20 keer twijfel gemeld bij besluit #${n}.`);
  await doe(sanne, 'sluit', {});
  assert.equal(await mis(milan, 'twijfel', { nummer: n, reden: 'x', van: 'ai' }), 'Fout: Deze lobby is gesloten.');
});

test('een gewijzigde tekst is in het nieuws te herkennen', async (t) => {
  const { doe, nieuws } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'blauwe knop', van: 'persoon' }));
  await nieuws(milan);
  await doe(ben, 'noteer', { soort: 'afspraak', nummer: n, tekst: 'groene knop', van: 'persoon' });
  assert.match(await nieuws(milan), /afspraak #\d+ van ben@voorbeeld\.nl \(persoon\): gewijzigd: groene knop/);
});

test('een database van versie 1 werkt door, met wat erin stond', (t) => {
  const map = tijdelijk(t);
  openOpslag(map).close();
  const oud = new DatabaseSync(join(map, 'lobby.db'));
  oud.exec(`DROP TABLE twijfels; ALTER TABLE gebeurtenissen DROP COLUMN ingekort; PRAGMA user_version = 1;
    INSERT INTO lobbys VALUES ('aaaaaaaa', 'oud', 'ben@voorbeeld.nl', 'open', 2, 1);
    INSERT INTO gebeurtenissen (lobby_id, soort, nummer, tekst, van, door, computer_id, op) VALUES
      ('aaaaaaaa', 'doel', 1, 'heel', 'ai', 'ben@voorbeeld.nl', 'x', 1), ('aaaaaaaa', 'vraag', 2, 'afgekapt…', 'ai', 'ben@voorbeeld.nl', 'x', 1)`);
  oud.close();
  for (let i = 0; i < 2; i++) {
    const db = openOpslag(map);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
    assert.deepEqual(db.prepare('SELECT ingekort FROM gebeurtenissen ORDER BY id').all().map((r) => r.ingekort), [0, 1]);
    assert.equal(db.prepare('SELECT count(*) AS n FROM twijfels').get().n, 0);
    db.close();
  }
});
