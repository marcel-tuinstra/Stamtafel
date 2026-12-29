#!/usr/bin/env node
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { LINK_MINUTEN, nieuweBeheerLink, vergeetBeheerders } from '../src/hubbeheer.mjs';
import { leesInstellingen } from '../src/instellingen.mjs';
import { herstel, maakKopie, maakKopieSleutel } from '../src/kopie.mjs';
import { maakLijsten } from '../src/lijsten.mjs';
import { linkNaar, persoonVan } from '../src/namen.mjs';
import { openOpslag } from '../src/opslag.mjs';
import { maakSleutels } from '../src/sleutels.mjs';
import { startTekst } from '../src/toegang.mjs';

const GEBRUIK = `Gebruik:
  lobby start
  lobby host <wie>
  lobby mensen
  lobby weg <id>
  lobby alles-intrekken [--ja]
  lobby beheerder [weg]
  lobby toegang [open]
  lobby kopiesleutel <bestand>
  lobby kopie
  lobby herstel <kopie> <sleutelbestand> <nieuw bestand>`;

// Hoeveel woorden er na het commando horen.
const WOORDEN = { start: 0, mensen: 0, host: 1, weg: 1, 'alles-intrekken': 0, kopiesleutel: 1, kopie: 0, herstel: 3, beheerder: 0, toegang: 0 };
// En het ene woord dat er ook achter mag.
const MAG_OOK = { beheerder: 'weg', toegang: 'open' };

const datumTijd = (tijd) => {
  const d = new Date(tijd);
  const twee = (n) => String(n).padStart(2, '0');
  return `${twee(d.getDate())}-${twee(d.getMonth() + 1)}-${d.getFullYear()} ${twee(d.getHours())}:${twee(d.getMinutes())}`;
};

function leesCommando() {
  let positionals;
  let values;
  try {
    ({ positionals, values } = parseArgs({ allowPositionals: true, options: { ja: { type: 'boolean' } } }));
  } catch {
    throw new Error(`Deze optie ken ik niet.\n${GEBRUIK}`);
  }
  const [doe, ...rest] = positionals;
  if (values.ja && doe !== 'alles-intrekken') throw new Error(`Deze optie ken ik niet.\n${GEBRUIK}`);
  const ook = rest.length === 1 && Object.hasOwn(MAG_OOK, doe ?? '') && rest[0] === MAG_OOK[doe];
  if (Object.hasOwn(WOORDEN, doe ?? '') && (rest.length === WOORDEN[doe] || ook)) return { doe, wat: rest[0], rest, ja: values.ja };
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
  console.log(`Stamtafel draait op ${instellingen.adres}`);
  console.log(`Luistert op ${instellingen.luister}:${poort}`);
  console.log(`Een lobby starten: ${startTekst({ domeinen: hub.lijsten.regels('wie') })}`);
  for (const waarschuwing of instellingen.waarschuwingen) console.error(`Let op: ${waarschuwing}`);
}

// Zonder terminal is er niemand om het te vragen: dan alleen met --ja.
async function zeker(ja) {
  if (ja) return true;
  if (!process.stdin.isTTY) throw new Error('Dit trekt alles in. Draai het in een terminal en typ JA, of zet er --ja achter.');
  const vraag = createInterface({ input: process.stdin, output: process.stdout });
  const antwoord = await vraag.question('Dit trekt elke computer, uitnodiging en beheersleutel in. Niemand kan er daarna in.\nTyp JA om door te gaan: ');
  vraag.close();
  return antwoord === 'JA';
}

const aantal = (n, een, meer) => `${n} ${n === 1 ? een : meer}`;

async function allesIntrekken(instellingen, { ja }) {
  if (!(await zeker(ja))) {
    console.log('Niets gedaan.');
    return;
  }
  const db = openOpslag(instellingen.data);
  try {
    const uit = maakSleutels(db).allesIntrekken();
    console.log([
      `Ingetrokken in ${join(instellingen.data, 'lobby.db')}:`,
      `- ${aantal(uit.computers, 'computersleutel', 'computersleutels')}`,
      `- ${aantal(uit.uitnodigingen, 'uitnodiging', 'uitnodigingen')}`,
      `- ${aantal(uit.koppelcodes, 'koppelcode', 'koppelcodes')}`,
      `- ${aantal(uit.terugkeerlinks, 'terugkeerlink', 'terugkeerlinks')}`,
      `- ${aantal(uit.persoonlijk, 'persoonlijke link', 'persoonlijke links')}`,
      `- ${aantal(uit.beheer, 'beheersleutel', 'beheersleutels')}`,
      `- ${aantal(uit.apparaten, 'beheerapparaat', 'beheerapparaten')}`,
      'Geef daarna elke persoon een nieuwe link met: lobby host <wie>. Zie docs/noodkaart.md.',
    ].join('\n'));
  } finally {
    db.close();
  }
}

