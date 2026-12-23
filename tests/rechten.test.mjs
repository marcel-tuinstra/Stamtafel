import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GEEN_TOEGANG, nummer, persoon, sectie, startHub } from './hulp.mjs';

const [sanne, ben, milan, noor, eva] = ['sanne', 'ben', 'milan', 'noor', 'eva'].map((n) => persoon(n));
const KIJKT = 'Fout: Je kijkt mee in deze lobby. Alleen wie meepraat, kan dit.';
const EIGENAAR = 'Fout: Alleen de eigenaar van de lobby kan dit.';
const GEHEIM = 'Geheim doel 4471';

async function opzet(t) {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { doel: GEHEIM, meepraten: [ben], meekijken: [milan], uitgenodigd: [noor] });
  return { h, lobby };
}

const aanroepen = (lobby) => [
  ['join', { lobby }],
  ['lees', { lobby }],
  ['lees', { lobby, nummer: 1 }],
  ['lees', { lobby, vanaf: 1 }],
  ['lees', { lobby, wat: 'alles' }],
  ['vraag', { lobby, tekst: 'x', van: 'ai' }],
  ['antwoord', { lobby, nummer: 1, tekst: 'x', van: 'ai' }],
  ['noteer', { lobby, soort: 'verdeling', tekst: 'x', van: 'ai' }],
  ['besluit', { lobby, tekst: 'x', reden: 'y', van: 'persoon' }],
  ['nodig_uit', { lobby, email: 'eva@voorbeeld.nl' }],
  ['sluit', { lobby }],
];

test('niet uitgenodigd: dezelfde melding als een lobby die niet bestaat', async (t) => {
  const { h, lobby } = await opzet(t);
  for (const doel of [lobby, 'VER-12', 'bestaat-niet']) {
    for (const [tool, args] of aanroepen(doel)) {
      assert.equal(await h.mis(eva, tool, args), GEEN_TOEGANG, `${tool} ${doel}`);
    }
  }
  const nieuws = await h.goed(eva, 'nieuws', {});
  assert.equal(nieuws, 'Geen nieuws.');
  assert.match(await h.goed(sanne, 'lees', { lobby }), new RegExp(GEHEIM));
});

test('een lobby met dezelfde naam starten verraadt niets', async (t) => {
  const { h } = await opzet(t);
  const eigen = await h.lobby(eva, { naam: 'VER-12', doel: 'iets anders' });
  const dossier = await h.goed(eva, 'lees', { lobby: 'ver-12' });
  assert.ok(dossier.includes(eigen) && !dossier.includes(GEHEIM), dossier);
});

test('uitgenodigd: alleen naam en eigenaar tot join', async (t) => {
  const { h, lobby } = await opzet(t);
  const nogNiet = 'Fout: Je bent uitgenodigd, maar doet nog niet mee. Gebruik eerst join.';
  for (const [tool, args] of aanroepen(lobby).filter(([tool]) => ['lees', 'vraag', 'antwoord', 'noteer'].includes(tool))) {
    assert.equal(await h.mis(noor, tool, args), nogNiet, tool);
  }
  for (const [tool, args] of aanroepen(lobby).filter(([tool]) => ['besluit', 'nodig_uit', 'sluit'].includes(tool))) {
    await h.mis(noor, tool, args);
  }
  const nieuws = await h.goed(noor, 'nieuws', {});
  assert.ok(nieuws.includes(`Uitnodiging: "VER-12" (${lobby}) van sanne@voorbeeld.nl (meepraten). Meedoen kan met join.`), nieuws);
  assert.ok(!nieuws.includes(GEHEIM));
  assert.ok((await h.goed(noor, 'join', { lobby })).includes(GEHEIM));
});

test('werk en vragen kunnen al naar wie is uitgenodigd, maar die ziet ze pas na join', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { uitgenodigd: [ben] });
  const taak = nummer(await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: 'de API', wie: ben.email, van: 'persoon' }));
  await h.goed(sanne, 'vraag', { lobby, tekst: 'welk formaat?', voor: ben.email, van: 'persoon' });
  assert.doesNotMatch(await h.goed(ben, 'nieuws', { sessie: 's1' }), /de API|welk formaat/);
  const eerst = await h.goed(sanne, 'lees', { lobby });
  assert.match(eerst, /ben@voorbeeld\.nl \(uitgenodigd\) \[te doen\]: de API/);
  assert.match(eerst, /voor ben@voorbeeld\.nl \(uitgenodigd\): welk formaat\?/);
  const dossier = await h.goed(ben, 'join', { lobby });
  assert.match(dossier, new RegExp(`#${taak} .*ben@voorbeeld\\.nl \\[te doen\\]: de API`));
  assert.match(dossier, /voor ben@voorbeeld\.nl: welk formaat\?/);
  assert.equal(await h.mis(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: 'x', wie: 'vreemd@voorbeeld.nl', van: 'persoon' }),
    'Fout: vreemd@voorbeeld.nl doet niet mee in deze lobby.');
});

