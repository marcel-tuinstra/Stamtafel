// Links en sleutels: een link laat iemand binnen, een sleutel zegt daarna wie dat is.
import { createHash, randomInt } from 'node:crypto';
import { hierBij, soortVan } from './activiteit.mjs';
import { hoortErbij, moetAdres, noemtAdres } from './adresboek.mjs';
import { GRENS_TEKST } from './grenzen.mjs';
import { maakBestaat } from './hernoemen.mjs';
import { aantalComputers, koppelVan, lobbyVan, neemAf, noteerNieuw, rondAf, zitVol } from './koppelen.mjs';
import { BEZETTE_NAMEN, isZin, naamVan, nieuweNaam, noemtPlek, normaalEmail, willekeurig, zonderPlek } from './namen.mjs';
import { geldigeLink, inTransactie, komtBinnen, lobbyVol, nieuweLink, toonCode, transactie, trekLinksIn } from './opslag.mjs';
import { isHandleVanAnder } from './plek.mjs';

// Zo leest de hub wat iemand overtypt: een O is een nul, een I of L een een.
export const leesCode = (tekst) => String(tekst ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');

const hashVan = (sleutel) => createHash('sha256').update(sleutel).digest();

const NIET_GELUKT = {
  onbekend: [404, 'Deze link of code klopt niet. Kopieer hem nog eens helemaal, of vraag om een nieuwe.'],
  verlopen: [410, 'Deze link is verlopen. Vraag om een nieuwe.'],
  ingetrokken: [410, 'Deze link is niet meer geldig. Vraag om een nieuwe.'],
  vol: [410, 'Deze link is al door {max} mensen gebruikt. Vraag om een nieuwe.'],
  gesloten: [410, 'Deze lobby is gesloten. Vraag degene die je uitnodigde of er een nieuwe is.'],
  lobby_vol: [410, 'Deze lobby zit vol. Vraag degene die je uitnodigde om plek te maken.'],
  te_vaak: [429, 'Er is te vaak een verkeerde code geprobeerd. Wacht een kwartier en probeer het dan opnieuw.'],
  te_druk: [429, 'Er wordt nu heel veel geraden naar codes. Daarom neemt de hub even geen codes aan. Probeer het over een kwartier opnieuw.'],
  terug: [403, 'Deze link is voor iemand die al meedeed. Open hem op de computer waarmee je meedeed, of vraag de host om een gewone uitnodiging.'],
  ip_druk: [429, GRENS_TEKST.ip_druk],
  hub_vol: [429, GRENS_TEKST.hub_vol],
  // Geen fout van de link: de plugin vraagt de naam en probeert het opnieuw.
  naam: [200, 'Onder welke naam doe je mee? Alleen je eigen naam, zonder computer of AI.'],
  // Ook geen fout: de eigenaar wacht op iemand van zijn lijst.
  email: [200, 'Met welk e-mailadres ben je uitgenodigd?'],
  // Een link voor nog een computer van dezelfde persoon. De plugin vraagt eerst of dat klopt. Een oude plugin toont deze zin.
  koppel: [200, 'Met deze link hoort deze computer bij iemand die al meedoet. Werk eerst de lobby in Claude bij, en gebruik de link dan opnieuw.'],
  computers_vol: [410, 'Bij deze persoon horen al te veel computers. Haal er eerst een weg.'],
};

// Dezelfde zinnen op de pagina en in de chat. Nooit de naam van een lobby.
export function linkFout(reden, max) {
  const [status, tekst] = NIET_GELUKT[reden];
  if (reden === 'vol' && max === 1) return { status, tekst: 'Deze link is al gebruikt. Vraag om een nieuwe.' };
  return { status, tekst: tekst.replace('{max}', max) };
}

export function maakSleutels(db, { klok = Date.now } = {}) {
  const zoekLink = (code) => db.prepare(`SELECT k.*, l.naam, l.status, l.eigenaar FROM links k
    LEFT JOIN lobbys l ON l.id = k.lobby_id WHERE k.code = ?`).get(leesCode(code));

  // Waarom een link niet werkt, of null. Sluiten trekt de links ook in, dus dat gaat voor.
  function waaromNiet(link) {
    if (!link) return 'onbekend';
    if (link.status === 'gesloten') return 'gesloten';
    // Een link zonder lobby en zonder naam is een hostlink van een oudere hub. Die is niet meer nodig.
    if (link.ingetrokken_op !== null || (!link.lobby_id && !link.wie)) return 'ingetrokken';
    if (klok() >= link.verloopt_op) return 'verlopen';
    return link.gebruikt >= link.max ? 'vol' : null;
  }

  // Voor het eerst gebruikt: vanaf nu geldt de nieuwe sleutel, en is een kopie van de oude niets meer waard.
  function neemInGebruik(hash) {
    const rij = db.prepare(`SELECT s.id, s.wie, s.host FROM wissels w JOIN sleutels s ON s.id = w.computer_id AND s.ingetrokken_op IS NULL
      WHERE w.hash = ?`).get(hash);
    if (!rij) return null;
    inTransactie(db, () => {
      db.prepare('INSERT OR IGNORE INTO oude_sleutels (hash) SELECT hash FROM sleutels WHERE id = ?').run(rij.id);
      db.prepare('UPDATE sleutels SET hash = ? WHERE id = ?').run(hash, rij.id);
      db.prepare('DELETE FROM wissels WHERE computer_id = ?').run(rij.id);
    });
    return rij;
  }

  function zoek(sleutel) {
    if (!sleutel) return null;
    const hash = hashVan(sleutel);
    const rij = db.prepare('SELECT id, wie, host FROM sleutels WHERE hash = ? AND ingetrokken_op IS NULL').get(hash) ?? neemInGebruik(hash);
    if (!rij) return null;
    db.prepare('UPDATE sleutels SET laatst_gebruikt_op = ? WHERE id = ?').run(klok(), rij.id);
    return { id: rij.id, wie: rij.wie, host: rij.host === 1 };
  }

  const bestaat = maakBestaat(db);

  // Noemde iemand de plek erbij, zoals sanne-windows-claude, dan gaat die eraf: die komt er vanzelf achter.
  // De plugin zegt dat erbij.
  const afgehaald = (gevraagd) => {
    const heel = naamVan(gevraagd, 200);
    return zonderPlek(heel) === heel ? {} : { afgehaald: true };
  };

  function vrijeNaam(gevraagd) {
    const basis = nieuweNaam(gevraagd) || 'gast';
    for (let n = 1; ; n += 1) {
      // Bij een heel gewone naam niet duizenden nummers aflopen.
      const nummer = n === 1 ? '' : `-${n <= 100 ? n : randomInt(101, 1_000_000)}`;
      const naam = `${[...basis].slice(0, 40 - nummer.length).join('').replace(/-$/, '')}${nummer}`;
      if (!BEZETTE_NAMEN.has(naam) && !bestaat(naam) && !isHandleVanAnder(db, naam)) return naam;
    }
  }

  // 32 tekens van 5 bits: 160 bits.
  const maakSleutel = () => `lob_${willekeurig(32)}`;

  function nieuweSleutel(wie, host) {
    let id = willekeurig(6);
    while (db.prepare('SELECT 1 FROM sleutels WHERE id = ?').get(id)) id = willekeurig(6);
    const sleutel = maakSleutel();
    db.prepare('INSERT INTO sleutels (id, hash, wie, host, gemaakt_op) VALUES (?, ?, ?, ?, ?)')
      .run(id, hashVan(sleutel), wie, Number(host), klok());
    return { id, sleutel, wie };
  }

  // Hosten hoort bij de persoon, dus bij al zijn computers.
  const maakHost = (wie) => db.prepare('UPDATE sleutels SET host = 1 WHERE wie = ?').run(wie);

  function koppelComputer({ link, houder, erbij, koppel, computer, nee }) {
    const { wie } = link;
    if (houder?.wie !== wie) {
      if (koppel !== true) return { ...nee('koppel'), wie, ...(houder && { was: houder.wie }) };
      if (zitVol(db, wie)) return nee('computers_vol');
      // Starten mag hij hier alleen als hij dat op zijn andere computer ook mocht.
      const host = Boolean(db.prepare('SELECT 1 FROM sleutels WHERE wie = ? AND host = 1').get(wie));
      const nieuw = houder ? null : nieuweSleutel(wie, host);
      rondAf({ db, nu: klok(), wie, id: nieuw?.id ?? houder.id }, erbij, houder?.wie, computer);
      if (host) maakHost(wie);
      db.prepare('UPDATE links SET gebruikt = gebruikt + 1 WHERE code = ?').run(link.code);
      return { ok: true, ...(nieuw && { sleutel: nieuw.sleutel }), wie, host, lobby: lobbyVan(db, wie, erbij) };
    }
    return { ok: true, wie, host: houder.host, lobby: lobbyVan(db, wie, erbij) };
  }

  // Dezelfde computer, een nieuwe sleutel. De oude werkt tot de nieuwe gebruikt is: een antwoord kan onderweg verloren gaan.
  function volgendeSleutel(id) {
    const sleutel = maakSleutel();
    db.prepare('INSERT OR REPLACE INTO wissels (computer_id, hash, op) VALUES (?, ?, ?)').run(id, hashVan(sleutel), klok());
    return sleutel;
  }

  // Terug na een nieuwe sessie. Werkt alleen met een sleutel die al van precies die persoon is. Anders gebeurt er niets:
  // wie de link onderschept, wordt er niemand mee, en de link blijft te gebruiken.
  function komTerug({ link, terug, reden, sleutel, nee }) {
    if (reden && reden !== 'vol') return nee(reden);
    const houder = zoek(sleutel);
    if (houder?.wie !== terug.wie) return nee('terug');
    const lid = db.prepare('SELECT rol, status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(link.lobby_id, houder.wie);
    const uit = (nieuw, rol) => {
      const antwoord = { ok: true, ...(nieuw && { sleutel: nieuw }), wie: houder.wie, host: houder.host, lobby: { id: link.lobby_id, naam: link.naam, rol } };
      // Geen sleutel erbij voor de grens per dag, en niet te zien voor wie het antwoord krijgt.
      return Object.defineProperty(antwoord, 'gewisseld', { value: true });
    };
    if (reden === 'vol') {
      if (lid?.status !== 'actief') return nee(reden);
      // Nog een keer met de oude sleutel: het vorige antwoord kwam niet aan.
      const wacht = db.prepare('SELECT 1 FROM wissels WHERE computer_id = ?').get(houder.id);
      return uit(wacht && volgendeSleutel(houder.id), lid.rol);
    }
    if (!lid && lobbyVol(db, link.lobby_id)) return nee('lobby_vol');
    const rol = komtBinnen({ db, nu: klok(), email: houder.wie, computerId: houder.id }, link.lobby_id, terug.rol);
    db.prepare('UPDATE terug SET gebruikt_op = ? WHERE code = ?').run(klok(), link.code);
    db.prepare('UPDATE links SET gebruikt = gebruikt + 1 WHERE code = ?').run(link.code);
    return uit(volgendeSleutel(houder.id), rol);
  }

  // email: niet meegestuurd is een oude plugin of een weggeklikte vraag, null is nog niet gevraagd, leeg is liever niet.
  // koppel: de gebruiker zei dat deze computer ook van hem is. computer: hoe die heet, als de link dat niet zegt.
  function wissel({ code, sleutel, naam, email, magErbij, koppel, computer }) {
    const link = zoekLink(code);
    const reden = waaromNiet(link);
    const nee = (waarom) => ({ ok: false, reden: waarom, max: link?.max });
    if (reden === 'onbekend' || reden === 'gesloten') return nee(reden);
    const terug = db.prepare('SELECT * FROM terug WHERE code = ?').get(link.code);
    if (terug) return komTerug({ link, terug, reden, sleutel, nee });

    const houder = zoek(sleutel);
    const deelname = houder && link.lobby_id
      ? db.prepare('SELECT status FROM deelnemers WHERE lobby_id = ? AND email = ?').get(link.lobby_id, houder.wie)
      : undefined;
    // Wie al binnen is, heeft niets meer nodig: nog eens klikken verbruikt niets, ook niet bij een volle of oude link.
    const alBinnen = Boolean(houder && (!link.wie || link.wie === houder.wie)
      && (link.lobby_id ? deelname?.status === 'actief' : houder.host));
    if (reden && !alBinnen) return nee(reden);
    const erbij = koppelVan(db, link.code);
    if (erbij) return koppelComputer({ link, houder, erbij, koppel, computer, nee });
    if (link.lobby_id && !deelname && lobbyVol(db, link.lobby_id)) return nee('lobby_vol');
    // Een persoonlijke link komt van de beheerder: daar gelden de grenzen niet voor.
    if (!houder && !link.wie) {
      const grens = magErbij?.();
      if (grens) return nee(grens);
      if (!naamVan(naam) || isZin(naam) || noemtPlek(nieuweNaam(naam))) return nee('naam');
    }

    if (!reden && email === null && moetAdres(db, link, houder?.wie)) return { ...nee('email'), van: link.eigenaar };

    const nieuw = !houder || (link.wie && link.wie !== houder.wie) ? nieuweSleutel(link.wie ?? vrijeNaam(naam), false) : null;
    const { id, wie } = nieuw ?? houder;
    // Ook een persoonlijke link van de beheerder kan een computer op een bestaande naam zetten. Dat hoort de gebruiker.
    if (nieuw && link.wie && aantalComputers(db, wie) > 1) noteerNieuw(db, klok(), [id]);
    let lobby = null;
    if (link.lobby_id) {
      const opLijst = !reden && typeof email === 'string' ? noemtAdres(db, klok(), link, wie, normaalEmail(email)) : null;
      const rol = komtBinnen({ db, nu: klok(), email: wie, computerId: id }, link.lobby_id, opLijst ?? link.rol);
      if (!reden) hoortErbij(db, link.lobby_id, wie);
      lobby = { id: link.lobby_id, naam: link.naam, rol };
    } else {
      maakHost(wie);
    }
    if (!alBinnen) db.prepare('UPDATE links SET gebruikt = gebruikt + 1 WHERE code = ?').run(link.code);
    const host = db.prepare('SELECT host FROM sleutels WHERE id = ?').get(id).host === 1;
    return { ok: true, ...(nieuw && { sleutel: nieuw.sleutel }), ...(nieuw && !link.wie && afgehaald(naam)), wie, host, lobby };
  }

  // De AI's die in deze lobby zitten, de laatst gebruikte eerst.
  function aisIn(lobbyId) {
    const rijen = db.prepare(`SELECT s.id, s.wie FROM sleutels s JOIN deelnemers d ON d.email = s.wie AND d.lobby_id = ? AND d.status = 'actief'
      WHERE s.ingetrokken_op IS NULL AND coalesce(s.laatst_gebruikt_op, s.gemaakt_op) > ?
      ORDER BY coalesce(s.laatst_gebruikt_op, s.gemaakt_op) DESC`).all(lobbyId, klok() - 30 * 24 * 60 * 60 * 1000);
    const hier = new Set([...Map.groupBy(rijen, (r) => r.wie).values()].flatMap((van) => hierBij(db, lobbyId, van.map((r) => r.id))));
    return rijen.filter((r) => hier.has(r.id)).slice(0, 12).map((r) => soortVan(db, r.id));
  }

  return {
    zoek,
    maakLink: (velden) => nieuweLink(db, klok(), velden),
    linkVan: (lobbyId, rol = 'meepraten') => geldigeLink(db, klok(), lobbyId, rol),
    trekLinksIn: (lobbyId) => trekLinksIn(db, klok(), lobbyId),

    // Alleen kijken: dit verbruikt niets. ais: alleen het soort van wie er meedoen, geen namen.
    bekijk(code) {
      const link = zoekLink(code);
      const reden = waaromNiet(link);
      if (reden) return { ok: false, reden, max: link?.max };
      return {
        ok: true, code: toonCode(link.code), door: link.door, wie: link.wie,
        lobby: link.lobby_id ? { id: link.lobby_id, naam: link.naam } : null, verlooptOp: link.verloopt_op,
        terug: Boolean(db.prepare('SELECT 1 FROM terug WHERE code = ?').get(link.code)),
        ais: aisIn(link.lobby_id),
      };
    },

    // In een transactie, zodat tien mensen tegelijk niet allemaal de laatste plek krijgen.
    wissel: (velden) => transactie(db, () => wissel(velden)),

    // Zonder link, om zelf een lobby te starten. Met een goede sleutel blijf je wie je was,
    // anders raakt een gast die zelf een lobby start zijn andere lobby's kwijt.
    // host: hij gaf een toegestaan e-maildomein op. Zonder domeinlijst is dat niet nodig en leggen we het niet vast.
    registreer: ({ naam, sleutel, host }) => transactie(db, () => {
      const houder = zoek(sleutel);
      if (houder && host) maakHost(houder.wie);
      if (houder) return { wie: houder.wie };
      const nieuw = nieuweSleutel(vrijeNaam(naam), host);
      return { sleutel: nieuw.sleutel, wie: nieuw.wie, ...afgehaald(naam) };
    }),

    geef: ({ wie, host = false }) => transactie(db, () => nieuweSleutel(wie, host)),

    lijst: () => db.prepare('SELECT s.*, c.naam AS computer FROM sleutels s LEFT JOIN computers c ON c.id = s.id ORDER BY s.gemaakt_op, s.rowid').all().map((rij) => ({
      id: rij.id,
      wie: rij.wie,
      computer: rij.computer,
      host: rij.host === 1,
      status: rij.ingetrokken_op === null ? 'geldig' : 'ingetrokken',
      laatstGebruiktOp: rij.laatst_gebruikt_op,
    })),

    // Ook de links van zijn lobby's, anders is die computer met dezelfde link zo weer binnen.
    trekIn: (id) => transactie(db, () => Boolean(neemAf(db, klok(), String(id), true))),

    // Bij een hack: niets van wat er nu rondgaat werkt daarna nog. Namen, lobby's en taken blijven.
    // behoud: het beheerapparaat dat dit vanuit /hubbeheer deed. Vanaf de server blijft er geen een.
    allesIntrekken: ({ behoud = null } = {}) => transactie(db, () => {
      const nu = klok();
      const tel = (van, ...waarden) => db.prepare(`SELECT count(*) AS n FROM ${van}`).get(...waarden).n;
      const link = (welke) => tel(`links WHERE ingetrokken_op IS NULL AND verloopt_op > ? AND gebruikt < max AND ${welke}`, nu);
      // Eerst tellen: wat een computer meeneemt, gaat hieronder al weg.
      const uit = {
        computers: tel('sleutels WHERE ingetrokken_op IS NULL'),
        uitnodigingen: link('wie IS NULL AND code NOT IN (SELECT code FROM terug)'),
        koppelcodes: link('code IN (SELECT code FROM koppels)'),
        terugkeerlinks: link('code IN (SELECT code FROM terug)'),
        persoonlijk: link('wie IS NOT NULL AND code NOT IN (SELECT code FROM koppels)'),
        beheer: tel('sessies WHERE host_hash IS NOT NULL AND tot > ?', nu),
        apparaten: tel('hub_apparaten WHERE id IS NOT ?', behoud),
      };
      db.prepare('DELETE FROM hub_apparaten WHERE id IS NOT ?').run(behoud);
      db.prepare('DELETE FROM hub_links').run();
      for (const { id } of db.prepare('SELECT id FROM sleutels WHERE ingetrokken_op IS NULL').all()) neemAf(db, nu, id, true);
      db.prepare('UPDATE links SET ingetrokken_op = ? WHERE ingetrokken_op IS NULL').run(nu);
      db.prepare('UPDATE sessies SET host_hash = NULL, tot = 0').run();
      for (const tabel of ['koekjes', 'wissels', 'nieuwe_computers']) db.prepare(`DELETE FROM ${tabel}`).run();
      db.prepare("UPDATE aanvragen SET uitslag = 'weg' WHERE uitslag IS NULL").run();
      // Wat vrijgegeven was, wacht weer op een ja: dat kan van de inbreker zijn.
      db.prepare('UPDATE werk SET vrij = 0').run();
      return uit;
    }),
  };
}
