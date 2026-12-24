import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { GEEN_SLEUTEL, MINUUT, UUR, persoon, startHub, tijdelijk } from './hulp.mjs';

const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };
const PROXY = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const PROXY_MET_LIJST = { ...PROXY, ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.0/24, 2001:db8::/32' };

const T = {
  proxy: 'Deze hub werkt alleen via https://lobby.voorbeeld.nl.',
  ip_onbekend: 'Je IP-adres is niet vast te stellen. De beheerder moet de proxy nakijken.',
  ip: 'Je IP-adres mag niet in deze hub.',
  sleutel: GEEN_SLEUTEL,
};

const foutCode = (i) => `ZZZZZZ${'0123456789ABCDEFGHJKMNPQRSTVWXYZ'[i >> 5]}${'0123456789ABCDEFGHJKMNPQRSTVWXYZ'[i & 31]}`;
const foutSleutel = (i) => `lob_${'a'.repeat(30)}${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]}`;

describe('netwerk en sleutel', () => {
  test('niet via de proxy', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN, LOBBY_PROXIES: '10.9.9.9' });
    await h.geweigerd(persoon('ben'), T.proxy);
    const pagina = await h.haal('/');
    assert.equal(pagina.status, 403);
    assert.equal(pagina.tekst, T.proxy);
    const deur = await h.post('/meedoen', { code: 'x', naam: 'ben' });
    assert.equal(deur.status, 403);
    assert.deepEqual(deur.json, { ok: false, reden: 'proxy', tekst: T.proxy });
  });

  test('IP onbekend of niet op de lijst', async (t) => {
    const h = await startHub(t, PROXY_MET_LIJST);
    await h.geweigerd(persoon('ben'), T.ip_onbekend);
    await h.geweigerd(persoon('ben', { xff: 'onzin' }), T.ip_onbekend);
    await h.geweigerd(persoon('ben', { xff: '198.51.100.1' }), T.ip);
    await h.geweigerd(persoon('ben', { xff: '203.0.113.7, 198.51.100.1' }), T.ip);
    await h.toegelaten(persoon('ben', { xff: '198.51.100.1, 203.0.113.7' }));
    await h.toegelaten(persoon('ben', { xff: '2001:db8::5' }));
  });

  test('eigen netwerk zonder lijst laat geen adres van buiten toe', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN, LOBBY_ADRES: 'https://192.168.1.10' });
    await h.geweigerd(persoon('ben', { xff: '8.8.8.8' }), T.ip);
    await h.geweigerd(persoon('ben'), T.ip_onbekend);
    await h.toegelaten(persoon('ben', { xff: '10.0.0.5' }));
    await h.toegelaten(persoon('ben', { xff: 'fd00::5' }));
  });

  test('een ingestelde lijst vervangt de lijst van het eigen netwerk helemaal', async (t) => {
    const h = await startHub(t, { ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.5' });
    await h.geweigerd(persoon('ben'), T.ip);
  });

  test('openbaar zonder lijst gaat door als het IP onbekend is', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN });
    await h.toegelaten(persoon('ben'));
  });

  test('zonder sleutel, met een verzonnen of ingetrokken sleutel kom je er niet in', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (const sleutel of ['', 'onzin', 'lob_', foutSleutel(1), 'x'.repeat(500)]) {
      await h.geweigerd(persoon('ben', { sleutel }), T.sleutel);
    }
    const { id, sleutel } = h.hub.sleutels.geef({ wie: 'ben', host: true });
    const ben = persoon('ben', { sleutel });
    await h.toegelaten(ben);
    h.klok.verder(1000 * UUR);
    await h.toegelaten(ben);
    assert.equal(h.hub.sleutels.trekIn(id), true);
    await h.geweigerd(ben, T.sleutel);
  });

  test('wie je bent komt uit de sleutel, niet uit andere koppen', async (t) => {
    const h = await startHub(t, DOMEIN);
    const { sleutel } = h.hub.sleutels.geef({ wie: 'ben' });
    const r = await h.mcp('tools/call', { name: 'nieuws', arguments: { vorm: 'menu' } }, { sleutel },
      { 'x-lobby-email': 'sanne@voorbeeld.nl', 'x-lobby-code': 'x', 'x-lobby-computer-id': 'y'.repeat(32) });
    assert.equal(JSON.parse(r.json.result.content[0].text).wie, 'ben');
  });

  test('toegang wordt bij elke aanroep gekeurd en een geweigerde aanroep doet niets', async (t) => {
    const h = await startHub(t, DOMEIN);
    await h.mis(persoon('ben', { sleutel: foutSleutel(0) }), 'start', { naam: 'x', doel: 'y', van: 'persoon' });
    assert.equal((await h.status()).lobbysOpen, 0);
    const { id, sleutel } = h.hub.sleutels.geef({ wie: 'sanne', host: true });
    const sanne = persoon('sanne', { sleutel });
    await h.lobby(sanne);
    h.hub.sleutels.trekIn(id);
    for (const [tool, args] of [['lees', {}], ['vraag', { tekst: 'x', van: 'ai' }], ['sluit', {}]]) {
      assert.equal(await h.mis(sanne, tool, args), T.sleutel);
    }
    assert.equal((await h.status()).lobbysOpen, 1);
  });

  test('een weigering zegt met een kenmerk waarom', async (t) => {
    const h = await startHub(t, DOMEIN);
    const r = await h.mcp('tools/call', { name: 'lees', arguments: {} });
    assert.deepEqual(r.json.result, { content: [{ type: 'text', text: T.sleutel }], isError: true, _meta: { 'lobby/reden': 'sleutel' } });
  });
});