test('komt iemand niet, dan sluit het antwoord van de eigenaar de vraag', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { meepraten: [milan], uitgenodigd: [ben] });
  const vraag = nummer(await h.goed(milan, 'vraag', { lobby, tekst: 'welk formaat?', voor: ben.email, van: 'ai' }));
  assert.match(await h.goed(milan, 'antwoord', { lobby, nummer: vraag, tekst: 'gok', van: 'ai' }), /blijft open/);
  assert.doesNotMatch(await h.goed(sanne, 'antwoord', { lobby, nummer: vraag, tekst: 'ISO', van: 'persoon' }), /blijft open/);
  assert.doesNotMatch(await h.goed(milan, 'lees', { lobby }), /Open vragen/);
});

test('haakt iemand af, dan zie je welk werk en welke vragen blijven liggen', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { meepraten: [ben, milan] });
  const taak = (tekst, meer = {}) => h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst, wie: ben.email, van: 'persoon', ...meer }).then(nummer);
  const [open, klaar] = [await taak('de API'), await taak('het ontwerp', { stand: 'klaar' })];
  const vraag = nummer(await h.goed(milan, 'vraag', { lobby, tekst: 'welk formaat?', voor: ben.email, van: 'ai' }));
  const blijft = `Dit werk staat nog op die naam: #${open}. Vraag je gebruiker wie het overneemt en zet dat erin met noteer (nummer en wie).\nDeze vragen wachten nog op die persoon: #${vraag}. Jij kunt ze nu beantwoorden.`;
  assert.equal(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email, rol: 'meekijken' }), `Rol van ${ben.email}: meekijken.\n${blijft}`);
  assert.match(await h.goed(milan, 'lees', { lobby }), /ben@voorbeeld\.nl \(kijkt alleen mee\) \[te doen\]: de API/);
  assert.equal(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email, rol: 'geen' }), `${ben.email} heeft geen toegang meer.\n${blijft}`);
  const dossier = await h.goed(milan, 'lees', { lobby, wat: 'alles' });
  assert.match(dossier, /ben@voorbeeld\.nl \(doet niet mee\) \[te doen\]: de API/);
  assert.match(dossier, /voor ben@voorbeeld\.nl \(doet niet mee\): welk formaat\?/);
  assert.match(dossier, /ben@voorbeeld\.nl \[klaar\]: het ontwerp/);
  assert.match(await h.goed(milan, 'lees', { lobby, nummer: open }), /\(doet niet mee\)/);
  await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', nummer: open, wie: milan.email, van: 'persoon' });
  await h.goed(sanne, 'antwoord', { lobby, nummer: vraag, tekst: 'ISO', van: 'persoon' });
  assert.match(await h.goed(milan, 'nieuws', { sessie: 'm1' }), new RegExp(`Jouw werk: #${open} `));
  assert.doesNotMatch(await h.goed(milan, 'lees', { lobby }), /doet niet mee/);
});

test('wie later wordt uitgenodigd zonder werk: de eigenaar hoort dat', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne);
  const tip = /\nEr staat nog geen werk op die naam\./;
  assert.match(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email }), tip);
  await h.goed(sanne, 'noteer', { lobby, soort: 'verdeling', tekst: 'de API', wie: ben.email, van: 'persoon' });
  assert.doesNotMatch(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email }), tip);
  assert.doesNotMatch(await h.goed(sanne, 'nodig_uit', { lobby, email: milan.email, rol: 'meekijken' }), tip);
});

test('meekijken leest alleen', async (t) => {
  const { h, lobby } = await opzet(t);
  assert.ok((await h.goed(milan, 'lees', { lobby })).includes(GEHEIM));
  for (const [tool, args] of aanroepen(lobby).filter(([tool]) => ['vraag', 'antwoord', 'noteer'].includes(tool))) {
    assert.equal(await h.mis(milan, tool, args), KIJKT, tool);
  }
  assert.equal(await h.mis(milan, 'noteer', { lobby, soort: 'aanname', tekst: 'x', van: 'ai' }), KIJKT);
  for (const [tool, args] of aanroepen(lobby).filter(([tool]) => ['besluit', 'nodig_uit', 'sluit'].includes(tool))) {
    await h.mis(milan, tool, args);
  }
});

test('alleen de eigenaar: doel, besluit, uitnodigen en sluiten', async (t) => {
  const { h, lobby } = await opzet(t);
  const pogingen = [
    ['noteer', { lobby, soort: 'doel', tekst: 'gekaapt', van: 'persoon' }],
    ['besluit', { lobby, tekst: 'x', reden: 'y', van: 'persoon' }],
    ['nodig_uit', { lobby, email: 'eva@voorbeeld.nl' }],
    ['nodig_uit', { lobby, email: 'milan@voorbeeld.nl', rol: 'geen' }],
    ['sluit', { lobby }],
  ];
  for (const [tool, args] of pogingen) assert.equal(await h.mis(ben, tool, args), EIGENAAR, tool);
  const dossier = await h.goed(milan, 'lees', { lobby });
  assert.ok(dossier.includes(GEHEIM) && !dossier.includes('gekaapt'));
  assert.equal(await h.mis(eva, 'lees', { lobby }), GEEN_TOEGANG);
});

