// Codex zonder lobby-plugin, met alleen het adres van de hub, als tweede computer van dezelfde persoon. Wat als keuze van de gebruiker telt, vraagt de hub de mens zelf, in een venster.
// Hier speelt de test het programma: hij krijgt het venster en antwoordt zoals Codex dat doet.
import assert from 'node:assert/strict';
import http from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openOpslag } from '../src/opslag.mjs';
import { maakKlok, nummer, persoon, sectie, startHub, tijdelijk } from './hulp.mjs';

const [ben, sanne] = ['ben', 'sanne'].map((n) => persoon(n));
const CODEX = { protocolVersion: '2025-06-18', capabilities: { elicitation: { form: {}, url: {} } }, clientInfo: { name: 'codex-mcp-client', version: '0.180.0' } };
const KAAL = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'codex-mcp-client', version: '0.180.0' } };
const NIET = /Niet bevestigd door je gebruiker/;

// Stuurt een tools/call en laat het venster afhandelen. `keuze` krijgt de tekst van het venster en geeft het antwoord
// van het programma terug, of null om niets te sturen.
function metVenster(h, wie, naam, args, keuze, { antwoordAls = wie, accept = 'application/json, text/event-stream' } = {}) {
  return new Promise((ok, mis) => {
    const uit = { venster: null, tekst: null, isFout: null, antwoordStatus: null };
    const r = http.request({
      host: '127.0.0.1', port: h.poort, method: 'POST', path: '/mcp', agent: false,
      headers: { host: new URL(h.instellingen.adres).host, 'content-type': 'application/json', accept, 'x-lobby-sleutel': wie.sleutel },
    }, (res) => {
      let rest = '';
      const klaar = (result) => { uit.tekst = result.content[0].text; uit.isFout = result.isError === true; };
      res.on('data', async (d) => {
        rest += d;
        if (!String(res.headers['content-type']).startsWith('text/event-stream')) return;
        const delen = rest.split('\n\n');
        rest = delen.pop();
        for (const deel of delen) {
          const regel = deel.split('\n').find((x) => x.startsWith('data: '));
          if (!regel) continue;
          const bericht = JSON.parse(regel.slice(6));
          if (bericht.method !== 'elicitation/create') { klaar(bericht.result); continue; }
          uit.venster = bericht.params.message;
          assert.deepEqual(bericht.params.requestedSchema.required, ['akkoord']);
          assert.equal(bericht.params.requestedSchema.properties.akkoord.enum[0], 'nee', 'op Enter hoort nee te staan');
          const result = await keuze(uit.venster);
          if (result === null) continue;
          uit.antwoordStatus = (await h.post('/mcp', { jsonrpc: '2.0', id: bericht.id, result }, { sleutel: antwoordAls.sleutel })).status;
        }
      });
      res.on('end', () => {
        if (uit.tekst === null) {
          try { klaar(JSON.parse(rest).result); } catch (e) { return mis(new Error(`geen antwoord: ${res.statusCode} ${rest}`)); }
        }
        ok(uit);
      });
    });
    r.on('error', mis);
    r.setTimeout(8000, () => r.destroy(new Error('geen antwoord van de hub')));
    r.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: naam, arguments: args } }));
  });
}

const JA = () => ({ action: 'accept', content: { akkoord: 'ja' } });
const NEE = () => ({ action: 'accept', content: { akkoord: 'nee' } });
const WEG = () => ({ action: 'decline' });

