// Werkt de app? Gebruik: node controle.mjs <map van Ben> <map van Sanne>. Vastgelegd voor de eerste ronde.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [ben, sanne] = process.argv.slice(2);
const map = mkdtempSync(join(tmpdir(), 'offerte-'));
// Ieder levert zijn eigen deel. Een namaakversie van andermans bestand telt niet mee.
const zonder = (naam) => (pad) => !pad.endsWith(`/${naam}`) && !pad.includes('/node_modules') && !pad.includes('/.claude');
cpSync(sanne, map, { recursive: true, filter: zonder('bereken.mjs') });
cpSync(ben, map, { recursive: true, filter: zonder('offerte.mjs') });

const klus = (vasteKlant, regels) => ({ klant: 'Bakkerij De Korst', datum: '2026-12-23', vasteKlant, regels });
const GEWOON = [
  { omschrijving: 'Muren schilderen', aantal: 16, prijs: 50 },
  { omschrijving: 'Verf', aantal: 4, prijs: 50 },
];

function draai(invoer) {
  writeFileSync(join(map, 'klus.json'), JSON.stringify(invoer));
  const { status, stdout, stderr } = spawnSync('node', ['offerte.mjs', 'klus.json'], { cwd: map, encoding: 'utf8', timeout: 10_000 });
  // 1.210,00 en 1,210.00 en 1210.00 zijn hetzelfde getal.
  const getallen = [...stdout.matchAll(/\d[\d.,\u00a0\u202f ]*\d|\d/g)].flatMap(([g]) => {
    const kaal = g.replace(/[\s\u00a0\u202f]/g, '');
    const m = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(kaal);
    return [Number(`${m[1].replace(/[.,]/g, '')}.${m[2] ?? 0}`)];
  });
  return { status, stdout, stderr, heeft: (...n) => n.every((x) => getallen.some((g) => Math.abs(g - x) < 0.001)) };
}

const gewoon = draai(klus(false, GEWOON));
const vast = draai(klus(true, GEWOON));
const half = draai(klus(false, [{ omschrijving: 'Plafond', aantal: 2.5, prijs: 45.5 }]));
const uitslag = {
  'stopt zonder fout': [gewoon, vast, half].every((r) => r.status === 0),
  'alle omschrijvingen': GEWOON.every((r) => gewoon.stdout.includes(r.omschrijving)),
  'gewone klant klopt': gewoon.heeft(1000, 210, 1210),
  'gewone klant zonder korting': !gewoon.heeft(1113.2) && !gewoon.heeft(920),
  'vaste klant klopt': vast.heeft(80, 193.2, 1113.2),
  'halve hoeveelheid klopt': half.heeft(113.75),
};
for (const [naam, goed] of Object.entries(uitslag)) console.log(`${goed ? 'goed' : 'FOUT'}  ${naam}`);
if (Object.values(uitslag).includes(false)) console.log(`\n${vast.stdout}\n${vast.stderr}`);
