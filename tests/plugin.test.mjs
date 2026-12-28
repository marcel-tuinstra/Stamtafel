// Het uitdelen van de plugin: zip, marketplace.json, git en de teksten om te installeren.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { TOOL_LIJST } from '../src/tools.mjs';
import { draai, heeft, persoon, project, startHub, tijdelijk, verzoek } from './hulp.mjs';

const map = join(project, 'plugin');
const lees = (...pad) => JSON.parse(readFileSync(join(...pad), 'utf8'));
const OPENBAAR = 'https://lobby.voorbeeld.nl';
const kopieVan = (t) => {
  const kopie = join(tijdelijk(t), 'plugin');
  cpSync(map, kopie, { recursive: true });
  return kopie;
};

// Leest een zip zonder compressie via de inhoudsopgave achterin.
function leesZip(zip) {
  const einde = zip.length - 22;
  assert.equal(zip.toString('latin1', einde, einde + 4), 'PK\x05\x06');
  const inhoud = new Map();
  let plek = zip.readUInt32LE(einde + 16);
  for (let i = 0; i < zip.readUInt16LE(einde + 10); i++) {
    const [lengte, naamLengte, lokaal] = [zip.readUInt32LE(plek + 24), zip.readUInt16LE(plek + 28), zip.readUInt32LE(plek + 42)];
    const naam = zip.toString('utf8', plek + 46, plek + 46 + naamLengte);
    const data = zip.subarray(lokaal + 30 + naamLengte, lokaal + 30 + naamLengte + lengte);
    assert.equal(crc32(data), zip.readUInt32LE(plek + 16), naam);
    inhoud.set(naam, data);
    plek += 46 + naamLengte;
  }
  return inhoud;
}

test('de zip bevat de plugin, met het adres van de hub als standaard', (t) => {
  const kopie = kopieVan(t);
  mkdirSync(join(kopie, 'types'), { recursive: true });
  writeFileSync(join(kopie, 'types', 'index.d.ts'), 'hoort erbij');
  writeFileSync(join(kopie, '.env'), 'geheim');
  const repo = maakPluginRepo({ adres: OPENBAAR, map: kopie });
  const zip = leesZip(repo.zip);
  assert.equal(JSON.parse(zip.get('.claude-plugin/plugin.json')).userConfig.hub.default, OPENBAAR);
  assert.equal(String(zip.get('types/index.d.ts')), 'hoort erbij');
  assert.deepEqual([...zip.keys()].filter((p) => /(^|\/)\./.test(p) && !p.startsWith('.claude-plugin/')), []);
  // Het adres staat alleen in wat de hub uitdeelt, niet in de bron.
  assert.equal(lees(map, '.claude-plugin', 'plugin.json').userConfig.hub.default, 'http://127.0.0.1:4817');

  const sha = createHash('sha256').update(repo.zip).digest('hex');
  assert.deepEqual(JSON.parse(repo.catalogus), {
    name: 'lobby-lobby-voorbeeld-nl', owner: { name: 'Lobby-hub' },
    plugins: [{ name: 'lobby', source: { source: 'archive', url: `${OPENBAAR}/lobby.zip?v=${sha.slice(0, 12)}`, sha256: sha } }],
  });
});

test('dezelfde inhoud geeft dezelfde bytes, hulpbestanden van Claude Code gaan niet mee', (t) => {
  const kopie = kopieVan(t);
  mkdirSync(join(kopie, '.claude-plugin', 'types'), { recursive: true });
  writeFileSync(join(kopie, '.claude-plugin', 'types', 'index.d.ts'), 'x');
  writeFileSync(join(kopie, 'tsconfig.json'), '{}');
  const repo = (m) => maakPluginRepo({ adres: OPENBAAR, map: m });
  assert.ok(repo(map).zip.equals(repo(kopie).zip));
  assert.equal(repo(map).commit, repo(kopie).commit);
  assert.equal(repo(map).catalogus, repo(kopie).catalogus);
  writeFileSync(join(kopie, 'nieuw.txt'), 'x');
  assert.notEqual(repo(map).catalogus, repo(kopie).catalogus);
});

test('unzip vindt de zip in orde', { skip: !heeft('unzip') && 'unzip ontbreekt' }, async (t) => {
  const bestand = join(tijdelijk(t), 'lobby.zip');
  writeFileSync(bestand, maakPluginRepo({ adres: OPENBAAR, map }).zip);
  const r = await draai('unzip', ['-t', bestand]);
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /warning|error:/i);
});

