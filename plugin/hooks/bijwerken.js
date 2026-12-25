// De plugin bijwerken. Alleen na een ja van de gebruiker in een venster van de plugin zelf: Claude kan dat niet invullen,
// en een ander in de lobby ook niet. Nooit terwijl er op deze computer werk loopt zonder dat er iemand bij is.
import { nieuweUitgave } from './chat.js';
import { bewaar, bewaard, HubWeg, roep, sleutelVoor, wis } from './hub.js';
import { UITGAVE } from './uitgave.js';
import { vanzelf, zetVanzelf } from './vanzelf.js';
import { bewaarStand, bijwerking, magVenster, naVenster, onbemandWerk, stil, zetStand } from './wekker.js';

const WACHT = 5_000;
const LANG = 120_000;
const KORT = 4_000;
const GEDAAN = 'bijgewerkt'; // in het kastje: de nieuwe versie staat klaar, vanuit welke chat

const JA = 'Ja, nu bijwerken';
const JA_VANZELF = 'Ja, en voortaan vanzelf';
const JA_HERLADEN = 'Ja, nu herladen';
const NEE = 'Nu niet';
const VANZELF = 'Voortaan vanzelf';
const STEEDS_VRAGEN = 'Nee, steeds vragen';
const NIET_MEER = 'Niet meer vanzelf';
const ZO_LATEN = 'Zo laten';

const BLIJFT = 'Het duurt een paar tellen. Je naam, je lobby\'s en je werk blijven zoals ze zijn.';
const EERLIJK = 'Vanzelf betekent: wie deze lobby beheert, kan nieuwe code op deze computer zetten zonder dat jij het eerst ziet.';
const LATER = 'Er is niets veranderd. Bijwerken kan altijd met /lobby.';
const NIEUWSTE = 'Je hebt al de versie die de lobby nu uitdeelt.';
const NOG_WERK = 'Er loopt op deze computer nog werk van een Claude. Zodra dat klaar is, werk ik de lobby bij. Laat deze chat zo lang open.';
const LOOPT_AL = 'De lobby wordt al bijgewerkt. Even geduld.';
const NIET_HIER = 'Bijwerken kan hier niet: deze lobby is niet op de gewone manier geïnstalleerd. Vraag het aan wie hem voor je neerzette.';
const MISLUKT = 'Bijwerken lukte niet. Je werkt gewoon verder met de versie die je had. Probeer het later nog eens met /lobby.';
const NOG_EEN_STAP = 'De nieuwe versie staat klaar. Typ nu zelf /reload-plugins, dan gaat deze chat ermee verder. Een nieuwe chat beginnen kan ook.';
const KLAAR = 'De lobby is bijgewerkt. Je kunt hier gewoon verder. Andere chats die nog open staan, gebruiken de nieuwe versie nadat je daar /reload-plugins typt.';
const VANZELF_AAN = 'De lobby werkt zich voortaan vanzelf bij, vanaf je volgende chat. Uitzetten kan met /lobby, bij Bijwerken.';
const VANZELF_UIT = 'De lobby werkt zich niet meer vanzelf bij. Is er een nieuwe versie, dan hoor je het en kies je zelf.';
const NIET_BEWAARD = 'De keuze voor vanzelf bijwerken is niet bewaard: je instellingen van Claude Code kon ik niet veilig aanpassen. Daar is niets in veranderd.';

// Wat er na het antwoord van Claude gebeurt. Dat weet de hub niet, dus dat hoort hij van hier.
const KOMT_VENSTER = 'Doe dit niet zelf en vraag er niet om: na je antwoord krijgt je gebruiker een venster waarin hij kiest.';
const STAAT_KLAAR = 'De versie van de hub staat al op deze computer. Bijwerken is dus niet nodig. Deze chat moet alleen nog herladen.';
const HERLAADT_ZELF = 'Dat kun jij niet. Je gebruiker typt daarvoor /reload-plugins, of begint een nieuwe chat.';

let gevraagd = false; // de gebruiker vroeg er in deze beurt zelf om
let gehoord = null; // Claude vertelde net over deze versie: { uitgave }
let keuze = 0; // telt de keuzes van de gebruiker: een ja dat nog wacht, geldt alleen zolang hij niets anders koos

