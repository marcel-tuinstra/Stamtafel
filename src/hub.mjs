// De server: controle op Host, herkomst en toegang, en MCP over HTTP zonder sessies.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer as maakHttp } from 'node:http';
import { createServer as maakHttps } from 'node:https';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { maakActiviteit } from './activiteit.mjs';
import { beheerPagina } from './beheerpagina.mjs';
import { GEEN_BEELD, maakBeelden } from './beelden.mjs';
import { GRENS_TEKST, maakGrenzen } from './grenzen.mjs';
import { DAGEN, maakHubbeheer } from './hubbeheer.mjs';
import { hubbeheerPagina } from './hubbeheerpagina.mjs';
import { maakLijsten } from './lijsten.mjs';
import { isZin, naamUitZin, naamVan, nieuweNaam, noemtPlek, normaalEmail, PLEK_IN_NAAM, TE_LANG } from './namen.mjs';
import { normaalIp } from './netwerk.mjs';
import { VORM } from './bevestig.mjs';
import { noteerProgramma, programmaVan } from './computers.mjs';
import { leesPlek, zetPlek } from './plek.mjs';
import { lobbyBij, noteerVerbinding, openOpslag, STARTEN_MAG_NIET, tellingen, transactie } from './opslag.mjs';
import { maakPluginRepo } from './plugin-repo.mjs';
import { leesCode, linkFout, maakSleutels } from './sleutels.mjs';
import { maakKopieKlok } from './kopie.mjs';
import { maakBeheer } from './sessie.mjs';
import { statusPagina } from './status.mjs';
import { maakToegang, netwerkTekst, startTekst } from './toegang.mjs';
import { bestaatTool, instructies, roepTool, soortProgramma, TOOL_LIJST, vraagBevestiging } from './tools.mjs';
import { aantalAnders, leesVersie, noteerVersie, oudVoorBeelden, vanCodex } from './uitgave.mjs';
import { uitnodigingsPagina } from './uitnodiging.mjs';
import { weigerPagina } from './weigerpagina.mjs';
import { looptBeurt } from './wekken.mjs';

const MAX_BODY = 64 * 1024;
const VERSIES = ['2025-03-26', '2025-06-18', '2025-11-25'];
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const KOPPEN = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
const MCP_FOUT = 'Er ging iets mis in de hub.';
const LETTER = new URL('../web/letter.woff2', import.meta.url);
// Zo lang mag een gebruiker over een venster doen, en zo vaak laten we intussen merken dat we er nog zijn.
const WACHTTIJD = 5 * 60_000;
const TEKEN_VAN_LEVEN = 15_000;
const VENSTERS = 3;
const BEHEER = ['/beheer/open', '/beheer/stand', '/beheer/doe', '/beheer/sluit'];
const HUBBEHEER = ['/hubbeheer/link', '/hubbeheer/onthoud', '/hubbeheer/stand', '/hubbeheer/doe'];
// Dit volgt de IP-lijst niet (zie zonderLijst in toegang.mjs).
const HUBPADEN = ['/hubbeheer', ...HUBBEHEER, '/letter.woff2'];
// Beelden delen (zie beelden.mjs).
const DRUK = 'Er gaan nu te veel beelden tegelijk over de lijn. Probeer het zo nog eens.';
const BEELD = ['/beeld', '/beeld/begin', '/beeld/stuk', '/beeld/klaar', '/beeld/zoek'];

function stuur(res, status, koppen, body = '') {
  res.writeHead(status, koppen);
  res.end(body);
}
const platte = (res, status, tekst, koppen = {}) => stuur(res, status, { 'content-type': 'text/plain; charset=utf-8', ...koppen }, tekst);
const json = (res, status, inhoud) => stuur(res, status, { 'content-type': 'application/json' }, JSON.stringify(inhoud));
const rpcFout = (res, status, id, code, message) => json(res, status, { jsonrpc: '2.0', id, error: { code, message } });

// Leest hooguit max. Is het meer, dan komt er null en is het antwoord al verstuurd.
async function leesBody(req, res, max = MAX_BODY) {
  const delen = [];
  let grootte = 0;
  if (!(Number(req.headers['content-length']) > max)) {
    for await (const deel of req.iterator({ destroyOnReturn: false })) {
      grootte += deel.length;
      if (grootte > max) break;
      delen.push(deel);
    }
    if (grootte <= max) return Buffer.concat(delen);
  }
  teGroot(req, res);
  return null;
}

function teGroot(req, res) {
  platte(res, 413, 'Het verzoek is te groot.', { connection: 'close' });
  // De rest weggooien, anders ziet de afzender het antwoord niet.
  req.resume();
}

