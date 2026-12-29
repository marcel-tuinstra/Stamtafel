// Beheer voor de host, een nieuwe sessie met terug-links, het raden en het seintje dat alleen de host krijgt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hernoem } from '../src/hernoemen.mjs';
import { leesCode } from '../src/sleutels.mjs';
import { heropen } from '../src/opslag.mjs';
import { maakBeheer, nieuweSessie, openBeheer } from '../src/sessie.mjs';
import { beheerRekenaar } from '../src/web/beheer.mjs';
import { rekenaar } from '../src/web/stand.mjs';
import { MINUUT, persoon, startHub, UUR } from './hulp.mjs';

const DAG = 24 * UUR;
const [sanne, ben, kim, gast] = ['sanne', 'ben', 'kim', 'gast'].map((n) => persoon(n));
const ADRES = 'https://lobby.voorbeeld.nl';
const BRON = { teller: '192.0.2.10' };
const vals = (letter) => `lob_${letter.repeat(32)}`;

// Sanne heeft een lobby met Ben (praat mee) en Kim (kijkt mee).
async function proef(t, opties = {}) {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { naam: 'website', meepraten: [ben], meekijken: [kim], ...opties });
  const beheer = maakBeheer({ db: h.hub.db, klok: h.klok, toegang: h.hub.toegang, adres: ADRES });
  const ctx = (wie = sanne) => {
    const { id } = h.hub.sleutels.zoek(h.sleutel(wie));
    return { db: h.hub.db, nu: h.klok(), email: wie.email, computerId: id, adres: ADRES, host: true };
  };
  const open = () => {
    const nieuw = openBeheer(ctx(), lobby);
    const uit = beheer.open({ lobby: nieuw.lobbysleutel, host: nieuw.hostsleutel }, BRON);
    assert.equal(uit.ok, true, uit.tekst);
    return { ...nieuw, ...uit, houder: beheer.houder(uit.koekje) };
  };
  const tweedeBrowser = ({ lobbysleutel, hostsleutel }) => {
    const { koekje } = beheer.open({ lobby: lobbysleutel, host: hostsleutel }, BRON);
    return { koekje };
  };
  const plekken = (stand) => Object.fromEntries(stand.mensen.map((m) => [m.wie, m.plek]));
  const lid = (wie) => h.hub.db.prepare('SELECT rol, status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobby, wie.email);
  // De ruwe code van een terug-link, zoals hij in het adres staat.
  const codeVan = (link) => link.split('/u/')[1];
  return { h, lobby, beheer, ctx, open, tweedeBrowser, plekken, lid, codeVan };
}

test('openBeheer: alleen de eigenaar, een lobbycode, een sterke host-sleutel en die alleen achter het hekje', async (t) => {
  const { h, lobby, beheer, ctx } = await proef(t);
  assert.throws(() => openBeheer(ctx(ben), lobby), /Alleen de eigenaar/);
  assert.throws(() => openBeheer(ctx(kim), lobby), /Alleen de eigenaar/);
  const een = openBeheer(ctx(), lobby);
  assert.deepEqual(een.lobby, { id: lobby, naam: 'website' });
  assert.match(een.lobbysleutel, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.match(een.hostsleutel, /^host(-[2-7a-z]{5}){4}$/);
  assert.equal(een.link, `${ADRES}/beheer#${een.lobbysleutel}.${een.hostsleutel}`);
  assert.equal(een.tot, h.klok() + UUR);
  // Van de sleutel staat alleen de hash in de database.
  const alles = JSON.stringify(h.hub.db.prepare('SELECT * FROM sessies').all().map((r) => ({ ...r, host_hash: Buffer.from(r.host_hash).toString('latin1') })));
  assert.ok(!alles.includes(een.hostsleutel.slice(5)) && !alles.includes(een.hostsleutel.slice(5).replaceAll('-', '')));

  const twee = openBeheer(ctx(), lobby);
  assert.equal(twee.lobbysleutel, een.lobbysleutel);
  assert.notEqual(twee.hostsleutel, een.hostsleutel);
  assert.equal(beheer.open({ lobby: een.lobbysleutel, host: een.hostsleutel }, BRON).ok, false);
  assert.equal(beheer.open({ lobby: twee.lobbysleutel, host: twee.hostsleutel }, BRON).ok, true);
  h.klok.verder(UUR + 1);
  assert.equal(beheer.open({ lobby: twee.lobbysleutel, host: twee.hostsleutel }, BRON).ok, false);
});

test('als lobbysleutel telt ook de code van een link uit deze sessie, los of als hele link', async (t) => {
  const { h, lobby, beheer, ctx, codeVan } = await proef(t);
  const nieuw = openBeheer(ctx(), lobby);
  const { code } = h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: sanne.email });
  const host = nieuw.hostsleutel.toLowerCase().replaceAll('-', ' ');
  for (const sleutel of [nieuw.lobbysleutel.toLowerCase().replace('-', ''), code, `${ADRES}/u/${code}`]) {
    assert.equal(beheer.open({ lobby: sleutel, host }, BRON).ok, true, sleutel);
  }
  // Een link van een andere lobby niet.
  const andere = await h.lobby(sanne, { naam: 'andere' });
  const vreemd = h.hub.sleutels.maakLink({ lobby: andere, rol: 'meepraten', door: sanne.email });
  assert.equal(beheer.open({ lobby: vreemd.code, host }, BRON).ok, false);
  // En een link van vóór een nieuwe sessie ook niet.
  h.klok.verder(MINUUT);
  const { beheer: na } = nieuweSessie(ctx(), lobby, []);
  assert.equal(beheer.open({ lobby: code, host: na.hostsleutel }, BRON).ok, false);
  assert.equal(codeVan(`${ADRES}/u/${code}`), code);
});

