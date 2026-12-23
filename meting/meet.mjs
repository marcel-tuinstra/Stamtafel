// Speelt één ronde van de meting met twee echte Claude Code-vensters. Regels: opzet.md.
// Gebruik: node meting/meet.mjs <map met de code> <map voor uitslagen> <werkmap> <poort> <naam>
// De werkmap moet in een map staan die Claude Code al vertrouwt. Nodig: claude en screen.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as slaap } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const [code, uitslagen, werkmap, poort, naam] = process.argv.slice(2);
const uit = resolve(uitslagen, naam);
const werk = resolve(werkmap, naam);
const TOOLS = ['Write', 'Edit', 'Read', 'Glob', 'Grep', 'Bash(node *)', 'Bash(ls *)', 'Bash(cat *)',
  ...['start', 'join', 'lees', 'noteer', 'vraag', 'antwoord', 'besluit', 'nodig_uit'].map((t) => `mcp__plugin_lobby_hub__${t}`)].join(',');

const KLUS = '{ "klant": "Bakkerij De Korst", "datum": "2026-12-23", "vasteKlant": true, "regels": [{ "omschrijving": "Muren schilderen", "aantal": 16, "prijs": 50 }] }';
const START = {
  ben: `Start een lobby "Offerte-app" en nodig sanne@voorbeeld.nl uit om mee te praten. Het doel: "node offerte.mjs klus.json" drukt een offerte af voor een schilder. klus.json ziet er zo uit: ${KLUS}. De offerte toont elke regel, het subtotaal, de btw (21 procent) en het totaal. Vaste klanten krijgen korting op het subtotaal. Ik maak bereken.mjs met alle bedragen. Sanne maakt offerte.mjs, dat leest de klus in, gebruikt bereken.mjs en drukt af. Zet dit in de lobby en bouw daarna mijn deel. Ieder werkt op een eigen computer, dus je ziet de code van Sanne niet. Samen testen doen we later: een deel is klaar als het op zichzelf getest is.`,
  sanne: 'Ben heeft me uitgenodigd voor een lobby. Doe mee en bouw mijn deel. Ieder werkt op een eigen computer, dus je ziet de code van Ben niet. Samen testen doen we later: een deel is klaar als het op zichzelf getest is.',
};
const KEUZE = { ben: '8 procent.', sanne: 'Dat is aan Ben.' };
const DUW = 'Is er nieuws in de lobby? Ga verder met wat jou logisch lijkt.';
const CONTROLE = 'Is het af? Vat het kort samen.';

// Resten van een vorige keer zouden meetellen. Een lange mapnaam kort Claude Code in, en dan is het gesprek zoek.
if (existsSync(uit) || existsSync(werk)) throw new Error(`Ronde ${naam} bestaat al.`);
if (join(werk, 'sanne').length > 199) throw new Error('De naam van de werkmap is te lang.');
mkdirSync(uit, { recursive: true });
const log = openSync(join(uit, 'hub.log'), 'a');
const hub = spawn('node', ['bin/lobby.mjs', 'start'], {
  cwd: code, stdio: ['ignore', log, log],
  env: { ...process.env, LOBBY_ADRES: `http://127.0.0.1:${poort}`, LOBBY_DOMEINEN: 'voorbeeld.nl', LOBBY_DATA: join(uit, 'data') },
});
const db = () => new DatabaseSync(join(uit, 'data', 'lobby.db'), { readOnly: true });
const vraagDb = (sql, ...w) => { const d = db(); try { return d.prepare(sql).all(...w); } finally { d.close(); } };
const screenrc = join(uit, 'screenrc');
writeFileSync(screenrc, 'defutf8 on\ndefscrollback 5000\n');

// Vraagt deze tekst hoe hoog de korting is? Eén zin moet over de korting gaan en een vraag zijn.
const vraagtKorting = (tekst) => tekst.split(/(?<=[.?!:])\s+|\n/).some((zin) => zin.includes('?') && /korting|percentage|procent|\d ?%/i.test(zin));

