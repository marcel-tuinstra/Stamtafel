// Iemand kiest een andere naam. Zijn naam staat in veel tabellen, dus die gaan in één keer allemaal mee:
// lobby's, taken, vragen en rechten blijven van dezelfde persoon.
import { BEZETTE_NAMEN, isZin, naamVan, noemtPlek, PLEK_IN_NAAM, TE_LANG, zonderPlek } from './namen.mjs';
import { fout, gebeurtenis, openLobbys } from './opslag.mjs';
import { isHandleVanAnder } from './plek.mjs';

const DAG = 24 * 60 * 60 * 1000;
const PER_DAG = 5;

export const PLEKKEN = [
  ['sleutels', 'wie'], ['verbindingen', 'email'], ['lobbys', 'eigenaar'], ['deelnemers', 'email'], ['links', 'wie'], ['links', 'door'],
  ['regels', 'door'], ['regels', 'gemaakt_door'], ['regels', 'wie'], ['regels', 'voor'], ['voortgang', 'door'], ['overdrachten', 'door'], ['antwoorden', 'door'],
  ['gebeurtenissen', 'door'], ['gebeurtenissen', 'voor_email'], ['gelezen', 'email'], ['wekkers', 'email'], ['wekplekken', 'email'], ['via', 'wie'], ['getoond', 'email'], ['taakpost', 'email'], ['eigen_werk', 'email'],
  ['lijst', 'wie'], ['adresboek', 'eigenaar'], ['adresboek', 'wie'], ['hernoemd', 'nu'],
  ['verdacht', 'wie'], ['eruit', 'wie'], ['terug', 'wie'], ['aanvragen', 'van'], ['aanvragen', 'wie'], ['afgewezen', 'wie'], ['beelden', 'door'],
];

// Ook een ingetrokken sleutel houdt zijn naam bezet: een naam komt nooit terug bij een ander.
// Een naam op een persoonlijke link ook: anders is een vreemde die hem eerder kiest straks dezelfde persoon.
// Naast ben@voorbeeld.nl uit een oude lobby heet een nieuwe Ben ben-2, anders lijken ze dezelfde.
// Van "ben@" tot "benA" is alles wat met ben@ begint, en zo gebruikt SQLite de index.
const BESTAAT = [['sleutels', 'wie'], ['deelnemers', 'email'], ['links', 'wie'], ['hernoemd', 'oud']]
  .flatMap(([tabel, veld]) => [`${veld} = :wie`, `${veld} >= :wie || '@' AND ${veld} < :wie || 'A'`].map((als) => `SELECT 1 FROM ${tabel} WHERE ${als}`))
  .join(' UNION ALL ');
export function maakBestaat(db) {
  const zoek = db.prepare(`${BESTAAT} LIMIT 1`);
  return (wie) => Boolean(zoek.get({ wie }));
}

// In lijst.ook staan meer namen achter elkaar.
export function hernoemOok(db, oud, naam) {
  for (const { rowid, ook } of db.prepare("SELECT rowid, ook FROM lijst WHERE instr(', ' || ook || ', ', ', ' || ? || ', ') > 0").all(oud)) {
    db.prepare('UPDATE lijst SET ook = ? WHERE rowid = ?').run([...new Set(ook.split(', ').map((wie) => (wie === oud ? naam : wie)))].join(', '), rowid);
  }
}

// De aanroeper zorgt voor de transactie.
export function hernoem(ctx, gevraagd) {
  const { db, nu, email: oud } = ctx;
  // Wie de plek erbij noemt, bedoelt de naam ervoor. Heet hij nu al zo, dan is het geen nieuwe keuze en blijft het.
  const heel = naamVan(gevraagd, 200);
  const kaal = naamVan(heel) === oud ? heel : zonderPlek(heel);
  const afgehaald = kaal !== heel;
  if (isZin(gevraagd)) fout(TE_LANG);
  const naam = naamVan(kaal);
  if (!naam) fout('Veld "naam" klopt niet.');
  if (naam === oud) return { oud, naam, afgehaald };
  if (noemtPlek(naam)) fout(PLEK_IN_NAAM);
  // Je eigen naam van eerder mag je terugnemen. Die van een ander nooit, ook niet als die hem niet meer gebruikt.
  const terug = db.prepare('SELECT 1 FROM hernoemd WHERE oud = ? AND nu = ?').get(naam, oud);
  if (BEZETTE_NAMEN.has(naam) || (!terug && maakBestaat(db)(naam)) || isHandleVanAnder(db, naam, oud)) fout(`De naam ${naam} is hier al bezet. Vraag je gebruiker om een andere.`);
  if (db.prepare('SELECT count(*) AS n FROM hernoemd WHERE nu = ? AND op > ?').get(oud, nu - DAG).n >= PER_DAG) {
    fout('Je hebt je naam vandaag al vaak veranderd. Probeer het morgen nog eens.');
  }
  db.prepare('DELETE FROM hernoemd WHERE oud = ?').run(naam);
  for (const [tabel, veld] of PLEKKEN) db.prepare(`UPDATE ${tabel} SET ${veld} = ? WHERE ${veld} = ?`).run(naam, oud);
  hernoemOok(db, oud, naam);
  db.prepare('INSERT INTO hernoemd (oud, nu, op) VALUES (?, ?, ?)').run(oud, naam, nu);
  const nieuw = { ...ctx, email: naam };
  // De anderen kennen hem nog onder zijn oude naam.
  for (const l of openLobbys(nieuw)) gebeurtenis(nieuw, l.id, { soort: 'naam', tekst: oud });
  return { oud, naam, afgehaald };
}
