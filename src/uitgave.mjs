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
];
export const NR = WIJZIGINGEN.at(-1).nr;

const UUR = 60 * 60 * 1000;
const DAG = 24 * UUR;
const VERSIE = /^(\d{1,6})-[0-9a-f]{12}$/;
// Van een andere hub, of uit een map: daar gaat deze hub niet over.
const LOS = 'los';

// De kop van de plugin. Geen kop: een plugin van voordat er versies waren.
export const leesVersie = (kop) => (kop === undefined ? '' : VERSIE.test(kop) ? kop : LOS);

const nrVan = (versie) => Number(VERSIE.exec(versie)?.[1] ?? 0);

// Een chat die nog open staat, werkt door met de vorige versie. Is de computer net nog bij gezien, dan telt die oude chat niet.
export function noteerVersie(db, computerId, { hier, hub }, nu) {
  // Zolang de sleutel geldt, blijft bekend dat daar de plugin draaide (zie moetBevestigen in computers.mjs).
  db.prepare('DELETE FROM plugins WHERE op < ? AND computer_id NOT IN (SELECT id FROM sleutels WHERE ingetrokken_op IS NULL)').run(nu - 30 * DAG);
  db.prepare(`INSERT INTO plugins (computer_id, versie, op) VALUES (?, ?, ?)
    ON CONFLICT (computer_id) DO UPDATE SET versie = excluded.versie, op = excluded.op
    WHERE excluded.versie = ? OR plugins.versie <> ? OR plugins.op < ?`).run(computerId, hier, nu, hub, hub, nu - UUR);
}

// Zonder versie is het een oudere plugin, of een ander programma. Alleen een plugin meldde ooit een chat aan (zie heeftPlugin in computers.mjs).
const IS_PLUGIN = "(p.versie <> '' OR EXISTS (SELECT 1 FROM wekplekken w WHERE w.computer_id = p.computer_id))";

// Hoeveel computers gebruiken een andere versie dan deze hub uitdeelt?
export const aantalAnders = (db, versie, nu) => db.prepare(`SELECT count(*) AS n FROM plugins p JOIN sleutels s ON s.id = p.computer_id AND s.ingetrokken_op IS NULL
  WHERE p.versie NOT IN (?, ?) AND p.op >= ? AND ${IS_PLUGIN}`).get(versie, LOS, nu - 30 * DAG).n;

export const isAnders = ({ db, plugin }, computerId) => {
  const versie = db.prepare(`SELECT versie FROM plugins p WHERE computer_id = ? AND ${IS_PLUGIN}`).get(computerId)?.versie;
  return Boolean(plugin) && versie !== undefined && versie !== LOS && versie !== plugin.hub;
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
  ].join('\n');
}

export const bevestigUitgave = ({ db, computerId }, sessie) =>
  db.prepare('UPDATE plugins SET verteld = 1 WHERE computer_id = ? AND sessie = ? AND verteld = 0').run(computerId, sessieId(sessie)).changes > 0;
