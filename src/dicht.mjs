// Een taak die een ander op naam van de gebruiker zette of veranderde, en die de gebruiker nog niet zag. Zo'n taak is dicht
// zolang een computer zonder zijn gebruiker aan ander werk mag doorgaan. De plugin ziet niet bij welke taak een stap hoort,
// dus dit is de grens: wat de AI niet las, kan hij niet uitvoeren onder de naam van een taak die wel mocht.
// Las hij de tekst wel, dan begint die computer niets meer uit zichzelf tot de gebruiker daar weer iets typt.
// Alleen bij wie meer computers heeft: anders werkt er niemand zelf een lijst af (zie wekken.mjs).
// Een computer zonder de plugin zegt nooit of er een gebruiker bij is. Daar blijft zo'n taak altijd dicht, tot de gebruiker hem zag op een computer
// met de plugin, of hem aannam. Heeft hij er zo geen, dan kan dat niet, en leest hij hem gewoon: anders komt hij nooit bij zijn eigen taken.
import { lobbyStand, stilTekst } from './activiteit.mjs';
import { computersVan, heeftMeer, heeftPlugin, INHOUD, magDoen, VAN_LID } from './computers.mjs';

// Tabel taakpost, per computer. stand 0: hij kreeg de tekst niet, alleen dat er iets is. 1: de tekst ging mee in een antwoord.
// 2: die kwam ook aan. 3: daarna typte de gebruiker op die computer, dus die kon hem zien. Dan is de taak bekend, op al zijn computers.
// inhoud: het laatste bericht met de hele tekst. In een bericht over voortgang staat alleen het begin.
// Zonder rij, zoals bij nieuws van vóór deze tabel, telt wat er gelezen was toen de gebruiker typte.
const NIEUWE_TAKEN = `WITH nieuw AS (
    SELECT x.nummer, x.stand, x.vervallen, max(e.id) AS id, e.door, ${VAN_LID('x')} AS lid FROM regels x JOIN gebeurtenissen e ON e.lobby_id = x.lobby_id AND e.nummer = x.nummer
      AND e.soort = 'verdeling' AND e.door <> :email
    WHERE x.lobby_id = :lobby AND x.wie = :email AND x.soort = 'verdeling'
      AND NOT EXISTS (SELECT 1 FROM eigen_werk o WHERE o.lobby_id = x.lobby_id AND o.nummer = x.nummer AND o.email = :email)
    GROUP BY x.nummer)
  SELECT n.*, (SELECT max(g.id) FROM gebeurtenissen g WHERE g.lobby_id = :lobby AND g.nummer = n.nummer AND g.id <= n.id AND ${INHOUD('g')}) AS inhoud
  FROM nieuw n WHERE NOT EXISTS (SELECT 1 FROM taakpost p WHERE p.lobby_id = :lobby AND p.nummer = n.nummer AND p.email = :email AND p.stand = 3 AND p.tot >= n.id)
    AND NOT EXISTS (SELECT 1 FROM wekplekken w WHERE w.email = :email AND w.lobby_id = :lobby AND w.mens_id >= n.id
      AND NOT EXISTS (SELECT 1 FROM taakpost p WHERE p.lobby_id = :lobby AND p.nummer = n.nummer AND p.email = :email AND p.computer_id = w.computer_id))
  ORDER BY n.id`;

const postVan = ({ db, email }, lobbyId) => db.prepare('SELECT nummer, computer_id, tot, stand FROM taakpost WHERE lobby_id = ? AND email = ?').all(lobbyId, email);

// Las hij het, en kon de gebruiker het nog nergens zien? Ook als de taak intussen van een ander is: de tekst staat nog in die chat.
const ongezien = (rijen) => rijen.filter((p) => p.stand === 1 || p.stand === 2);

const leeg = (dicht = []) => ({ nieuw: [], stil: new Set(), dicht: new Set(dicht), open: [], kreeg: () => false, uitleg: ZONDER_PLUGIN });

