// Wie mag een lobby starten, en wat houdt tegen dat iemand de hub volschrijft.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { GRENS_TEKST } from '../src/grenzen.mjs';
import { STARTEN_MAG_NIET } from '../src/opslag.mjs';
import { GEEN_TOEGANG, persoon, startHub, tijdelijk, UUR } from './hulp.mjs';

const DAG = 24 * UUR;
const OPENBAAR = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };
const IP = { LOBBY_IP_ADRESSEN: '203.0.113.0/24' };
const [GOED_IP, FOUT_IP] = ['203.0.113.7', '198.51.100.1'];
const LOBBY = { naam: 'Schaak', doel: 'een klein schaakspel maken', van: 'persoon' };

// Zoals de plugin het doet, vanaf een IP-adres achter de proxy.
const begin = async (h, invoer, xff, sleutel) =>
  (await h.post('/host', invoer, { sleutel, koppen: xff ? { 'x-forwarded-for': xff } : {} })).json;
const mens = (sleutel, xff) => persoon('x', { sleutel, xff });

test('openbaar adres zonder instellingen: een naam is genoeg voor een lobby met een deelbare link', async (t) => {
  const h = await startHub(t, OPENBAAR);
  assert.deepEqual(await begin(h, {}, FOUT_IP), { ok: false, reden: 'naam', tekst: 'Onder welke naam doe je mee? Alleen je eigen naam, zonder computer of AI.' });
  const ben = await begin(h, { naam: 'Ben' }, FOUT_IP);
  assert.deepEqual([ben.ok, ben.wie, ben.lobby], [true, 'ben', null]);
  assert.equal((await h.toegelaten(mens(ben.sleutel))).host, true);
  const uit = await h.goed(mens(ben.sleutel), 'start', LOBBY);
  const code = /Link om te delen: https:\/\/lobby\.voorbeeld\.nl\/u\/(\S+)/.exec(uit)[1];

  // Een vreemde ziet niets, ook niet met een eigen sleutel, en komt alleen met de link binnen.
  const id = /Id: (\w+)\./.exec(uit)[1];
  const vreemd = await begin(h, { naam: 'Eva' }, GOED_IP);
  assert.deepEqual((await h.toegelaten(mens(vreemd.sleutel))).lobbys, []);
  assert.equal(await h.mis(mens(vreemd.sleutel), 'lees', { lobby: id }), GEEN_TOEGANG);
  assert.equal(await h.mis(mens(vreemd.sleutel), 'join', { lobby: id }), GEEN_TOEGANG);
  assert.equal((await h.meedoen(code, undefined, { sleutel: vreemd.sleutel })).lobby.id, id);
  // Nog eens beginnen met een sleutel verandert niets.
  assert.deepEqual(await begin(h, { naam: 'Iemand anders' }, GOED_IP, vreemd.sleutel), { ok: true, wie: 'eva', lobby: null });
});

test('een vreemde kan niet uitvinden of lastigvallen wie er nog meer zijn', async (t) => {
  const h = await startHub(t, OPENBAAR);
  h.sleutel(persoon('sanne'));
  const { sleutel } = await begin(h, { naam: 'Eva' });
  const lobby = /Id: (\w+)\./.exec(await h.goed(mens(sleutel), 'start', LOBBY))[1];
  const [bekend, onbekend] = await Promise.all(['sanne@voorbeeld.nl', 'kim@voorbeeld.nl']
    .map(async (wie) => (await h.goed(mens(sleutel), 'nodig_uit', { lobby, wie })).replaceAll(wie, 'X')));
  assert.equal(bekend, onbekend);
  assert.deepEqual((await h.toegelaten(persoon('sanne'))).lobbys, []);
});

