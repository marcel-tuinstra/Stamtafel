// De omgeving lezen en keuren. Bij de eerste fout start de hub niet.
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP, isIPv6 } from 'node:net';
import { resolve } from 'node:path';
import { createSecureContext } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { bereikVan, InstellingFout, maakIpLijst, normaalIp } from './netwerk.mjs';

export { InstellingFout };

const NAMEN = new Set([
  'LOBBY_ADRES', 'LOBBY_LUISTER', 'LOBBY_POORT', 'LOBBY_CERTIFICAAT', 'LOBBY_SLEUTEL', 'LOBBY_PROXIES',
  'LOBBY_HTTP_IN_EIGEN_NETWERK', 'LOBBY_DOMEINEN', 'LOBBY_IP_ADRESSEN', 'LOBBY_CODE_VERPLICHT', 'LOBBY_DATA',
]);
const ADRES = /^https?:\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?\/?$/i;
const DOMEIN = /^([a-z0-9-]+\.)+[a-z0-9-]{2,63}$/;

function stop(tekst) {
  throw new InstellingFout(tekst);
}

function leesWaarden(env) {
  const waarden = {};
  for (const [naam, ruw] of Object.entries(env)) {
    const waarde = String(ruw ?? '').trim();
    if (!naam.startsWith('LOBBY_') || !waarde) continue;
    if (!NAMEN.has(naam)) stop(`Onbekende instelling ${naam}.`);
    waarden[naam] = waarde;
  }
  return waarden;
}

function leesAdres(tekst) {
  const vorm = 'LOBBY_ADRES moet eruitzien als https://lobby.voorbeeld.nl, zonder pad.';
  const delen = ADRES.exec(tekst);
  if (!delen || delen[1].endsWith('.') || !URL.canParse(tekst)) stop(vorm);
  const url = new URL(tekst);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host.endsWith('.') || ['0.0.0.0', '::'].includes(normaalIp(host))) stop(vorm);
  return { url, host };
}

function leesDomeinen(tekst) {
  if (!tekst) return { alle: false, lijst: [] };
  if (tekst === '*') return { alle: true, lijst: [] };
  const delen = tekst.split(',').map((deel) => deel.trim()).filter(Boolean);
  if (!delen.length) stop(`LOBBY_DOMEINEN: "${tekst}" is geen domein.`);
  const lijst = delen.map((deel) => {
    const domein = deel.replace(/^@/, '').toLowerCase();
    if (!DOMEIN.test(domein)) stop(`LOBBY_DOMEINEN: "${deel}" is geen domein.`);
    return domein;
  });
  return { alle: false, lijst };
}

function leesCertificaat(waarden, host) {
  const lees = (naam) => {
    try {
      return readFileSync(waarden[naam]);
    } catch {
      return stop(`${naam} is niet te lezen.`);
    }
  };
  const cert = lees('LOBBY_CERTIFICAAT');
  const key = lees('LOBBY_SLEUTEL');
  const ontleed = (naam, maak) => {
    try {
      return maak();
    } catch {
      return stop(`${naam} is niet te lezen.`);
    }
  };
  const x509 = ontleed('LOBBY_CERTIFICAAT', () => new X509Certificate(cert));
  const sleutel = ontleed('LOBBY_SLEUTEL', () => createPrivateKey(key));
  if (!x509.checkPrivateKey(sleutel)) stop('LOBBY_SLEUTEL hoort niet bij LOBBY_CERTIFICAAT.');
  // Hier de echte klok: dit is een keuring bij het starten.
  const nu = new Date();
  if (nu < x509.validFromDate || nu > x509.validToDate) stop('Het certificaat is niet geldig op dit moment.');
  if (!(isIP(host) ? x509.checkIP(host) : x509.checkHost(host))) stop(`Het certificaat hoort niet bij ${host}.`);
  ontleed('LOBBY_CERTIFICAAT', () => createSecureContext({ cert, key }));
  return { cert, key };
}

