// Werk op je eigen andere computer: hoor je dat het af is, zie je of hij nog bezig is, en kun je er één aanwijzen?
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maakKlok, MINUUT, nummer, persoon, startHub } from './hulp.mjs';

const [ben, sanne] = ['ben', 'sanne'].map((n) => persoon(n));

// Ben op zoveel computers als je noemt, de eerste is mac. collega: Sanne doet mee. eigenaar: van wie de lobby is.
async function samen(t, { extra = ['windows'], collega = false, eigenaar = ben } = {}) {
  const klok = maakKlok();
  const h = await startHub(t, {}, { klok });
  const lobby = await h.lobby(eigenaar, { naam: 'proef', meepraten: collega || eigenaar !== ben ? [eigenaar === ben ? sanne : ben] : [] });
  const o = { mac: ben, sanne };
  for (const naam of extra) {
    const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
    o[naam] = { email: ben.email, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: naam })).json.sleutel };
  }
  const wek = async (wie, args = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...args }));
  const zet = (wie, args) => h.goed(wie, 'noteer', { lobby, soort: 'verdeling', van: 'ai', ...args });
  const allen = [ben, ...extra.map((n) => o[n]), ...(collega || eigenaar !== ben ? [sanne] : [])];
  for (const wie of allen) await wek(wie, { koppel: true });
  // De gebruiker typt op deze computer, en leest daar wat er kwam.
  const typt = async (wie) => {
    klok.verder(1000);
    await wek(wie, { mens: true });
    await h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  };
  const meld = async (args = {}) => { klok.verder(5000); for (const wie of allen) await wek(wie, args); };
  await meld();
  // Een taak die Ben op deze computer gaf. Zit er een ander bij, dan geeft hij hem vrij in het venster.
  const taak = async (wie, tekst, args = {}) => {
    const n = nummer(await zet(wie, { tekst, van: 'persoon', ...args }));
    await wek(wie, { opgepakt: n });
    const stand = await wek(wie);
    if (stand.vrijgeven?.some((v) => v.nummer === n)) await wek(wie, { vrij: String(n), sinds: stand.laatste });
    return n;
  };
  const doet = async (wie, n) => { await zet(wie, { nummer: n, stand: 'bezig' }); klok.verder(1000); await zet(wie, { nummer: n, stand: 'klaar', voortgang: 'af' }); klok.verder(1000); };
  const leest = async (wie) => h.goed(wie, 'nieuws', { lobby, sessie: 's' });
  return { ...o, h, klok, lobby, wek, zet, typt, meld, taak, doet, leest, lees: (wie, args = {}) => h.goed(wie, 'lees', { lobby, ...args }) };
}

for (const [wat, opties] of [['alleen eigen computers', {}], ['met een collega erbij', { collega: true }], ['in de lobby van een ander', { eigenaar: sanne }]]) {
  test(`klaar op de ene computer: één keer een seintje waar de gebruiker het laatst typte, ${wat}`, async (t) => {
    const { mac, windows, wek, typt, taak, doet, leest, klok, zet } = await samen(t, opties);
    await typt(mac);
    const n = await taak(mac, 'de windows-versie');
    await zet(windows, { nummer: n, stand: 'bezig' });
    assert.equal((await wek(mac)).tot, 0, 'beginnen is geen reden');
    await zet(windows, { nummer: n, stand: 'klaar', voortgang: 'af' });
    klok.verder(5000);
    const stand = await wek(mac);
    assert.ok(stand.tot > 0);
    assert.deepEqual([stand.van, stand.af, stand.vreemd, stand.werk], [[ben.email], true, false, false]);
    assert.match(await leest(mac), /de windows-versie/);
    assert.equal((await wek(mac)).tot, 0);
    // Later nog iets bij de taak zetten is niet nog eens klaar.
    await zet(windows, { nummer: n, voortgang: 'nog iets bijgewerkt' });
    klok.verder(40 * MINUUT);
    await wek(windows);
    assert.equal((await wek(mac)).tot, 0);
    assert.equal((await wek(windows)).tot, 0, 'geen seintje terug');
  });
}

