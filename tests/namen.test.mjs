import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { isZin, naamUitZin } from '../src/namen.mjs';
import { nummer, startHub, tijdelijk } from './hulp.mjs';

const UITLEG = 'Ik ben Kim, dit is mijn oude laptop en straks kom ik ook nog met een andere computer';
const mens = (sleutel) => ({ sleutel });

test('een zin is geen naam, een lange naam wel', () => {
  for (const naam of ['Kim', 'Jan van der Berg', 'Anna Maria van den Heuvel', 'Zoë Ünal', 'My Nguyen', 'Li En', 'Ikram', 'ben@voorbeeld.nl', 'Mac', 'Naam', '']) {
    assert.equal(isZin(naam), false, naam);
  }
  for (const zin of [UITLEG, 'ik ben Kim', 'noem me maar Kim', 'een twee drie vier vijf zes', 'x'.repeat(31), 'dit is de laptop']) assert.equal(isZin(zin), true, zin);
});

test('uit een zin komt alleen een naam als die er duidelijk staat', () => {
  assert.equal(naamUitZin(UITLEG), 'Kim');
  assert.equal(naamUitZin('noem mij maar kim-lan, dat is korter'), 'kim-lan');
  assert.equal(naamUitZin('Kim, vanaf twee computers'), 'Kim');
  assert.equal(naamUitZin('mijn naam is Zoë en ik werk op een Mac'), 'Zoë');
  for (const zin of ['ik ben met twee computers bezig', 'ik ben de eigenaar', 'Dit is een uitleg zonder naam erin', 'ik ben Claude']) assert.equal(naamUitZin(zin), null, zin);
});

test('typt iemand een uitleg bij de naamvraag, dan komt de vraag terug met een voorstel', async (t) => {
  const h = await startHub(t);
  for (const pad of ['/host', '/meedoen']) {
    const ben = await h.post('/host', { naam: `Ben ${pad.length}` });
    const start = await h.goed(mens(ben.json.sleutel), 'start', { naam: 'Folder', doel: 'x', van: 'persoon' });
    const code = /Code: (\S+)/.exec(start)[1];
    const { json } = await h.post(pad, { code, naam: UITLEG });
    assert.deepEqual(json, { ok: false, reden: 'naam', voorstel: 'Kim', tekst: 'Dit lijkt een zin en geen naam. Kies iets korts, zoals een voornaam. Bijvoorbeeld Kim.' });
    assert.equal((await h.post(pad, { code, naam: 'dit is een uitleg zonder dat er een naam in staat' })).json.voorstel, undefined);
    assert.match((await h.post(pad, { code, naam: json.voorstel })).json.wie, /^kim(-2)?$/);
  }
});

// Milan is eigenaar, Kim heeft overal iets staan. Haar oude naam is lang, zoals die van voor deze controle.
const OUD = 'ik-ben-kim-dit-is-mijn-oude-laptop-en-st';
async function opzet(t, env = {}) {
  const h = await startHub(t, env);
  const milan = mens((await h.post('/host', { naam: 'Milan' })).json.sleutel);
  const kim = mens(h.hub.sleutels.geef({ wie: OUD, host: true }).sleutel);
  const start = await h.goed(milan, 'start', { naam: 'Folder', doel: 'x', van: 'persoon', mensen: 'kim@voorbeeld.nl' });
  const lobby = /Id: ([a-z0-9]{8})\./.exec(start)[1];
  const code = /Code: (\S+)/.exec(start)[1];
  await h.post('/meedoen', { code, email: 'kim@voorbeeld.nl' }, kim);
  return { h, milan, kim, lobby, code };
}
const menu = async (h, wie) => JSON.parse(await h.goed(wie, 'nieuws', { vorm: 'menu', sessie: 's' }));

