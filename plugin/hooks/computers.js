// Je computers: er is er een kwijt, of er kwam er een bij op jouw naam. Elke keuze staat in een venster of op een knop van de plugin,
// dat Claude niet te zien krijgt en niet kan invullen.
import { GEEN_TOEGANG, meld, Melding } from './chat.js';
import { venster } from './herkennen.js';
import { HubWeg, roep } from './hub.js';
import { erKwam, getekendHier, huidigNieuw, klaarMetNieuw, netjes } from './nieuw.js';

export const TOCH_NIET = 'Toch niet';
export const NIETS_VERANDERD = 'Er is niets veranderd.';
const JA_WEG = 'Ja, haal weg';
const MEER = 'Meer computers';
const NIET_VAN_MIJ = 'Die is niet van mij';
const GEZIEN = 'Gezien';
const EEN_COMPUTER = 'Je hebt maar één computer in de lobby.';
const KAN_NIET = 'Dat kan deze hub nog niet.';
const HUB_WEG = 'De lobby is nu niet bereikbaar. Probeer het over een minuut nog eens.';

async function haalWeg($, hub, id) {
  const uit = await roep($, hub, 'computers', { doe: 'kwijt_weg', id });
  if (uit.isFout) meld(uit.reden === 'sleutel' ? GEEN_TOEGANG : uit.tekst);
  return uit.tekst;
}

// --- Kwijt of gestolen.

// De hub zegt wat er samen weg kan. Een oudere hub kent de vraag niet.
async function groepenVan($, hub) {
  const uit = await roep($, hub, 'computers', { doe: 'kwijt' });
  if (uit.reden === 'sleutel') meld(GEEN_TOEGANG);
  if (!uit.isFout) {
    try {
      const { groepen } = JSON.parse(uit.tekst);
      if (Array.isArray(groepen)) return groepen;
    } catch {}
  }
  return meld(KAN_NIET);
}

// Laatst gebruikt staat er alleen bij als je je kunt vergissen: een losse AI ("Mac: apple-claude-2") of twee met dezelfde naam.
function labelsVan(groepen) {
  const soort = (g) => netjes(g.naam).split(':')[0];
  const labels = new Map();
  for (const g of groepen) {
    const twijfel = netjes(g.naam).includes(':') || groepen.filter((x) => soort(x) === soort(g)).length > 1;
    const label = twijfel ? `${netjes(g.naam)} (${netjes(g.laatst)})` : netjes(g.naam);
    let uniek = label;
    for (let n = 2; labels.has(uniek); n += 1) uniek = `${label} ${n}`;
    labels.set(uniek, g);
  }
  return labels;
}

// Hooguit vier keuzes per venster: wat niet past, staat een venster verder.
async function kiesGroep($, groepen) {
  const labels = labelsVan(groepen);
  let namen = [...labels.keys()];
  for (;;) {
    const past = namen.length <= 3 ? namen : namen.slice(0, 2);
    const antwoord = await venster($, 'Welke computer is weg?', [...past, ...(past.length < namen.length ? [MEER] : []), TOCH_NIET]);
    if (antwoord !== MEER || past.length === namen.length) return labels.get(antwoord);
    namen = namen.slice(past.length);
  }
}

export async function computerKwijt($, hub) {
  const groepen = await groepenVan($, hub);
  if (!groepen.length) return EEN_COMPUTER;
  const g = await kiesGroep($, groepen);
  if (!g) return NIETS_VERANDERD;
  const ja = await venster($, `${netjes(g.naam)} gaat eruit, met ${netjes(g.ais)} daarop. Doen?`, [JA_WEG, TOCH_NIET]);
  return ja === JA_WEG ? haalWeg($, hub, g.id) : NIETS_VERANDERD;
}

// --- Een nieuwe computer op jouw naam.

// Geeft wat de gebruiker te lezen krijgt, of niets.
async function beantwoord($, nieuw, keuze) {
  if (keuze === GEZIEN) {
    await roep($, nieuw.hub, 'computers', { doe: 'gezien', id: nieuw.id });
    await klaarMetNieuw($, nieuw);
    return null;
  }
  const ja = await venster($, `${nieuw.naam} gaat eruit. Doen?`, [JA_WEG, TOCH_NIET]);
  if (ja !== JA_WEG) return NIETS_VERANDERD;
  const tekst = await haalWeg($, nieuw.hub, nieuw.id);
  await klaarMetNieuw($, nieuw);
  return tekst;
}

// Vooraan in het menu van /lobby, ook voor wie de balk niet ziet. null: niets te vragen, of het gewone menu mag door.
export async function vraagNieuweComputer($) {
  const nieuw = await huidigNieuw($);
  if (!nieuw) return null;
  const keuze = await venster($, erKwam(nieuw.naam), [NIET_VAN_MIJ, GEZIEN]);
  if (keuze !== NIET_VAN_MIJ && keuze !== GEZIEN) return null;
  const tekst = await beantwoord($, nieuw, keuze);
  return tekst && { tekst };
}

// Een rustige regel boven het invoervak. Die blijft staan tot de gebruiker kiest, en houdt het werk niet op.
export async function tekenNieuweComputer($, e, next) {
  const nieuw = await huidigNieuw($);
  if (!nieuw || e.props.hasSurvey) return next(e);
  const { Box, Text, Button } = $.ui.resolve(e);
  if (!e.props.isCollapsed) getekendHier(nieuw.id);
  const druk = (keuze) => async () => {
    try {
      const tekst = await beantwoord($, nieuw, keuze);
      if (tekst) $.ui.log(tekst);
    } catch (fout) {
      if (!(fout instanceof Melding) && !(fout instanceof HubWeg)) throw fout;
      $.ui.log(fout.message || HUB_WEG);
    }
  };
  return h(Box, { gap: 'sm', flexWrap: 'wrap' },
    h(Text, null, erKwam(nieuw.naam)),
    h(Button, { key: 'niet-van-mij', label: NIET_VAN_MIJ, onPress: druk(NIET_VAN_MIJ) }),
    h(Button, { key: 'gezien', label: GEZIEN, onPress: druk(GEZIEN) }));
}
