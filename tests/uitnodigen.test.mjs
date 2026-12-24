// Binnenkomen met een link: wat werkt, wat niet, en wie je daarna bent. Raden en het log staan in toegang.test.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { naamVan } from '../src/namen.mjs';
import { openOpslag, STARTEN_MAG_NIET } from '../src/opslag.mjs';
import { GEEN_TOEGANG, UUR, draai, persoon, project, startHub, tijdelijk } from './hulp.mjs';

const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };
const [ben, sanne] = ['ben', 'sanne'].map((naam) => persoon(naam));
const GEHEIM = 'Geheim plan 4471';

async function opzet(t, env = DOMEIN) {
  const h = await startHub(t, env);
  const lobby = await h.lobby(ben, { naam: GEHEIM });
  const { code } = h.hub.sleutels.linkVan(lobby);
  return { h, lobby, code };
}
const gast = (sleutel, naam = 'gast') => persoon(naam, { sleutel });
const menu = async (h, sleutel) => h.toegelaten(gast(sleutel));

test('meedoen met een link: een sleutel, een naam en de lobby', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const res = await h.post('/meedoen', { code: ` ${code.toLowerCase()} `, naam: 'Sanne de Vries' });
  assert.equal(res.koppen['cache-control'], 'no-store');
  const { sleutel, ...rest } = res.json;
  assert.match(sleutel, /^lob_[a-z2-7]{32}$/);
  assert.deepEqual(rest, { ok: true, wie: 'sanne-de-vries', host: false, lobby: { id: lobby, naam: GEHEIM, rol: 'meepraten' } });
  assert.deepEqual(await menu(h, sleutel), {
    wie: 'sanne-de-vries', host: false,
    lobbys: [{ id: lobby, naam: GEHEIM, eigenaar: 'ben@voorbeeld.nl', rol: 'meepraten', uitgenodigd: false }],
  });
  // Nog eens klikken verbruikt niets en geeft geen tweede sleutel.
  assert.deepEqual(await h.meedoen(code, 'iets anders', { sleutel }), { ok: true, ...rest });
  assert.equal(h.hub.sleutels.linkVan(lobby).gebruikt, 1);
  // Een meekijklink geeft alleen meekijken.
  const kijk = h.hub.sleutels.maakLink({ lobby, rol: 'meekijken', door: 'ben@voorbeeld.nl' });
  assert.equal((await h.meedoen(kijk.code, 'kijker')).lobby.rol, 'meekijken');
});

test('zonder bruikbare naam vraagt de hub erom, en verbruikt niets', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const vraag = { ok: false, reden: 'naam', tekst: 'Onder welke naam doe je mee?' };
  for (const naam of [undefined, '', '  ', '!!!', 42]) assert.deepEqual(await h.meedoen(code, naam), vraag, String(naam));
  assert.equal(h.hub.sleutels.linkVan(lobby).gebruikt, 0);
  // Een foute link gaat voor.
  assert.equal((await h.meedoen('AAAA-AAAA')).reden, 'onbekend');
  // Met een goede sleutel of bij een hostlink voor iemand is geen naam nodig.
  assert.equal((await h.meedoen(code, undefined, { sleutel: h.sleutel(sanne) })).wie, sanne.email);
  const link = h.hub.sleutels.maakLink({ wie: 'eva', door: 'beheerder' });
  assert.equal((await h.meedoen(link.code)).wie, 'eva');
});

