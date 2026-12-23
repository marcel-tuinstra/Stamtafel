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
  assert.match(tweede, /^\[ingekort\]: lees met nummer geeft de hele tekst zoals die nu is\.$/m);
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
  await doe(sanne, 'vraag', { tekst: 'mag <div> in de tekst?', van: 'ai' });
  assert.match(await doe(ben, 'lees', { vanaf: 34 }), /mag <div> in de tekst\?/, 'in lees blijft code zoals hij is');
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
  const noor = persoon('noor');
  assert.equal(await h.mis(noor, 'lees', { wat: 'lobbys' }), 'Fout: Je zit nog niet in een lobby.');
  const dicht = await h.lobby(noor, { naam: 'dicht' });
  await h.goed(noor, 'sluit', {});
  assert.match(await h.mis(noor, 'lees', { wat: 'lobbys' }), new RegExp(`Je hebt geen open lobby[\\s\\S]*${dicht}`));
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

test('een groot dossier blijft kort: de oudere nummers staan eronder, vragen en werk voor jou gaan voor', async (t) => {
  const { doe } = await opzet(t);
  await doe(sanne, 'vraag', { tekst: 'oude vraag aan ben', voor: ben.email, van: 'ai' });
  for (let i = 0; i < 20; i++) await doe(sanne, 'vraag', { tekst: `vraag ${i}`, van: 'ai' });
  const open = async (wie) => sectie(await doe(wie, 'lees', {}), 'Open vragen').split('\n');
  const vanBen = await open(ben);
  assert.equal(vanBen.length, 16);
  assert.match(vanBen[0], /oude vraag aan ben/);
  assert.equal(vanBen[15], '| Nog 6: #3, #4, #5, #6, #7, #8.');
  assert.equal((await open(milan))[15], '| Nog 6: #2, #3, #4, #5, #6, #7.');

  const taak = nummer(await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'oude taak van ben', van: 'ai' }));
  for (let i = 0; i < 16; i++) await doe(sanne, 'noteer', { soort: 'verdeling', tekst: `taak ${i}`, van: 'ai' });
  assert.match(sectie(await doe(ben, 'lees', {}), 'Verdeling'), /oude taak van ben/);
  assert.match(sectie(await doe(milan, 'lees', {}), 'Verdeling'), new RegExp(`Nog 2: #${taak}, #${taak + 1}\\.$`));
});

