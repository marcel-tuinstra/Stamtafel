// Een ander programma, zoals Codex, weet niet of er een gebruiker bij is, en zijn AI kan zelf "persoon" invullen.
// Daarom vraagt de hub het de mens zelf: hij stuurt het programma een venster (elicitation in MCP), en alleen het antwoord daarop telt.
// Het venster heeft een verplichte keuze. Daardoor zegt Codex er nooit vanzelf ja op: niet met volledige toegang en niet via zijn AI-beoordelaar.
import { heet } from './adresboek.mjs';
import { eenRegel } from './nieuws.mjs';
import { fout, kiesLobby, overdrachtVan, vindLobby } from './opslag.mjs';
import { maakNamen } from './plek.mjs';

// Wat niet in het venster past, legt de hub niet vast: anders zegt iemand ja op tekst die hij niet zag.
const MAX_VENSTER = 1500;

export const VORM = {
  type: 'object',
  properties: { akkoord: { type: 'string', title: 'Klopt dit, en zeg jij het zelf?', enum: ['nee', 'ja'], enumNames: ['Nee, niet vastleggen', 'Ja, dit is mijn keuze'] } },
  required: ['akkoord'],
};

const regelVan = ({ db }, lobby, nummer) => (nummer === undefined ? undefined
  : db.prepare('SELECT * FROM regels WHERE lobby_id = ? AND nummer = ?').get(lobby.id, nummer));

// Zonder nummer vervangt een doel het doel dat er staat.
const huidige = (ctx, lobby, velden) => regelVan(ctx, lobby, velden.nummer
  ?? (velden.soort === 'doel' && velden.tekst ? ctx.db.prepare("SELECT max(nummer) AS n FROM regels WHERE lobby_id = ? AND soort = 'doel'").get(lobby.id).n ?? undefined : undefined));

// De vraag waarmee de hub iets aan de gebruiker voorlegt. Die beantwoordt alleen hij.
export const isVoorgelegd = (tekst) => /^Uit [^.]*, niet bevestigd\. /.test(tekst);

// Is dit iets waar een mens ja op moet zeggen? Voortgang en lezen niet: dat blijft van de AI.
export function vraagtMens(ctx, naam, velden) {
  // Ook een link zonder naam: daarmee komt iemand binnen. Beheer: het beheerscherm, iedereen eruit, of weer open.
  if (naam === 'sluit' || naam === 'nodig_uit' || naam === 'beheer') return true;
  if (naam === 'start') return Boolean(velden.mensen?.length);
  if (naam === 'besluit' || naam === 'antwoord') return velden.van === 'persoon';
  if (naam !== 'noteer') return false;
  if (velden.computer !== undefined) return true;
  // Een aanname staat hoe dan ook als open vraag.
  if (velden.van !== 'persoon' || velden.soort === 'aanname') return false;
  const regel = huidige(ctx, kiesLobby(ctx, velden.lobby), velden);
  return !regel
    || (velden.tekst !== undefined && velden.tekst !== regel.tekst)
    || (velden.wie !== undefined && velden.wie !== regel.wie)
    || (regel.van === 'ai' && velden.tekst === regel.tekst)
    || (velden.vervallen !== undefined && Number(velden.vervallen) !== regel.vervallen);
}

const SOORT = { doel: 'Doel', verdeling: 'Taak', afspraak: 'Afspraak', aanname: 'Aanname' };

function passend(delen) {
  const tekst = delen.join('\n');
  if ([...tekst].length > MAX_VENSTER) fout(`Dit past niet in het venster waarin je gebruiker het bevestigt (hooguit ${MAX_VENSTER} tekens). Maak de tekst korter.`);
  return tekst;
}