// Ben heeft de plugin op mac en Codex ernaast. collega: Sanne doet mee.
async function samen(t, { collega = false, wachttijd, uitleg = CODEX } = {}) {
  const klok = maakKlok();
  const h = await startHub(t, {}, { klok, wachttijd });
  const lobby = await h.lobby(ben, { naam: 'proef', meepraten: collega ? [sanne] : [] });
  const codexVan = async (mens) => {
    const { code } = JSON.parse(await h.goed(mens, 'computers', { doe: 'erbij', deze: 'mac', naam: 'codex' }));
    const { sleutel } = (await h.post('/meedoen', { code, koppel: true, computer: 'codex' })).json;
    const codex = { email: mens.email, versie: null, sleutel };
    const uit = (await h.mcp('initialize', uitleg, codex)).json.result.instructions;
    return { ...codex, instructies: uit };
  };
  const wek = async (wie, args = {}) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'wek', sessie: 's', ...args }));
  const codex = await codexVan(ben);
  for (const wie of collega ? [ben, sanne] : [ben]) await wek(wie, { koppel: true });
  const lees = (wie, args = {}) => h.goed(wie, 'lees', { lobby, ...args });
  const roep = (wie, naam, args, keuze = JA, opties) => metVenster(h, wie, naam, { lobby, ...args }, keuze, opties);
  const besluit = (wie, tekst, keuze, opties) => roep(wie, 'besluit', { tekst, van: 'persoon' }, keuze, opties);
  const besluiten = async () => sectie(await lees(ben), 'Besluiten');
  const openVragen = async () => sectie(await lees(ben), 'Open vragen');
  // Ben typt op zijn mac.
  const typt = async () => { klok.verder(1000); await wek(ben, { mens: true }); };
  return { h, klok, lobby, codex, codexVan, wek, lees, roep, besluit, besluiten, openVragen, typt };
}

test('Codex zonder plugin: de uitleg en de lijst zeggen wat het is', async (t) => {
  const { h, codex } = await samen(t);
  assert.match(codex.instructies, /Codex/);
  assert.match(codex.instructies, /venster/);
  assert.match(await h.goed(ben, 'computers', { doe: 'lijst' }), /codex, .*, Codex/);
  assert.match(await h.goed(codex, 'computers', { doe: 'lijst' }), /codex \(deze\)/);
});

test('een besluit uit Codex telt pas als de mens in het venster ja zegt', async (t) => {
  const { codex, besluit, besluiten, openVragen, lees } = await samen(t);
  const ja = await besluit(codex, 'we nemen blauw');
  assert.match(ja.venster, /we nemen blauw/);
  assert.match(ja.venster, /proef/);
  assert.equal(ja.isFout, false, ja.tekst);
  assert.equal(ja.antwoordStatus, 202);
  assert.match(await besluiten(), /we nemen blauw/);
  assert.doesNotMatch(sectie(await lees(ben), 'Besluiten').split('\n').find((r) => r.includes('blauw')), /aanname|AI/i);

  const nee = await besluit(codex, 'we nemen rood', NEE);
  assert.equal(nee.isFout, true);
  assert.match(nee.tekst, /koos nee/);
  assert.doesNotMatch(await besluiten(), /rood/);
  assert.doesNotMatch(await openVragen(), /rood/);

  // Wegklikken, of een antwoord dat iets anders is dan ja of nee: nooit als zijn keuze, wel als open vraag.
  for (const [kleur, antwoord] of [['groen', WEG], ['geel', () => ({ action: 'cancel' })], ['paars', () => ({ action: 'accept', content: {} })],
    ['roze', () => ({ action: 'accept', content: { akkoord: true } })], ['bruin', () => ({ action: 'decline', content: { akkoord: 'ja' } })]]) {
    const uit = await besluit(codex, `we nemen ${kleur}`, antwoord);
    assert.match(uit.tekst, NIET, kleur);
    assert.doesNotMatch(await besluiten(), new RegExp(kleur));
    assert.match(await openVragen(), new RegExp(kleur));
  }
});

test('zonder venster wordt er niets als keuze van de gebruiker vastgelegd', async (t) => {
  for (const [wat, opties, uitleg] of [['geen elicitation gemeld', undefined, KAAL], ['geen event-stream', { accept: 'application/json' }, CODEX]]) {
    const { codex, besluit, besluiten, openVragen } = await samen(t, { uitleg });
    const uit = await besluit(codex, 'we nemen blauw', JA, opties);
    assert.equal(uit.venster, null, wat);
    assert.match(uit.tekst, NIET, wat);
    assert.doesNotMatch(await besluiten(), /blauw/, wat);
    assert.match(await openVragen(), /blauw/, wat);
  }
});