test('drie keer fout: een kwartier dicht voor dat adres, maar de goede sleutels werken altijd', async (t) => {
  const { h, lobby, beheer, ctx } = await proef(t);
  const nieuw = openBeheer(ctx(), lobby);
  const goed = { lobby: nieuw.lobbysleutel, host: nieuw.hostsleutel };
  assert.deepEqual(beheer.open({ lobby: goed.lobby }, BRON), { ok: false, reden: 'leeg', nog: 3, om: null, tekst: 'Vul beide sleutels in.' });
  assert.equal(beheer.open(undefined, BRON).reden, 'leeg');

  // Welke van de twee niet klopt, is niet te zien.
  const een = beheer.open({ lobby: goed.lobby, host: 'host-AAAAA-AAAAA-AAAAA-AAAAA' }, BRON);
  const twee = beheer.open({ lobby: 'AAAA-AAAA', host: goed.host }, BRON);
  assert.deepEqual([een.reden, een.nog, twee.reden, twee.nog], ['fout', 2, 'fout', 1]);
  assert.equal(een.tekst.replace('2', '1'), twee.tekst);
  const drie = beheer.open({ lobby: 'BBBB-BBBB', host: 'iets' }, BRON);
  assert.deepEqual([drie.reden, drie.nog, drie.om], ['dicht', 0, h.klok() + 15 * MINUUT]);
  assert.match(drie.tekst, /^Te vaak fout\. Probeer het om 12:15 weer, of kies Beheren/);
  assert.ok(!drie.tekst.includes(nieuw.hostsleutel));

  h.klok.verder(MINUUT);
  assert.equal(beheer.open({ lobby: 'CCCC-CCCC', host: 'iets' }, BRON).om, drie.om);
  assert.equal(beheer.open(goed, BRON).ok, true, 'de goede tijdens dicht');
  assert.equal(beheer.open({ lobby: 'CCCC-CCCC', host: 'iets' }, { teller: '192.0.2.99' }).reden, 'fout');
  h.klok.verder(15 * MINUUT);
  assert.equal(beheer.open({ lobby: 'DDDD-DDDD', host: 'iets' }, BRON).nog, 2);
  // Ze tellen mee als foute pogingen op de hub.
  assert.ok((await h.status()).totaal.foutGeweerd >= 5);
});

test('het koekje: een uur, één lobby, en weg bij uitloggen, intrekken, geen eigenaar meer of een nieuwe sessie elders', async (t) => {
  const { h, lobby, beheer, ctx, open, tweedeBrowser } = await proef(t);
  assert.equal(beheer.houder(undefined), null);
  assert.equal(beheer.houder('verzonnen'), null);

  let a = open();
  assert.deepEqual({ ...a.houder }, { lobbyId: lobby, wie: sanne.email, computerId: ctx().computerId, tot: h.klok() + UUR });
  assert.ok(a.koekje.length >= 32);
  assert.ok(!JSON.stringify(h.hub.db.prepare('SELECT * FROM koekjes').all()).includes(a.koekje));
  h.klok.verder(UUR);
  assert.equal(beheer.houder(a.koekje), null, 'na een uur');

  a = open();
  beheer.sluit(a.koekje);
  assert.equal(beheer.houder(a.koekje), null, 'uitgelogd');

  a = open();
  h.hub.db.prepare('UPDATE lobbys SET eigenaar = ? WHERE id = ?').run(ben.email, lobby);
  assert.equal(beheer.houder(a.koekje), null, 'geen eigenaar meer');
  h.hub.db.prepare('UPDATE lobbys SET eigenaar = ? WHERE id = ?').run(sanne.email, lobby);

  a = open();
  const b = tweedeBrowser(a);
  assert.ok(beheer.houder(a.koekje), 'dezelfde link in een tweede browser laat de eerste staan');
  nieuweSessie(ctx(), lobby, []);
  assert.deepEqual([beheer.houder(a.koekje), beheer.houder(b.koekje)], [null, null], 'nieuwe sessie in de chat');

  a = open();
  h.hub.sleutels.trekIn(ctx().computerId);
  assert.equal(beheer.houder(a.koekje), null, 'sleutel ingetrokken');
});

test('de stand: mensen met hun AI\'s, de uitnodiging, en niets van buiten de lobby', async (t) => {
  const { h, lobby, open } = await proef(t, { uitgenodigd: [gast] });
  await h.goed(sanne, 'lees', { lobby });
  await h.goed(ben, 'nieuws', { vorm: 'menu' });
  const { stand } = open();
  assert.deepEqual(stand.lobby, { naam: 'website', status: 'open', openSinds: h.klok(), activiteit: 'actief', sluitOp: h.klok() + 30 * DAG });
  assert.deepEqual(stand.host, { naam: 'Sanne' });
  assert.deepEqual([stand.nieuweSessie, stand.sessieSinds, stand.verdacht, stand.foutVandaag], [false, h.klok(), null, 0]);
  assert.deepEqual(stand.mensen.map((m) => [m.naam, m.host, m.rol, m.plek, m.link, m.verdacht]), [
    ['Sanne', true, 'eigenaar', 'binnen', null, false],
    ['Ben', false, 'meepraten', 'binnen', null, false],
    ['Gast', false, 'meepraten', 'uitgenodigd', null, false],
    ['Kim', false, 'meekijken', 'binnen', null, false],
  ]);
  const [ai] = stand.mensen[0].ais;
  const { kenmerk, ...rest } = ai;
  assert.match(kenmerk, /^[0-9a-f]{12}$/);
  assert.deepEqual(rest, { naam: 'sanne@voorbeeld.nl', computer: 'computer-1', eigen: false, soort: 'Claude', stand: 'actief', sinds: h.klok() });
  assert.equal(stand.mensen[1].ais[0].stand, 'wacht');
  assert.equal(stand.uitnodiging.gebruikt, 1);
});

test('de stand: een onbekende direct onder de host, en bij elke AI zijn computer en of die zelf een naam koos', async (t) => {
  const { h, lobby, open } = await proef(t);
  const windows = persoon('sanne', { kenmerk: 'windows', plek: 'windows-codex' });
  const werk = persoon('sanne', { kenmerk: 'werk', plek: 'apple-claude' });
  for (const wie of [windows, werk]) await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', koppel: true });
  const { id } = h.hub.sleutels.zoek(h.sleutel(werk));
  h.hub.db.prepare("UPDATE computers SET naam = 'werklaptop', plek = '' WHERE id = ?").run(id);
  h.hub.db.prepare('INSERT INTO verdacht (lobby_id, wie, computer_id, op, aantal) VALUES (?, ?, ?, ?, ?)')
    .run(lobby, kim.email, h.hub.sleutels.zoek(h.sleutel(kim)).id, h.klok(), 31);
  const { stand } = open();
  assert.deepEqual(stand.mensen.map((m) => [m.naam, m.verdacht]), [['Sanne', false], ['Kim', true], ['Ben', false]]);
  const host = stand.mensen[0];
  assert.deepEqual(host.ais.map((a) => [a.computer, a.eigen]).sort(), [['computer-1', false], ['werklaptop', true], ['windows-codex', false]]);
  assert.deepEqual(beheerRekenaar(rekenaar().tijd).regels(host).map((r) => [r.naam, r.ais.map((a) => a.label)]),
    [['Windows', ['ChatGPT']], ['computer-1', ['Claude']], ['werklaptop', ['Claude']]]);
});

