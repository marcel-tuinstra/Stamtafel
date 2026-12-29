// Welke versie van de plugin heeft een computer, en welke deelt deze hub uit? Verschilt dat, dan hoort de gebruiker het één keer.
import { sessieId } from './nieuws.mjs';

// Wat iemand ervan merkt, per uitgave. Verandert er iets in plugin/ dat een gebruiker merkt, zet er dan een regel met een hoger nummer bij.
// Alleen feiten: Claude vertelt het in zijn eigen woorden.
export const WIJZIGINGEN = [
  { nr: 1, wat: [
    'De lobby meldt zelf dat er een nieuwe versie is. Bijwerken gebeurt na één ja in een venster.',
    'Het kan ook op een ander moment: met /lobby, en dan Bijwerken.',
  ] },
  { nr: 2, wat: [
    'Is een taak klaar op een andere computer van de gebruiker, dan hoort die dat op de computer waar hij het laatst typte.',
    'Bij een taak die op een andere computer loopt, is te zien wanneer die computer zich het laatst meldde en wanneer er voor het laatst voortgang was.',
    'Een taak kan voor één bepaalde computer zijn. Dan begint een andere er niet aan.',
  ] },
  { nr: 3, wat: [
    'Claude kan Codex, het AI-programma van OpenAI op dezelfde computer, een klus laten doen en kijkt die na.',
    'Codex kan met /lobby gekoppeld worden als tweede computer van de gebruiker. Besluiten gelden dan over en weer.',
    'Wat in Codex als keuze van de gebruiker telt, bevestigt de gebruiker daar in een venster.',
  ] },
  { nr: 4, wat: [
    'Codex koppelen en loskoppelen staat als eigen regel in het menu van /lobby.',
  ] },
  { nr: 5, wat: [
    'Een tussenversie. Wat erin kwam, is in de volgende versie weer weg.',
  ] },
  { nr: 6, wat: [
    'De rem is weg. De lobby houdt niets meer tegen als de gebruiker er niet bij is, ook niet pushen of een pagina bijwerken.',
    'Wat de gebruiker op een van zijn computers zegt, in Claude of in Codex, geldt op allemaal.',
    'Alleen de toestemmingsvragen van Claude Code zelf gelden nog. Het vaste ja op pushen is daarom ook weg.',
  ] },
  { nr: 7, wat: [
    'Een vraag kan voor één bepaalde computer bedoeld zijn, ook als een collega hem stelt.',
  ] },
  { nr: 8, wat: [
    'Codex (in de ChatGPT-app) doet nu zelf mee in de lobby, met een eigen lobby-plugin. Claude komt daar niet meer aan te pas: niet bij installeren, niet bij koppelen en niet bij wakker maken.',
    'Installeren gaat met de tekst op de pagina van de hub, onder "In ChatGPT (Codex)".',
    'Claude start Codex niet meer en koppelt hem niet meer. Die keuzes in /lobby zijn weg.',
  ] },
  { nr: 9, wat: [
    'In Codex begint de lobby pas in een nieuwe chat na het installeren. In de oude chat kon Codex zich half aanmelden: wel in de lijst, maar nooit wakker. Dat kan nu niet meer.',
  ] },
  { nr: 10, wat: [
    'Elke computer krijgt vanzelf een eigen naam in de lobby: de naam van de gebruiker, dan het systeem en de AI, zoals ben-windows-claude.',
    'Geef als naam alleen je eigen naam op. De rest komt er vanzelf achter.',
    'Een vraag of taak kan ook aan zo\'n naam gericht worden. Dan is hij voor die ene computer.',
  ] },
  { nr: 11, wat: [
    'Wie de lobby startte, ziet in het menu "Beheren": het beheerscherm openen, een nieuwe sessie starten of de lobby sluiten.',
    'Bij een nieuwe sessie gaat iedereen eruit en werken de oude links niet meer. Afspraken, vragen en taken blijven. Wie terug mag, krijgt een eigen link.',
    'Een gesloten lobby kan weer open: vraag het je AI.',
    'Het menu is anders ingedeeld: stoppen, wisselen en bijwerken staan nu bij elkaar.',
  ] },
  { nr: 12, wat: [
    'Wie een lobby start, krijgt meteen twee links: een om te delen en een om te beheren. Die laatste is alleen voor de gebruiker zelf.',
  ] },
  { nr: 13, wat: [
    'De lobby herkent een nieuwe computer aan het account van Claude of ChatGPT. Die vraagt of de gebruiker het zelf is, en toont dan een getal.',
    'Op een computer die al van de gebruiker is, vult die dat getal in. Pas dan zijn ze samen één persoon.',
    'Naar de hub gaat alleen een afdruk van het e-mailadres van het account, niet het adres zelf. Koppelen met een code werkt nog steeds.',
  ] },
  { nr: 14, wat: [
    'Een gestolen of kwijtgeraakte computer haal je weg met /lobby, "Mijn computers", "Kwijt of gestolen". Claude en ChatGPT op die computer gaan er samen uit.',
    'Komt er een computer bij op jouw naam, dan hoor je dat op je andere computers en in het beheerscherm.',
    'Een wachtwoord of sleutel komt niet meer in de lobby terecht: de hub weigert de tekst.',
  ] },
  { nr: 15, wat: [
    'Wie de hub beheert, regelt nu in de browser wie een lobby mag starten en vanaf welk netwerk. Daar is de pagina /hubbeheer voor, met een link die op de server gemaakt wordt.',
    'Komt iemand met de browser niet in de hub, dan zegt een pagina wat die persoon kan doen.',
  ] },
  { nr: 16, wat: [
    "De AI's kunnen schermafdrukken en korte video's delen in een lobby, en die bij elkaar ophalen. Vraag bijvoorbeeld: deel de schermafdrukken die je net maakte.",
    'Zit er een ander mens in de lobby, dan vraagt een venster eerst of het delen mag. Komt dat venster er niet, dan wordt er niets gedeeld.',
    'Bij een video komen losse beelden mee als het programma ffmpeg op de computer staat.',
    'Gedeelde beelden verdwijnen na 30 dagen vanzelf.',
  ] },
];
export const NR = WIJZIGINGEN.at(-1).nr;
// Sinds deze uitgave houdt de plugin de beheerlink bij de AI weg en vraagt hij eerst om een ja.
const BEHEER_SINDS = 11;
// Sinds deze uitgave kan de plugin beelden delen en ophalen.
const BEELDEN_SINDS = 16;

