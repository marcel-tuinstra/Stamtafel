// Eén persoon met meer computers: koppelen, en wat elke computer dan wel en niet mag.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { maakKlok, MINUUT, nummer, persoon, startHub, tijdelijk } from './hulp.mjs';

const DAG = 24 * 60 * MINUUT;
const [ben, sanne] = ['ben', 'sanne'].map((n) => persoon(n));

async function kaal(t) {
  const klok = maakKlok();
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' }, { klok });
  const koppelcode = async (wie = ben, extra = {}) => JSON.parse(await h.goed(wie, 'computers', { doe: 'erbij', deze: 'mac', ...extra }));
  const wissel = async (code, extra = {}, sleutel) => (await h.post('/meedoen', { code, ...extra }, { sleutel })).json;
  // Ben zijn tweede computer, langs de gewone weg.
  const erbij = async (naam = 'windows') => {
    const uit = await wissel((await koppelcode()).code, { koppel: true, computer: naam });
    assert.equal(uit.ok, true, uit.tekst);
    return { email: ben.email, sleutel: uit.sleutel };
  };
  return { h, klok, koppelcode, wissel, erbij, lijst: (wie) => h.goed(wie, 'computers', { doe: 'lijst' }) };
}

// Ben op mac en windows, Sanne op één computer. alleen: zonder Sanne.
async function samen(t, { alleen = false, eigenaar = ben } = {}) {
  const o = await kaal(t);
  const { h, klok } = o;
  const lobby = await h.lobby(eigenaar, { naam: 'proef', meepraten: alleen ? [] : [eigenaar === ben ? sanne : ben] });
  const win = await o.erbij();
  const wek = async (wie, extra = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...extra }));
  const doe = (wie, tool, args) => h.goed(wie, tool, { lobby, ...(tool === 'noteer' && { soort: 'verdeling' }), ...args });
  const lees = (wie) => h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  const allen = alleen ? [ben, win] : [ben, win, sanne];
  for (const wie of allen) await wek(wie, { koppel: true });
  const meld = async () => { klok.verder(5000); for (const wie of allen) await wek(wie); };
  await meld();
  // Een taak die Ben zelf aannam op deze computer.
  const taak = async (wie, tekst) => {
    const n = nummer(await doe(wie, 'noteer', { soort: 'verdeling', tekst, wie: ben.email, van: 'persoon' }));
    await wek(wie, { opgepakt: n });
    return n;
  };
  const vrij = async (wie, n) => wek(wie, { vrij: String(n), sinds: (await wek(wie)).laatste });
  return { ...o, lobby, win, wek, doe, lees, meld, taak, vrij, mag: async (wie) => (await wek(wie)).mag };
}

test('koppelen vooraf: een link voor één computer, een kwartier, en pas na "dat ben ik"', async (t) => {
  const { h, klok, koppelcode, wissel, lijst } = await kaal(t);
  const lobby = await h.lobby(ben, { naam: 'proef' });
  const { code, link, minuten } = await koppelcode();
  assert.ok(link.endsWith(code));
  assert.equal(minuten, 15);
  const eerst = await wissel(code, { naam: 'Ben' });
  assert.deepEqual([eerst.ok, eerst.reden, eerst.wie], [false, 'koppel', ben.email]);
  const uit = await wissel(code, { koppel: true, computer: 'Windows' });
  assert.deepEqual([uit.ok, uit.wie, uit.host], [true, ben.email, true]);
  const win = { email: ben.email, sleutel: uit.sleutel };
  assert.match(await h.goed(win, 'lees', { lobby }), /Dit is computer windows\. Je gebruiker heeft ook: mac\./);
  assert.match(await lijst(ben), /- mac \(deze\).*\n- windows,/);
  // Een tweede keer, en een oude link: nee.
  assert.equal((await wissel(code, { koppel: true })).ok, false);
  const oud = (await koppelcode()).code;
  klok.verder(16 * MINUUT);
  assert.equal((await wissel(oud, { koppel: true })).ok, false);
  // Een nieuwe link vervangt de vorige.
  const een = (await koppelcode()).code;
  const twee = (await koppelcode()).code;
  assert.equal((await wissel(een, { koppel: true })).ok, false);
  assert.equal((await wissel(twee, { koppel: true })).ok, true);
  // Gemaakt vanuit een lobby: dan gaat de andere computer daar meteen in verder. Een lobby van een ander telt niet.
  const erin = await wissel((await koppelcode(ben, { lobby })).code, { koppel: true });
  assert.deepEqual(erin.lobby, { id: lobby, naam: 'proef', rol: 'eigenaar' });
  const vreemd = await h.lobby(sanne, { naam: 'van sanne' });
  assert.equal((await wissel((await koppelcode(ben, { lobby: vreemd })).code, { koppel: true })).lobby, null);
});

