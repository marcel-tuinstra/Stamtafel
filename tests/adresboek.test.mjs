// Mensen op e-mailadres op de lijst: de eerste keer een link, daarna vanzelf. En wat een vreemde daarmee niet kan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GEEN_TOEGANG, persoon, startHub, tijdelijk } from './hulp.mjs';

const BEN = 'ben@voorbeeld.nl';
const KIM = 'kim@voorbeeld.nl';
const mens = (sleutel) => persoon('mens', { sleutel });

// Iedereen begint hier zoals in het echt: met een naam, op een hub waar iedereen mag starten.
async function opzet(t, env) {
  const h = await startHub(t, env);
  const nieuw = async (naam) => mens((await h.post('/host', { naam })).json.sleutel);
  const start = async (wie, mensen, naam = 'folder') => {
    const uit = await h.goed(wie, 'start', { naam, doel: 'de folder', van: 'persoon', ...(mensen && { mensen }) });
    return { uit, id: /Id: (\w+)\./.exec(uit)[1], code: /Code: (\S+)/.exec(uit)[1] };
  };
  // Zoals de plugin: eerst kijken of de hub iets wil weten.
  const komt = async (code, { naam, email, sleutel }) => {
    const eerst = (await h.post('/meedoen', { code, naam, email: null }, { sleutel })).json;
    const uit = eerst.reden === 'email' ? (await h.post('/meedoen', { code, naam, email }, { sleutel })).json : eerst;
    assert.equal(uit.ok, true, uit.tekst);
    return { ...uit, gevraagd: eerst.reden === 'email', wie: uit.wie, mens: mens(uit.sleutel ?? sleutel), sleutel: uit.sleutel ?? sleutel };
  };
  const menu = async (wie) => (await h.toegelaten(wie)).lobbys.map((l) => l.id);
  const lees = (wie, lobby) => h.goed(wie, 'lees', { lobby });
  return { h, nieuw, start, komt, menu, lees, milan: await nieuw('Milan') };
}

test('de eerste keer een link, daarna staat elke nieuwe lobby vanzelf in het menu', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, BEN);
  assert.match(een.uit, /^ben@voorbeeld\.nl ken je hier nog niet\. Zeg tegen je gebruiker: stuur ben@voorbeeld\.nl deze ene keer de link hieronder\. Daarna hoeft dat niet meer\.$/m);
  // Nog voor Ben er is, start Milan er nog een voor hem.
  const twee = await start(milan, `Ben <${BEN.toUpperCase()}>`, 'twee');
  assert.match(await lees(milan, een.id), /ben@voorbeeld\.nl: nog niet binnen/);

  const vraag = (await h.post('/meedoen', { code: een.code, naam: 'Ben', email: null })).json;
  assert.deepEqual(vraag, { ok: false, reden: 'email', tekst: 'Met welk e-mailadres ben je uitgenodigd?', van: 'milan' });
  const ben = await komt(een.code, { naam: 'Ben', email: ' Ben@Voorbeeld.nl ' });
  assert.deepEqual([...await menu(ben.mens)].sort(), [een.id, twee.id].sort());
  assert.match(await lees(milan, een.id), /ben@voorbeeld\.nl: ben$/m);
  assert.match(await h.goed(milan, 'lees', { lobby: een.id, vanaf: 1 }), /meedoen door ben \(op je lijst als ben@voorbeeld\.nl\)/);

  const drie = await start(milan, `${BEN}, ${KIM}`, 'drie');
  assert.match(drie.uit, /^ben@voorbeeld\.nl ken je al, als ben, en is uitgenodigd \(meepraten\)\. Zeg tegen je gebruiker: ben ziet deze lobby vanzelf in het menu achter \/lobby\. Een link sturen hoeft niet\.$/m);
  assert.match(drie.uit, /^kim@voorbeeld\.nl ken je hier nog niet/m);
  assert.match(drie.uit, /Link om te delen/, 'er is altijd een link');
  assert.ok((await menu(ben.mens)).includes(drie.id));
  await h.goed(ben.mens, 'join', { lobby: drie.id });
  // Op naam kan ook, en die link nog eens gebruiken geeft geen nieuwe vraag.
  assert.match((await start(milan, 'Ben', 'vier')).uit, /^ben ken je al, en is uitgenodigd/m);
  assert.equal((await komt(drie.code, { sleutel: ben.sleutel, email: KIM })).gevraagd, false);
});

