// Welke nieuwe computer op jouw naam nog in beeld moet. Los van de rest, zodat chat.js het kan bijhouden en computers.js het kan tonen.
const NIEUW = { plugin: 'lobby', key: 'nieuweComputer' };
const WACHT = 1500; // zoveel tijd krijgt de app om de balk te tekenen
let getekend = null; // welke melding de balk al tekende
let gemeld = null; // en voor welke er een losse regel kwam

// Een naam kiest een computer zelf. Op één regel en niet te lang.
export const netjes = (tekst) => String(tekst ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
export const erKwam = (naam) => `Er kwam een computer bij op jouw naam: ${naam}.`;

export async function huidigNieuw($) {
  return (await $.state.get(NIEUW)).value ?? null;
}

export function getekendHier(id) {
  getekend = id;
}

export async function klaarMetNieuw($, nieuw) {
  if ((await huidigNieuw($))?.id === nieuw.id) await $.state.set(NIEUW, null);
}

// Wat de hub erover zei. volledig: dit antwoord had hem genoemd als hij er nog was.
export async function onthoudNieuw($, hub, computer, volledig) {
  const nu = await huidigNieuw($);
  if (!computer?.id) {
    if (volledig && nu?.hub === hub) await $.state.set(NIEUW, null);
    return;
  }
  // Eén tegelijk. Die van een andere hub wacht tot deze weg is.
  if (nu && (nu.hub !== hub || nu.id === computer.id)) return;
  await $.state.set(NIEUW, { hub, id: computer.id, naam: netjes(computer.naam) });
  // Tekent deze app de balk boven het invoervak niet, dan komt er één losse regel.
  $.clock.after(WACHT, async () => {
    const nog = await huidigNieuw($);
    if (nog?.id !== computer.id || getekend === nog.id || gemeld === nog.id) return;
    gemeld = nog.id;
    $.ui.log(`${erKwam(nog.naam)} Niet van jou? Typ /lobby.`);
  });
}
