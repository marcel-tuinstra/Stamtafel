// Een nieuwe computer herkennen aan het account. Per veiligheidsregel een test: zonder goed getal, gekozen op een computer van de
// bestaande persoon, wordt niets samengevoegd.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { openOpslag } from '../src/opslag.mjs';
import { TOOL_LIJST } from '../src/tools.mjs';
import { MINUUT, UUR, persoon, startHub, tijdelijk } from './hulp.mjs';

const afdruk = (adres) => createHash('sha256').update(`stamtafel:http://127.0.0.1:4817:${adres}`).digest('hex');
const SANNE = afdruk('sanne@voorbeeld.nl');
const DAG = 24 * UUR;

const sanne = persoon('sanne', { plek: 'apple-claude' });
// Dezelfde mens op een nieuwe computer: de hub kent die nog als iemand anders.
const win = persoon('gast', { plek: 'windows-codex' });
const ben = persoon('ben', { plek: 'linux-claude' });

async function opzet(t, opties) {
  const h = await startHub(t, {}, opties);
  const doe = async (wie, doe, velden = {}) => JSON.parse(await h.goed(wie, 'herkennen', { doe, ...velden }));
  const meld = (wie, kenmerk = SANNE) => doe(wie, 'meld', { kenmerk });
  const ja = (wie, kenmerk = SANNE) => doe(wie, 'ja', { kenmerk });
  const open = (wie) => doe(wie, 'open');
  const antwoord = (wie, id, getal) => doe(wie, 'kies', { id, ...(getal !== undefined && { getal }) });
  const kies = async (wie, id, getal) => (await antwoord(wie, id, getal)).tekst;
  // Wie is deze computer nu?
  const wieIs = (wie) => h.hub.sleutels.zoek(h.sleutel(wie))?.wie;
  const pogingen = () => h.hub.db.prepare('SELECT pogingen FROM aanvragen').get().pogingen;
  return { ...h, doe, meld, ja, open, antwoord, kies, wieIs, pogingen };
}

// Sanne heeft het account al, de nieuwe computer vraagt aan.
async function gevraagd(t, opties) {
  const h = await opzet(t, opties);
  await h.meld(sanne);
  const { getal } = await h.ja(win);
  const aanvraag = await h.open(sanne);
  return { ...h, getal, aanvraag, fout: getal === 999 ? 100 : getal + 1 };
}

const niemandSamen = (h) => {
  assert.equal(h.wieIs(sanne), sanne.email);
  assert.equal(h.wieIs(win), win.email);
};

test('melden: het kenmerk hoort bij wie het als eerste meldt, en een persoon mag er meer hebben', async (t) => {
  const h = await opzet(t);
  assert.deepEqual(await h.meld(sanne), {});
  assert.deepEqual(await h.meld(sanne, afdruk('sanne@openai.voorbeeld.nl')), {});
  // Een tweede computer van sanne met ander adres: nog een kenmerk bij dezelfde persoon.
  const mac = persoon('sanne', { kenmerk: 'mac' });
  assert.deepEqual(await h.meld(mac), {});
  assert.deepEqual(await h.meld(win), { wie: sanne.email });
  // Niet opgeslagen bij de nieuwe: een derde hoort nog steeds sanne, niet de tweede.
  assert.deepEqual(await h.meld(ben), { wie: sanne.email });
  assert.equal(h.hub.db.prepare('SELECT count(*) AS n FROM kenmerken').get().n, 2);
});

test('alles wat geen 64 hex-tekens is, wordt geweigerd zonder het te herhalen', async (t) => {
  const h = await opzet(t);
  for (const kenmerk of ['', 'sanne@voorbeeld.nl', SANNE.slice(1), `${SANNE}a`, SANNE.toUpperCase(), ` ${SANNE}`]) {
    for (const doe of ['meld', 'ja']) assert.equal(await h.mis(win, 'herkennen', { doe, kenmerk }), 'Fout: Veld "kenmerk" klopt niet.');
  }
  assert.equal(await h.mis(win, 'herkennen', { doe: 'meld' }), 'Fout: Veld "kenmerk" klopt niet.');
});