async function kopie(instellingen) {
  if (!instellingen.kopie) throw new Error('Zet eerst LOBBY_KOPIE_SLEUTEL en LOBBY_KOPIE_MAP. Zie docs/kopieen.md.');
  const db = openOpslag(instellingen.data);
  try {
    console.log(`Kopie gemaakt: ${await maakKopie(db, instellingen.kopie, { tussen: instellingen.data, inEen: true })}`);
  } finally {
    db.close();
  }
}

// De lijsten zoals ze nu gelden, en dezelfde regels voor lobby.env. open: het netwerk weer open, als je jezelf buitensloot.
function toegang(instellingen, db, open) {
  const lijsten = maakLijsten({ db, instellingen });
  const overal = instellingen.bereik === 'openbaar' ? 'overal' : 'alleen vanuit je eigen netwerk';
  if (open) {
    lijsten.zet('net', []);
    console.log(lijsten.vast('net')
      ? 'De netwerklijst van het scherm is leeg. Maar LOBBY_IP_ADRESSEN staat in lobby.env en wint: haal die regel weg en herstart de hub.'
      : `De netwerklijst is leeg. Je komt er nu ${overal} in. Dit werkt meteen.`);
    return;
  }
  const waar = (soort, naam) => (lijsten.vast(soort) ? `vast in lobby.env, ${naam}` : 'van /hubbeheer');
  const toon = (soort, leeg) => (lijsten.regels(soort).length ? lijsten.regels(soort) : [leeg]).map((regel) => `  ${regel}`);
  const domeinen = lijsten.regels('wie').filter((regel) => !regel.includes('@'));
  const adressen = lijsten.regels('wie').filter((regel) => regel.includes('@'));
  const net = lijsten.regels('net');
  console.log([
    `Wie mag een lobby starten (${waar('wie', 'LOBBY_DOMEINEN')}):`, ...toon('wie', 'iedereen'),
    `Vanaf welk netwerk (${waar('net', 'LOBBY_IP_ADRESSEN')}):`, ...toon('net', overal),
    ...(domeinen.length || net.length ? ['', 'Dit zet je in lobby.env voor een hub van voor uitgave 15:',
      domeinen.length && `LOBBY_DOMEINEN=${domeinen.join(',')}`, net.length && `LOBBY_IP_ADRESSEN=${net.join(',')}`] : []),
    adressen.length && `Let op: een oudere hub kent losse adressen niet (${adressen.join(', ')}).${domeinen.length ? '' : ' Daar mag dan iedereen starten.'}`,
  ].filter((regel) => typeof regel === 'string').join('\n'));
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
    } else if (doe === 'toegang') {
      toegang(instellingen, db, wat === 'open');
    } else if (doe === 'beheerder' && wat) {
      const n = vergeetBeheerders(db);
      console.log(`${aantal(n, 'beheerapparaat', 'beheerapparaten')} vergeten. Een open link werkt niet meer.`);
    } else if (doe === 'beheerder') {
      const geheim = nieuweBeheerLink(db, Date.now());
      console.log(`Link voor het beheer van de hub (${LINK_MINUTEN} minuten geldig, werkt één keer):\n${instellingen.adres}/hubbeheer#${geheim}`);
      console.log('Open hem op je eigen laptop of telefoon en tik op "Onthoud dit apparaat". Een eerdere link werkt niet meer.');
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
  const { doe, rest } = commando;
  // Deze twee draaien op de computer van de beheerder, zonder instellingen van de hub.
  if (doe === 'kopiesleutel') {
    console.log(`LOBBY_KOPIE_SLEUTEL=${maakKopieSleutel(rest[0])}`);
  } else if (doe === 'herstel') {
    await herstel(...rest);
    console.log(`Teruggezet naar ${rest[2]}. De database is heel.`);
  } else {
    const instellingen = leesInstellingen(process.env);
    if (doe === 'start') await start(instellingen);
    else if (doe === 'alles-intrekken') await allesIntrekken(instellingen, commando);
    else if (doe === 'kopie') await kopie(instellingen);
    else beheer(instellingen, commando);
  }
} catch (e) {
  console.error(`Fout: ${e.code === 'EEXIST' ? 'Dat bestand bestaat al. Er wordt niets overschreven.' : e.message}`);
  process.exit(1);
}
