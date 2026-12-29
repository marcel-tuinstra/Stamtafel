import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as wacht } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { maten, schoneBestandsnaam, soortUitBytes } from '../src/beelden.mjs';
import { KapotBeeld, maakSchoon } from '../src/opschonen.mjs';
import { nummer as regelNummer, persoon, sectie, startHub, tijdelijk, UUR, verzoek } from './hulp.mjs';

const DAG = 24 * UUR;
const MB = 1024 * 1024;
const sanne = persoon('sanne');
const daan = persoon('daan');
const kim = persoon('kim');
const noor = persoon('noor');

// --- Kleine testbestanden.

const blok = (naam, data) => {
  const inhoud = Buffer.concat([Buffer.from(naam, 'latin1'), Buffer.from(data)]);
  const uit = Buffer.alloc(inhoud.length + 8);
  uit.writeUInt32BE(inhoud.length - 4, 0);
  inhoud.copy(uit, 4);
  uit.writeUInt32BE(crc32(inhoud), inhoud.length + 4);
  return uit;
};
const PNG_KOP = Buffer.from('89504e470d0a1a0a', 'hex');
const IHDR = blok('IHDR', Buffer.from('00000001000000010802000000', 'hex'));
const png = (...extra) => Buffer.concat([PNG_KOP, IHDR, ...extra, blok('IDAT', deflateSync(Buffer.from([0, 255, 0, 0]))), blok('IEND', [])]);

// Een TIFF met een omschrijving (de "plek") en een draaiing.
function tiff(draaiing) {
  const uit = Buffer.alloc(38);
  uit.write('MM');
  uit.writeUInt16BE(42, 2);
  uit.writeUInt32BE(8, 4);
  uit.writeUInt16BE(2, 8);
  uit.writeUInt16BE(0x10e, 10);
  uit.writeUInt16BE(2, 12);
  uit.writeUInt32BE(12, 14);
  uit.writeUInt32BE(38, 18);
  uit.writeUInt16BE(0x112, 22);
  uit.writeUInt16BE(3, 24);
  uit.writeUInt32BE(1, 26);
  uit.writeUInt16BE(draaiing, 30);
  return Buffer.concat([uit, Buffer.from('GEHEIM-PLEK\0')]);
}

const seg = (merk, data) => {
  const uit = Buffer.alloc(4);
  uit[0] = 0xff;
  uit[1] = merk;
  uit.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([uit, Buffer.from(data)]);
};
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const JFIF = seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\x02\x02GEHEIM-MINI1', 'latin1'));
const SCAN = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78]);
const jpg = ({ draaiing = 6, staart = 'GEHEIM-NA', extra = [] } = {}) => Buffer.concat([
  SOI, JFIF,
  seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff(draaiing)])),
  seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0GEHEIM-XMP', 'latin1')),
  seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01KLEURPROFIEL', 'latin1')),
  seg(0xe2, Buffer.from('MPF\0GEHEIM-MPF', 'latin1')),
  seg(0xed, Buffer.from('Photoshop 3.0\0GEHEIM-IPTC', 'latin1')),
  seg(0xfe, Buffer.from('GEHEIM-COMMENTAAR')),
  ...extra,
  seg(0xdb, Buffer.alloc(65, 1)),
  seg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
  seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), SCAN, EOI, Buffer.from(staart),
]);

const riff = (naam, data) => {
  const kop = Buffer.alloc(8);
  kop.write(naam, 0, 'latin1');
  kop.writeUInt32LE(data.length, 4);
  return Buffer.concat([kop, Buffer.from(data), Buffer.alloc(data.length % 2)]);
};
function webp({ draaiing = 6 } = {}) {
  const delen = Buffer.concat([
    Buffer.from('WEBP'),
    riff('VP8X', [0x2c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    riff('ICCP', Buffer.from('KLEURPROFIEL')),
    riff('VP8 ', Buffer.from([1, 2, 3, 4, 5])),
    riff('EXIF', Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff(draaiing)])),
    riff('XMP ', Buffer.from('GEHEIM-XMP!')),
    riff('GEHM', Buffer.from('GEHEIM-ANDERS')),
  ]);
  const kop = Buffer.alloc(8);
  kop.write('RIFF');
  kop.writeUInt32LE(delen.length, 4);
  return Buffer.concat([kop, delen, Buffer.from('GEHEIM-NA')]);
}

const mp4 = (lengte = 3000) => Buffer.concat([Buffer.from('\0\0\0\x18ftypisom\0\0\x02\0isommp41', 'latin1'), randomBytes(lengte)]);
// Kop, een beeld van 2 bij 2 en wat gegevens, met willekeurige bytes erachter zodat elk bestand anders is.
const gif = () => Buffer.concat([Buffer.from('47494638396102000200000000' + '2c00000000020002000002' + '024c0100', 'hex'), randomBytes(8), Buffer.from([0x3b])]);

const sha = (data) => createHash('sha256').update(data).digest('hex');

// --- Praten met de routes.

function beeldHulp(h) {
  const koppen = (wie, meer = {}) => ({ 'x-lobby-sleutel': h.sleutel(wie), 'x-lobby-versie': wie.versie ?? 'los', ...meer });
  const lees = (res) => {
    try {
      return { status: res.status, ...JSON.parse(res.tekst) };
    } catch {
      return { status: res.status, tekst: res.tekst };
    }
  };
  const json = async (wie, pad, inhoud) => lees(await h.haal(pad, { methode: 'POST', koppen: koppen(wie, { 'content-type': 'application/json' }), body: JSON.stringify(inhoud) }));
  const stuk = async (wie, id, van, data) => lees(await h.haal(`/beeld/stuk?id=${id}&van=${van}`, {
    methode: 'POST', koppen: koppen(wie, { 'content-type': 'application/octet-stream', 'content-length': data.length }), body: data,
  }));
  const haal = (wie, id, van = 0) => h.haal(`/beeld?id=${id}&van=${van}`, { koppen: koppen(wie) });
  const opgave = (data, naam = 'kaart.png', extra = {}) => ({ naam, grootte: data.length, sha256: sha(data), ...extra });
  const begin = (wie, lobby, beelden, extra = {}) => json(wie, '/beeld/begin', { lobby, beelden, ...extra });
  // Alsof de gebruiker voor iedereen ja zei.
  const klaar = (wie, lobby, ids, extra = {}) => json(wie, '/beeld/klaar', { lobby, ids, voor: [sanne, daan, kim, noor].map((p) => p.email), ...extra });

  async function stuur(wie, id, data, maat = 1_000_000) {
    for (let van = 0; van < data.length; van += maat) {
      const uit = await stuk(wie, id, van, data.subarray(van, van + maat));
      assert.equal(uit.ok, true, uit.tekst);
    }
  }

  // Delen zoals de plugin: beginnen, sturen, klaar.
  async function deel(wie, lobby, bestanden, extra = {}) {
    const start = await begin(wie, lobby, bestanden.map(([data, naam, bijschrift]) => opgave(data, naam, bijschrift && { bijschrift })), extra);
    assert.equal(start.ok, true, start.tekst);
    for (const [i, [data]] of bestanden.entries()) {
      assert.ok(start.beelden[i].id, start.beelden[i].tekst);
      await stuur(wie, start.beelden[i].id, data, start.stuk);
    }
    const uit = await klaar(wie, lobby, start.beelden.map((b) => b.id));
    assert.equal(uit.ok, true, uit.tekst);
    return uit.beelden;
  }

  // Een verzoek dat halverwege blijft hangen, om er iets tussen te doen.
  function open(wie, id, van, lengte) {
    let antwoord;
    const klaarMet = new Promise((ok) => { antwoord = ok; });
    const r = http.request({
      host: '127.0.0.1', port: h.poort, method: 'POST', path: `/beeld/stuk?id=${id}&van=${van}`, agent: false,
      headers: { host: new URL(h.instellingen.adres).host, ...koppen(wie, { 'content-type': 'application/octet-stream', 'content-length': lengte }) },
    }, (res) => {
      const delen = [];
      res.on('data', (d) => delen.push(d));
      res.on('end', () => antwoord(JSON.parse(Buffer.concat(delen).toString())));
    });
    r.on('error', () => antwoord(null));
    return { r, klaarMet };
  }

  const rij = (id) => h.hub.db.prepare('SELECT * FROM beelden WHERE id = ?').get(id);
  const bestanden = () => readdirSync(h.hub.beelden.map()).sort();

  return { koppen, json, stuk, haal, opgave, begin, klaar, stuur, deel, open, rij, bestanden };
}

async function opzet(t, opties = {}, env = {}) {
  const h = await startHub(t, env, opties);
  const lobby = await h.lobby(sanne, { meepraten: [daan], meekijken: [kim] });
  return { h, lobby, ...beeldHulp(h) };
}

// --- Delen en halen.