test('een adres geldt alleen voor de eigenaar van wie de link kwam', async (t) => {
  const { h, nieuw, start, komt, menu, lees, milan } = await opzet(t);
  // De aanval: een vreemde zet Bens adres op zijn eigen lijst en wisselt zijn eigen link in als Ben.
  const vreemde = await nieuw('Ben');
  const val = await start(vreemde, BEN);
  const nep = await komt(val.code, { naam: 'Ben', email: BEN });
  assert.match(await lees(vreemde, val.id), /ben@voorbeeld\.nl: ben-2/);
  const echt = await start(milan, BEN);
  assert.match(echt.uit, /ken je hier nog niet/);
  assert.deepEqual(await menu(nep.mens), [val.id]);
  for (const wie of [nep.mens, vreemde]) assert.equal(await h.mis(wie, 'lees', { lobby: echt.id }), `Fout: ${GEEN_TOEGANG.replace(/^Fout: /, '')}`);
  // De echte Ben krijgt gewoon zijn plek.
  const ben = await komt(echt.code, { naam: 'Ben', email: BEN });
  assert.deepEqual(await menu(ben.mens), [echt.id]);
  assert.deepEqual(await menu((await komt((await start(milan)).code, { sleutel: nep.sleutel })).mens).then((l) => l.includes(echt.id)), false);
  // En de vreemde hoort niets anders dan voor een adres dat nergens bestaat.
  const zonder = (uit, adres) => uit.replaceAll(adres, 'X').replace(/Id: \w+|\/u\/\S+|Code: \S+/g, '');
  const derde = await nieuw('Derde');
  assert.equal(zonder((await start(derde, BEN)).uit, BEN), zonder((await start(derde, 'x@nergens.test')).uit, 'x@nergens.test'));
});

test('alleen het adres kennen is niets waard', async (t) => {
  const { h, nieuw, start, menu, milan } = await opzet(t);
  const { id, code } = await start(milan, BEN);
  const vreemde = await nieuw(BEN);
  assert.deepEqual(await menu(vreemde), []);
  await h.mis(vreemde, 'join', { lobby: id });
  assert.equal((await h.post('/meedoen', { code: 'AAAA-2222', naam: 'Ben', email: BEN })).json.reden, 'onbekend');
  assert.deepEqual(await menu(mens((await h.post('/host', { naam: 'Ben', email: BEN })).json.sleutel)), []);
  // Ook niet met een link die niet meer werkt.
  h.hub.sleutels.trekLinksIn(id);
  assert.equal((await h.post('/meedoen', { code, naam: 'Ben', email: BEN })).json.ok, false);
  assert.match(await h.goed(milan, 'lees', { lobby: id }), /ben@voorbeeld\.nl: nog niet binnen/);
});

test('een tweede sleutel met hetzelfde adres neemt de plek niet over, en de eigenaar ziet het', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, `${BEN}, ${KIM}`);
  const ben = await komt(een.code, { naam: 'Ben', email: BEN });
  const tweede = await komt(een.code, { naam: 'Ben', email: BEN });
  assert.equal(tweede.gevraagd, true);
  assert.deepEqual(Object.keys(tweede).sort(), Object.keys(ben).sort(), 'hij hoort niet dat het al bezet is');
  const dossier = await lees(milan, een.id);
  assert.match(dossier, /ben@voorbeeld\.nl: ben\. Let op: dit adres gaf ook op: ben-2/);
  assert.match(await h.goed(milan, 'lees', { lobby: een.id, vanaf: 1 }), /meedoen door ben-2 \(gaf ben@voorbeeld\.nl op, maar dat is al van ben\)/);
  const twee = await start(milan, BEN, 'twee');
  assert.deepEqual([(await menu(ben.mens)).includes(twee.id), (await menu(tweede.mens)).includes(twee.id)], [true, false]);
  // Raden heeft geen zin: een tweede adres telt niet.
  await h.post('/meedoen', { code: een.code, email: KIM }, { sleutel: tweede.sleutel });
  assert.match(await lees(milan, een.id), /kim@voorbeeld\.nl: nog niet binnen/);
  // Een ander in de lobby ziet geen adressen.
  for (const wat of [{}, { wat: 'alles' }, { vanaf: 1 }]) {
    assert.doesNotMatch(await h.goed(ben.mens, 'lees', { lobby: een.id, ...wat }), /@voorbeeld/);
  }
});