// Het programma van deze chat zelf: de app heeft een eigen Claude, en die staat niet altijd in het zoekpad.
async function programma($) {
  try {
    const { CLAUDE_PID: pid } = await $.process.hookEnv();
    const { platform } = await $.session.info();
    const vraag = platform === 'windows' ? ['powershell', '-NoProfile', '-Command', `(Get-Process -Id ${Number(pid)}).Path`]
      : platform === 'macos' ? ['ps', '-o', 'comm=', '-p', pid] : ['readlink', `/proc/${pid}/exe`];
    const pad = (await $.process.run(vraag)).stdout.trim();
    if (/(^|[\\/])claude(\.exe)?$|[\\/]\d+\.\d+\.\d+$/i.test(pad)) return pad;
  } catch {
    // Dan het gewone commando.
  }
  return 'claude';
}

async function claude($, exe, ...rest) {
  const uit = await $.process.run([exe, 'plugin', ...rest], { timeoutMs: LANG });
  if (uit.exitCode === 0) return uit.stdout;
  $.ui.log(`claude plugin ${rest.join(' ')}: ${uit.exitCode} ${uit.stderr.slice(-300)}`, { to: 'debug' });
  throw new Error('claude plugin');
}

// Op Windows schrijft niet elk programma een pad op dezelfde manier.
const gelijk = (pad) => (/^[a-z]:/i.test(pad) ? pad.replaceAll('\\', '/').toLowerCase() : pad).replace(/[\\/]$/, '');
const erboven = (pad) => gelijk(pad).replace(/\/[^/]+$/, '');
const isDeze = (map, p) => gelijk(p.installPath) === gelijk(map);
const bronVan = (mijn) => mijn[0].id.slice('lobby@'.length);

// Hoe deze plugin hier heet en waar hij vandaan komt, zegt alleen Claude Code zelf. Nooit een tekst van de hub of van een ander.
async function installaties($, exe) {
  const lijst = JSON.parse(await claude($, exe, 'list', '--json'));
  return lijst.filter((p) => /^lobby@\w[\w.-]*$/.test(p.id) && /^\w+$/.test(p.scope) && p.installPath && erboven(p.installPath) === erboven($.plugin.root));
}

// Staat de versie van de hub al op schijf? Dat kan door een andere chat, of doordat Claude Code het vanzelf deed.
async function staatKlaar($, mijn, uitgave) {
  for (const p of mijn.filter((x) => uitgave && !isDeze($.plugin.root, x))) {
    const stempel = await $.fs.read(`${p.installPath}/hooks/uitgave.js`).catch(() => '');
    if (stempel.includes(`"${uitgave}"`)) return true;
  }
  return false;
}

async function merk($) {
  await bewaar($, GEDAAN, { van: UITGAVE.versie, sessie: await $.session.id(), stand: bewaarStand() });
}

// Geeft wat de gebruiker te lezen krijgt, of niets: dan volgt het na het herladen.
async function haalNieuwe($, uitgave) {
  const exe = await programma($);
  const mijn = await installaties($, exe);
  if (!mijn.length) return NIET_HIER;
  if (!await staatKlaar($, mijn, uitgave)) {
    await claude($, exe, 'marketplace', 'update', bronVan(mijn));
    // Staat hij er vaker, bijvoorbeeld ook voor een ander project, dan mag dat ene misgaan.
    let mis = null;
    for (const p of mijn) await claude($, exe, 'update', p.id, '--scope', p.scope).catch((fout) => { mis = fout; });
    const na = await installaties($, exe);
    const veranderd = na.some((p) => !mijn.some((o) => o.id === p.id && o.scope === p.scope && o.installPath === p.installPath));
    if (mis && !veranderd) throw mis;
    if (na.every((p) => isDeze($.plugin.root, p))) return NIEUWSTE;
  }
  await merk($);
  $.clock.after(300, () => herlaad($));
  return null;
}

async function inTerminal($) {
  return (await $.session.surfaces()).includes('terminal');
}

// In de terminal kan de plugin dit zelf. In een app mag het alleen van de gebruiker: dan blijft die ene stap over.
async function herlaad($) {
  // Begon de gebruiker intussen iets, dan eerst dat.
  if (!stil()) return void $.clock.after(WACHT, () => herlaad($));
  if (!await inTerminal($)) {
    bijwerking.bezig = false;
    return void $.ui.log(NOG_EEN_STAP);
  }
  await merk($);
  await $.command.run({ command: 'reload-plugins' }).catch(() => {});
  // Is er herladen, dan ruimde de nieuwe versie het briefje op (naStart), en is deze code er niet meer.
  $.clock.after(2000, async () => {
    bijwerking.bezig = false;
    if (await bewaard($, GEDAAN)) $.ui.log(NOG_EEN_STAP);
  });
  return undefined;
}