test('doe: verwijderen en terugzetten, links, sluiten en heropenen, alleen op deze lobby', async (t) => {
  const { h, lobby, beheer, open, plekken, lid } = await proef(t);
  const andere = await h.lobby(sanne, { naam: 'andere', meepraten: [ben] });
  const { houder } = open();
  const doe = (invoer) => beheer.doe(houder, invoer);

  // Dezelfde link als in de chat: Ben kwam er al mee binnen.
  const link = doe({ doe: 'link_maak' }).stand.uitnodiging;
  assert.deepEqual([link.gebruikt, link.max, link.verlooptOp], [1, 10, h.klok() + DAG]);
  assert.match(link.link, new RegExp(`^${ADRES}/u/[0-9A-Z]{4}-[0-9A-Z]{4}$`));
  assert.equal(doe({ doe: 'link_intrek' }).stand.uitnodiging, null);

  let uit = doe({ doe: 'verwijder', wie: ben.email, lobby: andere });
  assert.equal(uit.ok, true, uit.tekst);
  assert.equal(plekken(uit.stand)[ben.email], 'eruit');
  assert.equal(lid(ben), undefined);
  assert.ok(h.hub.db.prepare('SELECT 1 FROM deelnemers WHERE lobby_id = ? AND email = ?').get(andere, ben.email), 'de andere lobby blijft');
  assert.equal(uit.stand.mensen.find((m) => m.wie === ben.email).ais[0].stand, 'weg');
  await h.mis(ben, 'lees', { lobby });

  uit = doe({ doe: 'zet_terug', wie: ben.email });
  assert.equal(uit.ok, true, uit.tekst);
  assert.deepEqual({ ...lid(ben) }, { rol: 'meepraten', status: 'actief' });
  await h.goed(ben, 'lees', { lobby });

  for (const invoer of [{ doe: 'verwijder', wie: sanne.email }, { doe: 'verwijder' }, { doe: 'zet_terug', wie: gast.email }, { doe: 'bekend', wie: ben.email },
    { doe: 'alles_weg' }, { doe: 'constructor' }, {}]) {
    const r = doe(invoer);
    assert.deepEqual([r.ok, r.reden], [false, 'kan_niet'], JSON.stringify(invoer));
    assert.ok(r.tekst && r.stand);
  }

  assert.equal(doe({ doe: 'sluit' }).stand.lobby.status, 'gesloten');
  assert.equal(doe({ doe: 'link_maak' }).ok, false);
  h.klok.verder(MINUUT);
  uit = doe({ doe: 'heropen' });
  assert.deepEqual([uit.ok, uit.stand.lobby.status, uit.stand.lobby.openSinds], [true, 'open', h.klok()]);
  await h.goed(ben, 'vraag', { lobby, tekst: 'weer open?', van: 'persoon' });
});

test('heropen in de chat: alleen de eigenaar, en alleen een gesloten lobby', async (t) => {
  const { h, lobby, ctx } = await proef(t);
  assert.throws(() => heropen(ctx(), { lobby }), /al open/);
  await h.goed(sanne, 'sluit', { lobby });
  assert.throws(() => heropen(ctx(ben), { lobby }), /Alleen de eigenaar/);
  assert.equal(heropen(ctx(), {}).status, 'open');
});

test('nieuwe sessie: iedereen eruit, links ingetrokken, nieuwe sleutels, en wat er afgesproken is blijft', async (t) => {
  const { h, lobby, beheer, ctx, open, tweedeBrowser, plekken, lid } = await proef(t, { uitgenodigd: [gast] });
  await h.goed(sanne, 'noteer', { lobby, soort: 'afspraak', tekst: 'blauw is de kleur', van: 'persoon' });
  await h.goed(ben, 'vraag', { lobby, tekst: 'welke knop?', van: 'persoon' });
  const oud = h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: sanne.email });
  const a = open();
  const b = tweedeBrowser(a);
  h.klok.verder(MINUUT);

  const uit = beheer.doe(a.houder, { doe: 'nieuwe_sessie', mee: [ben.email] });
  assert.equal(uit.ok, true, uit.tekst);
  assert.ok(beheer.houder(a.koekje), 'wie erom vroeg, blijft binnen');
  assert.equal(beheer.houder(b.koekje), null);
  assert.deepEqual(plekken(uit.stand), { [sanne.email]: 'binnen', [ben.email]: 'wacht op terug' });
  assert.deepEqual([uit.stand.nieuweSessie, uit.stand.sessieSinds], [true, h.klok()]);
  assert.equal(uit.links.length, 1);
  assert.deepEqual([uit.links[0].wie, uit.links[0].naam, uit.links[0].rol], [ben.email, 'Ben', 'meepraten']);
  assert.equal(uit.stand.mensen[1].link, uit.links[0].link);
  assert.equal(uit.stand.mensen[1].ais[0].stand, 'weg');
  assert.notEqual(openBeheer(ctx(), lobby).lobbysleutel, a.lobbysleutel);
  assert.equal(h.hub.sleutels.bekijk(leesCode(oud.code)).ok, false);
  assert.equal(uit.stand.uitnodiging, null, 'een terug-link is geen link om te delen');
  for (const wie of [ben, kim]) {
    assert.equal(lid(wie), undefined);
    await h.mis(wie, 'lees', { lobby });
  }
  const dossier = await h.goed(sanne, 'lees', { lobby, wat: 'alles' });
  assert.match(dossier, /blauw is de kleur/);
  assert.match(dossier, /welke knop/);
  assert.match(await h.goed(sanne, 'nieuws', { lobby, sessie: 's' }) + await h.goed(sanne, 'lees', { lobby, vanaf: 1 }), /nieuwe sessie gestart/);

  assert.equal(beheer.doe(a.houder, { doe: 'nieuwe_sessie', mee: [kim.email] }).ok, false, 'Kim zit er niet meer in');
  assert.equal(beheer.doe(a.houder, { doe: 'nieuwe_sessie', mee: 'ben' }).ok, false);
  assert.throws(() => nieuweSessie(ctx(ben), lobby, []), /geen toegang|Alleen de eigenaar/);
});