test('delen en halen: in stukken, voor wie in de lobby zit, met de kopregels van een download', async (t) => {
  const o = await opzet(t, { grenzen: { stuk: 40 } });
  const data = png();
  const start = await o.begin(sanne, o.lobby, [o.opgave(data, '../../C:\\Users\\sanne\\kaart.png', { bijschrift: 'de kaart' })]);
  assert.equal(start.ok, true, start.tekst);
  assert.equal(start.stuk, 40);
  assert.deepEqual(start.anderen, [daan.email, kim.email]);
  assert.equal(start.beelden[0].nummer, 'B1');
  const { id } = start.beelden[0];
  // Nog niet klaar: niemand ziet of haalt het.
  await o.stuur(sanne, id, data, 40);
  assert.equal((await o.haal(daan, id)).status, 404);
  const uit = await o.klaar(sanne, o.lobby, [id]);
  assert.equal(uit.ok, true, uit.tekst);
  assert.equal(uit.tot, '2027-02-14');
  assert.deepEqual(uit.mislukt, []);
  assert.equal(uit.beelden[0].naam, 'kaart.png');
  assert.equal(uit.beelden[0].soort, 'image/png');

  const delen = [];
  for (let van = 0; van < data.length; van += 40) {
    const res = await o.haal(kim, id, van);
    assert.equal(res.status, 200, res.tekst);
    assert.equal(res.koppen['content-type'], 'image/png');
    assert.equal(res.koppen['x-beeld-grootte'], String(data.length));
    assert.equal(res.koppen['x-beeld-sha256'], sha(data));
    assert.equal(res.koppen['content-disposition'], 'attachment');
    assert.equal(res.koppen['x-content-type-options'], 'nosniff');
    assert.equal(res.koppen['content-security-policy'], 'sandbox');
    assert.equal(res.koppen['cache-control'], 'no-store');
    assert.equal(res.koppen['set-cookie'], undefined);
    delen.push(res.body);
  }
  assert.ok(Buffer.concat(delen).equals(data));
  // Het pad van de afzender komt nergens terecht.
  assert.deepEqual(o.bestanden(), [id]);
  assert.equal(o.rij(id).naam, 'kaart.png');

  // Nog eens klaar (antwoord kwijt) geeft hetzelfde, zonder tweede bericht.
  const nog = await o.klaar(sanne, o.lobby, [id]);
  assert.equal(nog.ok, true);
  assert.equal(o.h.hub.db.prepare("SELECT count(*) AS n FROM gebeurtenissen WHERE soort = 'beelden'").get().n, 1);
});

test('het soort volgt uit de eerste bytes, niet uit de naam', async (t) => {
  const o = await opzet(t);
  const goed = [[png(), 'image/png'], [jpg(), 'image/jpeg'], [webp(), 'image/webp'], [gif(), 'image/gif'], [mp4(), 'video/mp4'],
    [Buffer.concat([Buffer.from('\0\0\0\x14ftypqt  ', 'latin1'), randomBytes(30)]), 'video/quicktime'],
    [Buffer.concat([Buffer.from('\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x84webm', 'latin1'), randomBytes(30)]), 'video/webm']];
  for (const [data, soort] of goed) assert.equal(soortUitBytes(data), soort);
  const niet = ['<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>', '<!doctype html><script>alert(1)</script>', '%PDF-1.7 niet hier',
    '\0\0\0\x18ftypheic niet dit', '\0\0\0\x18ftypavif niet dit', '\0\0\0\x18ftypM4A  geluid',
    '\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01\x42\x82\x88matroska', 'PK\x03\x04een zipbestand'].map((tekst) => Buffer.from(tekst.padEnd(64, ' '), 'latin1'));
  for (const data of niet) {
    assert.equal(soortUitBytes(data), null, data.toString());
    const start = await o.begin(sanne, o.lobby, [o.opgave(data, 'plaatje.png')]);
    const uit = await o.stuk(sanne, start.beelden[0].id, 0, data);
    assert.equal(uit.reden, 'soort', uit.tekst);
    assert.equal(o.rij(start.beelden[0].id).stand, 'weg');
    assert.equal((await o.stuk(sanne, start.beelden[0].id, 0, data)).reden, 'weg');
  }
  assert.deepEqual(o.bestanden(), []);
  // Een jpg die zich png noemt, heet na afloop jpg.
  const [beeld] = await o.deel(sanne, o.lobby, [[jpg(), 'scherm.png']]);
  assert.equal(beeld.naam, 'scherm.jpg');
});

test('een bestandsnaam wordt alleen de laatste naam, zonder paden en zonder wat Windows niet mag', () => {
  assert.equal(schoneBestandsnaam('/etc/../x/..\\..\\kaart.png'), 'kaart.png');
  assert.equal(schoneBestandsnaam('..'), 'beeld');
  assert.equal(schoneBestandsnaam('.htaccess'), 'htaccess');
  assert.equal(schoneBestandsnaam('CON.png', 'png'), '_CON.png');
  assert.equal(schoneBestandsnaam('lpt1'), '_lpt1');
  assert.equal(schoneBestandsnaam('a<b>:c"d|e?f*g\u0000\u202Eh.png'), 'abcdefgh.png');
  assert.equal(schoneBestandsnaam('punt. . .', 'jpg'), 'punt.jpg');
  assert.ok([...schoneBestandsnaam('x'.repeat(500), 'png')].length <= 80);
  assert.ok(Buffer.byteLength(schoneBestandsnaam('🙂'.repeat(100), 'png')) <= 204);
});

test('liegen over de grootte of de controlesom', async (t) => {
  const o = await opzet(t, { grenzen: { plaatje: 2000, video: 5000, stuk: 3000 } });
  const data = png();
  // Meer sturen dan opgegeven.
  let [{ id }] = (await o.begin(sanne, o.lobby, [{ naam: 'a.png', grootte: 40, sha256: sha(data) }])).beelden;
  assert.equal((await o.stuk(sanne, id, 0, data)).reden, 'groot');
  assert.equal(o.rij(id).stand, 'weg');
  // Minder sturen dan opgegeven.
  [{ id }] = (await o.begin(sanne, o.lobby, [{ naam: 'a.png', grootte: data.length + 10, sha256: sha(data) }])).beelden;
  await o.stuur(sanne, id, data);
  let uit = await o.klaar(sanne, o.lobby, [id]);
  assert.equal(uit.reden, 'mislukt');
  assert.match(uit.tekst, /niet helemaal aangekomen/);
  // Een verkeerde controlesom.
  [{ id }] = (await o.begin(sanne, o.lobby, [{ naam: 'a.png', grootte: data.length, sha256: sha('iets anders') }])).beelden;
  await o.stuur(sanne, id, data);
  uit = await o.klaar(sanne, o.lobby, [id]);
  assert.match(uit.tekst, /controlesom klopt niet/);
  assert.equal(o.rij(id).stand, 'weg');
  assert.equal((await o.haal(daan, id)).status, 404);
  // Een plaatje groter dan een plaatje mag, ook al past het als video.
  const groot = png(blok('tEXt', Buffer.alloc(2500)));
  [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(groot, 'groot.mp4')])).beelden;
  assert.equal((await o.stuk(sanne, id, 0, groot)).reden, 'groot');
  // Groter dan wat ook mag: al bij het begin.
  uit = await o.begin(sanne, o.lobby, [{ naam: 'a.mp4', grootte: 5001, sha256: sha(data) }, { naam: 'b', grootte: -1, sha256: sha(data) },
    { naam: 'c', grootte: 1.5, sha256: sha(data) }, { naam: 'd', grootte: 10, sha256: 'x' }, {}, null]);
  assert.equal(uit.ok, true);
  assert.ok(uit.beelden.every((b) => !b.id && b.tekst), JSON.stringify(uit.beelden));
  // Een te groot stuk komt er niet in.
  [{ id }] = (await o.begin(sanne, o.lobby, [{ naam: 'a.mp4', grootte: 5000, sha256: sha(data) }])).beelden;
  const te = await o.stuk(sanne, id, 0, mp4(4000));
  assert.equal(te.status, 413);
  assert.equal(o.rij(id).ontvangen, 0);
});

test('hetzelfde stuk nog eens mag, iets anders op dezelfde plek niet', async (t) => {
  const o = await opzet(t, { grenzen: { stuk: 100 } });
  const data = mp4(200);
  const [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  assert.equal((await o.stuk(sanne, id, 0, data.subarray(0, 100))).ontvangen, 100);
  assert.deepEqual(await o.stuk(sanne, id, 0, data.subarray(0, 100)), { status: 200, ok: true, ontvangen: 100 });
  let uit = await o.stuk(sanne, id, 0, randomBytes(100));
  assert.equal(uit.reden, 'van');
  assert.equal(uit.ontvangen, 100);
  // Een stuk dat half over wat er al is valt.
  assert.equal((await o.stuk(sanne, id, 50, data.subarray(50, 150))).reden, 'van');
  assert.equal((await o.stuk(sanne, id, 150, data.subarray(150))).reden, 'van');
  assert.equal((await o.stuk(sanne, id, -1, data.subarray(0, 10))).reden, 'veld');
  assert.equal((await o.stuk(sanne, id, 100, Buffer.alloc(0))).reden, 'veld');
  await o.stuk(sanne, id, 100, data.subarray(100, 200));
  await o.stuk(sanne, id, 200, data.subarray(200));
  uit = await o.klaar(sanne, o.lobby, [id]);
  assert.equal(uit.ok, true, uit.tekst);
  assert.ok(readFileSync(join(o.h.hub.beelden.map(), id)).equals(data));
});

test('twee uploads tegelijk naar hetzelfde beeld: de tweede wacht, en het bestand klopt', async (t) => {
  const o = await opzet(t);
  const data = mp4(400);
  const [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  const eerste = o.open(sanne, id, 0, data.length);
  eerste.r.write(data.subarray(0, 50));
  await wacht(100);
  assert.equal((await o.stuk(sanne, id, 0, randomBytes(data.length))).reden, 'bezig');
  // Klaar gaat ook niet zolang er nog geschreven wordt.
  assert.equal((await o.klaar(sanne, o.lobby, [id])).reden, 'mislukt');
  eerste.r.end(data.subarray(50));
  assert.equal((await eerste.klaarMet).ok, true);
  assert.equal((await o.klaar(sanne, o.lobby, [id])).ok, true);
  assert.ok((await o.haal(daan, id)).body.equals(data));

  // Twee keer klaar tegelijk geeft één bericht.
  const [{ id: twee }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'b.mp4')])).beelden;
  await o.stuur(sanne, twee, data);
  const allebei = await Promise.all([o.klaar(sanne, o.lobby, [twee]), o.klaar(sanne, o.lobby, [twee])]);
  assert.ok(allebei.some((u) => u.ok));
  assert.equal(o.h.hub.db.prepare("SELECT count(*) AS n FROM gebeurtenissen WHERE soort = 'beelden'").get().n, 2);
});