// Hoe het er voor staat. stil: deze computers lazen iets wat de gebruiker nog niet zag. dicht: deze nummers mag deze computer nu niet lezen.
// open: deze moet hij nog krijgen, ook als hij de melding al had. alleen: er is nu geen gebruiker bij.
// plugin: ook waar als een oudere plugin zich nu voor het eerst aanmeldt.
export function post(ctx, lobby, alleen, plugin = heeftPlugin(ctx)) {
  // Zonder plugin houdt de hub niet bij wat er gelezen is: lezen verandert daar niets. Dicht blijft dicht, ook als een ander de lobby sluit.
  if (!plugin) {
    return leeg(computersVan(ctx).some((c) => heeftPlugin(ctx, c.id)) ? ctx.db.prepare(NIEUWE_TAKEN).all({ email: ctx.email, lobby: lobby.id }).map((n) => n.nummer) : []);
  }
  if (lobby.status !== 'open') return leeg();
  const meer = heeftMeer(ctx);
  const rijen = postVan(ctx, lobby.id);
  // Eén computer over, en kreeg die eerder alleen een melding? Dan moet de tekst nog komen.
  if (!meer && !rijen.some((p) => p.computer_id === ctx.computerId)) return leeg();
  const nieuw = ctx.db.prepare(NIEUWE_TAKEN).all({ email: ctx.email, lobby: lobby.id });
  const stil = new Set(ongezien(rijen).map((p) => p.computer_id));
  const kreeg = (id, n) => rijen.some((p) => p.computer_id === id && p.nummer === n.nummer && p.tot >= n.id && p.stand >= 2);
  const { bezig, los } = magDoen(ctx, lobby.id);
  const werkt = meer && alleen && !stil.has(ctx.computerId) && bezig.length + los.length > 0;
  return {
    nieuw, stil, kreeg, uitleg: DICHT,
    dicht: new Set(werkt ? nieuw.map((n) => n.nummer) : []),
    open: werkt ? [] : nieuw.filter((n) => !kreeg(ctx.computerId, n)),
  };
}

// Tot welk bericht las hij deze taak, als hij bericht id zag? Zonder de hele tekst telt het wel als lezen, maar niet als gekregen.
export const leesTot = (n, id, heel) => Math.min(id, heel ? n.id : n.inhoud - 1);

// Dit ging mee naar deze computer: de tekst zelf, of alleen de melding. tot: tot welk bericht.
// Een melding wist nooit dat hij iets las, en een oud bericht nooit dat hij een nieuwer kreeg.
export function onthoudPost({ db, email, computerId }, lobbyId, taken, stand) {
  for (const { nummer, id } of taken) {
    db.prepare(`INSERT INTO taakpost (lobby_id, nummer, email, computer_id, tot, stand) VALUES (:lobby, :nummer, :email, :computer, :id, :stand)
      ON CONFLICT (lobby_id, nummer, email, computer_id) DO UPDATE SET tot = excluded.tot,
        stand = CASE WHEN tot = excluded.tot THEN max(stand, excluded.stand) ELSE excluded.stand END
      WHERE CASE excluded.stand WHEN 0 THEN stand IN (0, 3) AND excluded.tot > tot ELSE stand = 0 OR excluded.tot >= tot END`)
      .run({ lobby: lobbyId, nummer, email, computer: computerId, id, stand });
  }
}

// Het nieuws kwam aan. Geeft hoeveel taken nu voor het eerst te lezen waren.
export const bevestigPost = ({ db, email, computerId }, lobbyId, tot) =>
  db.prepare('UPDATE taakpost SET stand = 2 WHERE lobby_id = ? AND email = ? AND computer_id = ? AND stand = 1 AND tot <= ?').run(lobbyId, email, computerId, tot).changes;

// De gebruiker typte op deze computer. Wat hier te lezen was, kent hij nu, ook als een andere computer van hem dezelfde tekst las.
export const postGezien = ({ db, email, computerId }, lobbyId) => db.prepare(`UPDATE taakpost AS p SET stand = 3
  WHERE lobby_id = :lobby AND email = :email AND stand IN (1, 2) AND EXISTS (SELECT 1 FROM taakpost q WHERE q.lobby_id = p.lobby_id AND q.email = p.email
    AND q.nummer = p.nummer AND q.computer_id = :computer AND q.stand = 2 AND q.tot >= p.tot)`).run({ lobby: lobbyId, email, computer: computerId });

