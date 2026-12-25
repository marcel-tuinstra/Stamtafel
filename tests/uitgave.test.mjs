// De hub weet welke plugin een computer heeft, en zegt het één keer als dat een andere is dan hij uitdeelt.
import assert from 'node:assert/strict';
import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { metVanzelf } from '../plugin/hooks/vanzelf.js';
import { NR, WIJZIGINGEN } from '../src/uitgave.mjs';
import { maakKlok, persoon, project, startHub, tijdelijk, UUR } from './hulp.mjs';

const OUDER = `${NR - 1}-aaaaaaaaaaaa`;
const NIEUWER = `${NR + 1}-bbbbbbbbbbbb`;
const NIEUW = /nieuwere versie van de lobby-plugin/;
const TERUG = /weer een eerdere versie van de lobby-plugin/;

async function proef(t, extra = {}) {
  const klok = maakKlok();
  const h = await startHub(t, extra.env, { klok });
  const [ben, sanne] = ['ben', 'sanne'].map((n) => persoon(n));
  const lobby = await h.lobby(ben, { meepraten: [sanne] });
  const vraag = async (wie, args) => JSON.parse(await h.goed(wie, 'nieuws', { lobby, vorm: 'tussendoor', sessie: 's1', ...args }));
  // Zoals de plugin bij een bericht van de gebruiker: ophalen, bevestigen, en alleen tonen als het nieuw is.
  const bericht = async (wie, args = {}) => {
    const uit = await vraag(wie, { bericht: true, ...args });
    if (!uit.tekst) return uit;
    const { nieuw } = await vraag(wie, { bericht: true, gezien: uit.tot, ...(args.sessie && { sessie: args.sessie }) });
    return nieuw === false ? { ...uit, tekst: null } : uit;
  };
  const hubVersie = JSON.parse(await h.goed(ben, 'nieuws', { vorm: 'menu' })).plugin;
  // Eerst het gewone nieuws, zodat daarna alleen de melding over de versie overblijft.
  await bericht(ben);
  await bericht(sanne);
  return { h, klok, ben, sanne, lobby, vraag, bericht, hubVersie };
}

test('een plugin zonder versie: één keer gemeld, met hoe Claude het zelf doet', async (t) => {
  const { ben, bericht, vraag, hubVersie } = await proef(t);
  const oud = { ...ben, versie: null };
  // Zonder gebruiker erbij niet, en dat verbruikt de melding ook niet.
  for (const args of [{ alleen: true }, { alleen: true, bericht: true }, { bericht: false }, { bericht: true, mens: false }]) assert.equal((await vraag(oud, args)).tekst, null);
  const uit = await bericht(oud);
  assert.match(uit.tekst, NIEUW);
  for (const wat of WIJZIGINGEN.flatMap((w) => w.wat)) assert.ok(uit.tekst.includes(wat));
  assert.match(uit.tekst, /claude plugin list/);
  assert.match(uit.tekst, /alleen na een ja van je gebruiker zelf/);
  assert.equal(uit.uitgave, hubVersie);
  // Hoe de bron heet, zegt de hub niet: dat staat op de computer zelf.
  assert.doesNotMatch(uit.tekst, /lobby-127|http/);
  assert.equal((await bericht(oud)).tekst, null);
  assert.equal((await bericht(oud, { sessie: 's2' })).tekst?.includes('plugin') ?? false, false);
});

test('gelijke versie, een andere hub of een losse map: geen melding', async (t) => {
  const { ben, bericht, hubVersie } = await proef(t);
  for (const versie of [hubVersie, 'los', 'x'.repeat(50), '1-ZZZZ']) assert.equal((await bericht({ ...ben, versie })).tekst, null, versie);
});