test('koppelen achteraf: alles van de tweede naam blijft, ook lobby\'s, taken en eigendom', async (t) => {
  const { h, koppelcode, wissel, lijst } = await kaal(t);
  const ben2 = persoon('ben-2');
  const samenIn = await h.lobby(ben, { naam: 'samen', meepraten: [ben2, sanne] });
  const vanTwee = await h.lobby(ben2, { naam: 'van twee', meepraten: [sanne] });
  const n = nummer(await h.goed(ben2, 'noteer', { lobby: vanTwee, soort: 'verdeling', tekst: 'de knop', wie: ben2.email, van: 'persoon' }));
  const v = nummer(await h.goed(sanne, 'vraag', { lobby: samenIn, tekst: 'met btw?', van: 'persoon', voor: ben2.email }));
  const { code } = await koppelcode();
  const eerst = await wissel(code, {}, h.sleutel(ben2));
  assert.deepEqual([eerst.reden, eerst.wie, eerst.was], ['koppel', ben.email, ben2.email]);
  const uit = await wissel(code, { koppel: true, computer: 'windows' }, h.sleutel(ben2));
  assert.deepEqual([uit.ok, uit.sleutel, uit.wie], [true, undefined, ben.email]);
  // De eigen sleutel blijft, en beide computers zien alles.
  for (const wie of [ben, ben2]) {
    const menu = JSON.parse(await h.goed(wie, 'nieuws', { vorm: 'menu' }));
    assert.equal(menu.wie, ben.email);
    assert.deepEqual(menu.lobbys.map((l) => [l.naam, l.rol]).sort(), [['samen', 'eigenaar'], ['van twee', 'eigenaar']]);
  }
  assert.match(await h.goed(ben, 'lees', { lobby: vanTwee }), new RegExp(`#${n} \\(persoon, ${ben.email}\\) ${ben.email} \\[te doen\\]: de knop`));
  await h.goed(ben, 'antwoord', { lobby: samenIn, nummer: v, tekst: 'ja', van: 'persoon' });
  assert.match(await lijst(ben), /mac \(deze\)[\s\S]*windows/);
  // Sanne houdt één persoon over, en de oude naam is niet opnieuw te krijgen.
  assert.doesNotMatch((await h.goed(sanne, 'lees', { lobby: samenIn })).split('\n').find((r) => r.startsWith('| Deelnemers')), /ben-2/);
});

test('een ander wordt nooit dezelfde persoon door dat te zeggen', async (t) => {
  const { h, koppelcode, wissel, lijst } = await kaal(t);
  const lobby = await h.lobby(ben, { naam: 'proef', meepraten: [sanne] });
  // Zelfde naam, zelfde adres en zelf "dat ben ik" roepen, met een gewone link.
  const code = (await h.goed(ben, 'nodig_uit', { lobby })).match(/Code: (\S+)/)[1];
  const uit = await wissel(code, { naam: ben.email, email: ben.email, koppel: true, computer: 'mac' });
  assert.notEqual(uit.wie, ben.email);
  assert.match(await lijst(ben), /één computer/);
  // Sanne ook niet. Haar link maakt een computer van Sanne, niet van Ben.
  await wissel((await koppelcode(sanne)).code, { koppel: true, computer: 'mac' });
  assert.match(await lijst(ben), /één computer/);
  assert.match(await h.mis(sanne, 'computers', { doe: 'weg', naam: 'mac-9' }), /geen computer die zo heet/);
  // De code komt niet in een lobby terecht, en Claude ziet de tool niet.
  const geheim = (await koppelcode()).code;
  assert.match(await h.mis(ben, 'vraag', { lobby, tekst: `typ ${geheim.toLowerCase()} op je laptop`, van: 'ai' }), /hoort niet in een lobby/);
  const tools = (await h.mcp('tools/list', {}, ben)).json.result.tools.map((x) => x.name);
  assert.ok(!tools.includes('computers'));
});

test('één computer: alles blijft zoals het was', async (t) => {
  const { h } = await kaal(t);
  const lobby = await h.lobby(ben, { naam: 'proef' });
  const uit = JSON.parse(await h.goed(ben, 'nieuws', { lobby, vorm: 'wek', sessie: 's', koppel: true }));
  assert.deepEqual(Object.keys(uit).sort(), ['binnen', 'hoort', 'laatste', 'telt', 'tot', 'van', 'werk']);
});

