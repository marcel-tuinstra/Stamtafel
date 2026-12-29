// De routes van het beheerscherm: een pagina zonder gegevens, alleen vanaf de eigen site, en een koekje dat zegt wie je bent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { openBeheer } from '../src/sessie.mjs';
import { beheerRekenaar } from '../src/web/beheer.mjs';
import { rekenaar } from '../src/web/stand.mjs';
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
  assert.deepEqual(leeg.tekst.match(/id="k-[a-z]+"/g), ['id="k-uit"', 'id="k-nieuw"', 'id="k-dicht"']);
  // Stuurt een browser het formulier ooit zelf, dan niet met de sleutels in het adres.
  assert.match(leeg.tekst, /<form id="slot"[^>]* method="post"/);
});

// Wat de pagina in de lijst en de bovenste kaart zet, uit een verzonnen stand.
const L = beheerRekenaar(rekenaar().tijd);
const om = new Date(2027, 0, 15, 0, 10).getTime();
const ai = (computer, soort = computer.endsWith('codex') ? 'ChatGPT' : 'Claude', stand = 'weg', eigen = false) =>
  ({ naam: `sanne-${computer}`, computer, eigen, kenmerk: computer, soort, stand, sinds: om });
const mens = (ais, extra) => ({ wie: 'sanne', naam: 'Sanne', host: true, plek: 'binnen', verdacht: false, ais, ...extra });
const lobbyStand = (mensen, extra) => ({ lobby: { status: 'open', activiteit: 'actief' }, mensen, verdacht: null, nieuweSessie: false, uitnodiging: null, ...extra });
const chips = (m, opties) => L.regels(m, opties).flatMap((r) => r.ais);

test('beheerlijst: een regel per soort computer met nummers, in vaste volgorde en nooit op stand', () => {
  const ais = [ai('werklaptop', 'Claude', 'weg', true), ai('apple-codex'), ai('windows-claude'), ai('apple-claude-2'), ai('linux-claude'),
    ai('dakterras', 'Anders'), ai('apple-claude'), ai('mac-claude', 'ChatGPT', 'weg', true)];
  const lijst = (rij) => L.regels(mens(rij)).map((r) => [r.naam, r.ais.map((a) => a.label)]);
  const verwacht = [['Mac', ['Claude', 'Claude 2', 'ChatGPT']], ['Windows', ['Claude']], ['Linux', ['Claude']],
    ['dakterras', ['Anders']], ['mac-claude', ['ChatGPT']], ['werklaptop', ['Claude']]];
  assert.deepEqual(lijst(ais), verwacht);
  assert.deepEqual(lijst([...ais].reverse().map((a, i) => ({ ...a, stand: i % 2 ? 'actief' : 'wacht' }))), verwacht);
  assert.deepEqual(chips(mens([ai('apple-claude-2'), ai('apple-claude')])).map((a) => a.naam), ['sanne-apple-claude', 'sanne-apple-claude-2']);
  // Zelf zo genoemd, ook al lijkt het op een computersoort: dan is het een eigen naam.
  assert.deepEqual(lijst([ai('apple-claude', 'Claude', 'weg', true)]), [['apple-claude', ['Claude']]]);
  // Bij een ander geen soort computer: alles op een regel, Claude eerst.
  const ben = mens([ai('windows-codex'), ai('windows-claude'), ai('apple-claude')], { wie: 'ben', host: false });
  assert.deepEqual(L.regels(ben).map((r) => [r.naam, r.ais.map((a) => a.label)]), [['', ['Claude', 'Claude 2', 'ChatGPT']]]);
  // Ook als de computernaam van ChatGPT eerder in het alfabet staat.
  assert.deepEqual(chips(mens([ai('apple-codex'), ai('windows-claude')], { host: false })).map((a) => a.label), ['Claude', 'ChatGPT']);
  // De keuze hangt aan de computer, niet aan zijn plaats in de rij.
  assert.equal(chips(mens([{ ...ai('computer-2'), kenmerk: 'vast' }]))[0].sleutel, 'sanne|vast');
});