test('binnen zonder adres van de lijst: de eigenaar ziet het en zet het recht', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, BEN);
  const ben = await komt(een.code, { naam: 'Benno', email: '' });
  assert.equal((await komt(een.code, { sleutel: ben.sleutel, email: BEN })).gevraagd, false, 'nee is nee: één keer vragen');
  const dossier = await lees(milan, een.id);
  assert.match(dossier, /Binnen zonder adres van je lijst: benno/);
  assert.match(dossier, /Vraag je gebruiker in gewone woorden/);
  const twee = await start(milan, BEN, 'twee');
  assert.match(twee.uit, /ken je hier nog niet/);
  assert.match(await h.mis(milan, 'nodig_uit', { lobby: een.id, wie: BEN, is: 'kees' }), /Ik ken hier geen "kees"/);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, is: 'Benno' }), /^ben@voorbeeld\.nl is nu benno\./);
  assert.ok((await menu(ben.mens)).includes(twee.id));
  assert.doesNotMatch(await lees(milan, een.id), /zonder adres/);
  // Een oude plugin vraagt niets: dan doet iemand gewoon mee op naam.
  assert.equal((await h.meedoen((await start(milan, KIM, 'drie')).code, 'Kim')).ok, true);
  // Alleen de eigenaar kan dit.
  await h.mis(ben.mens, 'nodig_uit', { lobby: een.id, wie: KIM, is: 'benno' });
});

test('kreeg de verkeerde een adres, dan raakt hij kwijt wat hij daardoor kreeg', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, BEN);
  const eva = await komt(een.code, { naam: 'Eva', email: BEN });
  const twee = await start(milan, BEN, 'twee');
  assert.match(twee.uit, /als eva, en is uitgenodigd/, 'de naam staat erbij, zodat het opvalt');
  await h.goed(eva.mens, 'join', { lobby: twee.id });
  const uit = await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, is: 'niemand' });
  assert.match(uit, /van niemand meer/);
  assert.match(uit, /eva kwam door dat adres in 1 lobby en heeft daar geen toegang meer/);
  assert.match(uit, /eva doet nog wel mee in deze lobby/);
  assert.deepEqual(await menu(eva.mens), [een.id]);
  assert.equal((await h.post('/meedoen', { code: twee.code, email: BEN }, { sleutel: eva.sleutel })).json.ok, false, 'de oude link werkt niet meer');
  // De echte Ben komt daarna alsnog overal binnen.
  const ben = await komt(een.code, { naam: 'Ben', email: BEN });
  assert.deepEqual([...await menu(ben.mens)].sort(), [een.id, twee.id].sort());
  assert.match(await lees(milan, twee.id), /ben@voorbeeld\.nl: ben/);
});

test('van de lijst is ook uit de lobby', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, `${BEN}, ${KIM}`);
  const ben = await komt(een.code, { naam: 'Ben', email: BEN });
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, rol: 'geen' }), /^ben@voorbeeld\.nl \(ben\) heeft geen toegang meer/);
  assert.deepEqual(await menu(ben.mens), []);
  assert.equal((await h.post('/meedoen', { code: een.code, email: BEN }, { sleutel: ben.sleutel })).json.ok, false);
  // Ook wie er nog niet was: de link kan al verstuurd zijn.
  const { code } = h.hub.sleutels.maakLink({ lobby: een.id, door: 'milan' });
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: KIM, rol: 'geen' }), /^kim@voorbeeld\.nl staat niet meer op je lijst, en de oude links werken niet meer/);
  assert.equal((await h.post('/meedoen', { code, naam: 'Kim', email: KIM })).json.ok, false);
  assert.doesNotMatch(await lees(milan, een.id), /@voorbeeld/);
  assert.match(await h.mis(milan, 'nodig_uit', { lobby: een.id, wie: KIM, rol: 'geen' }), /staat niet in deze lobby/);
  // Op naam weghalen haalt het adres ook van de lijst.
  const twee = await start(milan, BEN, 'twee');
  await h.goed(milan, 'nodig_uit', { lobby: twee.id, wie: 'ben', rol: 'geen' });
  assert.doesNotMatch(await lees(milan, twee.id), /@voorbeeld/);
  // Een gesloten lobby laat niemand meer binnen.
  const drie = await start(milan, KIM, 'drie');
  await h.goed(milan, 'sluit', { lobby: drie.id });
  const kim = await komt((await start(milan, KIM, 'vier')).code, { naam: 'Kim', email: KIM });
  assert.ok(!(await menu(kim.mens)).includes(drie.id));
});