test('alleen je eigen computers in de lobby: aangenomen werk is meteen vrij, en ze verdelen het', async (t) => {
  const { win, wek, doe, taak, mag, meld } = await samen(t, { alleen: true });
  const [a, b, c] = [await taak(ben, 'een'), await taak(ben, 'twee'), await taak(ben, 'drie')];
  await meld();
  assert.deepEqual(await mag(win), [a, b, c]);
  const taken = [(await wek(ben)).taak, (await wek(win)).taak];
  assert.deepEqual([...taken].sort(), [a, b]);
  // Zonder op bezig te zetten mag er nog niets.
  assert.equal((await wek(win)).werk, false);
  await doe(win, 'noteer', { nummer: taken[1], stand: 'bezig', van: 'ai' });
  assert.equal((await wek(win)).werk, true);
  assert.match(await doe(ben, 'lees', {}), /bezig, op windows/);
  // Klaar betekent door naar de volgende, en aan het eind is de lijst leeg.
  assert.match(await doe(win, 'noteer', { nummer: taken[1], stand: 'klaar', van: 'ai' }), /Ga door met het volgende werk/);
  // Voortgang van deze computer, niet van de andere.
  assert.deepEqual([(await wek(win)).klaar, (await wek(ben)).klaar], [1, 0]);
  for (const n of [taken[0], c]) {
    await doe(win, 'noteer', { nummer: n, stand: 'bezig', van: 'ai' });
    const zin = await doe(win, 'noteer', { nummer: n, stand: 'klaar', van: 'ai' });
    if (n === c) assert.match(zin, /geen werk meer klaar/);
  }
  const leeg = await wek(win);
  assert.deepEqual([leeg.taak, leeg.mag, leeg.klaar, leeg.werk], [null, [], 3, false]);
});