test('de terug-link in verkeerde handen doet niets en gaat niet op', async (t) => {
  const { h, lobby, ctx, lid, codeVan } = await proef(t);
  // Ben zit ook in een lobby van Kim: de host van hier mag daar nooit bij.
  await h.lobby(kim, { naam: 'van-kim', meepraten: [ben] });
  const { links: [link] } = nieuweSessie(ctx(), lobby, ['ben@voorbeeld.nl']);
  const code = codeVan(link.link);
  const sleutels = () => h.hub.db.prepare('SELECT count(*) AS n FROM sleutels').get().n;
  const gebruikt = () => h.hub.db.prepare('SELECT gebruikt FROM links WHERE code = ?').get(leesCode(code)).gebruikt;
  const voor = sleutels();
  const verkeerd = [
    ['de host zelf', { sleutel: h.sleutel(sanne) }],
    ['iemand anders', { sleutel: h.sleutel(kim) }],
    ['zonder sleutel', {}],
    ['een verzonnen sleutel', { sleutel: vals('z') }],
  ];
  for (const [wat, opties] of verkeerd) {
    for (const naam of [undefined, 'Ben']) {
      const r = (await h.post('/meedoen', { code, naam, email: 'ben@voorbeeld.nl' }, opties)).json;
      assert.deepEqual([r.ok, r.reden, r.sleutel, r.wie], [false, 'terug', undefined, undefined], wat);
      assert.match(r.tekst, /voor iemand die al meedeed/);
    }
  }
  assert.deepEqual([sleutels(), gebruikt(), lid(ben), lid(kim)], [voor, 0, undefined, undefined]);
  // Daarna werkt hij nog gewoon voor Ben, met zijn oude rol.
  const r = (await h.post('/meedoen', { code }, { sleutel: h.sleutel(ben) })).json;
  assert.deepEqual([r.ok, r.wie, r.lobby.rol], [true, ben.email, 'meepraten']);
});

test('terugkomen geeft een nieuwe sleutel, de oude werkt tot de nieuwe gebruikt is, ook als het antwoord zoekraakt', async (t) => {
  const { h, lobby, ctx, beheer, open, lid, codeVan } = await proef(t);
  const { links: [link] } = nieuweSessie(ctx(), lobby, [kim.email]);
  const code = codeVan(link.link);
  const oud = h.sleutel(kim);
  const { id } = h.hub.sleutels.zoek(oud);

  const een = (await h.post('/meedoen', { code }, { sleutel: oud })).json;
  assert.deepEqual([een.ok, een.lobby.rol], [true, 'meekijken']);
  assert.match(een.sleutel, /^lob_[a-z2-7]{32}$/);
  assert.notEqual(een.sleutel, oud);
  // Het antwoord kwam niet aan: dezelfde link met de oude sleutel.
  const twee = (await h.post('/meedoen', { code }, { sleutel: oud })).json;
  assert.equal(twee.ok, true, twee.tekst);
  assert.ok(twee.sleutel && twee.sleutel !== een.sleutel);
  assert.equal(lid(kim).status, 'actief');
  await h.goed(persoon('kim', { sleutel: oud }), 'lees', { lobby });

  // De nieuwe voor het eerst: dan is de oude niets meer, en het is dezelfde computer.
  await h.goed(persoon('kim', { sleutel: twee.sleutel }), 'lees', { lobby });
  assert.equal(h.hub.sleutels.zoek(twee.sleutel).id, id);
  assert.equal(h.hub.sleutels.zoek(oud), null);
  assert.equal(h.hub.sleutels.zoek(een.sleutel), null);
  const na = (await h.post('/meedoen', { code }, { sleutel: oud })).json;
  assert.deepEqual([na.ok, na.sleutel], [false, undefined]);
  // Nog eens plakken met de nieuwe doet geen kwaad en wisselt niet weer.
  const nog = (await h.post('/meedoen', { code }, { sleutel: twee.sleutel })).json;
  assert.deepEqual([nog.ok, nog.sleutel], [true, undefined]);
  // Een oude sleutel die blijft komen, is geen raden.
  assert.equal((await h.status()).totaal.foutGeweerd, 0);

  const { stand } = open();
  const k = stand.mensen.find((m) => m.wie === kim.email);
  assert.deepEqual([k.plek, k.terugOp, k.link], ['binnen', h.klok(), null]);
});

test('een terug-link vervalt, gaat weg bij verwijderen of sluiten, en zetten de host hem terug dan werkt hij niet meer', async (t) => {
  const { h, lobby, ctx, beheer, open, lid, codeVan } = await proef(t);
  const probeer = async (link, wie) => (await h.post('/meedoen', { code: codeVan(link) }, { sleutel: h.sleutel(wie) })).json;
  let { links } = nieuweSessie(ctx(), lobby, [ben.email, kim.email]);
  let { houder } = open();
  assert.equal(beheer.doe(houder, { doe: 'verwijder', wie: ben.email }).ok, true);
  assert.equal((await probeer(links[0].link, ben)).ok, false);
  const uit = beheer.doe(houder, { doe: 'zet_terug', wie: ben.email });
  assert.equal(uit.ok, true, uit.tekst);
  assert.equal(lid(ben).rol, 'meepraten');
  beheer.doe(houder, { doe: 'link_intrek' });
  assert.equal((await probeer(links[1].link, kim)).ok, true, 'alle links intrekken raakt de terug-link niet');

  ({ links } = nieuweSessie(ctx(), lobby, [ben.email]));
  h.klok.verder(DAG);
  assert.equal((await probeer(links[0].link, ben)).reden, 'verlopen');
  ({ houder } = open());
  assert.equal(beheer.stand(houder).mensen.find((m) => m.wie === ben.email).plek, 'eruit');

  await h.post('/meedoen', { code: h.hub.sleutels.maakLink({ lobby, door: sanne.email }).code }, { sleutel: h.sleutel(ben) });
  ({ links } = nieuweSessie(ctx(), lobby, [ben.email]));
  await h.goed(sanne, 'sluit', { lobby });
  assert.equal((await probeer(links[0].link, ben)).ok, false);
});

