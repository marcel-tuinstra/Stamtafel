// Wat er op de openbare pagina's staat: de rekensom achter de grafiek en de teksten, en wat de pagina's beloven.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { statusPagina } from '../src/status.mjs';
import { uitnodigingsPagina } from '../src/uitnodiging.mjs';
import { rekenaar } from '../src/web/stand.mjs';

const S = rekenaar();
const soorten = (Claude = 0, ChatGPT = 0, Anders = 0) => ({ Claude, ChatGPT, Anders });
const cijfers = ({ nu = soorten(), eerder = {}, uur = 19, ...rest } = {}) => ({
  actiefNu: nu, uur, uren: Array.from({ length: 24 }, (_, i) => eerder[i] ?? soorten()), ...rest,
});
const model = (c, kijk = null) => S.model(S.normaal(c), kijk);

const repo = (link = 'claude://code/new?q=x') => ({
  adres: 'https://lobby.voorbeeld.nl', opdracht: 'claude plugin install lobby', zonderGit: true, link, prompt: 'Zet de lobby erin.',
  uitnodiging: () => ({ link, prompt: 'Doe mee.' }),
  codex: { link: 'codex://new?prompt=x', prompt: 'Zet hem in Codex.', opdrachten: ['codex een', 'codex twee'], uitnodiging: () => ({ link: 'codex://new?prompt=y', prompt: 'Doe mee.' }) },
});

test('het grote getal: nu, anders vandaag, anders geen nul', () => {
  const nu = model(cijfers({ nu: soorten(1), aisVandaag: 4 }));
  assert.deepEqual([nu.groot, nu.regels], [1, ['AI werkt', 'nu']]);
  assert.deepEqual(model(cijfers({ nu: soorten(2, 1) })).regels, ["AI's werken", 'nu samen']);
  const vandaag = model(cijfers({ aisVandaag: 4 }));
  assert.deepEqual([vandaag.groot, vandaag.regels], [4, ["AI's deden", 'vandaag mee']]);
  const leeg = model(cijfers());
  assert.deepEqual([leeg.groot, leeg.regels, leeg.cijfers], [null, ['De tafel staat klaar'], []]);
});

test('het huidige uur is precies wie er nu bezig is, en later vandaag is leeg', () => {
  const m = model(cijfers({ nu: soorten(1, 1), eerder: { 9: soorten(3), 19: soorten(9, 9), 22: soorten(5) } }));
  assert.deepEqual(m.kolommen[19].stippen, ['claude', 'chatgpt']);
  assert.deepEqual(m.kolommen[9].stippen, ['claude', 'claude', 'claude']);
  assert.deepEqual([m.kolommen[22].stippen, m.kolommen[22].leeg, m.kolommen[8].leeg], [[], false, true]);
  assert.equal(m.tabel.rijen.length, 20);
});

test('terugkijken telt dat uur', () => {
  const m = model(cijfers({ nu: soorten(1), eerder: { 9: soorten(3, 2) } }), 9);
  assert.deepEqual([m.groot, m.regels, m.zin], [5, ["AI's samen", 'om 9 uur'], '9 uur: 3 Claude, 2 ChatGPT']);
});

test('het drukste moment, pas vanaf twee', () => {
  assert.deepEqual(model(cijfers({ nu: soorten(2), drukste: { aantal: 2 } })).record, { tekst: 'Drukste moment van vandaag', hoog: true });
  assert.deepEqual(model(cijfers({ nu: soorten(1), drukste: { aantal: 6 } })).record, { tekst: 'Drukste moment vandaag: 6 samen', hoog: false });
  assert.equal(model(cijfers({ nu: soorten(1), drukste: { aantal: 1 } })).record.tekst, '');
});

test('vier cijfers: de eerste vier boven nul, met enkelvoud', () => {
  const vier = (totaal) => model(cijfers({ totaal })).cijfers.map((c) => `${c.getal} ${c.naam}`);
  assert.deepEqual(vier({ ais: 1, urenSamen: 0, klussenKlaar: 1, foutGeweerd: 1, lobbys: 1 }),
    ['1 AI deed al mee', '1 klus klaar', '1 foute sleutel geweerd', '1 lobby gestart']);
  assert.deepEqual(vier({ ais: 1400, urenSamen: 2, klussenKlaar: 3, foutGeweerd: 4, lobbys: 5 }),
    ["1.400 AI's deden al mee", '2 uur samengewerkt', '3 klussen klaar', '4 foute sleutels geweerd']);
});