test('een andere naam gaat overal mee, en niemand raakt iets kwijt', async (t) => {
  const map = tijdelijk(t);
  const { h, milan, kim, lobby } = await opzet(t, { LOBBY_DATA: map });
  // Kim laat overal sporen na: taak, vraag, antwoord, voortgang, koppeling, eigen lobby en adresboek.
  await h.goed(kim, 'nieuws', { lobby, vorm: 'wek', sessie: 'k1', koppel: true });
  const n = nummer(await h.goed(milan, 'noteer', { lobby, soort: 'verdeling', tekst: 'de tekst', wie: OUD, van: 'persoon' }));
  await h.goed(kim, 'noteer', { lobby, soort: 'verdeling', nummer: n, stand: 'bezig', voortgang: 'half af', van: 'ai' });
  await h.goed(kim, 'nieuws', { lobby, vorm: 'wek', sessie: 'k1', opgepakt: n });
  const v = nummer(await h.goed(milan, 'vraag', { lobby, tekst: 'met foto?', voor: OUD, van: 'persoon' }));
  await h.goed(kim, 'antwoord', { lobby, nummer: v, tekst: 'ja', van: 'persoon' });
  await h.goed(kim, 'start', { naam: 'Eigen', doel: 'y', van: 'persoon', mensen: 'noor@voorbeeld.nl' });
  h.hub.sleutels.maakLink({ wie: OUD, door: 'beheerder' });

  assert.match(await h.goed(kim, 'naam', { naam: 'Kim' }), new RegExp(`^Je gebruiker heet nu kim, in al zijn lobby's\\. Eerst was dat ${OUD}\\.$`));

  // Nergens staat de oude naam nog, behalve waar de hub hem bewust onthoudt.
  const db = new DatabaseSync(`${map}/lobby.db`, { readOnly: true });
  const over = [];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
    for (const rij of db.prepare(`SELECT * FROM ${name}`).all()) {
      for (const [veld, waarde] of Object.entries(rij)) if (String(waarde).includes(OUD)) over.push(`${name}.${veld}`);
    }
  }
  db.close();
  assert.deepEqual([...new Set(over)].sort(), ['gebeurtenissen.tekst', 'hernoemd.oud']);

  assert.deepEqual((await menu(h, kim)).lobbys.map((l) => l.naam).sort(), ['Eigen', 'Folder']);
  const dossier = await h.goed(milan, 'lees', { lobby, wat: 'alles' });
  assert.match(dossier, /kim \[bezig\]: de tekst\n\| {3}voortgang \(ai, kim\)/);
  assert.match(dossier, /kim@voorbeeld\.nl: kim$/m);
  assert.match(await h.goed(milan, 'lees', { lobby, vanaf: 1 }), new RegExp(`kim heette eerst ${OUD}`));
  // Op haar oude naam komt een vraag nog goed aan.
  await h.goed(milan, 'vraag', { lobby, tekst: 'en nu?', voor: OUD, van: 'persoon' });
  assert.ok(JSON.parse(await h.goed(kim, 'nieuws', { lobby, vorm: 'wek', sessie: 'k1' })).tot > 0);
  assert.match(await h.goed(milan, 'nodig_uit', { lobby, wie: OUD, rol: 'meekijken' }), /Rol van kim/);
});

test('je neemt nooit de naam van een ander, en die van jezelf mag terug', async (t) => {
  const { h, milan, kim, lobby, code } = await opzet(t);
  assert.match(await h.mis(kim, 'naam', { naam: 'Milan' }), /milan is hier al bezet/);
  assert.match(await h.mis(kim, 'naam', { naam: 'eigenaar' }), /al bezet/);
  assert.match(await h.mis(kim, 'naam', { naam: UITLEG }), /lijkt een zin/);
  assert.match(await h.mis(kim, 'naam', { naam: '!!' }), /klopt niet/);
  await h.goed(kim, 'naam', { naam: 'Kim' });
  await h.goed(kim, 'naam', { naam: 'Kimmie' });
  // Haar oude naam blijft van haar, ook voor wie nieuw binnenkomt.
  assert.match(await h.mis(milan, 'naam', { naam: 'Kim' }), /al bezet/);
  assert.equal((await h.meedoen(code, 'Kim')).wie, 'kim-2');
  assert.match(await h.goed(kim, 'naam', { naam: 'kim' }), /heet nu kim/);
  assert.match(await h.goed(kim, 'naam', { naam: 'Kim' }), /heet al kim/);
  assert.match(await h.goed(milan, 'lees', { lobby }), /kim/);
});

test('hooguit vijf keer per dag een andere naam', async (t) => {
  const { h, kim } = await opzet(t);
  for (let i = 1; i <= 5; i += 1) await h.goed(kim, 'naam', { naam: `Kim ${i}` });
  assert.match(await h.mis(kim, 'naam', { naam: 'Kim 6' }), /vandaag al vaak/);
  h.klok.verder(25 * 60 * 60_000);
  await h.goed(kim, 'naam', { naam: 'Kim 6' });
});

test('een vreemde hoort niet hoe iemand nu heet', async (t) => {
  const { h, kim, lobby } = await opzet(t);
  await h.goed(kim, 'naam', { naam: 'Kim' });
  const vreemd = mens((await h.post('/host', { naam: 'Vreemde' })).json.sleutel);
  const start = await h.goed(vreemd, 'start', { naam: 'Val', doel: 'x', van: 'persoon', mensen: OUD });
  assert.match(start, new RegExp(`^${OUD} ken je hier nog niet`, 'm'));
  assert.doesNotMatch(start, /^kim|als kim/m);
  assert.ok(lobby);
});