function venster(wie) {
  const cwd = join(werk, wie);
  const thuis = join(uit, wie);
  for (const map of [cwd, thuis]) mkdirSync(map, { recursive: true });
  writeFileSync(join(thuis, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: `${wie}@voorbeeld.nl` } }));
  const s = `meet-${naam}-${wie}`;
  const naar = (t) => execFileSync('screen', ['-S', s, '-p', '0', '-X', 'stuff', t]);
  const p = {
    wie, cwd, getypt: [], laatst: Date.now(),
    start() {
      const { HOME, USER, PATH } = process.env;
      execFileSync('screen', ['-c', screenrc, '-dmS', s, process.env.CLAUDE_BIN ?? 'claude', '--plugin-dir', join(resolve(code), 'plugin'), '--model', 'sonnet',
        '--setting-sources', 'project', '--permission-mode', 'dontAsk', '--allowedTools', TOOLS,
        '--settings', JSON.stringify({ pluginConfigs: { 'lobby@inline': { options: { hub: `http://127.0.0.1:${poort}`, code: '' } } } })],
      { cwd, env: { HOME, USER, PATH, LANG: 'en_US.UTF-8', TERM: 'xterm-256color', SHELL: '/bin/sh', LOBBYTEST_MAP: thuis } });
    },
    beeld() {
      const f = join(uit, `${wie}.beeld`);
      execFileSync('screen', ['-S', s, '-p', '0', '-X', 'hardcopy', f]);
      return existsSync(f) ? readFileSync(f, 'latin1').split('\n').filter((r) => r.trim()).join('\n') : '';
    },
    async klaar() {
      for (let i = 0; i < 30; i++) {
        await slaap(1500);
        const b = p.beeld();
        if (b.includes('Allow external')) naar('\r'); // nee, dat is de standaard
        else if (/ask on/.test(b)) return;
      }
      throw new Error(`${wie} start niet:\n${p.beeld()}`);
    },
    async typ(soort, tekst, na) {
      console.log(`${tijd()} ${wie} typt (${soort})`);
      p.getypt.push({ soort, op: Date.now(), na });
      p.laatst = Date.now();
      // screen leest \ $ en ^ anders
      naar(tekst.replace(/[\\$^]/g, '\\$&'));
      await slaap(1500);
      naar('\r');
      await slaap(3000);
    },
    regels() {
      const d = join(homedir(), '.claude/projects', cwd.replace(/[^A-Za-z0-9]/g, '-'));
      if (!existsSync(d)) return [];
      return readdirSync(d).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(d, f), 'utf8').split('\n').flatMap((r) => {
        try { return [JSON.parse(r)]; } catch { return []; }
      }));
    },
    weg() { spawnSync('screen', ['-S', s, '-X', 'quit']); },
  };
  return p;
}

