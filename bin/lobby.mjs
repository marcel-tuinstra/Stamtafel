#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { leesInstellingen } from '../src/instellingen.mjs';
import { linkNaar, persoonVan } from '../src/namen.mjs';
import { openOpslag } from '../src/opslag.mjs';
import { maakSleutels } from '../src/sleutels.mjs';
import { startTekst } from '../src/toegang.mjs';

const GEBRUIK = `Gebruik:
  lobby start
  lobby host <wie>
  lobby mensen
  lobby weg <id>`;

const datumTijd = (tijd) => {
  const d = new Date(tijd);
  const twee = (n) => String(n).padStart(2, '0');
  return `${twee(d.getDate())}-${twee(d.getMonth() + 1)}-${d.getFullYear()} ${twee(d.getHours())}:${twee(d.getMinutes())}`;
};

function leesCommando() {
  let positionals;
  try {
    ({ positionals } = parseArgs({ allowPositionals: true, options: {} }));
  } catch {
    throw new Error(`Deze optie ken ik niet.\n${GEBRUIK}`);
  }
  const [doe, wat, ...rest] = positionals;
  if (!rest.length) {
    const metWie = doe === 'host' || doe === 'weg';
    if (metWie ? wat !== undefined : (doe === 'start' || doe === 'mensen') && wat === undefined) return { doe, wat };
  }
  throw new Error(`Dit commando ken ik niet.\n${GEBRUIK}`);
}

async function start(instellingen) {
  // Pas hier laden: de andere commando's hebben de server niet nodig.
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
  console.log(`Een lobby starten: ${startTekst(instellingen)}`);
  for (const waarschuwing of instellingen.waarschuwingen) console.error(`Let op: ${waarschuwing}`);
}

function beheer(instellingen, { doe, wat }) {
  const db = openOpslag(instellingen.data);
  const sleutels = maakSleutels(db);
  try {
    if (doe === 'host') {
      const genoemd = persoonVan(wat.trim());
      if (!genoemd) throw new Error('Dit is geen naam of e-mailadres.');
      // Koos iemand later een andere naam, dan is dat nog dezelfde persoon.
      const wie = db.prepare('SELECT nu FROM hernoemd WHERE oud = ?').get(genoemd)?.nu ?? genoemd;
      const eigen = sleutels.lijst().filter((s) => s.wie === wie && s.laatstGebruiktOp !== null);
      const link = sleutels.maakLink({ wie, door: 'beheerder' });
      console.log(`Persoonlijke link voor ${wie} (24 uur geldig, werkt één keer):\n${linkNaar(instellingen.adres, link.code)}`);
      // Iedereen kiest zelf een naam. Zo ziet de beheerder of hij de goede voor zich heeft.
      console.log(eigen.length
        ? `Let op: ${wie} is er al, laatst gebruikt ${datumTijd(Math.max(...eigen.map((s) => s.laatstGebruiktOp)))}. Wie deze link gebruikt, wordt dezelfde persoon, met dezelfde lobby's. Vraag eerst na of dat klopt: een ander kan die naam ook gekozen hebben.`
        : `Er is nog niemand die ${wie} heet.`);
    } else if (doe === 'mensen') {
      const lijst = sleutels.lijst();
      if (!lijst.length) console.log('Nog niemand.');
      for (const s of lijst) {
        const laatst = s.laatstGebruiktOp === null ? '-' : datumTijd(s.laatstGebruiktOp);
        console.log([s.id, s.wie, laatst, s.status, s.computer].filter(Boolean).join('  '));
      }
    } else {
      if (!sleutels.trekIn(wat)) throw new Error(`Er is geen geldige sleutel met id ${wat}.`);
      console.log(`Sleutel ${wat} is ingetrokken, en ook de links van de lobby's van die persoon. De host kan een nieuwe maken.`);
    }
  } finally {
    db.close();
  }
}

try {
  const commando = leesCommando();
  const instellingen = leesInstellingen(process.env);
  if (commando.doe === 'start') await start(instellingen);
  else beheer(instellingen, commando);
} catch (e) {
  console.error(`Fout: ${e.message}`);
  process.exit(1);
}