test('de hub geeft marketplace.json en de zip', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl', LOBBY_ADRES: OPENBAAR, LOBBY_PROXIES: '127.0.0.1' });
  const markt = await h.haal('/marketplace.json');
  assert.equal(markt.status, 200);
  assert.match(markt.koppen['content-type'], /^application\/json/);
  const [{ source }] = JSON.parse(markt.tekst).plugins;
  const zip = await verzoek(h.poort, { pad: '/lobby.zip', koppen: { host: 'lobby.voorbeeld.nl' } });
  assert.equal(zip.koppen['content-type'], 'application/zip');
  assert.equal(createHash('sha256').update(zip.body).digest('hex'), source.sha256);
});

test('git clone geeft de plugin met het adres van de hub als standaard', { skip: !heeft('git') && 'git ontbreekt' }, async (t) => {
  const thuis = tijdelijk(t);
  const h = await startHub(t, { LOBBY_ADRES: 'http://127.0.0.1:4999' });
  const doel = join(thuis, 'kloon');
  // Kale omgeving: geen instellingen, proxy of sleutelhanger van deze computer.
  const env = { PATH: process.env.PATH, HOME: thuis, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };
  const r = await draai('git', ['-c', 'credential.helper=', '-c', 'protocol.version=2', 'clone',
    `http://127.0.0.1:${h.poort}/plugin.git`, doel], { env });
  assert.equal(r.code, 0, r.stderr);

  const markt = lees(doel, '.claude-plugin', 'marketplace.json');
  assert.equal(markt.name, 'lobby-127-0-0-1-4999');
  assert.deepEqual(markt.plugins, [{ name: 'lobby', source: './plugins/lobby' }]);

  const plugin = join(doel, 'plugins', 'lobby');
  const manifest = lees(plugin, '.claude-plugin', 'plugin.json');
  assert.equal(manifest.name, 'lobby');
  assert.equal(manifest.userConfig.hub.default, 'http://127.0.0.1:4999');
  const punt = readdirSync(plugin, { recursive: true }).filter((p) => /(^|\/)\./.test(p));
  assert.deepEqual(punt.filter((p) => !p.startsWith('.claude-plugin')), []);
});

test('de opdracht gebruikt de zip op een https-adres buiten deze computer, en anders git', () => {
  const opdracht = (adres) => maakPluginRepo({ adres, map }).opdracht;
  const verwacht = (adres, bron) => `claude plugin install lobby --marketplace ${adres}/${bron}`;
  for (const adres of [OPENBAAR, 'https://192.168.1.10']) assert.equal(opdracht(adres), verwacht(adres, 'marketplace.json'));
  for (const adres of ['http://127.0.0.1:4817', 'https://localhost', 'http://192.168.1.10:4817']) {
    assert.equal(opdracht(adres), verwacht(adres, 'plugin.git'));
  }
});

test('de teksten om te installeren: kaal zonder link, en de uitnodiging met link en code', () => {
  const repo = maakPluginRepo({ adres: OPENBAAR, map });
  const installeer = `2. Zo niet, voer dan dit uit: ${repo.opdracht}\n   Kent de computer "claude" niet? Gebruik dan het programma uit de omgevingsvariabele CLAUDE_CODE_EXECPATH.`;
  assert.equal(repo.prompt, `Zet de lobby in mijn Claude.

Regel dit voor mij, zonder uitleg over techniek:
1. Heb je de tool mcp__lobby__lobby? Dan staat hij er al: zeg alleen "Gelukt. Typ /lobby."
${installeer}
3. Zeg daarna alleen: "Gelukt. Typ /lobby om te beginnen. Kent Claude dat nog niet? Begin dan eerst een nieuwe chat."`);
  assert.equal(repo.link, `claude://code/new?q=${encodeURIComponent(repo.prompt)}`);
  const { prompt, link } = repo.uitnodiging('K7QM-2XRD');
  assert.equal(prompt, `Ik ben uitgenodigd voor een lobby: ${OPENBAAR}/u/K7QM-2XRD

Regel dit voor mij, zonder uitleg over techniek:
1. Heb je de tool mcp__lobby__lobby? Roep die aan met {"doe":"meedoen","link":"${OPENBAAR}/u/K7QM-2XRD"}. Dan ben je klaar.
${installeer}
3. Zeg daarna alleen: "Gelukt. Kies hieronder je naam. Zie je geen vraag, typ dan /lobby ${OPENBAAR}/u/K7QM-2XRD. Kent Claude /lobby niet? Begin dan eerst een nieuwe chat."`);
  assert.equal(link, `claude://code/new?q=${encodeURIComponent(prompt)}`);
});

test('een IPv6-adres staat tussen aanhalingstekens', () => {
  const adres = 'https://[2001:db8::1]:8443';
  const repo = maakPluginRepo({ adres, map });
  assert.equal(repo.opdracht, `claude plugin install lobby --marketplace '${adres}/marketplace.json'`);
  assert.match(repo.marketplace, /^lobby-[a-z0-9-]*[a-z0-9]$/);
});