test('een link die niet werkt: verlopen, ingetrokken, vol of gesloten, en de pagina noemt niets', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const niet = async (welke, reden, status, tekst) => {
    assert.deepEqual(await h.meedoen(welke, 'eva'), { ok: false, reden, tekst });
    const pagina = await h.haal(`/u/${welke}`);
    assert.equal(pagina.status, status, reden);
    assert.ok(pagina.tekst.includes(tekst), reden);
    assert.match(pagina.tekst, /<h1>Deze link werkt niet<\/h1>/);
    assert.doesNotMatch(pagina.tekst, /Geheim|4471|Ben\b|ben@|nodigt|claude:/, reden);
  };
  await niet('AAAA-AAAA', 'onbekend', 404, 'Deze link of code klopt niet. Kopieer hem nog eens helemaal, of vraag om een nieuwe.');

  h.klok.verder(24 * UUR);
  await niet(code, 'verlopen', 410, 'Deze link is verlopen. Vraag om een nieuwe.');
  const ingetrokken = h.hub.sleutels.maakLink({ lobby, door: ben.email });
  h.hub.sleutels.trekLinksIn(lobby);
  await niet(ingetrokken.code, 'ingetrokken', 410, 'Deze link is niet meer geldig. Vraag om een nieuwe.');

  const host = h.hub.sleutels.maakLink({ door: 'beheerder' });
  assert.equal((await h.meedoen(host.code, 'noor')).host, true);
  await niet(host.code, 'vol', 410, 'Deze link is al gebruikt. Vraag om een nieuwe.');

  const open = h.hub.sleutels.maakLink({ lobby, door: ben.email });
  await h.goed(ben, 'sluit', { lobby });
  await niet(open.code, 'gesloten', 410, 'Deze lobby is gesloten. Vraag degene die je uitnodigde of er een nieuwe is.');
});

test('een link is voor tien mensen, ook als ze tegelijk komen', async (t) => {
  const { h, lobby, code } = await opzet(t);
  for (let i = 0; i < 9; i++) assert.equal((await h.meedoen(code, `gast ${i}`)).ok, true);
  const tegelijk = await Promise.all(Array.from({ length: 10 }, (_, i) => h.meedoen(code, `laat ${i}`)));
  assert.equal(tegelijk.filter((r) => r.ok).length, 1);
  assert.deepEqual(tegelijk.filter((r) => !r.ok).map((r) => r.tekst),
    Array(9).fill('Deze link is al door 10 mensen gebruikt. Vraag om een nieuwe.'));
  assert.equal(h.hub.sleutels.lijst().length, 11);
  assert.equal(h.hub.sleutels.bekijk(code).reden, 'vol');
  // Een nieuwe link werkt weer.
  await h.goed(ben, 'nodig_uit', { lobby, nieuw: true });
  assert.equal((await h.meedoen(h.hub.sleutels.linkVan(lobby).code, 'eva')).ok, true);
});

test('een lobby houdt ook via een link op bij 50 deelnemers', async (t) => {
  const { h, lobby } = await opzet(t);
  let code;
  for (let i = 0; i < 49; i++) {
    if (i % 10 === 0) code = h.hub.sleutels.maakLink({ lobby, door: ben.email }).code;
    assert.equal((await h.meedoen(code, `gast ${i}`)).ok, true);
  }
  assert.equal((await h.meedoen(code, 'te veel')).reden, 'lobby_vol');
});

test('wie het adres of de naam van de host opgeeft, is iemand anders zonder rechten', async (t) => {
  const { h, lobby, code } = await opzet(t);
  for (const naam of ['ben@voorbeeld.nl', 'BEN@VOORBEELD.NL', 'Ben']) {
    const uit = await h.meedoen(code, naam);
    assert.notEqual(uit.wie, ben.email);
    assert.equal(uit.host, false);
    assert.equal(uit.lobby.rol, 'meepraten');
    assert.match(await h.mis(gast(uit.sleutel), 'sluit', { lobby }), /Alleen de eigenaar/);
  }
  // Ook zelf hosten met dat adres geeft een nieuwe naam: het adres telt alleen voor het domein.
  const host = await h.post('/host', { naam: 'ben@voorbeeld.nl', email: 'ben@voorbeeld.nl' });
  assert.equal(host.json.wie, 'ben-voorbeeld-nl-3');
  assert.deepEqual((await menu(h, host.json.sleutel)).lobbys, []);
  assert.equal(await h.mis(gast(host.json.sleutel), 'lees', { lobby }), GEEN_TOEGANG);
  // Een host die zelf via een link kwam, heet naar zijn naam. Die krijgt een ander er niet bij.
  const noor = await h.meedoen(h.hub.sleutels.maakLink({ door: 'beheerder' }).code, 'Noor');
  const nep = await h.meedoen(code, 'Noor');
  assert.deepEqual([noor.wie, nep.wie, nep.host], ['noor', 'noor-2', false]);
});

