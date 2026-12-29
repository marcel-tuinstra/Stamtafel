// De twee lijsten van de hub: wie een lobby mag starten, en vanaf welk netwerk je erbij komt. Een regel in lobby.env wint.
// Staat hij er niet, dan beslist wat op /hubbeheer staat. De hub leest dat bij elk verzoek, dus een wijziging werkt meteen.
import { isIPv4 } from 'node:net';
import { domeinToegestaan, normaalEmail } from './namen.mjs';
import { maakIpLijst, normaalIp } from './netwerk.mjs';
import { inTransactie } from './opslag.mjs';

export const MAX_REGELS = 100;
const DOMEIN = /^([a-z0-9-]+\.)+[a-z0-9-]{2,63}$/;
// Zo lang is een e-mailadres hooguit, en een adres of reeks veel korter.
const LANGSTE = { wie: 254, net: 60 };

// Eén schrijfwijze per regel. null: dit is geen regel. wie: een e-mailadres of domein. net: een IP-adres of reeks.
export function leesRegel(soort, tekst) {
  // De grens komt voor elke regex.
  if (typeof tekst !== 'string' || tekst.length > LANGSTE[soort]) return null;
  const kaal = tekst.trim().toLowerCase();
  if (soort === 'wie') {
    const zonder = kaal.replace(/^@/, '');
    if (zonder.includes('@')) return normaalEmail(zonder);
    return zonder.length <= 253 && DOMEIN.test(zonder) ? zonder : null;
  }
  if (kaal.includes(',')) return null;
  try {
    maakIpLijst(kaal);
  } catch {
    return null;
  }
  const [adres, bits] = kaal.split('/');
  const ip = normaalIp(adres);
  const max = isIPv4(ip) ? 32 : 128;
  // Een IPv4-adres in IPv6-vorm telt zijn bits vanaf 96.
  const prefix = bits === undefined ? max : Number(bits) - (isIPv4(ip) && adres.includes(':') ? 96 : 0);
  return prefix === max ? ip : `${ip}/${prefix}`;
}

export function maakLijsten({ db, instellingen }) {
  const { wie, net } = instellingen.vast;
  const vast = { wie, net: net?.map((regel) => leesRegel('net', regel)) ?? null };
  const opgeslagen = (soort) => db.prepare('SELECT regel FROM hub_lijsten WHERE soort = ? ORDER BY rowid').all(soort).map((r) => r.regel);
  const regels = (soort) => vast[soort] ?? opgeslagen(soort);
  let gemaakt = { tekst: '', lijst: null };

  const zet = (soort, nieuw) => inTransactie(db, () => {
    db.prepare('DELETE FROM hub_lijsten WHERE soort = ?').run(soort);
    for (const regel of nieuw) db.prepare('INSERT OR IGNORE INTO hub_lijsten (soort, regel) VALUES (?, ?)').run(soort, regel);
  });

  return {
    vast: (soort) => vast[soort] !== null,
    regels,
    zet,
    // Staat in het scherm al precies wat in lobby.env staat? Dan kan de regel daar weg.
    overgenomen(soort) {
      const hier = new Set(opgeslagen(soort));
      return vast[soort] !== null && hier.size === new Set(vast[soort]).size && vast[soort].every((regel) => hier.has(regel));
    },
    neemOver: (soort) => zet(soort, vast[soort] ?? []),
    // Zonder regels mag iedereen.
    magStarten(email) {
      const lijst = regels('wie');
      return domeinToegestaan(lijst, email) || lijst.includes(email);
    },
    // null: geen lijst.
    netwerk() {
      const tekst = regels('net').join(',');
      if (!tekst) return null;
      if (tekst !== gemaakt.tekst) gemaakt = { tekst, lijst: maakIpLijst(tekst) };
      return gemaakt.lijst;
    },
  };
}
