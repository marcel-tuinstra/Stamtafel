// Het beheer van de hele hub, op /hubbeheer. Erin komen begint op de server: `lobby beheerder` maakt een link die een
// kwartier werkt, één keer. Wie die opent en "Onthoud dit apparaat" kiest, komt daarna op dat apparaat meteen binnen.
// Het scherm toont geen berichten of dossiers, en je wordt er nooit iemand anders mee. De routes staan in hub.mjs.
import { createHash, randomBytes } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { KWARTIER, lobbyStand, soortVan } from './activiteit.mjs';
import { isGeheim, NIET_GEPLAATST } from './geheim.mjs';
import { laatsteKopie } from './kopie.mjs';
import { leesRegel, MAX_REGELS } from './lijsten.mjs';
import { willekeurig, zonderPlek } from './namen.mjs';
import { ipSleutel, maakIpLijst } from './netwerk.mjs';
import { hubBericht, inTransactie, trekLinksIn, trekTerugIn } from './opslag.mjs';

export const LINK_MINUTEN = 15;
export const DAGEN = 30;
const DAG = 24 * 60 * 60 * 1000;
// Zoveel mensen en lobby's staan er in één keer op het scherm. De rest komt met "Toon meer" of met zoeken.
const PER_KEER = 20;

const hashVan = (tekst) => createHash('sha256').update(tekst).digest();
// Alles wat de pagina stuurt: alleen tekst, en niet langer dan dat veld kan zijn. Anders leeg.
const veld = (waarde, max) => (typeof waarde === 'string' && waarde.length <= max ? waarde : '');
const nee = (reden, tekst) => ({ ok: false, reden, tekst });

export function nieuweBeheerLink(db, nu) {
  const geheim = willekeurig(32);
  inTransactie(db, () => {
    // Alleen de nieuwste link werkt. Een gebruikte blijft een dag staan, zodat wie hem daarna opent dat te horen krijgt.
    db.prepare('DELETE FROM hub_links WHERE gebruikt_op IS NULL OR tot < ?').run(nu - DAG);
    db.prepare('INSERT INTO hub_links (hash, tot) VALUES (?, ?)').run(hashVan(geheim), nu + LINK_MINUTEN * 60 * 1000);
  });
  return geheim;
}

export function vergeetBeheerders(db) {
  return inTransactie(db, () => {
    const { changes } = db.prepare('DELETE FROM hub_apparaten').run();
    db.prepare('DELETE FROM hub_links').run();
    return Number(changes);
  });
}