test('typte de gebruiker het laatst op de computer die het deed, dan geen seintje', async (t) => {
  const { mac, windows, wek, typt, taak, doet } = await samen(t);
  const n = await taak(mac, 'de knop');
  await typt(windows);
  await doet(windows, n);
  assert.deepEqual([(await wek(mac)).tot, (await wek(windows)).tot], [0, 0]);
});

test('drie computers: het seintje komt op één, ook als een andere het intussen las of de gebruiker verhuist', async (t) => {
  const { mac, windows, linux, wek, typt, taak, doet, leest } = await samen(t, { extra: ['windows', 'linux'] });
  await typt(mac);
  const n = await taak(mac, 'de knop');
  await doet(windows, n);
  await leest(linux);
  assert.deepEqual([(await wek(mac)).tot > 0, (await wek(linux)).tot, (await wek(windows)).tot], [true, 0, 0]);
  await typt(linux);
  assert.deepEqual([(await wek(mac)).tot, (await wek(linux)).tot, (await wek(windows)).tot], [0, 0, 0]);
});

test('staat die computer uit, dan wacht het seintje daar', async (t) => {
  const { mac, windows, linux, wek, typt, taak, doet, klok } = await samen(t, { extra: ['windows', 'linux'] });
  await typt(mac);
  const n = await taak(mac, 'de knop');
  klok.verder(10 * MINUUT);
  await doet(windows, n);
  for (let i = 0; i < 3; i += 1) { klok.verder(MINUUT); assert.deepEqual([(await wek(linux)).tot, (await wek(windows)).tot], [0, 0]); }
  assert.ok((await wek(mac)).tot > 0);
});

test('heeft deze computer zelf nog werk, dan komt er geen aparte beurt, en leest hij het bij zijn volgende taak', async (t) => {
  const { mac, windows, h, lobby, wek, typt, taak, doet, zet } = await samen(t);
  await typt(mac);
  const [een, twee] = [await taak(mac, 'de knop'), await taak(mac, 'de kleur')];
  await zet(mac, { nummer: een, stand: 'bezig' });
  await doet(windows, twee);
  const druk = await wek(mac);
  assert.deepEqual([druk.tot, druk.taak, druk.werk], [0, een, true]);
  // Zo haalt de plugin het nieuws op bij het begin van die beurt.
  const { tekst } = JSON.parse(await h.goed(mac, 'nieuws', { lobby, sessie: 's', vorm: 'tussendoor', alleen: true }));
  assert.match(tekst, /\[klaar\] de kleur/);
  // Begint hij nu niet zelf aan werk, dan blijft het niet liggen.
  assert.ok((await wek(mac, { lijst: false })).tot > 0);
});

test('één computer: geen seintje van jezelf, en de collega die eigenaar is hoort het zoals altijd', async (t) => {
  const { mac, wek, taak, doet } = await samen(t, { extra: [], eigenaar: sanne });
  const n = await taak(mac, 'de knop');
  await doet(mac, n);
  const stand = await wek(mac);
  assert.equal(stand.tot, 0);
  assert.ok(!('af' in stand));
  assert.ok((await wek(sanne)).tot > 0);
});

test('kan het werk van een ander komen, dan blijft het een seintje, en een vraag van daar telt nog als van een ander', async (t) => {
  const { mac, windows, h, lobby, wek, typt, taak, zet, leest } = await samen(t, { collega: true });
  await typt(mac);
  const n = await taak(mac, 'de knop');
  await h.goed(sanne, 'vraag', { lobby, tekst: 'lukt het', van: 'persoon' });
  await leest(windows);
  await leest(mac);
  await wek(mac, { mens: true });
  await zet(windows, { nummer: n, stand: 'klaar' });
  const stand = await wek(mac);
  assert.deepEqual([stand.tot > 0, stand.af, stand.vreemd], [true, true, false]);
  await h.goed(windows, 'vraag', { lobby, tekst: 'welke kleur', van: 'ai', voor: ben.email });
  const daarna = await wek(mac);
  assert.deepEqual([daarna.af, daarna.vreemd], [false, true]);
});