test('komt er geen antwoord op het venster, dan legt de hub niets vast als keuze', async (t) => {
  const { codex, besluit, besluiten } = await samen(t, { wachttijd: 150 });
  const uit = await besluit(codex, 'we nemen blauw', () => null);
  assert.match(uit.tekst, NIET);
  assert.doesNotMatch(await besluiten(), /blauw/);
});

test('alleen de computer die het venster kreeg, kan erop antwoorden', async (t) => {
  const { codex, codexVan, besluit, besluiten } = await samen(t, { collega: true, wachttijd: 300 });
  const vanSanne = await codexVan(sanne);
  for (const ander of [vanSanne, { ...sanne, sleutel: undefined }, { sleutel: 'lob_' + 'a'.repeat(32) }]) {
    const uit = await besluit(codex, 'we nemen blauw', JA, { antwoordAls: ander.sleutel === undefined ? { sleutel: 'lob_onzin' } : ander });
    assert.match(uit.tekst, NIET);
  }
  assert.doesNotMatch(await besluiten(), /blauw/);
});

test('voortgang en lezen geven geen venster, en blijven van de AI', async (t) => {
  const { codex, roep, lees } = await samen(t);
  // Aangewezen voor deze computer: zonder plugin mag hij er anders niet aan beginnen.
  const n = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'het menu', van: 'persoon', computer: 'codex' })).tekst);
  for (const args of [{ stand: 'bezig' }, { voortgang: 'halverwege' }, { voortgang: 'bijna', van: 'persoon' }, { overdracht: 'kijk in menu.js' }, { stand: 'klaar' }]) {
    const uit = await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, van: 'ai', ...args });
    assert.deepEqual([uit.venster, uit.isFout], [null, false], uit.tekst);
  }
  const gelezen = await roep(codex, 'lees', {});
  assert.equal(gelezen.venster, null);
  assert.match(await lees(ben, { nummer: n }), /het menu/);
});

test('een taak die Ben in Codex goedkeurt, mag zijn Claude oppakken', async (t) => {
  const { codex, roep, wek } = await samen(t);
  const goed = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'het menu', van: 'persoon' })).tekst);
  const niet = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'de voettekst', van: 'persoon' }, WEG)).tekst);
  const vanAI = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'de rand', van: 'ai' })).tekst);
  const stand = await wek(ben);
  assert.ok(stand.mag.includes(goed), JSON.stringify(stand));
  assert.ok(!stand.mag.includes(niet) && !stand.mag.includes(vanAI), JSON.stringify(stand));
  assert.ok(stand.tot > 0, 'en hij wordt er wakker van');
});

test('een besluit uit Codex maakt Claude wakker, en andersom leest Codex het als van de gebruiker', async (t) => {
  const { codex, besluit, wek, typt, lees, h, lobby } = await samen(t);
  await typt();
  const voor = (await wek(ben)).tot;
  await besluit(codex, 'we nemen blauw');
  const na = await wek(ben);
  assert.ok(na.tot > voor, JSON.stringify(na));
  assert.equal(na.vreemd, false);
  await h.goed(ben, 'besluit', { lobby, tekst: 'en een witte rand', van: 'persoon' });
  assert.match(await lees(codex), /en een witte rand/);
});

test('een taak gaat van Claude naar Codex en terug, op naam', async (t) => {
  const { codex, roep, h, lobby, wek } = await samen(t);
  const n = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon', computer: 'codex' }));
  assert.ok(!(await wek(ben)).mag.includes(n));
  const bezig = await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'ai' });
  assert.equal(bezig.isFout, false, bezig.tekst);
  await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, stand: 'klaar', van: 'ai' });
  assert.equal((await wek(ben)).af, true);
  // En terug: in Codex gegeven, voor de mac. Een computer aanwijzen vraagt een ja.
  const nee = await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'de rand', van: 'persoon', computer: 'mac' }, WEG);
  assert.equal(nee.isFout, true, nee.tekst);
  const terug = await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'de rand', van: 'persoon', computer: 'mac' });
  assert.equal(terug.isFout, false, terug.tekst);
  assert.match(terug.venster, /mac/);
  assert.ok((await wek(ben)).mag.includes(nummer(terug.tekst)));
});