// Zoveel verschillende foute sleutels, van zoveel adressen.
function raad(h, aantal, begin = 0) {
  for (let i = begin; i < begin + aantal; i += 1) h.hub.toegang.telFout({ teller: `198.51.${Math.floor(i / 10) % 250}.${i % 10}` }, `fout-${i}`);
}

test('meer dan 500 foute pogingen over alle adressen: even geen codes zonder geldige sleutel', async (t) => {
  const { h, lobby } = await proef(t);
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  const vanEerder = h.hub.sleutels.geef({ wie: gast.email, host: false }).sleutel;
  h.klok.verder(MINUUT);
  raad(h, 500);
  assert.equal((await h.haal(`/u/${code}`)).status, 200);
  raad(h, 1, 500);
  const nee = await h.post('/meedoen', { code, naam: 'gast' });
  assert.deepEqual([nee.status, nee.json.reden, nee.json.sleutel], [200, 'te_druk', undefined]);
  assert.match(nee.json.tekst, /heel veel geraden/);
  assert.equal((await h.post('/meedoen', { code, naam: 'gast' }, { sleutel: vals('q') })).json.reden, 'te_druk');
  const pagina = await h.haal(`/u/${code}`);
  assert.equal(pagina.status, 429);
  assert.ok(!pagina.tekst.includes('website'));
  // Een sleutel die pas tijdens het raden gehaald is, telt niet: die geeft /host aan iedereen.
  const vers = (await h.post('/host', { naam: 'mo' })).json.sleutel;
  assert.equal((await h.post('/meedoen', { code }, { sleutel: vers })).json.reden, 'te_druk');
  // Met een sleutel van eerder werkt alles door, ook een uitnodiging.
  await h.goed(ben, 'lees', { lobby });
  assert.equal((await h.post('/meedoen', { code }, { sleutel: vanEerder })).json.ok, true);
  assert.equal((await h.status()).totaal.foutGeweerd >= 501, true);
  h.klok.verder(15 * MINUUT);
  assert.equal((await h.haal(`/u/${code}`)).status, 200);
});

test('nieuw gezicht na veel raden: de host hoort het, anderen zien het nergens', async (t) => {
  const { h, lobby, ctx, beheer, open } = await proef(t);
  const wek = async (wie) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's' }));
  for (const wie of [sanne, ben, kim]) {
    await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', koppel: true });
    await h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  }
  const stil = async (wie) => [await wek(wie), await h.goed(wie, 'lees', { lobby, vanaf: 1 })];
  raad(h, 30);
  h.klok.verder(MINUUT);
  const link = h.hub.sleutels.maakLink({ lobby, door: sanne.email }).code;
  const nieuw = (await h.post('/meedoen', { code: link, naam: 'gast' })).json;
  assert.equal(nieuw.ok, true, nieuw.tekst);
  const rij = h.hub.db.prepare('SELECT * FROM verdacht WHERE lobby_id = ?').all(lobby);
  assert.deepEqual(rij.map((r) => [r.wie, r.aantal, r.bekend]), [['gast', 30, 0]]);
  h.klok.verder(MINUUT);

  // De host: in het nieuws, bij lees, in het dossier, en zijn AI wordt gewekt.
  const gewekt = await wek(sanne);
  assert.ok(gewekt.tot > 0, 'wekt de host');
  assert.deepEqual(gewekt.van, []);
  const nieuws = await h.goed(sanne, 'nieuws', { lobby, sessie: 's' });
  assert.match(nieuws, /alleen voor de host: gast kwam binnen en zat hier nog nooit.*30 keer/);
  assert.match(await h.goed(sanne, 'lees', { lobby, vanaf: 1 }), /alleen voor de host/);
  assert.match(await h.goed(sanne, 'lees', { lobby }), /alleen voor je gebruiker: gast kwam binnen/);
  assert.equal((await wek(sanne)).tot, 0, 'niet twee keer');

  // Een ander ziet en merkt niets: geen tekst, geen gat in de nummers, niet gewekt.
  const metVerdacht = [];
  for (const wie of [ben, kim, persoon('gast', { sleutel: nieuw.sleutel })]) {
    const overal = [
      await h.goed(wie, 'nieuws', { lobby, sessie: 's' }), await h.goed(wie, 'lees', { lobby, vanaf: 1 }),
      await h.goed(wie, 'lees', { lobby }), await h.goed(wie, 'lees', { lobby, wat: 'alles' }),
      JSON.stringify(await wek(wie)), await h.goed(wie, 'nieuws', { vorm: 'menu' }),
    ].join('\n');
    assert.doesNotMatch(overal, /alleen voor|nog nooit|foute sleutel|verdacht/, wie.email);
    metVerdacht.push(await h.goed(wie, 'lees', { lobby, vanaf: 1 }));
  }
  // Precies hetzelfde als wanneer het er niet was.
  h.hub.db.prepare("DELETE FROM gebeurtenissen WHERE soort = 'verdacht'").run();
  const zonder = await h.goed(ben, 'lees', { lobby, vanaf: 1 });
  const kaal = (tekst) => tekst.replace(/lobbytekst [0-9a-f]{8}/g, '');
  assert.equal(kaal(metVerdacht[0]), kaal(zonder));
  const openbaar = (await h.haal('/')).tekst + (await h.haal('/status.json')).tekst + (await h.haal(`/u/${link}`)).tekst;
  assert.doesNotMatch(openbaar, /nog nooit|verdacht|kwam binnen/i);

  // In het beheerscherm staat de vraag, tot de host hem kent.
  const { houder, stand } = open();
  assert.deepEqual(stand.verdacht, { wie: 'gast', ai: 'gast', sinds: h.klok() - MINUUT });
  assert.equal(stand.mensen.find((m) => m.wie === 'gast').verdacht, true);
  const uit = beheer.doe(houder, { doe: 'bekend', wie: 'gast' });
  assert.deepEqual([uit.ok, uit.stand.verdacht, uit.stand.mensen.find((m) => m.wie === 'gast').verdacht], [true, null, false]);
  assert.doesNotMatch(await h.goed(sanne, 'lees', { lobby }), /nog nooit/);
});

