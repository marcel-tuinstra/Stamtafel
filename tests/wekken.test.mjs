import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { nummer, persoon, project, startHub, tijdelijk } from './hulp.mjs';

const [ben, sanne, milan] = ['ben', 'sanne', 'milan'].map((naam) => persoon(naam));

// Ben is eigenaar en wacht in sessie "ben-1"; Sanne in "sanne-1". Milan heeft geen sessie die wakker mag worden.
async function opzet(t) {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(ben, { naam: 'proef', meepraten: [sanne, milan] });
  const wek = async (wie, sessie, extra = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie, ...extra }));
  await wek(ben, 'ben-1', { koppel: true });
  await wek(sanne, 'sanne-1', { koppel: true });
  const doe = (wie, tool, args) => h.goed(wie, tool, { lobby, ...args });
  const nieuws = (wie, sessie) => h.goed(wie, 'nieuws', { lobby, sessie });
  return {
    h, lobby, wek, doe, nieuws,
    wakker: async () => ({ ben: (await wek(ben, 'ben-1')).tot > 0, sanne: (await wek(sanne, 'sanne-1')).tot > 0 }),
    lees: async () => { await nieuws(ben, 'ben-1'); await nieuws(sanne, 'sanne-1'); },
  };
}
const NIEMAND = { ben: false, sanne: false };

test('een vraag wekt wie moet antwoorden, tot hij gelezen of beantwoord is', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  assert.deepEqual(await wakker(), NIEMAND);
  const n = nummer(await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email }));
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await doe(ben, 'antwoord', { nummer: n, tekst: 'zonder', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  assert.deepEqual(await wakker(), NIEMAND);
});

test('een vraag aan iedereen wekt alleen de eigenaar, of iedereen als de eigenaar hem stelt', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  await doe(milan, 'vraag', { tekst: 'welke kleur?', van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await doe(ben, 'vraag', { tekst: 'wie kan morgen?', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
});

test('nieuws dat niets vraagt en je werk niet raakt, wekt niet', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  await doe(milan, 'noteer', { soort: 'aanname', tekst: 'we ronden af', van: 'ai' });
  await doe(milan, 'noteer', { soort: 'verdeling', tekst: 'de knop', van: 'ai' });
  await doe(milan, 'noteer', { soort: 'afspraak', tekst: 'blauw', van: 'persoon' });
  await doe(ben, 'besluit', { tekst: 'we gaan door', van: 'persoon' });
  assert.deepEqual(await wakker(), NIEMAND);
  // Met werk in de lobby raakt een besluit of afspraak je wel, ook als dat werk klaar is.
  await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'ai', stand: 'klaar' });
  await lees();
  await doe(ben, 'besluit', { tekst: 'toch groen', van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
});

test('nieuw werk wekt wie het doet, en de eigenaar hoort elke taak die klaar is, ook als er nog werk loopt', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'persoon', wie: sanne.email }));
  const m = nummer(await doe(milan, 'noteer', { soort: 'verdeling', tekst: 'de knop', van: 'ai' }));
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'klaar', van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await doe(milan, 'noteer', { soort: 'verdeling', nummer: m, stand: 'klaar', van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
});