// Wat er in het venster staat: alles wat er vastgelegd wordt, en waar het op slaat.
export function vensterTekst(ctx, naam, velden) {
  const delen = [];
  const zet = (kop, tekst) => tekst !== undefined && tekst !== null && delen.push(`${kop}: ${eenRegel(String(tekst))}`);
  if (naam === 'start') {
    delen.push('Codex wil in jouw naam een lobby starten en mensen uitnodigen.');
    zet('Lobby', velden.naam);
    zet('Doel', velden.doel);
    zet('Uitnodigen', velden.mensen?.join(', '));
    return passend(delen);
  }
  if (naam === 'beheer' && velden.doe === 'heropen') {
    // Een gesloten lobby: daar kiest kiesLobby niet uit.
    const dicht = velden.lobby ? vindLobby(ctx, velden.lobby).naam
      : ctx.db.prepare("SELECT naam FROM lobbys WHERE eigenaar = ? AND status = 'gesloten'").get(ctx.email)?.naam;
    delen.push(`Lobby "${dicht}" weer openzetten.`);
    return passend(delen);
  }
  const lobby = kiesLobby(ctx, velden.lobby);
  const oud = (nummer) => regelVan(ctx, lobby, nummer)?.tekst;
  delen.push(naam === 'beheer' ? `Lobby "${lobby.naam}". Codex wil dit namens jou doen.` : `Lobby "${lobby.naam}". Codex wil dit vastleggen als jouw eigen keuze.`);
  if (naam === 'besluit') {
    zet('Besluit', velden.tekst);
    zet('Reden', velden.reden);
    zet(`Op vraag #${velden.vraag}`, velden.vraag === undefined ? undefined : oud(velden.vraag));
    zet(`Vervangt besluit #${velden.vervangt}`, velden.vervangt === undefined ? undefined : oud(velden.vervangt));
  } else if (naam === 'antwoord') {
    zet(`Vraag #${velden.nummer}`, oud(velden.nummer));
    zet('Jouw antwoord', velden.tekst);
  } else if (naam === 'noteer') {
    const regel = huidige(ctx, lobby, velden);
    const wie = velden.wie !== undefined ? heet(ctx, velden.wie) : regel?.wie ?? ctx.email;
    zet(velden.soort === 'verdeling' ? `Taak voor ${wie}` : SOORT[velden.soort], velden.tekst ?? regel?.tekst);
    if (velden.tekst !== undefined && regel && velden.tekst !== regel.tekst) zet('Nu staat er', regel.tekst);
    zet('Overdracht', velden.overdracht);
    // Wat er al bij de taak staat, gaat met een ja mee. Dus staat het erbij, met van wie het is.
    const erbij = velden.overdracht === undefined && regel ? overdrachtVan(ctx.db, lobby.id, regel.nummer) : undefined;
    if (erbij) zet(`Overdracht die erbij staat (van ${maakNamen(ctx.db).wie(erbij.door, erbij.computer_id)}${erbij.van === 'ai' ? ', geschreven door de AI' : ''})`, erbij.tekst);
    zet('Stand', velden.stand);
    zet('Voortgang', velden.voortgang);
    zet('Alleen op computer', velden.computer);
    if (velden.vervallen) delen.push('Dit vervalt.');
    if (velden.soort === 'verdeling' && wie === ctx.email) delen.push('Zeg je ja, dan mogen je computers dit ook doen als je er niet bij bent.');
  } else if (naam === 'nodig_uit') {
    if (velden.wie === undefined) delen.push(`Een link maken waarmee mensen meedoen.${velden.nieuw ? ' De oude link vervalt.' : ''}`);
    zet(velden.rol === 'geen' ? 'Uit de lobby halen' : `Toegang geven (${velden.rol ?? 'meepraten'})`, velden.wie);
    zet('Die persoon is', velden.is);
  } else if (naam === 'sluit') {
    delen.push('De lobby sluiten. Daarna kan niemand er nog iets in zetten.');
  } else if (naam === 'beheer' && velden.doe === 'open') {
    delen.push('Een link naar het beheerscherm maken. Wie die link heeft, beheert de lobby. Hij komt in de chat te staan.');
  } else if (naam === 'beheer') {
    delen.push('Een nieuwe sessie starten: iedereen behalve jij gaat eruit, en de oude links werken niet meer.');
    delen.push(velden.mee?.length ? `Weer mee: ${velden.mee.join(', ')}` : 'Niemand mag vanzelf weer mee.');
  }
  return passend(delen);
}

// Wat er gebeurt als niemand het bevestigde: nooit als keuze van de gebruiker. Claude legt het hem voor.
const VRAAG = 'Vraag het je gebruiker in de chat op een computer met de lobby-plugin. Daar komt de vraag vanzelf.';

export function onbevestigd(ctx, naam, velden, { noteer, vraag }) {
  const computer = ctx.db.prepare('SELECT naam FROM computers WHERE id = ?').get(ctx.computerId)?.naam ?? 'een ander programma';
  // Niet als vraag bij een taak: dan zou de taak erop wachten, ook als je gebruiker hem gewoon oppakt.
  const voorleggen = (tekst) => vraag({ lobby: velden.lobby, tekst, van: 'ai', voor: ctx.email }).nummer;
  const niet = 'Niet bevestigd door je gebruiker, dus niet als zijn keuze vastgelegd.';
  // Niets bij de vraag zelf: anders lijkt hij afgehandeld, en legt niemand hem nog voor.
  if (naam === 'antwoord') {
    const nummer = voorleggen(`Uit ${computer}, niet bevestigd. Is dit je antwoord op vraag #${velden.nummer}: ${velden.tekst}`);
    return `${niet} Vraag #${velden.nummer} blijft open, en vraag #${nummer} legt je antwoord voor. ${VRAAG}`;
  }
  // Laten vervallen doet al iets: dat wordt alleen een vraag.
  if (naam === 'noteer' && velden.soort === 'verdeling' && velden.vervallen === undefined) {
    // Een computer aanwijzen weigert noteer hier zelf: dat kan alleen je gebruiker.
    const uit = noteer({ ...velden, van: 'ai' });
    const nummer = voorleggen(`Uit ${computer}, niet bevestigd: is taak #${uit.nummer} wat jij wil?`);
    return `${niet} Taak #${uit.nummer} staat er als voorstel van een AI, niet vrijgegeven. Vraag #${nummer} staat open. ${VRAAG}`;
  }
  if (naam === 'besluit' || naam === 'noteer') {
    const wat = velden.vervallen ? `#${velden.nummer} laten vervallen` : velden.tekst ?? `#${velden.nummer}`;
    const nummer = voorleggen(`Uit ${computer}, niet bevestigd. Is dit je ${naam === 'besluit' ? 'besluit' : SOORT[velden.soort].toLowerCase()}: ${wat}`);
    return `${niet} Het staat als open vraag #${nummer}. ${VRAAG}`;
  }
  return fout('Dit mag alleen als je gebruiker het bevestigt, en dat lukt hier niet. Vraag je gebruiker het te doen op een computer met de lobby-plugin.');
}
