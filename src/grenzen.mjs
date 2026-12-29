// Iedereen mag een lobby starten. Deze grenzen houden tegen dat iemand de hub volschrijft.
import { ipSleutel } from './netwerk.mjs';

const UUR = 60 * 60 * 1000;
const DAG = 24 * UUR;

export const GRENZEN = {
  // Per dag. Ruim: een heel kantoor zit vaak achter één IP-adres.
  sleutelsPerIp: 300,
  lobbysPerIp: 300,
  lobbysPerPersoon: 50,
  // Verschillende kenmerken (zie herkennen.mjs). Wie er een opgeeft, hoort of iemand met dat account meedoet. Een computer heeft er een of twee.
  kenmerkenPerComputer: 5,
  kenmerkenPerIp: 60,
  // Voor de hele hub: geldige sleutels, en open lobby's van iemand met een geldige sleutel.
  sleutels: 20_000,
  lobbys: 10_000,
  bytes: 1024 ** 3,
};

const MB = 1024 * 1024;

// Beelden (zie beelden.mjs). Wat half verstuurd is, telt al mee: anders zet iemand met lege beloftes de hub dicht.
// Het totaal voor de hele hub is een instelling (LOBBY_BEELDEN_MB).
export const BEELD_GRENZEN = {
  // Een gewone nginx laat standaard 1 MiB per verzoek door.
  stuk: 1_000_000,
  plaatje: 20 * MB,
  video: 200 * MB,
  perKeer: 20,
  perDag: 200,
  perLobby: 2048 * MB,
  // Half verstuurd, per persoon.
  onderweg: 40,
  onderwegBytes: 1024 * MB,
  // Zoveel mag altijd nog beloofd worden, ook als anderen al veel beloofden: zo komen schermafdrukken er altijd door.
  beloofdVrij: 20 * MB,
  // Stukken tegelijk heen of weer, per computer en samen. Elk kost tot 1 MB geheugen.
  tegelijk: 4,
  tegelijkHub: 50,
  // Zo lang mag het duren voor zo'n antwoord is afgenomen.
  afneemTijd: 60_000,
  // Zoveel blijft er op de schijf vrij voor de database.
  schijfVrij: 512 * MB,
};

export const GRENS_TEKST = {
  ip_druk: 'Vanaf jouw netwerk is dit vandaag al heel vaak gedaan. Probeer het morgen nog eens.',
  persoon_druk: "Je hebt vandaag al heel veel lobby's gestart. Probeer het morgen nog eens, of ga verder in een lobby die je al hebt.",
  hub_vol: "Er is nu geen plek voor iets nieuws. Lobby's die er al zijn, werken gewoon door. Vraag degene die deze lobby-server beheert om ruimte te maken.",
};

// Leeg: er staat alleen het doel in, niemand anders deed mee of is uitgenodigd, en de eigenaar was hier al 30 dagen niet.
// Ook een ingetrokken sleutel telt: wie net zijn laptop kwijt is, krijgt zijn lobby terug. Wie nog nooit een sleutel had,
// komt uit een oudere database en moet nog terugkomen.
const LEEG = `SELECT l.id FROM lobbys l WHERE l.gemaakt_op < :voor
  AND (SELECT count(*) FROM regels r WHERE r.lobby_id = l.id) <= 1
  AND (SELECT count(*) FROM gebeurtenissen g WHERE g.lobby_id = l.id AND g.soort NOT IN ('gesloten', 'naam', 'computer', 'stil', 'verdacht')) <= 1
  AND (SELECT count(*) FROM deelnemers d WHERE d.lobby_id = l.id) <= 1
  AND NOT EXISTS (SELECT 1 FROM lijst p WHERE p.lobby_id = l.id)
  AND NOT EXISTS (SELECT 1 FROM antwoorden a WHERE a.lobby_id = l.id)
  AND EXISTS (SELECT 1 FROM sleutels s WHERE s.wie = l.eigenaar)
  AND NOT EXISTS (SELECT 1 FROM sleutels s WHERE s.wie = l.eigenaar
    AND max(s.gemaakt_op, coalesce(s.laatst_gebruikt_op, 0), coalesce(s.ingetrokken_op, 0)) >= :voor)
  AND NOT EXISTS (SELECT 1 FROM links k WHERE k.wie = l.eigenaar AND k.verloopt_op >= :voor)
  AND NOT EXISTS (SELECT 1 FROM links k WHERE k.lobby_id = l.id AND k.verloopt_op >= :voor)
  LIMIT 1000`;
const VAN_LOBBY = ['gelezen', 'wekkers', 'eigen_werk', 'links', 'antwoorden', 'gebeurtenissen', 'regels', 'deelnemers', 'lijst', 'voortgang', 'wekplekken', 'werk', 'via', 'getoond', 'taakpost', 'overdrachten', 'verdacht', 'eruit', 'sessies', 'koekjes', 'terug', 'beelden', 'beeld_tellers'];