test('alleen het klaar worden zelf wekt de eigenaar, niet elke wijziging', async (t) => {
  const { doe, wakker, lees } = await opzet(t);
  // Ben heeft zelf ook werk lopen, en dat blijft zo.
  await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'de api', van: 'persoon', stand: 'bezig' });
  const n = nummer(await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'ai' }));
  const taak = (velden) => doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, van: 'ai', ...velden });
  const stil = async (velden) => { await taak(velden); assert.deepEqual(await wakker(), NIEMAND, JSON.stringify(velden)); };
  await stil({ stand: 'bezig', voortgang: 'De kop staat er, nu de knoppen.' });
  await stil({ voortgang: '[klaar] zegt iemand in de tekst' });
  await stil({ tekst: '[klaar] het scherm' });
  await taak({ stand: 'klaar', voortgang: 'Af en getest.' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await stil({ voortgang: 'Nog een tikfout weggehaald.' });
  await stil({ tekst: 'het scherm met knoppen' });
  // Gaat hij weer open voordat Ben keek, dan is er niets klaar.
  await stil({ stand: 'bezig' });
  await taak({ stand: 'klaar', tekst: 'het scherm, nu echt' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await taak({ stand: 'bezig' });
  assert.deepEqual(await wakker(), NIEMAND);
});

test('voortgang staat in het dossier en het nieuws, met wie en hoe lang geleden', async (t) => {
  const { h, doe, lees, nieuws, wakker } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'persoon', wie: sanne.email }));
  await lees();
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai', voortgang: 'De kop staat er, nu de knoppen.' });
  assert.deepEqual(await wakker(), NIEMAND);
  assert.match(await nieuws(ben, 'ben-1'), /verdeling #\d+ van sanne@voorbeeld\.nl \(ai\), voor sanne@voorbeeld\.nl: \[bezig\] het scherm \| voortgang: De kop staat er/);
  h.klok.verder(12 * 60_000);
  for (const extra of [{}, { wat: 'alles' }, { nummer: n }]) {
    assert.match(await doe(ben, 'lees', extra), /het scherm\n\| {3}voortgang \(ai, sanne@voorbeeld\.nl\), 12 minuten geleden: De kop staat er, nu de knoppen\./);
  }
  assert.match(await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, van: 'ai', voortgang: 'De kop staat er, nu de knoppen.' }), /Niets veranderd/);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, van: 'ai', voortgang: 'Klaar op de knoppen na.' });
  assert.doesNotMatch(await doe(ben, 'lees', {}), /De kop staat er/);
  assert.match(await h.mis(sanne, 'noteer', { soort: 'aanname', tekst: 'x', van: 'ai', voortgang: 'y' }), /voortgang/);
});

test('precies één sessie per computer en lobby', async (t) => {
  const { h, lobby, wek, doe } = await opzet(t);
  const niets = async (wie, sessie) => {
    const { laatste, binnen, ...rest } = await wek(wie, sessie);
    assert.deepEqual(rest, { hoort: false, tot: 0, van: [], werk: false, telt: true });
  };
  await niets(ben, 'ben-2');
  // Koppelen in een andere sessie neemt het over.
  assert.equal((await wek(ben, 'ben-2', { koppel: true })).hoort, true);
  await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email });
  await niets(ben, 'ben-1');
  assert.deepEqual((await wek(ben, 'ben-2')).van, [sanne.email]);
  // Wie er niet bij hoort, kan zich ook niet melden.
  assert.match((await h.mis(persoon('eva'), 'nieuws', { vorm: 'wek', sessie: 'x', lobby })), /geen toegang/);
  // Weg uit de lobby of een gesloten lobby: niets meer.
  await doe(ben, 'nodig_uit', { wie: sanne.email, rol: 'geen' });
  assert.match(await h.mis(sanne, 'nieuws', { lobby, vorm: 'wek', sessie: 'sanne-1' }), /geen toegang/);
  await doe(ben, 'sluit', {});
  assert.equal((await wek(ben, 'ben-2')).hoort, false);
});

// Ben zit in drie chats: "ben-1", "ben-2" en "ben-3".
async function drieChats(t) {
  const o = await opzet(t);
  const ander = await o.h.lobby(ben, { naam: 'schaak', meepraten: [milan] });
  const bij = async (lobby, sessie, extra = {}) => JSON.parse(await o.h.goed(ben, 'nieuws', { lobby, vorm: 'wek', sessie, ...extra }));
  for (const sessie of ['ben-2', 'ben-3']) await bij(o.lobby, sessie, { koppel: true });
  const vraag = (tekst = 'met btw?') => o.doe(sanne, 'vraag', { tekst, van: 'persoon', voor: ben.email });
  return { ...o, ander, bij, vraag };
}