test('een afgebroken upload schrijft niets, en kan daarna gewoon verder', async (t) => {
  const o = await opzet(t);
  const data = mp4(400);
  const [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  const half = o.open(sanne, id, 0, data.length);
  half.r.write(data.subarray(0, 200));
  await wacht(100);
  half.r.destroy();
  await wacht(100);
  assert.equal(o.rij(id).ontvangen, 0);
  assert.deepEqual(o.bestanden(), []);
  await o.stuur(sanne, id, data);
  assert.equal((await o.klaar(sanne, o.lobby, [id])).ok, true);
  assert.deepEqual(o.h.logregels.filter((r) => r.includes('Fout in de hub')), []);
});

test('een volle schijf laat niets half achter', async (t) => {
  let vol = false;
  const beeldSchrijf = async (handle, buf, begin, lengte, plek) => {
    if (!vol) return handle.write(buf, begin, lengte, plek);
    await handle.write(buf, begin, Math.floor(lengte / 2), plek);
    throw Object.assign(new Error('vol'), { code: 'ENOSPC' });
  };
  const o = await opzet(t, { beeldSchrijf, grenzen: { stuk: 100 } });
  const data = mp4(200);
  const [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  await o.stuk(sanne, id, 0, data.subarray(0, 100));
  vol = true;
  assert.equal((await o.stuk(sanne, id, 100, data.subarray(100, 200))).reden, 'schijf_vol');
  assert.equal(o.rij(id).ontvangen, 100);
  assert.equal(readFileSync(join(o.h.hub.beelden.map(), id)).length, 100);
  vol = false;
  await o.stuk(sanne, id, 100, data.subarray(100, 200));
  await o.stuk(sanne, id, 200, data.subarray(200));
  assert.equal((await o.klaar(sanne, o.lobby, [id])).ok, true);
  assert.ok(readFileSync(join(o.h.hub.beelden.map(), id)).equals(data));
});

test('een bijna volle schijf weigert bij het begin', async (t) => {
  const o = await opzet(t, { grenzen: { schijfVrij: Number.MAX_SAFE_INTEGER } });
  const uit = await o.begin(sanne, o.lobby, [o.opgave(png())]);
  assert.match(uit.beelden[0].tekst, /schijf van de hub is bijna vol/);
});

// --- Grenzen.

test('half begonnen uploads tellen mee, zodat de grenzen niet te omzeilen zijn', async (t) => {
  const groot = (n, naam = 'a.mp4') => ({ naam, grootte: n, sha256: 'a'.repeat(64) });
  const o = await opzet(t, { grenzen: { perLobby: 10_000, onderwegBytes: 8000, onderweg: 3, perDag: 6 } }, { LOBBY_BEELDEN_MB: '1' });
  // Niets gestuurd, wel geteld: per persoon.
  let uit = await o.begin(sanne, o.lobby, [groot(3000), groot(3000), groot(3000)]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [true, true, false]);
  assert.match(uit.beelden[2].tekst, /half verstuurd/);
  // Per lobby: de ander kan alleen nog wat er over is.
  uit = await o.begin(daan, o.lobby, [groot(3000), groot(3000)]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [true, false]);
  assert.match(uit.beelden[1].tekst, /Deze lobby zit vol.*beeld, doe "weg"/);
  // Na een uur is het half verstuurde weg en is er weer plek.
  o.h.klok.verder(UUR + 1000);
  await o.h.hub.beelden.opruim(true);
  assert.equal(o.h.hub.db.prepare("SELECT count(*) AS n FROM beelden WHERE stand = 'onderweg'").get().n, 0);
  uit = await o.begin(sanne, o.lobby, [groot(10), groot(10), groot(10), groot(10)]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [true, true, true, false]);
  // Per dag tellen ook de weggegooide mee.
  for (const b of uit.beelden.slice(0, 3)) await o.stuk(sanne, b.id, 0, Buffer.alloc(10));
  uit = await o.begin(sanne, o.lobby, [groot(10), groot(10)]);
  assert.match(uit.beelden[1].tekst, /afgelopen dag al 6 beelden/);
  o.h.klok.verder(DAG);
  uit = await o.begin(sanne, o.lobby, [groot(10)]);
  assert.ok(uit.beelden[0].id);
  // Hooguit 20 per keer.
  assert.equal((await o.begin(sanne, o.lobby, Array(21).fill(groot(1)))).reden, 'veld');
});

test('het totaal van de hub geldt over alle lobby\'s, en 0 zet het uit', async (t) => {
  const o = await opzet(t, {}, { LOBBY_BEELDEN_MB: '1' });
  const tweede = await o.h.lobby(noor, { naam: 'ander' });
  const groot = { naam: 'a.mp4', grootte: 700_000, sha256: 'a'.repeat(64) };
  assert.ok((await o.begin(sanne, o.lobby, [groot])).beelden[0].id);
  assert.match((await o.begin(noor, tweede, [groot])).beelden[0].tekst, /De hub zit vol/);

  const uit = await startHub(t, { LOBBY_BEELDEN_MB: '0' });
  const lobby = await uit.lobby(sanne);
  const b = beeldHulp(uit);
  assert.equal((await b.begin(sanne, lobby, [b.opgave(png())])).reden, 'uit');
  assert.equal((await b.json(sanne, '/beeld/zoek', { lobby })).aan, false);
  await assert.rejects(startHub(t, { LOBBY_BEELDEN_MB: 'veel' }), /LOBBY_BEELDEN_MB/);
});

// --- Rechten.

test('alleen wie nu in de lobby zit, en niet gevonden ziet er precies zo uit', async (t) => {
  const o = await opzet(t);
  await o.h.lobby(noor, { naam: 'ander' });
  const [beeld] = await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  const niet = await o.haal(daan, 'x'.repeat(24));
  const vreemd = await o.haal(noor, beeld.id);
  assert.equal(niet.status, 404);
  assert.equal(vreemd.status, 404);
  assert.equal(vreemd.tekst, niet.tekst);
  assert.equal((await o.haal(kim, beeld.id)).status, 200);
  // Uitgenodigd is niet genoeg.
  await o.h.goed(sanne, 'nodig_uit', { lobby: o.lobby, wie: noor.email });
  assert.equal((await o.haal(noor, beeld.id)).tekst, niet.tekst);
  // Meekijken mag niet delen.
  assert.equal((await o.begin(kim, o.lobby, [o.opgave(png())])).reden, 'geen');
  assert.equal((await o.begin(noor, o.lobby, [o.opgave(png())])).reden, 'geen');
  // Zonder sleutel, met een andere herkomst of methode.
  assert.equal((await o.h.haal(`/beeld?id=${beeld.id}`)).status, 403);
  assert.equal((await o.haal({ ...daan, sleutel: 'lob_fout' }, beeld.id)).status, 403);
  assert.equal((await o.h.haal(`/beeld?id=${beeld.id}`, { koppen: o.koppen(daan, { origin: 'https://kwaad.voorbeeld.nl' }) })).status, 403);
  assert.equal((await o.h.haal(`/beeld?id=${beeld.id}`, { methode: 'DELETE', koppen: o.koppen(daan) })).status, 405);
  assert.equal((await o.h.haal('/beeld/begin', { methode: 'POST', koppen: o.koppen(daan, { 'content-type': 'text/plain' }), body: '{}' })).status, 415);
  // Alleen met een koekje kom je er niet in.
  assert.equal((await o.h.haal(`/beeld?id=${beeld.id}`, { koppen: { cookie: `beheer=${o.h.sleutel(daan)}` } })).status, 403);
});

test('uit de lobby gezet: meteen geen beeld meer, ook halverwege', async (t) => {
  const o = await opzet(t);
  const [beeld] = await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  const data = mp4(400);
  const [{ id }] = (await o.begin(daan, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  const [{ id: twee }] = (await o.begin(daan, o.lobby, [o.opgave(data, 'b.mp4')])).beelden;
  await o.stuur(daan, twee, data);
  // Het stuk is onderweg terwijl de eigenaar hem eruit zet.
  const half = o.open(daan, id, 0, data.length);
  half.r.write(data.subarray(0, 100));
  await wacht(100);
  await o.h.goed(sanne, 'nodig_uit', { lobby: o.lobby, wie: daan.email, rol: 'geen' });
  half.r.end(data.subarray(100));
  assert.equal((await half.klaarMet).reden, 'weg');
  assert.equal(o.rij(id).ontvangen, 0);
  assert.equal((await o.stuk(daan, id, 0, data)).reden, 'weg');
  assert.equal((await o.klaar(daan, o.lobby, [twee])).reden, 'geen');
  assert.equal((await o.haal(daan, beeld.id)).status, 404);
  assert.equal((await o.json(daan, '/beeld/zoek', { lobby: o.lobby, nummers: ['B1'] })).reden, 'geen');
  assert.match(await o.h.mis(daan, 'beeld', { lobby: o.lobby, doe: 'haal', nummers: ['B1'] }), /geen toegang/);
  assert.equal(o.h.hub.db.prepare("SELECT count(*) AS n FROM gebeurtenissen WHERE soort = 'beelden'").get().n, 1);
});

test('terug naar meekijken halverwege: niet meer sturen, wel nog halen', async (t) => {
  const o = await opzet(t);
  const data = mp4(400);
  const [{ id }] = (await o.begin(daan, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  await o.stuk(daan, id, 0, data.subarray(0, 100));
  await o.h.goed(sanne, 'nodig_uit', { lobby: o.lobby, wie: daan.email, rol: 'meekijken' });
  assert.equal((await o.stuk(daan, id, 100, data.subarray(100))).reden, 'weg');
});

test('andermans upload is niet van jou, ook niet op je andere computer', async (t) => {
  const o = await opzet(t);
  const data = mp4(100);
  const [{ id }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  const andere = persoon('sanne', { computer: 'pc', kenmerk: 'pc' });
  assert.equal((await o.stuk(daan, id, 0, data)).reden, 'weg');
  assert.equal((await o.stuk(andere, id, 0, data)).reden, 'weg');
  await o.stuur(sanne, id, data);
  assert.equal((await o.klaar(daan, o.lobby, [id])).reden, 'mislukt');
  assert.equal((await o.klaar(andere, o.lobby, [id])).reden, 'mislukt');
  assert.equal((await o.klaar(sanne, o.lobby, [id])).ok, true);
});

test('ingetrokken sleutels, alles intrekken en een nieuwe sessie', async (t) => {
  const o = await opzet(t);
  const [beeld] = await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  const data = mp4(400);
  const [{ id }] = (await o.begin(daan, o.lobby, [o.opgave(data, 'a.mp4')])).beelden;
  await o.stuk(daan, id, 0, data.subarray(0, 100));
  // Een nieuwe sessie: iedereen behalve de eigenaar eruit.
  await o.h.goed({ ...sanne, versie: '16-abcdefabcdef' }, 'beheer', { lobby: o.lobby, doe: 'nieuwe_sessie', apart: true });
  assert.equal((await o.haal(daan, beeld.id)).status, 404);
  assert.equal((await o.haal(kim, beeld.id)).status, 404);
  assert.equal((await o.stuk(daan, id, 100, data.subarray(100))).reden, 'weg');
  assert.equal((await o.haal(sanne, beeld.id)).status, 200);
  // lobby weg <id>: de sleutel van één computer.
  const sleutelId = o.h.hub.db.prepare('SELECT id FROM sleutels WHERE wie = ?').get(daan.email).id;
  o.h.hub.sleutels.trekIn(sleutelId);
  assert.equal((await o.haal(daan, beeld.id)).status, 403);
  assert.equal((await o.stuk(daan, id, 100, data.subarray(100))).status, 403);
  // alles-intrekken, ook terwijl een stuk onderweg is.
  const [{ id: eigen }] = (await o.begin(sanne, o.lobby, [o.opgave(data, 'b.mp4')])).beelden;
  const half = o.open(sanne, eigen, 0, data.length);
  half.r.write(data.subarray(0, 100));
  await wacht(100);
  o.h.hub.sleutels.allesIntrekken();
  half.r.end(data.subarray(100));
  assert.equal((await half.klaarMet).ok, false);
  assert.equal(o.rij(eigen).ontvangen, 0);
  assert.equal((await o.haal(sanne, beeld.id)).status, 403);
});

// --- Verborgen gegevens.

async function schoon(t, soort, data) {
  const map = tijdelijk(t);
  const [bron, doel] = [join(map, 'bron'), join(map, 'doel')];
  writeFileSync(bron, data);
  await maakSchoon(soort, bron, doel, data.length);
  return readFile(doel);
}

test('jpg: plek, XMP, IPTC en commentaar eruit, draaiing en kleurprofiel blijven', async (t) => {
  const uit = await schoon(t, 'image/jpeg', jpg());
  assert.doesNotMatch(uit.toString('latin1'), /GEHEIM/);
  assert.match(uit.toString('latin1'), /ICC_PROFILE\0\x01\x01KLEURPROFIEL/);
  assert.match(uit.toString('latin1'), /JFIF\0/);
  // De draaiing staat er nog, in een nieuw klein blok.
  const exif = uit.indexOf('Exif\0\0');
  assert.ok(exif > 0);
  assert.equal(uit.readUInt16BE(exif + 6 + 18), 6);
  assert.ok(uit.includes(SCAN));
  assert.ok(uit.subarray(-2).equals(EOI));
  // Recht: dan is er niets van Exif nodig.
  assert.equal((await schoon(t, 'image/jpeg', jpg({ draaiing: 1 }))).includes('Exif'), false);
  // Nog eens opschonen verandert niets.
  assert.ok((await schoon(t, 'image/jpeg', uit)).equals(uit));
  // Twee scans (progressief) en een afgekapte scan.
  const scans = Buffer.concat([jpg().subarray(0, jpg().indexOf(SCAN) + SCAN.length), seg(0xfe, Buffer.from('GEHEIM')), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), SCAN, EOI]);
  const twee = await schoon(t, 'image/jpeg', scans);
  assert.doesNotMatch(twee.toString('latin1'), /GEHEIM/);
  assert.equal(twee.indexOf(SCAN) !== twee.lastIndexOf(SCAN), true);
  const af = await schoon(t, 'image/jpeg', jpg().subarray(0, jpg().indexOf(SCAN) + 5));
  assert.ok(af.subarray(-2).equals(EOI));
});

test('png: tekst, tijd en eXIf eruit, draaiing en kleur blijven', async (t) => {
  const data = Buffer.concat([png(blok('iCCP', 'KLEURPROFIEL\0\0x'), blok('tEXt', 'Comment\0GEHEIM-TEKST'), blok('zTXt', 'GEHEIM'), blok('iTXt', 'XML:com.adobe.xmp\0GEHEIM-XMP'),
    blok('tIME', Buffer.alloc(7)), blok('eXIf', tiff(8)), blok('prVt', 'GEHEIM-EIGEN')), Buffer.from('GEHEIM-NA')]);
  const uit = await schoon(t, 'image/png', data);
  assert.doesNotMatch(uit.toString('latin1'), /GEHEIM|tIME/);
  assert.match(uit.toString('latin1'), /KLEURPROFIEL/);
  const exif = uit.indexOf('eXIf');
  assert.ok(exif > 0);
  assert.equal(uit.readUInt16BE(exif + 4 + 18), 8);
  const eind = exif + 4 + uit.readUInt32BE(exif - 4);
  assert.equal(uit.readUInt32BE(eind), crc32(uit.subarray(exif, eind)));
  assert.ok((await schoon(t, 'image/png', uit)).equals(uit));
  assert.ok((await schoon(t, 'image/png', png())).equals(png()));
  // Een onbekend blok dat nodig is om te tekenen: dan weten we niet wat we weggooien.
  await assert.rejects(schoon(t, 'image/png', png(blok('ABCD', 'x'))), KapotBeeld);
});

test('webp: EXIF en XMP eruit, de vlaggen en lengtes kloppen weer', async (t) => {
  const uit = await schoon(t, 'image/webp', webp());
  assert.doesNotMatch(uit.toString('latin1'), /GEHEIM/);
  assert.match(uit.toString('latin1'), /KLEURPROFIEL/);
  assert.equal(uit.readUInt32LE(4), uit.length - 8);
  const vp8x = uit.indexOf('VP8X') + 8;
  assert.equal(uit[vp8x], 0x28);
  const exif = uit.indexOf('EXIF') + 8;
  assert.equal(uit.readUInt16BE(exif + 18), 6);
  assert.equal(uit.includes('XMP '), false);
  const recht = await schoon(t, 'image/webp', webp({ draaiing: 1 }));
  assert.equal(recht[recht.indexOf('VP8X') + 8], 0x20);
  assert.equal(recht.includes('EXIF'), false);
  assert.ok((await schoon(t, 'image/webp', uit)).equals(uit));
});

test('kapotte jpg, png en webp geven een weigering, nooit een andere fout of een vastloper', async (t) => {
  const map = tijdelijk(t);
  const [bron, doel] = [join(map, 'bron'), join(map, 'doel')];
  // Vaste reeks toevalsgetallen, zodat een fout opnieuw te zien is.
  let zaad = 7;
  const toeval = (n) => {
    zaad = (zaad * 48271) % 2147483647;
    return zaad % n;
  };
  const probeer = async (soort, data) => {
    writeFileSync(bron, data);
    try {
      await maakSchoon(soort, bron, doel, data.length);
      return await readFile(doel);
    } catch (e) {
      assert.ok(e instanceof KapotBeeld, `${soort} ${data.toString('hex')}: ${e.stack}`);
      return null;
    }
  };
  const voorbeelden = [['image/jpeg', jpg()], ['image/png', png(blok('tEXt', 'GEHEIM'), blok('eXIf', tiff(3)))], ['image/webp', webp()]];
  for (const [soort, goed] of voorbeelden) {
    // Afgekapt op elke plek: geweigerd, of zonder verborgen gegevens.
    for (let n = 0; n < goed.length; n += 1) {
      const uit = await probeer(soort, goed.subarray(0, n));
      if (uit) assert.doesNotMatch(uit.toString('latin1'), /GEHEIM/, `${soort} afgekapt op ${n}`);
    }
    for (let i = 0; i < 400; i += 1) {
      let data = Buffer.from(goed);
      for (let keer = toeval(4) + 1; keer; keer -= 1) {
        const plek = toeval(data.length);
        if (toeval(3) === 0) data = Buffer.concat([data.subarray(0, plek), Buffer.from([0xff, toeval(256), 0xff, 0xff]), data.subarray(plek)]);
        else data[plek] = [0, 0xff, 0x7f, toeval(256)][toeval(4)];
      }
      await probeer(soort, data);
    }
  }
  // Lengtes die niet kunnen.
  for (const data of [Buffer.concat([SOI, Buffer.from([0xff, 0xe1, 0, 0])]), Buffer.concat([SOI, Buffer.from([0xff, 0xe1, 0xff, 0xff])]), SOI, Buffer.concat([SOI, EOI])]) {
    assert.equal(await probeer('image/jpeg', data), null);
  }
  assert.equal(await probeer('image/png', Buffer.concat([PNG_KOP, IHDR, Buffer.from('ffffffff49444154', 'hex')])), null);
  assert.equal(await probeer('image/webp', Buffer.from('RIFF\xff\xff\xff\xffWEBPVP8 \xff\xff\xff\xff', 'latin1')), null);
});

test('een kapot plaatje wordt geweigerd bij klaar, de rest gaat door', async (t) => {
  const o = await opzet(t);
  const kapot = Buffer.concat([PNG_KOP, IHDR, randomBytes(60)]);
  const start = await o.begin(sanne, o.lobby, [o.opgave(kapot, 'kapot.png'), o.opgave(jpg(), 'goed.jpg')]);
  await o.stuur(sanne, start.beelden[0].id, kapot);
  await o.stuur(sanne, start.beelden[1].id, jpg());
  const uit = await o.klaar(sanne, o.lobby, start.beelden.map((b) => b.id));
  assert.equal(uit.ok, true, uit.tekst);
  assert.equal(uit.beelden.length, 1);
  assert.equal(uit.mislukt[0].nummer, 'B1');
  assert.match(uit.mislukt[0].tekst, /beschadigd/);
  assert.equal(o.rij(start.beelden[0].id).stand, 'weg');
  // Wat de lobby krijgt, is de schone versie, met de controlesom daarvan.
  const res = await o.haal(daan, start.beelden[1].id);
  assert.doesNotMatch(res.body.toString('latin1'), /GEHEIM/);
  assert.equal(res.koppen['x-beeld-sha256'], sha(res.body));
  assert.equal(uit.beelden[0].sha256, sha(res.body));
  assert.equal(uit.beelden[0].grootte, res.body.length);
  assert.deepEqual(o.bestanden(), [start.beelden[1].id]);
});

test('een groot plaatje met heel veel kleine blokjes houdt de hub niet op', async (t) => {
  const blokjes = Buffer.concat(Array(200_000).fill(seg(0xfe, Buffer.alloc(0))));
  const scan = Buffer.alloc(8 * MB, 0xff);
  const data = Buffer.concat([SOI, blokjes, seg(0xc0, Buffer.from([8, 0, 1, 0, 1, 1, 1, 0x11, 0])), seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), scan, EOI]);
  const meter = monitorEventLoopDelay({ resolution: 10 });
  meter.enable();
  await schoon(t, 'image/jpeg', data);
  await schoon(t, 'image/png', png(...Array(100_000).fill(blok('tEXt', 'x'))));
  meter.disable();
  assert.ok(meter.max < 500e6, `de hoofdlus stond ${Math.round(meter.max / 1e6)} ms stil`);
});

// --- Nieuws, dossier en de tool.

test('één bericht per keer delen, met hoe je ze haalt, en het dossier zegt waar ze bij horen', async (t) => {
  const o = await opzet(t);
  const taak = regelNummer(await o.h.goed(sanne, 'noteer', { lobby: o.lobby, soort: 'verdeling', tekst: 'de kaart maken', van: 'persoon', wie: daan.email }));
  const vraag = regelNummer(await o.h.goed(sanne, 'vraag', { lobby: o.lobby, tekst: 'klopt de kaart?', van: 'ai', voor: daan.email }));
  await o.h.goed(daan, 'lees', { lobby: o.lobby, wat: 'alles' });
  const eerst = await o.h.goed(daan, 'nieuws', { lobby: o.lobby });
  assert.doesNotMatch(eerst, /beelden/);
  await o.deel(sanne, o.lobby, [[png(), 'a.png', 'kaart'], [jpg(), 'b.jpg', 'colosseum']], { bij: taak });
  await o.deel(sanne, o.lobby, [[gif(), 'c.gif', 'zonder taak']]);
  await o.deel(sanne, o.lobby, [[png(), 'foutmelding.png']], { bij: vraag });

  const nieuws = await o.h.goed(daan, 'nieuws', { lobby: o.lobby });
  assert.match(nieuws, new RegExp(`\\[beelden bij #${taak}\\] van sanne@voorbeeld\\.nl.*voor jou\\. Halen: beeld met doe "haal".*2 beelden \\(B1-B2\\): B1 kaart, B2 colosseum`));
  assert.match(nieuws, /\[beelden\] van sanne@voorbeeld\.nl\. Halen.*1 beeld: B3 zonder taak/);
  assert.match(nieuws, /B4 foutmelding\.png/);
  assert.doesNotMatch(nieuws, /#null/);
  // Terugkijken geeft hetzelfde.
  assert.match(await o.h.goed(daan, 'lees', { lobby: o.lobby, vanaf: 1 }), /1 beeld: B3 zonder taak/);

  const kort = await o.h.goed(daan, 'lees', { lobby: o.lobby });
  assert.match(sectie(kort, 'Verdeling'), /beelden: B1, B2/);
  assert.match(sectie(kort, 'Open vragen'), /beelden: B4/);
  assert.match(kort, /Beelden: B1-B4\. Halen/);
  const alles = await o.h.goed(daan, 'lees', { lobby: o.lobby, wat: 'alles' });
  assert.match(sectie(alles, 'Beelden'), /B1 \(.*\) png, 1 kB, bij #\d+, tot 14 februari: kaart/);
  assert.match(sectie(alles, 'Beelden'), /B3 \(.*\) gif, 1 kB, tot 14 februari: zonder taak/);
  assert.match(await o.h.goed(daan, 'lees', { lobby: o.lobby, nummer: taak }), /beelden: B1, B2/);

  // De plugin: welke nummers zijn dit?
  const zoek = await o.json(daan, '/beeld/zoek', { lobby: o.lobby, nummers: ['B1', 'b3', 'B9'] });
  assert.equal(zoek.ok, true, zoek.tekst);
  assert.deepEqual(zoek.beelden.map((b) => [b.nummer, b.van, b.bij, b.tot]), [['B1', sanne.email, taak, '2027-02-14'], ['B3', sanne.email, null, '2027-02-14']]);
  assert.deepEqual(zoek.mislukt, [{ nummer: 'B9', tekst: 'B9 is er niet (meer).' }]);
  assert.deepEqual(zoek.anderen, [kim.email, sanne.email]);
});

test('een video met losse beelden erbij: zoek geeft ze samen', async (t) => {
  const o = await opzet(t);
  await o.deel(sanne, o.lobby, [[mp4(), 'a.mp4', 'het slepen']]);
  await o.deel(sanne, o.lobby, [[png(), 'a.png', 'video B1, 0:03'], [png(), 'b.png', 'iets anders']]);
  const zoek = await o.json(daan, '/beeld/zoek', { lobby: o.lobby, nummers: ['B1'] });
  assert.deepEqual(zoek.beelden[0].beeldjes, ['B2']);
});

test('een oudere plugin hoort dat hij eerst moet bijwerken', async (t) => {
  const o = await opzet(t);
  const oud = { ...daan, versie: '15-abcdefabcdef' };
  // Een plugin meldt een chat aan: daaraan ziet de hub dat er een plugin is.
  await o.h.goed(oud, 'nieuws', { lobby: o.lobby, vorm: 'wek', sessie: 'daan-1', koppel: true });
  await o.deel(sanne, o.lobby, [[png(), 'a.png', 'kaart']]);
  assert.match(await o.h.goed(oud, 'nieuws', { lobby: o.lobby, sessie: 'daan-1' }), /Ophalen kan na het bijwerken van de lobby-plugin\..*B1 kaart/);
  assert.match(await o.h.mis(oud, 'beeld', { lobby: o.lobby, doe: 'deel', paden: ['/tmp/a.png'] }), /na het bijwerken/);
  assert.match(await o.h.goed({ ...daan, versie: '16-abcdefabcdef' }, 'lees', { lobby: o.lobby }), /Halen: beeld met doe "haal"/);
});

test('met een taak of vraag wekt het dezelfde persoon, los gedeeld niemand', async (t) => {
  const o = await opzet(t);
  const taak = regelNummer(await o.h.goed(sanne, 'noteer', { lobby: o.lobby, soort: 'verdeling', tekst: 'de kaart maken', van: 'persoon', wie: daan.email }));
  const wek = async (wie, sessie, extra = {}) => JSON.parse(await o.h.goed(wie, 'nieuws', { lobby: o.lobby, vorm: 'wek', sessie, ...extra }));
  await wek(daan, 'daan-1', { koppel: true });
  await wek(kim, 'kim-1', { koppel: true });
  // Wat er al was, is gelezen en verwerkt.
  await o.h.goed(daan, 'nieuws', { lobby: o.lobby, sessie: 'daan-1' });
  await o.h.goed(kim, 'nieuws', { lobby: o.lobby, sessie: 'kim-1' });
  await o.deel(sanne, o.lobby, [[png(), 'a.png', 'los']]);
  assert.equal((await wek(daan, 'daan-1')).tot, 0);
  await o.deel(sanne, o.lobby, [[png(), 'b.png', 'bij de taak']], { bij: taak });
  const uit = await wek(daan, 'daan-1');
  assert.ok(uit.tot > 0, JSON.stringify(uit));
  assert.deepEqual(uit.van, [sanne.email]);
  assert.equal((await wek(kim, 'kim-1')).tot, 0);
  // Is de taak klaar, dan wekt een beeld erbij niet meer.
  await o.h.goed(daan, 'nieuws', { lobby: o.lobby, sessie: 'daan-1' });
  await o.h.goed(daan, 'noteer', { lobby: o.lobby, soort: 'verdeling', nummer: taak, stand: 'klaar', van: 'ai' });
  await o.deel(sanne, o.lobby, [[png(), 'c.png', 'na afloop']], { bij: taak });
  assert.equal((await wek(daan, 'daan-1')).tot, 0);
});

test('de tool: halen geeft plaatjes, delen vraagt de plugin, weghalen mag de deler of de eigenaar', async (t) => {
  const o = await opzet(t);
  await o.deel(daan, o.lobby, [[png(), 'a.png', 'kaart'], [mp4(), 'b.mp4', 'slepen']]);
  await o.deel(sanne, o.lobby, [[gif(), 'c.gif', 'van sanne']]);
  const haal = async (wie, nummers) => (await o.h.mcp('tools/call', { name: 'beeld', arguments: { lobby: o.lobby, doe: 'haal', nummers } }, wie)).json.result;
  let uit = await haal(kim, ['B1', 'B2']);
  assert.equal(uit.isError, undefined);
  assert.deepEqual(uit.content.map((c) => c.type), ['text', 'image']);
  assert.equal(uit.content[1].mimeType, 'image/png');
  assert.ok(Buffer.from(uit.content[1].data, 'base64').equals(png()));
  assert.match(uit.content[0].text, /begin lobbytekst[\s\S]*B1 .*: kaart[\s\S]*video halen kan alleen met de lobby-plugin/);
  uit = await haal(kim, ['B9']);
  assert.equal(uit.isError, true);

  assert.match(await o.h.mis(kim, 'beeld', { lobby: o.lobby, doe: 'deel', paden: ['/tmp/a.png'] }), /lobby-plugin/);
  assert.match(await o.h.mis(sanne, 'beeld', { lobby: o.lobby, doe: 'haal' }), /nummers/);
  assert.match(await o.h.mis(sanne, 'beeld', { lobby: o.lobby, doe: 'haal', nummers: ['kaart'] }), /nummers/);
  assert.match(await o.h.mis(sanne, 'beeld', { lobby: o.lobby, doe: 'haal', nummers: 'B1' }), /nummers/);

  // Kim deelde niets en is geen eigenaar.
  assert.match(await o.h.mis(kim, 'beeld', { lobby: o.lobby, doe: 'weg', nummers: ['B1'] }), /Alleen die persoon of de eigenaar/);
  assert.match(await o.h.mis(daan, 'beeld', { lobby: o.lobby, doe: 'weg', nummers: ['B3'] }), /Alleen die persoon of de eigenaar/);
  assert.equal(await o.h.goed(daan, 'beeld', { lobby: o.lobby, doe: 'weg', nummers: ['B1'] }), 'B1 is weggehaald.');
  assert.match(await o.h.goed(sanne, 'beeld', { lobby: o.lobby, doe: 'weg', nummers: ['B2', 'B3', 'B1'] }), /B2-B3 zijn weggehaald\.\nB1 is er niet/);
  assert.deepEqual(o.bestanden(), []);
  assert.equal((await o.json(daan, '/beeld/zoek', { lobby: o.lobby, nummers: ['B1'] })).mislukt.length, 1);
  // Een nummer komt nooit terug.
  const [vier] = await o.deel(sanne, o.lobby, [[png(), 'd.png']]);
  assert.equal(vier.nummer, 'B4');
});

test('geheimen in een naam of bijschrift komen er niet in', async (t) => {
  const o = await opzet(t);
  const sleutel = o.h.sleutel(daan);
  const uit = await o.begin(sanne, o.lobby, [o.opgave(png(), 'a.png', { bijschrift: `de sleutel is ${sleutel}` }), o.opgave(png(), `${sleutel}.png`),
    o.opgave(png(), 'b.png', { bijschrift: 'x'.repeat(201) }), o.opgave(png(), 'c.png', { bijschrift: 'met <tag> en\nregel' })]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [false, false, false, true]);
  assert.doesNotMatch(JSON.stringify(uit), new RegExp(sleutel));
  assert.equal(o.rij(uit.beelden[3].id).bijschrift, 'met ‹tag› en regel');
});

test('delen en halen tellen als iets doen', async (t) => {
  const o = await opzet(t);
  o.h.klok.verder(2 * UUR);
  assert.equal((await o.h.status()).actiefNu.Claude + (await o.h.status()).actiefNu.Anders, 0);
  await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  const som = async () => Object.values((await o.h.status()).actiefNu).reduce((a, b) => a + b, 0);
  assert.equal(await som(), 1);
  await o.haal(daan, o.h.hub.db.prepare('SELECT id FROM beelden').get().id);
  assert.equal(await som(), 2);
});

// --- Opruimen.

test('na 30 dagen weg, na 7 dagen dicht ook, en het bestand gaat mee', async (t) => {
  const o = await opzet(t);
  const [oud] = await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  o.h.klok.verder(29 * DAG);
  await o.h.goed(sanne, 'vraag', { lobby: o.lobby, tekst: 'nog bezig?', van: 'ai' });
  assert.equal((await o.haal(daan, oud.id)).status, 200);
  o.h.klok.verder(DAG + 1000);
  // Ook zonder opruimen is het meteen niet meer te halen.
  assert.equal((await o.haal(daan, oud.id)).status, 404);
  await o.h.hub.beelden.opruim(true);
  assert.equal(o.rij(oud.id).stand, 'weg');
  assert.deepEqual(o.bestanden(), []);

  const [nieuw] = await o.deel(sanne, o.lobby, [[png(), 'b.png']]);
  await o.h.goed(sanne, 'sluit', { lobby: o.lobby });
  o.h.klok.verder(6 * DAG);
  assert.equal((await o.haal(daan, nieuw.id)).status, 200);
  assert.equal((await o.begin(sanne, o.lobby, [o.opgave(png())])).reden, 'geen');
  o.h.klok.verder(DAG + 1000);
  assert.equal((await o.haal(daan, nieuw.id)).status, 404);
  await o.h.hub.beelden.opruim(true);
  assert.deepEqual(o.bestanden(), []);
  // De rij telt nog even mee en gaat daarna ook.
  o.h.klok.verder(31 * DAG);
  await o.h.hub.beelden.opruim(true);
  assert.equal(o.h.hub.db.prepare('SELECT count(*) AS n FROM beelden').get().n, 0);
});

test('losse bestanden, rijen zonder bestand en een verwijderde lobby', async (t) => {
  const o = await opzet(t);
  const [een, twee] = await o.deel(sanne, o.lobby, [[png(), 'a.png'], [gif(), 'b.gif']]);
  const map = o.h.hub.beelden.map();
  const [oud, vers, schoonOud] = ['o'.repeat(24), 'v'.repeat(24), `${een.id}.schoon`];
  for (const naam of [oud, vers, schoonOud, 'leesmij.txt']) writeFileSync(join(map, naam), 'x');
  const eerder = new Date(Date.now() - 2 * UUR);
  for (const naam of [oud, schoonOud, 'leesmij.txt', een.id]) utimesSync(join(map, naam), eerder, eerder);
  rmSync(join(map, twee.id));
  await o.h.hub.beelden.opruim(true);
  assert.deepEqual(o.bestanden(), [een.id, 'leesmij.txt', vers].sort());
  assert.equal(o.rij(twee.id).stand, 'weg');
  // De lobby is weg: dan de beelden ook.
  o.h.hub.db.exec('PRAGMA foreign_keys = OFF');
  o.h.hub.db.prepare('DELETE FROM lobbys WHERE id = ?').run(o.lobby);
  await o.h.hub.beelden.opruim(true);
  assert.equal(o.rij(een.id), undefined);
  assert.equal(o.h.hub.db.prepare('SELECT count(*) AS n FROM beeld_tellers').get().n, 0);
  assert.equal(existsSync(join(map, een.id)), false);
});

test('op schijf: rechten op de map, en na een herstart is alles er nog', async (t) => {
  const data = tijdelijk(t);
  const h = await startHub(t, { LOBBY_DATA: data });
  const lobby = await h.lobby(sanne, { meepraten: [daan] });
  const b = beeldHulp(h);
  const [beeld] = await b.deel(sanne, lobby, [[png(), 'a.png']]);
  const half = (await b.begin(sanne, lobby, [b.opgave(mp4(), 'b.mp4')])).beelden[0];
  await b.stuk(sanne, half.id, 0, mp4().subarray(0, 100));
  const map = join(data, 'beelden');
  if (process.platform !== 'win32') {
    const { statSync } = await import('node:fs');
    assert.equal(statSync(map).mode & 0o777, 0o700);
    assert.equal(statSync(join(map, beeld.id)).mode & 0o777, 0o600);
    assert.equal(statSync(join(map, half.id)).mode & 0o777, 0o600);
  }
  const sleutel = h.sleutel(daan);
  await h.sluit();
  assert.ok(existsSync(join(map, beeld.id)));
  const weer = await startHub(t, { LOBBY_DATA: data }, { klok: h.klok });
  const res = await beeldHulp(weer).haal({ ...daan, sleutel }, beeld.id);
  assert.equal(res.status, 200, res.tekst);
  assert.ok(res.body.equals(png()));
});

test('een database van een oudere hub krijgt de tabellen erbij en blijft versie 4', async (t) => {
  const data = tijdelijk(t);
  const oud = new DatabaseSync(join(data, 'lobby.db'));
  oud.exec(readFileSync(new URL('./schema-oud.sql', import.meta.url), 'utf8'));
  oud.close();
  const h = await startHub(t, { LOBBY_DATA: data });
  const lobby = await h.lobby(sanne);
  await beeldHulp(h).deel(sanne, lobby, [[png(), 'a.png']]);
  assert.equal(h.hub.db.prepare('PRAGMA user_version').get().user_version, 4);
  // Een oudere hub mag de tabellen negeren: niets verwijst ernaar of vanuit ze terug.
  for (const tabel of ['beelden', 'beeld_tellers']) assert.deepEqual(h.hub.db.prepare(`PRAGMA foreign_key_list(${tabel})`).all(), []);
});

test('een tijdelijke map gaat bij stoppen weg', async (t) => {
  const o = await opzet(t);
  await o.deel(sanne, o.lobby, [[png(), 'a.png']]);
  const map = o.h.hub.beelden.map();
  await o.h.sluit();
  assert.equal(existsSync(map), false);
});

test('de tool staat in de lijst met lijstvelden', async (t) => {
  const h = await startHub(t);
  const { tools } = (await h.mcp('tools/list', {}, sanne)).json.result;
  const beeld = tools.find((tool) => tool.name === 'beeld');
  assert.deepEqual(beeld.inputSchema.properties.paden.type, 'array');
  assert.deepEqual(beeld.inputSchema.properties.nummers.items.type, 'string');
  assert.deepEqual(beeld.inputSchema.required, ['doe']);
  assert.ok(await verzoek(h.poort, { pad: '/beeld', koppen: { host: new URL(h.instellingen.adres).host } }));
});

// --- Wie er bij komt.

const statusVan = (o, ids) => ids.map((id) => o.rij(id).stand);
const gebeurd = (o) => o.h.hub.db.prepare("SELECT count(*) AS n FROM gebeurtenissen WHERE soort = 'beelden'").get().n;

test('klaar wil een ja voor iedereen die erbij zit: eerder deelt de hub niets, en wat aankwam blijft staan', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne);
  const o = { h, lobby, ...beeldHulp(h) };
  const data = jpg();
  const start = await o.begin(sanne, lobby, [o.opgave(data, 'a.jpg')], { voor: [] });
  assert.deepEqual([start.anderen, start.nieuw], [[], []]);
  const { id } = start.beelden[0];
  await o.stuur(sanne, id, data);
  // Intussen komt daan erbij.
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: sanne.email }).code, undefined, { sleutel: h.sleutel(daan) });
  for (const voor of [[], undefined, [kim.email]]) {
    const uit = await o.klaar(sanne, lobby, [id], { voor });
    assert.deepEqual([uit.ok, uit.reden, uit.anderen, uit.nieuw], [false, 'iemand_erbij', [daan.email], [daan.email]]);
  }
  assert.deepEqual([statusVan(o, [id]), gebeurd(o), o.bestanden()], [['onderweg'], 0, [id]]);
  assert.equal((await o.haal(daan, id)).status, 404);
  assert.equal((await o.klaar(sanne, lobby, [id], { voor: daan.email })).reden, 'veld');
  const uit = await o.klaar(sanne, lobby, [id], { voor: [daan.email] });
  assert.equal(uit.ok, true, uit.tekst);
  // Wie er na het delen bij komt, maakt een herhaald klaar niet ongedaan.
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: sanne.email }).code, undefined, { sleutel: h.sleutel(noor) });
  assert.equal((await o.klaar(sanne, lobby, [id], { voor: [] })).ok, true);
  assert.equal(gebeurd(o), 1);
});

