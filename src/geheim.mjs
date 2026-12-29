// Wat op een wachtwoord of sleutel lijkt, komt niet in een lobby. Ook niet per ongeluk, en niet als een ander erom vraagt.
// De lijst is nooit compleet: de rest is aan wie het schrijft.
import { leesCode } from './sleutels.mjs';

export const NIET_GEPLAATST = 'Niet geplaatst: dit lijkt op een wachtwoord of sleutel. Schrijf alleen waar het staat, niet wat het is. Verander de tekst niet om er langs te komen.';

// Alles hieronder is begrensd ({0,5} in plaats van *), zodat een lange tekst de hub nooit laat rekenen.
const VORMEN = [
  /-----BEGIN [A-Z ]{0,30}PRIVATE KEY/,
  // Van deze hub zelf: de sleutel van een computer, en de link of sleutel van het beheerscherm.
  /\blob_[a-z2-7]{32}\b/, /\bhost(-[2-7a-z]{5}){4}/i,
  /\bgh[pousr]_\w{30}/, /\bgithub_pat_\w{20}/, /\bglpat-[\w-]{20}/, /\bAKIA[0-9A-Z]{16}\b/,
  // De geheime sleutel van AWS is zomaar 40 tekens. Alleen met zijn naam ervoor is hij te herkennen.
  /(?:aws[ _-]?secret(?:[ _-]?access)?[ _-]?key|aws geheime[ _-]?sleutel|SecretAccessKey)["']?\s{0,5}(?:[:=]|is\b)?\s{0,5}["']?[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+=])/i,
  // Anthropic en OpenAI. De korte vorm staat in losseSk.
  /\bsk-(?:ant|proj|svcacct)-[\w-]{32}/,
  /\bnpm_[A-Za-z0-9]{36}\b/, /\b(?:sk|rk)_live_[A-Za-z0-9]{16}/, /\bAIza[\w-]{35}/,
  /\bxox[abprs]-[\w-]{10}/, /\beyJ[\w-]{10,2000}\.[\w-]{10,3000}\.[\w-]{5}/,
  // Een verwijzing op de plek van het wachtwoord mag: ${DB_PASS}, <wachtwoord>, {pass}.
  /:\/\/[^\s:/@]{1,200}:(?![$<{%*])[^\s:/@]{1,200}@/,
];

// Een sleutel heeft een lang stuk met letters en cijfers door elkaar. Een naam van een branch of map heeft dat niet.
const SK = /(?<![\w/-])sk-[\w-]{20,300}/g;
const losseSk = (tekst) => [...tekst.matchAll(SK)].some(([sk]) => sk.split(/[-_]/).some((deel) => deel.length >= 16 && /\d/.test(deel) && /[a-z]/i.test(deel)));

const VERWIJZING = /^[~.$<{%]|^(?:process|secrets|config|settings|vars|req|localStorage)\.|^env[.:]|[/\\]/;
// Een aanroep of soort veld (sha256(sleutel), varchar(255)), een ticket, een datum, en woorden_met_streepjes_eronder.
const CODE_OF_NAAM = /^[\w.$]{1,80}[([]|^[A-Z]{2,10}-\d{1,8}$|^\d{4}-\d\d-\d\d$|^\p{L}+(?:_\p{L}+)+$|^\p{Ll}+(?:_\p{Ll}+){1,8}_\d{1,4}(?:_\p{Ll}+){0,4}$/u;
// Opmaak en leestekens om een woord heen horen bij de zin.
const kaal = (woord) => woord.replace(/^[([*_~"'`]{1,9}/, '').replace(/[.,;:!?)\]*_~…"'`]{1,9}$/, '');

const TOEGEKEND = /(wachtwoord|password|passwd|secret|token|api[_-]?key)[*_"'`]{0,4}\s{0,5}[:=][*_]{0,4}\s{0,5}["'`]?([^\s"'`]{8,200})/gi;

function toegekend(tekst) {
  for (const [, soort, woord] of tekst.matchAll(TOEGEKEND)) {
    const kern = kaal(woord);
    if (!/\d/.test(kern) || VERWIJZING.test(woord) || VERWIJZING.test(kern) || CODE_OF_NAAM.test(kern)) continue;
    // Een aantal tokens is geen token. Een wachtwoord van alleen cijfers bestaat wel.
    if (/^[\d.,:-]+$/.test(kern) && !/^(?:wachtwoord|passw)/i.test(soort)) continue;
    return true;
  }
  return false;
}

// "wachtwoord is X" telt alleen als X geen gewoon woord is: met een cijfer of leesteken, en lang genoeg.
// Zo mag "het wachtwoord is gewijzigd." gewoon, en "password is case-sensitive" ook.
const GEZEGD = /(?:wachtwoord|passwoord|password|passwd)\s{1,5}is:?\s{1,5}["'`]?([^\s"'`]{1,200})/gi;
const GEWOON = /-(?:hashed|encoded|encrypted|protected|gehasht|versleuteld|beveiligd)$/i;

function genoemd(tekst) {
  for (const [, woord] of tekst.matchAll(GEZEGD)) {
    const kern = kaal(woord);
    if (VERWIJZING.test(woord) || VERWIJZING.test(kern) || GEWOON.test(kern) || CODE_OF_NAAM.test(kern)) continue;
    // Een uitroepteken mag bij het wachtwoord horen. Een punt of komma hoort bij de zin.
    if (/\d|[^\p{L}'’-]/u.test(kern) && woord.replace(/[.,;:]{1,9}$/, '').length >= 8) return true;
  }
  return false;
}

// Met zo'n code doet iemand mee, of wordt een computer dezelfde persoon. Met of zonder streepje, los of in een link.
// Alleen een code die nu echt werkt telt: een woord van acht letters dat er toevallig op lijkt, mag gewoon.
const CODE = /(?<![0-9a-z])(?=([0-9a-z]{4}[-\s‐-―−]?[0-9a-z]{4})(?![0-9a-z]))/gi;

// Alleen codes die de schrijver zelf kan kennen: van hemzelf, door hem gemaakt, of de gewone link van een lobby waar hij in zit.
// Anders zegt "Niet geplaatst" tegen iedereen welke gegokte code van een ander werkt.
function werkendeCode({ db, nu, email = null }, tekst) {
  const zoek = db.prepare(`SELECT 1 FROM links l WHERE code = :code AND ingetrokken_op IS NULL AND verloopt_op > :nu AND gebruikt < max
    AND (wie = :email OR door = :email OR (wie IS NULL
      AND EXISTS (SELECT 1 FROM deelnemers d WHERE d.lobby_id = l.lobby_id AND d.email = :email AND d.status = 'actief')))`);
  return [...tekst.matchAll(CODE)].some(([, code]) => zoek.get({ code: leesCode(code), nu, email }));
}

export const isGeheim = (ctx, tekst) => VORMEN.some((vorm) => vorm.test(tekst)) || losseSk(tekst) || toegekend(tekst) || genoemd(tekst) || werkendeCode(ctx, tekst);
