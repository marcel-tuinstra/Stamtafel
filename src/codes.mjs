// Uitnodigingscodes. De code zelf wordt nergens bewaard, alleen de hash.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { kort, schoneNaam } from './nieuws.mjs';

// Voor de @ alleen gewone tekens: een adres komt ook in meldingen buiten de afbakening.
const EMAIL = /^[\p{L}\p{M}\p{N}._%+'&-]{1,64}@([a-z0-9-]+\.)+[a-z0-9-]{2,63}$/u;
const ONZICHTBAAR = /[\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
const ALFABET = 'abcdefghijklmnopqrstuvwxyz234567';
const UUR = 60 * 60 * 1000;

export function normaalEmail(tekst) {
  if (typeof tekst !== 'string') return null;
  const email = tekst.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) && !ONZICHTBAAR.test(email) ? email : null;
}

export const domeinVan = (email) => email.slice(email.indexOf('@') + 1);

// Een heel domein vergelijken: een subdomein is een ander domein.
export const domeinToegestaan = ({ alle, lijst }, email) => alle || !lijst.length || lijst.includes(domeinVan(email));

// 256 is een veelvoud van 32, dus elk teken is even waarschijnlijk.
export const willekeurig = (lengte) => Array.from(randomBytes(lengte), (byte) => ALFABET[byte & 31]).join('');

export const hashVan = (code) => createHash('sha256').update(code).digest();

// 20 bytes zijn precies 32 tekens van 5 bits.
function nieuweCode() {
  let bits = BigInt(`0x${randomBytes(20).toString('hex')}`);
  let tekens = '';
  for (let i = 0; i < 32; i += 1) {
    tekens += ALFABET[Number(bits & 31n)];
    bits >>= 5n;
  }
  return `lob_${tekens}`;
}

export function maakCodes(db, { klok = Date.now, domeinen }) {
  const status = (rij) => {
    if (rij.ingetrokken_op !== null) return 'ingetrokken';
    if (rij.computer_id !== null) return 'gekoppeld';
    return klok() >= rij.verloopt_op ? 'verlopen' : 'wacht';
  };

  return {
    maak({ email, naam = '', uren = 24 }) {
      const adres = normaalEmail(email);
      if (!adres) throw new Error('Dit is geen geldig e-mailadres.');
      if (!domeinToegestaan(domeinen, adres)) throw new Error('Het domein van dit adres staat niet in LOBBY_DOMEINEN.');
      if (!Number.isInteger(uren) || uren < 1 || uren > 720) throw new Error('--uren moet een getal van 1 tot en met 720 zijn.');
      let id = willekeurig(6);
      while (db.prepare('SELECT 1 FROM codes WHERE id = ?').get(id)) id = willekeurig(6);
      const code = nieuweCode();
      const schoon = kort(schoneNaam(naam), 80);
      const verlooptOp = klok() + uren * UUR;
      db.prepare('INSERT INTO codes (id, hash, email, naam, gemaakt_op, verloopt_op) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, hashVan(code), adres, schoon, klok(), verlooptOp);
      return { id, code, email: adres, naam: schoon, verlooptOp };
    },

    lijst() {
      return db.prepare('SELECT * FROM codes ORDER BY gemaakt_op, rowid').all().map((rij) => ({
        id: rij.id,
        email: rij.email,
        naam: rij.naam,
        computer: rij.computer_naam ?? '',
        status: status(rij),
        verlooptOp: rij.verloopt_op,
        laatstGebruiktOp: rij.laatst_gebruikt_op,
      }));
    },

    trekIn(id) {
      return db.prepare('UPDATE codes SET ingetrokken_op = ? WHERE id = ? AND ingetrokken_op IS NULL')
        .run(klok(), String(id)).changes === 1;
    },

    zoek(code) {
      const hash = hashVan(code);
      const rij = db.prepare('SELECT * FROM codes WHERE hash = ?').get(hash);
      return rij && timingSafeEqual(rij.hash, hash) ? rij : null;
    },

    // Eén UPDATE met de voorwaarde erin: twee computers tegelijk winnen niet allebei.
    koppel(id, computerId, computerNaam) {
      return db.prepare(`UPDATE codes SET computer_id = ?, computer_naam = ?, gekoppeld_op = ?
        WHERE id = ? AND computer_id IS NULL AND ingetrokken_op IS NULL`)
        .run(computerId, computerNaam, klok(), id).changes === 1;
    },

    gebruikt(id) {
      db.prepare('UPDATE codes SET laatst_gebruikt_op = ? WHERE id = ?').run(klok(), id);
    },

    ooitVoor(email) {
      return Boolean(db.prepare('SELECT 1 FROM codes WHERE email = ? LIMIT 1').get(email));
    },
  };
}
