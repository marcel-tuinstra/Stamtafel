// Wat op een wachtwoord of sleutel lijkt komt niet in een lobby, en gewone tekst wel. Vals alarm is net zo erg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isGeheim } from '../src/geheim.mjs';
import { persoon, startHub, UUR } from './hulp.mjs';

const [sanne, ben] = ['sanne', 'ben'].map((n) => persoon(n));
// Nepsleutels uit losse stukken, zodat ze nergens als echte sleutel gezien worden.
const a = (n, teken = 'a1') => teken.repeat(n).slice(0, n);

const WEL = [
  `${'-----BEGIN '}OPENSSH PRIVATE KEY-----`,
  'gh' + `p_${a(36)}`,
  'github' + `_pat_${a(30)}`,
  'AK' + 'IAABCDEFGHIJKLMNOP',
  `AWS_SECRET_ACCESS_KEY=${a(40, 'aB3/')}`,
  `aws geheime sleutel: ${a(40, 'xYz+')}`,
  `"SecretAccessKey": "${a(40, 'qR7')}"`,
  'sk-' + `ant-api03-${a(40)}`,
  'sk-' + `proj-${a(48, 'Ab1_')}`,
  'np' + `m_${a(36)}`,
  'sk_' + `live_${a(24)}`,
  'AI' + `za${a(35)}`,
  'lob' + `_${a(32, 'ab2')}`,
  `http://voorbeeld.nl/beheer#ABCD-EFGH.host${'-abcde'.repeat(4)}`,
  'wachtwoord: geheim123',
  'Het wachtwoord is Zomer2027!',
  'het wachtwoord is hunter2!',
  'the password is "correct.horse.battery"',
  'password is: s3cretpass',
  'postgres://ben:geheim@db/x',
  'password: 12345678',
  '**wachtwoord:** geheim123',
  'sk-' + a(32, 'Ab1'),
];

const NIET = [
  'Het wachtwoord is gewijzigd.',
  'Het wachtwoord is gewijzigd!',
  'the password is required, and password is case-sensitive',
  'de password is sha256-hashed in de database',
  'het wachtwoord is opgeslagen in 1Password',
  'het wachtwoord is 8 tekens',
  'wachtwoord is $DB_WACHTWOORD_2 en password is process.env.DB_PASS_2',
  'wachtwoord staat in /Users/sanne/site2/.env',
  'password is in ~/.config/app2/geheim',
  'zet LOBBY_KOPIE_SLEUTEL en AWS_SECRET_ACCESS_KEY in lobby.env',
  `commit ${a(40, '4a8f2129')} staat klaar`,
  `sha256:${a(64, '9f3c')}`,
  'uuid 3f2b9c1e-8a4d-4f6b-9c2e-1d5a7b8c9d0e',
  'zie https://voorbeeld.nl/gids/wachtwoord-vergeten?taal=nl',
  'map packages/sk-translations-and-more-files2',
  'npm_config_registry en npm_package_version',
  'de computer is klaar, abcd efgh, Code: ABCD-EFGH',
  'Het wachtwoord is **gewijzigd**.',
  'Het wachtwoord is gewijzigd…',
  'password is __required__ now',
  'password is NOT_NULL',
  'password: varchar(255)',
  'const token = createToken(user1)',
  'token = sha256(sleutel)',
  'token: PROJ-3731',
  'max_token: 128000000',
  'Token: 128.000.000 per dag',
  'secret: 2026-12-29',
  'secret: secrets.GITHUB_TOKEN2',
  'token: verloopt_na_24_uur',
  'Branch sk-123-inlogscherm-herstellen',
  'redis://default:${REDIS_PASS}@redis',
  'postgres://app:<wachtwoord>@db/x',
  'ghost-paper-white-black-green',
];

test('sleutels en wachtwoorden worden herkend, gewone tekst niet', async (t) => {
  const h = await startHub(t);
  const ctx = { db: h.hub.db, nu: h.klok() };
  for (const tekst of WEL) assert.ok(isGeheim(ctx, tekst), tekst);
  for (const tekst of NIET) assert.ok(!isGeheim(ctx, tekst), tekst);
});