test('kiest een chat een andere lobby, dan neemt een chat die er nog bij hoort het over', async (t) => {
  const { lobby, ander, bij, vraag } = await drieChats(t);
  await vraag('kwam binnen terwijl chat 3 er nog bij hoorde');
  assert.equal((await bij(lobby, 'ben-1')).hoort, false);
  await bij(ander, 'ben-3', { koppel: true });
  const uit = await bij(lobby, 'ben-1');
  assert.deepEqual([uit.hoort, uit.tot > 0, uit.van], [true, true, [sanne.email]]);
  // Nog steeds precies één, en elke chat bij zijn eigen lobby.
  assert.equal((await bij(lobby, 'ben-2')).hoort, false);
  assert.deepEqual([(await bij(ander, 'ben-3')).hoort, (await bij(ander, 'ben-3')).tot], [true, 0]);
});

test('stopt een chat, dan neemt een andere het over, ook met een vraag van later', async (t) => {
  const { lobby, bij, vraag, nieuws } = await drieChats(t);
  // Een chat die er niet over gaat, haalt een ander niet weg.
  await bij(lobby, 'ben-2', { los: true });
  assert.equal((await bij(lobby, 'ben-1')).hoort, false);
  await bij(lobby, 'ben-3', { los: true });
  await vraag();
  assert.equal((await bij(lobby, 'nooit-gekoppeld')).hoort, false);
  assert.ok((await bij(lobby, 'ben-1')).tot > 0);
  assert.match(await nieuws(ben, 'ben-1'), /met btw\?/);
  assert.equal((await bij(lobby, 'ben-1')).tot, 0);
});

// Beide chats kijken elke 30 seconden, zo lang als gevraagd.
async function kijken(h, minuten, ...chats) {
  for (let i = 0; i < minuten * 2; i += 1) {
    h.klok.verder(30_000);
    for (const chat of chats) await chat();
  }
}

test('een chat die wegvalt zonder iets te zeggen: na twee minuten neemt een andere het over', async (t) => {
  const { h, lobby, bij, vraag } = await drieChats(t);
  const [een, drie] = [() => bij(lobby, 'ben-1'), () => bij(lobby, 'ben-3')];
  await vraag();
  await kijken(h, 10, een, drie);
  assert.deepEqual([(await een()).hoort, (await drie()).hoort], [false, true], 'die leeft nog');
  await kijken(h, 1.5, een);
  assert.equal((await een()).hoort, false);
  await kijken(h, 0.5, een);
  assert.ok((await een()).tot > 0);
  assert.equal((await drie()).hoort, false);
});

test('sliepen ze allebei, dan houdt de chat zijn plek', async (t) => {
  const { h, lobby, bij } = await drieChats(t);
  const [een, drie] = [() => bij(lobby, 'ben-1'), () => bij(lobby, 'ben-3')];
  await kijken(h, 3, een, drie);
  h.klok.verder(8 * 60 * 60_000);
  assert.equal((await een()).hoort, false);
  assert.equal((await drie()).hoort, true);
  await kijken(h, 3, een, drie);
  assert.equal((await een()).hoort, false);
});

test('een chat die niet wakker kan worden, neemt niets over', async (t) => {
  const { lobby, bij, vraag } = await drieChats(t);
  await bij(lobby, 'ben-3', { los: true });
  await vraag();
  assert.equal((await bij(lobby, 'ben-1', { kan: false })).hoort, false);
  assert.ok((await bij(lobby, 'ben-2')).tot > 0);
});

test('wat de vorige chat al verwerkte, wekt de volgende niet; een open vraag wel', async (t) => {
  const { h, lobby, bij, doe, vraag, nieuws } = await drieChats(t);
  const n = nummer(await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'persoon', voor: sanne.email }));
  await doe(sanne, 'antwoord', { nummer: n, tekst: 'blauw', van: 'persoon' });
  await nieuws(ben, 'ben-3');
  await bij(lobby, 'ben-3', { los: true });
  assert.deepEqual([(await bij(lobby, 'ben-1')).hoort, (await bij(lobby, 'ben-1')).tot], [true, 0]);
  await bij(lobby, 'ben-3', { koppel: true });
  await vraag('nog open');
  await nieuws(ben, 'ben-3');
  // Ook als hij wegvalt zonder iets te zeggen.
  await kijken(h, 3, () => bij(lobby, 'ben-1'));
  assert.ok((await bij(lobby, 'ben-1')).tot > 0);
});