// De gebruiker zei ja.
async function werkBij($, uitgave, nummerVanJa) {
  if (bijwerking.bezig) return LOOPT_AL;
  if (!nummerVanJa) keuze += 1;
  const ja = nummerVanJa ?? keuze;
  // Eerst op slot, dan pas kijken: anders wordt deze chat er net tussendoor wakker.
  bijwerking.bezig = true;
  if (!stil() || await onbemandWerk($)) {
    bijwerking.bezig = false;
    $.clock.after(WACHT, async () => {
      if (ja !== keuze) return;
      const tekst = await werkBij($, uitgave, ja);
      if (tekst && tekst !== NOG_WERK) $.ui.log(tekst);
    });
    return NOG_WERK;
  }
  const tekst = await haalNieuwe($, uitgave).catch(() => MISLUKT);
  if (tekst) bijwerking.bezig = false;
  return tekst;
}

// Geen ja. Een eerder ja dat nog op ander werk wachtte, vervalt dan ook.
function nietNu(tekst) {
  if (bijwerking.bezig) return LOOPT_AL;
  keuze += 1;
  return tekst;
}

async function vraag($, zin, options) {
  return $.ui.ask(zin, { header: 'Lobby', options }).catch(() => null);
}

const nummer = (versie) => Number.parseInt(versie, 10) || 0;
function watIsEr(uitgave) {
  if (!uitgave) return 'Ik weet niet of er een andere versie van de lobby is. Bijwerken haalt op wat er nu is.';
  return nummer(uitgave) < nummer(UITGAVE.versie) ? 'De lobby gebruikt weer een eerdere versie dan deze computer.' : 'Er is een nieuwe versie van de lobby voor deze computer.';
}

const samen = (...delen) => delen.filter(Boolean).join('\n') || null;
async function zet($, bron, waarde) {
  if (!await zetVanzelf($, bron, waarde)) return NIET_BEWAARD;
  return waarde ? VANZELF_AAN : VANZELF_UIT;
}

// Wat we over deze computer weten. Lukt dat niet, dan vragen we het gewone.
async function kijkHier($, uitgave) {
  try {
    const mijn = await installaties($, await programma($));
    return { klaar: await staatKlaar($, mijn, uitgave), bron: mijn.length ? bronVan(mijn) : null };
  } catch {
    return { klaar: false, bron: null };
  }
}

async function legVoor($, uitgave) {
  const { klaar, bron } = await kijkHier($, uitgave);
  const { aan, kan } = bron ? await vanzelf($, bron) : {};
  if (klaar) {
    const zelf = !await inTerminal($);
    if (zelf && !aan) return NOG_EEN_STAP;
    const antwoord = await (zelf ? vraag($, `${NOG_EEN_STAP} Vanzelf bijwerken staat aan. Wat wil je?`, [ZO_LATEN, NIET_MEER])
      : vraag($, `De nieuwe versie van de lobby staat al op deze computer. Deze chat gebruikt nog de vorige. ${BLIJFT} Nu herladen?`, [JA_HERLADEN, ...(aan ? [NIET_MEER] : []), NEE]));
    if (antwoord === NIET_MEER) return zet($, bron, false);
    if (zelf) return NOG_EEN_STAP;
    return antwoord === JA_HERLADEN ? werkBij($, uitgave) : nietNu('Er is niets veranderd. Een nieuwe chat gebruikt de nieuwe versie vanzelf.');
  }
  const aanbod = kan && !aan;
  const antwoord = await vraag($, `${watIsEr(uitgave)} ${BLIJFT}${aanbod ? ` ${EERLIJK}` : ''} Nu bijwerken?`, [JA, ...(aanbod ? [JA_VANZELF] : []), ...(aan ? [NIET_MEER] : []), NEE]);
  if (antwoord === JA_VANZELF) return samen(await zet($, bron, true), await werkBij($, uitgave));
  if (antwoord === NIET_MEER) return samen(nietNu(null), await zet($, bron, false));
  return antwoord === JA ? werkBij($, uitgave) : nietNu(LATER);
}

// Er is niets nieuws. Dan kan de gebruiker hier alleen kiezen of het voortaan vanzelf gaat.
async function kiesVanzelf($) {
  const { bron } = await kijkHier($);
  const { aan, kan, werkt } = bron ? await vanzelf($, bron) : {};
  if (aan) {
    const antwoord = await vraag($, `${NIEUWSTE} Vanzelf bijwerken staat aan.${werkt ? '' : ' In deze app gebeurt dat niet: hier krijg je een seintje.'} ${EERLIJK} Wat wil je?`, [ZO_LATEN, NIET_MEER]);
    return antwoord === NIET_MEER ? zet($, bron, false) : 'Er is niets veranderd.';
  }
  if (!kan) return NIEUWSTE;
  const antwoord = await vraag($, `${NIEUWSTE} Wil je dat hij zich voortaan vanzelf bijwerkt? ${EERLIJK}`, [STEEDS_VRAGEN, VANZELF]);
  return antwoord === VANZELF ? zet($, bron, true) : `${NIEUWSTE} Is er een nieuwe, dan hoor je het.`;
}