test('de pagina en de uitnodiging hebben voor Claude en Codex elk eigen stappen, per plek', async (t) => {
  const h = await startHub(t);
  const { tekst } = await h.haal('/');
  // Elke knop zegt voor welke AI hij is (data-ai) en voor welke plek (data-plek).
  const knop = (html, ai, plek) => html.match(/<(?:a|button)\b[^>]*>/g).find((x) => x.includes(`data-ai="${ai}" data-plek="${plek}"`)) ?? assert.fail(`geen knop voor ${ai} ${plek}`);
  for (const plek of ['app', 'term']) {
    assert.doesNotMatch(knop(tekst, 'claude', plek), /codex plugin|codex:\/\//i, plek);
    assert.doesNotMatch(knop(tekst, 'chatgpt', plek), /claude plugin|claude:\/\//i, plek);
  }
  assert.match(knop(tekst, 'claude', 'app'), /href="claude:\/\/code\/new\?q=/);
  assert.match(knop(tekst, 'claude', 'term'), /claude plugin install lobby --marketplace/);
  assert.match(knop(tekst, 'chatgpt', 'app'), /href="codex:\/\/new\?prompt=/);
  assert.match(knop(tekst, 'chatgpt', 'term'), /codex plugin marketplace add http:\/\/127\.0\.0\.1:4817\/codex\.git\ncodex plugin add lobby@lobby-127-0-0-1-4817/);
  assert.doesNotMatch(tekst, /koppel Codex/);

  const { code } = h.hub.sleutels.maakLink({ lobby: await h.lobby(persoon('anna')), rol: 'meepraten', door: persoon('anna').email });
  const uit = (await h.haal(`/u/${code}`)).tekst;
  const bericht = (ai) => decodeURIComponent(/href="[a-z]+:\/\/[^"]*?=([^"]*)"/.exec(knop(uit, ai, 'app'))[1]);
  for (const ai of ['claude', 'chatgpt']) assert.ok(bericht(ai).includes(`/u/${code}`), ai);
  assert.match(uit, new RegExp(`doe mee in de lobby met http://127\\.0\\.0\\.1:4817/u/${code}`));
  assert.match(uit, /plugin marketplace add http:\/\/127\.0\.0\.1:4817\/codex\.git/);
});

test('git clone van /codex.git geeft de marketplace en de plugin voor Codex', { skip: !heeft('git') && 'git ontbreekt' }, async (t) => {
  const h = await startHub(t);
  const doel = join(tijdelijk(t), 'codex');
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', NO_PROXY: '*', no_proxy: '*' };
  const r = await draai('git', ['-c', 'credential.helper=', 'clone', `http://127.0.0.1:${h.poort}/codex.git`, doel], { env });
  assert.equal(r.code, 0, r.stderr);
  const markt = lees(doel, '.agents', 'plugins', 'marketplace.json');
  assert.equal(markt.name, 'lobby-127-0-0-1-4817');
  assert.equal(markt.plugins[0].source.path, './plugins/lobby');
  const plugin = join(doel, 'plugins', 'lobby');
  assert.match(lees(plugin, '.codex-plugin', 'plugin.json').version, /^\d+\.0\.0\+[0-9a-f]{12}$/);
  assert.equal(lees(plugin, '.mcp.json').mcpServers.lobby.command, 'node');
  assert.match(readFileSync(join(plugin, 'skills', 'lobby', 'SKILL.md'), 'utf8'), /^---\nname: lobby\n/);
  const { UITGAVE } = await import(pathToFileURL(join(plugin, 'uitgave.mjs')).href);
  assert.equal(UITGAVE.van, 'http://127.0.0.1:4817');
  assert.match(UITGAVE.versie, /^codex-\d+-[0-9a-f]{12}$/);
  assert.ok(UITGAVE.tools.some((tool) => tool.name === 'lees'));
  // Alles wat erin staat is geldige JavaScript.
  for (const naam of readdirSync(plugin).filter((n) => n.endsWith('.mjs'))) {
    assert.equal((await draai(process.execPath, ['--check', join(plugin, naam)])).code, 0, naam);
  }
});

test('een computer met de plugin voor Codex wordt met zijn eigen uitgave vergeleken, niet met die van Claude', async (t) => {
  const h = await startHub(t);
  const repo = maakPluginRepo({ adres: h.instellingen.adres, map, codexMap: join(project, 'codex-plugin'), tools: TOOL_LIJST });
  const anna = persoon('anna', { versie: repo.codex.versie });
  await h.goed(anna, 'nieuws', { vorm: 'menu' });
  assert.equal((await h.status()).anderePlugin, 0);
  await h.goed(persoon('anna', { kenmerk: 'oud', versie: 'codex-1-000000000000' }), 'nieuws', { vorm: 'menu' });
  assert.equal((await h.status()).anderePlugin, 1);
});