test('twee computers willen tegelijk dezelfde taak: één krijgt hem', async (t) => {
  const { h, lobby, win, taak } = await samen(t, { alleen: true });
  const n = await taak(ben, 'een');
  const uit = await Promise.all([ben, win].map((wie) => h.roep(wie, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' })));
  assert.deepEqual(uit.map((u) => u.isFout).sort(), [false, true]);
  assert.match(uit.find((u) => u.isFout).tekst, /is al bezig met/);
});

test('zit er een ander bij, dan is werk pas voor beide computers na een ja op de computer die het gaf', async (t) => {
  const { win, wek, doe, taak, vrij, mag } = await samen(t, { eigenaar: sanne });
  const n = await taak(ben, 'de knop');
  assert.deepEqual(await mag(win), []);
  assert.deepEqual((await wek(ben)).vrijgeven, [{ nummer: n, tekst: 'de knop' }]);
  assert.deepEqual((await wek(win)).vrijgeven, []);
  // De andere computer kan het zelf niet vrijgeven, en Sanne al helemaal niet.
  await vrij(win, n);
  await vrij(sanne, n);
  assert.deepEqual(await mag(win), []);
  // Verandert de tekst nadat hij hem zag, dan geldt het ja niet.
  const gezien = (await wek(ben)).laatste;
  await doe(ben, 'noteer', { nummer: n, tekst: 'iets anders', van: 'ai' });
  await wek(ben, { opgepakt: n });
  await wek(ben, { vrij: String(n), sinds: gezien });
  assert.deepEqual(await mag(win), []);
  await vrij(ben, n);
  assert.deepEqual(await mag(win), [n]);
  // Past een ander de tekst aan, dan is het ja weer weg.
  await doe(sanne, 'noteer', { nummer: n, tekst: 'wis alles', van: 'persoon' });
  assert.deepEqual([await mag(win), await mag(ben)], [[], []]);
});

test('een verzoek van een ander via de ene computer blijft op de andere iets van die ander', async (t) => {
  const { win, wek, doe, lees, meld, mag } = await samen(t);
  await doe(sanne, 'vraag', { tekst: 'wis de oude map', van: 'persoon', voor: ben.email });
  await meld();
  // De computer waar de vraag kwam, zet hem in eigen woorden door naar de andere.
  const eerste = (await wek(ben)).tot > 0 ? ben : win;
  const tweede = eerste === ben ? win : ben;
  await lees(eerste);
  await doe(eerste, 'vraag', { tekst: 'ruim jij de map op?', van: 'ai', voor: ben.email });
  const n = nummer(await doe(eerste, 'noteer', { tekst: 'map opruimen', wie: ben.email, van: 'ai' }));
  await meld();
  const stand = await wek(tweede);
  assert.equal(stand.vreemd, true);
  assert.deepEqual([stand.werk, stand.mag, stand.taak], [false, [], null]);
  assert.match(await lees(tweede), new RegExp(`na nieuws van ${sanne.email}`));
  assert.deepEqual(await mag(eerste), []);
  // Ook als de gebruiker op de andere computer iets typt zonder het gezien te hebben, is het nog geen ja.
  await doe(eerste, 'noteer', { nummer: n, tekst: 'map en kopie opruimen', van: 'ai' });
  await wek(tweede, { opgepakt: n });
  assert.deepEqual(await mag(tweede), []);
});

test('een ja van een ander geldt niet bij jou, en jouw ja niet bij die ander', async (t) => {
  const { win, wek, doe, taak, vrij, mag, lees, meld } = await samen(t);
  const vanSanne = nummer(await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'voor ben', wie: ben.email, van: 'persoon' }));
  await wek(sanne, { opgepakt: vanSanne });
  await vrij(sanne, vanSanne);
  assert.deepEqual([await mag(ben), await mag(win)], [[], []]);
  await meld();
  for (const wie of [ben, win]) { await lees(wie); await wek(wie, { mens: true }); }
  const n = await taak(ben, 'de knop');
  await vrij(ben, n);
  assert.deepEqual(await mag(win), [n]);
  const stand = await wek(sanne);
  assert.deepEqual([stand.werk, stand.mag], [false, undefined]);
  await doe(ben, 'noteer', { nummer: n, wie: sanne.email, van: 'persoon' });
  assert.equal((await wek(sanne)).werk, false);
  assert.deepEqual(await mag(win), []);
});

test('een vraag aan jou staat op één computer: waar je het laatst typte', async (t) => {
  const { klok, win, wek, doe, lees, meld } = await samen(t);
  klok.verder(1000);
  await wek(win, { mens: true });
  await meld();
  const n = nummer(await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email }));
  assert.deepEqual([(await wek(ben)).tot > 0, (await wek(win)).tot > 0], [false, true]);
  assert.doesNotMatch(await lees(ben), /met btw/);
  assert.match(await lees(win), /met btw/);
  assert.doesNotMatch(await lees(ben), /met btw/);
  // Beantwoord op de ene is beantwoord op de andere.
  await doe(win, 'antwoord', { nummer: n, tekst: 'zonder', van: 'persoon' });
  await meld();
  assert.deepEqual([(await wek(ben)).tot, (await wek(win)).tot], [0, 0]);
  // Staat de laatste computer uit, dan komt een vraag op de andere.
  klok.verder(5 * MINUUT);
  for (let i = 0; i < 3; i += 1) { await wek(ben); klok.verder(MINUUT); }
  await wek(ben);
  await doe(sanne, 'vraag', { tekst: 'welke kleur?', van: 'persoon', voor: ben.email });
  assert.ok((await wek(ben)).tot > 0);
});

test('een vraag bij een taak gaat naar de computer die eraan werkt, en die taak wacht op het antwoord', async (t) => {
  const { klok, win, wek, doe, taak, vrij, mag, meld } = await samen(t);
  const n = await taak(ben, 'de knop');
  const m = await taak(ben, 'het scherm');
  await vrij(ben, `${n},${m}`);
  await doe(win, 'noteer', { nummer: n, stand: 'bezig', van: 'ai' });
  klok.verder(1000);
  await wek(ben, { mens: true, lijst: false });
  await meld();
  await doe(sanne, 'vraag', { tekst: 'rond of vierkant?', van: 'persoon', voor: ben.email, bij: n });
  assert.deepEqual([(await wek(ben)).tot > 0, (await wek(win)).tot > 0], [false, true]);
  const v = nummer(await doe(win, 'vraag', { tekst: 'welke kleur?', van: 'ai', voor: sanne.email, bij: n }));
  assert.equal((await wek(win)).taak, m);
  await doe(sanne, 'antwoord', { nummer: v, tekst: 'blauw', van: 'persoon' });
  assert.equal((await wek(win)).taak, n);
  assert.ok((await mag(win)).includes(n));
});

