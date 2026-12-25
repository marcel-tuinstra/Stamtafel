// Voortaan vanzelf bijwerken, aan of uit. Dat is één regel in de instellingen van de gebruiker, bij alleen de bron van deze plugin.
// Claude Code doet de rest. De plugin zet hem nooit zonder dat de gebruiker daar zelf voor koos.

// Op Windows kijkt Claude Code naar USERPROFILE, ook als er een HOME is. Elders bestaat die eerste niet.
async function instellingen($) {
  const map = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${(await $.env.get('USERPROFILE')) || (await $.env.get('HOME'))}/.claude`;
  return `${map}/settings.json`;
}

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
const regelVan = (data, bron) => {
  const alle = isObject(data) ? data.extraKnownMarketplaces : null;
  return isObject(alle) && Object.hasOwn(alle, bron) && isObject(alle[bron]) ? alle[bron] : null;
};

// Zo leest Claude Code deze schakelaars ook. Bij de laatste telt elke waarde.
const aan = (waarde) => /^(1|true|yes|on)$/i.test((waarde ?? '').trim());
async function werktHier($) {
  if (aan(await $.env.get('FORCE_AUTOUPDATE_PLUGINS'))) return true;
  return !aan(await $.env.get('DISABLE_AUTOUPDATER')) && !aan(await $.env.get('DISABLE_UPDATES')) && !(await $.env.get('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'));
}

// Over gewoon http kan iedereen op het netwerk zich voordoen als de hub. Zonder iemand die ja zegt, is dat te gevaarlijk.
const veilig = (regel) => /^(?:https:|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$))/i.test(regel.source?.url ?? '');

// aan: staat het aan? kan: mag de gebruiker het hier aanzetten? werkt: gebeurt er in deze chat dan ook iets?
export async function vanzelf($, bron) {
  const niets = { aan: false, kan: false, werkt: false };
  try {
    const regel = regelVan(JSON.parse(await $.fs.read(await instellingen($))), bron);
    // Regelt een beheerder deze bron, dan is het niet aan de gebruiker.
    if (!regel || regelVan(await $.settings.read({ source: 'policy' }), bron)) return niets;
    const werkt = await werktHier($);
    return { aan: regel.autoUpdate === true, kan: werkt && veilig(regel), werkt };
  } catch {
    return niets;
  }
}

// De waarde die op plek i begint: tot waar hij loopt, en bij een object wat erin staat. De tekst is al gekeurd met JSON.parse.
function lees(tekst, i) {
  const verder = (n) => {
    let k = n;
    while (/\s/.test(tekst[k])) k += 1;
    return k;
  };
  const van = verder(i);
  if (tekst[van] === '"') {
    let k = van + 1;
    while (tekst[k] !== '"') k += tekst[k] === '\\' ? 2 : 1;
    return { van, tot: k + 1 };
  }
  if (tekst[van] !== '{' && tekst[van] !== '[') return { van, tot: van + /^[^\s,\]}]+/.exec(tekst.slice(van, van + 400))[0].length };
  const velden = [];
  let k = verder(van + 1);
  while (tekst[k] !== '}' && tekst[k] !== ']') {
    let sleutel = null;
    if (tekst[van] === '{') {
      sleutel = lees(tekst, k);
      k = verder(sleutel.tot) + 1;
    }
    const waarde = lees(tekst, k);
    if (sleutel) velden.push({ naam: JSON.parse(tekst.slice(sleutel.van, sleutel.tot)), sleutel, waarde });
    k = verder(waarde.tot);
    if (tekst[k] === ',') k = verder(k + 1);
  }
  return { van, tot: k + 1, velden };
}

// Dezelfde tekst, met alleen die ene regel anders. Of null: dan is het bestand niet wat we verwachten, en blijven we eraf.
export function metVanzelf(tekst, bron, waarde) {
  try {
    const data = JSON.parse(tekst);
    const regel = regelVan(data, bron);
    if (!regel) return null;
    if (regel.autoUpdate === waarde) return tekst;
    const veld = (object, naam) => object.velden.findLast((v) => v.naam === naam);
    const hier = veld(veld(lees(tekst, 0), 'extraKnownMarketplaces').waarde, bron).waarde;
    const oud = veld(hier, 'autoUpdate');
    let nieuw;
    if (oud) nieuw = tekst.slice(0, oud.waarde.van) + waarde + tekst.slice(oud.waarde.tot);
    else {
      const { sleutel, waarde: laatste } = hier.velden.at(-1);
      const inspringing = /\s*$/.exec(tekst.slice(0, sleutel.van))[0];
      nieuw = `${tekst.slice(0, laatste.tot)},${inspringing}"autoUpdate"${tekst.slice(sleutel.tot, laatste.van)}${waarde}${tekst.slice(laatste.tot)}`;
    }
    regel.autoUpdate = waarde;
    return JSON.stringify(JSON.parse(nieuw)) === JSON.stringify(data) ? nieuw : null;
  } catch {
    return null;
  }
}

// Uitzetten is ook een regel: false. Weghalen is niet genoeg, want Claude Code onthoudt de keuze ook ergens anders.
export async function zetVanzelf($, bron, waarde) {
  try {
    const pad = await instellingen($);
    for (let poging = 0; poging < 3; poging += 1) {
      const { version } = await $.fs.stat(pad);
      if (version === undefined) return false;
      const tekst = await $.fs.read(pad);
      const nieuw = metVanzelf(tekst, bron, waarde);
      if (nieuw === null) return false;
      if (nieuw === tekst) return true;
      // Schreef er intussen iets anders in, dan beginnen we opnieuw met wat er nu staat.
      if ((await $.fs.write(pad, nieuw, { ifVersion: version })).isSet) return true;
    }
  } catch {
    // Bijvoorbeeld een koppeling naar een ander bestand, of geen rechten.
  }
  return false;
}