test('rol verlagen en toegang intrekken werken meteen', async (t) => {
  const { h, lobby } = await opzet(t);
  await h.goed(ben, 'nieuws', { sessie: 's' });
  assert.equal(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email, rol: 'meekijken' }), `Rol van ${ben.email}: meekijken.`);
  assert.equal(await h.mis(ben, 'vraag', { lobby, tekst: 'x', van: 'ai' }), KIJKT);
  assert.equal(await h.goed(sanne, 'nodig_uit', { lobby, email: ben.email, rol: 'geen' }), `${ben.email} heeft geen toegang meer.`);
  for (const [tool, args] of aanroepen(lobby)) assert.equal(await h.mis(ben, tool, args), GEEN_TOEGANG, tool);
  await h.goed(sanne, 'vraag', { lobby, tekst: 'na het intrekken 8812', van: 'persoon' });
  assert.doesNotMatch(await h.goed(ben, 'nieuws', { sessie: 's' }), /8812|VER-12/);
  assert.doesNotMatch(await h.goed(ben, 'nieuws', { sessie: 'nieuw' }), /8812|VER-12/);
});

test('een regel van een ander wijzigen mag niet', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { meepraten: [ben, milan] });
  const noteer = (wie, args) => h.goed(wie, 'noteer', { lobby, ...args });
  const afspraak = nummer(await noteer(ben, { soort: 'afspraak', tekst: 'blauwe knop', van: 'persoon' }));
  const werk = nummer(await noteer(ben, { soort: 'verdeling', tekst: 'de API', van: 'persoon' }));
  const aanname = nummer(await noteer(ben, { soort: 'aanname', tekst: 'tot 24 uur', van: 'ai' }));
  const vanBen = `Fout: Deze regel is van ben@voorbeeld.nl. Alleen die persoon of de eigenaar kan hem wijzigen.`;

  for (const [soort, n] of [['afspraak', afspraak], ['verdeling', werk], ['aanname', aanname]]) {
    for (const wijziging of [{ tekst: 'gekaapt', van: 'persoon' }, { vervallen: true, van: 'persoon' }]) {
      assert.equal(await h.mis(milan, 'noteer', { lobby, soort, nummer: n, ...wijziging }), vanBen, `${soort} ${n}`);
    }
  }
  let dossier = await h.goed(sanne, 'lees', { lobby });
  assert.ok(!dossier.includes('gekaapt') && dossier.includes('blauwe knop') && dossier.includes('tot 24 uur'));

  await noteer(sanne, { soort: 'afspraak', nummer: afspraak, tekst: 'groene knop', van: 'persoon' });
  await noteer(sanne, { soort: 'verdeling', nummer: werk, wie: milan.email, van: 'persoon' });
  await noteer(milan, { soort: 'verdeling', nummer: werk, stand: 'bezig', van: 'ai' });
  await noteer(ben, { soort: 'verdeling', nummer: werk, stand: 'klaar', van: 'ai' });
  dossier = await h.goed(sanne, 'lees', { lobby, wat: 'alles' });
  assert.match(sectie(dossier, 'Afspraken'), /groene knop/);
  assert.match(sectie(dossier, 'Verdeling'), /milan@voorbeeld\.nl \[klaar\]: de API/);
});

test('een gesloten lobby kun je alleen lezen', async (t) => {
  const { h, lobby } = await opzet(t);
  const n = nummer(await h.goed(sanne, 'vraag', { lobby, tekst: 'open?', van: 'persoon' }));
  assert.equal(await h.goed(sanne, 'sluit', { lobby }), 'Lobby "VER-12" is gesloten.');
  const pogingen = aanroepen(lobby).filter(([tool]) => ['vraag', 'antwoord', 'noteer', 'besluit'].includes(tool));
  for (const [tool, args] of pogingen) {
    const bij = tool === 'antwoord' ? { ...args, nummer: n } : args;
    assert.equal(await h.mis(sanne, tool, bij), 'Fout: Deze lobby is gesloten.', tool);
  }
  assert.ok((await h.goed(ben, 'lees', { lobby })).includes('open?'));
  assert.equal(await h.mis(eva, 'lees', { lobby }), GEEN_TOEGANG);
});

test('uitnodigen: niet buiten het domein, niet jezelf, en bij een fout wordt niets bewaard', async (t) => {
  const { h, lobby } = await opzet(t);
  assert.equal(await h.mis(sanne, 'nodig_uit', { lobby, email: 'eva@elders.test' }), 'Fout: Dit e-maildomein mag niet in deze hub.');
  assert.equal(await h.mis(sanne, 'nodig_uit', { lobby, email: sanne.email, rol: 'meekijken' }), 'Fout: Je bent zelf de eigenaar.');
  await h.mis(sanne, 'start', { naam: 'Twee', doel: 'x', van: 'persoon', uitnodigen: [{ email: ben.email }, { email: 'eva@elders.test' }] });
  assert.equal((await h.status()).lobbysOpen, 1);
  assert.doesNotMatch(await h.goed(ben, 'nieuws', { sessie: 'x' }), /Twee/);
  await h.goed(sanne, 'vraag', { tekst: 'nog steeds eigenaar', van: 'persoon' });
});