describe('met een beperking', () => {
  test('domein: alleen wie zo\'n adres opgeeft, en een gast mag van elk domein zijn', async (t) => {
    const h = await startHub(t, { ...OPENBAAR, ...DOMEIN });
    assert.equal((await begin(h, { naam: 'Ben' })).reden, 'email');
    for (const email of ['eva@elders.test', 'eva@sub.voorbeeld.nl', 'geen adres', 42]) {
      assert.deepEqual(await begin(h, { naam: 'Eva', email }), { ok: false, reden: 'domein', tekst: STARTEN_MAG_NIET }, String(email));
    }
    assert.equal((await begin(h, { email: 'ben@voorbeeld.nl' })).reden, 'naam');
    const ben = await begin(h, { naam: 'Ben', email: 'Ben@Voorbeeld.nl' });
    const uit = await h.goed(mens(ben.sleutel), 'start', LOBBY);

    // De gast komt met de link binnen, maar start niet zelf. Wel als hij daarna een goed adres opgeeft.
    const eva = await h.meedoen(/Code: (\S+)/.exec(uit)[1], 'Eva');
    assert.equal(eva.ok, true);
    assert.equal((await h.toegelaten(mens(eva.sleutel))).host, false);
    assert.equal(await h.mis(mens(eva.sleutel), 'start', LOBBY), `Fout: ${STARTEN_MAG_NIET}`);
    assert.equal((await begin(h, {}, undefined, eva.sleutel)).reden, 'email');
    assert.deepEqual(await begin(h, { email: 'eva@voorbeeld.nl' }, undefined, eva.sleutel), { ok: true, wie: 'eva', lobby: null });
    await h.goed(mens(eva.sleutel), 'start', LOBBY);
    assert.doesNotMatch(h.logregels.join('\n'), /eva@|ben@/);
  });

  test('wie begon toen de hub nog open was, geeft bij een domeinlijst alsnog een adres op', async (t) => {
    const LOBBY_DATA = join(tijdelijk(t), 'data');
    const open = await startHub(t, { ...OPENBAAR, LOBBY_DATA });
    const { sleutel } = await begin(open, { naam: 'Eva' });
    await open.goed(mens(sleutel), 'start', LOBBY);
    await open.sluit();
    const h = await startHub(t, { ...OPENBAAR, ...DOMEIN, LOBBY_DATA });
    assert.equal(await h.mis(mens(sleutel), 'start', LOBBY), `Fout: ${STARTEN_MAG_NIET}`);
    assert.equal((await h.toegelaten(mens(sleutel))).lobbys.length, 1);
  });

  test('IP: alleen die adressen bereiken de hub', async (t) => {
    const h = await startHub(t, { ...OPENBAAR, ...IP });
    for (const xff of [FOUT_IP, `${GOED_IP}, ${FOUT_IP}`, undefined]) assert.match((await begin(h, { naam: 'Ben' }, xff)).reden, /^ip/, String(xff));
    const ben = await begin(h, { naam: 'Ben' }, GOED_IP);
    const uit = await h.goed(mens(ben.sleutel, GOED_IP), 'start', LOBBY);
    assert.equal((await h.roep(mens(ben.sleutel, FOUT_IP), 'start', LOBBY)).isFout, true);
    // Ook een goede uitnodiging helpt van buiten niet.
    const code = /Code: (\S+)/.exec(uit)[1];
    assert.equal((await h.post('/meedoen', { code, naam: 'Eva' }, { koppen: { 'x-forwarded-for': FOUT_IP } })).status, 403);
    assert.equal((await h.haal(`/u/${code}`, { koppen: { 'x-forwarded-for': FOUT_IP } })).status, 403);
  });

  test('domein en IP samen: aan allebei voldoen', async (t) => {
    const h = await startHub(t, { ...OPENBAAR, ...DOMEIN, ...IP });
    const ben = { naam: 'Ben', email: 'ben@voorbeeld.nl' };
    assert.equal((await begin(h, ben, FOUT_IP)).reden, 'ip');
    assert.equal((await begin(h, { ...ben, email: 'ben@elders.test' }, GOED_IP)).reden, 'domein');
    assert.equal((await begin(h, ben, GOED_IP)).ok, true);
  });
});