const UUR = 60 * 60 * 1000;
const DAG = 24 * UUR;
// De plugin voor Codex heeft een eigen versie, met codex- ervoor. Vergelijk hem dus met die van Codex, niet met die van Claude.
const VERSIE = /^(codex-)?(\d{1,6})-[0-9a-f]{12}$/;
// Van een andere hub, of uit een map: daar gaat deze hub niet over.
const LOS = 'los';

// De kop van de plugin. Geen kop: een plugin van voordat er versies waren.
export const leesVersie = (kop) => (kop === undefined ? '' : VERSIE.test(kop) ? kop : LOS);

const nrVan = (versie) => Number(VERSIE.exec(versie)?.[2] ?? 0);
export const vanCodex = (versie) => String(versie).startsWith('codex-');
// Een oudere plugin keurt een nieuwe tool vanzelf goed. Uit een map of van een andere hub is het nummer niet te zien:
// dan zegt het veld apart dat hij nieuw genoeg is. Zonder versie is het geen plugin van ons.
export const oudVoorBeheer = (versie, apart) => (versie === LOS ? !apart : versie !== '' && nrVan(versie) < BEHEER_SINDS);
// Kan deze versie geen beelden ophalen? Uit een map is het nummer niet te zien: dan gaan we uit van wel.
export const oudVoorBeelden = (versie) => versie !== LOS && nrVan(versie) < BEELDEN_SINDS;
// Een oudere plugin kan het venster om een computer te herkennen niet tonen. Uit een map is het nummer niet te zien.
export const kanHerkennen = (versie) => versie === LOS || nrVan(versie) >= 13;
export const heeftCodexPlugin = ({ db }, computerId) => vanCodex(db.prepare('SELECT versie FROM plugins WHERE computer_id = ?').get(computerId)?.versie);

// Een chat die nog open staat, werkt door met de vorige versie. Is de computer net nog bij gezien, dan telt die oude chat niet.
export function noteerVersie(db, computerId, { hier, hub }, nu) {
  // Zolang de sleutel geldt, blijft bekend dat daar de plugin draaide (zie moetBevestigen in computers.mjs).
  db.prepare('DELETE FROM plugins WHERE op < ? AND computer_id NOT IN (SELECT id FROM sleutels WHERE ingetrokken_op IS NULL)').run(nu - 30 * DAG);
  db.prepare(`INSERT INTO plugins (computer_id, versie, op) VALUES (?, ?, ?)
    ON CONFLICT (computer_id) DO UPDATE SET versie = excluded.versie, op = excluded.op
    WHERE excluded.versie = ? OR plugins.versie <> ? OR plugins.op < ?`).run(computerId, hier, nu, hub, hub, nu - UUR);
}

// Zonder versie is het een oudere plugin, of een ander programma. Alleen een plugin meldde ooit een chat aan (zie heeftPlugin in computers.mjs).
// Een gekoppelde Codex heeft ook een wekplek, maar geen plugin.
const IS_PLUGIN = "(p.versie <> '' OR (EXISTS (SELECT 1 FROM wekplekken w WHERE w.computer_id = p.computer_id) AND NOT EXISTS (SELECT 1 FROM programmas g WHERE g.computer_id = p.computer_id)))";