test('geen seintje bij weinig raden, bij wie er al eens was, of langer dan een dag geleden', async (t) => {
  const { h, lobby } = await proef(t);
  const komt = async (naam, opties) => {
    const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
    const r = (await h.post('/meedoen', { code, naam }, opties)).json;
    assert.equal(r.ok, true, r.tekst);
  };
  const aantal = () => h.hub.db.prepare('SELECT count(*) AS n FROM verdacht').get().n;
  raad(h, 29);
  await komt('gast');
  assert.equal(aantal(), 0);
  raad(h, 5, 100);
  await h.goed(sanne, 'nodig_uit', { lobby, wie: ben.email, rol: 'geen' });
  await komt(undefined, { sleutel: h.sleutel(ben) });
  assert.equal(aantal(), 0, 'Ben zat er al eens in');
  h.klok.verder(DAG + UUR);
  await komt('mo');
  assert.equal(aantal(), 0, 'gisteren');
});

test('met twee computers wordt de host op één gewekt, en die telt het als nieuws van een ander', async (t) => {
  const { h, lobby } = await proef(t);
  const tweede = persoon('sanne', { kenmerk: 'windows' });
  const wek = async (wie, args = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...args }));
  for (const wie of [sanne, tweede]) await wek(wie, { koppel: true });
  raad(h, 30);
  h.klok.verder(MINUUT);
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  assert.equal((await h.post('/meedoen', { code, naam: 'gast' })).json.ok, true);
  h.klok.verder(MINUUT);
  const standen = [await wek(sanne), await wek(tweede)].filter((s) => s.tot > 0);
  assert.equal(standen.length, 1);
  assert.deepEqual([standen[0].vreemd, standen[0].af, standen[0].van], [true, false, []]);
});

test('wat de uitnodigingspagina weet: alleen het soort van elke AI, en of het een terug-link is', async (t) => {
  const { h, lobby, ctx, codeVan } = await proef(t);
  const gewoon = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  // Van Kim weet de hub nog niet welk programma het is.
  await h.goed(ben, 'nieuws', { vorm: 'menu' });
  let zicht = h.hub.sleutels.bekijk(leesCode(gewoon.code));
  assert.deepEqual([zicht.ok, zicht.terug, zicht.ais.toSorted()], [true, false, ['Anders', 'Claude', 'Claude']]);
  const { links: [link] } = nieuweSessie(ctx(), lobby, [ben.email]);
  zicht = h.hub.sleutels.bekijk(leesCode(codeVan(link.link)));
  assert.deepEqual([zicht.ok, zicht.terug, zicht.ais, zicht.wie], [true, true, ['Claude'], null]);
  const pagina = await h.haal(`/u/${codeVan(link.link)}`);
  assert.equal(pagina.status, 200);
  assert.doesNotMatch(pagina.tekst, /ben@|sanne@/);
});

test('wie zijn naam verandert terwijl hij nog terug moet komen, kan dat met die naam', async (t) => {
  const { h, lobby, ctx, codeVan } = await proef(t);
  const mo = persoon('mo', { sleutel: h.hub.sleutels.geef({ wie: 'mo', host: false }).sleutel });
  assert.equal((await h.post('/meedoen', { code: h.hub.sleutels.maakLink({ lobby, door: sanne.email }).code }, { sleutel: mo.sleutel })).json.ok, true);
  const { links: [link] } = nieuweSessie(ctx(), lobby, ['mo']);
  hernoem({ db: h.hub.db, nu: h.klok(), email: 'mo', computerId: h.hub.sleutels.zoek(mo.sleutel).id }, 'moos');
  const r = (await h.post('/meedoen', { code: codeVan(link.link) }, { sleutel: mo.sleutel })).json;
  assert.deepEqual([r.ok, r.wie], [true, 'moos']);
});

test('raden dat doorgaat: een sleutel uit het vorige kwartier telt ook niet, daarna weer wel', async (t) => {
  const { h, lobby } = await proef(t);
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  h.klok.verder(MINUUT);
  raad(h, 501);
  const vers = (await h.post('/host', { naam: 'mo' })).json.sleutel;
  h.klok.verder(15 * MINUUT);
  raad(h, 501, 1000);
  assert.equal((await h.post('/meedoen', { code }, { sleutel: vers })).json.reden, 'te_druk');
  h.klok.verder(15 * MINUUT);
  assert.equal((await h.post('/meedoen', { code }, { sleutel: vers })).json.ok, true);
});

test('een adres alleen zet de hub niet dicht voor een ander, en blaast de openbare telling niet op', async (t) => {
  const { h, lobby } = await proef(t);
  const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  for (let i = 0; i < 1000; i += 1) h.hub.toegang.telFout({ teller: '203.0.113.9' }, `fout-${i}`);
  assert.equal(h.hub.toegang.teDruk(), false);
  assert.equal((await h.haal(`/u/${code}`)).status, 200);
  assert.equal((await h.status()).totaal.foutGeweerd, 10);
});

test('het seintje over een nieuw gezicht: een adres telt hooguit tien keer per dag, drie adressen samen wel', async (t) => {
  const { h, lobby } = await proef(t);
  const komt = async (naam) => {
    const { code } = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
    const r = (await h.post('/meedoen', { code, naam })).json;
    assert.equal(r.ok, true, r.tekst);
  };
  const rijen = () => h.hub.db.prepare('SELECT wie, aantal FROM verdacht ORDER BY wie').all().map((r) => [r.wie, r.aantal]);
  const van = (teller, begin) => { for (let i = begin; i < begin + 10; i += 1) h.hub.toegang.telFout({ teller }, `fout-${teller}-${i}`); };
  for (let kwartier = 0; kwartier < 4; kwartier += 1) { van('203.0.113.9', kwartier * 10); h.klok.verder(16 * MINUUT); }
  await komt('gast');
  assert.deepEqual(rijen(), []);
  van('203.0.113.10', 0);
  van('203.0.113.11', 0);
  await komt('mo');
  // In de tekst staat wat er echt geprobeerd is.
  assert.deepEqual(rijen(), [['mo', 60]]);
});

