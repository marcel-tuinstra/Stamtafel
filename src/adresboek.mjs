// Mensen op e-mailadres op de lijst van een lobby. Er is geen login, dus een adres is te verzinnen.
// Daarom geldt wat iemand opgeeft alleen voor de eigenaar van wie hij de link kreeg, en nooit voor de hele hub.
// Anders zet een vreemde ben@ op zijn eigen lijst, wisselt zijn eigen link in als ben@, en krijgt daarna Bens uitnodigingen.
import { fout, kent, lijktOp, lobbyVol, nodigUit as nodigNaamUit, nodigLinkUit, nuHeet, trekLinksIn, voorSchrijven } from './opslag.mjs';

const MAX = 50;
export const NIEMAND = 'niemand';

const LEEFT = 'EXISTS (SELECT 1 FROM sleutels s WHERE s.wie = b.wie AND s.ingetrokken_op IS NULL)';

// Wie is dit adres voor deze eigenaar? Werkt geen enkele computer van die persoon nog, dan is het adres weer vrij.
const wieHeeft = (db, eigenaar, adres) =>
  db.prepare(`SELECT wie FROM adresboek b WHERE eigenaar = ? AND adres = ? AND ${LEEFT}`).get(eigenaar, adres)?.wie ?? null;

const doetMee = (db, lobbyId, wie) => Boolean(db.prepare('SELECT 1 FROM deelnemers WHERE lobby_id = ? AND email = ?').get(lobbyId, wie));

const opLijst = (db, lobbyId, adres) => db.prepare('SELECT * FROM lijst WHERE lobby_id = ? AND adres = ?').get(lobbyId, adres);

// Een adres of een naam van vroeger, als naam in de lobby. Alleen van wie je kent.
export const heet = (ctx, wie) => wie && nuHeet(ctx, wieHeeft(ctx.db, ctx.email, wie) ?? wie);

// Deze persoon mag erin, omdat zijn adres op de lijst staat. vanzelf: zonder die lijst had hij geen toegang.
function laatErin(db, lobbyId, adres, wie) {
  const erbij = !doetMee(db, lobbyId, wie);
  if (erbij && lobbyVol(db, lobbyId)) return;
  if (erbij) {
    db.prepare(`INSERT INTO deelnemers (lobby_id, email, rol, status)
      SELECT lobby_id, ?, rol, 'uitgenodigd' FROM lijst WHERE lobby_id = ? AND adres = ?`).run(wie, lobbyId, adres);
  }
  db.prepare('UPDATE lijst SET wie = ?, vanzelf = ? WHERE lobby_id = ? AND adres = ?').run(wie, Number(erbij), lobbyId, adres);
}

// Hij werd op naam uitgenodigd of gebruikte een link van deze lobby. Dan hangt zijn plek niet meer aan een adres.
export const hoortErbij = (db, lobbyId, wie) => db.prepare('UPDATE lijst SET vanzelf = 0 WHERE lobby_id = ? AND wie = ?').run(lobbyId, wie);

function schrijfOp(db, nu, eigenaar, adres, wie) {
  db.prepare("DELETE FROM adresboek WHERE eigenaar = ? AND (adres = ? OR (wie = ? AND adres = ''))").run(eigenaar, adres, wie);
  db.prepare('INSERT INTO adresboek (eigenaar, wie, adres, sinds) VALUES (?, ?, ?, ?)').run(eigenaar, wie, adres, nu);
}

// Een rij zonder adres: deze persoon is al gevraagd, en zijn antwoord telt niet meer.
const nietNogEens = (db, nu, eigenaar, wie) => db.prepare(`INSERT INTO adresboek (eigenaar, wie, adres, sinds) SELECT :eigenaar, :wie, '', :nu
  WHERE NOT EXISTS (SELECT 1 FROM adresboek WHERE eigenaar = :eigenaar AND wie = :wie)`).run({ eigenaar, wie, nu });

// De open lobby's van deze eigenaar waar dit adres nog op iemand wacht.
const wachtend = (db, eigenaar, adres) => db.prepare(`SELECT l.id FROM lijst p JOIN lobbys l ON l.id = p.lobby_id
  WHERE l.eigenaar = ? AND l.status = 'open' AND p.adres = ? AND p.wie IS NULL`).all(eigenaar, adres).map((l) => l.id);

// Moet wie deze link gebruikt zijn adres nog noemen? Alleen als de lijst nog op iemand wacht, en één keer per eigenaar.
export function moetAdres(db, { lobby_id: lobbyId, eigenaar }, wie) {
  if (!lobbyId || wie === eigenaar) return false;
  if (wie && db.prepare('SELECT 1 FROM adresboek WHERE eigenaar = ? AND wie = ?').get(eigenaar, wie)) return false;
  return Boolean(db.prepare(`SELECT 1 FROM lijst b WHERE lobby_id = ? AND (wie IS NULL OR NOT ${LEEFT})`).get(lobbyId));
}