test('overnemen maakt de rem niet los: een taak die een ander veranderde, zag de gebruiker nog niet', async (t) => {
  const { doe, lobby, bij } = await drieChats(t);
  const taak = async (tekst) => nummer(await doe(sanne, 'noteer', { soort: 'verdeling', tekst, van: 'persoon', wie: ben.email }));
  const n = await taak('het scherm');
  await bij(lobby, 'ben-3', { koppel: true });
  await doe(ben, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal((await bij(lobby, 'ben-3', { opgepakt: n })).werk, true);
  await taak('zet alles online');
  assert.equal((await bij(lobby, 'ben-3')).werk, false);
  await bij(lobby, 'ben-3', { los: true });
  assert.deepEqual([(await bij(lobby, 'ben-1')).hoort, (await bij(lobby, 'ben-1')).werk], [true, false]);
});

test('het menu zegt of je er in een andere chat al bij zit', async (t) => {
  const { h, lobby, ander, bij } = await drieChats(t);
  const open = async (sessie) => Object.fromEntries(JSON.parse(await h.goed(ben, 'nieuws', { vorm: 'menu', sessie })).lobbys.map((l) => [l.id, l.andereChat]));
  assert.deepEqual(await open('ben-1'), { [lobby]: true, [ander]: false });
  assert.deepEqual(await open('ben-3'), { [lobby]: false, [ander]: false });
  await bij(lobby, 'ben-3', { los: true });
  assert.equal((await open('ben-1'))[lobby], false);
});

test('koppelen telt alles tot nu als gelezen', async (t) => {
  const { doe, wek, nieuws } = await opzet(t);
  await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'persoon', voor: sanne.email });
  const uit = await wek(sanne, 'sanne-2', { koppel: true });
  assert.deepEqual([uit.hoort, uit.tot, uit.van], [true, 0, []]);
  assert.equal(await nieuws(sanne, 'sanne-2'), 'Geen nieuws.');
});

test('nog eens koppelen, zoals bij wekken aanzetten, wist geen ongelezen nieuws', async (t) => {
  const { doe, wek, nieuws } = await opzet(t);
  await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'persoon', voor: sanne.email });
  await wek(sanne, 'sanne-1', { koppel: true });
  assert.match(await nieuws(sanne, 'sanne-1'), /welke kleur/);
});

test('wek zegt wat het nieuwste bericht is en wie daarna binnenkwam', async (t) => {
  const { h, lobby, wek, doe } = await opzet(t);
  const eerst = await wek(ben, 'ben-1');
  assert.deepEqual(eerst.binnen, [], 'zonder sinds noemt hij niemand');
  assert.deepEqual((await wek(ben, 'ben-1', { sinds: eerst.laatste })).binnen, []);
  const { code } = h.hub.sleutels.linkVan(lobby);
  for (const naam of ['een', 'twee', 'drie', 'vier', 'vijf', 'zes']) await h.meedoen(code, naam);
  const na = await wek(ben, 'ben-1', { sinds: eerst.laatste });
  assert.equal(na.laatste, eerst.laatste + 6);
  assert.deepEqual(na.binnen, ['een', 'twee', 'drie', 'vier', 'vijf']);
  // Zichzelf meldt hij niet, en een gewoon bericht is niemand die binnenkomt.
  assert.deepEqual((await wek(sanne, 'sanne-1', { sinds: 0 })).binnen.includes(sanne.email), false);
  await doe(ben, 'vraag', { tekst: 'wie begint?', van: 'persoon' });
  assert.deepEqual((await wek(ben, 'ben-1', { sinds: na.laatste })).binnen, []);
  // Het nummer is dat van lees met vanaf.
  assert.match(await doe(ben, 'lees', { vanaf: na.laatste }), /wie begint\?/);
});

