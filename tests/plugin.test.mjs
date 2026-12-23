import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { maakPluginRepo } from '../src/plugin-repo.mjs';
import { draai, heeft, project, startHub, tijdelijk } from './hulp.mjs';

const map = join(project, 'plugin');
const lees = (...pad) => JSON.parse(readFileSync(join(...pad), 'utf8'));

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
  assert.equal(manifest.userConfig.code.sensitive, true);
  assert.equal(manifest.userConfig.code.default, undefined);

  const { hub } = lees(plugin, '.mcp.json').mcpServers;
  assert.equal(hub.type, 'http');
  assert.equal(hub.url, '${user_config.hub}/mcp');
  assert.equal(hub.headers['X-Lobby-Code'], '${user_config.code}');
  assert.equal(hub.headersHelper, 'node "${CLAUDE_PLUGIN_ROOT}/wie.mjs"');

  // De prompt van de gebruiker gaat nooit naar de hub.
  const haken = lees(plugin, 'hooks', 'hooks.json').hooks;
  assert.deepEqual(Object.keys(haken), ['UserPromptSubmit', 'PostToolBatch']);
  const [tussendoor] = haken.PostToolBatch.flatMap((x) => x.hooks);
  assert.deepEqual([tussendoor.type, tussendoor.command, ...tussendoor.args], ['command', 'node', '${CLAUDE_PLUGIN_ROOT}/tussendoor.mjs']);
  assert.ok(tussendoor.timeout <= 6);
  for (const bestand of ['tussendoor.mjs', 'identiteit.mjs']) assert.ok(existsSync(join(plugin, bestand)), bestand);
  const [haak] = haken.UserPromptSubmit.flatMap((x) => x.hooks);
  assert.equal(haak.type, 'mcp_tool');
  assert.equal(haak.tool, 'nieuws');
  assert.deepEqual(haak.input, { sessie: '${session_id}', vorm: 'claude-hook' });

  assert.ok(existsSync(join(plugin, 'wie.mjs')));
  // Eén ingang; de rest gaat in gewone taal, dus de regels staan bij de tools.
  assert.deepEqual(readdirSync(join(plugin, 'skills')), ['lobby']);
  assert.match(readFileSync(join(plugin, 'skills', 'lobby', 'SKILL.md'), 'utf8'), /^disable-model-invocation: true$/m);
  const punt = readdirSync(plugin, { recursive: true }).filter((p) => /(^|\/)\./.test(p));
  assert.deepEqual(punt.filter((p) => !p.startsWith('.claude-plugin') && p !== '.mcp.json'), []);
  // Het adres staat alleen in de kloon, niet in de bron.
  assert.equal(lees(map, '.claude-plugin', 'plugin.json').userConfig.hub.default, 'http://127.0.0.1:4817');
});

test('opdracht, prompt en link zonder code', () => {
  const adres = 'https://lobby.voorbeeld.nl';
  const repo = maakPluginRepo({ adres, map });
  const opdracht = `claude plugin install lobby --marketplace ${adres}/plugin.git --config hub=${adres}`;
  const prompt = `Installeer de lobby-plugin van ${adres} op deze computer. Vraag mij eerst of het mag. Voer dan uit:\n\n${opdracht}\n\nZeg daarna dat ik een nieuwe sessie moet beginnen. Vraag niet om een uitnodigingscode en laat mij die niet in dit gesprek zetten.`;
  assert.equal(repo.marketplace, 'lobby-lobby-voorbeeld-nl');
  assert.equal(repo.opdracht, opdracht);
  assert.equal(repo.prompt, prompt);
  assert.equal(repo.link, `claude://code/new?q=${encodeURIComponent(prompt)}`);
  assert.equal(repo.codeOpdracht,
    'read -rs C; printf \'{"code":"%s"}\' "$C" | claude plugin configure lobby@lobby-lobby-voorbeeld-nl --values-stdin; unset C');
  assert.doesNotMatch(decodeURIComponent(repo.link), /lob_|code=|--config code/);
});

test('een IPv6-adres staat tussen aanhalingstekens', () => {
  const adres = 'https://[2001:db8::1]:8443';
  const repo = maakPluginRepo({ adres, map });
  assert.equal(repo.opdracht, `claude plugin install lobby --marketplace '${adres}/plugin.git' --config 'hub=${adres}'`);
  assert.match(repo.marketplace, /^lobby-[a-z0-9-]*[a-z0-9]$/);
});

test('wie.mjs met LOBBYTEST_MAP blijft in die map', async (t) => {
  const thuis = tijdelijk(t);
  const testmap = join(thuis, 'test');
  mkdirSync(testmap);
  // Lokaas: dit adres mag niet gelezen worden.
  writeFileSync(join(thuis, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'fout@voorbeeld.test' } }));
  const env = { PATH: process.env.PATH, HOME: thuis, USERPROFILE: thuis, LOBBYTEST_MAP: testmap };
  const wie = async () => {
    const r = await draai(process.execPath, [join(map, 'wie.mjs')], { env });
    assert.equal(r.code, 0, r.stderr);
    return JSON.parse(r.stdout);
  };

  const zonder = await wie();
  assert.equal(zonder['X-Lobby-Email'], '');
  writeFileSync(join(testmap, '.claude.json'), 'kapot{');
  assert.equal((await wie())['X-Lobby-Email'], '');
  writeFileSync(join(testmap, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'ben@voorbeeld.nl', accountUuid: 'niet-meesturen' } }));
  const met = await wie();

  assert.deepEqual(Object.keys(met).sort(), ['X-Lobby-Computer', 'X-Lobby-Computer-Id', 'X-Lobby-Email']);
  assert.equal(met['X-Lobby-Email'], 'ben@voorbeeld.nl');
  const computer = decodeURIComponent(met['X-Lobby-Computer']);
  assert.ok(computer.length > 0 && computer.length <= 60);
  assert.ok(hostname().startsWith(computer));
  assert.match(met['X-Lobby-Computer-Id'], /^[A-Za-z0-9_-]{16,64}$/);
  assert.equal(met['X-Lobby-Computer-Id'], zonder['X-Lobby-Computer-Id'], 'het kenmerk blijft gelijk');

  const bestand = join(testmap, 'lobby-computer-id');
  assert.equal(readFileSync(bestand, 'utf8').trim(), met['X-Lobby-Computer-Id']);
  if (process.platform !== 'win32') assert.equal(statSync(bestand).mode & 0o777, 0o600);
  assert.ok(!existsSync(join(thuis, '.claude')), 'niets in ~/.claude');
});

test('hulpbestanden die Claude Code zelf in de map zet, gaan niet mee', (t) => {
  const kopie = join(tijdelijk(t), 'plugin');
  cpSync(map, kopie, { recursive: true });
  mkdirSync(join(kopie, '.claude-plugin', 'types'), { recursive: true });
  writeFileSync(join(kopie, '.claude-plugin', 'types', 'index.d.ts'), 'x');
  writeFileSync(join(kopie, 'tsconfig.json'), '{}');
  const refs = (m) => maakPluginRepo({ adres: 'http://127.0.0.1:4817', map: m });
  assert.equal(refs(kopie).commit, refs(map).commit);
  assert.ok(refs(map).commit);
});