// Met een geldige link van deze eigenaar noemt iemand zijn adres. Wie het eerst komt, heeft het: een tweede neemt het niet over.
// Geeft de rol, of null. Een adres is geen bewijs, dus het maakt van een link om mee te kijken nooit meepraten.
// Wat er gebeurde, hoort alleen de eigenaar.
export function noemtAdres(db, nu, link, wie, adres) {
  if (!moetAdres(db, link, wie)) return null;
  const { lobby_id: lobbyId, eigenaar } = link;
  const rij = adres && opLijst(db, lobbyId, adres);
  // Bezet is het ook door iemand uit een oude lobby, die het adres als naam heeft.
  const bezet = rij && (wieHeeft(db, eigenaar, adres)
    ?? db.prepare(`SELECT wie FROM lijst b WHERE lobby_id = ? AND adres = ? AND ${LEEFT}`).get(lobbyId, adres));
  if (rij && !bezet) {
    schrijfOp(db, nu, eigenaar, adres, wie);
    // Hier laat de link hem binnen, niet de lijst.
    db.prepare('UPDATE lijst SET wie = ?, vanzelf = 0 WHERE lobby_id = ? AND adres = ?').run(wie, lobbyId, adres);
    for (const id of wachtend(db, eigenaar, adres)) laatErin(db, id, adres, wie);
    return [rij.rol, link.rol].includes('meekijken') ? 'meekijken' : rij.rol;
  }
  // Leeg: gevraagd, maar het leverde niets op. Zo vragen we het niet nog eens, en valt er niets te raden.
  nietNogEens(db, nu, eigenaar, wie);
  if (rij) db.prepare("UPDATE lijst SET ook = coalesce(ook || ', ', '') || ? WHERE lobby_id = ? AND adres = ?").run(wie, lobbyId, adres);
  return null;
}

function eisPlek(db, lobbyId, adres) {
  if (opLijst(db, lobbyId, adres)) return;
  const { n } = db.prepare('SELECT count(*) AS n FROM lijst WHERE lobby_id = ?').get(lobbyId);
  if (n >= MAX) fout(`Er staan al ${MAX} adressen op de lijst van deze lobby.`);
}

// Iemand op naam of adres in de lobby zetten. Kent de eigenaar hem al, dan is er geen link nodig.
// Zo niet, dan zegt de hub alleen dat: nooit of een ander hem wel kent.
export function noem(ctx, lobby, wie, rol = 'meepraten') {
  const { db, email } = ctx;
  const nodig = (naam) => nodigNaamUit(ctx, { lobby: lobby.id, wie: naam, rol });
  if (!wie.includes('@')) {
    if (!doetMee(db, lobby.id, wie) && wie !== email && !kent(ctx, wie)) return { onbekend: wie, lijktOp: lijktOp(ctx, wie) };
    const uit = nodig(wie);
    hoortErbij(db, lobby.id, wie);
    return uit;
  }

  // In een oude lobby kan iemand een adres als naam hebben.
  const naam = wieHeeft(db, email, wie) ?? (doetMee(db, lobby.id, wie) || kent(ctx, wie) ? wie : null);
  if (naam === email || wie === email) fout('Je bent zelf de eigenaar.');
  eisPlek(db, lobby.id, wie);
  const vanzelf = Number(Boolean(naam) && !doetMee(db, lobby.id, naam));
  const uit = naam ? { ...nodig(naam), adres: wie } : { onbekend: wie };
  // Wie zijn computers kwijt is, blijft in de rij staan tot een ander het adres krijgt: anders haalt weghalen hem er niet meer uit.
  db.prepare(`INSERT INTO lijst (lobby_id, adres, rol, wie, vanzelf) VALUES (?, ?, ?, ?, ?) ON CONFLICT (lobby_id, adres)
    DO UPDATE SET rol = excluded.rol, wie = coalesce(excluded.wie, wie),
      vanzelf = max(excluded.vanzelf, vanzelf * (excluded.wie IS NULL OR wie IS excluded.wie))`)
    .run(lobby.id, wie, rol, naam, vanzelf);
  return uit;
}

// Van de lijst is ook uit de lobby.
function vanLijst(ctx, lobby, adres) {
  const { db, nu, email } = ctx;
  const rij = opLijst(db, lobby.id, adres);
  const { zonder } = lijstVan(ctx, lobby);
  db.prepare('DELETE FROM lijst WHERE lobby_id = ? AND adres = ?').run(lobby.id, adres);
  // Dat kunnen er twee zijn: wie zijn computer kwijtraakte, en dezelfde persoon onder een nieuwe naam.
  const namen = [...new Set([wieHeeft(db, email, adres), rij?.wie, adres])].filter((wie) => wie && doetMee(db, lobby.id, wie));
  if (!rij && !namen.length) fout(`${adres} staat niet in deze lobby.`);
  const weg = namen.map((wie) => nodigNaamUit(ctx, { lobby: lobby.id, wie, rol: 'geen' }));
  // De link kan al verstuurd zijn.
  trekLinksIn(db, nu, lobby.id);
  return {
    adres, namen, werk: weg.flatMap((w) => w.werk), vragen: weg.flatMap((w) => w.vragen),
    nogBinnen: [...new Set([...(rij?.ook?.split(', ') ?? []), ...(namen.length ? [] : zonder)])].filter((wie) => doetMee(db, lobby.id, wie)),
  };
}

