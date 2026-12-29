// Wat de hub telt over activiteit, wanneer een lobby of plek vervalt, en of een oude database blijft werken.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { maakActiviteit, standVan } from '../src/activiteit.mjs';
import { maakKlok, MINUUT, persoon, startHub, tijdelijk, UUR } from './hulp.mjs';

const DAG = 24 * UUR;
const [sanne, ben, kim] = ['sanne', 'ben', 'kim'].map((n) => persoon(n));
const niets = { Claude: 0, ChatGPT: 0, Anders: 0 };
const idVan = (h, wie) => h.hub.sleutels.zoek(h.sleutel(wie)).id;

// Eén keer iets doen: elke toolaanroep behalve nieuws telt.
const doe = (h, wie, lobby) => h.goed(wie, 'lees', { lobby });

test('alleen een toolaanroep telt, niet wat de plugin zelf vraagt, en het soort volgt uit plek, versie en programma', async (t) => {
  const h = await startHub(t);
  const codex = persoon('ben', { kenmerk: 'codex', plek: 'windows-codex', versie: 'codex-9-0123456789ab' });
  const ander = persoon('kim', { versie: null });
  const nieuwe = async (wie) => {
    await h.mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'iets', version: '1' } }, wie);
    await h.mcp('tools/list', {}, wie);
    await h.mcp('ping', {}, wie);
  };
  const lobby = await h.lobby(sanne, { meepraten: [codex, ander] });
  const cijfers = await h.status();
  assert.deepEqual(cijfers.actiefNu, { ...niets, Claude: 1 });

  for (const wie of [codex, ander]) {
    await nieuwe(wie);
    await h.goed(wie, 'nieuws', { vorm: 'menu' });
    await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's' });
    await h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  }
  assert.deepEqual((await h.status()).actiefNu, { ...niets, Claude: 1 });

  await doe(h, codex, lobby);
  await doe(h, ander, lobby);
  assert.deepEqual((await h.status()).actiefNu, { Claude: 1, ChatGPT: 1, Anders: 1 });
  // Ook een aanroep die niet lukt, is iets doen. Een geweigerde sleutel niet.
  h.klok.verder(20 * MINUUT);
  await h.mis(codex, 'lees', { lobby: 'bestaatniet' });
  await h.probeer(persoon('gast', { sleutel: `lob_${'z'.repeat(32)}` }));
  assert.deepEqual((await h.status()).actiefNu, { ...niets, ChatGPT: 1 });
});

test('per uur van vandaag, het huidige uur is precies wie nu actief is, en de totalen blijven staan', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { meepraten: [ben] });
  // 12:00: Sanne en Ben. Daarna alleen Sanne om 14:10.
  await doe(h, sanne, lobby);
  await doe(h, ben, lobby);
  h.klok.verder(2 * UUR + 10 * MINUUT);
  await doe(h, sanne, lobby);
  let c = await h.status();
  assert.equal(c.uur, 14);
  assert.equal(c.uren.length, 24);
  assert.deepEqual([c.uren[12].Claude, c.uren[13], c.uren[14], c.uren[15]], [2, niets, c.actiefNu, niets]);
  assert.deepEqual([c.actiefNu.Claude, c.aisVandaag, c.drukste], [1, 2, { aantal: 2, uur: 12 }]);
  assert.equal(c.totaal.ais, 2);
  assert.equal(c.totaal.urenSamen, 1);
  assert.equal(c.totaal.klussenKlaar, 0);

  // Een kwartier later doet niemand meer iets: het huidige uur loopt leeg.
  h.klok.verder(20 * MINUUT);
  c = await h.status();
  assert.deepEqual([c.uren[14], c.actiefNu, c.aisVandaag], [niets, niets, 2]);

  // Morgen is vandaag leeg. Na meer dan 31 dagen zijn de uren weg, de totalen niet.
  h.klok.verder(DAG);
  c = await h.status();
  assert.deepEqual([c.aisVandaag, c.drukste], [0, { aantal: 0, uur: 14 }]);
  h.klok.verder(32 * DAG);
  c = await h.status();
  assert.equal(h.hub.db.prepare('SELECT count(*) AS n FROM activiteit').get().n, 0);
  assert.deepEqual([c.totaal.ais, c.totaal.urenSamen, c.totaal.lobbys], [2, 1, 1]);
});