test('namen: kleine letters en streepjes, nooit twee keer dezelfde en niet te verwarren', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const wie = async (naam) => (await h.meedoen(code, naam)).wie;
  assert.equal(await wie('  Zoë  Ünal! '), 'zoe-unal');
  assert.equal(await wie('zoë ünal'), 'zoe-unal-2');
  assert.equal(await wie('Claude'), 'claude-2');
  assert.equal(await wie('eigenaar'), 'eigenaar-2');
  // Een Cyrillische letter die op een e lijkt, valt weg in plaats van een naam na te doen.
  assert.equal(await wie('Bеn'), 'b-n');
  assert.equal(naamVan('Мария'), 'мария');
  assert.equal([...(await wie('x'.repeat(100)))].length, 40);
  // Ingetrokken blijft bezet.
  const [eerste] = h.hub.sleutels.lijst().filter((s) => s.wie === 'zoe-unal');
  h.hub.sleutels.trekIn(eerste.id);
  const nieuw = h.hub.sleutels.linkVan(lobby)?.code ?? h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: ben.email }).code;
  assert.equal((await h.meedoen(nieuw, 'zoe unal')).wie, 'zoe-unal-3');
  // Een ingetrokken of verzonnen sleutel telt als geen sleutel.
  assert.equal((await h.meedoen(nieuw, 'noor', { sleutel: `lob_${'a'.repeat(32)}` })).wie, 'noor');
});

test('een gast ziet en kan niets buiten zijn lobby, en mag niet starten', async (t) => {
  const { h, code } = await opzet(t, {});
  const ander = await h.lobby(sanne, { naam: 'Andere zaak 9913' });
  const uit = await h.meedoen(code, 'eva');
  const eva = gast(uit.sleutel, 'eva');
  for (const [tool, args] of [['lees', {}], ['join', {}], ['nieuws', {}], ['vraag', { tekst: 'x', van: 'ai' }], ['sluit', {}]]) {
    assert.match(await h.mis(eva, tool, { lobby: ander, ...args }), /geen toegang|uitgenodigd/, tool);
  }
  assert.doesNotMatch(JSON.stringify(await menu(h, uit.sleutel)) + await h.goed(eva, 'lees', { wat: 'lobbys' }), /9913/);
  assert.ok((await h.mis(eva, 'start', { naam: 'x', doel: 'y', van: 'persoon' })).includes(STARTEN_MAG_NIET));
  assert.equal((await h.post('/host', { naam: 'eva', email: 'eva@voorbeeld.nl' }, { sleutel: uit.sleutel })).json.reden, 'host_nodig');
  assert.equal((await h.status()).lobbysOpen, 2);
});

test('wie is weggehaald, komt met de oude link niet terug', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const uit = await h.meedoen(code, 'eva');
  const kijk = h.hub.sleutels.maakLink({ lobby, rol: 'meekijken', door: ben.email });
  await h.goed(ben, 'nodig_uit', { lobby, wie: 'eva', rol: 'geen' });
  for (const welke of [code, kijk.code]) {
    assert.equal((await h.meedoen(welke, undefined, { sleutel: uit.sleutel })).reden, 'ingetrokken');
  }
  assert.equal(await h.mis(gast(uit.sleutel), 'lees', { lobby }), GEEN_TOEGANG);
});

