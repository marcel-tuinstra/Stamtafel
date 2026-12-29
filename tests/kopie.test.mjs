// Versleutelde kopieën heen en terug, en bij een hack alles in één keer intrekken.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { herstel, maakKopie, maakKopieKlok, maakKopieSleutel } from '../src/kopie.mjs';
import { openOpslag } from '../src/opslag.mjs';
import { draai, maakKlok, persoon, project, startHub, tijdelijk, UUR } from './hulp.mjs';

const DAG = 24 * UUR;
const [sanne, ben] = ['sanne', 'ben'].map((n) => persoon(n));
const rechten = (pad) => statSync(pad).mode & 0o777;

// Een database met iets erin, een sleutelpaar en een map voor de kopieën.
async function opzet(t) {
  const map = tijdelijk(t);
  const h = await startHub(t, { LOBBY_DATA: join(map, 'data') });
  await h.lobby(sanne, { naam: 'geheimproject', meepraten: [ben] });
  const sleutelbestand = join(map, 'geheim.pem');
  const sleutel = maakKopieSleutel(sleutelbestand);
  return { h, map, sleutelbestand, kopie: { sleutel, map: join(map, 'kopie') }, tussen: join(map, 'data') };
}

test('een kopie gaat versleuteld weg en komt heel terug, naar een nieuw bestand', async (t) => {
  const { h, map, sleutelbestand, kopie, tussen } = await opzet(t);
  assert.equal(rechten(sleutelbestand), 0o600);
  assert.throws(() => maakKopieSleutel(sleutelbestand), /EEXIST/);
  const gemaakt = await maakKopie(h.hub.db, kopie, { tussen });
  assert.equal(rechten(gemaakt), 0o600);
  const inhoud = readFileSync(gemaakt);
  assert.ok(!inhoud.includes('geheimproject') && !inhoud.includes('SQLite') && !inhoud.includes('voorbeeld.nl'));
  // Van de onversleutelde tussenstap blijft niets staan.
  assert.deepEqual(readdirSync(tussen).filter((n) => n.startsWith('.kopie')), []);
  assert.deepEqual(readdirSync(kopie.map), [gemaakt.split('/').pop()]);

  const doel = join(map, 'terug.db');
  await herstel(gemaakt, sleutelbestand, doel);
  assert.equal(rechten(doel), 0o600);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(doel);
  assert.equal(db.prepare('SELECT naam FROM lobbys').get().naam, 'geheimproject');
  db.close();

  writeFileSync(doel, 'van mij');
  await assert.rejects(herstel(gemaakt, sleutelbestand, doel), /bestaat al/);
  assert.equal(readFileSync(doel, 'utf8'), 'van mij');
});

test('een veranderde byte of een verkeerde sleutel: geen database, ook geen halve', async (t) => {
  const { h, map, sleutelbestand, kopie, tussen } = await opzet(t);
  const gemaakt = await maakKopie(h.hub.db, kopie, { tussen });
  const goed = readFileSync(gemaakt);
  const doel = join(map, 'terug.db');
  const ander = join(map, 'ander.pem');
  maakKopieSleutel(ander);
  await assert.rejects(herstel(gemaakt, ander, doel), /verkeerde sleutel/);
  assert.ok(!existsSync(doel));
  // In de kop, in het midden en in het merkteken achteraan.
  for (const plek of [20, 60, goed.length >> 1, goed.length - 1]) {
    const stuk = Buffer.from(goed);
    stuk[plek] ^= 1;
    writeFileSync(gemaakt, stuk);
    await assert.rejects(herstel(gemaakt, sleutelbestand, doel), /verkeerde sleutel, of het bestand is veranderd/, `byte ${plek}`);
    assert.ok(!existsSync(doel), `byte ${plek}`);
  }
  writeFileSync(gemaakt, goed.subarray(0, 40));
  await assert.rejects(herstel(gemaakt, sleutelbestand, doel), /geen kopie/);
});

test('één kopie per dag, de laatste 14 blijven, en andere bestanden blijven met rust', async (t) => {
  const { h, kopie, tussen } = await opzet(t);
  let nu = Date.UTC(2027, 0, 1, 12);
  const meldingen = [];
  const klok = maakKopieKlok(h.hub.db, kopie, { klok: () => nu, tussen, log: (m) => meldingen.push(m) });
  t.after(klok.stop);
  await klok.kijk();
  // Twintig oude dagen erbij, onder de eigen namen.
  for (let dag = 1; dag <= 20; dag += 1) writeFileSync(join(kopie.map, `lobby-2026-12-${String(dag).padStart(2, '0')}-120000-000.kopie`), 'x');
  writeFileSync(join(kopie.map, 'lobby-met-de-hand.kopie'), 'x');
  writeFileSync(join(kopie.map, 'notitie.txt'), 'x');
  // Later op dezelfde dag komt er geen bij en gaat er niets weg.
  nu += UUR;
  await klok.kijk();
  assert.equal(readdirSync(kopie.map).length, 23);
  nu += DAG;
  await klok.kijk();
  const namen = readdirSync(kopie.map).sort();
  assert.equal(namen.length, 16);
  assert.ok(namen.includes('notitie.txt') && namen.includes('lobby-met-de-hand.kopie'));
  assert.ok(namen[0].startsWith('lobby-2026-12-09-'), namen[0]);
  assert.ok(namen.some((n) => n.startsWith('lobby-2027-01-02-')));
  assert.deepEqual(meldingen, []);
});