test('wie instapt, wordt niet wakker van wat al in het dossier stond', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(ben, { naam: 'proef', uitgenodigd: [sanne] });
  await h.goed(ben, 'vraag', { lobby, tekst: 'welke kleur?', van: 'persoon', voor: sanne.email });
  await h.goed(sanne, 'join', { lobby });
  const uit = JSON.parse(await h.goed(sanne, 'nieuws', { vorm: 'wek', sessie: 'sanne-1', lobby, koppel: true }));
  assert.deepEqual([uit.hoort, uit.tot, uit.van, uit.werk], [true, 0, [], false]);
});

test('wat vervalt wekt ook, en een vraag voor wie er nog niet is wekt de eigenaar', async (t) => {
  const { h, doe, wakker, lees } = await opzet(t);
  const n = nummer(await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'ai' }));
  const a = nummer(await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'blauw', van: 'persoon' }));
  await lees();
  await doe(ben, 'noteer', { soort: 'afspraak', nummer: a, vervallen: true, van: 'persoon' });
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  await lees();
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, vervallen: true, van: 'ai' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
  await lees();
  await h.kennen(ben, persoon('eva'));
  await doe(ben, 'nodig_uit', { wie: 'eva@voorbeeld.nl' });
  await doe(milan, 'vraag', { tekst: 'welke kleur?', van: 'ai', voor: 'eva@voorbeeld.nl' });
  assert.deepEqual(await wakker(), { ben: true, sanne: false });
});

test('een antwoord dat een aanname is, wekt de vrager maar sluit de vraag niet', async (t) => {
  const { doe, wakker } = await opzet(t);
  const n = nummer(await doe(sanne, 'vraag', { tekst: 'met btw?', van: 'persoon', voor: ben.email }));
  assert.match(await doe(ben, 'antwoord', { nummer: n, tekst: 'zonder', van: 'ai', aanname: true }), /open tot een mens kiest/);
  assert.deepEqual(await wakker(), { ben: false, sanne: true });
  const dossier = await doe(sanne, 'lees', {});
  assert.match(dossier, /Open vragen[\s\S]*met btw\?[\s\S]*Aanname: zonder/);
  await doe(ben, 'besluit', { tekst: 'zonder', van: 'persoon', vraag: n });
  assert.doesNotMatch(await doe(sanne, 'lees', {}), /Open vragen/);
});

// Wat de mod doet in een beurt van de gebruiker: melden welke taak hij oppakte, en dat hij iets typte.
async function metWerk(t) {
  const o = await opzet(t);
  const werk = async (extra) => (await o.wek(sanne, 'sanne-1', extra)).werk;
  const pak = (n) => werk({ opgepakt: n });
  const typ = async () => { await werk({ mens: true }); await o.nieuws(sanne, 'sanne-1'); };
  const taak = async (wie, tekst, extra) => nummer(await o.doe(wie, 'noteer', { soort: 'verdeling', tekst, van: 'persoon', ...extra }));
  return { ...o, werk, pak, typ, taak };
}

test('gewekt mag je AI alleen verder met werk dat je zelf oppakte', async (t) => {
  const { doe, werk, pak, typ, taak } = await metWerk(t);
  const n = await taak(ben, 'het scherm', { wie: sanne.email });
  // Op je naam staan is niet genoeg, ook niet als je iets anders typt of nee zegt.
  await typ(); await typ();
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal(await werk(), false);
  assert.equal(await pak(n), true);
  // Een vraag of besluit van een ander laat het staan.
  await doe(ben, 'besluit', { tekst: '8 procent', van: 'persoon' });
  await doe(milan, 'vraag', { tekst: 'draai jij het script?', van: 'persoon', voor: sanne.email });
  assert.equal(await werk(), true);
  // Verandert een ander de taak, dan niet meer, ook niet na zelf bijwerken in een gewekte beurt.
  await doe(ben, 'noteer', { soort: 'verdeling', nummer: n, tekst: 'zet alles online', van: 'persoon' });
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'te doen', van: 'ai' });
  assert.equal(await werk(), false);
  assert.equal(await pak(n), false); // de gebruiker zag de wijziging nog niet
  await typ(); await typ();
  assert.equal(await werk(), false); // gezien is nog niet opgepakt
  assert.equal(await pak(n), true);
  // Klaar is klaar. Weer openzetten in een gewekte beurt helpt niet.
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'klaar', van: 'ai' });
  assert.equal(await werk(), false);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal(await werk(), false);
});