// Een sleutel van iemand die nooit in een lobby zat, en die al 30 dagen niets deed. Intrekken, niet wissen: zijn naam mag nooit bij een ander terechtkomen.
const ONGEBRUIKT = `UPDATE sleutels AS s SET ingetrokken_op = :nu WHERE s.ingetrokken_op IS NULL AND s.host = 0
  AND coalesce(s.laatst_gebruikt_op, s.gemaakt_op) < :voor
  AND NOT EXISTS (SELECT 1 FROM deelnemers d WHERE d.email = s.wie)
  AND NOT EXISTS (SELECT 1 FROM gebeurtenissen g WHERE g.door = s.wie OR g.voor_email = s.wie)`;

// Alleen als er iets bij komt: anders is er geen plek nodig. De aanroeper zorgt voor de transactie.
function ruimOp(db, nu) {
  const voor = nu - 30 * DAG;
  for (const { id } of db.prepare(LEEG).all({ voor })) {
    for (const tabel of VAN_LOBBY) db.prepare(`DELETE FROM ${tabel} WHERE lobby_id = ?`).run(id);
    db.prepare('DELETE FROM lobbys WHERE id = ?').run(id);
  }
  db.prepare(ONGEBRUIKT).run({ voor, nu });
}

export function maakGrenzen({ db, klok, grenzen = {} }) {
  const max = { ...GRENZEN, ...grenzen };
  const perIp = { sleutels: new Map(), lobbys: new Map(), kenmerken: new Map() };
  // Welke kenmerken gaf elke computer vandaag op. Alleen in het geheugen.
  const opgegeven = new Map();
  let opgeruimd = -Infinity;

  function vandaag(soort, bron) {
    const v = perIp[soort].get(ipSleutel(bron.teller));
    return v && klok() - v.sinds < DAG ? v : null;
  }

  function vol() {
    // Zo maakt de beheerder plek met lobby weg, zonder dat er een lobby verloren gaat.
    const { sleutels, lobbys } = db.prepare(`SELECT (SELECT count(*) FROM sleutels WHERE ingetrokken_op IS NULL) AS sleutels,
      (SELECT count(*) FROM lobbys l WHERE l.status = 'open'
        AND EXISTS (SELECT 1 FROM sleutels s WHERE s.wie = l.eigenaar AND s.ingetrokken_op IS NULL)) AS lobbys`).get();
    const { bytes } = db.prepare(`SELECT (p.page_count - f.freelist_count) * s.page_size AS bytes
      FROM pragma_page_count p, pragma_freelist_count f, pragma_page_size s`).get();
    return sleutels >= max.sleutels || lobbys >= max.lobbys || bytes >= max.bytes;
  }

  function reden(soort, bron) {
    if (klok() - opgeruimd >= UUR) {
      ruimOp(db, klok());
      opgeruimd = klok();
    }
    if (vol()) return 'hub_vol';
    return (vandaag(soort, bron)?.aantal ?? 0) >= max[`${soort}PerIp`] ? 'ip_druk' : null;
  }

  return {
    // Mag er nog een bij? Zo niet, dan de reden. Eerst opruimen, zodat lege lobby's niet meetellen.
    sleutel: (bron) => reden('sleutels', bron),
    lobby(bron, wie) {
      const { n } = db.prepare('SELECT count(*) AS n FROM lobbys WHERE eigenaar = ? AND gemaakt_op > ?').get(wie, klok() - DAG);
      return n >= max.lobbysPerPersoon ? 'persoon_druk' : reden('lobbys', bron);
    },

    // Mag deze computer dit kenmerk opgeven? Hetzelfde nog eens telt niet.
    kenmerk(bron, computerId, kenmerk) {
      let v = opgegeven.get(computerId);
      if (!v || klok() - v.sinds >= DAG) {
        opgegeven.delete(computerId);
        if (opgegeven.size >= 10_000) opgegeven.delete(opgegeven.keys().next().value);
        v = { sinds: klok(), al: new Set() };
        opgegeven.set(computerId, v);
      }
      if (v.al.has(kenmerk)) return null;
      if (v.al.size >= max.kenmerkenPerComputer || (vandaag('kenmerken', bron)?.aantal ?? 0) >= max.kenmerkenPerIp) return 'ip_druk';
      v.al.add(kenmerk);
      tel('kenmerken', bron);
      return null;
    },

    tel,
  };

  // Er kwam er een bij. Vol = de oudste eruit, zodat het geheugen niet kan vollopen.
  function tel(soort, bron) {
    const v = vandaag(soort, bron);
    if (v) v.aantal += 1;
    else {
      const map = perIp[soort];
      map.delete(ipSleutel(bron.teller));
      if (map.size >= 10_000) map.delete(map.keys().next().value);
      map.set(ipSleutel(bron.teller), { sinds: klok(), aantal: 1 });
    }
  }
}