test('is hij nog bezig? lees geeft tijden van de andere computer, en geen oordeel', async (t) => {
  const { mac, windows, wek, taak, zet, lees, klok } = await samen(t, { collega: true });
  const n = await taak(mac, 'de knop');
  await zet(windows, { nummer: n, stand: 'bezig' });
  klok.verder(30 * MINUUT);
  assert.match(await lees(mac), new RegExp(`#${n} staat op bezig op windows\\. Die computer meldde zich voor het laatst: 30 minuten geleden\\. Nog geen voortgang; de taak veranderde voor het laatst: 30 minuten geleden\\.`));
  await zet(windows, { nummer: n, voortgang: 'de helft staat' });
  klok.verder(84 * MINUUT);
  await wek(windows);
  for (const args of [{}, { wat: 'alles' }, { nummer: n }]) {
    const tekst = await lees(mac, args);
    assert.match(tekst, /meldde zich voor het laatst: net\. Laatste voortgang: 84 minuten geleden\./, JSON.stringify(args));
    assert.doesNotMatch(tekst, /vastgelopen|overnemen/);
  }
  // Op de computer zelf en bij een ander staat het er niet: wanneer jouw computer aan was, is van jou.
  for (const wie of [windows, sanne]) assert.doesNotMatch(await lees(wie), /meldde zich/);
});

test('een taak voor één computer: alleen die pakt hem op, tot de gebruiker het verandert', async (t) => {
  const { mac, windows, h, lobby, wek, taak, zet, lees } = await samen(t);
  const n = await taak(mac, 'het installatiebestand', { computer: 'Windows' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
  assert.match(await lees(mac), /\[te doen, voor computer windows\]: het installatiebestand/);
  assert.match(await h.mis(mac, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' }), /is voor je andere computer \(windows\)/);
  // Iets anders bij de taak zetten, of de tekst wijzigen, haalt de keuze niet weg.
  await zet(mac, { nummer: n, tekst: 'het installatiebestand, versie 2', van: 'persoon' });
  await wek(mac, { opgepakt: n });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
  // Toch hier, in één keer.
  await zet(mac, { nummer: n, computer: 'mac', stand: 'bezig' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[n], []]);
  await zet(mac, { nummer: n, computer: 'elke', stand: 'te doen' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[n], [n]]);
  // Zonder aanwijzing blijft het zoals het was.
  const los = await taak(mac, 'de kleur');
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[n, los], [n, los]]);
});

test('een computer aanwijzen is nooit een ja: met een collega erbij blijft het venster nodig', async (t) => {
  const { mac, windows, h, lobby, wek, zet } = await samen(t, { collega: true });
  const n = nummer(await zet(mac, { tekst: 'het installatiebestand', van: 'persoon', computer: 'windows' }));
  await wek(mac, { opgepakt: n });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], []]);
  const { vrijgeven, laatste } = await wek(mac);
  assert.deepEqual(vrijgeven, [{ nummer: n, tekst: 'het installatiebestand (alleen voor computer windows)' }]);
  await wek(mac, { vrij: String(n), sinds: laatste });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
  // Een ander kan niet kiezen welke computer van jou iets doet, en jij niet voor een ander.
  for (const [wie, args] of [[sanne, { tekst: 'x', wie: ben.email, computer: 'windows' }], [mac, { tekst: 'x', wie: sanne.email, computer: 'windows' }]]) {
    assert.match(await h.mis(wie, 'noteer', { lobby, soort: 'verdeling', van: 'ai', ...args }), /alleen bij een taak van je gebruiker zelf/);
  }
  assert.match(await h.mis(mac, 'noteer', { lobby, soort: 'verdeling', van: 'ai', nummer: n, computer: 'telefoon' }), /Wel: mac, windows\./);
  assert.match(await h.mis(mac, 'noteer', { lobby, soort: 'aanname', van: 'ai', tekst: 'x', computer: 'windows' }), /Veld "computer" klopt niet/);
});