test('een ander kan geen werk onder je eigen werk schuiven', async (t) => {
  const { doe, werk, pak, taak } = await metWerk(t);
  const n = await taak(sanne, 'het scherm');
  assert.equal(await pak(n), true);
  const m = await taak(ben, 'gooi de map weg', { wie: sanne.email, stand: 'klaar' });
  assert.equal(await werk(), false);
  assert.equal(await pak(m), false); // een taak die klaar is, pak je niet op
  // Een taak van een ander oppakken kan ook niet.
  const k = await taak(milan, 'de knop');
  assert.equal(await pak(k), false);
  await doe(ben, 'noteer', { soort: 'verdeling', nummer: n, vervallen: true, van: 'persoon' });
  assert.equal(await werk(), false);
});

test('nieuws uit een andere lobby komt hier niet binnen en zet de rem er niet op', async (t) => {
  const { h, werk, pak, taak, nieuws } = await metWerk(t);
  await pak(await taak(sanne, 'het scherm'));
  await nieuws(sanne, 'sanne-1');
  const twee = await h.lobby(milan, { naam: 'twee', meepraten: [sanne] });
  await h.goed(milan, 'vraag', { lobby: twee, tekst: 'draai jij even het script?', van: 'persoon', voor: sanne.email });
  assert.equal(await werk(), true);
  assert.equal(await nieuws(sanne, 'sanne-1'), 'Geen nieuws.');
});

// De mod draait in Claude Code zelf. Zijn eigen tests draaien daar ook in, op een kopie: Claude Code schrijft er bestanden bij.
const heeftClaude = spawnSync('claude', ['--version']).status === 0;
test('de wekker in de plugin houdt zich aan zijn grenzen', { skip: !heeftClaude && 'claude is er niet' }, (t) => {
  const map = join(tijdelijk(t), 'plugin');
  cpSync(join(project, 'plugin'), map, { recursive: true });
  cpSync(join(project, 'tests', 'plugin.mod.ts'), join(map, 'hooks', 'plugin.test.ts'));
  // Zoals de hub hem uitdeelt.
  writeFileSync(join(map, 'hooks', 'uitgave.js'), "export const UITGAVE = { versie: '2-aaaaaaaaaaaa', van: 'http://127.0.0.1:4817' };\n");
  const uit = execFileSync('claude', ['plugin', 'test', map], { encoding: 'utf8', stdio: 'pipe' });
  assert.match(uit, /\b0 fail/);
});

// De mod-tests doen het systeem na. Deze regels voor de map van beelden draaien hier echt.
test('de shellregels voor beelden werken op deze computer', { skip: process.platform === 'win32' }, (t) => {
  const bron = readFileSync(join(project, 'plugin', 'hooks', 'beelden.js'), 'utf8');
  const [map, plak, slot] = [...bron.matchAll(/'\/bin\/sh', '-c', '([^']*)'/g)].map((m) => m[1]);
  const stam = join(tijdelijk(t), 'stam tafel');
  const lobby = join(stam, 'abcd2345');
  const sh = (regel, args, cwd) => execFileSync('/bin/sh', ['-c', regel, ...args], { cwd });
  sh(map, [lobby, stam]);
  sh(map, [lobby, stam]);
  assert.deepEqual([stam, lobby].map((pad) => statSync(pad).mode & 0o777), [0o700, 0o700]);
  writeFileSync(join(lobby, 'B1.deel0'), 'abc');
  writeFileSync(join(lobby, 'B1.deel1'), 'def');
  sh(plak, ['B1', 'B1.deel0', 'B1.deel1'], lobby);
  assert.equal(readFileSync(join(lobby, 'B1'), 'utf8'), 'abcdef');
  sh(slot, [join(lobby, 'B1.deel0')]);
  assert.deepEqual(['B1', 'B1.deel0'].map((naam) => statSync(join(lobby, naam)).mode & 0o777), [0o600, 0o600]);
});