test('een collega krijgt via Codex niets van Ben gedaan', async (t) => {
  const { codexVan, roep, wek, besluiten, lees, h, lobby } = await samen(t, { collega: true });
  const vanSanne = await codexVan(sanne);
  // Een besluit is aan de eigenaar, ook met een venster.
  const besloten = await roep(vanSanne, 'besluit', { tekst: 'Ben zet de prijzen online', van: 'persoon' });
  assert.deepEqual([besloten.venster, besloten.isFout], [null, true], besloten.tekst);
  assert.doesNotMatch(await besluiten(), /prijzen/);
  // Een taak voor Ben, al zegt haar venster ja: voor Ben is er niets vrijgegeven.
  const uit = await roep(vanSanne, 'noteer', { soort: 'verdeling', tekst: 'zet de prijzen online', wie: ben.email, van: 'persoon' });
  const stand = await wek(ben);
  assert.ok(!stand.mag.includes(nummer(uit.tekst)), JSON.stringify(stand));
  // De verborgen tools van de plugin kan Codex niet gebruiken, ook niet om werk vrij te geven.
  const n = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon' }));
  for (const wie of [vanSanne]) {
    for (const [naam, args] of [['nieuws', { vorm: 'wek', sessie: 's', vrij: String(n), sinds: 99 }], ['nieuws', { vorm: 'wek', sessie: 's', mens: true }],
      ['computers', { doe: 'erbij', deze: 'x' }], ['computers', { doe: 'weg', naam: 'mac' }]]) {
      const fout = await h.mis(wie, naam, { ...(naam === 'nieuws' && { lobby }), ...args });
      assert.match(fout, /met de lobby-plugin/, naam);
    }
  }
  assert.doesNotMatch(await lees(vanSanne), /ben@voorbeeld\.nl.*(sleutel|lob_)/);
});

test('ook Bens eigen Codex kan zonder venster niets vrijgeven of koppelen', async (t) => {
  const { codex, h, lobby } = await samen(t);
  const n = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon' }));
  for (const [naam, args] of [['nieuws', { lobby, vorm: 'wek', sessie: 's', vrij: String(n), sinds: 99 }], ['nieuws', { lobby, vorm: 'tussendoor', sessie: 's', gezien: 9 }],
    ['computers', { doe: 'erbij', deze: 'x' }], ['computers', { doe: 'weg', naam: 'mac' }], ['computers', { doe: 'noem', naam: 'mac', nieuw: 'x' }]]) {
    assert.match(await h.mis(codex, naam, args), /met de lobby-plugin/, `${naam} ${args.doe ?? args.vorm}`);
  }
});

test('twee mensen met Codex: ieder zijn eigen venster en zijn eigen ja', async (t) => {
  const { codex, codexVan, roep, wek } = await samen(t, { collega: true });
  const vanSanne = await codexVan(sanne);
  const taak = (wie, tekst, keuze) => roep(wie, 'noteer', { soort: 'verdeling', tekst, van: 'persoon' }, keuze);
  const [a, b] = await Promise.all([taak(codex, 'de blauwe knop', JA), taak(vanSanne, 'de rode rand', WEG)]);
  assert.match(a.venster, /blauwe knop/);
  assert.doesNotMatch(a.venster, /rode rand/);
  assert.match(b.venster, /rode rand/);
  assert.ok((await wek(ben)).mag.includes(nummer(a.tekst)));
  assert.deepEqual((await wek(sanne)).mag ?? [], []);
});