test('dezelfde AI in twee lobby\'s telt voor twee, zolang hij in allebei werkt', async (t) => {
  const h = await startHub(t);
  const een = await h.lobby(sanne, { naam: 'een', meepraten: [ben] });
  const twee = await h.lobby(sanne, { naam: 'twee' });
  const nu = async () => (await h.status()).actiefNu.Claude;
  h.klok.verder(UUR);
  await doe(h, sanne, een);
  await doe(h, sanne, een);
  assert.equal(await nu(), 1, 'twee keer in dezelfde lobby is één');
  // Een beurt die loopt telt ook, en de naam van een lobby is net zo goed als het id.
  await h.goed(sanne, 'nieuws', { vorm: 'wek', lobby: twee, sessie: 'b', koppel: true });
  assert.equal(await nu(), 1, 'er alleen bij zitten is niet werken');
  await h.goed(sanne, 'nieuws', { vorm: 'wek', lobby: twee, sessie: 'b', bezig: true });
  await doe(h, sanne, 'TWEE');
  await doe(h, ben, een);
  assert.equal(await nu(), 3);
  // Een lobby waar hij niet in zit, of die niet bestaat, geeft er geen bij.
  await h.mis(ben, 'lees', { lobby: twee });
  await h.mis(ben, 'lees', { lobby: 'bestaatniet' });
  let c = await h.status();
  assert.deepEqual([c.actiefNu.Claude, c.uren[13].Claude, c.aisVandaag, c.drukste.aantal, c.totaal.ais], [3, 3, 3, 3, 3]);
  // Stopt de chat in een lobby, dan is die stip meteen weg. Wat dat uur gebeurde, blijft staan.
  await h.goed(sanne, 'nieuws', { vorm: 'wek', lobby: twee, sessie: 'b', los: true });
  assert.equal(await nu(), 2);
  h.klok.verder(UUR);
  c = await h.status();
  assert.deepEqual([c.actiefNu.Claude, c.uren[13].Claude, c.aisVandaag], [0, 3, 3]);
});

test('één sleutel met heel veel lobby\'s blaast de openbare cijfers niet op', async (t) => {
  const h = await startHub(t);
  for (let i = 0; i < 8; i += 1) await doe(h, sanne, await h.lobby(sanne, { naam: `lobby ${i}` }));
  const c = await h.status();
  assert.deepEqual([c.actiefNu.Claude, c.uren[12].Claude, c.aisVandaag, c.drukste.aantal, c.totaal.ais], [5, 5, 5, 5, 5]);
});

test('gaat een lobby dicht of gaat iemand eruit, dan is die stip meteen weg', async (t) => {
  const h = await startHub(t);
  const een = await h.lobby(sanne, { naam: 'een', meepraten: [ben] });
  const twee = await h.lobby(sanne, { naam: 'twee', meepraten: [ben] });
  for (const wie of [sanne, ben]) for (const lobby of [een, twee]) await doe(h, wie, lobby);
  const nu = async () => (await h.status()).actiefNu.Claude;
  assert.equal(await nu(), 4);
  h.hub.db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email = ?').run(een, ben.email);
  assert.equal(await nu(), 3);
  h.hub.db.prepare("UPDATE lobbys SET status = 'gesloten' WHERE id = ?").run(een);
  assert.equal(await nu(), 2);
});

test('een hub die net bijgewerkt is, haalt uit de geschiedenis in welke lobby\'s een AI werkte', async (t) => {
  const h = await startHub(t);
  for (const naam of ['een', 'twee']) await h.goed(sanne, 'noteer', { lobby: await h.lobby(sanne, { naam }), soort: 'verdeling', tekst: 'de knop', van: 'persoon' });
  h.hub.db.exec("DELETE FROM chats; DELETE FROM chaturen; DELETE FROM blijvend WHERE naam = 'chats'");
  assert.equal((await h.status()).actiefNu.Claude, 1);
  maakActiviteit({ db: h.hub.db, klok: h.klok }).stop();
  const c = await h.status();
  assert.deepEqual([c.actiefNu.Claude, c.uren[12].Claude, c.totaal.ais], [2, 2, 2]);
});

test('klussen die klaar zijn en foute sleutels tellen mee, een ingetrokken sleutel die blijft komen niet', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne);
  await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: 'de knop', van: 'persoon', stand: 'klaar' });
  const oud = h.hub.sleutels.geef({ wie: 'gast@voorbeeld.nl', host: false });
  h.hub.sleutels.trekIn(oud.id);
  const gast = persoon('gast', { sleutel: oud.sleutel });
  const vreemd = persoon('gast', { sleutel: `lob_${'y'.repeat(32)}` });
  for (let i = 0; i < 3; i += 1) {
    await h.probeer(gast);
    await h.probeer(vreemd);
    h.klok.verder(16 * MINUUT);
  }
  const { totaal } = await h.status();
  assert.deepEqual([totaal.klussenKlaar, totaal.foutGeweerd], [1, 3]);
});