test('lukt een kopie niet, dan een regel in het log en de hub draait door', async (t) => {
  const { h, map, kopie, tussen } = await opzet(t);
  const meldingen = [];
  writeFileSync(join(map, 'bezet'), 'x');
  for (const stuk of [{ ...kopie, map: join(map, 'bezet') }, { ...kopie, sleutel: 'A'.repeat(43) }]) {
    const klok = maakKopieKlok(h.hub.db, stuk, { tussen, log: (m) => meldingen.push(m) });
    await klok.kijk();
    await klok.stop();
  }
  assert.equal(meldingen.length, 2);
  assert.ok(meldingen.every((m) => m.startsWith('Kopie maken lukte niet:')));
  assert.deepEqual(readdirSync(tussen).filter((n) => n.startsWith('.kopie')), []);
  assert.equal((await h.status()).ok ?? true, true);
});

test('lobby kopiesleutel, kopie, herstel en alles-intrekken, en daarna weer host worden', async (t) => {
  const map = tijdelijk(t);
  const data = join(map, 'data');
  // De commando's lopen op de echte klok, dus de hub ook.
  const h = await startHub(t, { LOBBY_DATA: data, LOBBY_DOMEINEN: 'voorbeeld.nl' }, { klok: maakKlok(Date.now()) });
  const lobby = await h.lobby(sanne, { naam: 'proef', meepraten: [ben] });
  const link = h.hub.sleutels.maakLink({ lobby, door: sanne.email }).code;
  const { code: koppel } = JSON.parse(await h.goed(sanne, 'computers', { doe: 'erbij', deze: 'mac' }));
  const oud = h.sleutel(sanne);

  const bin = join(project, 'bin', 'lobby.mjs');
  const env = { PATH: process.env.PATH, LOBBY_DATA: data };
  const cli = (extra, ...args) => draai(process.execPath, [bin, ...args], { env: { ...env, ...extra } });

  const sleutelbestand = join(map, 'geheim.pem');
  const gemaakt = await cli({}, 'kopiesleutel', sleutelbestand);
  assert.match(gemaakt.stdout, /^LOBBY_KOPIE_SLEUTEL=[\w-]{43}\n$/);
  assert.match((await cli({}, 'kopiesleutel', sleutelbestand)).stderr, /bestaat al/);
  const instel = { LOBBY_KOPIE_SLEUTEL: gemaakt.stdout.trim().split('=')[1], LOBBY_KOPIE_MAP: join(map, 'kopie') };
  assert.match((await cli({}, 'kopie')).stderr, /Zet eerst LOBBY_KOPIE_SLEUTEL/);
  assert.match((await cli({ LOBBY_KOPIE_MAP: map }, 'kopie')).stderr, /allebei/);
  const uit = await cli(instel, 'kopie');
  const bestand = uit.stdout.match(/^Kopie gemaakt: (.+)\n/)?.[1];
  assert.ok(bestand, uit.stderr);
  const terug = await cli({}, 'herstel', bestand, sleutelbestand, join(map, 'terug.db'));
  assert.equal(terug.code, 0, terug.stderr);

  // Zonder terminal en zonder --ja gebeurt er niets.
  const nee = await cli({}, 'alles-intrekken');
  assert.match(nee.stderr, /typ JA/);
  await h.goed(sanne, 'lees', { lobby });
  const ja = await cli({}, 'alles-intrekken', '--ja');
  assert.equal(ja.code, 0, ja.stderr);
  assert.match(ja.stdout, /- 2 computersleutels\n- [1-9]\d* uitnodigingen\n- 1 koppelcode\n/);

  await h.geweigerd(sanne, /geen toegang meer/);
  await h.geweigerd(ben, /geen toegang meer/);
  for (const code of [link, koppel]) {
    assert.equal((await h.post('/meedoen', { code, naam: 'Kim', koppel: code === koppel })).json.ok, false);
  }
  const db = openOpslag(data);
  t.after(() => db.close());
  for (const [van, waar] of [['sleutels', 'ingetrokken_op IS NULL'], ['links', 'ingetrokken_op IS NULL'], ['sessies', 'host_hash IS NOT NULL']]) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${van} WHERE ${waar}`).get().n, 0, van);
  }

  // Met een nieuwe persoonlijke link is Sanne weer host van de eigen lobby.
  const nieuw = (await cli({}, 'host', sanne.email)).stdout.match(/\/u\/(\S+)/)[1];
  const binnen = (await h.post('/meedoen', { code: nieuw }, { sleutel: oud })).json;
  assert.equal(binnen.ok, true, binnen.tekst);
  const weer = { email: sanne.email, sleutel: binnen.sleutel };
  assert.match(await h.goed(weer, 'lees', { lobby }), /proef/);
  await h.goed(weer, 'sluit', { lobby });
});