test('beheerlijst: de regel over een kwijte computer telt goed, en waarschuwt als het er meer zijn', () => {
  const regels = (ais) => L.regels(mens(ais)).filter(L.isSysteem).map(L.kwijtTekst);
  assert.match(regels([ai('apple-claude'), ai('apple-codex')])[0], /^Mac kwijt\? Dan stoppen deze 2 AI's\./);
  assert.match(regels([ai('windows-claude')])[0], /^Windows kwijt\? Dan stopt deze AI\./);
  assert.match(regels([ai('apple-claude'), ai('apple-claude-2')])[0], /^Dit zijn meer computers samen\./);
  // Een eigen naam krijgt geen knop: daar weet de pagina niets over.
  assert.deepEqual(regels([ai('werklaptop')]), []);
});

test('beheerlijst: het getal bovenaan is het aantal stippen, en de tik zegt naam en stand', () => {
  const host = mens([ai('apple-claude', 'Claude', 'actief'), { ...ai('apple-codex', 'ChatGPT', 'wacht'), sinds: om - 3_600_000 }, ai('windows-claude')]);
  const ben = mens([ai('windows-codex', 'ChatGPT', 'actief')], { wie: 'ben', host: false });
  const eruit = mens([ai('apple-claude', 'Claude', 'actief')], { wie: 'kim', host: false, plek: 'eruit' });
  const stippen = (mensen) => mensen.flatMap((m) => chips(m)).filter((a) => a.aan).length;
  for (const [mensen, kop] of [[[host, ben, eruit], "2 AI's werken nu."], [[host, eruit], '1 AI werkt nu.'], [[eruit], 'Niemand werkt nu.']]) {
    const kaart = L.melding(lobbyStand(mensen));
    assert.deepEqual([kaart.kop, kaart.tekst], [kop, 'Verder niets bijzonders.']);
    assert.equal(stippen(mensen), Number.parseInt(kop, 10) || 0);
  }
  const [werkt, wacht, weg] = chips(host).map((a) => `${a.naam}: ${a.stand}`);
  assert.equal(werkt, 'sanne-apple-claude: werkt nu');
  assert.match(wacht, /^sanne-apple-codex: chat staat open, laatst bezig .*om 23:10$/);
  assert.match(weg, /^sanne-windows-claude: weg sinds /);
  assert.equal(chips({ ...ben, plek: 'wacht op terug' })[0].stand, 'nog niet terug');
  assert.deepEqual([chips(eruit)[0].stand, chips(eruit)[0].aan], ['weg', false]);
});

test('beheerlijst: een oude tijd krijgt een datum, en zonder tijd staat er geen', () => {
  const stand = (hoe, sinds) => chips(mens([{ ...ai('apple-claude', 'Claude', hoe), sinds }]))[0].stand;
  const gisteren = new Date().setHours(0, 0, 0, 0) - 1;
  const lang = new Date(2020, 0, 15, 12).getTime();
  assert.match(stand('wacht', gisteren), /^chat staat open, laatst bezig gisteren om 23:59$/);
  assert.match(stand('wacht', lang), /^chat staat open, laatst bezig 15 januari om 12:00$/);
  assert.equal(stand('wacht', null), 'chat staat open');
  assert.equal(stand('weg', gisteren), 'weg sinds gisteren');
  assert.equal(stand('weg', new Date().setHours(0, 0, 0, 0)), 'weg sinds 00:00');
  assert.equal(stand('weg', null), 'weg');
});

test('beheerkaart: wat voorgaat, en wie er meetelt', () => {
  const host = mens([ai('apple-claude', 'Claude', 'actief')]);
  const kim = mens([], { wie: 'kim', host: false, plek: 'eruit' });
  const lobby = (extra) => ({ status: 'open', activiteit: 'actief', ...extra });
  const alles = {
    verdacht: { wie: 'gast', ai: 'gast-linux' }, nieuweSessie: true, lobby: lobby({ activiteit: 'bijna dicht', sluitOp: om }),
  };
  const weg = { wie: 'kim', naam: 'Kim' };
  const kop = (extra, opties) => L.melding(lobbyStand([host, kim], extra), opties).kop;
  const zonderAlarm = { ...alles, verdacht: null };
  const dicht = { ...alles, lobby: lobby({ status: 'gesloten', activiteit: 'bijna dicht' }) };
  assert.equal(kop(alles, { weg, bekend: 'gast-linux' }), 'Ken jij gast-linux?');
  assert.equal(kop(zonderAlarm, { weg, bekend: 'gast-linux' }), 'Kim is eruit.');
  assert.equal(kop(zonderAlarm, { bekend: 'gast-linux' }), 'gast-linux hoort erbij.');
  assert.equal(kop(dicht, { weg }), 'Deze lobby is dicht.');
  assert.equal(kop(zonderAlarm), 'De nieuwe sessie loopt.');
  assert.equal(kop({ lobby: alles.lobby }), 'Deze lobby gaat bijna dicht.');
  // Is hij alweer terug, dan niet meer "eruit".
  assert.equal(kop({}, { weg: { wie: 'sanne', naam: 'Sanne' } }), '1 AI werkt nu.');
  const vreemd = L.melding(lobbyStand([host, kim], { uitnodiging: {} }), { weg: { ...weg, verdacht: true } });
  assert.deepEqual(vreemd.knoppen.map((k) => k.doe), ['trek', 'kies']);

  assert.deepEqual(['binnen', 'uitgenodigd', 'eruit', 'wacht op terug'].map((plek) => L.zitErin(mens([], { host: false, plek }))), [true, true, false, false]);
  assert.equal(L.zitErin(mens([])), false);
  const namen = ['ben@voorbeeld.nl (apple-claude)', 'ben@voorbeeld.nl (windows-codex)', 'ben@voorbeeld.nl'];
  assert.equal(L.namenVan({ wie: 'ben@voorbeeld.nl', ais: namen.map((naam) => ({ naam })) }), 'ben@voorbeeld.nl (apple-claude, windows-codex)');

  // Een nieuwe computer gaat voor alles behalve een foute klik, geen verbinding en een onbekende AI.
  const nieuw = { nieuweComputer: { id: 'x', naam: 'Windows', sinds: om } };
  assert.equal(kop(nieuw, { weg }), 'Nieuwe computer: Windows');
  assert.match(kop({ ...nieuw, verdacht: { wie: 'gast', ai: 'gast-linux', sinds: om } }), /^Ken jij/);
  assert.equal(kop(nieuw, { fout: 'Mis.' }), 'Dat lukte niet');
});

test('beheerkaart: het alarm noemt geen getal, en zonder verbinding geen stippen', () => {
  const host = mens([ai('apple-claude', 'Claude', 'actief')]);
  const alarm = lobbyStand([host], { verdacht: { wie: 'gast', ai: 'gast-linux', sinds: om } });
  const rood = L.melding(alarm);
  assert.equal(rood.tekst, 'Deze AI kwam binnen nadat er foute sleutels waren geprobeerd.');
  assert.doesNotMatch(`${rood.kop} ${rood.tekst}`, /\d/);
  const los = { verbroken: true, gezienOp: om };
  for (const stand of [alarm, lobbyStand([host])]) {
    const kaart = L.melding(stand, los);
    assert.deepEqual([kaart.kop, kaart.tekst, kaart.knoppen], ['Geen verbinding.', 'Dit is de stand van 00:10.', []]);
  }
  assert.deepEqual(chips(host, los).map((a) => [a.aan, a.stand]), [[false, 'werkte om 00:10']]);
  // Ging er iets anders mis, dan staat dat er eerst. Weer verbinding: alles gewoon.
  assert.equal(L.melding(alarm, { ...los, fout: 'Beheer is nog open.' }).klas, 'rand');
  assert.equal(chips(host)[0].aan, true);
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