// Wat de hub nu uitdeelt, of niets als we dat niet weten.
async function vanDeHub($) {
  if (!await sleutelVoor($, UITGAVE.van)) return undefined;
  const uit = await roep($, UITGAVE.van, 'nieuws', { vorm: 'menu' }, WACHT);
  return uit.isFout ? undefined : JSON.parse(uit.tekst).plugin;
}

async function kies($) {
  const uitgave = await vanDeHub($).catch((fout) => {
    if (fout instanceof HubWeg) return undefined;
    throw fout;
  });
  return uitgave === UITGAVE.versie ? kiesVanzelf($) : legVoor($, uitgave);
}

// Zolang dit venster open staat of eraan komt, komt er geen ander venster. Wakker worden kan gewoon: anders ligt een chat stil als de
// gebruiker weg is.
async function alsEnige($, zelf, uitgave) {
  bijwerking.venster += 1;
  try {
    return await (zelf ? kies($) : legVoor($, uitgave));
  } finally {
    bijwerking.venster -= 1;
    naVenster($);
  }
}

// De keuze Bijwerken achter /lobby.
export async function menuBijwerken($) {
  if (bijwerking.bezig) return LOOPT_AL;
  return UITGAVE.van ? alsEnige($, true) : NIET_HIER;
}

// Staat vanzelf bijwerken aan, dan moet uitzetten altijd te vinden zijn. De naam van de bron staat in het pad van de plugin.
export async function staatVanzelfAan($) {
  return (await vanzelf($, gelijk($.plugin.root).split('/').at(-3) ?? '')).aan;
}

// Vroeg de gebruiker het in gewone taal, dan komt hetzelfde venster na het antwoord van Claude.
export function vraagNaBeurt() {
  gevraagd = true;
  return 'Na je antwoord krijgt je gebruiker een venster van de lobby, waarin hij zelf kiest. Zeg dat kort. Doe het niet zelf en vraag niet nog eens om een ja.';
}

// Zei de hub net dat er een andere versie is? Dan hoort Claude erbij wat er hier nog moet gebeuren.
export async function watVolgt($) {
  const uitgave = nieuweUitgave();
  if (!uitgave) return [];
  const { klaar } = await Promise.race([kijkHier($, uitgave), $.clock.sleep(KORT).then(() => ({ klaar: false }))]);
  // In een app kan de plugin niet zelf herladen. Dan is een venster met een ja maar verwarrend.
  const zelf = klaar && !await inTerminal($);
  gehoord = zelf ? null : { uitgave };
  return [[klaar && STAAT_KLAAR, zelf ? HERLAADT_ZELF : KOMT_VENSTER].filter(Boolean).join(' ')];
}

export function vergeet() {
  gehoord = null;
  gevraagd = false;
}

// Na een beurt waarin Claude vertelde dat er een andere versie is, of waarin de gebruiker erom vroeg.
// Niet terwijl er een ander venster staat, en niet terwijl de gebruiker iets typt.
export function naBeurt($, wacht = 500) {
  if (!gehoord && !gevraagd) return;
  $.clock.after(wacht, async () => {
    if (!gehoord && !gevraagd) return undefined;
    const { text } = await $.prompt.read().catch(() => ({ text: '' }));
    if (!magVenster() || text) return naBeurt($, WACHT);
    const zelf = gevraagd;
    const { uitgave } = gehoord ?? {};
    vergeet();
    const tekst = await (zelf ? menuBijwerken($) : alsEnige($, false, uitgave)).catch(() => null);
    if (tekst) $.ui.log(tekst);
    return undefined;
  });
}

// Bij elke start, ook na herladen. Draait hier nu een andere versie dan voor het bijwerken, dan is het gelukt.
export async function naStart($) {
  const gedaan = await bewaard($, GEDAAN);
  if (!gedaan || gedaan.van === UITGAVE.versie) return;
  await wis($, GEDAAN);
  if (gedaan.sessie !== await $.session.id()) return;
  zetStand(gedaan.stand ?? {});
  $.ui.log(KLAAR);
}