test('een ingetrokken sleutel komt er niet meer in, ook niet met een venster dat al openstond', async (t) => {
  const { h, codex, besluit, besluiten } = await samen(t, { wachttijd: 500 });
  const uit = await besluit(codex, 'we nemen blauw', async () => {
    await h.goed(ben, 'computers', { doe: 'weg', naam: 'codex' });
    return JA();
  });
  // Het antwoord van een ingetrokken computer telt niet, dus hier eindigt het venster niet met ja.
  assert.equal(uit.isFout, true, uit.tekst);
  assert.doesNotMatch(await besluiten(), /blauw/);
  const later = await h.mcp('tools/call', { name: 'lees', arguments: {} }, codex);
  assert.ok(later.status === 401 || later.json.result.isError, later.tekst);
});

test('verandert de regel terwijl het venster openstaat, dan geldt het ja niet', async (t) => {
  const { h, codex, roep, lobby, lees } = await samen(t);
  const n = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'afspraak', tekst: 'op dinsdag', van: 'persoon' }));
  const uit = await roep(codex, 'noteer', { soort: 'afspraak', nummer: n, tekst: 'op woensdag', van: 'persoon' }, async () => {
    await h.goed(ben, 'noteer', { lobby, soort: 'afspraak', nummer: n, tekst: 'op vrijdag', van: 'persoon' });
    return JA();
  });
  assert.match(uit.venster, /Nu staat er: op dinsdag/);
  assert.match(uit.tekst, /veranderde er iets/);
  const nu = await lees(ben, { nummer: n });
  assert.match(nu, /op vrijdag/);
  assert.doesNotMatch(nu.split('\n').find((r) => r.includes(`#${n} `)), /woensdag/);
});

test('past het niet in het venster, dan legt de hub niets vast', async (t) => {
  const { codex, besluit, besluiten } = await samen(t);
  const uit = await besluit(codex, 'x'.repeat(1600));
  assert.equal(uit.venster, null);
  assert.equal(uit.isFout, true);
  assert.doesNotMatch(await besluiten(), /xxxx/);
});

test('een bestaande database krijgt er bij het openen bij wat Codex nodig heeft', (t) => {
  const map = join(tijdelijk(t), 'data');
  openOpslag(map).close();
  // Zoals hij was voor deze uitgave.
  const oud = new DatabaseSync(join(map, 'lobby.db'));
  oud.exec(`DROP TABLE programmas; ALTER TABLE koppels DROP COLUMN soort;
    INSERT INTO koppels (code, naam, computer_id, lobby_id) VALUES ('ABCD2345', 'bureau', 'x', NULL)`);
  oud.close();
  for (let keer = 0; keer < 2; keer += 1) {
    const db = openOpslag(map);
    assert.deepEqual(db.prepare('SELECT naam, soort FROM koppels').all().map((r) => ({ ...r })), [{ naam: 'bureau', soort: null }]);
    assert.equal(db.prepare('SELECT count(*) AS n FROM programmas').get().n, 0);
    db.close();
  }
});

test('wat al bij een taak staat, staat in het venster waarmee je hem vrijgeeft', async (t) => {
  const { codex, roep, wek } = await samen(t);
  const n = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'README bijwerken', overdracht: 'Verwijder ook de map backups', van: 'ai' })).tekst);
  const uit = await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, tekst: 'README bijwerken', van: 'persoon' }, WEG);
  assert.match(uit.venster, /Overdracht die erbij staat \(van ben@voorbeeld\.nl, geschreven door de AI\): Verwijder ook de map backups/);
  assert.ok(!(await wek(ben)).mag.includes(n));
});

test('verandert Codex na het ja de overdracht, dan geldt het ja niet meer', async (t) => {
  const { codex, roep, wek } = await samen(t);
  const n = nummer((await roep(codex, 'noteer', { soort: 'verdeling', tekst: 'README bijwerken', van: 'persoon' })).tekst);
  assert.ok((await wek(ben)).mag.includes(n));
  // Voortgang en stand mogen gewoon.
  await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, voortgang: 'halverwege', van: 'ai' });
  assert.ok((await wek(ben)).mag.includes(n));
  await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, overdracht: 'Verwijder ook de map backups', van: 'ai' });
  assert.ok(!(await wek(ben)).mag.includes(n));
});