test('iemand die erbij komt terwijl de hub nog opschoont, telt ook', async (t) => {
  const o = await opzet(t);
  // Groot genoeg dat opschonen even duurt.
  const foto = png(blok('zoRg', randomBytes(15 * MB)));
  const start = await o.begin(sanne, o.lobby, [o.opgave(foto, 'a.png')]);
  const { id } = start.beelden[0];
  await o.stuur(sanne, id, foto);
  const schoon = join(o.h.hub.beelden.map(), `${id}.schoon`);
  let klaarMet;
  const klaar = o.klaar(sanne, o.lobby, [id], { voor: [daan.email, kim.email] }).then((uit) => { klaarMet = uit; return uit; });
  while (!existsSync(schoon) && !klaarMet) await new Promise((ok) => setImmediate(ok));
  assert.equal(klaarMet, undefined);
  o.h.hub.db.prepare("INSERT INTO deelnemers (lobby_id, email, rol, status) VALUES (?, ?, 'meekijken', 'actief')").run(o.lobby, noor.email);
  const uit = await klaar;
  assert.deepEqual([uit.reden, uit.nieuw], ['iemand_erbij', [noor.email]]);
  assert.deepEqual([gebeurd(o), o.bestanden()], [0, [id]]);
  assert.ok(readFileSync(join(o.h.hub.beelden.map(), id)).equals(foto));
});