test('een code telt alleen zolang hij echt werkt, met of zonder streepje, los of in een link', async (t) => {
  const h = await startHub(t);
  const lobby = await h.lobby(sanne, { naam: 'proef' });
  const link = h.hub.sleutels.maakLink({ lobby, door: sanne.email });
  const [voor, na] = link.code.split('-');
  const ctx = (email = sanne.email) => ({ db: h.hub.db, nu: h.klok(), email });
  // Een ander hoort niet dat zijn gok klopt: ook niet voor een koppelcode of persoonlijke link.
  const eigen = h.hub.sleutels.maakLink({ wie: sanne.email, door: sanne.email });
  for (const code of [link.code, eigen.code]) assert.ok(isGeheim(ctx(), code) && !isGeheim(ctx(ben.email), code), code);
  for (const vorm of [link.code, `${voor}${na}`, link.code.toLowerCase(), `${voor} ${na}`, `ga naar http://voorbeeld.nl/u/${link.code}`, `abcd ${voor} ${na}`]) {
    assert.ok(isGeheim(ctx(), vorm), vorm);
  }
  for (const [soort, args] of [['vraag', { tekst: `typ ${link.code}`, van: 'ai' }], ['noteer', { soort: 'doel', tekst: link.code, van: 'persoon' }], ['noteer', { soort: 'verdeling', tekst: 'x', van: 'ai', voortgang: link.code }]]) {
    assert.match(await h.mis(sanne, soort, { lobby, ...args }), /^Fout: Niet geplaatst:/);
  }
  assert.match(await h.mis(sanne, 'start', { naam: link.code, doel: 'x', van: 'persoon' }), /^Fout: Niet geplaatst:/);
  h.klok.verder(25 * UUR);
  assert.ok(!isGeheim(ctx(), link.code), 'een verlopen code mag');
});

test('het filter geldt voor elk vrij veld, en zegt nooit wat er gevonden is', async (t) => {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { naam: 'proef', meepraten: [ben] });
  const geheim = 'gh' + `p_${a(36)}`;
  const n = (await h.goed(sanne, 'vraag', { lobby, tekst: 'welke?', van: 'ai', voor: ben.email })).match(/#(\d+)/)[1];
  for (const [tool, args] of [
    ['vraag', { tekst: geheim, van: 'ai' }],
    ['antwoord', { nummer: Number(n), tekst: geheim, van: 'ai' }],
    ['besluit', { tekst: 'x', reden: geheim, van: 'persoon' }],
    ['noteer', { soort: 'verdeling', tekst: geheim, van: 'ai' }],
    ['noteer', { soort: 'verdeling', tekst: 'x', overdracht: geheim, van: 'ai' }],
    ['noteer', { soort: 'afspraak', tekst: geheim, van: 'persoon' }],
  ]) {
    const uit = await h.mis(ben, tool, { lobby, ...args });
    assert.match(uit, /^Fout: Niet geplaatst: dit lijkt op een wachtwoord of sleutel\./, tool);
    assert.ok(!uit.includes(geheim));
  }
  assert.doesNotMatch(await h.goed(sanne, 'lees', { lobby, wat: 'alles' }), /ghp_/);
});

test('een lange tekst laat de hub niet rekenen, en een te lang veld komt er niet door', async (t) => {
  const h = await startHub(t);
  const ctx = { db: h.hub.db, nu: h.klok(), email: ben.email };
  const n = 16_000;
  for (const stuk of [`aws secret key${' '.repeat(n)}!`, '-eyJ'.repeat(n / 4), `${'-eyJaaaaaaaaaa'.repeat(n / 14)}.`, 'token='.repeat(n / 6), 'wachtwoord is '.repeat(n / 14), '://a'.repeat(n / 4), 'sk-a'.repeat(n / 4), 'ABCD-'.repeat(n / 5)]) {
    const begin = performance.now();
    isGeheim(ctx, stuk);
    assert.ok(performance.now() - begin < 400, `${stuk.slice(0, 20)}: ${Math.round(performance.now() - begin)} ms`);
  }
  assert.match(await h.mis(ben, 'computers', { doe: 'lijst', naam: 'x'.repeat(20_000) }), /te lang/);
});