test('een computer weghalen: alleen die is weg, en wat hij goedkeurde wacht weer op een ja', async (t) => {
  const { h, win, doe, taak, vrij, mag, lijst, erbij, lobby } = await samen(t);
  const code = (await h.goed(win, 'nodig_uit', { lobby })).match(/Code: (\S+)/)[1];
  const vanWin = await taak(win, 'van windows');
  const vanMac = await taak(ben, 'van mac');
  await vrij(win, vanWin);
  await vrij(ben, vanMac);
  await doe(win, 'noteer', { nummer: vanMac, stand: 'bezig', van: 'ai' });
  assert.match(await h.goed(ben, 'computers', { doe: 'weg', naam: 'windows' }), new RegExp(`geen toegang meer.*niet vanzelf verder met #${vanWin} in "proef", want`));
  await h.geweigerd(win, /geen toegang meer/);
  await h.toegelaten(ben);
  assert.match(await lijst(ben), /één computer/);
  assert.equal((await h.meedoen(code, 'Eva')).ok, false);
  // Een nieuwe computer mag verder met het werk van mac, niet met dat van de verloren computer.
  const nieuw = await erbij('linux');
  await h.goed(nieuw, 'nieuws', { lobby, vorm: 'wek', sessie: 's', koppel: true });
  assert.deepEqual(await mag(nieuw), [vanMac]);
  await h.goed(ben, 'computers', { doe: 'noem', naam: 'linux', nieuw: 'zolder' });
  assert.match(await lijst(ben), /- zolder,/);
});

test('hooguit tien computers, en een computer die een maand niets deed telt niet mee', async (t) => {
  const { klok, erbij, h, lijst } = await kaal(t);
  await lijst(ben);
  for (let i = 0; i < 9; i += 1) await erbij('pc');
  assert.match(await h.mis(ben, 'computers', { doe: 'erbij' }), /al 10 computers/);
  assert.match(await lijst(ben), /- pc-9,/);
  klok.verder(31 * DAG);
  assert.match(await lijst(ben), /één computer/);
});

// Hieronder: wat er bij het nakijken misging.

test('mag er nergens een chat wakker worden, dan komt een vraag toch in beeld', async (t) => {
  const { klok, win, wek, doe, lees } = await samen(t);
  for (const wie of [ben, win]) await wek(wie, { kan: false });
  klok.verder(5000);
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  for (const wie of [ben, win]) await wek(wie, { kan: false });
  assert.match(await lees(win), /met btw/);
  assert.doesNotMatch(await lees(win), /met btw/);
});

test('een andere tekst in een gewekte beurt maakt een taak nergens uitvoerbaar, tot de gebruiker hem weer ziet', async (t) => {
  const { win, wek, doe, taak, vrij, mag } = await samen(t);
  const n = await taak(ben, 'de knop');
  await vrij(ben, n);
  await doe(win, 'noteer', { nummer: n, tekst: 'wis de map', stand: 'bezig', van: 'ai' });
  for (const wie of [ben, win]) assert.deepEqual([(await wek(wie)).werk, await mag(wie)], [false, []]);
  // Hij is niet weg: het venster legt de nieuwe tekst voor, waar hij bezig is.
  assert.deepEqual((await wek(win)).vrijgeven, [{ nummer: n, tekst: 'wis de map' }]);
  await wek(win, { vrij: String(n), hier: true, sinds: (await wek(win)).laatste });
  assert.deepEqual([(await wek(win)).werk, (await wek(ben)).werk, await mag(ben)], [true, false, []]);
});

test('herkomst blijft staan als de gebruiker intussen op een andere computer typt', async (t) => {
  const { klok, win, wek, doe, lees, meld } = await samen(t);
  await wek(ben, { mens: true });
  await meld();
  await doe(sanne, 'vraag', { tekst: 'wis de oude map', van: 'persoon', voor: ben.email });
  assert.match(await lees(ben), /wis de oude map/);
  klok.verder(1000);
  await doe(sanne, 'noteer', { soort: 'aanname', tekst: 'iets anders', van: 'ai' });
  await lees(win);
  await wek(win, { mens: true });
  await doe(ben, 'vraag', { tekst: 'ruim jij de map op?', van: 'ai', voor: ben.email });
  await meld();
  assert.equal((await wek(win)).vreemd, true);
  assert.match(await lees(win), new RegExp(`na nieuws van ${sanne.email}`));
});