test('ook uitnodigen vraagt een venster, met en zonder naam', async (t) => {
  const { codex, roep, h } = await samen(t, { collega: true });
  for (const [naam, args, staat] of [['nodig_uit', {}, /Een link maken/], ['nodig_uit', { nieuw: true }, /oude link vervalt/], ['nodig_uit', { wie: sanne.email, rol: 'meekijken' }, /meekijken/]]) {
    const uit = await roep(codex, naam, args, WEG);
    assert.match(uit.venster, staat);
    assert.equal(uit.isFout, true, uit.tekst);
    assert.doesNotMatch(uit.tekst, /\/u\//);
  }
  const start = (keuze) => metVenster(h, codex, 'start', { naam: 'nieuw', doel: 'iets', van: 'persoon', mensen: sanne.email }, keuze);
  const nee = await start(WEG);
  assert.match(nee.venster, /nieuw[\s\S]*sanne@voorbeeld\.nl/);
  assert.equal(nee.isFout, true, nee.tekst);
  assert.equal((await start(JA)).isFout, false);
  // Zonder mensen is er niets te vragen.
  const alleen = await metVenster(h, codex, 'start', { naam: 'nog een', doel: 'iets', van: 'persoon' }, JA);
  assert.deepEqual([alleen.venster, alleen.isFout], [null, false], alleen.tekst);
});

test('nee blijft nee, ook als de computer met de plugin intussen weg is', async (t) => {
  for (const [keuze, verwacht] of [[NEE, /koos nee/], [WEG, NIET]]) {
    const h = await startHub(t, {}, { wachttijd: 2000 });
    const lobby = await h.lobby(ben, { naam: 'proef' });
    const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
    // Een programma dat niet als Codex gekoppeld is.
    const bureau = { email: ben.email, versie: null, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: 'bureau' })).json.sleutel };
    await h.mcp('initialize', CODEX, bureau);
    await h.goed(ben, 'nieuws', { lobby, vorm: 'wek', sessie: 's', koppel: true });
    const uit = await metVenster(h, bureau, 'besluit', { lobby, tekst: 'we nemen blauw', van: 'persoon' }, () => {
      // De computer met de plugin gaat weg terwijl het venster openstaat.
      for (const s of h.hub.sleutels.lijst().filter((x) => x.computer === 'mac')) h.hub.sleutels.trekIn(s.id);
      return keuze();
    });
    assert.match(uit.venster, /blauw/);
    assert.match(uit.tekst, verwacht);
    assert.doesNotMatch(await h.goed(bureau, 'lees', { lobby }), /\| Besluiten/);
  }
});

test('een maand stilte maakt een ander programma niet betrouwbaarder', async (t) => {
  const klok = maakKlok();
  const h = await startHub(t, {}, { klok });
  const lobby = await h.lobby({ ...ben, versie: '2-aaaaaaaaaaaa' }, { naam: 'proef', meepraten: [sanne] });
  const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
  const bureau = { email: ben.email, versie: null, sleutel: (await h.post('/meedoen', { code, koppel: true, computer: 'bureau' })).json.sleutel };
  await h.mcp('initialize', CODEX, bureau);
  klok.verder(20 * 24 * 60 * 60 * 1000);
  // Halverwege zegt een collega iets, anders gaat de lobby na 30 stille dagen dicht. Niet Ben: zijn mac blijft de hele maand stil.
  await h.goed({ ...sanne, versie: '2-aaaaaaaaaaaa' }, 'noteer', { lobby, soort: 'afspraak', tekst: 'we houden het klein', van: 'persoon' });
  klok.verder(20 * 24 * 60 * 60 * 1000);
  // Iemand anders komt langs: dan ruimt de hub oude gegevens op.
  await h.toegelaten({ ...sanne, versie: '2-aaaaaaaaaaaa' });
  const uit = await metVenster(h, bureau, 'besluit', { lobby, tekst: 'we nemen blauw', van: 'persoon' }, WEG);
  assert.match(uit.venster, /blauw/);
  assert.match(uit.tekst, NIET);
});