// Wat het apparaat over zichzelf zegt, alleen om ze in de lijst uit elkaar te houden.
function apparaatNaam(kop = '') {
  const ua = kop.slice(0, 400);
  const soort = [['iPhone', /iPhone/], ['iPad', /iPad/], ['Android', /Android/], ['Mac', /Macintosh/], ['Windows', /Windows/], ['Linux', /Linux|CrOS/]]
    .find(([, patroon]) => patroon.test(ua))?.[0] ?? 'Onbekend apparaat';
  const browser = [['Edge', /Edg(A|iOS)?\//], ['Opera', /OPR\//], ['Firefox', /Firefox\/|FxiOS\//], ['Chrome', /Chrome\/|CriOS\//], ['Safari', /Safari\//]]
    .find(([, patroon]) => patroon.test(ua))?.[0];
  return browser ? `${soort} · ${browser}` : soort;
}

// Een adres met een @ blijft zoals het is, een naam krijgt een hoofdletter.
const toon = (wie) => (wie.includes('@') ? wie : wie.replace(/^./u, (letter) => letter.toUpperCase()));
const kort = (wie) => toon(zonderPlek(wie.split('@')[0]) || wie);
// Een IPv6-adres verandert vaak achteraan. Op de lijst komt daarom het hele netwerk.
const netVan = (ip) => (isIPv4(ip) ? ip : ipSleutel(ip));
const staatErop = (regels, ip) => Boolean(ip) && maakIpLijst(regels.join(',')).bevat(ip);
const getal = (waarde, max) => Math.min(max, Math.max(PER_KEER, Math.floor(Number.isFinite(waarde) ? waarde : PER_KEER)));
const vraag = (deel) => ({ zoek: veld(deel?.zoek, 100).trim().toLowerCase(), tot: getal(deel?.tot, 1000) });

export function maakHubbeheer({ db, klok, toegang, lijsten, sleutels, instellingen }) {
  const thuis = instellingen.bereik !== 'openbaar';

  const linkVan = (geheim) => db.prepare('SELECT * FROM hub_links WHERE hash = ?').get(hashVan(veld(geheim, 100)));

  // Wat er mis is met deze link, of null als hij nog werkt. Bewust zonder rem: het geheim is 32 tekens, dus raden lukt niet.
  // Telde een foute mee bij de codes, dan zette iemand buiten de lijst het meedoen voor iedereen dicht. En een goede
  // link moet juist na een hack werken, ook als de oude computers op dit adres hun sleutel nog proberen.
  function linkFout(geheim) {
    const rij = linkVan(geheim);
    if (!rij) return nee('onbekend', 'Deze link werkt niet. Maak op de server een nieuwe.');
    if (rij.gebruikt_op !== null) return { ...nee('gebruikt', 'Deze link is al gebruikt.'), apparaat: rij.apparaat };
    if (rij.tot <= klok()) return nee('verlopen', 'Deze link is verlopen. Maak op de server een nieuwe.');
    return null;
  }

  // Wie dit is, of null. Elk gebruik telt opnieuw 30 dagen.
  function apparaat(geheim) {
    if (!geheim) return null;
    const nu = klok();
    db.prepare('DELETE FROM hub_apparaten WHERE laatst_op <= ?').run(nu - DAGEN * DAG);
    return db.prepare('UPDATE hub_apparaten SET laatst_op = ? WHERE hash = ? RETURNING id, naam').get(nu, hashVan(geheim)) ?? null;
  }

  function mensen({ zoek, tot }, nu) {
    const rijen = db.prepare(`SELECT s.id, s.wie, c.naam, s.laatst_gebruikt_op, a.actief_op FROM sleutels s
      LEFT JOIN computers c ON c.id = s.id LEFT JOIN ais a ON a.computer_id = s.id
      WHERE s.ingetrokken_op IS NULL ORDER BY s.wie, s.gemaakt_op, s.rowid`).all();
    const open = new Map(db.prepare("SELECT eigenaar, count(*) AS n FROM lobbys WHERE status = 'open' GROUP BY eigenaar").all().map((r) => [r.eigenaar, r.n]));
    const per = Map.groupBy(rijen, (r) => r.wie);
    const gevonden = [...per].filter(([wie, computers]) => !zoek || [wie, ...computers.map((c) => c.naam ?? '')].some((t) => t.toLowerCase().includes(zoek)));
    return {
      totaal: per.size,
      computers: rijen.length,
      gevonden: gevonden.length,
      rijen: gevonden.slice(0, tot).map(([wie, computers]) => ({
        wie,
        naam: kort(wie),
        adres: wie.includes('@') ? wie : null,
        lobbys: open.get(wie) ?? 0,
        computers: computers.map((c, i) => ({
          id: c.id,
          naam: c.naam ?? `computer-${i + 1}`,
          soort: soortVan(db, c.id),
          laatst: Math.max(c.laatst_gebruikt_op ?? 0, c.actief_op ?? 0) || null,
          bezig: c.actief_op !== null && nu - c.actief_op < KWARTIER,
        })),
      })),
    };
  }

  function lobbys({ zoek, tot }, nu) {
    const open = db.prepare("SELECT * FROM lobbys WHERE status = 'open'").all()
      .sort((a, b) => a.naam.localeCompare(b.naam, 'nl') || a.gemaakt_op - b.gemaakt_op);
    const gevonden = open.filter((l) => !zoek || [l.naam, l.eigenaar].some((t) => t.toLowerCase().includes(zoek)));
    const chat = db.prepare('SELECT max(actief_op) AS op FROM chats WHERE lobby_id = ?');
    return {
      totaal: open.length,
      gevonden: gevonden.length,
      rijen: gevonden.slice(0, tot).map((l) => {
        const actief = chat.get(l.id).op ?? 0;
        return { id: l.id, naam: l.naam, van: toon(l.eigenaar), laatst: Math.max(actief, lobbyStand(db, nu, l).gebeurd), bezig: nu - actief < KWARTIER };
      }),
    };
  }

  function stand(dit, bron, invoer) {
    const nu = klok();
    const lijst = (soort) => ({ vast: lijsten.vast(soort), overgenomen: lijsten.overgenomen(soort), regels: lijsten.regels(soort) });
    const net = lijst('net');
    return {
      nu,
      jij: {
        adres: bron.ip,
        net: bron.ip ? netVan(bron.ip) : null,
        opLijst: net.regels.length ? staatErop(net.regels, bron.ip) : null,
      },
      wie: lijst('wie'),
      net: { ...net, thuis },
      mensen: mensen(vraag(invoer.mensen), nu),
      lobbys: lobbys(vraag(invoer.lobbys), nu),
      apparaten: db.prepare('SELECT id, naam, laatst_op AS laatst FROM hub_apparaten ORDER BY gemaakt_op, rowid').all()
        .map((a) => ({ ...a, dit: a.id === dit.id })),
      kopie: instellingen.kopie ? { laatst: laatsteKopie(instellingen.kopie.map) } : null,
      geweigerd: toegang.geweigerdVandaag(),
    };
  }

  // Een wijziging in een lijst. Sluit de netwerklijst het adres van wie dit doet buiten, dan eerst vragen.
  function zetLijst(soort, regels, bron, toch) {
    if (soort === 'net' && regels.length && !toch && !staatErop(regels, bron.ip)) {
      return nee('eigen_adres', bron.ip
        ? `Je komt nu van ${bron.ip}. Na opslaan komt jouw Claude er vanaf hier niet meer in. Dit beheerscherm blijft wel werken.`
        : 'De hub kan niet zien van welk adres je komt. Na opslaan komt er misschien niemand meer in. Dit beheerscherm blijft wel werken.');
    }
    lijsten.zet(soort, regels);
    return null;
  }

  const DOEN = {
    erbij(dit, bron, { soort, regel, toch }) {
      const nieuw = leesRegel(soort, regel);
      if (!nieuw) {
        if (soort === 'wie') return nee('kan_niet', 'Dit is geen e-mailadres of domein.');
        return nee('kan_niet', veld(regel, 60).trim().endsWith('/0') ? 'Dit laat iedereen toe. Haal dan liever alle regels weg.' : 'Dit is geen IP-adres of reeks.');
      }
      // Dezelfde controle als op alles wat in een lobby komt: geen wachtwoord of sleutel in een lijst.
      if (isGeheim({ db, nu: klok(), email: null }, nieuw)) return nee('kan_niet', NIET_GEPLAATST);
      const regels = lijsten.regels(soort);
      if (regels.includes(nieuw)) return nee('kan_niet', 'Die staat er al.');
      if (regels.length >= MAX_REGELS) return nee('kan_niet', `Er kunnen hooguit ${MAX_REGELS} regels op de lijst.`);
      return zetLijst(soort, [...regels, nieuw], bron, toch);
    },
    weg(dit, bron, { soort, regel, toch }) {
      return zetLijst(soort, lijsten.regels(soort).filter((r) => r !== regel), bron, toch);
    },
    neem_over(dit, bron, { soort }) {
      if (!lijsten.vast(soort)) return nee('kan_niet', 'Deze regel staat niet in lobby.env.');
      lijsten.neemOver(soort);
      return null;
    },
    // Zelfde gevolgen als `lobby weg`: ook de links van de lobby's van deze persoon werken niet meer.
    computer_weg(dit, bron, { id }) {
      return sleutels.trekIn(veld(id, 100)) ? null : nee('kan_niet', 'Die computer is al weg.');
    },
    lobby_sluit(dit, bron, { id }) {
      return inTransactie(db, () => {
        const lobby = db.prepare("SELECT * FROM lobbys WHERE id = ? AND status = 'open'").get(veld(id, 100));
        if (!lobby) return nee('kan_niet', 'Die lobby is al dicht.');
        const nu = klok();
        db.prepare("UPDATE lobbys SET status = 'gesloten' WHERE id = ?").run(lobby.id);
        trekLinksIn(db, nu, lobby.id);
        trekTerugIn(db, nu, lobby.id);
        hubBericht(db, nu, lobby, { soort: 'gesloten', tekst: 'beheerder' });
        return null;
      });
    },
    vergeet(dit, bron, { id }) {
      if (id === dit.id) return nee('kan_niet', 'Dit is het apparaat waar je nu op zit.');
      db.prepare('DELETE FROM hub_apparaten WHERE id = ?').run(veld(id, 100));
      return null;
    },
    alles(dit, bron, { woord }) {
      if (veld(woord, 20).trim().toLowerCase() !== 'alles') return nee('kan_niet', 'Typ het woord alles om door te gaan.');
      sleutels.allesIntrekken({ behoud: dit.id });
      return null;
    },
  };

  return {
    apparaat,
    stand,

    // Kijkt of een link nog werkt. Openen gebruikt hem niet.
    link({ geheim }, dit) {
      const fout = linkFout(geheim);
      // Wie met deze link al onthouden is, gaat gewoon door.
      if (fout?.reden === 'gebruikt' && dit && fout.apparaat === dit.id) return { ok: true };
      return fout ? nee(fout.reden, fout.tekst) : { ok: true };
    },

    // Verbruikt de link en onthoudt dit apparaat. Het geheim gaat alleen in het koekje; hier blijft de hash.
    onthoud({ geheim }, ua) {
      return inTransactie(db, () => {
        const fout = linkFout(geheim);
        if (fout) return nee(fout.reden, fout.tekst);
        const nu = klok();
        const id = willekeurig(12);
        const nieuw = randomBytes(32).toString('base64url');
        db.prepare('INSERT INTO hub_apparaten (id, hash, naam, gemaakt_op, laatst_op) VALUES (?, ?, ?, ?, ?)')
          .run(id, hashVan(nieuw), apparaatNaam(ua), nu, nu);
        db.prepare('UPDATE hub_links SET gebruikt_op = ?, apparaat = ? WHERE hash = ?').run(nu, id, hashVan(geheim));
        return { ok: true, geheim: nieuw };
      });
    },

    doe(dit, bron, invoer) {
      // Alleen tekst: een lijst met één woord erin zou de vergelijkingen hieronder omzeilen.
      const actie = typeof invoer.doe === 'string' && Object.hasOwn(DOEN, invoer.doe) ? DOEN[invoer.doe] : null;
      const lijstActie = ['erbij', 'weg', 'neem_over'].includes(invoer.doe);
      let fout = null;
      if (!actie || (lijstActie && !['wie', 'net'].includes(invoer.soort))) fout = nee('ongeldig', 'Dit verzoek klopt niet.');
      else if (['erbij', 'weg'].includes(invoer.doe) && lijsten.vast(invoer.soort)) fout = nee('kan_niet', 'Deze lijst staat vast in lobby.env.');
      else fout = actie(dit, bron, invoer);
      return { ...(fout ?? { ok: true }), stand: stand(dit, bron, invoer) };
    },
  };
}
