// Elke plek (persoon, systeem en AI) krijgt vanzelf een eigen naam. Die naam toont en spreekt aan, en geeft geen rechten.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { maakKlok, nummer, persoon, startHub, tijdelijk } from './hulp.mjs';

const mens = (naam, kenmerk, plek) => persoon(naam, { email: naam, kenmerk: `${naam}-${kenmerk}`, ...(plek && { plek }) });
const mac = mens('ben', 'mac', 'apple-claude');
const win = mens('ben', 'win', 'windows-claude');
const sanne = mens('sanne', 'pc', 'linux-codex');

// Ben op twee computers, Sanne op een. Alle drie luisteren mee.
async function samen(t, env = {}) {
  const klok = maakKlok();
  const h = await startHub(t, env, { klok });
  const lobby = await h.lobby(mac, { naam: 'proef', meepraten: [sanne] });
  const doe = (wie, tool, args = {}) => h.goed(wie, tool, { lobby, ...args });
  const mis = (wie, tool, args = {}) => h.mis(wie, tool, { lobby, ...args });
  const wek = async (wie, extra = {}) => JSON.parse(await doe(wie, 'nieuws', { vorm: 'wek', sessie: 's', ...extra }));
  for (const wie of [mac, win, sanne]) await wek(wie, { koppel: true });
  const meld = async () => {
    klok.verder(5000);
    const uit = {};
    for (const [naam, wie] of Object.entries({ mac, win, sanne })) uit[naam] = await wek(wie);
    return uit;
  };
  await meld();
  const lees = (wie, extra = { wat: 'alles' }) => doe(wie, 'lees', extra);
  const namen = async (wie) => [...(await h.goed(wie, 'computers', { doe: 'lijst' })).matchAll(/^- ([^ ,]+)/gm)].map((m) => m[1]).sort();
  return { h, klok, lobby, doe, mis, wek, meld, lees, namen };
}

test('twee computers van een persoon: elke plek zijn eigen naam, overal in beeld', async (t) => {
  const { h, doe, lees, meld } = await samen(t);
  const uit = await lees(win);
  assert.match(uit, /Jij bent ben-windows-claude, een AI van ben\. Je gebruiker heeft ook: apple-claude\./);
  assert.match(uit, /ben: eigenaar \[apple-claude, windows-claude\]/);
  assert.match(uit, /sanne: meepraten \[linux-codex\]/);

  const v = nummer(await doe(sanne, 'vraag', { tekst: 'welke kleur?', van: 'persoon' }));
  await doe(win, 'antwoord', { nummer: v, tekst: 'blauw', van: 'ai' });
  assert.match(await lees(mac, { nummer: v }), /antwoord \(ai, ben-windows-claude\)/);
  const taak = nummer(await doe(mac, 'noteer', { soort: 'verdeling', tekst: 'de knop', van: 'persoon', voortgang: 'begonnen', overdracht: 'staat in de map' }));
  await doe(mac, 'besluit', { tekst: 'blauw dus', van: 'persoon', vraag: v });
  const dossier = await lees(sanne);
  assert.match(await lees(sanne, { nummer: v }), /\(persoon, sanne-linux-codex\)/);
  assert.match(dossier, new RegExp(`#${taak} \\(persoon, ben-apple-claude\\) ben \\[te doen\\]`));
  assert.match(dossier, /voortgang \(\w+, ben-apple-claude\)/);
  assert.match(dossier, /overdracht \(\w+, ben-apple-claude\),/);
  assert.doesNotMatch(dossier, / op apple-claude| op windows-claude/);

  const oud = await lees(sanne, { vanaf: 1 });
  assert.match(oud, /van ben-windows-claude \(ai\)/);
  assert.match(oud, /meedoen door sanne-linux-codex/);
  assert.ok((await meld()).sanne.van.includes('ben-apple-claude'));
  // Computer weg: dan staat alleen de persoon er.
  await h.goed(mac, 'computers', { doe: 'weg', naam: 'windows-claude' });
  assert.match(await lees(sanne, { nummer: v }), /antwoord \(ai, ben\)/);
});