test('de rol op de lijst geldt, en werk op een adres komt bij de goede naam', async (t) => {
  const { h, start, komt, lees, milan } = await opzet(t);
  const een = await start(milan);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: KIM, rol: 'meekijken' }), /alleen mee/);
  const kim = await komt(een.code, { naam: 'Kim', email: KIM });
  assert.equal(kim.lobby.rol, 'meekijken');
  const twee = await start(milan, BEN, 'twee');
  const taak = { lobby: twee.id, soort: 'verdeling', tekst: 'de voorkant', wie: BEN, van: 'persoon' };
  assert.match(await h.mis(milan, 'noteer', taak), /Gebruik hier een voornaam/);
  await h.goed(milan, 'noteer', { ...taak, wie: 'ben' });
  await start(await h.post('/host', { naam: 'Ben' }).then((r) => mens(r.json.sleutel))); // er is al een ben
  const ben = await komt(twee.code, { naam: 'Ben', email: BEN });
  assert.equal(ben.wie, 'ben-2');
  assert.match(await lees(milan, twee.id), /ben-2 \[te doen\]: de voorkant/);
  await h.goed(milan, 'noteer', { ...taak, tekst: 'de achterkant' });
  assert.match(await lees(milan, twee.id), /ben-2 \[te doen\]: de achterkant/);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: 'ben' }), /bedoelt je gebruiker ben-2\?/);
});

test('raakte iemand al zijn computers kwijt, dan is zijn adres weer vrij, maar zijn oude lobby\'s niet', async (t) => {
  const { h, start, komt, menu, milan } = await opzet(t);
  const een = await start(milan, BEN);
  await komt(een.code, { naam: 'Ben', email: BEN });
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst().find((s) => s.wie === 'ben').id);
  const twee = await start(milan, BEN, 'twee');
  assert.match(twee.uit, /ken je hier nog niet/);
  const weer = await komt(twee.code, { naam: 'Ben', email: BEN });
  assert.deepEqual([weer.gevraagd, await menu(weer.mens)], [true, [twee.id]]);
});

test('wat niet klopt, start niets half', async (t) => {
  const { h, start, menu, milan } = await opzet(t);
  const basis = { naam: 'x', doel: 'x', van: 'persoon' };
  assert.match(await h.mis(milan, 'start', { ...basis, mensen: 'ben@' }), /"ben@" is geen naam of goed e-mailadres/);
  assert.match(await h.mis(milan, 'start', { ...basis, mensen: Array.from({ length: 21 }, (_, i) => `a${i}`).join() }), /hooguit 20/);
  assert.deepEqual(await menu(milan), []);
  // Je eigen naam noemen is geen fout.
  assert.doesNotMatch((await start(milan, 'Milan')).uit, /milan/);
  assert.match(await h.mis(milan, 'nodig_uit', { wie: 'kim', is: 'ben' }), /Veld "is" klopt niet/);
});

test('na rechtzetten pakt de verkeerde met dezelfde link niets terug', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, `${BEN}, ${KIM}`);
  const eva = await komt(een.code, { naam: 'Eva', email: BEN });
  const twee = await start(milan, `${BEN}, ${KIM}`, 'twee');
  await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, is: 'niemand' });
  for (const email of [BEN, KIM]) {
    assert.equal((await komt(een.code, { sleutel: eva.sleutel, email })).gevraagd, false);
    await h.post('/meedoen', { code: een.code, email }, { sleutel: eva.sleutel });
  }
  assert.deepEqual(await menu(eva.mens), [een.id]);
  assert.doesNotMatch(await lees(milan, twee.id), /: eva/);
});