test('stand van een AI: actief, wacht of weg, met sinds wanneer', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne);
  const id = idVan(h, sanne);
  const stand = () => standVan(h.hub.db, h.klok(), id);
  h.klok.verder(UUR);
  const begon = h.klok();
  await doe(h, sanne, lobby);
  h.klok.verder(10 * MINUUT);
  await doe(h, sanne, lobby);
  const laatst = h.klok();
  assert.deepEqual(stand(), { soort: 'Claude', stand: 'actief', sinds: begon });
  h.klok.verder(16 * MINUUT);
  await h.goed(sanne, 'nieuws', { vorm: 'menu' });
  const contact = h.klok();
  assert.deepEqual(stand(), { soort: 'Claude', stand: 'wacht', sinds: laatst });
  h.klok.verder(20 * MINUUT);
  assert.deepEqual(stand(), { soort: 'Claude', stand: 'weg', sinds: contact });
});

test('online sinds: een korte herstart telt door, na meer dan vijf minuten stilte begint het opnieuw', async (t) => {
  const map = tijdelijk(t);
  const klok = maakKlok();
  const begin = klok();
  const start = () => startHub(t, { LOBBY_DATA: map }, { klok });
  let h = await start();
  assert.equal((await h.status()).onlineSinds, begin);
  klok.verder(2 * MINUUT);
  h.hub.activiteit.hartslag();
  await h.sluit();
  klok.verder(4 * MINUUT);
  h = await start();
  assert.equal((await h.status()).onlineSinds, begin);
  await h.sluit();
  klok.verder(6 * MINUUT);
  h = await start();
  assert.equal((await h.status()).onlineSinds, klok());
});

const soorten = (h, lobby, soort) => h.hub.db.prepare('SELECT * FROM gebeurtenissen WHERE lobby_id = ? AND soort = ?').all(lobby, soort);
const lobbyRij = (h, lobby) => h.hub.db.prepare('SELECT status FROM lobbys WHERE id = ?').get(lobby);
// Een dag verder, en een verzoek zodat het opruimen meeloopt. Niet via een toolaanroep: dat zou iets zijn.
async function dagen(h, n) {
  for (let i = 0; i < n; i += 1) {
    h.klok.verder(DAG);
    await h.status();
  }
}

test('23 dagen stil: één seintje voor de host alleen. 30 dagen stil: dicht. Praten zet de klok terug', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { naam: 'stille', meepraten: [ben] });
  const contact = () => h.goed(ben, 'nieuws', { vorm: 'menu' });
  for (const wie of [sanne, ben]) await h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  for (let i = 0; i < 22; i += 1) { await dagen(h, 1); await contact(); }
  assert.equal(soorten(h, lobby, 'stil').length, 0);
  await dagen(h, 3);
  const sein = soorten(h, lobby, 'stil');
  assert.equal(sein.length, 1);
  assert.equal(sein[0].voor_email, sanne.email);
  assert.match(sein[0].tekst, /Er gebeurde hier al 23 dagen niets.*14 februari dicht/);
  // Alleen de host ziet het, en aan de nummers ziet de ander niets.
  assert.match(await h.goed(sanne, 'nieuws', { lobby, sessie: 's' }), /alleen voor de host: Er gebeurde hier al/);
  assert.doesNotMatch(await h.goed(ben, 'lees', { lobby, vanaf: 1 }), /al 23 dagen|voor de host/);
  assert.doesNotMatch(await h.goed(ben, 'nieuws', { lobby, sessie: 's' }), /al 23 dagen|voor de host/);

  // Iemand zegt iets: dan begint het opnieuw, en later komt er weer een seintje.
  await h.goed(ben, 'vraag', { lobby, tekst: 'nog nodig?', van: 'persoon' });
  await contact();
  await dagen(h, 22);
  assert.equal(soorten(h, lobby, 'stil').length, 1);
  await dagen(h, 7);
  assert.equal(soorten(h, lobby, 'stil').length, 2);
  assert.equal(lobbyRij(h, lobby).status, 'open');
  await dagen(h, 2);
  assert.equal(lobbyRij(h, lobby).status, 'gesloten');
  assert.equal(soorten(h, lobby, 'gesloten').length, 1);
  assert.match(await h.goed(sanne, 'lees', { lobby, vanaf: 1 }), /de lobby is dicht gegaan: 30 dagen gebeurde er niets/);
});