test('"alleen hier" in het venster en een aanwijzing: de laatste keuze telt, en een andere computer vraagt een nieuw ja', async (t) => {
  const { mac, windows, wek, zet } = await samen(t, { collega: true });
  const n = nummer(await zet(mac, { tekst: 'de knop', van: 'persoon', computer: 'windows' }));
  await wek(mac, { opgepakt: n });
  await wek(mac, { vrij: String(n), sinds: (await wek(mac)).laatste, hier: true });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[n], []]);
  await zet(mac, { nummer: n, computer: 'windows' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], []]);
  await wek(mac, { vrij: String(n), sinds: (await wek(mac)).laatste });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
});

test('is een computer ermee bezig, dan kan een aanwijzing de taak niet vastzetten', async (t) => {
  const { mac, windows, h, lobby, wek, zet, taak } = await samen(t);
  const n = await taak(mac, 'de knop');
  await zet(windows, { nummer: n, stand: 'bezig' });
  assert.match(await h.mis(mac, 'noteer', { lobby, soort: 'verdeling', van: 'ai', nummer: n, computer: 'mac' }), /windows is al bezig met #\d+/);
  assert.deepEqual((await wek(windows)).mag, [n], 'die mag gewoon verder');
  await zet(mac, { nummer: n, computer: 'mac', stand: 'te doen' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[n], []]);
  // Ook als hij al klaar was, begint alleen de aangewezen computer er weer aan.
  await zet(mac, { nummer: n, stand: 'klaar' });
  assert.match(await h.mis(windows, 'noteer', { lobby, soort: 'verdeling', van: 'ai', nummer: n, stand: 'bezig' }), /is voor je andere computer \(mac\)/);
});

test('een ja voor de aangewezen computer geldt niet voor een andere', async (t) => {
  const { mac, windows, wek, zet, taak } = await samen(t, { collega: true });
  const n = await taak(mac, 'de knop', { computer: 'windows' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
  await zet(mac, { nummer: n, computer: 'elke' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], []]);
  assert.deepEqual((await wek(mac)).vrijgeven.map((v) => v.nummer), [n]);
  // Eén computer aanwijzen nadat ze het allemaal mochten, vraagt niets nieuws.
  await wek(mac, { vrij: String(n), sinds: (await wek(mac)).laatste });
  await zet(mac, { nummer: n, computer: 'windows' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(windows)).mag], [[], [n]]);
});

test('wees de gebruiker intussen een andere computer aan, dan geldt het ja uit het oude venster niet', async (t) => {
  for (const naar of ['windows', 'elke']) {
    const { mac, windows, linux, wek, zet } = await samen(t, { extra: ['windows', 'linux'], collega: true });
    const n = nummer(await zet(mac, { tekst: 'de knop', van: 'persoon', computer: 'linux' }));
    await wek(mac, { opgepakt: n });
    const { vrijgeven, laatste } = await wek(mac);
    assert.match(vrijgeven[0].tekst, /alleen voor computer linux/);
    await zet(windows, { nummer: n, computer: naar, van: 'persoon' });
    await wek(mac, { vrij: String(n), sinds: laatste });
    for (const wie of [mac, windows, linux]) assert.deepEqual((await wek(wie)).mag, [], naar);
    const straks = await wek(mac);
    assert.notEqual(straks.vrijgeven[0].tekst, vrijgeven[0].tekst, 'de tekst is anders, dus het venster komt terug');
    await wek(mac, { vrij: String(n), sinds: straks.laatste });
    assert.deepEqual((await wek(windows)).mag, [n]);
  }
});

test('een collega die iets bij de taak zet, haalt de aangewezen computer niet weg', async (t) => {
  const { mac, windows, h, lobby, zet, taak } = await samen(t, { eigenaar: sanne });
  const n = await taak(mac, 'de knop', { computer: 'mac' });
  await zet(sanne, { nummer: n, voortgang: 'nog een vraagje' });
  assert.match(await h.mis(windows, 'noteer', { lobby, soort: 'verdeling', van: 'ai', nummer: n, stand: 'bezig' }), /is voor je andere computer \(mac\)/);
  // Naar een ander: dan is het geen keuze van Ben meer.
  await zet(sanne, { nummer: n, wie: sanne.email });
  await zet(sanne, { nummer: n, wie: ben.email });
  await zet(windows, { nummer: n, stand: 'bezig' });
});

test('de aangewezen computer staat al een maand uit: wie de taak dan toch pakt, kan hem ook afmaken', async (t) => {
  const { mac, linux, h, lobby, klok, wek, zet, taak } = await samen(t, { extra: ['windows', 'linux'] });
  const n = await taak(mac, 'de knop', { computer: 'windows' });
  const zeg = () => h.goed(ben, 'noteer', { lobby, soort: 'afspraak', van: 'persoon', tekst: 'de knop blijft rond' });
  for (let dag = 0; dag < 31; dag += 1) {
    klok.verder(24 * 60 * MINUUT);
    await wek(mac);
    await wek(linux);
    // Halverwege zegt Ben nog iets, anders gaat de lobby na 30 stille dagen dicht.
    if (dag === 15) await zeg();
  }
  assert.deepEqual([(await wek(mac)).mag, (await wek(linux)).mag], [[], []], 'niemand begint er vanzelf aan');
  await zet(mac, { nummer: n, stand: 'bezig' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(linux)).mag], [[n], []]);
});