test('alleen een computer met een geldige sleutel telt mee', async (t) => {
  const h = await opzet(t);
  await h.meld(sanne);
  const [{ id }] = h.hub.sleutels.lijst();
  h.hub.sleutels.trekIn(id);
  // Sanne heeft geen geldige sleutel meer: het kenmerk is weer vrij.
  assert.deepEqual(await h.meld(win), {});
});

test('vragen: de hub maakt een getal van drie cijfers, en de kant die invult hoort er niets over', async (t) => {
  const h = await gevraagd(t);
  assert.ok(h.getal >= 100 && h.getal <= 999);
  assert.deepEqual(Object.keys(h.aanvraag).sort(), ['computer', 'id', 'meer']);
  assert.equal(h.aanvraag.computer, 'windows-codex');
  assert.equal(h.aanvraag.meer, 0);
  assert.deepEqual(await h.open(sanne), h.aanvraag);
  // Nog eens ja zeggen geeft dezelfde aanvraag, geen tweede.
  assert.deepEqual(await h.ja(win), { wie: sanne.email, getal: h.getal });
  assert.deepEqual(await h.meld(win), { wie: sanne.email, getal: h.getal });
  niemandSamen(h);
});

test('niemand anders ziet of beantwoordt de aanvraag, ook de vrager zelf niet', async (t) => {
  const h = await gevraagd(t);
  for (const wie of [win, ben]) {
    assert.deepEqual(await h.open(wie), {});
    assert.match(await h.mis(wie, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
  }
  niemandSamen(h);
  assert.match(await h.kies(sanne, h.aanvraag.id, h.getal), /^Gelukt\./);
});

test('het goede getal: een persoon met de naam van de bestaande, de computer houdt zijn naam en het kenmerk hoort erbij', async (t) => {
  const h = await opzet(t);
  await h.meld(sanne);
  const id = await h.lobby(win, { naam: 'van-windows' });
  const { getal } = await h.ja(win);
  const { id: aanvraag } = await h.open(sanne);
  assert.equal(await h.kies(sanne, aanvraag, getal), 'Gelukt. windows-codex hoort nu bij jou. De lobby\'s en taken van daar zijn er nog.');
  assert.equal(h.wieIs(win), sanne.email);
  assert.match(await h.goed(sanne, 'lees', { lobby: id }), /van-windows/);
  assert.match(await h.goed(sanne, 'computers', { doe: 'lijst' }), /apple-claude[\s\S]*windows-codex|windows-codex[\s\S]*apple-claude/);
  assert.equal(h.hub.db.prepare('SELECT count(*) AS n FROM kenmerken WHERE kenmerk = ?').get(SANNE).n, 2);
  // Ook als de eerste computer weg is, hoort het account nog bij sanne.
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst()[0].id);
  assert.deepEqual(await h.meld(ben), { wie: sanne.email });
  assert.match(await h.mis(sanne, 'herkennen', { doe: 'kies', id: aanvraag, getal }), /geen toegang|niet meer/);
});

for (const [wat, antwoorden] of [['twee keer een fout getal', (h) => [h.fout, h.fout]], ['niet van mij', () => [undefined]], ['een fout getal en dan niet van mij', (h) => [h.fout, undefined]]]) {
  test(`${wat}: aanvraag weg, en een dag lang niet opnieuw`, async (t) => {
    const h = await gevraagd(t);
    const [eerste, tweede] = antwoorden(h);
    let uit = await h.antwoord(sanne, h.aanvraag.id, eerste);
    if (eerste !== undefined) {
      assert.deepEqual(uit, { opnieuw: true, tekst: 'Dat getal klopt niet. Je hebt nog één poging.' });
      assert.deepEqual(await h.open(sanne), h.aanvraag);
      uit = await h.antwoord(sanne, h.aanvraag.id, tweede);
    }
    assert.equal(uit.opnieuw, undefined);
    assert.match(uit.tekst, /niets samengevoegd/);
    assert.match(await h.mis(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
    niemandSamen(h);
    assert.deepEqual(await h.open(sanne), {});
    assert.deepEqual(await h.meld(win), {});
    assert.deepEqual(await h.ja(win), {});
    // Een andere computer mag het wel.
    assert.deepEqual(await h.meld(ben), { wie: sanne.email });
    h.klok.verder(DAG - MINUUT);
    assert.deepEqual(await h.ja(win), {});
    h.klok.verder(2 * MINUUT);
    assert.deepEqual(await h.meld(win), { wie: sanne.email });
  });
}

test('een tikfout mag een keer: daarna lukt het goede getal nog', async (t) => {
  const h = await gevraagd(t);
  await h.kies(sanne, h.aanvraag.id, h.fout);
  assert.match(await h.kies(sanne, h.aanvraag.id, h.getal), /^Gelukt\./);
  assert.equal(h.wieIs(win), sanne.email);
});

test('twee antwoorden tegelijk tellen allebei: samen zijn het de twee pogingen', async (t) => {
  const h = await gevraagd(t);
  const tweede = persoon('sanne', { kenmerk: 'tweede' });
  await h.open(tweede);
  const uit = await Promise.all([sanne, tweede, sanne, tweede].map((wie) => h.roep(wie, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.fout })));
  assert.equal(uit.filter((u) => !u.isFout && JSON.parse(u.tekst).opnieuw).length, 1);
  assert.equal(uit.filter((u) => !u.isFout && !JSON.parse(u.tekst).opnieuw).length, 1);
  assert.equal(uit.filter((u) => u.isFout && /niet meer/.test(u.tekst)).length, 2);
  niemandSamen(h);
});

test('wat geen getal van drie cijfers is, weigert de hub zonder een poging te tellen', async (t) => {
  const h = await gevraagd(t);
  for (const getal of [0, 1, 99, 1000, -482, 482.5, '482', String(h.getal)]) {
    assert.equal(await h.mis(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal }), 'Fout: Veld "getal" klopt niet.');
  }
  assert.equal(h.pogingen(), 0);
  assert.match(await h.kies(sanne, h.aanvraag.id, h.getal), /^Gelukt\./);
});

// Iemand gaf het adres van kim als eerste op, en is voor de hub dus "kim die er al was". De echte kim zegt ja. De ander heeft een sleutel
// en mag de hub zelf aanroepen, zonder plugin ertussen die iets tegenhoudt: hij ziet het getal nergens en heeft twee keer raden.
test('wie een adres als eerste opgaf, kan de echte eigenaar niet binnenhalen zonder diens scherm te zien', async (t) => {
  const h = await opzet(t);
  const ander = persoon('indringer', { plek: 'linux-claude' });
  const echt = persoon('kim', { plek: 'apple-claude' });
  const kim = afdruk('kim@voorbeeld.nl');
  const antwoorden = [];
  const vraagt = async (doe, velden = {}) => {
    const uit = await h.roep(ander, 'herkennen', { doe, ...velden });
    antwoorden.push(uit.tekst);
    return uit;
  };
  await vraagt('meld', { kenmerk: kim });
  const { getal } = await h.ja(echt, kim);
  const { id } = JSON.parse((await vraagt('open')).tekst);
  assert.ok(id);
  const mis = [100, 101, 102].filter((n) => n !== getal);
  for (const poging of [mis[0], mis[1]]) await vraagt('kies', { id, getal: poging });
  // Daarna helpt ook het goede getal niet meer, en alles wat hij verder kan vragen, zwijgt erover.
  await vraagt('kies', { id, getal });
  for (const doe of ['open', 'meld', 'ja']) await vraagt(doe, { kenmerk: kim });
  antwoorden.push(await h.goed(ander, 'nieuws', { vorm: 'menu' }));
  assert.equal(h.wieIs(ander), ander.email);
  assert.equal(h.wieIs(echt), echt.email);
  assert.deepEqual(await h.ja(echt, kim), {});
  // Als los getal: in de versiecode van de plugin kunnen dezelfde drie cijfers toevallig staan.
  const los = new RegExp(`(?<![\\w-])${getal}(?![\\w-])`);
  for (const tekst of antwoorden) assert.doesNotMatch(tekst.replaceAll(id, ''), los);
});

test('nee op de nieuwe computer: die hoort het nooit meer, en zijn aanvraag vervalt', async (t) => {
  const h = await gevraagd(t);
  await h.doe(win, 'nee');
  assert.deepEqual(await h.open(sanne), {});
  h.klok.verder(40 * DAG);
  await h.meld(sanne);
  assert.deepEqual(await h.meld(win), {});
  assert.deepEqual(await h.ja(win), {});
  niemandSamen(h);
});

test('een aanvraag leeft een uur', async (t) => {
  const h = await gevraagd(t);
  h.klok.verder(UUR);
  assert.deepEqual(await h.open(sanne), {});
  assert.match(await h.mis(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
  niemandSamen(h);
});

test('wordt de sleutel van de vrager ingetrokken, dan vervalt de aanvraag', async (t) => {
  const h = await gevraagd(t);
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst().find((s) => s.wie === win.email).id);
  assert.deepEqual(await h.open(sanne), {});
  assert.match(await h.mis(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
  assert.equal(h.hub.db.prepare('SELECT count(*) AS n FROM kenmerken').get().n, 1);
});

test('wordt de computer die kiest ingetrokken, dan telt zijn keuze niet, en een andere zonder het account kan het ook niet', async (t) => {
  const h = await gevraagd(t);
  const tweede = persoon('sanne', { kenmerk: 'tweede' });
  assert.deepEqual(await h.open(tweede), h.aanvraag);
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst()[0].id);
  assert.match((await h.roep(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal })).tekst, /geen toegang/);
  // De computer die het account had is weg: dan wijst niets sanne nog aan.
  assert.deepEqual(await h.open(tweede), {});
  assert.match(await h.mis(tweede, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
  assert.equal(h.wieIs(win), win.email);
});

test('gaat de bestaande persoon intussen anders heten, dan verhuist de aanvraag mee', async (t) => {
  const h = await gevraagd(t);
  await h.goed(sanne, 'naam', { naam: 'kim' });
  await h.goed(win, 'naam', { naam: 'gast2' });
  assert.match(await h.kies(sanne, h.aanvraag.id, h.getal), /^Gelukt\./);
  assert.equal(h.wieIs(sanne), 'kim');
  assert.equal(h.wieIs(win), 'kim');
});

test('werd de vrager intussen via een koppellink iemand anders, dan blijft het daarbij', async (t) => {
  const h = await gevraagd(t);
  const bij = persoon('ben', { plek: 'linux-claude' });
  const { code } = JSON.parse(await h.goed(bij, 'computers', { doe: 'erbij' }));
  const uit = await h.post('/meedoen', { code, koppel: true }, { sleutel: h.sleutel(win) });
  assert.equal(uit.json.ok, true, uit.tekst);
  assert.deepEqual(await h.open(sanne), {});
  assert.match(await h.mis(sanne, 'herkennen', { doe: 'kies', id: h.aanvraag.id, getal: h.getal }), /niet meer/);
  assert.equal(h.wieIs(win), ben.email);
});

// Tien computers bij een persoon, via koppellinks.
async function vol(h, wie, n) {
  for (let i = 0; i < n; i += 1) {
    const { code } = JSON.parse(await h.goed(wie, 'computers', { doe: 'erbij' }));
    assert.equal((await h.post('/meedoen', { code, koppel: true, computer: `c${i}` })).json.ok, true);
  }
}

test('zijn er al tien computers, dan kun je niet vragen', async (t) => {
  const h = await opzet(t);
  await h.meld(sanne);
  await vol(h, sanne, 9);
  assert.match(await h.mis(win, 'herkennen', { doe: 'ja', kenmerk: SANNE }), /al 10 computers/);
  niemandSamen(h);
});

test('worden het er samen te veel, dan wordt er niets samengevoegd, ook met het goede getal', async (t) => {
  const h = await gevraagd(t);
  await vol(h, sanne, 9);
  assert.match(await h.kies(sanne, h.aanvraag.id, h.getal), /meer dan 10 computers. Er is niets samengevoegd/);
  niemandSamen(h);
  assert.deepEqual(await h.open(sanne), {});
});

test('heeft de vrager meer computers, dan hoort de kiezer hoeveel er meekomen', async (t) => {
  const h = await gevraagd(t);
  await vol(h, win, 1);
  assert.equal((await h.open(sanne)).meer, 1);
});

test('hooguit drie open per persoon en vijf per dag', async (t) => {
  const h = await opzet(t);
  await h.meld(sanne);
  const vraag = (naam) => h.roep(persoon(naam), 'herkennen', { doe: 'ja', kenmerk: SANNE });
  for (const naam of ['a', 'b', 'c']) assert.equal((await vraag(naam)).isFout, false);
  assert.match((await vraag('d')).tekst, /al vaak gevraagd/);
  h.klok.verder(UUR);
  for (const naam of ['d', 'e']) assert.equal((await vraag(naam)).isFout, false);
  assert.match((await vraag('f')).tekst, /al vaak gevraagd/);
  h.klok.verder(DAG);
  assert.equal((await vraag('f')).isFout, false);
});

test('een computer en een adres mogen maar een paar verschillende kenmerken per dag opgeven', async (t) => {
  const h = await opzet(t, { grenzen: { kenmerkenPerIp: 7 } });
  const probeer = (wie, n) => h.roep(wie, 'herkennen', { doe: 'meld', kenmerk: afdruk(`${n}@voorbeeld.nl`) });
  for (let n = 0; n < 5; n += 1) assert.equal((await probeer(win, n)).isFout, false);
  assert.match((await probeer(win, 5)).tekst, /heel vaak/);
  // Hetzelfde nog eens telt niet.
  assert.equal((await probeer(win, 4)).isFout, false);
  for (let n = 0; n < 2; n += 1) assert.equal((await probeer(ben, n)).isFout, false);
  assert.match((await probeer(ben, 9)).tekst, /heel vaak/);
  h.klok.verder(DAG);
  assert.equal((await probeer(win, 5)).isFout, false);
});

test('per computer hooguit een kenmerk: een ander account vervangt het', async (t) => {
  const h = await opzet(t);
  await h.meld(sanne, afdruk('oud@voorbeeld.nl'));
  await h.meld(sanne);
  assert.deepEqual(await h.meld(win, afdruk('oud@voorbeeld.nl')), {});
});

test('een programma zonder lobby-plugin krijgt niets en kan niets kiezen', async (t) => {
  const h = await gevraagd(t);
  const kaal = persoon('sanne', { kenmerk: 'kaal', versie: null });
  await h.mcp('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'iets' }, capabilities: {} }, kaal);
  for (const invoer of [{ doe: 'open' }, { doe: 'kies', id: h.aanvraag.id, getal: h.getal }, { doe: 'meld', kenmerk: SANNE }]) {
    const uit = await h.roep(kaal, 'herkennen', invoer);
    assert.ok(uit.isFout ? /met de lobby-plugin/.test(uit.tekst) : uit.tekst === '{}', uit.tekst);
  }
  niemandSamen(h);
  // Ook zonder plugin ergens bij die persoon: niets.
  const los = persoon('kim', { versie: null });
  assert.equal(await h.goed(los, 'herkennen', { doe: 'meld', kenmerk: SANNE }), '{}');
  assert.equal(await h.goed(los, 'herkennen', { doe: 'ja', kenmerk: SANNE }), '{}');
});

test('de tool is verborgen, en een kenmerk komt nergens terug', async (t) => {
  assert.ok(!TOOL_LIJST.some((tool) => tool.name === 'herkennen'));
  const h = await opzet(t);
  const id = await h.lobby(sanne);
  await h.meld(sanne);
  const uit = [await h.meld(win), await h.ja(win), await h.open(sanne)].map((x) => JSON.stringify(x));
  uit.push(await h.goed(sanne, 'lees', { lobby: id }), await h.goed(sanne, 'nieuws', { vorm: 'menu' }), await h.goed(sanne, 'computers', { doe: 'lijst' }));
  uit.push(await h.goed(sanne, 'nieuws', { lobby: id, sessie: 's1', vorm: 'tussendoor', bericht: true }));
  uit.push((await h.haal('/')).tekst, (await h.haal('/status.json')).tekst, ...h.logregels);
  for (const tekst of uit) assert.ok(!tekst.includes(SANNE) && !tekst.includes(SANNE.slice(0, 16)), tekst.slice(0, 200));
});

test('een kenmerk geeft geen recht: geen toegang tot een lobby, en niets in het adresboek', async (t) => {
  const h = await opzet(t);
  const id = await h.lobby(sanne);
  await h.meld(sanne);
  await h.ja(win);
  await h.mis(win, 'lees', { lobby: id });
  assert.equal(h.hub.db.prepare('SELECT count(*) AS n FROM adresboek').get().n, 0);
});

// Het nieuws zoals de plugin het haalt en bevestigt.
async function bericht(h, wie, lobby, sessie = 's1', velden = {}) {
  const uit = JSON.parse(await h.goed(wie, 'nieuws', { lobby, sessie, vorm: 'tussendoor', bericht: true, ...velden }));
  if (!uit.tekst) return '';
  const { nieuw } = JSON.parse(await h.goed(wie, 'nieuws', { lobby, sessie, vorm: 'tussendoor', gezien: uit.tot, bericht: true }));
  return nieuw ? uit.tekst : '';
}

test('nieuws: een regel bij het eerstvolgende bericht van de mens, een keer, en beide kanten horen dat het lukte', async (t) => {
  const h = await opzet(t);
  const van = await h.lobby(sanne, { naam: 'een' });
  const daar = await h.lobby(win, { naam: 'twee' });
  await bericht(h, sanne, van);
  await bericht(h, win, daar);
  await h.meld(sanne);
  const { getal } = await h.ja(win);
  const menu = async (wie) => JSON.parse(await h.goed(wie, 'nieuws', { vorm: 'menu' })).herken;
  assert.equal(await menu(sanne), true);
  assert.equal(await menu(win), undefined);
  // Niet zonder mens erbij, niet voor de vrager, en niet voor een oude plugin die het venster niet kent.
  assert.equal(await bericht(h, sanne, van, 's1', { alleen: true }), '');
  assert.equal(await bericht(h, sanne, van, 's1', { mens: false }), '');
  assert.doesNotMatch(await bericht(h, win, daar), /computer_herkennen/);
  const oud = persoon('sanne', { plek: 'apple-claude', versie: '12-aaaaaaaaaaaa' });
  assert.doesNotMatch(await bericht(h, oud, van, 'oud'), /computer_herkennen/);
  const regel = await bericht(h, sanne, van);
  assert.match(regel, /doe "computer_herkennen"/);
  assert.doesNotMatch(regel, /\d\d/);
  assert.equal(await bericht(h, sanne, van), '');
  const { id } = await h.open(sanne);
  await h.kies(sanne, id, getal);
  assert.match(await bericht(h, win, daar), /gelukt: deze computer hoort nu bij sanne@voorbeeld\.nl/);
  assert.doesNotMatch(await bericht(h, win, daar), /gelukt/);
});

test('nieuws: de vrager hoort ook dat het niet lukte', async (t) => {
  const h = await opzet(t);
  const daar = await h.lobby(win, { naam: 'twee' });
  await h.meld(sanne);
  await h.ja(win);
  await h.kies(sanne, (await h.open(sanne)).id);
  assert.match(await bericht(h, win, daar), /niet gelukt/);
});

test('alleen nieuwe tabellen: het versienummer van de database blijft gelijk, en nog eens openen kan', (t) => {
  const map = tijdelijk(t);
  openOpslag(map).close();
  const db = openOpslag(map);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
  db.close();
  const kaal = new DatabaseSync(join(map, 'lobby.db'), { readOnly: true });
  const sql = kaal.prepare("SELECT sql FROM sqlite_master WHERE tbl_name IN ('kenmerken', 'aanvragen', 'afgewezen', 'herken_gemeld') AND sql IS NOT NULL").all();
  assert.equal(sql.length, 5);
  assert.ok(sql.every((r) => !/REFERENCES/.test(r.sql)));
  kaal.close();
});