describe('raden', () => {
  const TE_VAAK = 'Er is te vaak een verkeerde code geprobeerd. Wacht een kwartier en probeer het dan opnieuw.';
  const reden = async (h, code, opties) => (await h.meedoen(code, 'eva', opties)).reden;
  const raad = async (h, aantal, vanaf = 0, opties) => {
    for (let i = vanaf; i < vanaf + aantal; i++) assert.equal(await reden(h, foutCode(i), opties), 'onbekend');
  };
  const goedeCode = async (h) => {
    const ben = persoon('ben');
    const lobby = await h.lobby(ben);
    return { ben, code: h.hub.sleutels.linkVan(lobby).code };
  };

  test('na 10 verschillende foute codes weigert de hub daar elke code, ook een goede', async (t) => {
    const h = await startHub(t, DOMEIN);
    const { ben, code } = await goedeCode(h);
    await raad(h, 10);
    assert.deepEqual(await h.meedoen(code, 'eva'), { ok: false, reden: 'te_vaak', tekst: TE_VAAK });
    const pagina = await h.haal(`/u/${code}`);
    assert.equal(pagina.status, 429);
    assert.doesNotMatch(pagina.tekst, /VER-12|Ben/);
    assert.equal(h.hub.sleutels.linkVan(h.hub.sleutels.bekijk(code).lobby.id).gebruikt, 0, 'niets verbruikt');
    // Een sleutel heeft daar geen last van.
    await h.toegelaten(ben);
    h.klok.verder(16 * MINUUT);
    assert.equal((await h.meedoen(code, 'eva')).ok, true);
  });

  test('de pagina en /meedoen tellen samen, en dezelfde code telt één keer', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (let i = 0; i < 5; i++) assert.equal((await h.haal(`/u/${foutCode(i)}`)).status, 404);
    for (let i = 0; i < 30; i++) assert.equal(await reden(h, foutCode(0)), 'onbekend');
    await raad(h, 5, 5);
    assert.equal(await reden(h, foutCode(20)), 'te_vaak');
    assert.equal((await h.haal(`/u/${foutCode(21)}`)).status, 429);
  });

  test('de 15 minuten tellen vanaf de eerste foute code', async (t) => {
    const h = await startHub(t, DOMEIN);
    await raad(h, 1);
    h.klok.verder(14 * MINUUT);
    await raad(h, 9, 1);
    assert.equal(await reden(h, foutCode(20)), 'te_vaak');
    h.klok.verder(MINUUT + 1000);
    assert.equal(await reden(h, foutCode(21)), 'onbekend');
  });

  test('een foute sleutel telt mee, maar blokkeert geen goede', async (t) => {
    const h = await startHub(t, DOMEIN);
    const { ben, code } = await goedeCode(h);
    for (let i = 0; i < 12; i++) await h.geweigerd(persoon('eva', { sleutel: foutSleutel(i) }), T.sleutel);
    assert.equal(await reden(h, code), 'te_vaak');
    await h.toegelaten(ben);
  });

  test('per IP, bij IPv6 per /64', async (t) => {
    const h = await startHub(t, PROXY_MET_LIJST);
    const van = (xff) => ({ koppen: { 'x-forwarded-for': xff } });
    await raad(h, 10, 0, van('2001:db8:1::1'));
    assert.equal(await reden(h, foutCode(10), van('2001:db8:1::ffff')), 'te_vaak');
    assert.equal(await reden(h, foutCode(11), van('2001:db8:2::1')), 'onbekend');
    assert.equal(await reden(h, foutCode(12), van('203.0.113.7')), 'onbekend');
    // Een vervalst deel links ontwijkt de blokkade niet.
    assert.equal(await reden(h, foutCode(13), van('203.0.113.99, 2001:db8:1::1')), 'te_vaak');
  });

  test('een herstart sluit niemand met een sleutel buiten', async (t) => {
    const env = { ...DOMEIN, LOBBY_DATA: join(tijdelijk(t), 'data') };
    const eerst = await startHub(t, env);
    const { sleutel } = eerst.hub.sleutels.geef({ wie: 'ben' });
    await eerst.sluit();
    const h = await startHub(t, env);
    await raad(h, 10);
    await h.toegelaten(persoon('ben', { sleutel }));
  });
});