test('wie van vroeger al met zijn plek heet, krijgt hem er niet dubbel achter', async (t) => {
  const { h } = await samen(t);
  const oud = mens('kim-windows-claude', 'pc', 'windows-claude');
  const lobby = await h.lobby(mac, { naam: 'met kim', meepraten: [oud] });
  await h.goed(oud, 'vraag', { lobby, tekst: 'staat dit goed?', van: 'persoon' });
  const uit = await h.goed(mac, 'lees', { lobby, wat: 'alles' });
  assert.match(uit, /\(persoon, kim-windows-claude\)/);
  assert.doesNotMatch(uit, /windows-claude-windows-claude/);
});

test('een oude naam met Windows erin staat op de Mac als apple, en is zo ook te bereiken', async (t) => {
  const { h } = await samen(t);
  const pc = mens('kim-windows-claude', 'pc', 'windows-claude');
  const laptop = mens('kim-windows-claude', 'laptop', 'apple-claude');
  const gpt = mens('kim-windows-gpt', 'gpt', 'windows-codex');
  const lobby = await h.lobby(laptop, { naam: 'van kim', meepraten: [gpt, sanne] });
  await h.goed(laptop, 'vraag', { lobby, tekst: 'vanaf de laptop', van: 'persoon' });
  await h.goed(pc, 'vraag', { lobby, tekst: 'vanaf de pc', van: 'persoon' });
  await h.goed(gpt, 'vraag', { lobby, tekst: 'vanaf gpt', van: 'persoon' });
  const lees = () => h.goed(sanne, 'lees', { lobby, wat: 'alles' });
  const eerst = await lees();
  assert.match(regels(eerst, 'vanaf de laptop'), /\(persoon, kim-apple-claude\)/);
  assert.match(regels(eerst, 'vanaf de pc'), /\(persoon, kim-windows-claude\)/);
  // Klopt de naam bij de computer, dan blijft hij zoals de persoon hem koos.
  assert.match(regels(eerst, 'vanaf gpt'), /\(persoon, kim-windows-gpt\)/);
  await h.goed(sanne, 'vraag', { lobby, tekst: 'naar de laptop', voor: 'kim-apple-claude', van: 'persoon' });
  assert.equal(h.hub.db.prepare('SELECT max(nummer) AS n, voor FROM werk WHERE lobby_id = ? AND voor IS NOT NULL').get(lobby).voor,
    h.hub.sleutels.zoek(h.sleutel(laptop)).id);

  // Is er een ander die echt kim heet, dan lijkt niemand op die ander.
  await erbij(h, lobby, 'kim', 'linux-claude');
  assert.match(regels(await lees(), 'vanaf de laptop'), /\(persoon, kim-windows-claude\b/);
});

test('een andere naam voor de persoon laat de plekken heel', async (t) => {
  const { h, doe, lees, namen } = await samen(t);
  await doe(mac, 'vraag', { tekst: 'wie doet wat?', van: 'persoon' });
  assert.match(await h.goed(mac, 'naam', { naam: 'Benny' }), /heet nu benny/);
  assert.match(await lees(sanne), /\(persoon, benny-apple-claude\)/);
  assert.match(await lees(win), /Jij bent benny-windows-claude, een AI van benny\./);
  assert.deepEqual(await namen(mac), ['apple-claude', 'windows-claude']);
});

test('twee keer hetzelfde systeem en dezelfde AI: een volgnummer dat blijft staan', async (t) => {
  const { doe, lees, namen } = await samen(t);
  const tweede = mens('ben', 'mac2', 'apple-claude');
  await lees(tweede);
  for (const wie of [mac, tweede, mac, win, tweede]) await doe(wie, 'lees');
  assert.deepEqual(await namen(mac), ['apple-claude', 'apple-claude-2', 'windows-claude']);
  assert.match(await lees(tweede), /Jij bent ben-apple-claude-2, een AI van ben\./);
  assert.match(await lees(mac), /Jij bent ben-apple-claude, een AI van ben\./);
});

test('een kop die niet klopt, en een oude plugin zonder kop, veranderen niets', async (t) => {
  const { h, lees, namen } = await samen(t);
  for (const plek of ['mac-claude', 'apple-gpt', 'Apple-Claude', 'apple-claude; x', 'mijn-laptop', '']) {
    await lees({ ...mac, plek });
    assert.deepEqual(await namen({ ...mac, plek }), ['apple-claude', 'windows-claude'], plek);
  }
  const { plek, ...zonder } = mac;
  await lees(zonder);
  assert.deepEqual(await namen(zonder), ['apple-claude', 'windows-claude']);
  // Een computer die nooit een kop stuurde, heeft geen plek achter zijn naam.
  const kaal = mens('kim', 'oud');
  const eigen = await h.lobby(kaal, { naam: 'alleen' });
  assert.match(await h.goed(kaal, 'lees', { lobby: eigen }), /Jij bent kim\./);
});

test('wat de gebruiker zelf koos, blijft staan', async (t) => {
  const { h, lees, namen } = await samen(t);
  await h.goed(mac, 'computers', { doe: 'noem', naam: 'apple-claude', nieuw: 'studio' });
  await lees(mac);
  await lees({ ...mac, plek: 'apple-codex' });
  assert.deepEqual(await namen(mac), ['studio', 'windows-claude']);
  assert.match(await lees(mac), /Jij bent ben-studio, een AI van ben\./);
});

test('een vraag en een taak op een handle komen alleen bij die computer', async (t) => {
  const { doe, mis, lees, meld } = await samen(t);
  const v = nummer(await doe(sanne, 'vraag', { tekst: 'draait het op windows?', voor: 'ben-windows-claude', van: 'persoon' }));
  const stand = await meld();
  assert.ok(stand.win.tot > 0);
  assert.ok(stand.win.van.includes('sanne-linux-codex'));
  assert.equal(stand.mac.tot, 0);
  assert.match(await lees(mac), new RegExp(`#${v} .*voor ben-windows-claude: draait het op windows\\?`));
  const bericht = async (wie) => (await lees(wie, { vanaf: 1 })).split('\n').find((r) => r.includes('draait het'));
  assert.match(await bericht(mac), /voor jou/);
  assert.match(await bericht(sanne), /voor ben-windows-claude: draait het op windows\?/);
  // Een antwoord gaat naar de vrager, niet naar de computer waar de vraag voor was.
  const eigen = nummer(await doe(mac, 'vraag', { tekst: 'klaar daar?', voor: 'ben-windows-claude', van: 'persoon' }));
  await doe(win, 'antwoord', { nummer: eigen, tekst: 'bijna', van: 'ai' });
  const antwoord = (await lees(sanne, { vanaf: 1 })).split('\n').find((r) => r.includes('bijna'));
  assert.doesNotMatch(antwoord, /voor ben-windows-claude/);

  const taak = nummer(await doe(mac, 'noteer', { soort: 'verdeling', tekst: 'testen', wie: 'ben-windows-claude', van: 'persoon' }));
  assert.match(await lees(sanne), new RegExp(`#${taak} .* ben-windows-claude \\[`));
  assert.doesNotMatch(await lees(sanne), /voor computer/);

  assert.match(await mis(mac, 'vraag', { tekst: 'x', voor: 'ben-windows-claude', computer: 'apple-claude', van: 'persoon' }), /spreken elkaar tegen/);
  assert.match(await mis(mac, 'noteer', { soort: 'verdeling', tekst: 'x', wie: 'ben-windows-claude', computer: 'elke', van: 'persoon' }), /spreken elkaar tegen/);
  await doe(mac, 'vraag', { tekst: 'dubbel mag', voor: 'ben-windows-claude', computer: 'windows-claude', van: 'persoon' });
  for (const voor of ['ben-linux-claude', 'kim-windows-claude']) {
    assert.match(await mis(sanne, 'vraag', { tekst: 'x', voor, van: 'persoon' }), new RegExp(`${voor} doet niet mee in deze lobby`));
  }
  // Een taak op een onbekende handle gaat ook niet klaarstaan voor iemand die zo zou heten.
  assert.match(await mis(mac, 'noteer', { soort: 'verdeling', tekst: 'x', wie: 'kim-windows-claude', van: 'persoon' }), /doet niet mee/);
});

test('een lange naam met zijn plek wordt niet afgekapt', async (t) => {
  const { h } = await samen(t);
  const lang = mens('a'.repeat(38), 'x', 'windows-claude');
  const lobby = await h.lobby(lang, { naam: 'lang' });
  await h.goed(lang, 'lees', { lobby });
  assert.match(await h.goed(lang, 'vraag', { lobby, tekst: 'hier?', voor: `${lang.email}-windows-claude`, van: 'persoon' }), /#\d+/);
  assert.match(await h.goed(lang, 'lees', { lobby }), new RegExp(`voor ${lang.email}-windows-claude: hier\\?`));
});

test('een persoon die letterlijk zo heet, gaat voor', async (t) => {
  const { h, lobby, doe, lees } = await samen(t);
  await h.goed(win, 'computers', { doe: 'noem', naam: 'windows-claude', nieuw: 'bak' });
  const echt = mens('ben-bak', 'x');
  const { code } = h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' });
  await h.meedoen(code, undefined, { sleutel: h.sleutel(echt) });
  await doe(sanne, 'vraag', { tekst: 'voor wie?', voor: 'ben-bak', van: 'persoon' });
  assert.match(await lees(sanne), /voor ben-bak: voor wie\?/);
  assert.match(await lees(echt), /voor ben-bak: voor wie\?/);
});

test('een collega krijgt via een handle niet meer dan via persoon en computer', async (t) => {
  const { mis } = await samen(t);
  const taak = { soort: 'verdeling', tekst: 'ruim op', van: 'persoon' };
  const viaHandle = await mis(sanne, 'noteer', { ...taak, wie: 'ben-windows-claude' });
  const viaTwee = await mis(sanne, 'noteer', { ...taak, wie: 'ben', computer: 'windows-claude' });
  assert.equal(viaHandle, viaTwee);
  assert.match(viaHandle, /alleen bij een taak van je gebruiker zelf/);
});

test('een persoonsnaam kan geen handle zijn, en de plek gaat van een nieuwe naam af', async (t) => {
  const { h, lobby, mis } = await samen(t);
  const link = () => h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code;
  const kim = await h.meedoen(link(), 'Kim-Windows-Claude');
  assert.deepEqual([kim.wie, kim.afgehaald], ['kim', true]);
  const nog = await h.meedoen(link(), 'kim apple gpt');
  assert.deepEqual([nog.wie, nog.afgehaald], ['kim-2', true]);
  assert.equal((await h.meedoen(link(), 'Noor')).afgehaald, undefined);
  // Met een eigen computernaam ziet een handle er anders uit, en is hij net zo goed bezet.
  await h.goed(mac, 'computers', { doe: 'noem', naam: 'apple-claude', nieuw: 'studio' });
  assert.equal((await h.meedoen(link(), 'ben-studio')).wie, 'ben-studio-2');
  assert.match(await mis(sanne, 'naam', { naam: 'ben-studio' }), /al bezet/);
  // Een naam kiezen met de plek erbij: de plek gaat eraf, en is die naam van een ander, dan is hij bezet.
  assert.match(await mis(sanne, 'naam', { naam: 'ben-windows-claude' }), /ben is hier al bezet/);
  assert.match(await h.goed(sanne, 'naam', { naam: 'sanne-linux-codex' }), /^Je gebruiker heet al sanne\. De plek komt er vanzelf achter\./);
  assert.match(await h.goed(sanne, 'naam', { naam: 'sas-linux-chatgpt' }), /heet nu sas, .* De plek komt er vanzelf achter\./);
});

test('een host die de plek in zijn naam zet, begint onder zijn eigen naam', async (t) => {
  const h = await startHub(t);
  // Met de plek erachter is de naam langer dan een naam mag zijn. Dat is geen zin.
  const uit = (await h.post('/host', { naam: 'Maximiliaan-Sebastiaan-windows-claude' })).json;
  assert.deepEqual([uit.ok, uit.wie, uit.afgehaald], [true, 'maximiliaan-sebastiaan', true]);
});

test('wie al zo heet, houdt zijn naam', async (t) => {
  const h = await startHub(t);
  const oud = mens('kim-windows-claude', 'x');
  await h.lobby(oud, { naam: 'oud' });
  assert.equal(await h.goed(oud, 'naam', { naam: 'kim-windows-claude' }), 'Je gebruiker heet al kim-windows-claude.');
});

test('een database van voor deze uitgave: oude namen worden een keer vervangen, en er wordt niets herschreven', async (t) => {
  const map = tijdelijk(t);
  const klok = maakKlok();
  const eerst = await startHub(t, { LOBBY_DATA: map }, { klok });
  const { plek: _, ...oudeMac } = mac;
  const lobby = await eerst.lobby(oudeMac, { naam: 'oud' });
  const v = nummer(await eerst.goed(oudeMac, 'vraag', { lobby, tekst: 'blijft dit?', van: 'persoon' }));
  await eerst.goed(oudeMac, 'computers', { doe: 'noem', naam: (await eerst.goed(oudeMac, 'computers', { doe: 'lijst' })).match(/^- ([^ ,]+)/m)?.[1] ?? 'computer', nieuw: 'kantoor-codex' });
  const sleutel = eerst.sleutel(oudeMac);
  await eerst.sluit();

  const db = new DatabaseSync(join(map, 'lobby.db'));
  for (const [tabel, kolom] of [['computers', 'plek'], ['regels', 'computer_id'], ['voortgang', 'computer_id'], ['antwoorden', 'computer_id']]) {
    db.exec(`ALTER TABLE ${tabel} DROP COLUMN ${kolom}`);
  }
  db.close();

  const h = await startHub(t, { LOBBY_DATA: map }, { klok });
  const nu = { ...mac, sleutel };
  const dossier = await h.goed(nu, 'lees', { lobby });
  assert.match(dossier, /Jij bent ben-apple-claude, een AI van ben\./);
  // Een regel van daarvoor weet niet vanaf welke computer. Een bericht wel: dat toont de plek van nu.
  assert.match(dossier, new RegExp(`#${v} \\(persoon, ben\\)`));
  assert.match(await h.goed(nu, 'lees', { lobby, vanaf: 1 }), /van ben-apple-claude \(persoon\): blijft dit\?/);
  await h.sluit();

  // Een oudere hub noemt zijn kolommen bij het schrijven, dus de nieuwe mogen leeg blijven.
  const na = new DatabaseSync(join(map, 'lobby.db'));
  na.prepare('INSERT INTO computers (id, naam, op) VALUES (?, ?, ?)').run('oud123', 'x', 1);
  assert.equal(na.prepare('PRAGMA user_version').get().user_version, 4);
  na.close();
});

// Iemand die meedoet met een eigen link, en daarna met zijn eigen sleutel verder gaat.
const erbij = async (h, lobby, naam, plek) => {
  const uit = await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code, naam);
  return { email: uit.wie, sleutel: uit.sleutel, ...(plek && { plek }) };
};
const regels = (tekst, deel) => tekst.split('\n').filter((r) => r.includes(deel)).join('\n');

test('een nieuwe naam met een computer of AI erin kan niet, ook niet dubbel', async (t) => {
  const { h, lobby, mis } = await samen(t);
  const link = () => h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code;
  // Alles wat er achteraan staat, gaat er in een keer af.
  assert.equal((await h.meedoen(link(), 'ben-linux-claude-linux-claude')).wie, 'ben-2');
  assert.equal((await h.meedoen(link(), 'ben-windows-claude-2-apple-codex-3')).wie, 'ben-3');
  // Ook als het langer is dan een naam bij het afkappen.
  assert.equal((await h.meedoen(link(), `zoe${'-linux-claude'.repeat(12)}`)).wie, 'zoe');
  for (const naam of ['ben-windows', 'Ben Mac', 'ben-linux-2', 'ben-windows-claude-thuis', 'ben-apple-gpt-2-x']) {
    const uit = await h.meedoen(link(), naam);
    assert.deepEqual([uit.ok, uit.reden], [false, 'naam'], naam);
    assert.match(uit.tekst, /Zet geen computer of AI in je naam/, naam);
    assert.match(await mis(sanne, 'naam', { naam }), /Zet geen computer of AI in je naam/, naam);
  }
  assert.equal((await h.meedoen(link(), 'ik ben ben-linux')).voorstel, undefined);
  assert.equal((await h.post('/host', { naam: 'kim-windows' })).json.reden, 'naam');
  assert.equal((await h.meedoen(link(), 'claudette-mac-claudette')).ok, true);
});

// Waar twee iets met dezelfde tekst zijn, staat de persoon er met de computer los naast.
test('een vreemde met het systeem in zijn naam en een computer die claude heet, lijkt niet op een ander', async (t) => {
  const { h, lobby, mis, doe, lees } = await samen(t);
  // Zo'n naam kan niet meer nieuw, maar hij kan van voor deze uitgave zijn.
  const vreemd = mens('ben-windows', 'x');
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code, undefined, { sleutel: h.sleutel(vreemd) });
  await doe(win, 'vraag', { tekst: 'van de echte', van: 'persoon' });
  assert.match(await lees(sanne), /\(persoon, ben-windows-claude\) van de echte/);
  // De botsing ontstaat pas later.
  await h.goed(vreemd, 'computers', { doe: 'erbij', deze: 'claude' });
  await doe(vreemd, 'vraag', { tekst: 'van de vreemde', van: 'persoon' });
  const dossier = await lees(sanne);
  assert.match(regels(dossier, 'van de vreemde'), /\(persoon, ben-windows\)/);
  assert.match(regels(dossier, 'van de echte'), /\(persoon, ben\)/);
  assert.match(regels(await lees(sanne, { vanaf: 1 }), 'van de echte'), /van ben \(persoon\)/);
  assert.match(await lees(win), /Jij bent ben\. Dit is computer windows-claude\./);
  assert.match(await mis(sanne, 'vraag', { tekst: 'x', voor: 'ben-windows-claude', van: 'persoon' }), /kan meer dan één persoon zijn/);
});