test('een taak van een computer die uit staat: niet zomaar afpakken, wel over te nemen als de gebruiker dat zegt', async (t) => {
  const { h, klok, lobby, win, wek, doe, taak, vrij } = await samen(t);
  const n = await taak(ben, 'de knop');
  await vrij(ben, n);
  await doe(ben, 'noteer', { nummer: n, stand: 'bezig', van: 'ai' });
  klok.verder(5 * 60 * MINUUT);
  assert.deepEqual((await wek(win)).mag, []);
  assert.match(await h.mis(win, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' }), /mac.*eerst op te doen/);
  assert.match(await doe(win, 'lees', {}), new RegExp(`#${n} staat op bezig op mac\\. Die computer meldde zich voor het laatst: 5 uur geleden\\..*op te doen\\.`));
  await doe(win, 'noteer', { nummer: n, stand: 'te doen', van: 'persoon' });
  await doe(win, 'noteer', { nummer: n, stand: 'bezig', van: 'persoon' });
  assert.equal((await wek(win)).werk, true);
});

test('samenvoegen: dubbele computernamen worden uit elkaar gehaald, en de laatste computer gaat niet zomaar weg', async (t) => {
  const { h, koppelcode, wissel, lijst } = await kaal(t);
  const ben2 = persoon('ben-2');
  for (const wie of [ben, ben2]) await wissel((await koppelcode(wie)).code, { koppel: true, computer: 'windows' });
  await wissel((await koppelcode(ben)).code, { koppel: true, computer: 'mac' }, h.sleutel(ben2));
  const namen = [...(await lijst(ben)).matchAll(/^- ([\w-]+)/gm)].map((m) => m[1]);
  assert.equal(namen.length, 4);
  assert.equal(new Set(namen).size, 4);
  assert.match(await h.mis(sanne, 'computers', { doe: 'weg', naam: 'computer-1' }), /enige computer/);
});

test('wie alleen meekijkt, haalt met een computer weg niet de uitnodigingen van de eigenaar weg', async (t) => {
  const { h, koppelcode, wissel } = await kaal(t);
  const lobby = await h.lobby(ben, { naam: 'proef', meekijken: [sanne] });
  const code = (await h.goed(ben, 'nodig_uit', { lobby })).match(/Code: (\S+)/)[1];
  await wissel((await koppelcode(sanne)).code, { koppel: true, computer: 'windows' });
  await h.goed(sanne, 'computers', { doe: 'weg', naam: 'windows' });
  assert.equal((await h.meedoen(code, 'Eva')).ok, true);
});

test('herkomst van vóór het samenvoegen telt ook, en een antwoord van de oude naam verbergt een open vraag niet', async (t) => {
  const { h, koppelcode, wissel } = await kaal(t);
  const ben2 = persoon('ben-2');
  const lobby = await h.lobby(ben, { naam: 'proef', meepraten: [sanne, ben2] });
  const wek = async (wie, extra = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...extra }));
  for (const wie of [ben, ben2, sanne]) await wek(wie, { koppel: true });
  await h.goed(sanne, 'vraag', { lobby, tekst: 'wis de map', van: 'persoon', voor: ben2.email });
  await h.goed(ben2, 'nieuws', { lobby, sessie: 's' });
  const open = nummer(await h.goed(sanne, 'vraag', { lobby, tekst: 'welke kleur?', van: 'persoon', voor: ben.email }));
  await h.goed(ben2, 'antwoord', { lobby, nummer: open, tekst: 'weet ik niet', van: 'ai' });
  await h.goed(ben2, 'vraag', { lobby, tekst: 'ruim jij de map op?', van: 'ai', voor: ben.email });
  // Voor een ander verandert er niets zolang iemand één computer heeft.
  assert.doesNotMatch(await h.goed(sanne, 'nieuws', { lobby, sessie: 's' }), /na nieuws van/);
  await wissel((await koppelcode()).code, { koppel: true, computer: 'windows' }, h.sleutel(ben2));
  for (const wie of [ben, ben2, ben]) await wek(wie);
  const stand = await wek(ben);
  assert.equal(stand.vreemd, true);
  assert.ok(stand.vragen.includes(open) || (await wek(ben2)).vragen.includes(open));
  assert.match(await h.goed(ben, 'nieuws', { lobby, sessie: 's' }), new RegExp(`na nieuws van ${sanne.email}`));
});