describe('grenzen', () => {
  test('nieuwe mensen per IP-adres, achter een proxy geteld per bezoeker', async (t) => {
    const h = await startHub(t, OPENBAAR, { grenzen: { sleutelsPerIp: 2 } });
    const eerste = await begin(h, { naam: 'a' }, GOED_IP);
    const code = /Code: (\S+)/.exec(await h.goed(mens(eerste.sleutel), 'start', LOBBY))[1];
    const meedoen = (naam, ip) => h.meedoen(code, naam, { koppen: { 'x-forwarded-for': ip } });
    assert.equal((await meedoen('b', GOED_IP)).ok, true);
    // Beide deuren tellen samen. Links van het echte adres mag een klant verzinnen wat hij wil.
    const druk = { ok: false, reden: 'ip_druk', tekst: GRENS_TEKST.ip_druk };
    assert.deepEqual(await begin(h, { naam: 'c' }, GOED_IP), druk);
    assert.deepEqual(await begin(h, { naam: 'c' }, `9.9.9.9, ${GOED_IP}`), druk);
    assert.deepEqual(await meedoen('c', GOED_IP), druk);
    // Wie al een sleutel heeft, en wie ergens anders zit, merkt niets.
    assert.equal((await begin(h, {}, GOED_IP, eerste.sleutel)).ok, true);
    assert.equal((await begin(h, { naam: 'd' }, FOUT_IP)).ok, true);
    h.klok.verder(DAG);
    assert.equal((await begin(h, { naam: 'e' }, GOED_IP)).ok, true);
  });

  test('nieuwe lobby\'s per IP-adres en per persoon', async (t) => {
    const h = await startHub(t, OPENBAAR, { grenzen: { lobbysPerIp: 3, lobbysPerPersoon: 2 } });
    const [a, b] = [await begin(h, { naam: 'a' }, GOED_IP), await begin(h, { naam: 'b' }, GOED_IP)];
    await h.goed(mens(a.sleutel, GOED_IP), 'start', LOBBY);
    await h.goed(mens(a.sleutel, GOED_IP), 'start', LOBBY);
    // Een ander netwerk helpt a niet.
    for (const ip of [GOED_IP, FOUT_IP]) assert.equal(await h.mis(mens(a.sleutel, ip), 'start', LOBBY), GRENS_TEKST.persoon_druk);
    // Een mislukte start telt niet mee.
    await h.mis(mens(b.sleutel, GOED_IP), 'start', { ...LOBBY, doel: '' });
    await h.goed(mens(b.sleutel, GOED_IP), 'start', LOBBY);
    assert.equal(await h.mis(mens(b.sleutel, GOED_IP), 'start', LOBBY), GRENS_TEKST.ip_druk);
    await h.goed(mens(b.sleutel, FOUT_IP), 'start', LOBBY);
  });

  test('de hele hub vol: niets nieuws, maar wat er is werkt door', async (t) => {
    for (const grenzen of [{ sleutels: 1 }, { lobbys: 1 }, { bytes: 1 }]) {
      const h = await startHub(t, OPENBAAR);
      const a = await begin(h, { naam: 'a' });
      const lobby = /Id: (\w+)\./.exec(await h.goed(mens(a.sleutel), 'start', LOBBY))[1];
      const map = join(tijdelijk(t), 'data');
      const vol = await startHub(t, { ...OPENBAAR, LOBBY_DATA: map }, { grenzen });
      const oud = vol.hub.sleutels.geef({ wie: 'a' });
      assert.ok(lobby);
      if (grenzen.lobbys) await vol.goed(mens(oud.sleutel), 'start', LOBBY);
      assert.deepEqual(await begin(vol, { naam: 'b' }), { ok: false, reden: 'hub_vol', tekst: GRENS_TEKST.hub_vol });
      assert.equal(await vol.mis(mens(oud.sleutel), 'start', LOBBY), GRENS_TEKST.hub_vol);
      await vol.toegelaten(mens(oud.sleutel));
      // De beheerder kan iemand altijd nog terughelpen.
      assert.equal((await vol.meedoen(vol.hub.sleutels.maakLink({ wie: 'a', door: 'beheerder' }).code)).ok, true);
    }
  });
});

test('een naam op een persoonlijke link is bezet: een vreemde wordt nooit dezelfde persoon', async (t) => {
  const h = await startHub(t, OPENBAAR);
  const link = h.hub.sleutels.maakLink({ wie: 'ben', door: 'beheerder' });
  h.hub.sleutels.maakLink({ wie: 'eva@voorbeeld.nl', door: 'beheerder' });
  assert.equal((await begin(h, { naam: 'Ben' })).wie, 'ben-2');
  assert.equal((await begin(h, { naam: 'Eva' })).wie, 'eva-2');
  assert.equal((await h.meedoen(link.code)).wie, 'ben');
});