// De eigenaar zegt zelf van wie een adres is. Wie het ten onrechte had, raakt kwijt wat hij alleen daardoor kreeg.
function zetRecht(ctx, lobby, adres, is) {
  const { db, nu, email } = ctx;
  if (is === email) fout('Je bent zelf de eigenaar.');
  if (is !== NIEMAND && !kent(ctx, is)) fout(`Ik ken hier geen "${is}". Zoek met lees op hoe die persoon in de lobby heet.`);
  if (is !== NIEMAND) eisPlek(db, lobby.id, adres);
  const rijen = db.prepare(`SELECT p.lobby_id AS id, l.naam, p.wie, p.vanzelf FROM lijst p JOIN lobbys l ON l.id = p.lobby_id
    WHERE l.eigenaar = ? AND p.adres = ? AND p.wie IS NOT NULL AND p.wie <> ?`).all(email, adres, is);
  const boek = db.prepare('SELECT wie FROM adresboek WHERE eigenaar = ? AND adres = ? AND wie <> ?').get(email, adres, is)?.wie;
  const was = [...new Set([boek, ...rijen.map((r) => r.wie)])].filter(Boolean);
  let kwijt = 0;
  for (const { id, wie, vanzelf } of rijen) {
    db.prepare('UPDATE lijst SET wie = NULL, vanzelf = 0 WHERE lobby_id = ? AND adres = ?').run(id, adres);
    if (!vanzelf) continue;
    // Staat hij daar ook op een ander adres, dan is hij er daardoor terecht.
    const { changes: ookAnders } = db.prepare('UPDATE lijst SET vanzelf = 1 WHERE lobby_id = ? AND wie = ?').run(id, wie);
    if (ookAnders) continue;
    kwijt += db.prepare('DELETE FROM deelnemers WHERE lobby_id = ? AND email = ?').run(id, wie).changes;
    trekLinksIn(db, nu, id);
  }
  db.prepare('DELETE FROM adresboek WHERE eigenaar = ? AND adres = ?').run(email, adres);
  // Anders geeft de verkeerde met dezelfde link zo weer een adres op.
  for (const wie of was) nietNogEens(db, nu, email, wie);
  db.prepare('UPDATE lijst SET ook = NULL WHERE adres = ? AND lobby_id IN (SELECT id FROM lobbys WHERE eigenaar = ?)').run(adres, email);
  const plekken = [...was.map((wie) => ({ id: lobby.id, naam: lobby.naam, wie })), ...rijen.filter((r) => r.id !== lobby.id)];
  const uit = { adres, is, was, kwijt, blijft: plekken.filter((p) => doetMee(db, p.id, p.wie)).map((p) => ({ ...p, hier: p.id === lobby.id })) };
  if (is === NIEMAND) return uit;
  if (!opLijst(db, lobby.id, adres)) db.prepare("INSERT INTO lijst (lobby_id, adres, rol) VALUES (?, ?, 'meepraten')").run(lobby.id, adres);
  schrijfOp(db, nu, email, adres, is);
  for (const id of wachtend(db, email, adres)) laatErin(db, id, adres, is);
  return uit;
}

export function nodigUit(ctx, { is: isVan, ...a }) {
  if (a.wie && !a.wie.includes('@')) a.wie = nuHeet(ctx, a.wie);
  const is = isVan && nuHeet(ctx, isVan);
  const { wie, rol, nieuw } = a;
  if (is !== undefined && (!wie?.includes('@') || rol)) fout('Veld "is" klopt niet.');
  if (!wie || nieuw || (rol === 'geen' && !wie.includes('@'))) return nodigNaamUit(ctx, a);
  const lobby = voorSchrijven(ctx, a.lobby, 'eigenaar');
  if (is !== undefined) return { recht: zetRecht(ctx, lobby, wie, is) };
  if (rol === 'geen') return { weg: vanLijst(ctx, lobby, wie) };
  const uit = noem(ctx, lobby, wie, rol);
  return uit.onbekend ? { ...uit, link: nodigLinkUit(ctx, lobby, rol) } : uit;
}

// Alleen voor de eigenaar: wie op de lijst staat, wie er al is, en wie binnenkwam zonder adres van de lijst.
export function lijstVan({ db, email }, lobby) {
  if (lobby.eigenaar !== email) return { rijen: [], zonder: [] };
  const rijen = db.prepare(`SELECT adres, wie, ook, ${LEEFT} AS leeft FROM lijst b WHERE lobby_id = ? ORDER BY adres`).all(lobby.id);
  const zonder = rijen.some((r) => !r.leeft) ? db.prepare(`SELECT d.email FROM deelnemers d WHERE d.lobby_id = ? AND d.status = 'actief'
    AND d.rol <> 'eigenaar' AND NOT EXISTS (SELECT 1 FROM lijst p WHERE p.lobby_id = d.lobby_id AND (p.wie = d.email OR instr(', ' || p.ook || ', ', ', ' || d.email || ', ') > 0)) ORDER BY d.email`)
    .all(lobby.id).map((d) => d.email) : [];
  return { rijen, zonder };
}