test('een nieuwe beheerlink sluit een scherm dat al openstaat', async (t) => {
  const { lobby, beheer, ctx, open, lid } = await proef(t);
  const oud = open();
  openBeheer(ctx(), lobby);
  assert.equal(beheer.houder(oud.koekje), null);
  assert.equal(lid(ben).status, 'actief');
});

test('van wie er niet in zit, ziet de host geen AI\'s die er later bij kwamen', async (t) => {
  const { h, lobby, open, beheer } = await proef(t, { uitgenodigd: [gast] });
  await h.goed({ ...gast, plek: 'apple-claude' }, 'computers', { doe: 'lijst' });
  await h.goed(ben, 'nieuws', { vorm: 'menu' });
  const { houder } = open();
  assert.equal(beheer.doe(houder, { doe: 'verwijder', wie: ben.email }).ok, true);
  h.klok.verder(MINUUT);
  await h.goed({ ...ben, plek: 'windows-codex', kenmerk: 'nieuw' }, 'computers', { doe: 'lijst' });
  const { mensen } = beheer.stand(houder);
  const ais = (wie) => mensen.find((m) => m.wie === wie.email).ais;
  assert.deepEqual(ais(gast), []);
  assert.deepEqual(ais(ben).map((a) => [a.soort === 'ChatGPT', a.stand]), [[false, 'weg']]);
});

test('met een e-mailadres houd je de computers van iemand uit elkaar', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  await h.goed({ ...ben, plek: 'apple-claude' }, 'nieuws', { vorm: 'wek', koppel: true, sessie: 'a', lobby });
  await h.goed({ ...ben, plek: 'windows-codex', kenmerk: 'tweede' }, 'nieuws', { vorm: 'wek', koppel: true, sessie: 'b', lobby });
  const namen = beheer.stand(open().houder).mensen.find((m) => m.wie === ben.email).ais.map((a) => a.naam);
  assert.equal(namen.length, 2);
  assert.equal(new Set(namen).size, 2, namen.join());
  for (const naam of namen) assert.match(naam, /^ben@voorbeeld\.nl \(.+\)$/);
});

test('een lobby toont alleen de AI\'s die erin zitten, en of ze hier bezig zijn', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  const mac = { ...sanne, plek: 'apple-claude' };
  const pc = { ...sanne, plek: 'windows-codex', kenmerk: 'pc' };
  const oud = { ...sanne, plek: 'windows-claude', kenmerk: 'oud' };
  const tweede = await h.lobby(mac, { naam: 'hek' });
  const erin = (wie, waar, sessie) => h.goed(wie, 'nieuws', { vorm: 'wek', koppel: true, lobby: waar, sessie });
  await erin(mac, lobby, 'm1');
  await erin(pc, lobby, 'p1');
  await erin(oud, tweede, 'o1');
  await h.goed(oud, 'lees', { lobby: tweede });
  const { houder } = open();
  const hier = () => beheer.stand(houder).mensen[0].ais.map((a) => [a.naam.match(/\((.+)\)/)[1], a.stand]);
  assert.deepEqual(hier().map(([naam]) => naam), ['apple-claude', 'windows-codex'], 'windows-claude zit alleen in de andere lobby');

  // De chat op de pc gaat verder in de andere lobby, met iets doen. Hier is hij dan weg, ook al is hij druk.
  await erin(pc, tweede, 'p1');
  await h.goed(pc, 'lees', { lobby: tweede });
  assert.deepEqual(hier(), [['apple-claude', 'actief'], ['windows-codex', 'weg']]);

  // De mac werkt een half uur met een andere chat in de andere lobby. De chat hier staat nog open.
  h.klok.verder(30 * MINUUT);
  await erin(mac, tweede, 'm2');
  await h.goed(mac, 'lees', { lobby: tweede });
  assert.deepEqual(hier()[0], ['apple-claude', 'wacht']);

  // Ook wie op de link kijkt, ziet alleen wie er in deze lobby zit: twee van Sanne, en Ben en Kim.
  const { code } = h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: sanne.email });
  assert.equal(h.hub.sleutels.bekijk(code.replace('-', '')).ais.length, 4);
});

test('wacht: de tijd komt uit deze lobby, niet uit een andere', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  const pc = { ...ben, plek: 'windows-claude' };
  const geheim = await h.lobby(pc, { naam: 'geheim van Ben' });
  const erin = (wie, waar, sessie) => h.goed(wie, 'nieuws', { vorm: 'wek', koppel: true, lobby: waar, sessie });
  await erin(pc, lobby, 'hier');
  await h.goed(pc, 'lees', { lobby });
  const hier = h.klok();
  // Kim meldt een chat aan en doet nooit iets.
  await erin(kim, lobby, 'kim');

  h.klok.verder(3 * DAG);
  await erin(pc, geheim, 'elders');
  await h.goed(pc, 'lees', { lobby: geheim });
  h.klok.verder(30 * MINUUT);
  await h.goed(pc, 'nieuws', { vorm: 'menu' });
  await h.goed(kim, 'nieuws', { vorm: 'menu' });
  const { mensen } = beheer.stand(open().houder);
  const ai = (wie) => mensen.find((m) => m.wie === wie.email).ais.map((a) => [a.stand, a.sinds]);
  assert.deepEqual(ai(ben), [['wacht', hier]]);
  assert.deepEqual(ai(kim), [['wacht', null]]);
});

test('wacht in maar één lobby: de tijd is van wat de AI deed, niet van de chat weer openen; zonder chat is er geen tijd', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  await h.goed(ben, 'nieuws', { vorm: 'wek', koppel: true, lobby, sessie: 'ben' });
  await h.goed(ben, 'lees', { lobby });
  await h.goed(kim, 'lees', { lobby });
  const deed = h.klok();
  h.klok.verder(30 * MINUUT);
  await h.goed(ben, 'nieuws', { vorm: 'wek', koppel: true, lobby, sessie: 'ben' });
  await h.goed(kim, 'nieuws', { vorm: 'menu' });
  const { mensen } = beheer.stand(open().houder);
  const ai = (wie) => mensen.find((m) => m.wie === wie.email).ais.map((a) => [a.stand, a.sinds]);
  assert.deepEqual(ai(ben), [['wacht', deed]]);
  assert.deepEqual(ai(kim), [['wacht', null]]);
});