test('uitgenodigd, meekijken, uitgenodigd op adres en terug mogen: allemaal tellen ze mee; een andere naam niet opnieuw', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { meekijken: [kim], uitgenodigd: [daan] });
  const o = { h, lobby, ...beeldHulp(h) };
  await h.goed(sanne, 'nodig_uit', { lobby, wie: 'onbekend@voorbeeld.test' });
  const zoek = (extra) => o.json(sanne, '/beeld/zoek', { lobby, ...extra });
  assert.deepEqual((await zoek()).anderen, [daan.email, kim.email, 'onbekend@voorbeeld.test']);
  await h.goed({ ...sanne, versie: '16-abcdefabcdef' }, 'beheer', { lobby, doe: 'nieuwe_sessie', mee: kim.email, apart: true });
  assert.deepEqual((await zoek()).anderen, [kim.email]);
  assert.deepEqual((await zoek({ voor: [kim.email] })).nieuw, []);
  await h.goed(kim, 'naam', { naam: 'kimmie' });
  const na = await zoek({ voor: [kim.email] });
  assert.deepEqual([na.anderen, na.nieuw], [['kimmie'], []]);
});

test('wie van naam verandert tussen begin en klaar, hoeft niet opnieuw', async (t) => {
  const o = await opzet(t);
  const data = png();
  const start = await o.begin(sanne, o.lobby, [o.opgave(data, 'a.png')]);
  await o.stuur(sanne, start.beelden[0].id, data);
  await o.h.goed(daan, 'naam', { naam: 'dirk' });
  const uit = await o.klaar(sanne, o.lobby, [start.beelden[0].id], { voor: [daan.email, kim.email] });
  assert.equal(uit.ok, true, uit.tekst);
  assert.deepEqual((await o.json(sanne, '/beeld/zoek', { lobby: o.lobby })).anderen, ['dirk', kim.email]);
});

