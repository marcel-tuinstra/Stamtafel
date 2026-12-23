#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { maakCodes } from '../src/codes.mjs';
import { leesInstellingen } from '../src/instellingen.mjs';
import { openOpslag } from '../src/opslag.mjs';
import { toegangTekst } from '../src/toegang.mjs';

const GEBRUIK = `Gebruik:
  lobby start
  lobby code maak <e-mail> [--naam <tekst>] [--uren <1-720>]
  lobby code lijst
  lobby code intrek <id>`;

const datumTijd = (tijd) => {
  const d = new Date(tijd);
  const twee = (n) => String(n).padStart(2, '0');
  return `${twee(d.getDate())}-${twee(d.getMonth() + 1)}-${d.getFullYear()} ${twee(d.getHours())}:${twee(d.getMinutes())}`;
};

function leesCommando() {
  let gelezen;
  try {
    gelezen = parseArgs({ allowPositionals: true, options: { naam: { type: 'string' }, uren: { type: 'string' } } });
  } catch {
    throw new Error(`Deze optie ken ik niet.\n${GEBRUIK}`);
  }
  const { positionals: [eerste, tweede, ...rest], values } = gelezen;
  const opties = Object.keys(values).length;
  if (eerste === 'start' && tweede === undefined && !opties) return { doe: 'start' };
  if (eerste === 'code') {
    if (tweede === 'maak' && rest.length === 1) return { doe: 'maak', email: rest[0], ...values };
    if (tweede === 'lijst' && !rest.length && !opties) return { doe: 'lijst' };
    if (tweede === 'intrek' && rest.length === 1 && !opties) return { doe: 'intrek', id: rest[0] };
  }
  throw new Error(`Dit commando ken ik niet.\n${GEBRUIK}`);
}

async function start(instellingen) {
  // Pas hier laden: de codecommando's hebben de server niet nodig.
  const { maakHub } = await import('../src/hub.mjs');
  const hub = maakHub(instellingen);
  let poort;
  try {
    ({ poort } = await hub.luister());
  } catch (e) {
    await hub.sluit();
    if (e.code === 'EADDRINUSE') throw new Error(`Poort ${instellingen.poort} op ${instellingen.luister} is al in gebruik.`);
    throw e;
  }
  for (const signaal of ['SIGINT', 'SIGTERM']) process.once(signaal, () => hub.sluit().then(() => process.exit(0)));
  console.log(`Lobby-hub draait op ${instellingen.adres}`);
  console.log(`Luistert op ${instellingen.luister}:${poort}`);
  console.log(`Toegang: ${toegangTekst(instellingen)}`);
  for (const waarschuwing of instellingen.waarschuwingen) console.error(`Let op: ${waarschuwing}`);
}

function codeCommando(instellingen, commando) {
  const db = openOpslag(instellingen.data);
  const codes = maakCodes(db, { klok: Date.now, domeinen: instellingen.domeinen });
  try {
    if (commando.doe === 'maak') {
      const uren = commando.uren === undefined ? undefined : Number(commando.uren);
      const uit = codes.maak({ email: commando.email, naam: commando.naam, uren });
      console.log(`Code ${uit.id} voor ${uit.email}: ${uit.code}`);
      console.log(`Koppelt aan de eerste computer. Ongebruikt verloopt hij op ${datumTijd(uit.verlooptOp)}.`);
      if (!instellingen.codeVerplicht) {
        console.log('Let op: vanaf nu komt dit adres alleen nog met een code binnen, op elke computer. Intrekken draait dat niet terug.');
      }
    } else if (commando.doe === 'lijst') {
      const lijst = codes.lijst();
      if (!lijst.length) console.log('Nog geen codes.');
      for (const c of lijst) {
        const laatst = c.laatstGebruiktOp === null ? '-' : datumTijd(c.laatstGebruiktOp);
        console.log([c.id, c.email, c.naam || '-', c.computer || '-', c.status, laatst].join('  '));
      }
    } else {
      if (!codes.trekIn(commando.id)) throw new Error(`Er is geen actieve code met id ${commando.id}.`);
      console.log(`Code ${commando.id} is ingetrokken.`);
    }
  } finally {
    db.close();
  }
}

try {
  const commando = leesCommando();
  const instellingen = leesInstellingen(process.env);
  if (commando.doe === 'start') await start(instellingen);
  else codeCommando(instellingen, commando);
} catch (e) {
  console.error(`Fout: ${e.message}`);
  process.exit(1);
}