test('de tool geeft een link en code om te delen, en kent alleen wie er al is', async (t) => {
  const h = await startHub(t, DOMEIN);
  const start = await h.goed(ben, 'start', { naam: 'folder', doel: 'd', van: 'persoon' });
  const lobby = start.match(/Id: ([a-z2-7]{8})\./)[1];
  const { code } = h.hub.sleutels.linkVan(lobby);
  assert.ok(start.endsWith(`Link om te delen: http://127.0.0.1:4817/u/${code}\nCode: ${code}\nWerkt 24 uur, voor hooguit 10 mensen. `
    + 'Geef je gebruiker de link en de code precies zo, elk op een eigen regel.'), start);
  assert.match(await h.goed(ben, 'nodig_uit', { lobby }), new RegExp(`/u/${code}\\n`));
  h.klok.verder(2 * UUR);
  assert.match(await h.goed(ben, 'nodig_uit', { lobby }), /Werkt nog 22 uur/);
  assert.doesNotMatch(await h.goed(ben, 'nodig_uit', { lobby, nieuw: true }), new RegExp(code));
  assert.equal(h.hub.sleutels.bekijk(code).reden, 'ingetrokken');
  assert.equal(await h.mis(ben, 'nodig_uit', { lobby, wie: 'eva' }), 'Fout: Ik ken hier geen "eva". Deel de link met diegene.');

  // Werk voor wie er nog niet is: alleen de eigenaar, en het is voor wie onder die naam binnenkomt.
  const uit = await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'de folder', wie: 'Eva', van: 'persoon' });
  assert.match(uit, /Let op: eva doet nog niet mee\. Zodra iemand onder die naam binnenkomt, is dit voor diegene\./);
  assert.match(await h.goed(ben, 'lees', { lobby }), /eva \(doet nog niet mee\)/);
  const eva = await h.meedoen(h.hub.sleutels.linkVan(lobby).code, 'Eva');
  assert.equal(eva.wie, 'eva');
  assert.equal(await h.mis(gast(eva.sleutel), 'vraag', { lobby, tekst: 'x', voor: 'niemand', van: 'ai' }), 'Fout: niemand doet niet mee in deze lobby.');
});

test('klaargezet werk komt ook aan als de naam in deze hub al bezet is', async (t) => {
  const { h, lobby, code } = await opzet(t);
  const elders = await h.lobby(sanne, { naam: 'elders' });
  assert.equal((await h.meedoen(h.hub.sleutels.linkVan(elders).code, 'Eva')).wie, 'eva');
  await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'de folder', wie: 'eva', van: 'persoon' });
  await h.goed(ben, 'vraag', { lobby, tekst: 'welke kleur?', voor: 'eva', van: 'persoon' });
  assert.match(await h.goed(ben, 'lees', { lobby }), /eva \(doet nog niet mee\)/);
  assert.equal((await h.meedoen(code, 'Eva')).wie, 'eva-2');
  const dossier = await h.goed(ben, 'lees', { lobby });
  assert.match(dossier, /eva-2 \[te doen\]: de folder/);
  assert.match(dossier, /voor eva-2: welke kleur/);
  // Wie echt meedeed onder een naam, raakt zijn werk niet kwijt aan de volgende, ook niet als hij weg is.
  await h.goed(ben, 'nodig_uit', { lobby, wie: 'eva-2', rol: 'geen' });
  assert.equal((await h.meedoen((await h.goed(ben, 'nodig_uit', { lobby })).match(/Code: (\S+)/)[1], 'Eva')).wie, 'eva-3');
  assert.match(await h.goed(ben, 'lees', { lobby }), /eva-2 \(doet niet mee\) \[te doen\]/);
  // Naast een oud adres heet een nieuwe Ben anders.
  assert.equal((await h.meedoen(h.hub.sleutels.linkVan(lobby).code, 'Ben')).wie, 'ben-2');
});

