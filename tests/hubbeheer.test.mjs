// /hubbeheer: wie erin mag, wat de twee lijsten doen, wat voorgaat, en wat je er kunt uitsluiten en intrekken.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nieuweBeheerLink, vergeetBeheerders } from '../src/hubbeheer.mjs';
import { laatsteKopie } from '../src/kopie.mjs';
import { leesRegel } from '../src/lijsten.mjs';
import { openOpslag } from '../src/opslag.mjs';
import { draai, MINUUT, maakKlok, persoon, project, startHub, tijdelijk, UUR } from './hulp.mjs';

const DAG = 24 * UUR;
const [sanne, daan] = ['sanne', 'daan'].map((n) => persoon(n));
const PROXY = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const ROUTES = ['/hubbeheer/link', '/hubbeheer/onthoud', '/hubbeheer/stand', '/hubbeheer/doe'];
const THUIS = '203.0.113.17';
const ELDERS = '198.51.100.23';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

// Een browser die zijn koekje onthoudt. xff: vanaf welk adres, alleen met een proxy.
function browser(h, { xff, ua = MAC } = {}) {
  const b = { koekje: '', xff };
  b.vraag = async (pad, inhoud = {}, { koppen = {} } = {}) => {
    const res = await h.haal(pad, {
      methode: 'POST',
      koppen: {
        'content-type': 'application/json', origin: h.instellingen.adres, 'user-agent': ua,
        ...(b.koekje && { cookie: b.koekje }), ...(b.xff && { 'x-forwarded-for': b.xff }), ...koppen,
      },
      body: JSON.stringify(inhoud),
    });
    const gezet = res.koppen['set-cookie']?.[0];
    if (gezet) b.koekje = gezet.split(';')[0].endsWith('=') ? '' : gezet.split(';')[0];
    let json;
    try { json = JSON.parse(res.tekst); } catch { json = undefined; }
    return { ...res, json, gezet };
  };
  b.onthoud = async () => {
    const res = await b.vraag('/hubbeheer/onthoud', { geheim: nieuweBeheerLink(h.hub.db, h.klok()) });
    assert.equal(res.json.ok, true, res.tekst);
    return res;
  };
  b.stand = async (extra) => {
    const { json } = await b.vraag('/hubbeheer/stand', extra);
    assert.equal(json.ok, true, json.tekst);
    return json.stand;
  };
  b.doe = async (doe, rest = {}) => (await b.vraag('/hubbeheer/doe', { doe, ...rest })).json;
  return b;
}

async function proef(t, env = {}, opties = {}) {
  const h = await startHub(t, env, opties);
  const b = browser(h, { xff: env.LOBBY_PROXIES ? THUIS : undefined });
  await b.onthoud();
  return { h, b };
}

