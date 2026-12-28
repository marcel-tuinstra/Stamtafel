// De tool beheer: het beheerscherm openen, een nieuwe sessie en heropenen. Alleen de eigenaar, en de link komt nooit in de lobby.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { persoon, startHub, tijdelijk } from './hulp.mjs';

const [sanne, ben, kim] = ['sanne', 'ben', 'kim'].map((n) => persoon(n));
// Sanne in een programma zonder lobby-plugin: dat stuurt geen versie mee.
const zonder = { ...sanne, versie: null };

async function proef(t, env = {}) {
  const h = await startHub(t, env);
  const lobby = await h.lobby(sanne, { naam: 'website', meepraten: [ben], meekijken: [kim] });
  const beheer = (wie, args) => h.roep({ ...wie, versie: null }, 'beheer', { lobby, ...args });
  const apart = async (args) => JSON.parse(await h.goed(sanne, 'beheer', { lobby, apart: true, ...args }));
  const binnen = async (wie) => !(await h.roep(wie, 'lees', { lobby })).isFout;
  return { h, lobby, beheer, apart, binnen };
}

test('alleen de eigenaar beheert', async (t) => {
  const { beheer, binnen } = await proef(t);
  for (const wie of [ben, kim]) {
    for (const doe of ['open', 'nieuwe_sessie', 'heropen']) {
      const uit = await beheer(wie, { doe });
      assert.equal(uit.isFout, true, uit.tekst);
      assert.match(uit.tekst, /eigenaar/);
      assert.doesNotMatch(uit.tekst, /beheer#|host-/);
    }
  }
  assert.deepEqual([await binnen(sanne), await binnen(ben), await binnen(kim)], [true, true, true]);
});

test('open geeft de geheime link, apart van wat de AI leest, en nooit in de lobby', async (t) => {
  const map = join(tijdelijk(t), 'data');
  const { h, lobby, apart } = await proef(t, { LOBBY_DATA: map });
  const { jij, ai } = await apart({ doe: 'open' });
  const link = /http:\S+\/beheer#\S+/.exec(jij)[0];
  assert.match(link, /\/beheer#[0-9A-Z]{4}-[0-9A-Z]{4}\.host(-[2-7a-z]{5}){4}$/);
  assert.match(jij, /Deel hem niet/);
  assert.doesNotMatch(ai, /beheer#|host-/);
  // Zonder plugin krijgt de AI de link, met erbij dat hij nergens anders mag.
  const kaal = await h.goed(zonder, 'beheer', { lobby, doe: 'open' });
  assert.match(kaal, /niet in de lobby[\s\S]*\/beheer#/);
  const sleutel = kaal.match(/\.(host-[2-7a-z-]+)/)[1];
  assert.doesNotMatch(await h.goed(sanne, 'lees', { lobby }), new RegExp(`beheer#|${sleutel.slice(5, 16)}`));
  const db = new DatabaseSync(join(map, 'lobby.db'), { readOnly: true });
  t.after(() => db.close());
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM gebeurtenissen').all()).includes(sleutel.slice(5, 16)));
  assert.ok(!h.logregels.join('\n').includes(sleutel.slice(5, 16)));
});

test('nieuwe sessie: alleen wie genoemd is krijgt een link terug, de rest is eruit', async (t) => {
  const { h, beheer, apart, binnen } = await proef(t);
  // Iemand noemen die er niet is: dan gebeurt er niets.
  assert.match((await beheer(sanne, { doe: 'nieuwe_sessie', mee: `${ben.email}, gast@voorbeeld.nl` })).tekst, /zit nu niet in deze lobby/);
  const namen = Array.from({ length: 21 }, (_, i) => `gast${i}@voorbeeld.nl`).join(', ');
  assert.match((await beheer(sanne, { doe: 'nieuwe_sessie', mee: namen })).tekst, /zit nu niet in deze lobby/);
  assert.deepEqual([await binnen(ben), await binnen(kim)], [true, true]);

  const { jij, ai } = await apart({ doe: 'nieuwe_sessie', mee: ben.email });
  assert.match(jij, /^Nieuwe sessie in "website"\.[\s\S]*\nBen: http:\S+\/u\/\S+$/);
  assert.match(ai, /De nieuwe sessie loopt/);
  assert.doesNotMatch(ai, /\/u\/|host-/);
  assert.deepEqual([await binnen(sanne), await binnen(ben), await binnen(kim)], [true, false, false]);
  const code = /\/u\/(\S+)/.exec(jij)[1];
  assert.equal((await h.post('/meedoen', { code }, { sleutel: h.sleutel(ben) })).json.ok, true);
  assert.equal(await binnen(ben), true);

  const leeg = await h.goed(zonder, 'beheer', { doe: 'nieuwe_sessie' });
  assert.match(leeg, /Niemand mag vanzelf weer mee/);
  assert.equal(await binnen(ben), false);
});

test('heropen zet een gesloten lobby weer open, ook zonder te zeggen welke', async (t) => {
  const { h, lobby, beheer } = await proef(t);
  assert.match((await beheer(sanne, { doe: 'heropen' })).tekst, /al open/);
  await h.goed(sanne, 'sluit', { lobby });
  assert.equal((await beheer(ben, { doe: 'heropen' })).isFout, true);
  assert.match(await h.goed(sanne, 'beheer', { doe: 'heropen' }), /"website" is weer open/);
  await h.goed(sanne, 'noteer', { lobby, soort: 'afspraak', tekst: 'weer verder', van: 'persoon' });
});

test('het menu krijgt alleen voor de eigenaar wie er meedoet, en het veld apart ziet de AI niet', async (t) => {
  const { h } = await proef(t);
  const [mijn] = (await h.toegelaten(sanne)).lobbys;
  assert.deepEqual(mijn.mensen, [ben.email, kim.email]);
  const [zijn] = (await h.toegelaten(ben)).lobbys;
  assert.equal(zijn.mensen, undefined);
  const { tools } = (await h.mcp('tools/list', {}, sanne)).json.result;
  const beheer = tools.find((x) => x.name === 'beheer');
  assert.deepEqual(Object.keys(beheer.inputSchema.properties).sort(), ['doe', 'lobby', 'mee']);
});

test('een oudere plugin krijgt geen beheerlink en start geen sessie, heropenen mag wel', async (t) => {
  const { h, lobby, binnen } = await proef(t);
  const WERK_BIJ = /eerst bijgewerkt/;
  // Uit een map zonder apart, en met een echte uitgave van voor 11. Ook als zo'n plugin apart doorgeeft.
  for (const wie of [sanne, { ...sanne, versie: '10-aaaaaaaaaaaa' }, { ...sanne, versie: 'codex-10-aaaaaaaaaaaa' }]) {
    for (const args of [{ doe: 'open' }, { doe: 'nieuwe_sessie' }, ...(wie.versie ? [{ doe: 'open', apart: true }] : [])]) {
      const uit = await h.roep(wie, 'beheer', { lobby, ...args });
      assert.match(uit.tekst, WERK_BIJ, JSON.stringify([wie.versie, args]));
      assert.doesNotMatch(uit.tekst, /beheer#|host-/);
    }
  }
  assert.equal(await binnen(ben), true);
  for (const versie of ['11-aaaaaaaaaaaa', 'codex-11-aaaaaaaaaaaa']) {
    assert.match(await h.goed({ ...sanne, versie }, 'beheer', { lobby, doe: 'open', apart: true }), /"jij"/);
  }
  await h.goed(sanne, 'sluit', { lobby });
  assert.match(await h.goed({ ...sanne, versie: '10-aaaaaaaaaaaa' }, 'beheer', { doe: 'heropen' }), /weer open/);
});

test('de beheerlink en de sleutel van de host komen nooit in een lobby', async (t) => {
  const { h, lobby, apart } = await proef(t);
  const link = /http:\S+\/beheer#\S+/.exec((await apart({ doe: 'open' })).jij)[0];
  const sleutel = link.split('.').at(-1);
  for (const wie of [sanne, ben]) {
    for (const [tool, args] of [
      ['noteer', { soort: 'afspraak', van: 'persoon', tekst: `beheer: ${link}` }],
      ['noteer', { soort: 'verdeling', van: 'ai', tekst: 'iets', voortgang: sleutel.toUpperCase() }],
      ['vraag', { van: 'ai', tekst: `klopt ${sleutel}?` }],
    ]) assert.match(await h.mis(wie, tool, { lobby, ...args }), /hoort niet in een lobby/);
  }
  assert.doesNotMatch(await h.goed(sanne, 'lees', { lobby }), /host-|beheer#/);
  // Een gewone link met beheer erin mag gewoon.
  await h.goed(sanne, 'noteer', { lobby, soort: 'afspraak', van: 'persoon', tekst: 'de knop staat op https://voorbeeld.nl/beheer#instellingen' });
});