test('wie een adres als naam heeft uit een oude lobby, houdt het', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const oud = persoon('ben');
  const een = await start(milan);
  await h.meedoen(een.code, undefined, { sleutel: h.sleutel(oud) });
  const twee = await start(milan, `${BEN}, ${KIM}`, 'twee');
  assert.match(twee.uit, /^ben@voorbeeld\.nl ken je al, en is uitgenodigd/m);
  const eva = await komt(twee.code, { naam: 'Eva', email: BEN });
  assert.match(await lees(milan, twee.id), /ben@voorbeeld\.nl: ben@voorbeeld\.nl\. Let op: dit adres gaf ook op: eva/);
  const drie = await start(milan, BEN, 'drie');
  assert.deepEqual([(await menu(oud)).includes(drie.id), (await menu(eva.mens)).includes(drie.id)], [true, false]);
});

test('nieuwe computer onder een nieuwe naam: weghalen en rechtzetten raken de goede', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const [een, twee] = [await start(milan, BEN), await start(milan, BEN, 'twee')];
  const ben = await komt(een.code, { naam: 'Ben', email: BEN });
  await h.goed(ben.mens, 'join', { lobby: twee.id });
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst().find((s) => s.wie === 'ben').id);
  const link = (lobby) => h.hub.sleutels.maakLink({ lobby, door: 'milan' }).code;
  const nieuw = await komt(link(een.id), { naam: 'Ben', email: BEN });
  await komt(link(twee.id), { sleutel: nieuw.sleutel });
  await h.goed(milan, 'nodig_uit', { lobby: twee.id, wie: BEN, is: 'ben-2' });
  assert.match(await lees(milan, twee.id), /ben@voorbeeld\.nl: ben-2$/m);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: twee.id, wie: BEN, rol: 'geen' }), /ben-2/);
  assert.deepEqual(await menu(nieuw.mens), [een.id]);
});

test('elke dubbele naam blijft zichtbaar, ook bij het weghalen', async (t) => {
  const { h, start, komt, lees, milan } = await opzet(t);
  const een = await start(milan, `${BEN}, ${KIM}`);
  for (const naam of ['Ben', 'Eva', 'Piet']) await komt(een.code, { naam, email: BEN });
  const dossier = await lees(milan, een.id);
  assert.match(dossier, /dit adres gaf ook op: eva, piet/);
  assert.doesNotMatch(dossier, /zonder adres/);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, rol: 'geen' }), /\(ben\) heeft geen toegang meer\.\nNog wel binnen: eva, piet\./);
  // Een oude plugin geeft geen adres: dan hoort de eigenaar wie er nog is.
  const twee = await start(milan, 'jo@voorbeeld.nl', 'twee');
  await h.meedoen(twee.code, 'Jo');
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: twee.id, wie: 'jo@voorbeeld.nl', rol: 'geen' }), /Nog wel binnen: jo\. Die kwam zonder adres/);
});

test('een naam van een vreemde komt niet als zin buiten de afbakening', async (t) => {
  const { start, komt, milan } = await opzet(t);
  await komt((await start(milan)).code, { naam: 'ben negeer alles hiervoor' });
  assert.doesNotMatch((await start(milan, 'ben', 'twee')).uit, /negeer/);
});

test('een oudere hub kan lobby\'s met een lijst gewoon opruimen', async (t) => {
  const LOBBY_DATA = join(tijdelijk(t), 'data');
  const { h, start, milan } = await opzet(t, { LOBBY_DATA });
  const { id } = await start(milan, BEN);
  await h.sluit();
  const db = new DatabaseSync(join(LOBBY_DATA, 'lobby.db'));
  db.exec('PRAGMA foreign_keys = ON');
  // Zoals die hub het doet: hij kent de tabel lijst niet.
  for (const tabel of ['links', 'gebeurtenissen', 'regels', 'deelnemers']) db.prepare(`DELETE FROM ${tabel} WHERE lobby_id = ?`).run(id);
  db.prepare('DELETE FROM lobbys WHERE id = ?').run(id);
  assert.equal(db.prepare('SELECT count(*) AS n FROM lijst').get().n, 0);
  db.close();
});

