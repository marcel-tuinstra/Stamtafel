// De routes van het beheerscherm: een pagina zonder gegevens, alleen vanaf de eigen site, en een koekje dat zegt wie je bent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { openBeheer } from '../src/sessie.mjs';
import { persoon, startHub, UUR } from './hulp.mjs';

const [sanne, ben] = ['sanne', 'ben'].map((n) => persoon(n));
const ROUTES = ['/beheer/open', '/beheer/stand', '/beheer/doe', '/beheer/sluit'];

// Een hub met een lobby van Sanne waarin Ben meepraat, en een browser die het koekje onthoudt.
async function proef(t, env = {}) {
  const h = await startHub(t, env);
  const { adres } = h.instellingen;
  const lobby = await h.lobby(sanne, { naam: 'geheimproject', meepraten: [ben] });
  const sleutels = () => {
    const { id } = h.hub.sleutels.zoek(h.sleutel(sanne));
    return openBeheer({ db: h.hub.db, nu: h.klok(), email: sanne.email, computerId: id, adres, host: true }, lobby);
  };
  let koekje = '';
  async function vraag(pad, inhoud = {}, { koppen = {}, ruw } = {}) {
    const res = await h.haal(pad, {
      methode: 'POST',
      koppen: { 'content-type': 'application/json', origin: adres, ...(koekje && { cookie: `anders=1; ${koekje}` }), ...koppen },
      body: ruw ?? JSON.stringify(inhoud),
    });
    const gezet = res.koppen['set-cookie']?.[0];
    if (gezet) koekje = gezet.split(';')[0].endsWith('=') ? '' : gezet.split(';')[0];
    let json;
    try { json = JSON.parse(res.tekst); } catch { json = undefined; }
    return { ...res, json, gezet };
  }
  const open = async () => {
    const s = sleutels();
    const res = await vraag('/beheer/open', { lobby: s.lobbysleutel, host: s.hostsleutel });
    assert.equal(res.json.ok, true, res.tekst);
    return { ...res, sleutels: s };
  };
  return { h, adres, lobby, vraag, open, sleutels, koekje: () => koekje, zet: (k) => { koekje = k; } };
}