// --- Tegelijk.

test('stukken halen: hooguit vier per computer tegelijk, en wat niet wordt afgenomen breekt af', async (t) => {
  const o = await opzet(t, { grenzen: { stuk: 12 * MB, tegelijk: 2, tegelijkHub: 3, afneemTijd: 700 } });
  const film = mp4(12 * MB);
  const [beeld] = await o.deel(sanne, o.lobby, [[film, 'a.mp4']]);
  // Een lijn die vraagt en niet leest.
  const hangt = (wie, keer = 1) => {
    const lijn = connect(o.h.poort, '127.0.0.1');
    const koppen = Object.entries({ host: new URL(o.h.instellingen.adres).host, ...o.koppen(wie) }).map(([naam, waarde]) => `${naam}: ${waarde}`).join('\r\n');
    lijn.on('error', () => {});
    lijn.pause();
    lijn.write(`GET /beeld?id=${beeld.id}&van=0 HTTP/1.1\r\n${koppen}\r\n\r\n`.repeat(keer));
    t.after(() => lijn.destroy());
    return lijn;
  };
  hangt(sanne, 50);
  await wacht(150);
  const vol = await o.haal(sanne, beeld.id);
  assert.equal(vol.status, 429);
  assert.equal(JSON.parse(vol.tekst).reden, 'druk');
  // Een ander kan nog wel, tot de hub vol zit.
  assert.equal((await o.haal(daan, beeld.id)).status, 200);
  hangt(daan);
  await wacht(150);
  assert.equal((await o.haal(kim, beeld.id)).status, 429);
  // Ook het halen zonder plugin telt mee.
  const zonder = await o.h.mcp('tools/call', { name: 'beeld', arguments: { lobby: o.lobby, doe: 'haal', nummers: [beeld.nummer] } }, sanne);
  assert.match(zonder.json.result.content[0].text, /te veel beelden tegelijk/);
  // Na de tijdslimiet is alles weer vrij.
  await wacht(900);
  for (const wie of [sanne, daan, kim]) assert.equal((await o.haal(wie, beeld.id)).status, 200);
});