test('een besluit dat niet meer klopt: vraag erover, nieuw besluit, en de ander ziet alleen nog het nieuwe', async (t) => {
  const { doe, nieuws } = await opzet(t);
  const eerste = nummer(await doe(ben, 'vraag', { tekst: 'wat kost reistijd?', van: 'ai' }));
  const oud = nummer(await doe(sanne, 'besluit', { tekst: 'reistijd kost 55 euro', reden: 'het tarief', van: 'persoon', vraag: eerste }));
  for (const wie of [sanne, ben, milan]) await nieuws(wie);

  const over = nummer(await doe(ben, 'vraag', { tekst: `klopt #${oud} nog? het tarief is nu 60 euro`, voor: sanne.email, van: 'ai' }));
  assert.ok((await nieuws(sanne)).includes(`vraag #${over} van ben@voorbeeld.nl (ai), voor jou: klopt #${oud} nog?`));
  // Alleen een vraag stellen verandert niets aan het besluit.
  assert.match(sectie(await doe(milan, 'lees', {}), 'Besluiten'), /55 euro/);

  const nieuw = nummer(await doe(sanne, 'besluit', { tekst: 'reistijd kost 60 euro', reden: 'nieuw tarief', van: 'persoon', vraag: over, vervangt: oud }));
  for (const wie of [ben, milan]) {
    const bericht = await nieuws(wie);
    assert.match(bericht, new RegExp(`besluit #${nieuw} van sanne@voorbeeld\\.nl \\(persoon\\): reistijd kost 60 euro \\(bij #${over}, vervangt #${oud}\\)`));
    for (const args of [{}, { wat: 'alles' }]) {
      const dossier = await doe(wie, 'lees', args);
      assert.match(sectie(dossier, 'Besluiten'), new RegExp(`^\\| #${nieuw} \\(persoon, sanne@voorbeeld\\.nl\\) bij #${over}: reistijd kost 60 euro[^\\n]*$`));
      assert.doesNotMatch(dossier, /55 euro/);
      assert.equal(sectie(dossier, 'Open vragen'), '', 'ook de eerste vraag blijft besloten');
    }
  }
  // De eerste vraag en het oude besluit wijzen naar het besluit dat nu geldt, ook na nog een vervanging.
  const laatste = nummer(await doe(sanne, 'besluit', { tekst: 'reistijd kost 65 euro', reden: 'index', van: 'persoon', vervangt: nieuw }));
  for (const n of [eerste, over, oud, nieuw]) {
    const uit = await doe(ben, 'lees', { nummer: n });
    assert.deepEqual(uit.match(/^\|   besluit #\d+/gm), [`|   besluit #${laatste}`]);
  }
  assert.doesNotMatch(await doe(ben, 'lees', { nummer: laatste }), /  besluit #/);
  assert.match(await doe(ben, 'lees', { nummer: oud }), /\[vervallen\].*55 euro/);
});

test('ook het hele dossier zegt wat is ingekort en wat er niet bij staat', async (t) => {
  const { doe } = await opzet(t);
  const n = nummer(await doe(ben, 'vraag', { tekst: 'wanneer?', van: 'ai' }));
  await doe(milan, 'antwoord', { nummer: n, tekst: 'eerste antwoord', van: 'ai' });
  await doe(sanne, 'antwoord', { nummer: n, tekst: `${woorden(50)} maar niet op zondag`, van: 'ai' });
  const lang = nummer(await doe(ben, 'vraag', { tekst: 'en lang?', van: 'ai' }));
  await doe(sanne, 'antwoord', { nummer: lang, tekst: woorden(150), van: 'ai' });
  const beslist = nummer(await doe(ben, 'vraag', { tekst: 'grens?', van: 'ai' }));
  await doe(milan, 'antwoord', { nummer: beslist, tekst: 'advies', van: 'ai' });
  await doe(sanne, 'besluit', { tekst: '36 uur', reden: 'r', van: 'persoon', vraag: beslist });
  const alles = await doe(ben, 'lees', { wat: 'alles' });
  assert.match(alles, new RegExp(`maar niet op zondag\\n\\|   nog 1, lees #${n}\\n`));
  assert.match(alles, /-> \(ai, sanne@voorbeeld\.nl\) \[ingekort\] woord0 /);
  assert.ok(alles.includes(`| Besloten vragen: #${beslist}. Lees met nummer.`));
  assert.ok((await doe(ben, 'lees', {})).includes('Niet getoond: 2 beantwoorde vragen, 1 besloten vraag.'));
});

test('een gewijzigde tekst is in het nieuws te herkennen', async (t) => {
  const { doe, nieuws } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'blauwe knop', van: 'persoon' }));
  await nieuws(milan);
  await doe(ben, 'noteer', { soort: 'afspraak', nummer: n, tekst: 'groene knop', van: 'persoon' });
  assert.match(await nieuws(milan), /afspraak #\d+ van ben@voorbeeld\.nl \(persoon\): gewijzigd: groene knop/);
});

// De tabel zoals versie 2 hem maakte: elk besluit moest een reden hebben.
const REGELS_VERSIE_2 = `CREATE TABLE regels (
  lobby_id TEXT NOT NULL REFERENCES lobbys, nummer INTEGER NOT NULL,
  soort TEXT NOT NULL CHECK (soort IN ('doel', 'verdeling', 'afspraak', 'vraag', 'besluit')),
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, gewijzigd_op INTEGER NOT NULL,
  vervallen INTEGER NOT NULL DEFAULT 0 CHECK (vervallen IN (0, 1)),
  wie TEXT, stand TEXT CHECK (stand IN ('te doen', 'bezig', 'klaar')),
  voor TEXT, aanname INTEGER NOT NULL DEFAULT 0 CHECK (aanname IN (0, 1)),
  status TEXT CHECK (status IN ('open', 'beantwoord', 'besloten')),
  reden TEXT, vraag_nummer INTEGER, vervangt INTEGER,
  PRIMARY KEY (lobby_id, nummer),
  CHECK (soort <> 'afspraak' OR van = 'persoon'),
  CHECK (soort <> 'besluit' OR (van = 'persoon' AND length(coalesce(reden, '')) > 0)),
  CHECK (aanname = 0 OR soort = 'vraag')
) STRICT`;

test('een database van versie 2 houdt elke regel en laat daarna een besluit zonder reden toe', (t) => {
  const map = tijdelijk(t);
  openOpslag(map).close();
  const oud = new DatabaseSync(join(map, 'lobby.db'));
  const zet = (nummer, reden) => `INSERT INTO regels (lobby_id, nummer, soort, tekst, van, door, gemaakt_door, gemaakt_op, gewijzigd_op, reden, vraag_nummer, vervangt, vervallen)
    VALUES ('aaaaaaaa', ${nummer}, 'besluit', 'besluit ${nummer}', 'persoon', 'x', 'x', 1, 2, ${reden}, 1, ${nummer - 1}, ${nummer % 2})`;
  oud.exec(`DROP TABLE regels; ${REGELS_VERSIE_2}; PRAGMA user_version = 2;
    INSERT INTO lobbys VALUES ('aaaaaaaa', 'oud', 'ben@voorbeeld.nl', 'open', 9, 1);
    INSERT INTO regels (lobby_id, nummer, soort, tekst, van, door, gemaakt_door, gemaakt_op, gewijzigd_op, wie, stand)
      VALUES ('aaaaaaaa', 2, 'verdeling', 'de knop', 'ai', 'x', 'x', 1, 1, 'ben@voorbeeld.nl', 'bezig');
    ${zet(3, "'tijd'")}; ${zet(4, "'geld'")}`);
  assert.throws(() => oud.exec(zet(5, 'NULL')), /CHECK/);
  const alles = (db) => db.prepare('SELECT * FROM regels ORDER BY nummer').all();
  const eerst = alles(oud);
  oud.close();
  for (let i = 0; i < 2; i++) {
    const db = openOpslag(map);
    assert.deepEqual(alles(db).slice(0, 3), eerst);
    if (!i) db.exec(zet(5, 'NULL'));
    assert.equal(alles(db).length, 4);
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'regels_oud'").get().n, 0);
    assert.throws(() => db.exec(zet(6, 'NULL').replace("'persoon'", "'ai'")), /CHECK/);
    db.close();
  }
});

test('een database van versie 1 werkt door, met wat erin stond', (t) => {
  const map = tijdelijk(t);
  openOpslag(map).close();
  const oud = new DatabaseSync(join(map, 'lobby.db'));
  oud.exec(`ALTER TABLE gebeurtenissen DROP COLUMN ingekort; ALTER TABLE regels DROP COLUMN vervangt; PRAGMA user_version = 1;
    INSERT INTO lobbys VALUES ('aaaaaaaa', 'oud', 'ben@voorbeeld.nl', 'open', 2, 1);
    INSERT INTO gebeurtenissen (lobby_id, soort, nummer, tekst, van, door, computer_id, op) VALUES
      ('aaaaaaaa', 'doel', 1, 'heel', 'ai', 'ben@voorbeeld.nl', 'x', 1), ('aaaaaaaa', 'vraag', 2, 'afgekapt…', 'ai', 'ben@voorbeeld.nl', 'x', 1),
      ('aaaaaaaa', 'vraag', 3, 'heel… met puntjes', 'ai', 'ben@voorbeeld.nl', 'x', 1), ('aaaaaaaa', 'besluit', 4, 'af… (bij #2)', 'persoon', 'ben@voorbeeld.nl', 'x', 1)`);
  oud.close();
  for (let i = 0; i < 2; i++) {
    const db = openOpslag(map);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3);
    assert.deepEqual(db.prepare('SELECT ingekort FROM gebeurtenissen ORDER BY id').all().map((r) => r.ingekort), [0, 1, 0, 1]);
    assert.doesNotThrow(() => db.prepare('SELECT vervangt FROM regels').all());
    db.close();
  }
});