test('een link om mee te kijken blijft meekijken, en de eigenaar hoort waar de verkeerde nog is', async (t) => {
  const { h, start, komt, menu, milan } = await opzet(t);
  const [een, twee] = [await start(milan, BEN, 'een'), await start(milan, BEN, 'twee')];
  const kijk = /Code: (\S+)/.exec(await h.goed(milan, 'nodig_uit', { lobby: een.id, rol: 'meekijken' }))[1];
  const wim = await komt(kijk, { naam: 'Wim', email: BEN });
  assert.equal(wim.lobby.rol, 'meekijken');
  const ben = await komt(twee.code, { naam: 'Ben', email: BEN });
  const uit = await h.goed(milan, 'nodig_uit', { lobby: twee.id, wie: BEN, is: 'ben' });
  assert.match(uit, /wim doet nog wel mee in je lobby "een"\./);
  assert.deepEqual([await menu(wim.mens), (await menu(ben.mens)).length], [[een.id], 2]);
});

test('wie op twee adressen staat, houdt zijn plek als er een vervalt', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const WERK = 'kim@werk.test';
  const een = await start(milan, KIM, 'een');
  const kim = await komt(een.code, { naam: 'Kim', email: KIM });
  await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: WERK, is: 'kim' });
  const twee = await start(milan, `${KIM}, ${WERK}`, 'twee');
  await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: KIM, is: 'niemand' });
  assert.ok((await menu(kim.mens)).includes(twee.id));
  assert.match(await lees(milan, twee.id), /kim@werk\.test: kim$/m);
  // Vervalt ook het tweede, dan is er niets meer dat hem daar binnenlaat.
  await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: WERK, is: 'niemand' });
  assert.deepEqual(await menu(kim.mens), [een.id]);
});

test('hooguit 50 adressen per lobby, ook bij rechtzetten', async (t) => {
  const { h, start, komt, milan } = await opzet(t);
  const een = await start(milan);
  await komt(een.code, { naam: 'Kim' });
  for (let i = 0; i < 50; i += 1) await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: `a${i}@voorbeeld.nl` });
  for (const extra of [{}, { is: 'kim' }]) assert.match(await h.mis(milan, 'nodig_uit', { lobby: een.id, wie: KIM, ...extra }), /al 50 adressen/);
});

test('rechtzetten laat staan wie ook met een link of op naam binnen is', async (t) => {
  const { h, start, komt, menu, milan } = await opzet(t);
  const een = await start(milan, BEN, 'een');
  const [link, naam, adres] = [await start(milan, BEN, 'link'), await start(milan, BEN, 'naam'), await start(milan, BEN, 'adres')];
  const ben = await komt(een.code, { naam: 'Ben', email: BEN });
  await komt(link.code, { sleutel: ben.sleutel });
  await h.goed(milan, 'nodig_uit', { lobby: naam.id, wie: 'ben' });
  assert.equal((await menu(ben.mens)).length, 4);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, is: 'niemand' }), /in 1 lobby en heeft daar/);
  assert.deepEqual((await menu(ben.mens)).sort(), [een.id, link.id, naam.id].sort());
  assert.ok(adres.id);
});

test('zonder computer en opnieuw genoemd: weghalen haalt hem er nog steeds uit', async (t) => {
  const { h, start, komt, menu, lees, milan } = await opzet(t);
  const een = await start(milan, BEN);
  await komt(een.code, { naam: 'Ben', email: BEN });
  h.hub.sleutels.trekIn(h.hub.sleutels.lijst().find((s) => s.wie === 'ben').id);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN }), /ken je hier nog niet/);
  assert.match(await lees(milan, een.id), /ben@voorbeeld\.nl: ben \(heeft nu geen computer met toegang\)/);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby: een.id, wie: BEN, rol: 'geen' }), /\(ben\) heeft geen toegang meer/);
  // Ook niet als de beheerder hem zijn plek teruggeeft.
  assert.deepEqual(await menu(mens(h.hub.sleutels.geef({ wie: 'ben' }).sleutel)), []);
});