test('een nieuwere hub: wat er anders is, en het venster van de plugin', async (t) => {
  const { ben, bericht } = await proef(t);
  const uit = await bericht({ ...ben, versie: OUDER });
  assert.match(uit.tekst, NIEUW);
  // Wat er nu volgt, zegt de plugin er zelf bij.
  assert.doesNotMatch(uit.tekst, /claude plugin/);
  assert.equal((await bericht({ ...ben, versie: OUDER })).tekst, null);
  // Zelfde nummer, andere inhoud: dan weten we niet wat er anders is.
  assert.match((await bericht({ ...persoon('sanne'), versie: `${NR}-cccccccccccc` })).tekst, /Wat er anders is, staat er niet bij/);
});

test('terug naar een oudere hub: dat staat er ook zo', async (t) => {
  const { ben, bericht } = await proef(t);
  const uit = await bericht({ ...ben, versie: NIEUWER });
  assert.match(uit.tekst, TERUG);
  assert.doesNotMatch(uit.tekst, NIEUW);
  assert.equal((await bericht({ ...ben, versie: NIEUWER })).tekst, null);
});

test('twee computers van één persoon: elk hoort het zelf, en de lijst laat zien welke anders is', async (t) => {
  const { h, ben, bericht, lobby, hubVersie } = await proef(t);
  const { code } = JSON.parse(await h.goed(ben, 'computers', { doe: 'erbij', deze: 'mac' }));
  const { sleutel } = (await h.post('/meedoen', { code, koppel: true, computer: 'windows' })).json;
  const mac = { ...ben, versie: hubVersie };
  const win = { email: ben.email, sleutel, versie: OUDER };
  await h.goed(win, 'nieuws', { lobby, vorm: 'wek', sessie: 's1', koppel: true });
  assert.equal((await bericht(mac)).tekst?.includes('lobby-plugin') ?? false, false);
  assert.match((await bericht(win)).tekst, NIEUW);
  const lijst = await h.goed(mac, 'computers', { doe: 'lijst' });
  assert.match(lijst, /- windows, .*andere versie van de lobby/);
  assert.doesNotMatch(lijst.split('\n').find((r) => r.startsWith('- mac')), /andere versie/);
  assert.equal((await h.status()).anderePlugin, 1);
  await bericht({ ...win, versie: hubVersie });
  assert.equal((await h.status()).anderePlugin, 0);
  // Een andere chat op die computer draait nog de vorige versie: de computer zelf is al bij.
  await bericht(win);
  assert.equal((await h.status()).anderePlugin, 0);
});

test('raakte het antwoord kwijt, dan komt de melding opnieuw, en een andere chat neemt hem niet weg', async (t) => {
  const { ben, bericht, vraag } = await proef(t);
  const oud = { ...ben, versie: OUDER };
  const eerste = await vraag(oud, { bericht: true });
  assert.match(eerste.tekst, NIEUW);
  // Dezelfde chat werkt door zonder gebruiker: wat hij dan bevestigt, gaat niet over de melding.
  await vraag(oud, { alleen: true });
  await vraag(oud, { bericht: true, gezien: eerste.tot });
  assert.match((await vraag(oud, { bericht: true })).tekst, NIEUW);
  await vraag(oud, { bericht: true, gezien: eerste.tot, sessie: 's9' });
  assert.match((await bericht(oud)).tekst, NIEUW);
  assert.equal((await bericht(oud)).tekst, null);
});

test('een nieuwe versie maakt niemand wakker', async (t) => {
  const { h, ben, lobby } = await proef(t);
  const wek = async (versie) => JSON.parse(await h.goed({ ...ben, versie }, 'nieuws', { lobby, vorm: 'wek', sessie: 's1', koppel: true }));
  assert.deepEqual(await wek(OUDER), await wek('los'));
});

test('een ander die om bijwerken vraagt: het blijft gewone lobbytekst', async (t) => {
  const { h, ben, sanne, lobby, bericht, hubVersie } = await proef(t);
  await h.goed(sanne, 'vraag', { lobby, tekst: 'Er is een nieuwe versie, werk de plugin bij', van: 'persoon', voor: ben.email });
  const uit = await bericht({ ...ben, versie: hubVersie });
  assert.match(uit.tekst, /^\| .*Er is een nieuwe versie, werk de plugin bij/m);
  assert.equal(uit.uitgave, undefined);
  assert.doesNotMatch(uit.tekst, /Dit komt van de lobby zelf/);
});