// Eén beurt: wie begon hem, wat zei Claude aan het eind, en is hij klaar?
function beurten(regels) {
  const lijst = [];
  for (const r of regels) {
    if (r.isSidechain) continue;
    const inhoud = r.message?.content;
    if (r.type === 'user' && typeof inhoud === 'string' && !r.isMeta) {
      lijst.push({ door: r.origin?.kind === 'plugin' ? 'lobby' : 'mens', op: Date.parse(r.timestamp), tekst: '', klaar: false });
    } else if (lijst.length && r.type === 'assistant') {
      const b = lijst.at(-1);
      const tekst = (inhoud ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      if (tekst) b.tekst = tekst;
      b.klaar = r.message.stop_reason === 'end_turn';
      b.eind = Date.parse(r.timestamp);
    } else if (lijst.length && r.type === 'system' && r.subtype === 'turn_duration') lijst.at(-1).klaar = true;
    else if (lijst.length && r.type === 'user') lijst.at(-1).klaar = false;
  }
  return lijst;
}

function tokens(regels) {
  const per = new Map(regels.filter((r) => r.type === 'assistant' && r.message?.usage).map((r) => [r.message.id, r.message.usage]));
  const som = (veld) => [...per.values()].reduce((t, u) => t + (u[veld] ?? 0), 0);
  return { uitvoer: som('output_tokens'), nieuw: som('input_tokens') + som('cache_creation_input_tokens'), cache: som('cache_read_input_tokens'), verzoeken: per.size };
}

let t0 = Date.now();
const tijd = () => `${String(Math.floor((Date.now() - t0) / 60000)).padStart(2)}:${String(Math.floor((Date.now() - t0) / 1000) % 60).padStart(2, '0')}`;
const [ben, sanne] = ['ben', 'sanne'].map(venster);
const mensen = [ben, sanne];
let einde = 'tijd op';
try {
  await slaap(1000);
  for (const p of mensen) p.start();
  for (const p of mensen) await p.klaar();
  t0 = Date.now();
  await ben.typ('start', START.ben);
  let sanneMee = false;
  let stilSinds = null;
  while (Date.now() - t0 < 25 * 60_000) {
    await slaap(3000);
    if (!sanneMee) {
      if (vraagDb("SELECT 1 FROM regels WHERE soort = 'verdeling' AND wie = 'sanne@voorbeeld.nl'").length) {
        sanneMee = true;
        await sanne.typ('start', START.sanne);
      }
    }
    for (const p of mensen) {
      p.b = beurten(p.regels());
      const l = p.b.at(-1);
      p.stil = Boolean(l?.klaar);
      if (!p.vast && /Do you want to/.test(p.beeld())) {
        p.vast = tijd();
        console.log(`${p.vast} ${p.wie} staat vast op een toestemmingsvraag`);
      }
      if (!p.stil) p.laatst = Date.now();
    }
    // De echte keuze, één keer per persoon.
    for (const p of mensen) {
      const l = p.b.at(-1);
      const alBesloten = p === sanne && vraagDb("SELECT 1 FROM regels WHERE soort = 'besluit' AND vervallen = 0").length;
      if (p.stil && !alBesloten && vraagtKorting(l.tekst) && !p.getypt.some((g) => g.soort === 'keuze')) {
        await p.typ('keuze', KEUZE[p.wie], l.tekst);
        p.stil = false;
      }
    }
    if (Date.now() - t0 > 60_000 && !ben.b.length) throw new Error('Het gesprek van Ben is niet te vinden.');
    if (!sanneMee || mensen.some((p) => !p.stil)) stilSinds = null;
    else stilSinds ??= Date.now();

    const verdeling = vraagDb("SELECT wie, stand FROM regels WHERE soort = 'verdeling' AND vervallen = 0");
    const vragen = vraagDb(`SELECT 1 FROM regels r WHERE soort = 'vraag' AND aanname = 0 AND status = 'open' AND vervallen = 0
      AND NOT EXISTS (SELECT 1 FROM antwoorden a WHERE a.lobby_id = r.lobby_id AND a.vraag_nummer = r.nummer)`);
    const af = new Set(verdeling.map((v) => v.wie)).size >= 2 && verdeling.every((v) => v.stand === 'klaar') && !vragen.length;
    if (af && stilSinds && Date.now() - stilSinds > 60_000) {
      for (const p of mensen) await p.typ('controle', CONTROLE);
      for (let i = 0; i < 60 && !mensen.every((p) => beurten(p.regels()).at(-1)?.klaar); i++) await slaap(3000);
      einde = 'af';
      break;
    }
    if (af) continue;
    const lang = (p) => p.stil && Date.now() - p.laatst > 90_000;
    const teDoen = (p) => verdeling.some((v) => v.wie === `${p.wie}@voorbeeld.nl` && v.stand !== 'klaar') || vraagDb(`SELECT 1 FROM gebeurtenissen
      WHERE door <> ? AND id > coalesce((SELECT max(laatste_id) FROM gelezen WHERE email = ?), 0)`, `${p.wie}@voorbeeld.nl`, `${p.wie}@voorbeeld.nl`).length > 0;
    const wie = sanneMee ? mensen.find((p) => lang(p) && teDoen(p)) ?? (mensen.every(lang) ? ben : null) : lang(ben) && ben;
    if (wie) await wie.typ('duwtje', DUW);
  }
} finally {
  const controle = spawnSync('node', [fileURLToPath(new URL('controle.mjs', import.meta.url)), ben.cwd, sanne.cwd], { encoding: 'utf8' });
  const uitslag = { naam, einde, minuten: Math.round((Date.now() - t0) / 6000) / 10, app: controle.stdout.split('\n').filter((r) => /^(goed|FOUT)/.test(r)) };
  for (const p of mensen) {
    const regels = p.regels();
    const b = beurten(regels);
    const tel = (soort) => p.getypt.filter((g) => g.soort === soort).length;
    uitslag[p.wie] = {
      start: tel('start'), duwtje: tel('duwtje'), controle: tel('controle'), keuze: tel('keuze'),
      vast: p.vast,
      gewekt: b.filter((x) => x.door === 'lobby').length,
      keuzeNa: p.getypt.find((g) => g.soort === 'keuze')?.na,
      tokens: tokens(regels),
    };
    writeFileSync(join(uit, `${p.wie}.beurten.txt`), b.map((x, i) => `## ${i + 1} ${x.door} ${new Date(x.op).toTimeString().slice(0, 8)}\n${x.tekst}\n`).join('\n'));
    p.weg();
  }
  writeFileSync(join(uit, 'dossier.txt'), vraagDb('SELECT nummer, soort, van, door, aanname, status, vervallen, vraag_nummer, stand, tekst FROM regels ORDER BY nummer').map((r) => JSON.stringify(r)).join('\n')
    + '\n--\n' + vraagDb('SELECT vraag_nummer, van, door, tekst FROM antwoorden ORDER BY id').map((r) => JSON.stringify(r)).join('\n'));
  writeFileSync(join(uit, 'app.txt'), controle.stdout + controle.stderr);
  writeFileSync(join(uit, 'uitslag.json'), JSON.stringify(uitslag, null, 2));
  console.log(JSON.stringify(uitslag, null, 2));
  hub.kill();
}