const host = (h, email, extra = {}) => h.post('/host', { naam: 'Kim', ...(email && { email }) }, extra);
const pagina = (h, pad, koppen = {}) => h.haal(pad, { koppen: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8', ...koppen } });

test('GET /hubbeheer: voor iedereen dezelfde pagina zonder gegevens, met een strenge CSP', async (t) => {
  const { h, b } = await proef(t, { LOBBY_NAAM: 'Onze tafel' });
  await h.lobby(sanne, { naam: 'geheimproject' });
  const leeg = await h.haal('/hubbeheer');
  const binnen = await h.haal('/hubbeheer', { koppen: { cookie: b.koekje } });
  assert.equal(leeg.status, 200);
  assert.equal(binnen.tekst, leeg.tekst);
  assert.ok(!/geheimproject|sanne|voorbeeld\.nl|127\.0\.0\.1/.test(leeg.tekst));
  assert.match(leeg.tekst, /name="robots" content="noindex"/);
  assert.equal(leeg.koppen['cache-control'], 'no-store');
  const csp = leeg.koppen['content-security-policy'];
  assert.match(csp, /default-src 'none'.*frame-ancestors 'none'/);
  assert.ok(!csp.includes('unsafe'));
  for (const [richtlijn, tag] of [['style-src', 'style'], ['script-src', 'script']]) {
    const inhoud = leeg.tekst.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
    assert.ok(csp.includes(`${richtlijn} 'sha256-${createHash('sha256').update(inhoud).digest('base64')}'`), richtlijn);
  }
  assert.ok(!/ style=| on[a-z]+=/.test(leeg.tekst.split('<script>')[0].split('</style>')[1]));
});

test('de link: kijken verbruikt niets, onthouden wel, en hij werkt een kwartier', async (t) => {
  const h = await startHub(t, PROXY);
  const b = browser(h, { xff: THUIS });
  const geheim = nieuweBeheerLink(h.hub.db, h.klok());
  assert.match(geheim, /^[a-z2-7]{32}$/);
  for (let i = 0; i < 3; i += 1) assert.deepEqual((await b.vraag('/hubbeheer/link', { geheim })).json, { ok: true });

  h.klok.verder(14 * MINUUT);
  const uit = await b.vraag('/hubbeheer/onthoud', { geheim });
  assert.deepEqual(uit.json, { ok: true });
  assert.match(uit.gezet, /^__Secure-hubbeheer=[\w-]{43}; HttpOnly; SameSite=Strict; Path=\/hubbeheer; Max-Age=2592000; Secure$/);
  // Het geheim van het apparaat en van de link staan alleen als hash in de database.
  const alles = JSON.stringify([h.hub.db.prepare('SELECT hex(hash) AS h, naam FROM hub_apparaten').all(), h.hub.db.prepare('SELECT hex(hash) AS h FROM hub_links').all()]);
  assert.ok(!alles.includes(b.koekje.split('=')[1]) && !alles.includes(geheim));
  assert.match(alles, /Mac · Safari/);

  // Een ander met dezelfde link krijgt te horen dat hij op is. Wie hem zelf gebruikte, gaat gewoon door.
  const dief = browser(h, { xff: ELDERS });
  for (const route of ['/hubbeheer/link', '/hubbeheer/onthoud']) {
    assert.equal((await dief.vraag(route, { geheim })).json.reden, 'gebruikt');
  }
  assert.deepEqual((await b.vraag('/hubbeheer/link', { geheim })).json, { ok: true });
  assert.equal(dief.koekje, '');

  const laat = nieuweBeheerLink(h.hub.db, h.klok());
  h.klok.verder(15 * MINUUT);
  assert.equal((await dief.vraag('/hubbeheer/onthoud', { geheim: laat })).json.reden, 'verlopen');
  // Een nieuwe link maakt de vorige dood.
  const eerste = nieuweBeheerLink(h.hub.db, h.klok());
  const tweede = nieuweBeheerLink(h.hub.db, h.klok());
  assert.equal((await dief.vraag('/hubbeheer/onthoud', { geheim: eerste })).json.reden, 'onbekend');
  assert.equal((await dief.vraag('/hubbeheer/onthoud', { geheim: tweede })).json.ok, true);
});

test('foute links zetten het meedoen niet dicht, en een goede link werkt ook na veel foute sleutels', async (t) => {
  const h = await startHub(t, PROXY);
  const uitnodiging = h.hub.sleutels.maakLink({ lobby: await h.lobby(sanne, { naam: 'proef' }), door: sanne.email }).code;
  h.hub.db.prepare("INSERT INTO hub_lijsten (soort, regel) VALUES ('net', ?)").run(THUIS);
  const geheim = nieuweBeheerLink(h.hub.db, h.klok());
  // Van buiten de lijst, vanaf 52 netwerken: genoeg om bij gewone codes de hele hub op slot te zetten.
  await Promise.all(Array.from({ length: 52 }, async (_, net) => {
    const vreemd = browser(h, { xff: `2001:db8:0:${(net + 1).toString(16)}::1` });
    for (let i = 0; i < 10; i += 1) assert.equal((await vreemd.vraag('/hubbeheer/link', { geheim: `fout-${net}-${i}` })).json.reden, 'onbekend');
  }));
  for (const tabel of ['foute_pogingen', 'raad_pogingen']) assert.equal(h.hub.db.prepare(`SELECT count(*) AS n FROM ${tabel}`).get().n, 0);
  assert.equal((await h.post('/meedoen', { code: uitnodiging, naam: 'Daan' }, { koppen: { 'x-forwarded-for': THUIS } })).json.ok, true);
  // De oude computers op kantoor proberen na alles-intrekken hun sleutel nog.
  for (let i = 0; i < 12; i += 1) await h.haal('/mcp', { methode: 'POST', koppen: { 'content-type': 'application/json', 'x-forwarded-for': THUIS, 'x-lobby-sleutel': `lob_fout${i}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'lees', arguments: {} } }) });
  assert.equal((await h.post('/meedoen', { code: uitnodiging, naam: 'Kim' }, { koppen: { 'x-forwarded-for': THUIS } })).json.reden, 'te_vaak');
  assert.equal((await browser(h, { xff: THUIS }).vraag('/hubbeheer/onthoud', { geheim })).json.ok, true);
});

test('zonder onthouden apparaat geeft de hub niets, en alleen vanaf de eigen pagina', async (t) => {
  const { h, b } = await proef(t);
  await h.lobby(sanne, { naam: 'geheimproject' });
  const vreemd = browser(h);
  for (const route of ['/hubbeheer/stand', '/hubbeheer/doe']) {
    const res = await vreemd.vraag(route, { doe: 'alles', woord: 'alles' });
    assert.deepEqual(res.json, { ok: false, reden: 'slot', tekst: 'De hub kent dit apparaat niet meer.' });
  }
  // Een verzonnen koekje is niets waard en wordt opgeruimd.
  vreemd.koekje = `hubbeheer=${'a'.repeat(43)}`;
  assert.match((await vreemd.vraag('/hubbeheer/stand')).gezet, /^hubbeheer=; .*Max-Age=0/);
  await h.goed(sanne, 'lees', {});

  for (const route of ROUTES) {
    assert.equal((await b.vraag(route, {}, { koppen: { origin: 'https://kwaad.example' } })).status, 403, route);
    const zonder = await h.haal(route, { methode: 'POST', koppen: { 'content-type': 'application/json', cookie: b.koekje }, body: '{}' });
    assert.equal(zonder.status, 403, route);
    assert.equal((await h.haal(route, { koppen: { origin: h.instellingen.adres, cookie: b.koekje } })).status, 405, route);
    assert.equal((await b.vraag(route, {}, { koppen: { 'content-type': 'text/plain' } })).status, 415, route);
  }
});

test('het apparaat vervalt 30 dagen na het laatste gebruik, en je kunt een ander vergeten', async (t) => {
  const { h, b } = await proef(t);
  const telefoon = browser(h, { ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1' });
  await telefoon.onthoud();
  for (let i = 0; i < 3; i += 1) {
    h.klok.verder(29 * DAG);
    await b.stand();
  }
  assert.equal((await telefoon.vraag('/hubbeheer/stand')).json.reden, 'slot');
  h.klok.verder(30 * DAG);
  assert.equal((await b.vraag('/hubbeheer/stand')).json.reden, 'slot');

  await b.onthoud();
  await telefoon.onthoud();
  const lijst = (await b.stand()).apparaten;
  assert.deepEqual(lijst.map((a) => [a.naam, a.dit]), [['Mac · Safari', true], ['iPhone · Safari', false]]);
  assert.match((await b.doe('vergeet', { id: lijst[0].id })).tekst, /waar je nu op zit/);
  assert.equal((await b.doe('vergeet', { id: lijst[1].id })).ok, true);
  assert.equal((await telefoon.vraag('/hubbeheer/stand')).json.reden, 'slot');
  await b.stand();
  assert.equal(vergeetBeheerders(h.hub.db), 1);
  assert.equal((await b.vraag('/hubbeheer/stand')).json.reden, 'slot');
});

test('wie mag starten: adressen en domeinen uit het scherm, meteen', async (t) => {
  const { h, b } = await proef(t);
  assert.equal((await host(h)).json.ok, true);
  assert.equal((await b.doe('erbij', { soort: 'wie', regel: ' @Voorbeeld.NL ' })).ok, true);
  const uit = await b.doe('erbij', { soort: 'wie', regel: 'Noor@elders.example' });
  assert.deepEqual(uit.stand.wie, { vast: false, overgenomen: false, regels: ['voorbeeld.nl', 'noor@elders.example'] });
  assert.match((await b.doe('erbij', { soort: 'wie', regel: 'voorbeeld.nl' })).tekst, /staat er al/);
  assert.match((await b.doe('erbij', { soort: 'wie', regel: 'geen domein' })).tekst, /geen e-mailadres of domein/);

  assert.equal((await host(h)).json.reden, 'email');
  assert.equal((await host(h, 'kim@elders.example')).json.reden, 'domein');
  assert.match((await host(h, 'kim@elders.example')).json.tekst, /een e-mailadres dat op de lijst staat/);
  for (const email of ['kim@voorbeeld.nl', 'noor@elders.example']) assert.equal((await host(h, email)).json.ok, true, email);
  assert.equal((await h.status()).starten, 'Alleen met een e-mailadres op de lijst');

  for (const regel of ['voorbeeld.nl', 'noor@elders.example']) await b.doe('weg', { soort: 'wie', regel });
  assert.equal((await host(h)).json.ok, true);
  assert.equal((await h.status()).starten, 'Iedereen die hier kan komen');
});

test('netwerk: je eigen adres vraagt eerst, daarna geldt de lijst meteen, maar niet voor het beheer', async (t) => {
  const { h, b } = await proef(t, PROXY);
  const mcp = (xff) => h.mcp('tools/call', { name: 'lees', arguments: {} }, { ...sanne, xff });
  await h.lobby({ ...sanne, xff: THUIS });
  assert.equal((await b.stand()).jij.net, THUIS);

  const eerst = await b.doe('erbij', { soort: 'net', regel: '192.0.2.0/24' });
  assert.equal(eerst.reden, 'eigen_adres');
  assert.match(eerst.tekst, new RegExp(THUIS));
  assert.deepEqual(eerst.stand.net.regels, []);
  assert.equal((await b.doe('erbij', { soort: 'net', regel: '192.0.2.0/24', toch: true })).ok, true);
  // Het beheer blijft open voor wie er nu niet op staat; de rest niet.
  assert.equal((await b.stand()).jij.opLijst, false);
  assert.equal((await mcp(THUIS)).json.result.isError, true);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': THUIS } })).status, 403);
  assert.equal((await mcp('192.0.2.9')).json.result.isError, undefined);
  assert.equal((await h.haal('/hubbeheer', { koppen: { 'x-forwarded-for': ELDERS } })).status, 200);
  assert.equal((await h.haal('/letter.woff2', { koppen: { 'x-forwarded-for': ELDERS } })).status, 200);

  // Weghalen dat je buitensluit vraagt ook eerst.
  await b.doe('erbij', { soort: 'net', regel: THUIS });
  assert.equal((await b.doe('weg', { soort: 'net', regel: THUIS })).reden, 'eigen_adres');
  assert.equal((await mcp(THUIS)).json.result.isError, undefined);
  assert.equal((await b.doe('weg', { soort: 'net', regel: '192.0.2.0/24' })).ok, true);
  assert.equal((await b.doe('weg', { soort: 'net', regel: THUIS })).ok, true);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': ELDERS } })).status, 200);

  assert.match((await b.doe('erbij', { soort: 'net', regel: '0.0.0.0/0' })).tekst, /laat iedereen toe/);
  assert.match((await b.doe('erbij', { soort: 'net', regel: 'kantoor' })).tekst, /geen IP-adres/);
  assert.equal((await b.doe('erbij', { soort: 'iets', regel: 'x' })).reden, 'ongeldig');
  assert.equal((await b.doe('constructor')).reden, 'ongeldig');
  assert.equal((await b.doe(['erbij'], { soort: 'net', regel: '9.9.9.0/24', toch: true })).reden, 'ongeldig');
});

test('wat de pagina stuurt heeft een grens, en een sleutel komt niet in een lijst', async (t) => {
  const { h, b } = await proef(t);
  const lang = `${'a'.repeat(300)}.nl`;
  assert.match((await b.doe('erbij', { soort: 'wie', regel: lang })).tekst, /geen e-mailadres/);
  assert.match((await b.doe('erbij', { soort: 'net', regel: `10.0.0.1${' '.repeat(60)}` })).tekst, /geen IP-adres/);
  assert.match((await b.doe('erbij', { soort: 'wie', regel: `lob_${'a'.repeat(32)}@voorbeeld.nl` })).tekst, /^Niet geplaatst/);
  // Iets anders dan tekst is leeg, geen fout in de hub.
  const raar = { toString: 1, valueOf: 1 };
  for (const [doe, rest] of [['erbij', { soort: 'wie', regel: raar }], ['computer_weg', { id: raar }], ['lobby_sluit', { id: raar }], ['alles', { woord: raar }]]) {
    assert.equal((await b.doe(doe, rest)).reden, 'kan_niet', doe);
  }
  assert.equal((await b.vraag('/hubbeheer/onthoud', { geheim: raar })).json.reden, 'onbekend');
  assert.equal((await b.stand({ mensen: { zoek: raar, tot: raar } })).mensen.totaal, 0);
  assert.equal(h.logregels.filter((r) => r.includes('Fout in de hub')).length, 0);
});

test('netwerk met IPv6: je eigen netwerk is het hele /64', async (t) => {
  const { h, b } = await proef(t, PROXY);
  b.xff = '2001:db8:1:2:aaaa:bbbb:cccc:dddd';
  const { jij } = await b.stand();
  assert.equal(jij.net, '2001:db8:1:2::/64');
  assert.equal((await b.doe('erbij', { soort: 'net', regel: jij.net })).ok, true);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': '2001:db8:1:2::1' } })).status, 200);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': '2001:db8:1:3::1' } })).status, 403);
});

test('leesRegel: één schrijfwijze, en niets dat iedereen toelaat', () => {
  assert.equal(leesRegel('net', ' 203.0.113.7/32 '), '203.0.113.7');
  assert.equal(leesRegel('net', '::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(leesRegel('net', '2001:DB8::/32'), '2001:db8::/32');
  for (const fout of ['0.0.0.0/0', '::/0', '1.2.3.4,5.6.7.8', '', 'x', '1.2.3.4/33']) assert.equal(leesRegel('net', fout), null, fout);
  assert.equal(leesRegel('wie', '@Voorbeeld.nl'), 'voorbeeld.nl');
  for (const fout of ['*', 'nl', 'a@b', '', 'voorbeeld.nl,elders.nl']) assert.equal(leesRegel('wie', fout), null, fout);
});

test('een hub voor het eigen netwerk houdt het beheer binnen dat netwerk', async (t) => {
  const h = await startHub(t, { LOBBY_ADRES: 'https://hub.local', LOBBY_PROXIES: '127.0.0.1' });
  const geheim = nieuweBeheerLink(h.hub.db, h.klok());
  const buiten = browser(h, { xff: ELDERS });
  for (const route of ROUTES) assert.equal((await buiten.vraag(route, { geheim })).status, 403, route);
  assert.equal((await h.haal('/hubbeheer', { koppen: { 'x-forwarded-for': ELDERS } })).status, 403);

  const b = browser(h, { xff: '192.168.1.20' });
  await b.onthoud();
  assert.equal((await b.stand()).net.thuis, true);
  // Zonder regels blijft het bij het eigen netwerk.
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': ELDERS } })).status, 403);
  assert.equal((await b.doe('erbij', { soort: 'net', regel: '192.168.1.0/24' })).ok, true);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': '10.0.0.5' } })).status, 403);
  assert.equal((await b.doe('weg', { soort: 'net', regel: '192.168.1.0/24' })).ok, true);
  assert.equal((await h.haal('/status.json', { koppen: { 'x-forwarded-for': '10.0.0.5' } })).status, 200);
});

test('wat in lobby.env staat wint, het beheer komt er toch bij, en overnemen maakt het van het scherm', async (t) => {
  const data = join(tijdelijk(t), 'data');
  const env = { ...PROXY, LOBBY_DATA: data, LOBBY_IP_ADRESSEN: '192.0.2.0/24, 192.0.2.77', LOBBY_DOMEINEN: 'voorbeeld.nl' };
  const h = await startHub(t, env);
  // Zelfs uit lobby.env sluit de lijst het beheer niet af.
  const b = browser(h, { xff: ELDERS });
  await b.onthoud();
  const stand = await b.stand();
  assert.deepEqual(stand.wie, { vast: true, overgenomen: false, regels: ['voorbeeld.nl'] });
  assert.deepEqual(stand.net.regels, ['192.0.2.0/24', '192.0.2.77']);
  for (const soort of ['wie', 'net']) {
    for (const doe of ['erbij', 'weg']) assert.match((await b.doe(doe, { soort, regel: 'voorbeeld.nl' })).tekst, /vast in lobby\.env/);
  }
  for (const soort of ['wie', 'net']) assert.equal((await b.doe('neem_over', { soort })).stand[soort].overgenomen, true);
  await h.sluit();

  // Regel weg en herstart: dezelfde lijsten, nu te wijzigen.
  const na = await startHub(t, { ...PROXY, LOBBY_DATA: data });
  const c = browser(na, { xff: '192.0.2.5' });
  c.koekje = b.koekje;
  const nu = await c.stand();
  assert.deepEqual([nu.wie.vast, nu.wie.regels, nu.net.vast, nu.net.regels], [false, ['voorbeeld.nl'], false, ['192.0.2.0/24', '192.0.2.77']]);
  assert.equal((await na.haal('/status.json', { koppen: { 'x-forwarded-for': ELDERS } })).status, 403);
  assert.match((await c.doe('neem_over', { soort: 'wie' })).tekst, /niet in lobby\.env/);
});

test('een computer weghalen doet hetzelfde als lobby weg', async (t) => {
  const { h, b } = await proef(t);
  const lobby = await h.lobby(sanne, { naam: 'kookboek', meepraten: [daan] });
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  const { mensen } = await b.stand();
  const [s] = mensen.rijen.filter((m) => m.wie === sanne.email);
  assert.equal(s.lobbys, 1);
  assert.equal(s.computers.length, 1);
  assert.equal((await b.doe('computer_weg', { id: s.computers[0].id })).ok, true);
  await h.geweigerd(sanne, /geen toegang meer/);
  await h.toegelaten(daan);
  assert.equal((await h.post('/meedoen', { code, naam: 'Kim' })).json.ok, false);
  assert.match((await b.doe('computer_weg', { id: s.computers[0].id })).tekst, /al weg/);
});

test('een lobby sluiten: lezen kan nog, de link niet meer, en de hub zegt wie het deed', async (t) => {
  const { h, b } = await proef(t);
  const lobby = await h.lobby(sanne, { naam: 'kookboek', meepraten: [daan] });
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  assert.deepEqual((await b.stand()).lobbys.rijen.map((l) => [l.naam, l.van]), [['kookboek', sanne.email]]);
  const uit = await b.doe('lobby_sluit', { id: lobby });
  assert.equal(uit.ok, true);
  assert.equal(uit.stand.lobbys.totaal, 0);
  assert.equal((await h.post('/meedoen', { code, naam: 'Kim' })).json.ok, false);
  assert.match(await h.goed(daan, 'lees', { lobby, vanaf: 1 }), /de lobby is gesloten door wie de hub beheert/);
  assert.match(await h.mis(daan, 'vraag', { lobby, tekst: 'nog iets?', van: 'persoon' }), /gesloten/);
  await h.goed(sanne, 'beheer', { doe: 'heropen', lobby });
  assert.match((await b.doe('lobby_sluit', { id: 'bestaatniet' })).tekst, /al dicht/);
});

test('het scherm toont geen berichten, codes of sleutels, en zoekt en bladert zelf', async (t) => {
  const { h, b } = await proef(t);
  const lobby = await h.lobby(sanne, { naam: 'kookboek', doel: 'Geheim doel van de lobby' });
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  for (let i = 0; i < 25; i += 1) h.hub.sleutels.geef({ wie: `mens-${String(i).padStart(2, '0')}`, host: true });
  const stand = await b.stand();
  const alles = JSON.stringify(stand);
  for (const geheim of ['Geheim doel', code, h.sleutel(sanne), b.koekje.split('=')[1]]) assert.ok(!alles.includes(geheim), geheim);
  assert.deepEqual([stand.mensen.totaal, stand.mensen.gevonden, stand.mensen.rijen.length, stand.mensen.computers], [26, 26, 20, 26]);
  assert.equal((await b.stand({ mensen: { tot: 40 } })).mensen.rijen.length, 26);
  assert.deepEqual((await b.stand({ mensen: { zoek: 'MENS-07' } })).mensen.rijen.map((m) => m.naam), ['Mens-07']);
  assert.equal((await b.stand({ lobbys: { zoek: 'niets' } })).lobbys.gevonden, 0);
});

test('alles intrekken: na het woord, en dit apparaat blijft', async (t) => {
  const { h, b } = await proef(t);
  const ander = browser(h);
  await ander.onthoud();
  await h.lobby(sanne, { naam: 'kookboek', meepraten: [daan] });
  await b.doe('erbij', { soort: 'wie', regel: 'voorbeeld.nl' });
  assert.match((await b.doe('alles', { woord: 'ja' })).tekst, /Typ het woord alles/);
  await h.toegelaten(sanne);
  const open = nieuweBeheerLink(h.hub.db, h.klok());

  const uit = await b.doe('alles', { woord: ' Alles ' });
  assert.equal(uit.ok, true);
  assert.deepEqual([uit.stand.mensen.totaal, uit.stand.apparaten.length, uit.stand.wie.regels], [0, 1, ['voorbeeld.nl']]);
  for (const wie of [sanne, daan]) await h.geweigerd(wie, /geen toegang meer/);
  assert.equal((await ander.vraag('/hubbeheer/stand')).json.reden, 'slot');
  assert.equal((await ander.vraag('/hubbeheer/onthoud', { geheim: open })).json.reden, 'onbekend');
  await b.stand();
});

test('lobby beheerder, lobby toegang en alles-intrekken op de server', async (t) => {
  const data = join(tijdelijk(t), 'data');
  // De commando's lopen op de echte klok, dus de hub ook.
  const { h, b } = await proef(t, { LOBBY_DATA: data }, { klok: maakKlok(Date.now()) });
  const bin = join(project, 'bin', 'lobby.mjs');
  const cli = (args, env = {}) => draai(process.execPath, [bin, ...args], { env: { PATH: process.env.PATH, LOBBY_DATA: data, ...env } });

  const link = await cli(['beheerder']);
  assert.equal(link.code, 0, link.stderr);
  const [, geheim] = link.stdout.match(/^http:\/\/127\.0\.0\.1:4817\/hubbeheer#([a-z2-7]{32})$/m);
  const tweede = browser(h);
  assert.equal((await tweede.vraag('/hubbeheer/onthoud', { geheim })).json.ok, true);

  assert.match((await cli(['beheerder', 'weg'])).stdout, /^2 beheerapparaten vergeten/);
  for (const wie of [b, tweede]) assert.equal((await wie.vraag('/hubbeheer/stand')).json.reden, 'slot');

  await b.onthoud();
  await b.doe('erbij', { soort: 'wie', regel: 'voorbeeld.nl' });
  await b.doe('erbij', { soort: 'wie', regel: 'noor@elders.example' });
  await b.doe('erbij', { soort: 'net', regel: '192.0.2.0/24', toch: true });
  const toon = (await cli(['toegang'])).stdout;
  assert.match(toon, /^LOBBY_DOMEINEN=voorbeeld\.nl$/m);
  assert.match(toon, /^LOBBY_IP_ADRESSEN=192\.0\.2\.0\/24$/m);
  assert.match(toon, /oudere hub kent losse adressen niet \(noor@elders\.example\)/);

  assert.equal((await h.haal('/status.json')).status, 403);
  assert.match((await cli(['toegang', 'open'])).stdout, /werkt meteen/);
  assert.equal((await h.haal('/status.json')).status, 200);
  assert.equal((await b.stand()).wie.regels.length, 2);
  assert.match((await cli(['toegang', 'open'], { LOBBY_IP_ADRESSEN: '192.0.2.1' })).stdout, /wint/);
  assert.match((await cli(['toegang', 'dicht'])).stderr, /lobby beheerder \[weg\]/);

  assert.match((await cli(['alles-intrekken', '--ja'])).stdout, /- 1 beheerapparaat\n/);
  assert.equal((await b.vraag('/hubbeheer/stand')).json.reden, 'slot');
  const db = openOpslag(data);
  t.after(() => db.close());
  assert.equal(db.prepare('SELECT count(*) AS n FROM hub_apparaten').get().n, 0);
});

test('de laatste kopie komt uit de naam van het bestand', (t) => {
  const map = tijdelijk(t);
  assert.equal(laatsteKopie(map), null);
  assert.equal(laatsteKopie(join(map, 'weg')), null);
  for (const naam of ['lobby-2027-01-12-030000-000.kopie', 'lobby-2027-01-13-030000-500.kopie', 'iets-anders.txt']) writeFileSync(join(map, naam), 'x');
  assert.equal(laatsteKopie(map), Date.UTC(2027, 0, 13, 3, 0, 0, 500));
});

test('de weigerpagina: alleen voor een browser, met je eigen adres en verder niets', async (t) => {
  const h = await startHub(t, { ...PROXY, LOBBY_IP_ADRESSEN: '192.0.2.0/24', LOBBY_NAAM: 'Voorbeeld BV', LOBBY_KLEUR: '#ffd83d' });
  const van = (xff) => ({ 'x-forwarded-for': xff });
  for (const pad of ['/', '/beheer', '/u/ABCD-2345', '/status.json']) {
    const res = await pagina(h, pad, van(ELDERS));
    assert.equal(res.status, 403, pad);
    assert.match(res.koppen['content-type'], /text\/html/);
    assert.match(res.tekst, /Hier kom je nu niet in/);
    assert.match(res.tekst, new RegExp(`Het adres is <b>${ELDERS}</b>`));
    assert.ok(!/192\.0\.2|bedrijf|Voorbeeld BV|ffd83d/i.test(res.tekst));
  }
  assert.match((await pagina(h, '/', van('2001:db8:9:8::5'))).tekst, /Het adres is <b>2001:db8:9:8::\/64<\/b>/);
  const onbekend = await pagina(h, '/');
  assert.match(onbekend.tekst, /Dat ligt niet aan jou/);
  assert.ok(!onbekend.tekst.includes('id="bericht"'));
  // Een plugin houdt de zin die hij kreeg.
  for (const pad of ['/', '/marketplace.json', '/plugin.git/info/refs?service=git-upload-pack']) {
    const res = await h.haal(pad, { koppen: van(ELDERS) });
    assert.equal(res.status, 403);
    assert.match(res.koppen['content-type'], /text\/plain/);
    assert.match(res.tekst, /^Deze lobby werkt alleen vanaf bepaalde netwerken/);
  }
  assert.equal((await h.post('/host', { naam: 'Kim' }, { koppen: van(ELDERS) })).json.reden, 'ip');
});