test('een volle hub: de beheerder maakt plek met lobby weg, en er gaat geen lobby verloren', async (t) => {
  const h = await startHub(t, OPENBAAR, { grenzen: { lobbys: 1 } });
  const a = await begin(h, { naam: 'a' });
  const lobby = /Id: (\w+)\./.exec(await h.goed(mens(a.sleutel), 'start', LOBBY))[1];
  assert.equal((await begin(h, { naam: 'b' })).reden, 'hub_vol');
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst()[0].id);
  assert.equal((await begin(h, { naam: 'b' })).ok, true);
  const terug = await h.meedoen(h.hub.sleutels.maakLink({ wie: 'a', door: 'beheerder' }).code);
  await h.goed(mens(terug.sleutel), 'noteer', { lobby, soort: 'afspraak', tekst: 'nog open', van: 'persoon' });
});

test('hoe druk het bij anderen is, is nergens aan te zien', async (t) => {
  const h = await startHub(t, OPENBAAR);
  const start = async (naam) => {
    const p = mens((await begin(h, { naam })).sleutel);
    return { p, lobby: /Id: (\w+)\./.exec(await h.goed(p, 'start', LOBBY))[1] };
  };
  const [a, b] = [await start('a'), await start('b')];
  const tot = async () => JSON.parse(await h.goed(a.p, 'nieuws', { lobby: a.lobby, sessie: 's', vorm: 'tussendoor' })).tot;
  const eerst = await tot();
  for (let i = 0; i < 5; i += 1) await h.goed(b.p, 'vraag', { lobby: b.lobby, tekst: `v${i}`, van: 'persoon' });
  assert.equal(await tot(), eerst);
  await h.goed(a.p, 'vraag', { lobby: a.lobby, tekst: 'x', van: 'persoon' });
  assert.equal(await tot(), eerst + 1);
});

test('opruimen en een veelgekozen naam houden de hub niet op', async (t) => {
  const map = join(tijdelijk(t), 'data');
  const h = await startHub(t, { ...OPENBAAR, LOBBY_DATA: map });
  const a = await begin(h, { naam: 'a' });
  const lobby = /Id: (\w+)\./.exec(await h.goed(mens(a.sleutel), 'start', LOBBY))[1];
  const db = new DatabaseSync(join(map, 'lobby.db'));
  db.exec('BEGIN');
  const sleutel = db.prepare('INSERT INTO sleutels (id, hash, wie, host, gemaakt_op) VALUES (?, ?, ?, 0, 1)');
  for (let i = 0; i < 5000; i += 1) sleutel.run(`x${i}`, Buffer.from(`h${i}`), i ? `gast-${i}` : 'gast');
  // Lege lobby's van iemand die er nog is: die blijven staan, en worden dus elke ronde weer bekeken.
  const leeg = db.prepare("INSERT INTO lobbys VALUES (?, 'leeg', 'a', 'open', 2, 1)");
  for (let i = 0; i < 2000; i += 1) leeg.run(`l${i}`);
  const antwoord = db.prepare("INSERT INTO antwoorden (lobby_id, vraag_nummer, tekst, van, door, gemaakt_op) VALUES (?, 1, 'x', 'ai', 'a', 1)");
  for (let i = 0; i < 50_000; i += 1) antwoord.run(lobby);
  const bericht = db.prepare("INSERT INTO gebeurtenissen (lobby_id, soort, door, computer_id, op) VALUES (?, 'vraag', 'a', 'x', 1)");
  for (let i = 0; i < 50_000; i += 1) bericht.run(lobby);
  db.exec('COMMIT');
  db.close();
  h.klok.verder(31 * DAG);
  const sinds = performance.now();
  assert.match((await begin(h, { naam: 'gast' })).wie, /^gast-\d+$/);
  assert.ok(performance.now() - sinds < 1500, 'zonder index duurt dit tientallen seconden');
});

