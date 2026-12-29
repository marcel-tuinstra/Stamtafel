// Wie mag erin: netwerk en sleutel, de rem op raden en de weigerteksten. Bij twijfel weigeren.
import { createHash } from 'node:crypto';
import { maakLijsten } from './lijsten.mjs';
import { ipSleutel, klantIp, maakIpLijst, normaalIp, THUISREEKSEN } from './netwerk.mjs';

const KWARTIER = 15 * 60 * 1000;
const UUR = 60 * 60 * 1000;
// Over alle adressen samen: meer verschillende foute waarden in een kwartier, dan neemt de hub even geen codes aan.
const TE_DRUK = 500;
// Zoveel van één adres tellen daarbij mee: per kwartier. Voor het seintje aan de host (zie opslag.mjs) ook zoveel per dag.
// Zo kan één buitenstaander niet de hele hub dichtzetten of elke nieuwkomer verdacht maken.
const PER_ADRES = 10;

export function startTekst({ domeinen }) {
  if (!domeinen.length) return 'Iedereen die hier kan komen';
  // Op /hubbeheer mag de lijst ook losse adressen hebben.
  return domeinen.some((regel) => regel.includes('@')) ? 'Alleen met een e-mailadres op de lijst' : 'Alleen met een e-mailadres van een vast domein';
}

export function netwerkTekst({ ipLijst, bereik }) {
  if (ipLijst) return 'Vaste lijst van IP-adressen';
  return bereik === 'openbaar' ? 'Geen beperking op IP-adres' : 'Alleen eigen netwerk';
}

// Vol = de oudste eruit, zodat het geheugen niet kan vollopen.
function bewaar(map, sleutel, waarde, max) {
  if (!map.has(sleutel) && map.size >= max) map.delete(map.keys().next().value);
  map.set(sleutel, waarde);
}

const vingerafdruk = (tekst) => createHash('sha256').update(tekst).digest('hex');

const dagVan = (tijd) => {
  const d = new Date(tijd);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((deel) => String(deel).padStart(2, '0')).join('-');
};