describe('geweigerd vandaag en het log', () => {
  test('telt verschillende weigeringen per dag', async (t) => {
    const h = await startHub(t, DOMEIN);
    const vandaag = async () => (await h.status()).geweigerdVandaag;
    const fout = persoon('eva', { sleutel: foutSleutel(1) });
    assert.equal(await vandaag(), 0);
    for (let i = 0; i < 3; i++) await h.probeer(fout);
    assert.equal(await vandaag(), 1);
    await h.probeer(persoon('noor', { sleutel: foutSleutel(2) }));
    await h.meedoen(foutCode(1), 'noor');
    assert.equal(await vandaag(), 3);
    h.klok.verder(24 * UUR);
    assert.equal(await vandaag(), 0);
    await h.probeer(fout);
    assert.equal(await vandaag(), 1);
  });

  test('fouten binnen een lobby, een foute Host, foute invoer en nog geen naam tellen niet', async (t) => {
    const h = await startHub(t, DOMEIN);
    await h.mis(persoon('ben'), 'lees', { lobby: 'bestaat-niet' });
    await h.mis(persoon('ben'), 'start', {});
    await h.haal('/', { koppen: { host: 'elders.test' } });
    const lobby = await h.lobby(persoon('ben'));
    assert.equal((await h.meedoen(h.hub.sleutels.linkVan(lobby).code)).reden, 'naam');
    assert.equal((await h.status()).geweigerdVandaag, 0);
  });

  test('het log bevat nooit een code, sleutel, naam of adres', async (t) => {
    const h = await startHub(t, DOMEIN);
    const ben = persoon('ben');
    const lobby = await h.lobby(ben, { naam: 'zoutje-lobby' });
    const { code } = h.hub.sleutels.linkVan(lobby);
    const gast = await h.meedoen(code, 'zoutje-gast');
    await h.probeer(persoon('eva', { sleutel: foutSleutel(3) }));
    await h.meedoen(foutCode(3), 'zoutje-naam');
    await h.haal(`/u/${foutCode(4)}`);
    await h.post('/host', { naam: 'zoutje-host', email: 'zoutje@elders.test' });
    await h.post('/meedoen', `{"code":"${code}","naam":"zoutje"`);
    h.hub.sleutels.trekLinksIn(lobby);
    await h.meedoen(code, 'zoutje-te-laat');
    await h.haal(`/u/${code}`);

    const log = h.logregels.join('\n');
    assert.ok(h.logregels.length >= 1, 'een weigering hoort in het log');
    const geheimen = ['zoutje', 'ben@voorbeeld.nl', 'elders.test', foutSleutel(3), foutCode(3), foutCode(4), code, code.replace('-', ''),
      gast.sleutel, gast.sleutel.slice(4), h.sleutel(ben)];
    for (const geheim of geheimen) assert.ok(!log.includes(geheim), `in het log: ${geheim}`);
  });

  test('één adres kan het log en de telling niet voor iedereen dichtzetten', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN });
    const van = (xff, i) => persoon('eva', { sleutel: foutSleutel(i), xff });
    for (let i = 0; i < 120; i++) await h.probeer(van('203.0.113.1', i));
    assert.equal(h.logregels.length, 101);
    assert.match(h.logregels.at(-1), /grens: 100 weigeringen van IP 203\.0\.113\.1/);
    await h.probeer(van('203.0.113.2', 0));
    assert.equal(h.logregels.length, 102);
    // Zonder bruikbare X-Forwarded-For waarschuwt de hub één keer.
    await h.probeer(persoon('ben'));
    await h.probeer(persoon('ben'));
    assert.equal(h.logregels.filter((r) => r.includes('X-Forwarded-For')).length, 1);
  });
});
