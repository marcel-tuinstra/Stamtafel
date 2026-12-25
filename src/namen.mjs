// Wie iemand is: namen, e-mailadressen, domeinen en willekeurige tekens.
import { randomBytes } from 'node:crypto';

const UUR = 60 * 60 * 1000;
// Voor de @ alleen gewone tekens: een adres komt ook in meldingen buiten de afbakening.
const EMAIL = /^[\p{L}\p{M}\p{N}._%+'&-]{1,64}@([a-z0-9-]+\.)+[a-z0-9-]{2,63}$/u;
const ONZICHTBAAR = /[\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;

export function normaalEmail(tekst) {
  if (typeof tekst !== 'string') return null;
  const email = tekst.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) && !ONZICHTBAAR.test(email) ? email : null;
}

const domeinVan = (email) => email.slice(email.indexOf('@') + 1);

// Een heel domein vergelijken: een subdomein is een ander domein.
export const domeinToegestaan = (domeinen, email) => !domeinen.length || domeinen.includes(domeinVan(email));

// Die gebruikt de hub zelf. Niemand heet zo zonder nummer erachter.
export const BEZETTE_NAMEN = new Set(['hub', 'lobby', 'claude', 'ai', 'persoon', 'iedereen', 'eigenaar', 'beheerder', 'niemand']);

// Een naam zoals de hub hem schrijft: klein, met streepjes. Leeg als er geen letter of cijfer in zit.
export function naamVan(tekst) {
  const kaal = String(tekst ?? '').normalize('NFKD').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
  // Staan er Latijnse letters in, dan vallen andere schriften weg: een Cyrillische а is niet van een a te onderscheiden.
  const weg = /[\p{L}&&\p{Script=Latin}]/v.test(kaal) ? /[^[\p{L}&&\p{Script=Latin}]0-9]+/gv : /[^\p{L}\p{N}]+/gu;
  return [...kaal.replace(weg, '-').replace(/^-/, '').normalize('NFC')].slice(0, 40).join('').replace(/-$/, '');
}

// Bij de vraag naar een naam typt iemand soms een uitleg. Daar maken we geen naam van.
export const TE_LANG = 'Dit lijkt een zin en geen naam. Kies iets korts, zoals een voornaam.';
const ZINWOORD = /(?<!\p{L})(?:ik|mijn|dit|deze|heet|noem|naam|want|omdat|computers?|laptops?)(?!\p{L})/iu;
export function isZin(tekst) {
  const woorden = String(tekst ?? '').trim().split(/\s+/);
  return woorden.length > 5 || [...woorden.join(' ')].length > 30 || (woorden.length > 1 && ZINWOORD.test(tekst));
}

// Noemt iemand in die zin zijn naam, dan stellen we die voor. Anders niets: raden we mis, dan heet hij straks "met".
const GEEN_NAAM = new Set(['aan', 'al', 'bezig', 'de', 'degene', 'die', 'een', 'eigenaar', 'er', 'gewoon', 'hier', 'het', 'in', 'maar', 'met', 'niet', 'nu', 'ook', 'op', 'van', 'voor']);
export function naamUitZin(tekst) {
  const zin = String(tekst ?? '').trim();
  const woord = /(?<!\p{L})(?:ik ben|ik heet|ben ik|noem m(?:e|ij)|naam is|i am|i'm|my name is|call me)\s+(?:maar\s+|gewoon\s+)?(\p{L}[\p{L}\p{M}'’-]*)/iu.exec(zin)?.[1]
    ?? /^(\p{Lu}[\p{L}\p{M}'’-]*)\s*[,:;(–-]/u.exec(zin)?.[1];
  const naam = naamVan(woord);
  return naam && !GEEN_NAAM.has(naam) && !BEZETTE_NAMEN.has(naam) && !isZin(woord) ? woord : null;
}

// Een persoon zoals iemand hem noemt: een adres of een naam. Leeg of null als het geen van beide is.
export const persoonVan = (tekst) => (tekst.includes('@') ? normaalEmail(tekst) : naamVan(tekst));

// 256 is een veelvoud van 32, dus elk teken is even waarschijnlijk.
export const willekeurig = (lengte, tekens = 'abcdefghijklmnopqrstuvwxyz234567') =>
  Array.from(randomBytes(lengte), (byte) => tekens[byte & 31]).join('');

export const linkNaar = (adres, code) => `${adres}/u/${code}`;

export const urenOver = (ms) => (ms < UUR ? 'minder dan een uur' : `${Math.round(ms / UUR)} uur`);