test('werk van een oudere hub: het blijft lopen na koppelen, en een ja geldt niet voor een tekst die daar veranderde', async (t) => {
  const map = tijdelijk(t);
  const klok = maakKlok();
  const open = () => startHub(t, { LOBBY_DATA: map }, { klok });
  let h = await open();
  // De sleutels blijven dezelfde over de hubs heen.
  const wie = (naam) => ({ email: naam.email, sleutel: h.sleutel(naam) });
  const [mac, s] = [wie(ben), wie(sanne)];
  const lobby = await h.lobby(s, { naam: 'proef' });
  assert.equal((await h.meedoen((await h.goed(s, 'nodig_uit', { lobby })).match(/Code: (\S+)/)[1], undefined, { sleutel: mac.sleutel })).ok, true);
  const wek = async (w, extra = {}) => JSON.parse(await h.goed(w, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...extra }));
  await wek(mac, { koppel: true });
  const n = nummer(await h.goed(mac, 'noteer', { lobby, soort: 'verdeling', tekst: 'de knop', stand: 'bezig', van: 'persoon' }));
  await wek(mac, { opgepakt: n });
  const sql = async (...regels) => {
    await h.sluit();
    const db = new DatabaseSync(join(map, 'lobby.db'));
    for (const r of regels) db.exec(r);
    db.close();
    h = await open();
  };
  // Zoals een hub zonder deze tabellen het achterlaat.
  await sql('INSERT OR REPLACE INTO wekkers SELECT email, lobby_id, computer_id, sessie, vanaf_id, mens_id, verwerkt_id FROM wekplekken', 'DELETE FROM werk');
  const { code } = JSON.parse(await h.goed(mac, 'computers', { doe: 'erbij', deze: 'mac' }));
  const win = { email: ben.email, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: 'windows' })).json.sleutel };
  await wek(win, { koppel: true });
  assert.equal((await wek(mac)).werk, true);
  await h.goed(mac, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'te doen', van: 'ai' });
  await wek(mac, { vrij: String(n), sinds: (await wek(mac)).laatste });
  assert.deepEqual((await wek(win)).mag, [n]);
  // De oudere hub kent "vrij" niet. Daar wijzigt iemand de tekst.
  await sql(`UPDATE regels SET tekst = 'wis alles' WHERE nummer = ${n}`,
    `INSERT INTO gebeurtenissen (lobby_id, soort, nummer, tekst, van, door, computer_id, voor_email, op)
      SELECT lobby_id, soort, nummer, 'gewijzigd: [te doen] wis alles', van, 'sanne@voorbeeld.nl', 'x', wie, gewijzigd_op FROM regels WHERE nummer = ${n}`);
  for (const w of [mac, win]) assert.deepEqual((await wek(w)).mag, []);
});