export function leesInstellingen(env) {
  const w = leesWaarden(env);

  const bewustHttp = w.LOBBY_HTTP_IN_EIGEN_NETWERK ?? 'nee';
  if (!['ja', 'nee'].includes(bewustHttp)) stop('LOBBY_HTTP_IN_EIGEN_NETWERK moet ja of nee zijn.');
  const codeKeuze = w.LOBBY_CODE_VERPLICHT ?? 'auto';
  if (!['auto', 'ja', 'nee'].includes(codeKeuze)) stop('LOBBY_CODE_VERPLICHT moet auto, ja of nee zijn.');

  const { url, host } = leesAdres(w.LOBBY_ADRES ?? 'http://127.0.0.1:4817');
  if (w.LOBBY_LUISTER && !isIP(w.LOBBY_LUISTER)) stop('LOBBY_LUISTER moet een IP-adres zijn.');
  if (w.LOBBY_POORT && !(/^\d{1,5}$/.test(w.LOBBY_POORT) && Number(w.LOBBY_POORT) <= 65535)) {
    stop('LOBBY_POORT moet een getal van 0 tot en met 65535 zijn.');
  }

  const proxies = w.LOBBY_PROXIES ? maakIpLijst(w.LOBBY_PROXIES, 'LOBBY_PROXIES') : null;
  const ipLijst = w.LOBBY_IP_ADRESSEN ? maakIpLijst(w.LOBBY_IP_ADRESSEN, 'LOBBY_IP_ADRESSEN') : null;
  const domeinen = leesDomeinen(w.LOBBY_DOMEINEN);

  const metCertificaat = Boolean(w.LOBBY_CERTIFICAAT);
  if (metCertificaat !== Boolean(w.LOBBY_SLEUTEL)) stop('Zet LOBBY_CERTIFICAAT en LOBBY_SLEUTEL allebei, of geen van beide.');

  const https = url.protocol === 'https:';
  const bereik = bereikVan(host);
  if (!https && bereik === 'openbaar') stop('LOBBY_ADRES is openbaar en gebruikt http. Gebruik https.');
  if (!https && bereik === 'eigen-netwerk' && bewustHttp !== 'ja') {
    stop('LOBBY_ADRES gebruikt http in je eigen netwerk. Sleutels gaan dan leesbaar over het netwerk. Gebruik https, of zet LOBBY_HTTP_IN_EIGEN_NETWERK=ja.');
  }
  if (https && bewustHttp === 'ja') stop('LOBBY_HTTP_IN_EIGEN_NETWERK hoort niet bij een https-adres.');
  if (!https && (metCertificaat || proxies)) stop('LOBBY_CERTIFICAAT en LOBBY_PROXIES horen bij een https-adres.');
  if (https && metCertificaat && proxies) stop('Kies één manier: een eigen certificaat of een proxy.');
  if (https && !metCertificaat && !proxies) stop('Voor https is een eigen certificaat nodig, of een proxy in LOBBY_PROXIES.');
  const manier = proxies ? 'proxy' : metCertificaat ? 'certificaat' : bereik === 'lokaal' ? 'lokaal' : 'lan';

  // Een IPv6-adres moet ook over IPv6 bereikbaar zijn.
  const standaardLuister = proxies ? '127.0.0.1'
    : bereik === 'lokaal' ? (host === '::1' ? '::1' : '127.0.0.1')
      : isIPv6(host) ? '::' : '0.0.0.0';
  const luister = w.LOBBY_LUISTER ?? standaardLuister;
  // Ook met een eigen certificaat: wie zelf "Host: localhost" stuurt, komt anders van buiten binnen.
  if (!proxies && bereik === 'lokaal' && bereikVan(luister) !== 'lokaal') {
    stop('LOBBY_ADRES is lokaal, maar LOBBY_LUISTER staat open voor het netwerk.');
  }

  const tls = metCertificaat ? leesCertificaat(w, host) : null;

  const geenDomeinen = !domeinen.alle && !domeinen.lijst.length;
  if (geenDomeinen && codeKeuze === 'nee') stop('Zonder LOBBY_DOMEINEN kom je alleen met een uitnodiging binnen. Zet LOBBY_CODE_VERPLICHT niet op nee.');
  if (bereik === 'openbaar' && domeinen.alle && codeKeuze === 'nee' && !ipLijst) {
    stop('Zo kan iedereen op internet erin. Zet LOBBY_CODE_VERPLICHT=ja, een IP-lijst of LOBBY_DOMEINEN.');
  }
  const codeVerplicht = geenDomeinen || codeKeuze === 'ja' || (codeKeuze === 'auto' && bereik === 'openbaar' && !ipLijst);

  const waarschuwingen = [];
  if (manier === 'lan') waarschuwingen.push('Sleutels en berichten gaan onversleuteld over je netwerk.');
  if (bereik === 'openbaar' && !codeVerplicht && !ipLijst) {
    waarschuwingen.push('Het e-mailadres is te vervalsen. Wie een toegestaan domein kent, komt erin.');
  }
  if (bereik === 'eigen-netwerk' && domeinen.alle && !codeVerplicht) waarschuwingen.push('Iedereen in je netwerk kan erin.');

  const data = w.LOBBY_DATA ?? fileURLToPath(new URL('../data', import.meta.url));
  return {
    adres: url.origin,
    host: url.hostname,
    manier,
    bereik,
    luister,
    poort: Number(w.LOBBY_POORT ?? (proxies ? 4817 : url.port || (https ? 443 : 80))),
    tls,
    proxies,
    ipLijst,
    domeinen,
    codeVerplicht,
    data: data === ':memory:' ? data : resolve(data),
    waarschuwingen,
  };
}