test('opruimen: alleen lobby\'s waar niets in kwam, en sleutels die niemand gebruikte', async (t) => {
  const LOBBY_DATA = join(tijdelijk(t), 'data');
  const h = await startHub(t, { ...OPENBAAR, LOBBY_DATA });
  const nieuw = async (naam) => {
    const p = mens((await begin(h, { naam })).sleutel);
    return { p, start: async (wat) => /Id: (\w+)\./.exec(await h.goed(p, 'start', { ...LOBBY, naam: wat }))[1] };
  };
  const ben = await nieuw('Ben');
  const eva = await nieuw('Eva');
  const weg = await nieuw('Weg');

  const leeg = await ben.start('leeg');
  const dicht = await ben.start('leeg en gesloten');
  await h.goed(ben.p, 'sluit', { lobby: dicht });

  const blijft = {};
  const met = async (naam, doe) => {
    blijft[naam] = await ben.start(naam);
    await doe({ lobby: blijft[naam] });
  };
  await met('notitie', (l) => h.goed(ben.p, 'noteer', { ...l, soort: 'afspraak', tekst: 'x', van: 'persoon' }));
  await met('ander doel', (l) => h.goed(ben.p, 'noteer', { ...l, soort: 'doel', tekst: 'iets anders', van: 'persoon' }));
  await met('vraag', (l) => h.goed(ben.p, 'vraag', { ...l, tekst: 'x', van: 'persoon' }));
  await met('gast', async ({ lobby }) => assert.ok((await h.meedoen(h.hub.sleutels.linkVan(lobby).code, undefined, { sleutel: eva.p.sleutel })).ok));
  await met('gast die weer weg is', async ({ lobby }) => {
    assert.ok((await h.meedoen(h.hub.sleutels.linkVan(lobby).code, undefined, { sleutel: eva.p.sleutel })).ok);
    await h.goed(ben.p, 'nodig_uit', { lobby, wie: 'eva', rol: 'geen' });
  });
  await met('uitgenodigd', (l) => h.goed(ben.p, 'nodig_uit', { ...l, wie: 'eva' }));
  // Tim kijkt nog wel eens, en er verandert niets.
  const tim = await nieuw('Tim');
  const bekeken = await tim.start('pas nog bekeken');

  const lobbys = () => {
    const db = new DatabaseSync(join(LOBBY_DATA, 'lobby.db'), { readOnly: true });
    const lees = (sql) => db.prepare(sql).all().map((r) => Object.values(r)[0]).sort();
    const uit = { ids: lees('SELECT id FROM lobbys'), namen: lees('SELECT wie FROM sleutels WHERE ingetrokken_op IS NULL') };
    db.close();
    return uit;
  };

  h.klok.verder(29 * DAG);
  await h.goed(tim.p, 'lees', { lobby: bekeken });
  await begin(h, { naam: 'nieuw' });
  assert.equal(lobbys().ids.length, 9, 'na 29 dagen staat alles er nog');

  h.klok.verder(3 * DAG);
  await begin(h, { naam: 'nog een' });
  assert.deepEqual(lobbys(), { ids: [bekeken, ...Object.values(blijft)].sort(), namen: ['ben', 'eva', 'nieuw', 'nog-een', 'tim'] });
  assert.ok(![leeg, dicht].some((id) => lobbys().ids.includes(id)));

  // Een opgeruimde naam komt nooit bij een ander terecht. Die computer kiest gewoon opnieuw een naam.
  assert.equal((await begin(h, { naam: 'Weg' }, undefined, weg.p.sleutel)).wie, 'weg-2');
  // Tims laptop is weg en de beheerder trok zijn sleutel in: zijn lobby is er nog als hij terugkomt.
  h.klok.verder(DAG);
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst().find((s) => s.wie === 'tim').id);
  await begin(h, { naam: 'nog een' });
  assert.ok(lobbys().ids.includes(bekeken));
  // Is Tim ook 30 dagen weg, dan gaat zijn lege lobby alsnog.
  h.klok.verder(31 * DAG);
  await begin(h, { naam: 'laatste' });
  assert.deepEqual(lobbys().ids, Object.values(blijft).sort());
});