const DICHT = '[nog dicht] Je gebruiker zag deze taak nog niet, en op deze computer staat werk klaar dat die wel vrijgaf. Ga daarmee door en laat deze taak liggen. De tekst lees je met het nummer zodra dat werk klaar is, of bij een volgend bericht van je gebruiker.';

const ZONDER_PLUGIN = '[nog dicht] Een ander zette deze taak op naam van je gebruiker, en die zag hem nog niet. Dit programma heeft geen lobby-plugin, dus de tekst staat hier pas als je gebruiker hem las of oppakte in een chat op een computer die de plugin wel heeft.';

// Zonder de tekst van de ander, ook niet de voortgang of de overdracht: daar kan hij hetzelfde in zetten.
export const dichtDossier = (dossier, dicht, uitleg = DICHT) => (dicht.size ? {
  ...dossier,
  regels: dossier.regels.map((r) => (dicht.has(r.nummer) ? { ...r, tekst: uitleg } : r)),
  voortgang: new Map([...dossier.voortgang].filter(([n]) => !dicht.has(n))),
  overdrachten: new Map([...dossier.overdrachten].filter(([n]) => !dicht.has(n))),
} : dossier);

const rij = (nummers) => nummers.map((n) => `#${n}`).join(', ');

// Wat de lobby alleen de host te zeggen heeft, zolang het speelt. Ook in het dossier: een nieuwe chat ziet oud nieuws niet.
function hostSein({ db, nu, email }, lobby) {
  if (lobby.status !== 'open' || lobby.eigenaar !== email) return [];
  const van = 'Van de lobby zelf, alleen voor je gebruiker:';
  const uit = db.prepare(`SELECT v.wie, v.aantal FROM verdacht v JOIN deelnemers d ON d.lobby_id = v.lobby_id AND d.email = v.wie
    WHERE v.lobby_id = ? AND v.bekend = 0 ORDER BY v.op LIMIT 5`).all(lobby.id)
    .map((v) => `${van} ${v.wie} kwam binnen en zat hier nog nooit, na ${v.aantal} foute sleutels of codes in 24 uur. Je gebruiker heeft nog niet gezegd dat die erbij hoort.`);
  // Het seintje als bericht haalt een nieuwe chat niet, en dan gaat de lobby zonder waarschuwing dicht.
  const stand = lobbyStand(db, nu, db.prepare('SELECT id, gemaakt_op FROM lobbys WHERE id = ?').get(lobby.id));
  return stand.activiteit === 'bijna dicht' ? [...uit, `${van} ${stilTekst(stand).replace(/^Er/, 'er')}`] : uit;
}

// Werk dat wel mocht, ligt hier nu stil. Dat ziet de gebruiker anders niet. sein: ook wat alleen de host hoort.
export function stilUitleg(ctx, lobby, sein = true) {
  return [...(sein ? hostSein(ctx, lobby) : []), ...ligtStil(ctx, lobby)];
}

function ligtStil(ctx, lobby) {
  if (lobby.status !== 'open' || !heeftMeer(ctx)) return [];
  const gelezen = ongezien(postVan(ctx, lobby.id)).filter((p) => p.computer_id === ctx.computerId).map((p) => p.nummer);
  if (!gelezen.length) return [];
  const { bezig, los } = magDoen(ctx, lobby.id);
  const werk = [...bezig, ...los];
  return werk.length ? [`Op deze computer ligt ${rij(werk)} stil als je gebruiker er niet bij is, ook al gaf die het vrij. Dat komt door ${rij(gelezen)}: dat kwam van een ander, jij las het, en je gebruiker heeft het nog niet kunnen zien. Typt je gebruiker hier weer iets, dan gaat het verder. Vertel dat erbij.`] : [];
}