test('een computer die 2 heet, lijkt niet op de persoon ben-2', async (t) => {
  const { h, lobby, doe, lees, meld } = await samen(t);
  const twee = await erbij(h, lobby, 'ben');
  assert.equal(twee.email, 'ben-2');
  await h.goed(mac, 'computers', { doe: 'noem', naam: 'apple-claude', nieuw: '2' });
  await doe(mac, 'vraag', { tekst: 'van ben zelf', van: 'persoon' });
  assert.match(regels(await lees(sanne), 'van ben zelf'), /\(persoon, ben\)/);
  await meld();
  await doe(sanne, 'vraag', { tekst: 'voor de ander', voor: 'ben-2', van: 'persoon' });
  assert.match(regels(await lees(sanne), 'voor de ander'), /voor ben-2: voor de ander/);
  const stand = await meld();
  assert.equal(stand.mac.tot, 0);
  assert.equal(stand.win.tot, 0);
});

test('een bestaande persoon kim-windows-claude en een nieuwe kim op Windows lijken niet op elkaar', async (t) => {
  const { h, lobby, doe, lees } = await samen(t);
  const oud = mens('kim-windows-claude', 'x');
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code, undefined, { sleutel: h.sleutel(oud) });
  const kim = await erbij(h, lobby, 'kim', 'windows-claude');
  await doe(kim, 'vraag', { tekst: 'van nieuwe kim', van: 'persoon' });
  assert.match(regels(await lees(sanne), 'van nieuwe kim'), /\(persoon, kim\)/);
  await doe(sanne, 'vraag', { tekst: 'aan de oude', voor: 'kim-windows-claude', van: 'persoon' });
  assert.match(regels(await lees(sanne), 'aan de oude'), /voor kim-windows-claude: aan de oude/);
  assert.match(regels(await lees(oud), 'aan de oude'), /voor kim-windows-claude: /);
});