test('de uitnodigingspagina: kijken verbruikt niets, geen scripts, alles ge-escaped', async (t) => {
  const h = await startHub(t, DOMEIN);
  const lobby = await h.lobby(ben, { naam: '<script>alert(1)</script> & "co"' });
  const { code } = h.hub.sleutels.linkVan(lobby);
  for (let i = 0; i < 3; i++) await h.haal(`/u/${code}`);
  const pagina = await h.haal(`/u/${code}`);
  assert.equal(pagina.status, 200);
  assert.equal(h.hub.sleutels.linkVan(lobby).gebruikt, 0);
  assert.doesNotMatch(pagina.tekst, /<script|\bsrc=|<link|<form|ben@|lob_/i);
  assert.match(pagina.tekst, /<h1>Ben nodigt je uit<\/h1>/);
  // De hub haalt haken al uit een naam; wat overblijft, gaat door HTML-escaping.
  assert.ok(pagina.tekst.includes('Het gaat over: ‹script›alert(1)‹/script› &#38; &#39;co&#39;'));
  assert.match(pagina.tekst, /<meta name="robots" content="noindex">/);
  assert.match(pagina.tekst, />Meedoen in Claude</);
  assert.ok(pagina.tekst.includes(`<pre tabindex="0">${code}</pre>`));
  assert.match(pagina.tekst, /Deze link werkt nog 24 uur\./);
  assert.match(pagina.koppen['content-security-policy'], /default-src 'none'/);
  assert.equal(pagina.koppen['cache-control'], 'no-store');
  h.klok.verder(23.5 * UUR);
  assert.match((await h.haal(`/u/${code}`)).tekst, /nog minder dan een uur\./);

  const host = h.hub.sleutels.maakLink({ door: 'beheerder' });
  const hostpagina = (await h.haal(`/u/${host.code}`)).tekst;
  assert.match(hostpagina, /<h1>Jij mag hier lobby&#39;s starten<\/h1>\n<p>Zet de lobby in je eigen Claude\.<\/p>/);
  assert.match(hostpagina, />Openen in Claude</);
});

test('een hostlink werkt één keer, en met een wie ben je die persoon', async (t) => {
  const h = await startHub(t);
  const link = h.hub.sleutels.maakLink({ door: 'beheerder' });
  const uit = await h.meedoen(link.code, 'Noor');
  assert.deepEqual([uit.ok, uit.wie, uit.host, uit.lobby], [true, 'noor', true, null]);
  await h.goed(gast(uit.sleutel), 'start', { naam: 'x', doel: 'y', van: 'persoon' });
  assert.equal((await h.meedoen(link.code, 'eva')).reden, 'vol');
  assert.equal((await h.meedoen(link.code, undefined, { sleutel: uit.sleutel })).ok, true);

  // Zonder wie krijgt wie al een sleutel heeft host, op al zijn computers.
  const eerste = h.hub.sleutels.geef({ wie: 'sanne' });
  const tweede = h.hub.sleutels.geef({ wie: 'sanne' });
  const zelf = await h.meedoen(h.hub.sleutels.maakLink({ door: 'beheerder' }).code, undefined, { sleutel: eerste.sleutel });
  assert.deepEqual([zelf.sleutel, zelf.wie, zelf.host], [undefined, 'sanne', true]);
  assert.equal((await menu(h, tweede.sleutel)).host, true);

  // Met een wie voor een ander komt er een sleutel voor die ander.
  const voor = await h.meedoen(h.hub.sleutels.maakLink({ wie: 'ben@voorbeeld.nl', door: 'beheerder' }).code, undefined, { sleutel: eerste.sleutel });
  assert.equal(voor.wie, 'ben@voorbeeld.nl');
  assert.match(voor.sleutel, /^lob_/);
});

test('/host alleen in een besloten hub met een goed domein, en met een sleutel blijf je wie je was', async (t) => {
  const dicht = await startHub(t);
  assert.deepEqual((await dicht.post('/host', { naam: 'eva', email: 'eva@voorbeeld.nl' })).json,
    { ok: false, reden: 'host_nodig', tekst: STARTEN_MAG_NIET });

  const { h, lobby, code } = await opzet(t);
  for (const email of ['eva@elders.test', 'geen adres', undefined]) {
    const uit = (await h.post('/host', { naam: 'eva', email })).json;
    assert.deepEqual([uit.ok, uit.reden, uit.sleutel], [false, 'domein', undefined], String(email));
  }
  const eva = (await h.meedoen(code, 'eva'));
  const uit = (await h.post('/host', { email: 'eva@voorbeeld.nl' }, { sleutel: eva.sleutel })).json;
  assert.deepEqual(uit, { ok: true, wie: 'eva', host: true, lobby: null });
  const zicht = await menu(h, eva.sleutel);
  assert.deepEqual([zicht.host, zicht.lobbys.map((l) => l.id)], [true, [lobby]]);

  const nieuw = (await h.post('/host', { naam: 'Eva', email: 'eva@voorbeeld.nl' })).json;
  assert.deepEqual([nieuw.wie, nieuw.host, nieuw.lobby], ['eva-2', true, null]);
});

test('/meedoen en /host: alleen JSON van hier, en een fout verraadt niets', async (t) => {
  const { h, code } = await opzet(t);
  const goed = { code, naam: 'eva' };
  for (const pad of ['/meedoen', '/host']) {
    assert.equal((await h.post(pad, goed, { koppen: { origin: 'https://elders.test' } })).status, 403, pad);
    assert.equal((await h.post(pad, goed, { koppen: { 'content-type': 'text/plain' } })).status, 415, pad);
    assert.equal((await h.haal(pad)).status, 405, pad);
    const kapot = await h.post(pad, `{"code":"${code}"`);
    assert.deepEqual([kapot.status, kapot.json], [400, { ok: false, reden: 'ongeldig', tekst: 'Dit verzoek klopt niet.' }]);
  }
  h.hub.sleutels.wissel = () => { throw new Error(`mislukt met ${code} en eva`); };
  const stuk = await h.post('/meedoen', goed);
  assert.equal(stuk.status, 500);
  assert.equal(stuk.json.reden, 'hub');
  assert.doesNotMatch(stuk.tekst + h.logregels.join('\n'), new RegExp(`${code}|eva`));
});

test('een database van versie 3: de lobby blijft, en een hostlink geeft de eigenaar zijn plek terug', async (t) => {
  const map = tijdelijk(t);
  openOpslag(map).close();
  const oud = new DatabaseSync(join(map, 'lobby.db'));
  oud.exec(`DROP TABLE sleutels; DROP TABLE links; DROP TABLE gelezen;
    CREATE TABLE codes (id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, email TEXT NOT NULL, naam TEXT NOT NULL,
      gemaakt_op INTEGER NOT NULL, verloopt_op INTEGER NOT NULL, computer_id TEXT, computer_naam TEXT,
      gekoppeld_op INTEGER, laatst_gebruikt_op INTEGER, ingetrokken_op INTEGER) STRICT;
    CREATE TABLE gelezen (email TEXT NOT NULL, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
      laatste_id INTEGER NOT NULL, gezien_op INTEGER NOT NULL, herinnerd_op INTEGER,
      PRIMARY KEY (email, computer_id, sessie)) STRICT;
    PRAGMA user_version = 3;
    INSERT INTO codes (id, hash, email, naam, gemaakt_op, verloopt_op) VALUES ('c', x'00', 'ben@voorbeeld.nl', 'laptop', 1, 2);
    INSERT INTO lobbys VALUES ('aaaaaaaa', 'Oude lobby', 'ben@voorbeeld.nl', 'open', 2, 1);
    INSERT INTO deelnemers VALUES ('aaaaaaaa', 'ben@voorbeeld.nl', 'eigenaar', 'actief');
    INSERT INTO regels (lobby_id, nummer, soort, tekst, van, door, gemaakt_door, gemaakt_op, gewijzigd_op)
      VALUES ('aaaaaaaa', 1, 'doel', 'het oude doel', 'persoon', 'ben@voorbeeld.nl', 'ben@voorbeeld.nl', 1, 1);
    INSERT INTO gebeurtenissen (lobby_id, soort, door, computer_id, op) VALUES
      ('aaaaaaaa', 'uitnodiging', 'ben@voorbeeld.nl', 'x', 1)`);
  oud.close();

  const h = await startHub(t, { LOBBY_DATA: map });
  const link = h.hub.sleutels.maakLink({ wie: 'ben@voorbeeld.nl', door: 'beheerder' });
  const uit = await h.meedoen(link.code);
  assert.deepEqual([uit.wie, uit.host], ['ben@voorbeeld.nl', true]);
  assert.deepEqual((await menu(h, uit.sleutel)).lobbys,
    [{ id: 'aaaaaaaa', naam: 'Oude lobby', eigenaar: 'ben@voorbeeld.nl', rol: 'eigenaar', uitgenodigd: false }]);
  assert.match(await h.goed(gast(uit.sleutel), 'lees', { lobby: 'aaaaaaaa' }), /het oude doel/);
  assert.match(await h.goed(gast(uit.sleutel), 'nodig_uit', { lobby: 'aaaaaaaa' }), /\/u\//);

  const db = new DatabaseSync(join(map, 'lobby.db'), { readOnly: true });
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
  assert.deepEqual(db.prepare("SELECT name FROM sqlite_master WHERE name = 'codes'").all(), []);
  assert.equal(db.prepare("SELECT count(*) AS n FROM gebeurtenissen WHERE soort = 'uitnodiging'").get().n, 0);
  db.close();
});

test('de beheerderslink bij het starten: alleen zolang niemand mag starten', async (t) => {
  const h = await startHub(t);
  const eerst = h.hub.sleutels.beheerderslink();
  const los = h.hub.sleutels.maakLink({ door: 'beheerder' });
  const tweede = h.hub.sleutels.beheerderslink();
  assert.equal(h.hub.sleutels.bekijk(eerst.code).reden, 'ingetrokken', 'er staat er maar één open');
  assert.equal(h.hub.sleutels.bekijk(los.code).ok, true, 'een hostlink van lobby host blijft');
  const uit = await h.meedoen(tweede.code, 'noor');
  assert.equal(h.hub.sleutels.beheerderslink(), null);
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst()[0].id);
  assert.ok(uit.ok && h.hub.sleutels.beheerderslink());
});

test('een ingetrokken computer komt met de oude link niet terug', async (t) => {
  const { h, code } = await opzet(t);
  const uit = await h.meedoen(code, 'Sanne');
  const { id } = h.hub.sleutels.lijst().find((s) => s.wie === uit.wie);
  assert.equal(h.hub.sleutels.trekIn(id), true);
  assert.equal((await h.meedoen(code, 'Sanne')).reden, 'ingetrokken');
});

test('een code in een plaatje van een andere website telt niet als gok, en verraadt niets', async (t) => {
  const { h, code } = await opzet(t);
  const kop = { 'sec-fetch-dest': 'image' };
  for (let i = 0; i < 12; i += 1) assert.equal((await h.haal(`/u/AAAA-000${i.toString(16)}`, { koppen: kop })).status, 404);
  assert.equal((await h.haal(`/u/${code}`, { koppen: kop })).status, 404);
  assert.equal((await h.haal(`/u/${code}`)).status, 200);
});

test('lobby start, host, mensen en weg', async (t) => {
  const env = { PATH: process.env.PATH, LOBBY_DATA: join(tijdelijk(t), 'data'), LOBBY_POORT: '0' };
  const bin = join(project, 'bin', 'lobby.mjs');
  const lobby = async (...args) => {
    const r = await draai(process.execPath, [bin, ...args], { env });
    return r.code ? r.stderr : r.stdout;
  };
  const hub = spawn(process.execPath, [bin, 'start'], { env });
  t.after(() => hub.kill());
  let gestart = '';
  await new Promise((ok, fout) => {
    hub.stdout.on('data', (d) => {
      gestart += d;
      if (/\/u\/[0-9A-Z]{4}-[0-9A-Z]{4}\n/.test(gestart)) ok();
    });
    hub.on('close', () => fout(new Error(`de hub stopte: ${gestart}`)));
  });
  assert.match(gestart, /Zet jezelf erop met deze link \(24 uur geldig, werkt één keer\):\nhttp:\/\/127\.0\.0\.1:4817\/u\//);
  hub.kill();

  assert.match(await lobby('mensen'), /Nog niemand\./);
  assert.match(await lobby('host'), /^Hostlink \(24 uur geldig, werkt één keer\):\nhttp:\/\/127\.0\.0\.1:4817\/u\//);
  assert.match(await lobby('host', 'Ben@Voorbeeld.nl'), /^Hostlink voor ben@voorbeeld\.nl /);
  assert.match(await lobby('host', 'Jan Jansen'), /^Hostlink voor jan-jansen /);
  assert.match(await lobby('host', '!!'), /Dit is geen naam of e-mailadres\./);
  assert.match(await lobby('code', 'nieuw'), /Dit commando ken ik niet\./);

  const db = openOpslag(env.LOBBY_DATA);
  db.prepare("INSERT INTO sleutels (id, hash, wie, host, gemaakt_op) VALUES ('abc234', x'01', 'ben', 1, 1)").run();
  db.close();
  assert.match(await lobby('mensen'), /^abc234 {2}ben {2}host {2}- {2}geldig$/m);
  assert.match(await lobby('weg', 'abc234'), /Sleutel abc234 is ingetrokken, en ook de links/);
  assert.match(await lobby('mensen'), /ingetrokken$/m);
  assert.match(await lobby('weg', 'abc234'), /Er is geen geldige sleutel met id abc234\./);
});