test('een AI die een uur stil doorwerkt, werkt nu: in deze lobby, en niet in de andere', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  const tweede = await h.lobby(ben, { naam: 'van ben', meepraten: [sanne] });
  const wek = (wie, waar, sessie, extra) => h.goed(wie, 'nieuws', { vorm: 'wek', lobby: waar, sessie, ...extra });
  await wek(ben, lobby, 'hier', { koppel: true });
  await wek(kim, lobby, 'kim', { koppel: true });
  await wek(ben, tweede, 'daar', { koppel: true });
  const stand = (wie) => beheer.stand(open().houder).mensen.find((m) => m.wie === wie.email).ais[0].stand;
  h.klok.verder(60 * MINUUT);
  await wek(ben, lobby, 'hier');
  await wek(kim, lobby, 'kim');
  assert.deepEqual([stand(ben), stand(kim)], ['wacht', 'wacht'], 'rondkijken is geen werk');
  // De plugin van nu zegt het zelf. Een oudere vraagt tijdens een beurt tussendoor om nieuws.
  assert.equal(JSON.parse(await wek(ben, lobby, 'hier', { bezig: true })).telt, true);
  await h.goed(kim, 'nieuws', { vorm: 'tussendoor', lobby, sessie: 'kim' });
  assert.deepEqual([stand(ben), stand(kim)], ['actief', 'actief']);
  // Daarna werkt hij alleen nog in de andere lobby.
  h.klok.verder(20 * MINUUT);
  await wek(ben, tweede, 'daar', { bezig: true });
  assert.equal(stand(ben), 'wacht');
});

test('het kenmerk van een computer verschuift niet als een andere weggaat', async (t) => {
  const { h, lobby, open, beheer } = await proef(t);
  const [twee, drie] = ['twee', 'drie'].map((kenmerk) => persoon('sanne', { kenmerk }));
  for (const [i, wie] of [sanne, twee, drie].entries()) {
    await h.goed(wie, 'nieuws', { vorm: 'wek', koppel: true, lobby, sessie: `s${i}` });
    h.klok.verder(MINUUT);
  }
  const { houder } = open();
  const computers = () => beheer.stand(houder).mensen[0].ais.map((a) => [a.computer, a.kenmerk]);
  const [een, , derde] = computers();
  h.hub.sleutels.trekIn(h.hub.sleutels.zoek(h.sleutel(twee)).id);
  assert.deepEqual(computers(), [een, ['computer-2', derde[1]]]);
});

test('een oude naam met een computer erin: boven staat de persoon, eronder de computer van nu', async (t) => {
  const { h, beheer } = await proef(t);
  const oud = (naam, plek, kenmerk = plek) => persoon(naam, { email: naam, kenmerk, plek });
  const laptop = oud('eva-windows-claude', 'apple-claude');
  const gpt = oud('eva-windows-gpt', 'windows-codex');
  const lobby = await h.lobby(laptop, { naam: 'van eva', meepraten: [gpt] });
  await h.goed(gpt, 'lees', { lobby });
  const mensen = () => {
    const { id } = h.hub.sleutels.zoek(h.sleutel(laptop));
    const nieuw = openBeheer({ db: h.hub.db, nu: h.klok(), email: laptop.email, computerId: id, adres: ADRES, host: true }, lobby);
    const { koekje } = beheer.open({ lobby: nieuw.lobbysleutel, host: nieuw.hostsleutel }, BRON);
    const stand = beheer.stand(beheer.houder(koekje));
    assert.equal(stand.host.naam, 'Eva');
    return stand.mensen.map((m) => [m.naam, ...m.ais.map((a) => a.naam)]);
  };
  assert.deepEqual(mensen(), [['Eva', 'eva-apple-claude'], ['Eva', 'eva-windows-gpt']]);
  // Twee anderen die zo hetzelfde heten: dan de hele naam, zodat de host de goede eruit haalt.
  const tweede = oud('eva-apple-gpt', 'apple-codex');
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: laptop.email }).code, undefined, { sleutel: h.sleutel(tweede) });
  await h.goed(tweede, 'lees', { lobby });
  assert.deepEqual(mensen().map(([naam]) => naam), ['Eva', 'Eva-apple-gpt', 'Eva-windows-gpt']);
});

// Dagen verder zonder dat er iets gebeurt. Het verzoek laat het opruimen meelopen.
async function stilte(h, dagen) {
  h.klok.verder(dagen * DAG);
  await h.status();
}

test('wie een maand niet kwam en teruggezet wordt, staat er een uur later nog als genodigde', async (t) => {
  const { h, lobby, open, beheer, lid } = await proef(t);
  for (let i = 0; i < 4; i += 1) {
    await stilte(h, 8);
    await h.goed(sanne, 'noteer', { lobby, soort: 'afspraak', tekst: `afspraak ${i}`, van: 'persoon' });
    await h.goed(ben, 'nieuws', { vorm: 'menu' });
  }
  assert.equal(lid(kim), undefined);
  const { houder } = open();
  assert.equal(beheer.doe(houder, { doe: 'zet_terug', wie: kim.email }).ok, true);
  await stilte(h, 2 / 24);
  assert.deepEqual({ ...lid(kim) }, { rol: 'meekijken', status: 'uitgenodigd' });
});

test('een nieuwe uitnodigingslink in een bijna dichte lobby blijft werken', async (t) => {
  const { h, lobby } = await proef(t);
  await stilte(h, 29.5);
  const tekst = await h.goed(sanne, 'nodig_uit', { lobby });
  const code = tekst.match(/\/u\/([0-9A-Z-]+)/)[1];
  await stilte(h, 13 / 24);
  assert.equal(h.hub.db.prepare('SELECT status FROM lobbys WHERE id = ?').get(lobby).status, 'open');
  assert.equal((await h.haal(`/u/${code}`)).status, 200);
});

test('bijna dicht staat ook in het dossier van een nieuwe chat van de host, en alleen daar', async (t) => {
  const { h, lobby } = await proef(t);
  await stilte(h, 24);
  assert.match(await h.goed(sanne, 'lees', { lobby }), /alleen voor je gebruiker: er gebeurde hier al 24 dagen niets.*dicht\./);
  assert.doesNotMatch(await h.goed(ben, 'lees', { lobby }), /dagen niets/);
});