test('boven 6 twee stippen naast elkaar, en bij heel veel staat een stip voor meer AI\'s', () => {
  assert.deepEqual([model(cijfers({ nu: soorten(6) })).top, model(cijfers({ nu: soorten(11) })).rij], [6, 6]);
  const veel = model(cijfers({ nu: soorten(120, 70, 10) }));
  assert.ok(veel.top <= 48 + 2, String(veel.top));
  assert.equal(veel.groot, 200);
  assert.match(veel.stipUitleg, /voor zo'n 5 AI's/);
  assert.equal(veel.uitleg[0].aantal, 120, 'de getallen blijven de echte');
});

test('online en geldig tot, in gewone woorden', () => {
  const nu = new Date(2027, 0, 15, 12).getTime();
  const uur = 3_600_000;
  assert.equal(S.online(nu - 4 * 24 * uur, nu), 'al 4 dagen zonder storing');
  assert.equal(S.online(nu - 25 * uur, nu), 'al 1 dag zonder storing');
  assert.equal(S.online(nu - 3 * uur, nu), 'al 3 uur zonder storing');
  assert.equal(S.online(nu - 60_000, nu), 'al 1 minuut zonder storing');
  assert.equal(S.online(nu, nu), 'net gestart');
  assert.equal(S.tot(nu + uur, nu), 'tot vandaag 13:00');
  assert.equal(S.tot(nu + 24 * uur, nu), 'tot morgen 12:00');
  assert.equal(S.tot(nu + 72 * uur, nu), 'tot 18 januari 12:00');
});

// Zoals de browser hem krijgt: het script moet te lezen zijn, en precies dit mag draaien.
function keur({ koppen, html }) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  new Script(scripts[0][1]);
  const csp = koppen['content-security-policy'];
  const hash = (tekst) => `'sha256-${createHash('sha256').update(tekst).digest('base64')}'`;
  assert.ok(csp.includes(`script-src ${hash(scripts[0][1])}`));
  assert.ok(csp.includes(`style-src ${hash(html.match(/<style>([\s\S]*?)<\/style>/)[1])}`));
  assert.doesNotMatch(csp, /unsafe/);
  assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="/);
}

test('de startpagina: merk ge-escaped, niets over berichten, en ook met cijfers van vroeger', () => {
  const pagina = statusPagina(cijfers({ nu: soorten(2) }), repo(), { naam: '<b>sanne</b>', kleur: '#FFD83D' });
  keur(pagina);
  assert.ok(pagina.html.includes('&#60;b&#62;sanne&#60;/b&#62;'));
  assert.ok(!pagina.html.includes('<b>sanne'));
  assert.match(pagina.html, /--knopop:#17181A/, 'op een lichte kleur donkere tekst');
  assert.doesNotMatch(pagina.html.replace(/<(script|style)>[\s\S]*?<\/\1>/g, ''), /bericht(?!je)[^<]*gestuurd|berichten/i);
  keur(statusPagina({ verbonden: 1 }, repo()));
});

test('te lang voor een link: dan kopieert de app-knop het bericht', () => {
  const { html } = statusPagina(cijfers(), repo(`claude://code/new?q=${'x'.repeat(2000)}`));
  assert.doesNotMatch(html, /href="claude:/);
  assert.match(html, /<button type="button" class="knop vol" data-ai="claude"[^>]*data-kopieer="Zet de lobby erin\."/);
});

test('de uitnodiging: alleen soorten als stoelen, en een terug-link zegt op welke computer', () => {
  const zicht = { ok: true, code: 'ABCD-2345', door: 'sanne', wie: null, lobby: { id: 'x', naam: 'Website' }, verlooptOp: 1e12, ais: ['Claude', 'ChatGPT', '"><i>'], terug: true };
  const pagina = uitnodigingsPagina(zicht, { repo: repo(), nu: 1e12 - 3_600_000 });
  keur(pagina);
  assert.match(pagina.html, /<h1>Je mag weer meedoen<\/h1>/);
  assert.match(pagina.html, /op de computer waarmee je meedeed/);
  assert.match(pagina.html, /class="zit claude"><\/span><span class="zit chatgpt"><\/span><span class="zit anders"><\/span><span class="leeg">/);
  assert.match(pagina.html, /3 AI's doen mee\./);
  keur(uitnodigingsPagina({ ok: false, reden: 'te_druk' }, { repo: repo(), nu: 0 }));
});