test('een plek zonder contact vervalt na 30 dagen, die van de host niet', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { meepraten: [ben, kim] });
  const leden = () => h.hub.db.prepare('SELECT email FROM deelnemers WHERE lobby_id = ? ORDER BY email').all(lobby).map((r) => r.email);
  // Kim houdt contact en Ben niet. De host zegt steeds iets, zodat de lobby open blijft, maar doet dat vanaf zijn eigen plek.
  for (let i = 0; i < 3; i += 1) {
    await dagen(h, 11);
    await h.goed(sanne, 'noteer', { lobby, soort: 'afspraak', tekst: `afspraak ${i}`, van: 'persoon' });
    await h.goed(kim, 'nieuws', { vorm: 'menu' });
  }
  assert.deepEqual(leden(), [kim.email, sanne.email]);
  assert.equal(h.hub.db.prepare('SELECT rol FROM eruit WHERE lobby_id = ? AND wie = ?').get(lobby, ben.email).rol, 'meepraten');
  await h.mis(ben, 'lees', { lobby });
  // Ook een host die nooit meer komt, houdt zijn plek zolang de lobby bestaat.
  for (let i = 0; i < 5; i += 1) { await dagen(h, 8); await h.goed(kim, 'vraag', { lobby, tekst: `vraag ${i}`, van: 'persoon' }); }
  assert.deepEqual(leden(), [kim.email, sanne.email]);
});

const hash = (tekst) => createHash('sha256').update(tekst).digest();
const SLEUTEL = `lob_${'a'.repeat(32)}`;

// Een database zoals de hub van vóór deze ronde die maakte, met twee mensen die samen aan het werk waren.
function oudeDatabase(map, nu) {
  const db = new DatabaseSync(join(map, 'lobby.db'));
  db.exec(readFileSync(new URL('./schema-oud.sql', import.meta.url), 'utf8'));
  const zet = (tabel, rij) => db.prepare(`INSERT INTO ${tabel} (${Object.keys(rij)}) VALUES (${Object.keys(rij).map(() => '?')})`).run(...Object.values(rij));
  zet('sleutels', { id: 'aaaaaa', hash: hash(SLEUTEL), wie: sanne.email, host: 1, gemaakt_op: nu - 90 * DAG, laatst_gebruikt_op: nu - DAG });
  zet('sleutels', { id: 'bbbbbb', hash: hash(`lob_${'b'.repeat(32)}`), wie: ben.email, host: 0, gemaakt_op: nu - 90 * DAG, laatst_gebruikt_op: nu - 40 * DAG });
  // In de tweede deed Sanne vorige week nog iets, Ben al meer dan een maand niet.
  for (const [id, gemaakt, laatst] of [['oudelobb', nu - 60 * DAG, nu - 60 * DAG], ['nieuwelo', nu - 45 * DAG, nu - 3 * DAG]]) {
    zet('lobbys', { id, naam: id, eigenaar: sanne.email, status: 'open', volgend_nummer: 3, gemaakt_op: gemaakt });
    zet('deelnemers', { lobby_id: id, email: sanne.email, rol: 'eigenaar', status: 'actief' });
    zet('deelnemers', { lobby_id: id, email: ben.email, rol: 'meepraten', status: 'actief' });
    zet('regels', {
      lobby_id: id, nummer: 1, soort: 'verdeling', tekst: 'de knop bouwen', van: 'persoon', door: sanne.email, gemaakt_door: sanne.email,
      gemaakt_op: gemaakt, gewijzigd_op: gemaakt, stand: 'klaar', wie: ben.email,
    });
    for (const [soort, door, computer] of [['meedoen', ben.email, 'bbbbbb'], ['verdeling', sanne.email, 'aaaaaa']]) {
      zet('gebeurtenissen', { lobby_id: id, soort, nummer: soort === 'meedoen' ? null : 1, door, computer_id: computer, op: soort === 'meedoen' ? gemaakt : laatst });
    }
  }
  zet('links', { code: 'ABCD2345', lobby_id: 'nieuwelo', rol: 'meepraten', door: sanne.email, gemaakt_op: nu - UUR, verloopt_op: nu + DAG, max: 10 });
  db.close();
}