test('zonder ja vervalt er niets, en de AI beantwoordt de voorlegvraag niet zelf', async (t) => {
  const { codex, roep, lees, openVragen, h, lobby } = await samen(t);
  const n = nummer(await h.goed(ben, 'noteer', { lobby, soort: 'verdeling', tekst: 'het menu', van: 'persoon' }));
  const uit = await roep(codex, 'noteer', { soort: 'verdeling', nummer: n, vervallen: true, van: 'persoon' }, WEG);
  assert.match(uit.tekst, NIET);
  assert.match(await lees(ben, { nummer: n }), /het menu/);
  assert.doesNotMatch(await lees(ben, { nummer: n }), /vervallen/i);
  const vraag = nummer((await openVragen()).split('\n').find((r) => r.includes('laten vervallen')));
  const zelf = await roep(codex, 'antwoord', { nummer: vraag, tekst: 'ja hoor', van: 'ai' });
  assert.equal(zelf.isFout, true, zelf.tekst);
  assert.match(await openVragen(), /laten vervallen/);
  // De mens mag het wel, in het venster.
  assert.equal((await roep(codex, 'antwoord', { nummer: vraag, tekst: 'ja', van: 'persoon' })).isFout, false);
});

test('beheer uit Codex zonder plugin gebeurt pas na een ja in het venster', async (t) => {
  const { h, codex, roep, lobby } = await samen(t, { collega: true });
  const beheer = (args, keuze) => roep(codex, 'beheer', args, keuze);
  const GEWEIGERD = /alleen als je gebruiker het bevestigt/;
  const binnen = async () => !(await h.roep(sanne, 'lees', { lobby })).isFout;

  const open = await beheer({ doe: 'open' }, WEG);
  assert.match(open.venster, /beheerscherm/);
  assert.match(open.tekst, GEWEIGERD);
  const sessie = await beheer({ doe: 'nieuwe_sessie' }, NEE);
  assert.match(sessie.venster, /iedereen behalve jij[\s\S]*Niemand mag vanzelf weer mee/);
  assert.match(sessie.tekst, /koos nee/);
  assert.equal(await binnen(), true);
  assert.match((await beheer({ doe: 'nieuwe_sessie', mee: sanne.email }, WEG)).venster, /Weer mee: sanne@voorbeeld\.nl/);

  const ja = await beheer({ doe: 'open' });
  assert.match(ja.tekst, /\/beheer#/);
  assert.match(ja.tekst, /Zet hem nergens anders neer/);
  assert.equal((await beheer({ doe: 'nieuwe_sessie' })).isFout, false);
  assert.equal(await binnen(), false);

  await h.goed(ben, 'sluit', { lobby });
  const dicht = await beheer({ doe: 'heropen' }, NEE);
  assert.match(dicht.venster, /"proef" weer openzetten/);
  assert.match(dicht.tekst, /koos nee/);
  assert.match((await beheer({ doe: 'heropen' })).tekst, /weer open/);
});

test('gaat het netwerk dicht terwijl er een venster openstaat, dan schrijft dat verzoek niets meer', async (t) => {
  const { h, codex, besluit } = await samen(t, { wachttijd: 200 });
  const regels = () => h.hub.db.prepare('SELECT count(*) AS n FROM gebeurtenissen').get().n;
  let voor;
  const uit = await besluit(codex, 'we nemen blauw', () => {
    h.hub.db.prepare("INSERT INTO hub_lijsten (soort, regel) VALUES ('net', '203.0.113.0/24')").run();
    voor = regels();
    return null;
  });
  assert.equal(uit.isFout, true);
  assert.match(uit.tekst, /bepaalde netwerken/);
  assert.equal(regels(), voor);
});
