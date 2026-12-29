import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { certificaat, heeft, persoon, startHub, tijdelijk, verzoek } from './hulp.mjs';

const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };
const PROXY = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const LIJST = { ...PROXY, ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.7' };
const ping = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
const json = { 'content-type': 'application/json' };
const post = (h, koppen = {}, body = ping) => h.haal('/mcp', { methode: 'POST', koppen: { ...json, ...koppen }, body });

test('Host: alleen de eigen naam (tegen DNS-rebinding)', async (t) => {
  const lokaal = await startHub(t, DOMEIN);
  for (const host of ['127.0.0.1:4817', 'localhost', 'localhost:9999', '[::1]:1']) {
    assert.equal((await post(lokaal, { host })).status, 200, host);
  }
  for (const host of ['elders.test', '127.0.0.1.elders.test', 'localhost.elders.test', '192.168.1.1']) {
    for (const pad of ['/', '/status.json', '/plugin.git/info/refs?service=git-upload-pack']) {
      assert.equal((await lokaal.haal(pad, { koppen: { host } })).status, 421, `${host} ${pad}`);
    }
    const r = await post(lokaal, { host });
    assert.equal(r.status, 421, host);
    assert.equal(r.tekst.trim(), 'Onbekende Host-kop. Gebruik http://127.0.0.1:4817. Achter een proxy: laat die de Host-kop doorgeven.');
  }

  const openbaar = await startHub(t, { ...PROXY, ...DOMEIN });
  assert.equal((await post(openbaar, { host: 'lobby.voorbeeld.nl:443' })).status, 200);
  for (const host of ['127.0.0.1', 'localhost', 'ander.voorbeeld.nl']) {
    assert.equal((await post(openbaar, { host })).status, 421, host);
  }
});

test('Origin: een andere website komt er niet in, en nergens CORS', async (t) => {
  const h = await startHub(t, DOMEIN);
  for (const origin of ['https://elders.test', 'null', 'http://127.0.0.1:9999', 'http://localhost:4817']) {
    const r = await post(h, { origin });
    assert.equal(r.status, 403, origin);
    assert.equal(r.tekst.trim(), 'Verzoek vanaf een andere website geweigerd.');
  }
  const eigen = await post(h, { origin: 'http://127.0.0.1:4817' });
  assert.equal(eigen.status, 200);
  const opties = await h.haal('/mcp', { methode: 'OPTIONS', koppen: { origin: 'https://elders.test' } });
  assert.ok([403, 404, 405].includes(opties.status), String(opties.status));
  for (const r of [eigen, opties, await h.haal('/status.json')]) {
    assert.deepEqual(Object.keys(r.koppen).filter((k) => k.startsWith('access-control-')), []);
  }
});

test('alleen JSON via POST, en niet te groot', async (t) => {
  const h = await startHub(t, DOMEIN);
  // Een formulier op een andere website mag geen verzoek kunnen nadoen.
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
    assert.equal((await post(h, { 'content-type': type })).status, 415, type);
  }
  const get = await h.haal('/mcp');
  assert.equal(get.status, 405);
  assert.equal(get.koppen.allow, 'POST');

  const groot = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { x: 'x'.repeat(70_000) } });
  assert.equal((await post(h, { 'content-length': Buffer.byteLength(groot) }, groot)).status, 413);
  const bom = gzipSync(Buffer.alloc(2_000_000, 'x'));
  for (const [pad, type] of [['/mcp', 'application/json'], ['/plugin.git/git-upload-pack', 'application/x-git-upload-pack-request']]) {
    const r = await h.haal(pad, { methode: 'POST', body: bom, koppen: { 'content-type': type, 'content-encoding': 'gzip', 'git-protocol': 'version=2' } });
    assert.ok([400, 413, 415].includes(r.status), `${pad}: ${r.status}`);
  }
  assert.equal((await post(h)).status, 200, 'de hub leeft nog');
});