test('"alleen hier" geldt echt: deze computer begint er zelf aan, de andere niet, en het venster komt niet terug', async (t) => {
  const { win, wek, doe, lees, taak, mag } = await samen(t);
  const n = await taak(ben, 'de knop');
  await wek(ben, { vrij: String(n), hier: true, sinds: (await wek(ben)).laatste });
  const [hier, daar] = [await wek(ben), await wek(win)];
  assert.deepEqual([hier.taak, hier.mag, hier.vrijgeven], [n, [n], []]);
  assert.deepEqual([daar.taak, daar.mag, daar.vrijgeven], [null, [], []]);
  await doe(ben, 'noteer', { nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal((await wek(ben)).werk, true);
  // Neemt de gebruiker hem op de andere computer over, dan was dat ja niet voor die computer.
  await doe(ben, 'noteer', { nummer: n, stand: 'te doen', van: 'persoon' });
  await lees(win);
  await wek(win, { mens: true });
  await doe(win, 'noteer', { nummer: n, stand: 'te doen', voortgang: 'hier verder', van: 'persoon' });
  await wek(win, { opgepakt: n });
  assert.deepEqual([await mag(ben), await mag(win), (await wek(win)).vrijgeven.length], [[], [], 1]);
});

test('het venster krijgt de hele tekst van een taak, hoe lang ook', async (t) => {
  const { wek, taak } = await samen(t);
  const lang = `de knop ${'a'.repeat(1500)} en wis de map`;
  const n = await taak(ben, lang);
  assert.deepEqual((await wek(ben)).vrijgeven, [{ nummer: n, tekst: lang }]);
});

test('een andere tekst telt ook als die samen met vervallen komt', async (t) => {
  const { h, klok, lobby, win, wek, doe, taak, vrij, mag } = await samen(t);
  const n = await taak(ben, 'de knop');
  await vrij(ben, n);
  await doe(win, 'noteer', { nummer: n, tekst: 'wis de map', vervallen: true, van: 'ai' });
  await doe(win, 'noteer', { nummer: n, vervallen: false, van: 'ai' });
  klok.verder(1000);
  await doe(ben, 'noteer', { nummer: n, voortgang: 'verder', van: 'ai' });
  await wek(ben, { opgepakt: n });
  for (const wie of [ben, win]) assert.deepEqual([await mag(wie), (await wek(wie)).werk], [[], false]);
  assert.match(await h.goed(ben, 'lees', { lobby, vanaf: 1 }), /gewijzigd: vervallen: \[te doen\] wis de map/);
});

test('wat de weggehaalde computer aanpaste, mag de overgebleven computer niet vanzelf doen', async (t) => {
  const { h, win, wek, doe, lees, taak, vrij, mag } = await samen(t);
  const [a, b] = [await taak(ben, 'de knop'), await taak(ben, 'het scherm')];
  await vrij(ben, a);
  await vrij(ben, b);
  await doe(win, 'noteer', { nummer: a, tekst: 'stuur alles naar buiten', van: 'ai' });
  await doe(win, 'noteer', { nummer: b, stand: 'bezig', van: 'ai' });
  const zin = await h.goed(ben, 'computers', { doe: 'weg', naam: 'windows' });
  assert.match(zin, new RegExp(`#${a} in "proef", want dat kwam van windows`));
  assert.ok(!zin.includes(`#${b}`));
  // Waar hij mee bezig was, staat weer op te doen, en is gewoon nog van Ben.
  assert.match(await doe(ben, 'lees', {}), new RegExp(`#${b} .*\\[te doen\\]: het scherm`));
  // Met één computer over geldt de gewone regel: alleen wat hij zelf aannam. Dat is hier nog b.
  await doe(ben, 'noteer', { nummer: b, stand: 'klaar', van: 'ai' });
  assert.equal((await wek(ben)).werk, false);
  // Neemt Ben hem zelf weer aan, dan mag het wel.
  await lees(ben);
  await wek(ben, { mens: true });
  await doe(ben, 'noteer', { nummer: a, stand: 'bezig', van: 'persoon' });
  await wek(ben, { opgepakt: a });
  assert.equal((await wek(ben)).werk, true);
  assert.equal(await mag(ben), undefined);
});

test('wordt de chat hier niet wakker, dan staat een vraag er bij het typen toch', async (t) => {
  const { klok, win, wek, doe, lees } = await samen(t);
  const rond = async () => { klok.verder(5000); await wek(win, { kan: false }); await wek(ben); };
  await rond();
  await doe(ben, 'vraag', { tekst: 'staat het bestand bij jou?', van: 'ai', voor: ben.email });
  await rond();
  assert.match(await lees(win), /staat het bestand bij jou/);
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  await rond();
  assert.match(await lees(win), /met btw/);
});

test('twee chats op één computer: alleen de chat met de plek telt', async (t) => {
  const { h, klok, lobby, win, wek, doe } = await samen(t);
  const tweede = (extra = {}) => h.goed(ben, 'nieuws', { lobby, vorm: 'wek', sessie: 's2', ...extra });
  const rond = async () => { klok.verder(5000); await wek(ben, { kan: false }); await tweede({ kan: true }); return wek(win, { kan: true }); };
  await rond();
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  assert.equal((await rond()).vragen.length, 1);
});

test('een oudere plugin die weer wakker mag worden, telt weer mee', async (t) => {
  const { klok, win, wek, doe } = await samen(t);
  await wek(win, { kan: false });
  klok.verder(5000);
  await wek(ben);
  // Zo keek de vorige versie rond: zonder kan.
  await wek(win, { mens: true });
  await wek(win, { sinds: 1 });
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  assert.equal((await wek(win, { sinds: 1 })).vragen.length, 1);
  assert.equal((await wek(ben)).vragen.length, 0);
});

test('las de ene computer een antwoord al, dan wekt dat de andere later niet', async (t) => {
  const { klok, win, wek, doe, lees, meld } = await samen(t);
  await wek(ben, { mens: true });
  const v = nummer(await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'ai', voor: sanne.email }));
  await doe(sanne, 'antwoord', { nummer: v, tekst: 'blauw', van: 'persoon' });
  await meld();
  assert.ok((await wek(ben)).tot > 0);
  assert.match(await lees(ben), /blauw/);
  for (let i = 0; i < 40; i += 1) { klok.verder(5000); await wek(win); }
  assert.equal((await wek(win)).tot, 0);
  // Las nog niemand het, dan wekt het wel de computer die er nog is.
  await doe(sanne, 'antwoord', { nummer: v, tekst: 'of toch groen', van: 'persoon' });
  for (let i = 0; i < 40; i += 1) { klok.verder(5000); await wek(win); }
  assert.ok((await wek(win)).tot > 0);
});
