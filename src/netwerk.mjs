// IP-adressen, lijsten en het doorgestuurde IP.
import { BlockList, isIPv4, isIPv6 } from 'node:net';

export class InstellingFout extends Error {
  name = 'InstellingFout';
}

// Eén schrijfwijze per adres, anders glipt hetzelfde adres in een andere vorm langs een lijst.
export function normaalIp(tekst) {
  if (typeof tekst !== 'string') return null;
  if (isIPv4(tekst)) return tekst;
  const [kaal] = tekst.split('%');
  if (!isIPv6(kaal)) return null;
  const kort = new URL(`http://[${kaal}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(kort);
  if (!mapped) return kort;
  const getal = Number.parseInt(mapped[1], 16) * 65536 + Number.parseInt(mapped[2], 16);
  return [24, 16, 8, 0].map((schuif) => (getal >>> schuif) & 255).join('.');
}

export function maakIpLijst(tekst, naam = 'IP-lijst') {
  // Twee lijsten: een IPv6-reeks mag nooit per ongeluk ook IPv4 toelaten.
  const v4 = new BlockList();
  const v6 = new BlockList();
  const geenAdres = (waarde) => new InstellingFout(`${naam}: "${waarde}" is geen IP-adres of reeks.`);
  const iedereen = (waarde) => new InstellingFout(`${naam}: "${waarde}" laat iedereen toe. Haal hem weg.`);

  const delen = String(tekst).split(',').map((deel) => deel.trim()).filter(Boolean);
  if (!delen.length) throw geenAdres(String(tekst).trim());
  for (const deel of delen) {
    const [adres, bits, ...rest] = deel.split('/');
    const ip = normaalIp(adres);
    if (!ip || rest.length || (bits !== undefined && !/^\d{1,3}$/.test(bits))) throw geenAdres(deel);
    const max = adres.includes(':') ? 128 : 32;
    let prefix = bits === undefined ? max : Number(bits);
    if (prefix > max) throw geenAdres(deel);
    if (prefix === 0) throw iedereen(deel);
    const vier = isIPv4(ip);
    if (vier && max === 128) {
      prefix -= 96;
      if (prefix === 0) throw iedereen(deel);
      if (prefix < 0) throw geenAdres(deel);
    }
    (vier ? v4 : v6).addSubnet(ip, prefix, vier ? 'ipv4' : 'ipv6');
  }

  return {
    bevat(adres) {
      const ip = normaalIp(adres);
      if (!ip) return false;
      return isIPv4(ip) ? v4.check(ip, 'ipv4') : v6.check(ip, 'ipv6');
    },
  };
}

const LOKAAL = '127.0.0.0/8,::1';
const EIGEN = '10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,169.254.0.0/16,fc00::/7,fe80::/10';
export const THUISREEKSEN = `${LOKAAL},${EIGEN}`;
const lokaal = maakIpLijst(LOKAAL);
const eigen = maakIpLijst(EIGEN);

// Geen DNS: een naam die we niet kennen is openbaar, dat is de strengste keuze.
export function bereikVan(host) {
  const naam = String(host).trim().toLowerCase().replace(/^\[(.*)\]$/, '$1');
  if (normaalIp(naam)) return lokaal.bevat(naam) ? 'lokaal' : eigen.bevat(naam) ? 'eigen-netwerk' : 'openbaar';
  if (naam === 'localhost' || naam.endsWith('.localhost')) return 'lokaal';
  return naam.endsWith('.local') ? 'eigen-netwerk' : 'openbaar';
}

function ipUitDeel(deel) {
  const haken = /^\[([^\]]*:[^\]]*)\](?::\d{1,5})?$/.exec(deel);
  if (haken) return normaalIp(haken[1]);
  const metPoort = /^([\d.]+):\d{1,5}$/.exec(deel);
  return normaalIp(metPoort ? metPoort[1] : deel);
}

// X-Forwarded-For telt alleen van een eigen proxy, en dan van rechts naar links:
// alles links van de klant kan de klant zelf hebben verzonnen.
export function klantIp({ remote, xff, proxies }) {
  const verbinding = normaalIp(remote);
  if (!verbinding || !proxies?.bevat(verbinding)) return verbinding;
  if (typeof xff !== 'string' || !xff || xff.length > 1000) return null;
  let klant = null;
  for (const deel of xff.split(',').reverse()) {
    klant = ipUitDeel(deel.trim());
    if (!klant || !proxies.bevat(klant)) break;
  }
  return klant;
}

// Bij IPv6 heeft één gebruiker een heel /64, dus tellen we per /64.
export function ipSleutel(adres) {
  const ip = normaalIp(adres);
  if (!ip) return 'onbekend';
  if (isIPv4(ip)) return ip;
  const [links, rechts] = ip.split('::').map((stuk) => (stuk ? stuk.split(':') : []));
  const groepen = rechts ? [...links, ...Array(8 - links.length - rechts.length).fill('0'), ...rechts] : links;
  return `${normaalIp(`${groepen.slice(0, 4).join(':')}::`)}/64`;
}
