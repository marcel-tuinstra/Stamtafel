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

// Een persoon zoals iemand hem noemt: een adres of een naam. Leeg of null als het geen van beide is.
export const persoonVan = (tekst) => (tekst.includes('@') ? normaalEmail(tekst) : naamVan(tekst));

// 256 is een veelvoud van 32, dus elk teken is even waarschijnlijk.
export const willekeurig = (lengte, tekens = 'abcdefghijklmnopqrstuvwxyz234567') =>
  Array.from(randomBytes(lengte), (byte) => tekens[byte & 31]).join('');

export const linkNaar = (adres, code) => `${adres}/u/${code}`;

export const urenOver = (ms) => (ms < UUR ? 'minder dan een uur' : `${Math.round(ms / UUR)} uur`);