export function maakToegang({ instellingen, db, sleutels, klok, log, lijsten = maakLijsten({ db, instellingen }) }) {
  const { adres, proxies, bereik } = instellingen;
  // Een hub voor het eigen netwerk blijft dicht, ook als de router een poort doorzet.
  const thuis = bereik === 'openbaar' ? null : maakIpLijst(THUISREEKSEN);
  const fouten = new Map();
  const perAdres = new Map();
  let proxyGemeld = false;
  let samen = { sinds: -Infinity, begin: -Infinity, gezien: new Set() };
  const perDag = new Map();

  function venster(teller) {
    const sleutel = ipSleutel(teller);
    const v = fouten.get(sleutel);
    if (v && klok() - v.sinds >= KWARTIER) {
      fouten.delete(sleutel);
      return undefined;
    }
    return v;
  }

  // Een sleutel die hier ooit gold, is geen raden. Een oude computer blijft hem proberen, en dat mag de teller niet opblazen.
  const gold = (waarde) => Boolean(db.prepare(`SELECT 1 FROM sleutels WHERE hash = :hash AND ingetrokken_op IS NOT NULL
    UNION ALL SELECT 1 FROM oude_sleutels WHERE hash = :hash`).get({ hash: createHash('sha256').update(waarde).digest() }));

  const druk = () => klok() - samen.sinds < KWARTIER;

  // Loopt het raden door in het volgende kwartier, dan blijft begin staan: een rader maakt anders even eerder sleutels.
  function volgendKwartier() {
    const door = samen.gezien.size > TE_DRUK && klok() - samen.sinds < 2 * KWARTIER;
    samen = { sinds: klok(), begin: door ? samen.begin : klok(), gezien: new Set() };
  }

  const telUur = (tabel) => db.prepare(`INSERT INTO ${tabel} (uur, aantal) VALUES (?, 1) ON CONFLICT (uur) DO UPDATE SET aantal = aantal + 1`)
    .run(Math.floor(klok() / UUR));

  // Elke foute code of sleutel telt één keer, hoe vaak hij ook terugkomt.
  function telFout({ teller }, waarde) {
    let v = venster(teller);
    if (!v) {
      v = { sinds: klok(), gezien: new Set() };
      bewaar(fouten, ipSleutel(teller), v, 10_000);
    }
    const afdruk = vingerafdruk(waarde);
    const nieuw = !v.gezien.has(afdruk);
    if (nieuw && v.gezien.size >= PER_ADRES) return;
    v.gezien.add(afdruk);
    if (!druk()) volgendKwartier();
    if (samen.gezien.size <= TE_DRUK) samen.gezien.add(afdruk);
    if (!nieuw || gold(waarde)) return;
    telUur('foute_pogingen');
    const vandaag = `${dagVan(klok())} ${ipSleutel(teller)}`;
    const eerder = perDag.get(vandaag) ?? 0;
    if (eerder >= PER_ADRES) return;
    bewaar(perDag, vandaag, eerder + 1, 10_000);
    telUur('raad_pogingen');
  }

  // Een sleutel haal je op /host zo op. Daarom telt bij drukte alleen een sleutel van vóór het raden.
  const hadAl = ({ id }) => db.prepare('SELECT gemaakt_op FROM sleutels WHERE id = ?').get(id).gemaakt_op < samen.begin;

  const teksten = {
    proxy: `Deze hub werkt alleen via ${adres}.`,
    ip_onbekend: 'Deze lobby werkt alleen vanaf bepaalde netwerken, en kan niet zien op welk netwerk jij zit. Dat ligt niet aan jou. Meld het aan degene die de lobby-server beheert: de proxy geeft geen IP-adres door.',
    ip: 'Deze lobby werkt alleen vanaf bepaalde netwerken, zoals dat van je werk. Jij zit nu op een ander netwerk. Verbind met dat netwerk of met de VPN en probeer het opnieuw.',
    sleutel: 'Deze computer heeft geen toegang meer. Vraag om een nieuwe link en plak die achter /lobby.',
  };

  return {
    // Voor elk verzoek. teller = het adres waarop we pogingen tellen.
    ipVan(req) {
      const remote = normaalIp(req.socket.remoteAddress);
      const ip = klantIp({ remote, xff: req.headers['x-forwarded-for'], proxies });
      if (!ip && !proxyGemeld && proxies?.bevat(remote)) {
        proxyGemeld = true;
        log('Let op: de proxy stuurt geen bruikbare X-Forwarded-For. Alle bezoekers tellen nu als één adres.');
      }
      let reden = null;
      // Elke keer opnieuw: een wijziging op /hubbeheer werkt meteen.
      const ipLijst = lijsten.netwerk() ?? thuis;
      if (proxies && !proxies.bevat(remote)) reden = 'proxy';
      else if (ipLijst && !ip) reden = 'ip_onbekend';
      else if (ipLijst && !ipLijst.bevat(ip)) reden = 'ip';
      return { ip, teller: ip ?? remote, reden };
    },

    // /hubbeheer en wat die pagina nodig heeft volgen de lijst niet: zo sluit de eigenaar zichzelf niet buiten.
    // Een hub voor het eigen netwerk houdt ze wel daarbinnen. bron: uit ipVan.
    zonderLijst(bron) {
      if (bron.reden === 'proxy') return bron;
      const reden = !thuis ? null : !bron.ip ? 'ip_onbekend' : thuis.bevat(bron.ip) ? null : 'ip';
      return { ...bron, reden };
    },

    // Wie je bent, komt alleen uit de sleutel. Een foute telt mee bij het raden, maar een goede gaat altijd door.
    keur(bron, koppen) {
      if (bron.reden) return { ok: false, reden: bron.reden };
      const kop = koppen['x-lobby-sleutel'] ?? '';
      const houder = sleutels.zoek(kop);
      if (houder) return { ok: true, email: houder.wie, computerId: houder.id, computerNaam: '', host: houder.host };
      if (kop) telFout(bron, kop);
      return { ok: false, reden: 'sleutel' };
    },

    // Na 10 foute codes of sleutels in een kwartier neemt de hub van dit adres geen code meer aan.
    geraden: ({ teller }) => (venster(teller)?.gezien.size ?? 0) >= PER_ADRES,
    // Geldt voor wie een code probeert zonder sleutel die er al was, tot het kwartier om is. houder: wie de sleutel geeft.
    teDruk: (houder) => druk() && samen.gezien.size > TE_DRUK && !(houder && hadAl(houder)),
    telFout,

    weigertekst: (reden) => teksten[reden],

    // Dezelfde fout bij elk bericht telt één keer per dag. wat = de code of sleutel, alleen voor die vergelijking.
    tel(reden, bron, wat = '') {
      const dag = dagVan(klok());
      db.prepare('DELETE FROM weigeringen WHERE dag <> ?').run(dag);
      // Eén adres krijgt hooguit 100 plekken, anders zet het de telling en het log voor iedereen dicht.
      const vanAdres = `${dag} ${ipSleutel(bron.teller)}`;
      const eerder = perAdres.get(vanAdres) ?? 0;
      const vandaag = db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dag).n;
      if (eerder >= 100 || vandaag >= 10_000) return;
      const sleutel = vingerafdruk(JSON.stringify([ipSleutel(bron.teller), reden, wat]));
      if (!db.prepare('INSERT OR IGNORE INTO weigeringen (dag, sleutel) VALUES (?, ?)').run(dag, sleutel).changes) return;
      bewaar(perAdres, vanAdres, eerder + 1, 10_000);
      const tijd = new Date(klok()).toISOString();
      log(`${tijd} geweigerd: ${reden}, IP ${bron.ip ?? 'onbekend'}`);
      if (eerder + 1 === 100) log(`${tijd} grens: 100 weigeringen van IP ${bron.ip ?? 'onbekend'}. Vandaag logt de hub dit adres niet meer.`);
      if (vandaag + 1 === 10_000) log(`${tijd} grens: 10000 weigeringen. Vandaag logt de hub geen weigeringen meer.`);
    },

    geweigerdVandaag() {
      return db.prepare('SELECT count(*) AS n FROM weigeringen WHERE dag = ?').get(dagVan(klok())).n;
    },
  };
}