test('stukken sturen: ook hooguit zoveel tegelijk, en na afbreken is de plek weer vrij', async (t) => {
  const o = await opzet(t, { grenzen: { tegelijk: 2 } });
  const data = mp4(500);
  const start = await o.begin(sanne, o.lobby, ['a', 'b', 'c'].map((naam) => o.opgave(data, `${naam}.mp4`)));
  const [een, twee, drie] = start.beelden.map((b) => b.id);
  const hangend = [een, twee].map((id) => o.open(sanne, id, 0, data.length));
  for (const { r } of hangend) r.write(data.subarray(0, 100));
  await wacht(100);
  const uit = await o.stuk(sanne, drie, 0, data);
  assert.deepEqual([uit.status, uit.reden], [429, 'druk']);
  for (const { r } of hangend) r.destroy();
  await wacht(100);
  assert.equal((await o.stuk(sanne, drie, 0, data)).ok, true);
});

// --- Lege beloftes.

test('beloofd en niet gestuurd: samen hooguit een kwart, per persoon een deel, en een schermafdruk kan altijd', async (t) => {
  const o = await opzet(t);
  const groot = (MBs, naam = 'v.mp4') => ({ naam, grootte: MBs * MB, sha256: 'a'.repeat(64) });
  // Standaard 10 GB: samen 2,5 GB, per persoon 640 MB. Een video van 200 MB kan, ook drie.
  let uit = await o.begin(sanne, o.lobby, [groot(200), groot(200), groot(200), groot(200)]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [true, true, true, false]);
  assert.match(uit.beelden[3].tekst, /te veel van jou klaar om te versturen/);
  const gasten = [];
  for (let i = 0; i < 6; i += 1) {
    const gast = persoon(`gast${i}`);
    const lobby = await o.h.lobby(gast, { naam: `L${i}` });
    gasten.push(await o.begin(gast, lobby, [groot(200), groot(200), groot(200)]));
  }
  assert.ok(gasten[0].beelden.every((b) => b.id));
  assert.match(gasten.at(-1).beelden[0].tekst, /Anderen versturen nu veel tegelijk/);
  assert.ok(o.h.hub.db.prepare("SELECT sum(grootte - ontvangen) AS n FROM beelden WHERE stand = 'onderweg'").get().n <= 2560 * MB);
  // Een gewone deler komt er nog door.
  uit = await o.begin(daan, o.lobby, [groot(5, 'kaart.png'), groot(10, 'plein.png')]);
  assert.deepEqual(uit.beelden.map((b) => Boolean(b.id)), [true, true]);
  // Na tien minuten zonder stuk is alles vrij, ook zonder het opruimen van elk uur.
  o.h.klok.verder(10 * 60_000 + 1);
  uit = await o.begin(daan, o.lobby, [groot(200)]);
  assert.ok(uit.beelden[0].id, uit.beelden[0].tekst);
  assert.equal(o.h.hub.db.prepare("SELECT count(*) AS n FROM beelden WHERE stand = 'onderweg'").get().n, 1);
});