test('GET /beheer: voor iedereen dezelfde pagina zonder gegevens, met een strenge CSP', async (t) => {
  const { h, open, koekje } = await proef(t);
  const leeg = await h.haal('/beheer');
  await open();
  const binnen = await h.haal('/beheer', { koppen: { cookie: koekje() } });
  assert.equal(leeg.status, 200);
  assert.equal(binnen.tekst, leeg.tekst);
  assert.ok(!leeg.tekst.includes('geheimproject') && !/sanne|voorbeeld\.nl/.test(leeg.tekst));
  assert.equal(leeg.koppen['cache-control'], 'no-store');
  const csp = leeg.koppen['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.ok(!csp.includes('unsafe'));
  // De hashes horen bij wat er echt in de pagina staat, en er zijn geen style-attributen.
  for (const [richtlijn, tag] of [['style-src', 'style'], ['script-src', 'script']]) {
    const inhoud = leeg.tekst.split(`<${tag}>`)[1].split(`</${tag}>`)[0];
    assert.ok(csp.includes(`${richtlijn} 'sha256-${createHash('sha256').update(inhoud).digest('base64')}'`), richtlijn);
    if (tag === 'script') assert.doesNotThrow(() => new Function(inhoud));
  }
  assert.ok(!/\sstyle=/.test(leeg.tekst.split('<script>')[0]));
  // Stuurt een browser het formulier ooit zelf, dan niet met de sleutels in het adres.
  assert.match(leeg.tekst, /<form id="slot"[^>]* method="post"/);
});

test('POST /beheer/*: alleen met de eigen Origin, als JSON en niet te groot', async (t) => {
  const { h, adres, vraag, open, koekje } = await proef(t);
  await open();
  for (const pad of ROUTES) {
    const zonder = await h.haal(pad, { methode: 'POST', koppen: { 'content-type': 'application/json', cookie: koekje() }, body: '{}' });
    assert.equal(zonder.status, 403, `${pad} zonder Origin`);
    for (const origin of ['https://kwaad.voorbeeld.nl', 'null', `${adres}0`]) {
      assert.equal((await vraag(pad, {}, { koppen: { origin } })).status, 403, `${pad} vanaf ${origin}`);
    }
    assert.equal((await vraag(pad, {}, { koppen: { 'content-type': 'text/plain' } })).status, 415, pad);
    assert.equal((await h.haal(pad, { koppen: { origin: adres } })).status, 405, pad);
    assert.equal((await vraag(pad, {}, { ruw: 'geen json' })).status, 400, pad);
  }
  assert.equal((await vraag('/beheer/doe', {}, { ruw: JSON.stringify({ x: 'a'.repeat(70_000) }) })).status, 413);
  assert.equal((await vraag('/beheer/anders')).status, 404);
  // Niets daarvan deed iets: het koekje werkt nog.
  assert.equal((await vraag('/beheer/stand')).json.ok, true);
});

test('openen: verkeerde sleutels geven geen koekje, goede een koekje dat alleen de browser ziet', async (t) => {
  const { h, vraag, open } = await proef(t);
  const fout = await vraag('/beheer/open', { lobby: 'AAAA-AAAA', host: 'host-geheimpje' });
  assert.deepEqual([fout.status, fout.json.ok, fout.json.reden, fout.json.nog, fout.gezet], [200, false, 'fout', 2, undefined]);
  const leeg = await vraag('/beheer/open', { lobby: 5 });
  assert.equal(leeg.json.reden, 'leeg');

  const { json, gezet, tekst, sleutels } = await open();
  assert.match(gezet, /^beheer=[^;]{32}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600$/);
  assert.equal(json.koekje, undefined);
  assert.ok(!tekst.includes(gezet.split(';')[0].split('=')[1]));
  assert.deepEqual([json.stand.lobby.naam, json.stand.mensen.length, json.tot], ['geheimproject', 2, h.klok() + UUR]);
  const log = h.logregels.join('\n');
  for (const geheim of [sleutels.hostsleutel, 'host-geheimpje', gezet.split(';')[0].split('=')[1]]) assert.ok(!log.includes(geheim));
});

test('met het koekje: stand, iemand eruit, een nieuwe sessie zonder jezelf buiten te sluiten, en uitloggen', async (t) => {
  const { h, lobby, vraag, open, koekje, zet } = await proef(t);
  const leden = () => h.hub.db.prepare('SELECT email FROM deelnemers WHERE lobby_id = ? ORDER BY email').all(lobby).map((d) => d.email);
  const slot = async (pad, inhoud) => {
    const res = await vraag(pad, inhoud);
    assert.deepEqual([res.json.ok, res.json.reden, res.json.stand], [false, 'slot', undefined], pad);
    assert.match(res.gezet, /^beheer=; .*Max-Age=0$/);
  };
  // Zonder of met een verzonnen koekje gebeurt er niets.
  await slot('/beheer/stand');
  zet('beheer=verzonnen');
  await slot('/beheer/doe', { doe: 'verwijder', wie: ben.email });
  assert.deepEqual(leden(), [ben.email, sanne.email]);

  await open();
  assert.equal((await vraag('/beheer/stand')).json.stand.lobby.naam, 'geheimproject');
  const sessie = await vraag('/beheer/doe', { doe: 'nieuwe_sessie', mee: [ben.email] });
  assert.equal(sessie.json.ok, true, sessie.tekst);
  assert.deepEqual(sessie.json.links.map((l) => l.wie), [ben.email]);
  assert.deepEqual(leden(), [sanne.email]);
  // Wie erom vroeg, blijft binnen: dit koekje werkt nog.
  assert.equal((await vraag('/beheer/stand')).json.stand.mensen[1].plek, 'wacht op terug');
  const weg = await vraag('/beheer/doe', { doe: 'verwijder', wie: ben.email });
  assert.equal(weg.json.stand.mensen[1].plek, 'eruit');
  assert.equal((await vraag('/beheer/doe', { doe: 'iets' })).json.reden, 'kan_niet');

  const oud = koekje();
  const uit = await vraag('/beheer/sluit');
  assert.equal(uit.json.ok, true);
  assert.match(uit.gezet, /Max-Age=0$/);
  zet(oud);
  await slot('/beheer/stand');
});

test('het koekje verloopt na een uur, en een tweede keer openen maakt het vorige waardeloos', async (t) => {
  const { h, vraag, open, koekje, zet } = await proef(t);
  await open();
  const een = koekje();
  await open();
  assert.notEqual(koekje(), een);
  zet(een);
  assert.equal((await vraag('/beheer/stand')).json.reden, 'slot', 'het vorige koekje van deze browser');
  await open();
  h.klok.verder(UUR);
  assert.equal((await vraag('/beheer/doe', { doe: 'sluit' })).json.reden, 'slot');
  assert.equal(h.hub.db.prepare("SELECT count(*) AS n FROM lobbys WHERE status = 'gesloten'").get().n, 0);
});

test('op https heet het koekje __Host-beheer en gaat het alleen versleuteld mee', async (t) => {
  const { open, vraag } = await proef(t, { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' });
  const { gezet } = await open();
  assert.match(gezet, /^__Host-beheer=[^;]{32}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600; Secure$/);
  assert.equal((await vraag('/beheer/stand')).json.ok, true);
});

test('de netwerkregels gelden ook voor beheer', async (t) => {
  const h = await startHub(t, { LOBBY_IP_ADRESSEN: '192.0.2.0/24' });
  assert.equal((await h.haal('/beheer')).status, 403);
  for (const pad of ROUTES) {
    const res = await h.post(pad, {}, { koppen: { origin: h.instellingen.adres } });
    assert.deepEqual([res.status, res.json.reden], [403, 'ip'], pad);
  }
});