const inhoud = (db) => Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()
  .map(({ name }) => [name, db.prepare(`SELECT * FROM ${name}`).all()]));

test('een database van vóór deze ronde: alles blijft staan, telt mee, en niets gaat meteen dicht', async (t) => {
  const map = tijdelijk(t);
  const klok = maakKlok();
  oudeDatabase(map, klok());
  const lees = () => {
    const db = new DatabaseSync(join(map, 'lobby.db'));
    const uit = { tabellen: inhoud(db), versie: db.prepare('PRAGMA user_version').get().user_version };
    db.close();
    return uit;
  };
  const voor = lees();
  assert.equal(voor.versie, 4);

  let h = await startHub(t, { LOBBY_DATA: map }, { klok });
  let { totaal } = await h.status();
  assert.deepEqual(totaal, { ais: 4, urenSamen: 1, klussenKlaar: 2, foutGeweerd: 0, lobbys: 2 });
  await h.sluit();
  const na = lees();
  assert.equal(na.versie, 4);
  for (const [tabel, rijen] of Object.entries(voor.tabellen)) assert.deepEqual(na.tabellen[tabel].slice(0, rijen.length), rijen, tabel);
  // De oude lobby was al lang stil: die krijgt eerst een seintje, en niemand verliest zijn plek.
  assert.deepEqual(na.tabellen.lobbys.map((l) => l.status), ['open', 'open']);
  assert.equal(na.tabellen.deelnemers.length, 4);
  assert.deepEqual(na.tabellen.gebeurtenissen.filter((g) => g.soort === 'stil').map((g) => g.lobby_id), ['oudelobb']);

  // Nog een keer openen telt niet dubbel, en de oude sleutel werkt gewoon.
  h = await startHub(t, { LOBBY_DATA: map }, { klok });
  ({ totaal } = await h.status());
  assert.deepEqual([totaal.ais, totaal.urenSamen, totaal.lobbys], [4, 1, 2]);
  const oud = persoon('sanne', { sleutel: SLEUTEL });
  assert.match(await h.goed(oud, 'lees', { lobby: 'nieuwelo' }), /Klaar: #1/);

  // Een week later gaat de oude lobby wel dicht, en vervalt de plek van wie niet meer kwam.
  klok.verder(7 * DAG + UUR);
  await h.status();
  assert.deepEqual(h.hub.db.prepare('SELECT status FROM lobbys ORDER BY gemaakt_op').all().map((l) => l.status), ['gesloten', 'open']);
  assert.deepEqual(h.hub.db.prepare("SELECT email FROM deelnemers WHERE lobby_id = 'nieuwelo'").all().map((r) => r.email), [sanne.email]);
});

test('het lettertype mag een browser houden, en de pagina noemt de naam van de hub', async (t) => {
  const h = await startHub(t, { LOBBY_NAAM: 'De Keukentafel' });
  const r = await h.haal('/letter.woff2');
  const bestand = new URL('../web/letter.woff2', import.meta.url);
  if (existsSync(bestand)) {
    assert.equal(r.status, 200);
    assert.equal(r.koppen['content-type'], 'font/woff2');
    assert.equal(r.koppen['cache-control'], 'public, max-age=31536000, immutable');
    assert.deepEqual(r.body, readFileSync(bestand));
  } else assert.equal(r.status, 404);
  assert.equal((await h.haal('/web/letter.woff2')).status, 404);
  assert.match((await h.haal('/')).tekst, /De Keukentafel/);
});

test('een sleutel die in geen lobby zit, telt niet in de openbare cijfers', async (t) => {
  const h = await startHub(t);
  for (let i = 0; i < 3; i += 1) {
    const { sleutel } = (await h.post('/host', { naam: 'gast' })).json;
    await h.roep({ sleutel, versie: null }, 'lees', {});
  }
  const c = await h.status();
  assert.deepEqual([c.actiefNu, c.aisVandaag, c.totaal.ais, c.totaal.urenSamen], [niets, 0, 0, 0]);
});

test('het drukste moment loopt niet terug binnen het uur', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { meepraten: [ben, kim] });
  h.klok.verder(DAG + 5 * MINUUT);
  for (const wie of [sanne, ben, kim]) await doe(h, wie, lobby);
  h.klok.verder(30 * MINUUT);
  const c = await h.status();
  assert.deepEqual([c.actiefNu, c.aisVandaag, c.drukste], [niets, 3, { aantal: 3, uur: 12 }]);
});