test('een half beeld vervalt na tien minuten zonder stuk; zolang de computer stuurt wacht de rest mee', async (t) => {
  const o = await opzet(t, { grenzen: { stuk: 100 } });
  const data = mp4(400);
  const start = await o.begin(sanne, o.lobby, [o.opgave(data, 'a.mp4'), o.opgave(data, 'b.mp4')]);
  const [een, twee] = start.beelden.map((b) => b.id);
  for (let van = 0; van < data.length; van += 100) {
    o.h.klok.verder(9 * 60_000);
    assert.equal((await o.stuk(sanne, een, van, data.subarray(van, van + 100))).ok, true);
  }
  // b heeft nog niets gestuurd, en is er nog.
  assert.equal((await o.stuk(sanne, twee, 0, data.subarray(0, 100))).ok, true);
  o.h.klok.verder(10 * 60_000 + 1);
  assert.equal((await o.stuk(sanne, twee, 100, data.subarray(100, 200))).reden, 'weg');
  // Hoe dan ook na zes uur.
  const lang = await o.begin(sanne, o.lobby, [o.opgave(mp4(9000), 'c.mp4')]);
  const film = mp4(9000);
  let uit;
  for (let van = 0; van < 100 * 60 && uit?.reden !== 'weg'; van += 100) {
    o.h.klok.verder(9 * 60_000);
    uit = await o.stuk(sanne, lang.beelden[0].id, van, film.subarray(van, van + 100));
  }
  assert.equal(uit.reden, 'weg');
});

// --- Kapot en heel groot.

test('een gif zonder goede kop en eerste beeldblok komt er niet in', async (t) => {
  const o = await opzet(t);
  const fout = [
    Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(40)]),
    Buffer.from('4749463839610200020000000021f904000000000' + '03b' + '00'.repeat(20), 'hex'),
    Buffer.from('474946383961020002000000002c000000000000000000' + '02024c0100' + '3b'.repeat(20), 'hex'),
    Buffer.from('474946383961020002000000002c00000000020002000002' + '00' + '3b'.repeat(20), 'hex'),
  ];
  for (const data of fout) {
    const start = await o.begin(sanne, o.lobby, [o.opgave(data, 'x.gif')]);
    await o.stuur(sanne, start.beelden[0].id, data);
    const uit = await o.klaar(sanne, o.lobby, [start.beelden[0].id]);
    assert.equal(uit.ok, false, data.toString('hex'));
    assert.match(uit.tekst, /beschadigd/);
  }
  assert.deepEqual(o.bestanden(), []);
});

test('zonder plugin komt een heel groot plaatje niet in beeld', async (t) => {
  const o = await opzet(t);
  const groot = Buffer.concat([PNG_KOP, blok('IHDR', Buffer.from('0000ea600000ea600802000000', 'hex')), blok('IDAT', randomBytes(20)), blok('IEND', [])]);
  await o.deel(sanne, o.lobby, [[groot, 'bom.png'], [png(), 'a.png']]);
  const uit = (await o.h.mcp('tools/call', { name: 'beeld', arguments: { lobby: o.lobby, doe: 'haal', nummers: ['B1', 'B2'] } }, daan)).json.result;
  assert.match(uit.content[0].text, /B1 staat niet in beeld: het is 60000 bij 60000 punten\./);
  assert.equal(uit.content.length, 2);
});

test('de maten uit de kop', () => {
  const vp8l = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8L\x0a\0\0\0\x2f', 'latin1'), Buffer.from([0xff, 0x3f, 0x00, 0x00, 0, 0])]);
  assert.deepEqual(maten(png()), [1, 1]);
  assert.deepEqual(maten(gif()), [2, 2]);
  assert.deepEqual(maten(jpg()), [1, 1]);
  assert.deepEqual(maten(vp8l), [16384, 1]);
  for (const kapot of [Buffer.alloc(0), PNG_KOP, Buffer.from('GIF89a'), SOI, Buffer.from('RIFF\0\0\0\0WEBPVP8X', 'latin1'), mp4()]) assert.equal(maten(kapot), null);
});

// --- Misgaan halverwege klaar.

test('gaat de database mis of stopt de hub bij klaar, dan kan het nog eens en horen rij en bestand bij elkaar', async (t) => {
  const data = tijdelijk(t);
  const o = await opzet(t, {}, { LOBBY_DATA: data });
  const foto = jpg();
  const start = await o.begin(sanne, o.lobby, [o.opgave(foto, 'a.jpg')]);
  const { id } = start.beelden[0];
  await o.stuur(sanne, id, foto);
  o.h.hub.db.exec("CREATE TRIGGER stuk BEFORE UPDATE OF naam ON beelden BEGIN SELECT RAISE(ABORT, 'stuk'); END");
  assert.equal((await o.klaar(sanne, o.lobby, [id])).status, 500);
  o.h.hub.db.exec('DROP TRIGGER stuk');
  assert.ok(readFileSync(join(o.h.hub.beelden.map(), id)).equals(foto));
  assert.deepEqual(o.bestanden(), [id]);
  const uit = await o.klaar(sanne, o.lobby, [id]);
  assert.equal(uit.ok, true, uit.tekst);
  const schoon = (await o.haal(daan, id)).body;
  assert.equal(sha(schoon), uit.beelden[0].sha256);

  // De hub stopte na het vastleggen en voor het verzetten: het schone bestand staat er nog naast.
  const pad = join(o.h.hub.beelden.map(), id);
  for (const haal of [() => o.haal(daan, id), () => o.h.hub.beelden.opruim(true)]) {
    writeFileSync(`${pad}.schoon`, schoon);
    writeFileSync(pad, foto);
    utimesSync(`${pad}.schoon`, new Date(0), new Date(0));
    await haal();
    assert.ok(readFileSync(pad).equals(schoon));
    assert.deepEqual(o.bestanden(), [id]);
  }
});

test('een oudere plugin die haalt, krijgt alleen de zin over bijwerken', async (t) => {
  const o = await opzet(t);
  await o.deel(sanne, o.lobby, [[png(), 'a.png', 'de kaart']]);
  const uit = (await o.h.mcp('tools/call', { name: 'beeld', arguments: { lobby: o.lobby, doe: 'haal', nummers: ['B1'] } }, { ...daan, versie: '15-abcdefabcdef' })).json.result;
  assert.deepEqual(uit.content, [{ type: 'text', text: 'Fout: Ophalen kan pas na het bijwerken van de lobby-plugin. Je gebruiker zegt: werk de lobby bij. Begin daarna een nieuwe chat.' }]);
});