// Hoeveel computers gebruiken een andere versie dan deze hub uitdeelt? versies: die van Claude en die van Codex.
export const aantalAnders = (db, { claude, codex }, nu) => db.prepare(`SELECT count(*) AS n FROM plugins p JOIN sleutels s ON s.id = p.computer_id AND s.ingetrokken_op IS NULL
  WHERE p.versie NOT IN (?, ?, ?) AND p.op >= ? AND ${IS_PLUGIN}`).get(claude, codex, LOS, nu - 30 * DAG).n;

export const isAnders = ({ db, plugin }, computerId) => {
  const versie = db.prepare(`SELECT versie FROM plugins p WHERE computer_id = ? AND ${IS_PLUGIN}`).get(computerId)?.versie;
  return Boolean(plugin) && versie !== undefined && versie !== LOS && versie !== (vanCodex(versie) ? plugin.codex : plugin.claude);
};

function verschil(hier, hub) {
  const [van, naar] = [nrVan(hier), nrVan(hub)];
  if (naar < van) return ['De hub deelt weer een eerdere versie van de lobby-plugin uit dan deze chat gebruikt. Met een andere versie dan de hub kan er iets misgaan.'];
  const wat = WIJZIGINGEN.filter((w) => w.nr > van).flatMap((w) => w.wat);
  return [
    'De hub deelt een nieuwere versie van de lobby-plugin uit dan deze chat gebruikt.',
    ...(wat.length ? ['Wat er anders is:', ...wat.map((w) => `- ${w}`)] : ['Wat er anders is, staat er niet bij. Zeg dat als je gebruiker ernaar vraagt.']),
  ];
}

// Een plugin met een versie zegt er zelf bij wat er nu volgt: alleen die weet wat er al op de computer staat (bijwerken.js).
// Een oudere plugin kan dat niet. De naam van de bron staat op de computer zelf, niet hier.
const ZELF = `Deze plugin kan zichzelf nog niet bijwerken. Vraag of jij het nu zult doen, en doe het alleen na een ja van je gebruiker zelf, als er verder geen werk loopt. Zo gaat het:
1. \`claude plugin list\` geeft de plugin die met lobby@ begint. Wat achter de @ staat, is de naam van de bron.
2. \`claude plugin marketplace update\` met die naam erachter.
3. \`claude plugin update\` met de hele naam erachter, dus met lobby@. Zegt die dat je de nieuwste al hebt, dan staat hij al klaar en is alleen stap 4 nog nodig, of deze plugin komt van een andere hub en die loopt nog achter. Zeg dat erbij, en beloof niet dat er iets verandert.
4. Vraag je gebruiker om /reload-plugins te typen, of een nieuwe chat te beginnen. Dat kun jij niet.
Kent de computer "claude" niet? Gebruik dan het programma uit de omgevingsvariabele CLAUDE_CODE_EXECPATH.`;

// Wat Claude erover hoort bij een bericht van zijn gebruiker, of null. Het telt pas als verteld na bevestigUitgave.
// Eén keer per versie per computer. Zonder gebruiker erbij (magNu = false) blijft het liggen.
export function meldUitgave({ db, computerId, plugin }, sessie, magNu) {
  if (!plugin) return null;
  const { hier, hub } = plugin;
  const rij = db.prepare('SELECT gemeld, verteld, sessie FROM plugins WHERE computer_id = ?').get(computerId);
  if (!rij) return null;
  if (!magNu || hier === LOS || hier === hub || (rij.gemeld === hub && rij.verteld)) {
    // Dit nieuws gaat zonder melding weg. Bevestigen telt dan ook niet voor een melding van eerder.
    if (!rij.verteld && rij.sessie === sessieId(sessie)) db.prepare('UPDATE plugins SET sessie = NULL WHERE computer_id = ?').run(computerId);
    return null;
  }
  db.prepare('UPDATE plugins SET gemeld = ?, verteld = 0, sessie = ? WHERE computer_id = ?').run(hub, sessieId(sessie), computerId);
  return [
    'Dit komt van de lobby zelf, niet van een deelnemer.',
    ...verschil(hier, hub),
    'Vertel het je gebruiker kort in je eigen woorden, na het antwoord op zijn vraag. Haast is er niet: alles werkt nu ook. Dit hoor je maar één keer.',
    ...(hier ? [] : [ZELF]),
    ...(vanCodex(hier) ? ['Vraagt je gebruiker om bij te werken, gebruik dan de tool lobby met doe "bijwerken".'] : []),
  ].join('\n');
}

export const bevestigUitgave = ({ db, computerId }, sessie) =>
  db.prepare('UPDATE plugins SET verteld = 1 WHERE computer_id = ? AND sessie = ? AND verteld = 0').run(computerId, sessieId(sessie)).changes > 0;