test('wie zichzelf de plek van zijn naam haalt, is op zijn oude naam nog per computer te bereiken', async (t) => {
  const h = await startHub(t);
  const venster = mens('kim-windows-claude', 'w', 'windows-claude');
  const appel = mens('kim-windows-claude', 'm', 'apple-claude');
  const lobby = await h.lobby(venster, { naam: 'p', meepraten: [sanne] });
  await h.goed(appel, 'lees', { lobby });
  await h.goed(venster, 'naam', { naam: 'kim' });
  await h.goed(sanne, 'vraag', { lobby, tekst: 'naar windows', voor: 'kim-windows-claude', van: 'persoon' });
  await h.goed(appel, 'noteer', { lobby, soort: 'verdeling', tekst: 'taak daar', wie: 'kim-windows-claude', van: 'persoon' });
  const dossier = await h.goed(sanne, 'lees', { lobby });
  assert.match(regels(dossier, 'naar windows'), /voor kim-windows-claude: /);
  assert.match(regels(dossier, 'taak daar'), /\) kim-windows-claude \[/);
});

test('een taakbericht houdt wie en waarheen van toen, een vraag toont de computer van nu', async (t) => {
  const { h, doe, lees } = await samen(t);
  await doe(sanne, 'vraag', { tekst: 'draait het', voor: 'ben-windows-claude', van: 'persoon' });
  const taak = nummer(await doe(mac, 'noteer', { soort: 'verdeling', tekst: 'klus', wie: 'ben-windows-claude', van: 'persoon' }));
  await doe(mac, 'noteer', { soort: 'verdeling', nummer: taak, wie: 'ben-apple-claude', van: 'persoon' });
  await h.goed(mac, 'computers', { doe: 'noem', naam: 'windows-claude', nieuw: 'studio' });
  const oud = await lees(sanne, { vanaf: 1 });
  assert.match(regels(oud, 'draait het'), /voor ben-studio: draait het$/m);
  const [eerst, daarna] = oud.split('\n').filter((r) => r.includes('klus'));
  assert.match(eerst, /, voor ben: \[te doen\] klus$/);
  assert.match(daarna, /, voor ben: .*klus \| voor computer apple-claude$/);
});

test('een lange naam bij wie en voor wordt weer afgekapt als het geen handle is', async (t) => {
  const { h, lobby, doe, lees } = await samen(t);
  const heel = 'maximiliaan-sebastiaan-van-oranje-nassau-tot-lippe';
  const lang = await erbij(h, lobby, 'maximiliaan-sebastiaan-oranj');
  await h.goed(lang, 'naam', { naam: heel.slice(0, 30) });
  const kort = mens(heel.slice(0, 40).replace(/-$/, ''), 'x');
  await h.meedoen(h.hub.sleutels.maakLink({ lobby, rol: 'meepraten', door: 'ben' }).code, undefined, { sleutel: h.sleutel(kort) });
  await doe(mac, 'noteer', { soort: 'verdeling', tekst: 'lang werk', wie: heel, van: 'persoon' });
  await doe(mac, 'vraag', { tekst: 'lange vraag', voor: heel, van: 'persoon' });
  const dossier = await lees(mac);
  assert.ok(regels(dossier, 'lang werk').includes(` ${kort.email} [`), dossier);
  assert.ok(regels(dossier, 'lange vraag').includes(`voor ${kort.email}: `), dossier);
});
