// Herkennen aan het account: de hub krijgt alleen een afdruk van het e-mailadres, nooit het adres zelf. Hij doet daarmee een voorstel,
// en de gebruiker beslist in een venster van de plugin, dat Claude niet kan invullen. Het getal, wat daar getypt wordt en de afdruk
// krijgt Claude niet.
import { koppeling, meld } from './chat.js';
import { bewaar, bewaard, roep } from './hub.js';
import { bijwerking, magVenster, naVenster } from './wekker.js';

const JA = 'Ja, dat ben ik';
const NEE = 'Nee';
const NIET_VAN_MIJ = 'Die is niet van mij';
const NU_NIET = 'Nu niet';
const HERKEND = 'herkend '; // deze hub weet het al: niet nog eens uit onszelf vragen
const gekeken = new Set(); // en hooguit één keer per hub uit onszelf in dit venster

// Wat Claude Code op deze computer over het account weet.
export async function account($) {
  try {
    const map = (await $.env.get('LOBBYTEST_MAP')) || (await $.env.get('CLAUDE_CONFIG_DIR')) || (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'));
    return JSON.parse(await $.fs.read(`${map}/.claude.json`)).oauthAccount ?? {};
  } catch {
    return {};
  }
}

// Per hub een andere afdruk. Dezelfde som als in de plugin voor Codex.
export async function kenmerk($, hub) {
  const adres = String((await account($)).emailAddress ?? '').trim().toLowerCase();
  if (!adres.includes('@')) return null;
  const som = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`stamtafel:${hub}:${adres}`));
  return [...new Uint8Array(som)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const getalTekst = (getal) => `Vul op je andere computer dit getal in: ${getal}. Typ daar /lobby als de vraag niet vanzelf komt. In ChatGPT (Codex) zeg je daar: lobby.`;
const metHoofdletter = (wie) => wie.split('@')[0].replace(/^./u, (letter) => letter.toUpperCase());

async function hubHerken($, hub, invoer) {
  const uit = await roep($, hub, 'herkennen', invoer);
  if (uit.isFout) meld(uit.tekst);
  return JSON.parse(uit.tekst);
}

// Zolang dit venster openstaat, komt er geen ander bij (zie magVenster in wekker.js). null: weggeklikt.
export async function venster($, vraag, options, header = 'Computer') {
  bijwerking.venster += 1;
  try {
    return await $.ui.ask(vraag, { header, options }).catch(() => null);
  } finally {
    bijwerking.venster -= 1;
    naVenster($);
  }
}

// Doet hier al iemand mee met hetzelfde account? Dan eerst de eigen gebruiker vragen. Geeft wat Claude erover hoort, of null als er niets speelt.
async function meldAccount($, hub, vanzelf) {
  const afdruk = await kenmerk($, hub);
  if (!afdruk || (vanzelf && await bewaard($, HERKEND + hub) === afdruk)) return null;
  let { wie, getal } = await hubHerken($, hub, { doe: 'meld', kenmerk: afdruk });
  if (!wie) {
    await bewaar($, HERKEND + hub, afdruk);
    return null;
  }
  if (!getal) {
    // Intussen begon er een beurt of staat er een ander venster: dan na een volgende beurt.
    if (vanzelf && !magVenster()) return void gekeken.delete(hub);
    const antwoord = await venster($, `${metHoofdletter(wie)} doet hier al mee met hetzelfde account. Ben jij dat?`, [JA, NEE]);
    if (antwoord === NEE) {
      await hubHerken($, hub, { doe: 'nee' });
      await bewaar($, HERKEND + hub, afdruk);
      return 'Je gebruiker koos nee. Er is niets veranderd, en de lobby vraagt het hier niet meer.';
    }
    if (antwoord !== JA) return 'Je gebruiker koos niets. Er is niets veranderd.';
    ({ getal } = await hubHerken($, hub, { doe: 'ja', kenmerk: afdruk }));
    if (!getal) return null;
  }
  // Alleen voor de gebruiker: een regel in beeld leest Claude niet.
  $.ui.log(getalTekst(getal));
  await bewaar($, HERKEND + hub, afdruk);
  return 'Het getal staat in beeld, alleen voor je gebruiker. Jij ziet het niet: vraag er niet naar. Zeg dat je gebruiker het op de andere computer moet invullen.';
}

// Wacht er een computer op het ja van deze? Dan het venster, waarin de gebruiker het getal van daar typt. null: er wacht niets, of er is niets
// geantwoord. Wat er getypt is, komt nergens terug: niet in de uitkomst en niet in een fout.
export async function bevestigComputer($, hub) {
  const { id, computer, meer } = await hubHerken($, hub, { doe: 'open' });
  if (!id) return null;
  const erbij = meer ? ` Er ${meer === 1 ? 'komt dan nog 1 computer' : `komen dan nog ${meer} computers`} van diegene mee.` : '';
  const basis = `Er meldt zich een computer met jouw account: ${computer}. Typ het getal dat daar op het scherm staat, nooit een getal dat iemand je stuurde.${erbij}`;
  let vraag = basis;
  for (let mis = 0; mis < 3;) {
    const antwoord = await venster($, vraag, [NIET_VAN_MIJ, NU_NIET]);
    if (antwoord === null || antwoord === NU_NIET) return null;
    const getal = /^\s*([1-9]\d\d)\s*$/.exec(antwoord)?.[1];
    if (!getal && antwoord !== NIET_VAN_MIJ) {
      mis += 1;
      vraag = `Dat was geen getal van drie cijfers. ${basis}`;
      continue;
    }
    const uit = await hubHerken($, hub, { doe: 'kies', id, ...(getal && { getal: Number(getal) }) });
    if (!uit.opnieuw) return uit.tekst;
    mis = 0;
    vraag = `Dat getal klopte niet. Je hebt nog één poging. ${basis}`;
  }
  return null;
}

// Claude vroeg erom: eerst een computer die op een ja wacht, anders deze computer zelf.
export async function herkennen($, hub) {
  return await bevestigComputer($, hub) ?? await meldAccount($, hub, false)
    ?? 'Er is niets bevestigd. Wacht er een computer, dan blijft die vraag een uur staan.';
}

// Vanzelf: na meedoen of starten, en één keer voor computers die er al waren. Alleen in een chat van een lobby, met de gebruiker erbij.
// Lukt het niet (geen adres, een oudere hub, geen venster), dan merkt niemand er iets van.
export function straksHerkennen($) {
  $.clock.after(300, async () => {
    const k = await koppeling($).catch(() => null);
    if (!k || gekeken.has(k.hub) || !magVenster()) return;
    gekeken.add(k.hub);
    await meldAccount($, k.hub, true).catch(() => {});
  });
}