test('geweigerde toegang geeft nooit 401 of 403 op /mcp', async (t) => {
  for (const env of [{}, LIJST, { ...LIJST, LOBBY_PROXIES: '10.9.9.9' }]) {
    const h = await startHub(t, env);
    const init = await h.mcp('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.status, 200);
    assert.equal(init.json.result.serverInfo.name, 'lobby');
    assert.equal(init.koppen['mcp-session-id'], undefined);
    const lijst = await h.mcp('tools/list', {});
    assert.equal(lijst.status, 200);
    assert.equal(lijst.json.result.tools.length, 12);
    const roep = await h.mcp('tools/call', { name: 'lees', arguments: {} });
    assert.equal(roep.status, 200);
    assert.equal(roep.json.result.isError, true);
    assert.match(roep.json.result.content[0].text, /^(Deze computer|Deze hub werkt alleen via|Deze lobby werkt alleen vanaf)/);
    assert.ok(roep.json.result._meta['lobby/reden']);
    assert.equal(roep.koppen['www-authenticate'], undefined);
    const ontdek = await h.haal('/.well-known/oauth-protected-resource');
    assert.ok([403, 404].includes(ontdek.status));
  }
});

test('geweigerd IP op andere routes: 403', async (t) => {
  const h = await startHub(t, LIJST);
  for (const pad of ['/', '/status.json', '/plugin.git/info/refs?service=git-upload-pack']) {
    const koppen = { 'x-forwarded-for': '198.51.100.1', 'git-protocol': 'version=2' };
    const r = await h.haal(pad, { koppen });
    assert.equal(r.status, 403, pad);
    assert.equal(r.tekst, 'Deze lobby werkt alleen vanaf bepaalde netwerken, zoals dat van je werk. Jij zit nu op een ander netwerk. Verbind met dat netwerk of met de VPN en probeer het opnieuw.');
    assert.equal((await h.haal(pad, { koppen: { ...koppen, 'x-forwarded-for': '203.0.113.7' } })).status, 200, pad);
  }
});

test('meer X-Forwarded-For-koppen tellen in volgorde', async (t) => {
  const h = await startHub(t, LIJST);
  await h.toegelaten(persoon('ben', { xff: ['198.51.100.1', '203.0.113.7'] }));
  await h.geweigerd(persoon('ben', { xff: ['203.0.113.7', '198.51.100.1'] }), 'Deze lobby werkt alleen vanaf bepaalde netwerken, zoals dat van je werk. Jij zit nu op een ander netwerk. Verbind met dat netwerk of met de VPN en probeer het opnieuw.');
});

test('andere koppen met een IP-adres gebruikt de hub niet', async (t) => {
  const h = await startHub(t, LIJST);
  const koppen = { 'x-real-ip': '203.0.113.7', forwarded: 'for=203.0.113.7', 'cf-connecting-ip': '203.0.113.7' };
  assert.equal((await h.haal('/', { koppen })).status, 403);
});

test('https met een eigen certificaat', { skip: !heeft('openssl') && 'openssl ontbreekt' }, async (t) => {
  const { cert, key } = certificaat(tijdelijk(t));
  const h = await startHub(t,
    { ...DOMEIN, LOBBY_ADRES: 'https://localhost', LOBBY_CERTIFICAAT: cert, LOBBY_SLEUTEL: key, LOBBY_LUISTER: '127.0.0.1' },
    { tls: { ca: readFileSync(cert), servername: 'localhost' } });
  await h.toegelaten(persoon('ben'));
  assert.equal((await h.haal('/')).status, 200);
  const kaal = await verzoek(h.poort, { koppen: { host: 'localhost' } }).then((r) => r.status, () => 'geen antwoord');
  assert.notEqual(kaal, 200, 'geen http op de https-poort');
});

test('statuspagina: alleen cijfers, geen namen, adressen, codes of sleutels', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.test' });
  const zoutje = (naam, extra) => persoon(naam, { email: `${naam}.zoutje@voorbeeld.test`, computer: `zoutje-laptop-${naam}`, ...extra });
  const sanne = zoutje('sanne');
  const ben = zoutje('ben');
  const lobby = await h.lobby(sanne, { naam: 'zoutje-lobby', doel: 'zoutje-doel', uitgenodigd: [ben] });
  await h.goed(sanne, 'vraag', { tekst: 'zoutje-vraag', van: 'persoon' });
  await h.goed(sanne, 'noteer', { soort: 'aanname', tekst: 'zoutje-aanname', van: 'ai' });
  await h.toegelaten(ben);
  await h.probeer(zoutje('eva', { sleutel: `lob_${'z'.repeat(32)}` }));

  const cijfers = await h.status();
  // Alleen Sanne deed iets: Ben vroeg alleen het menu op. Twee lobby's, want de testhulp maakt er een om elkaar te leren kennen.
  const een = { Claude: 1, ChatGPT: 0, Anders: 0 };
  const uren = Array.from({ length: 24 }, (_, uur) => (uur === 12 ? een : { Claude: 0, ChatGPT: 0, Anders: 0 }));
  assert.deepEqual(cijfers, {
    verbonden: 2, lobbysOpen: 1, vragenOpen: 2, anderePlugin: 0, geweigerdVandaag: 1,
    starten: 'Alleen met een e-mailadres van een vast domein', netwerk: 'Alleen eigen netwerk', verbinding: 'Niet versleuteld (http)',
    actiefNu: een, uren, uur: 12, aisVandaag: 1, drukste: { aantal: 1, uur: 12 }, onlineSinds: h.klok(),
    totaal: { ais: 1, urenSamen: 0, klussenKlaar: 0, foutGeweerd: 1, lobbys: 2 },
  });

  const pagina = await h.haal('/');
  const status = await h.haal('/status.json');
  assert.equal(pagina.status, 200);
  const { code } = h.hub.sleutels.linkVan(lobby);
  for (const r of [pagina, status]) {
    const alles = r.tekst + JSON.stringify(r.koppen);
    for (const geheim of ['zoutje', 'voorbeeld.test', code, code.replace('-', ''), h.sleutel(sanne).slice(4)]) {
      assert.ok(!alles.includes(geheim), `zichtbaar: ${geheim}`);
    }
    assert.equal(r.koppen['x-content-type-options'], 'nosniff');
    assert.equal(r.koppen['cache-control'], 'no-store');
  }
  // Eén eigen script (de hash staat in de koppen, zie uitnodigen.test.mjs) en verder niets van buiten.
  assert.equal(pagina.tekst.match(/<script/gi).length, 1);
  assert.doesNotMatch(pagina.tekst, /\bsrc=|<link(?! rel="icon" href="data:)|<form/i);
  assert.match(pagina.koppen['content-security-policy'], /default-src 'none'/);
  assert.match(pagina.tekst, /claude:\/\/code\/new\?q=/);
  assert.doesNotMatch(pagina.tekst, /lob_|\/u\//);

  h.klok.verder(16 * 60_000);
  assert.equal((await h.status()).verbonden, 0);
});