test('stopte de chat waar de gebruiker het laatst typte met de lobby, dan gaat het seintje naar de volgende', async (t) => {
  const { mac, windows, linux, wek, typt, taak, doet } = await samen(t, { extra: ['windows', 'linux'] });
  await typt(linux);
  await typt(mac);
  const n = await taak(mac, 'de knop', { computer: 'windows' });
  await wek(mac, { los: true });
  await doet(windows, n);
  assert.equal((await wek(linux)).af, true);
});

test('een computer kan niet "elke" heten', async (t) => {
  const { mac, h } = await samen(t, { extra: [] });
  assert.match(await h.goed(mac, 'computers', { doe: 'noem', naam: 'computer-1', nieuw: 'Elke' }), /heet nu elke-2/);
});

test('gaat de aangewezen computer weg, dan begint een andere er niet vanzelf aan', async (t) => {
  const { mac, linux, h, wek, taak } = await samen(t, { extra: ['windows', 'linux'] });
  const n = await taak(mac, 'het installatiebestand', { computer: 'windows' });
  await h.goed(mac, 'computers', { doe: 'weg', naam: 'windows' });
  assert.deepEqual([(await wek(mac)).mag, (await wek(linux)).mag], [[], []]);
  assert.deepEqual((await wek(mac)).vrijgeven.map((v) => v.nummer), [n]);
});

test('één computer: aanwijzen kan geen kwaad en verandert niets', async (t) => {
  const { mac, h, lobby, zet } = await samen(t, { extra: [] });
  const n = nummer(await zet(mac, { tekst: 'de knop' }));
  assert.match(await h.mis(mac, 'noteer', { lobby, soort: 'verdeling', nummer: n, computer: 'windows', van: 'ai' }), /geen computer die zo heet/);
  assert.match(await zet(mac, { nummer: n, stand: 'bezig' }), /Bijgewerkt/);
});

test('toestemming is nooit een aanname: dat staat in de regels, bij antwoord en bij het nieuws tussendoor', async (t) => {
  const { mac, h, lobby } = await samen(t);
  const { instructions } = (await h.mcp('initialize', {}, mac)).json.result;
  assert.match(instructions, /Verder geeft alleen een mens toestemming\./);
  const { tools } = (await h.mcp('tools/list', {}, mac)).json.result;
  assert.match(tools.find((x) => x.name === 'antwoord').description, /Vraagt iemand toestemming.*alleen je gebruiker geeft die/);
  assert.match(JSON.parse(await h.goed(mac, 'nieuws', { lobby, sessie: 's', vorm: 'tussendoor' })).uitleg, /toestemming nooit/);
});

test('een nieuwe naam geldt op alle computers, en dat zegt de hub erbij', async (t) => {
  const { mac, h } = await samen(t, { extra: ['windows'] });
  assert.match(await h.goed(mac, 'naam', { naam: 'Nieuw' }), /heet nu nieuw, .*Die naam geldt op al zijn computers: .*windows.*samen één persoon\./);
});