export function maakHub(instellingen, { klok = Date.now, log = console.error, grenzen: eigenGrenzen, wachttijd = WACHTTIJD, beeldSchrijf } = {}) {
  const { adres, merk } = instellingen;
  const db = openOpslag(instellingen.data);
  const lijsten = maakLijsten({ db, instellingen });
  const sleutels = maakSleutels(db, { klok });
  const repo = maakPluginRepo({
    adres, map: fileURLToPath(new URL('../plugin', import.meta.url)), codexMap: fileURLToPath(new URL('../codex-plugin', import.meta.url)), tools: TOOL_LIJST,
  });
  const versies = { claude: repo.versie, codex: repo.codex.versie };
  const toegang = maakToegang({ instellingen, db, sleutels, klok, log, lijsten });
  const grenzen = maakGrenzen({ db, klok, grenzen: eigenGrenzen });
  const activiteit = maakActiviteit({ db, klok });
  const beelden = maakBeelden({ db, klok, instellingen, log, grenzen: eigenGrenzen, schrijf: beeldSchrijf });
  const ruimFout = (e) => log(`Fout in de hub bij opruimen: ${e.code ?? e.name}`);
  // Stukken van beelden die nu onderweg zijn, per computer. Elk houdt geheugen vast tot het antwoord weg is.
  const onderweg = { haal: new Map(), stuur: new Map() };
  // Is er plek voor dit verzoek? Dan telt het mee tot het antwoord echt weg is of de lijn dicht. Neemt niemand het af, dan breekt de lijn.
  function neemPlek(plekken, computerId, req, res) {
    const { tegelijk, tegelijkHub, afneemTijd } = beelden.grenzen;
    const eigen = plekken.get(computerId) ?? 0;
    const samen = [...plekken.values()].reduce((som, n) => som + n, 0);
    const { socket } = req;
    if (socket.destroyed || eigen >= tegelijk || samen >= tegelijkHub) return false;
    plekken.set(computerId, eigen + 1);
    const klaar = () => {
      clearTimeout(wacht);
      // Een antwoord dat achter een ander in de rij staat, hoort zelf niet dat de lijn dicht is: dus ook daarop letten.
      res.off('close', klaar);
      socket.off('close', klaar);
      const n = plekken.get(computerId) - 1;
      if (n) plekken.set(computerId, n);
      else plekken.delete(computerId);
    };
    const wacht = setTimeout(() => socket.destroy(), afneemTijd);
    res.once('close', klaar);
    socket.once('close', klaar);
    return true;
  }
  const beheer = maakBeheer({ db, klok, toegang, adres });
  // De tussenstap van een kopie staat naast de database: daar staat al hetzelfde.
  const kopieen = instellingen.kopie && maakKopieKlok(db, instellingen.kopie, {
    klok, log, tussen: instellingen.data === ':memory:' ? undefined : instellingen.data,
  });
  // Voor iedereen dezelfde pagina, zonder gegevens erin.
  const beheerScherm = beheerPagina({ merk });
  const hubbeheer = maakHubbeheer({ db, klok, toegang, lijsten, sleutels, instellingen });
  const hubScherm = hubbeheerPagina({ merk });
  // Voor wie niet op de IP-lijst staat en nog niet onthouden is: dan ook niet de naam en kleur van de hub.
  const hubSlot = hubbeheerPagina({});
  // Op https mag het koekje alleen van deze hub komen en alleen versleuteld mee.
  const veiligKoekje = adres.startsWith('https:');
  const KOEKJE = veiligKoekje ? '__Host-beheer' : 'beheer';
  // Dit koekje gaat alleen mee naar /hubbeheer. Met een eigen pad mag het niet __Host- heten.
  const HUBKOEKJE = veiligKoekje ? '__Secure-hubbeheer' : 'hubbeheer';

  // Eén schrijfwijze per naam, ook voor IPv6.
  const hostNaam = (naam) => (naam.startsWith('[') ? `[${normaalIp(naam.slice(1, -1))}]` : naam.toLowerCase());
  const hosts = new Set([hostNaam(instellingen.host)]);
  if (instellingen.bereik === 'lokaal') for (const naam of ['127.0.0.1', 'localhost', '[::1]']) hosts.add(naam);

  // Tegen DNS-rebinding: alleen onze eigen naam. De poort telt niet.
  function hostKlopt(host = '') {
    const delen = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)(:\d{1,5})?$/.exec(host);
    return Boolean(delen) && hosts.has(hostNaam(delen[1]));
  }

  function cijfers() {
    return {
      ...tellingen(db, klok()),
      anderePlugin: aantalAnders(db, versies, klok()),
      geweigerdVandaag: toegang.geweigerdVandaag(),
      starten: startTekst({ domeinen: lijsten.regels('wie') }),
      netwerk: netwerkTekst({ ipLijst: lijsten.netwerk(), bereik: instellingen.bereik }),
      verbinding: adres.startsWith('https:') ? 'Versleuteld (https)' : 'Niet versleuteld (http)',
      ...activiteit.cijfers(),
    };
  }

  const mislukt = (text, extra) => ({ content: [{ type: 'text', text }], isError: true, ...extra });

  // Wie is dit? Geeft de context voor een tool, of de weigering.
  function toelating(bron, koppen) {
    const keuring = toegang.keur(bron, koppen);
    if (!keuring.ok) {
      toegang.tel(keuring.reden, bron, koppen['x-lobby-sleutel']);
      return { geweigerd: mislukt(toegang.weigertekst(keuring.reden), { _meta: { 'lobby/reden': keuring.reden } }) };
    }
    const { email, computerId } = keuring;
    // Zonder lijst mag iedereen starten.
    const host = !lijsten.regels('wie').length || keuring.host;
    const nu = klok();
    const hier = leesVersie(koppen['x-lobby-versie']);
    // hub: de versie die bij deze computer hoort.
    const plugin = { hier, hub: vanCodex(hier) ? versies.codex : versies.claude, ...versies, oudVoorBeelden: oudVoorBeelden(hier) };
    // Waar dit verzoek vandaan komt, zoals windows-claude. Iets anders telt niet.
    const plek = leesPlek(koppen['x-lobby-plek']);
    transactie(db, () => {
      noteerVerbinding(db, keuring, nu);
      noteerVersie(db, computerId, plugin, nu);
      if (plek) zetPlek({ db, nu, email, computerId }, plek);
    });
    // Wat dit verzoek over zichzelf zegt, voor welk AI-programma het was.
    return { ctx: { db, nu, email, computerId, host, adres, plugin, beelden }, koppen: { versie: hier, plek: plek ?? undefined } };
  }

  function roep(name, invoer, ctx, bron, zelf, keuze) {
    const grens = name === 'start' && ctx.host ? transactie(db, () => grenzen.lobby(bron, ctx.email))
      : name === 'herkennen' && /^[0-9a-f]{64}$/.test(invoer.kenmerk) ? grenzen.kenmerk(bron, ctx.computerId, invoer.kenmerk) : null;
    if (grens) {
      toegang.tel(grens, bron);
      return mislukt(GRENS_TEKST[grens]);
    }
    const uit = roepTool(name, invoer, { ...ctx, nu: klok() }, keuze);
    // Alles behalve nieuws en herkennen is iets doen (zie activiteit.mjs): die stuurt de plugin zelf. Pas hierna: wie start of meedoet, zit dan in een lobby.
    // Behalve als de plugin zegt dat er een beurt loopt: dan werkt de AI, ook als hij in de lobby niets zegt.
    if (name === 'nieuws' ? !uit.isError && looptBeurt(invoer) : name !== 'herkennen') activiteit.noteer(ctx.computerId, zelf, lobbyBij(ctx, invoer.lobby));
    if (name === 'start' && !uit.isError) grenzen.tel('lobbys', bron);
    return uit;
  }

  // Vensters die nog op een antwoord wachten, per kenmerk.
  const wachtend = new Map();

  // Stuurt het programma een venster en wacht op het antwoord. Geeft 'ja', 'nee' of niets, als niemand het bevestigde.
  // Het antwoord komt als eigen verzoek binnen, en telt alleen van dezelfde computer.
  function vraagMens(res, computerId, bericht) {
    const kenmerk = randomUUID();
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-accel-buffering': 'no' });
    res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: kenmerk, method: 'elicitation/create', params: { message: bericht, requestedSchema: VORM } })}\n\n`);
    return new Promise((klaar) => {
      const levend = setInterval(() => res.write(': wacht\n\n'), TEKEN_VAN_LEVEN);
      const stop = (keuze) => {
        clearInterval(levend);
        clearTimeout(op);
        wachtend.delete(kenmerk);
        res.off('close', weg);
        klaar(keuze);
      };
      const weg = () => stop(undefined);
      const op = setTimeout(weg, wachttijd);
      res.once('close', weg);
      wachtend.set(kenmerk, { computerId, stop });
    });
  }

  // Een antwoord van het programma op een venster.
  function ontvang({ id, result }, bron, koppen) {
    const { ctx } = toelating(bron, koppen);
    const venster = wachtend.get(id);
    if (!ctx || venster?.computerId !== ctx.computerId) return;
    const gekozen = result?.action === 'accept' ? result.content?.akkoord : undefined;
    venster.stop(gekozen === 'ja' || gekozen === 'nee' ? gekozen : undefined);
  }

  const kanVragen = (computerId, koppen) => /text\/event-stream/.test(koppen.accept ?? '')
    && programmaVan({ db, computerId })?.venster === 1
    && [...wachtend.values()].filter((v) => v.computerId === computerId).length < VENSTERS;

  async function voerUit(req, res, { id, method, params }, bron) {
    const koppen = req.headers;
    const goed = (result) => json(res, 200, { jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      // De plugin stuurt zijn versie mee. Een oudere niet, maar die stuurt ook geen clientInfo, en dat moet elk ander programma volgens MCP wel.
      const gevraagd = params?.protocolVersion;
      let soort = 'plugin';
      if (koppen['x-lobby-versie'] === undefined && params?.clientInfo) {
        const { ctx } = toelating(bron, koppen);
        if (ctx) transactie(db, () => noteerProgramma(ctx, params));
        soort = ctx ? soortProgramma(ctx) : 'ander';
      }
      return goed({
        protocolVersion: VERSIES.includes(gevraagd) ? gevraagd : VERSIES.at(-1),
        capabilities: { tools: {} },
        serverInfo: { name: 'lobby', version },
        instructions: instructies(soort),
      });
    }
    if (method === 'ping') return goed({});
    if (method === 'tools/list') return goed({ tools: TOOL_LIJST });
    if (method !== 'tools/call') return rpcFout(res, 200, id, -32601, 'Deze methode ken ik niet.');
    const invoer = params?.arguments ?? {};
    if (!bestaatTool(params?.name)) return rpcFout(res, 200, id, -32602, 'Deze tool ken ik niet.');
    if (typeof invoer !== 'object' || Array.isArray(invoer)) return rpcFout(res, 200, id, -32602, 'De invoer klopt niet.');
    const { ctx, geweigerd: nee, koppen: zelf } = toelating(bron, koppen);
    if (nee) return goed(nee);
    const bericht = kanVragen(ctx.computerId, koppen) ? vraagBevestiging(params.name, invoer, ctx) : null;
    if (bericht === null) {
      // Ook een antwoord met de plaatjes zelf kost veel geheugen.
      if (params.name === 'beeld' && invoer.doe === 'haal' && !neemPlek(onderweg.haal, ctx.computerId, req, res)) return goed(mislukt(DRUK, { _meta: { 'lobby/reden': 'druk' } }));
      return goed(roep(params.name, invoer, ctx, bron, zelf));
    }

    let keuze = await vraagMens(res, ctx.computerId, bericht);
    // De hub is intussen gestopt.
    if (!db.isOpen || res.destroyed) return undefined;
    // Opnieuw kijken wie dit is en vanwaar: de computer kan intussen afgekoppeld zijn, of zijn netwerk van de lijst.
    const nu = toelating(toegang.ipVan(req), koppen);
    if (keuze === 'ja' && nu.ctx && vraagBevestiging(params.name, invoer, nu.ctx) !== bericht) keuze = 'veranderd';
    const result = nu.geweigerd ?? roep(params.name, invoer, nu.ctx, bron, zelf, keuze ?? 'geen');
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`);
    return undefined;
  }

  // Alleen JSON via POST en niet vanaf een andere website. Anders is het antwoord al verstuurd.
  function magPosten(req, res) {
    const { origin } = req.headers;
    if (origin !== undefined && origin !== adres) platte(res, 403, 'Verzoek vanaf een andere website geweigerd.');
    else if (req.method !== 'POST') platte(res, 405, 'Deze methode mag hier niet.', { allow: 'POST' });
    else if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) platte(res, 415, 'Stuur application/json.');
    else return true;
    return false;
  }

  async function mcp(req, res, bron) {
    if (!magPosten(req, res)) return undefined;
    const codering = req.headers['content-encoding'] ?? 'identity';
    if (!['identity', 'gzip'].includes(codering)) return platte(res, 415, 'Deze codering ken ik niet.');
    let body = await leesBody(req, res);
    if (!body) return undefined;

    let bericht;
    try {
      if (codering === 'gzip') body = gunzipSync(body, { maxOutputLength: MAX_BODY });
      bericht = JSON.parse(body.toString('utf8'));
    } catch (e) {
      return e.code === 'ERR_BUFFER_TOO_LARGE' ? teGroot(req, res) : rpcFout(res, 400, null, -32700, 'Dit is geen geldige JSON.');
    }
    const isAntwoord = typeof bericht?.id === 'string' && bericht.method === undefined && (bericht.result !== undefined || bericht.error !== undefined);
    if (Array.isArray(bericht) || bericht?.jsonrpc !== '2.0' || (typeof bericht.method !== 'string' && !isAntwoord)) {
      return rpcFout(res, 400, null, -32600, 'Dit is geen geldig verzoek.');
    }
    if (!Object.hasOwn(bericht, 'id')) return stuur(res, 202, {});
    try {
      if (isAntwoord) {
        ontvang(bericht, bron, req.headers);
        return stuur(res, 202, {});
      }
      return await voerUit(req, res, bericht, bron);
    } catch (e) {
      log(`Fout in de hub: ${e.message}`);
      if (res.headersSent) return res.destroy();
      return rpcFout(res, 200, bericht.id, -32603, MCP_FOUT);
    }
  }

  const geweigerd = (reden, tekst) => ({ ok: false, reden, tekst });

  // Typte iemand een hele zin, dan zeggen we dat, met een voorstel als zijn naam erin staat.
  function vraagNaam(naam) {
    if (typeof naam !== 'string' || !naamVan(naam)) return geweigerd('naam', linkFout('naam').tekst);
    if (!isZin(naam) && noemtPlek(nieuweNaam(naam))) return geweigerd('naam', PLEK_IN_NAAM);
    const gehoord = naamUitZin(naam);
    const voorstel = gehoord && !noemtPlek(nieuweNaam(gehoord)) ? gehoord : null;
    return { ...geweigerd('naam', `${TE_LANG}${voorstel ? ` Bijvoorbeeld ${voorstel}.` : ''}`), ...(voorstel && { voorstel }) };
  }

  // Een link of code inwisselen voor een sleutel, en zo meedoen.
  function meedoen({ code, naam, email, koppel, computer }, bron, koppen) {
    const gelezen = leesCode(code);
    const nee = (reden, max) => {
      toegang.tel(reden, bron, gelezen);
      return geweigerd(reden, linkFout(reden, max).tekst);
    };
    if (toegang.geraden(bron)) return nee('te_vaak');
    const sleutel = koppen['x-lobby-sleutel'];
    const houder = sleutels.zoek(sleutel);
    if (sleutel && !houder) toegang.telFout(bron, sleutel);
    // Wie al een sleutel had voor het raden begon, werkt door.
    if (toegang.teDruk(houder)) return nee('te_druk');
    const uit = sleutels.wissel({
      code: gelezen, sleutel, naam: typeof naam === 'string' ? naam : '', email, koppel, computer: typeof computer === 'string' ? computer : '',
      magErbij: () => grenzen.sleutel(bron),
    });
    if (uit.sleutel && !uit.gewisseld) grenzen.tel('sleutels', bron);
    if (uit.ok) return uit;
    // Nog geen naam is geen weigering: de plugin vraagt hem en komt terug.
    if (uit.reden === 'naam') return vraagNaam(naam);
    if (uit.reden === 'email') return { ...geweigerd(uit.reden, linkFout(uit.reden).tekst), van: uit.van };
    if (uit.reden === 'koppel') return { ...geweigerd(uit.reden, linkFout(uit.reden).tekst), wie: uit.wie, was: uit.was };
    if (uit.reden === 'onbekend') toegang.telFout(bron, gelezen);
    return nee(uit.reden, uit.max);
  }

  // Een sleutel om zelf een lobby te starten. Iedereen mag dat, tenzij de hub een lijst heeft van wie mag starten.
  // Het adres telt alleen voor die lijst en wordt nergens bewaard. Mist er nog iets, dan vraagt de plugin dat en komt terug.
  function beginnen({ naam, email }, bron, koppen) {
    const nee = (reden, tekst) => {
      toegang.tel(reden, bron);
      return geweigerd(reden, tekst);
    };
    const sleutel = koppen['x-lobby-sleutel'];
    const houder = sleutels.zoek(sleutel);
    const metLijst = lijsten.regels('wie').length > 0;
    if (metLijst && !houder?.host) {
      if (email === undefined) return geweigerd('email', 'Welk e-mailadres heb je?');
      const gelezen = normaalEmail(email);
      if (!gelezen || !lijsten.magStarten(gelezen)) return nee('domein', STARTEN_MAG_NIET);
    }
    if (!houder) {
      const grens = transactie(db, () => grenzen.sleutel(bron));
      if (grens) return nee(grens, GRENS_TEKST[grens]);
      if (typeof naam !== 'string' || !naamVan(naam) || isZin(naam) || noemtPlek(nieuweNaam(naam))) return vraagNaam(naam);
    }
    const uit = sleutels.registreer({ naam, sleutel, host: metLijst });
    if (uit.sleutel) grenzen.tel('sleutels', bron);
    return { ok: true, ...uit, lobby: null };
  }

  // Wat hier binnenkomt, is geheim: het komt nooit in een foutmelding of in het log.
  async function inwisselen(req, res, bron, pad, doe) {
    if (bron.reden) {
      toegang.tel(bron.reden, bron);
      return json(res, 403, geweigerd(bron.reden, toegang.weigertekst(bron.reden)));
    }
    if (!magPosten(req, res)) return undefined;
    const body = await leesBody(req, res);
    if (!body) return undefined;
    let invoer = null;
    try {
      invoer = JSON.parse(body.toString('utf8'));
    } catch {
      // Hieronder geweigerd, zonder te zeggen wat erin stond.
    }
    if (typeof invoer !== 'object' || invoer === null || Array.isArray(invoer)) {
      return json(res, 400, geweigerd('ongeldig', 'Dit verzoek klopt niet.'));
    }
    try {
      return json(res, 200, doe(invoer, bron, req.headers));
    } catch (e) {
      log(`Fout in de hub bij ${pad}: ${e.code ?? e.name}`);
      return json(res, 500, geweigerd('hub', MCP_FOUT));
    }
  }

  const koekjeUit = ({ headers }, naam = KOEKJE) => (headers.cookie ?? '').split(';').map((deel) => deel.trim())
    .find((deel) => deel.startsWith(`${naam}=`))?.slice(naam.length + 1) ?? null;
  const zetKoekje = (res, waarde, seconden) => res.setHeader('set-cookie',
    `${KOEKJE}=${waarde}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconden}${veiligKoekje ? '; Secure' : ''}`);

  // Het beheerscherm (zie sessie.mjs). Het koekje zegt wie het is; het staat nooit in een antwoord.
  function beheerDoe(pad, invoer, bron, req, res) {
    const oud = koekjeUit(req);
    if (pad === '/beheer/open') {
      const uit = beheer.open(invoer, bron);
      if (!uit.ok) return uit;
      beheer.sluit(oud);
      zetKoekje(res, uit.koekje, Math.floor((uit.tot - klok()) / 1000));
      return { ok: true, tot: uit.tot, stand: uit.stand };
    }
    const houder = pad === '/beheer/sluit' ? null : beheer.houder(oud);
    if (houder) return pad === '/beheer/stand' ? { ok: true, stand: beheer.stand(houder) } : beheer.doe(houder, invoer);
    beheer.sluit(oud);
    zetKoekje(res, '', 0);
    return pad === '/beheer/sluit' ? { ok: true }
      : geweigerd('slot', 'Je beheer is gesloten. De tijd is om, of er is een nieuwe link of sessie gemaakt. Open de nieuwste link uit je chat, of vul beide sleutels opnieuw in.');
  }

  // Het beheer van de hele hub (zie hubbeheer.mjs). Ook hier zegt alleen het koekje wie het is.
  function hubDoe(pad, invoer, bron, req, res) {
    const geheim = koekjeUit(req, HUBKOEKJE);
    const apparaat = hubbeheer.apparaat(geheim);
    const zet = (waarde, seconden) => res.setHeader('set-cookie',
      `${HUBKOEKJE}=${waarde}; HttpOnly; SameSite=Strict; Path=/hubbeheer; Max-Age=${seconden}${veiligKoekje ? '; Secure' : ''}`);
    if (pad === '/hubbeheer/link') return hubbeheer.link(invoer, apparaat);
    if (pad === '/hubbeheer/onthoud') {
      const uit = hubbeheer.onthoud(invoer, req.headers['user-agent']);
      if (!uit.ok) return uit;
      zet(uit.geheim, DAGEN * 24 * 60 * 60);
      return { ok: true };
    }
    if (!apparaat) {
      if (geheim) zet('', 0);
      return geweigerd('slot', 'De hub kent dit apparaat niet meer.');
    }
    // Elk gebruik telt opnieuw 30 dagen, ook voor de browser.
    zet(geheim, DAGEN * 24 * 60 * 60);
    return pad === '/hubbeheer/stand' ? { ok: true, stand: hubbeheer.stand(apparaat, bron, invoer) } : hubbeheer.doe(apparaat, bron, invoer);
  }

  // Alleen vanaf onze eigen pagina. Een browser stuurt Origin bij elke POST mee: ontbreekt hij, dan weigeren.
  function beheerVraag(req, res, bron, pad, doe = beheerDoe) {
    if (!bron.reden && req.headers.origin === undefined) return platte(res, 403, 'Verzoek vanaf een andere website geweigerd.');
    return inwisselen(req, res, bron, pad, (invoer) => doe(pad, invoer, bron, req, res));
  }

  // Beelden: dezelfde controle als bij /mcp, en bij elk verzoek opnieuw of je in die lobby zit. Nooit een koekje.
  async function beeldVraag(req, res, bron, pad, zoek) {
    const { origin } = req.headers;
    const methode = pad === '/beeld' ? 'GET' : 'POST';
    const type = pad === '/beeld/stuk' ? 'application/octet-stream' : 'application/json';
    if (origin !== undefined && origin !== adres) return platte(res, 403, 'Verzoek vanaf een andere website geweigerd.');
    if (req.method !== methode) return platte(res, 405, 'Deze methode mag hier niet.', { allow: methode });
    if (methode === 'POST') {
      if ((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== type) return platte(res, 415, `Stuur ${type}.`);
      if ((req.headers['content-encoding'] ?? 'identity') !== 'identity') return platte(res, 415, 'Deze codering ken ik niet.');
    }
    try {
      const { ctx, geweigerd: nee, koppen: zelf } = toelating(bron, req.headers);
      if (nee) {
        req.resume();
        return json(res, 403, geweigerd(nee._meta['lobby/reden'], nee.content[0].text));
      }
      // Een verzoek kan even duren. Intussen afgekoppeld, of het netwerk van de lijst: dan alsnog niet.
      const nogSteeds = () => {
        const nu = toegang.keur(toegang.ipVan(req), req.headers);
        return nu.ok && nu.email === ctx.email && nu.computerId === ctx.computerId;
      };
      const noteer = (lobbyId) => lobbyId && activiteit.noteer(ctx.computerId, zelf, lobbyId);
      const getal = (naam) => (/^\d{1,12}$/.test(zoek.get(naam) ?? '0') ? Number(zoek.get(naam) ?? 0) : -1);

      // Vóór er iets gelezen wordt.
      const plekken = pad === '/beeld' ? onderweg.haal : pad === '/beeld/stuk' ? onderweg.stuur : null;
      if (plekken && !neemPlek(plekken, ctx.computerId, req, res)) {
        req.resume();
        return json(res, 429, geweigerd('druk', DRUK));
      }

      if (pad === '/beeld') {
        const uit = await beelden.lees(ctx, zoek.get('id'), getal('van'), nogSteeds);
        if (!uit) return json(res, 404, geweigerd('niet_gevonden', GEEN_BEELD));
        noteer(uit.rij.lobby_id);
        return stuur(res, 200, {
          'content-type': uit.rij.soort,
          'content-length': uit.data.length,
          'x-beeld-grootte': uit.rij.grootte,
          'x-beeld-sha256': uit.rij.sha256,
          'content-disposition': 'attachment',
          'content-security-policy': 'sandbox',
        }, uit.data);
      }
      if (pad === '/beeld/stuk') {
        const id = zoek.get('id');
        const uit = await beelden.stuk(ctx, id, getal('van'), () => leesBody(req, res, beelden.stukGrootte), nogSteeds);
        if (!uit) return undefined;
        if (!req.complete) req.resume();
        if (uit.ok) noteer(beelden.lobbyVanBeeld(id));
        return json(res, 200, uit);
      }

      const body = await leesBody(req, res);
      if (!body) return undefined;
      let invoer = null;
      try {
        invoer = JSON.parse(body.toString('utf8'));
      } catch {
        // Hieronder geweigerd, zonder te zeggen wat erin stond.
      }
      if (typeof invoer !== 'object' || invoer === null || Array.isArray(invoer)) {
        return json(res, 400, geweigerd('ongeldig', 'Dit verzoek klopt niet.'));
      }
      if (!db.isOpen || !nogSteeds()) return json(res, 403, geweigerd('sleutel', toegang.weigertekst('sleutel')));
      const nu = { ...ctx, nu: klok() };
      const uit = pad === '/beeld/klaar' ? await beelden.klaar(nu, invoer, nogSteeds) : pad === '/beeld/begin' ? beelden.begin(nu, invoer) : beelden.zoek(nu, invoer);
      if (uit.ok) noteer(uit.lobby?.id ?? lobbyBij(ctx, invoer.lobby));
      return json(res, 200, uit);
    } catch (e) {
      // Een afgebroken verbinding is geen fout van de hub.
      if (req.destroyed && !req.complete) return undefined;
      log(`Fout in de hub bij ${pad}: ${e.code ?? e.name}`);
      if (res.headersSent) return res.destroy();
      return json(res, 500, geweigerd('hub', MCP_FOUT));
    }
  }

  // Kijken verbruikt niets, maar telt wel mee bij het raden.
  function uitnodiging(res, code, bron) {
    const gelezen = leesCode(code);
    const zicht = toegang.geraden(bron) ? { ok: false, reden: 'te_vaak' }
      : toegang.teDruk() ? { ok: false, reden: 'te_druk' } : sleutels.bekijk(gelezen);
    if (!zicht.ok) {
      if (zicht.reden === 'onbekend') toegang.telFout(bron, gelezen);
      toegang.tel(zicht.reden, bron, gelezen);
    }
    const { status, koppen, html } = uitnodigingsPagina(zicht, { repo, nu: klok(), merk });
    return stuur(res, status, koppen, html);
  }

  async function verwerk(req, res) {
    for (const [naam, waarde] of Object.entries(KOPPEN)) res.setHeader(naam, waarde);
    if (!hostKlopt(req.headers.host)) {
      return platte(res, 421, `Onbekende Host-kop. Gebruik ${adres}. Achter een proxy: laat die de Host-kop doorgeven.`);
    }
    const [pad, ...rest] = req.url.split('?');
    const gezien = toegang.ipVan(req);
    const bron = HUBPADEN.includes(pad) ? toegang.zonderLijst(gezien) : gezien;
    try {
      activiteit.opruim();
    } catch (e) {
      // Lukt opruimen niet, dan gaat het verzoek gewoon door.
      ruimFout(e);
    }
    // Na de lobby's, want daar kan er net een dicht zijn gegaan. De bestanden volgen op de achtergrond.
    beelden.opruim().catch(ruimFout);
    if (pad === '/mcp') return mcp(req, res, bron);
    if (pad === '/meedoen') return inwisselen(req, res, bron, pad, meedoen);
    if (pad === '/host') return inwisselen(req, res, bron, pad, beginnen);
    if (BEHEER.includes(pad)) return beheerVraag(req, res, bron, pad);
    if (HUBBEHEER.includes(pad)) return beheerVraag(req, res, bron, pad, hubDoe);
    if (BEELD.includes(pad)) return beeldVraag(req, res, bron, pad, new URLSearchParams(rest.join('?')));
    if (bron.reden) {
      toegang.tel(bron.reden, bron);
      // Een mens in een browser krijgt een pagina die zegt wat er kan. Een plugin houdt de zin.
      if (bron.reden !== 'proxy' && req.method === 'GET' && /text\/html/.test(req.headers.accept ?? '')) {
        const { koppen, html } = weigerPagina({ reden: bron.reden, ip: bron.ip });
        return stuur(res, 403, koppen, html);
      }
      return platte(res, 403, toegang.weigertekst(bron.reden));
    }
    if (req.method === 'GET' && pad.startsWith('/u/')) {
      // Alleen als pagina. Anders zet een andere website met tien verborgen plaatjes jouw hele kantoor op de rem.
      if ((req.headers['sec-fetch-dest'] ?? 'document') !== 'document') return platte(res, 404, 'Niet gevonden.');
      return uitnodiging(res, pad.slice(3), bron);
    }
    if (req.method === 'GET' && pad === '/marketplace.json') {
      return stuur(res, 200, { 'content-type': 'application/json' }, repo.catalogus);
    }
    if (req.method === 'GET' && pad === '/lobby.zip') return stuur(res, 200, { 'content-type': 'application/zip' }, repo.zip);
    if (req.method === 'GET' && pad === '/status.json') return json(res, 200, cijfers());
    // Het lettertype van de pagina's. Het verandert niet, dus een browser mag het houden.
    if (req.method === 'GET' && pad === '/letter.woff2' && existsSync(LETTER)) {
      return stuur(res, 200, { 'content-type': 'font/woff2', 'Cache-Control': 'public, max-age=31536000, immutable' }, readFileSync(LETTER));
    }
    if (req.method === 'GET' && pad === '/beheer') return stuur(res, 200, beheerScherm.koppen, beheerScherm.html);
    if (req.method === 'GET' && pad === '/hubbeheer') {
      const bekend = !gezien.reden || hubbeheer.apparaat(koekjeUit(req, HUBKOEKJE));
      const { koppen, html } = bekend ? hubScherm : hubSlot;
      return stuur(res, 200, koppen, html);
    }
    if (req.method === 'GET' && pad === '/') {
      const { koppen, html } = statusPagina(cijfers(), repo, merk, klok());
      return stuur(res, 200, koppen, html);
    }
    if (pad.startsWith('/plugin.git/') || pad.startsWith('/codex.git/')) {
      const body = await leesBody(req, res);
      if (!body) return undefined;
      const zoek = new URLSearchParams(rest.join('?'));
      const uit = repo.behandel({ methode: req.method, pad, zoek, koppen: req.headers, body });
      if (uit) return stuur(res, uit.status, uit.koppen, uit.body);
    }
    return platte(res, 404, 'Niet gevonden.');
  }

  function behandel(req, res) {
    verwerk(req, res).catch((e) => {
      // Een afgebroken verbinding is geen fout van de hub.
      if (req.destroyed && !req.complete) return;
      log(`Fout in de hub: ${e.message}`);
      if (res.headersSent) res.destroy();
      else platte(res, 500, MCP_FOUT);
    });
  }

  const opties = { headersTimeout: 5000, requestTimeout: 10_000, connectionsCheckingInterval: 1000, ...instellingen.tls };
  const server = instellingen.tls ? maakHttps(opties, behandel) : maakHttp(opties, behandel);
  server.timeout = 60_000;

  return {
    server,
    sleutels,
    activiteit,
    db,
    toegang,
    lijsten,
    kopieen,
    beelden,
    luister: () => new Promise((klaar, mislukt) => {
      server.once('error', mislukt);
      server.listen({ port: instellingen.poort, host: instellingen.luister }, () => {
        server.off('error', mislukt);
        // Meteen kijken of er vandaag al een is. Het antwoord hierop wacht daar niet op.
        kopieen?.kijk();
        beelden.opruim().catch(ruimFout);
        klaar({ poort: server.address().port });
      });
    }),
    sluit: () => new Promise((klaar) => {
      activiteit.stop();
      // Eerst de kopie af, want die leest uit de database.
      const dicht = async () => {
        await kopieen?.stop();
        if (db.isOpen) db.close();
        beelden.stop();
        klaar();
      };
      if (!server.listening) return dicht();
      server.close(dicht);
      return server.closeAllConnections();
    }),
  };
}