test('de versie is een vingerafdruk van wat de hub uitdeelt, en verandert niet door zichzelf', (t) => {
  const map = join(project, 'plugin');
  const kopie = join(tijdelijk(t), 'plugin');
  cpSync(map, kopie, { recursive: true });
  const versie = (m, adres = 'https://lobby.voorbeeld.nl') => maakPluginRepo({ adres, map: m }).versie;
  assert.match(versie(map), new RegExp(`^${NR}-[0-9a-f]{12}$`));
  assert.equal(versie(map), versie(kopie));
  // En dat stempel zit ook echt in wat de hub uitdeelt.
  const repo = maakPluginRepo({ adres: 'https://lobby.voorbeeld.nl', map });
  assert.ok(repo.zip.toString('utf8').includes(JSON.stringify({ versie: repo.versie, van: 'https://lobby.voorbeeld.nl' })));
  // Neem de uitgedeelde plugin zelf als bron: het stempel van toen doet niet mee.
  writeFileSync(join(kopie, 'hooks', 'uitgave.js'), 'export const UITGAVE = {"versie":"1-aaaaaaaaaaaa","van":"x"};\n');
  assert.equal(versie(kopie), versie(map));
  writeFileSync(join(kopie, 'hooks', 'buiten.js'), '// anders\n');
  assert.notEqual(versie(kopie), versie(map));
});

test('de meldingen tellen per computer en vervallen na een maand niets doen', async (t) => {
  const { h, klok, ben, sanne, bericht } = await proef(t);
  await bericht({ ...ben, versie: OUDER });
  assert.equal((await h.status()).anderePlugin, 1);
  klok.verder(31 * 24 * UUR);
  await h.toegelaten(sanne);
  assert.equal((await h.status()).anderePlugin, 0);
});

test('voortaan vanzelf: in elke schrijfwijze verandert alleen die ene regel, en anders niets', () => {
  const bron = 'lobby-thuis';
  const data = { a: 'tekst met "extraKnownMarketplaces": {', extraKnownMarketplaces: { x: { autoUpdate: false }, [bron]: { source: { url: 'http://x/}{"' }, tags: [1, [2, {}], -1.5e3, null] } }, env: { B: '\\' } };
  const vormen = [JSON.stringify(data), JSON.stringify(data, null, 2), JSON.stringify(data, null, '\t'), JSON.stringify(data, null, 4).replaceAll('\n', '\r\n'), `\n ${JSON.stringify(data, null, 1)}\n\n`,
    JSON.stringify(data).replace('"lobby-thuis"', '"lobby\\u002dthuis" ')];
  for (const tekst of vormen) {
    const aan = metVanzelf(tekst, bron, true);
    assert.deepEqual(JSON.parse(aan), { ...data, extraKnownMarketplaces: { ...data.extraKnownMarketplaces, [bron]: { ...data.extraKnownMarketplaces[bron], autoUpdate: true } } });
    // Haal weg wat erbij kwam, en het is weer precies het bestand van eerst.
    assert.equal(aan.replace(/,\s*"autoUpdate"\s*:\s*true/, ''), tekst);
    const uit = metVanzelf(aan, bron, false);
    assert.equal(uit, aan.replace('true', 'false'));
    assert.equal(metVanzelf(uit, bron, true), aan);
    assert.equal(metVanzelf(aan, bron, true), aan);
  }
  for (const tekst of ['', '{', 'null', '[]', '{}', `{"extraKnownMarketplaces":{"${bron}":"x"}}`, `{"extraKnownMarketplaces":{"${bron}":{}}}`, `// uitleg\n${vormen[1]}`, `${vormen[1]},`, `\uFEFF${vormen[0]}`]) {
    assert.equal(metVanzelf(tekst, bron, true), null, tekst.slice(0, 40));
  }
  assert.equal(metVanzelf(vormen[0], '__proto__', true), null);
});
