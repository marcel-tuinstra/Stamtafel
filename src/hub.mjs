// De server: controle op Host, herkomst en toegang, en MCP over HTTP zonder sessies.
import { readFileSync } from 'node:fs';
import { createServer as maakHttp } from 'node:http';
import { createServer as maakHttps } from 'node:https';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { maakCodes } from './codes.mjs';
import { normaalIp } from './netwerk.mjs';
import { claudeHook } from './nieuws.mjs';
import { noteerVerbinding, openOpslag, tellingen, transactie } from './opslag.mjs';
import { maakPluginRepo } from './plugin-repo.mjs';
import { statusPagina } from './status.mjs';
import { maakToegang, netwerkTekst, toegangTekst } from './toegang.mjs';
import { bestaatTool, INSTRUCTIES, roepTool, TOOL_LIJST } from './tools.mjs';

const MAX_BODY = 64 * 1024;
const VERSIES = ['2025-03-26', '2025-06-18', '2025-11-25'];
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const KOPPEN = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' };
const MCP_FOUT = 'Er ging iets mis in de hub.';

function stuur(res, status, koppen, body = '') {
  res.writeHead(status, koppen);
  res.end(body);
}
const platte = (res, status, tekst, koppen = {}) => stuur(res, status, { 'content-type': 'text/plain; charset=utf-8', ...koppen }, tekst);
const json = (res, status, inhoud) => stuur(res, status, { 'content-type': 'application/json' }, JSON.stringify(inhoud));
const rpcFout = (res, status, id, code, message) => json(res, status, { jsonrpc: '2.0', id, error: { code, message } });

// Leest hooguit MAX_BODY. Is het meer, dan komt er null en is het antwoord al verstuurd.
async function leesBody(req, res) {
  const delen = [];
  let grootte = 0;
  if (!(Number(req.headers['content-length']) > MAX_BODY)) {
    for await (const deel of req.iterator({ destroyOnReturn: false })) {
      grootte += deel.length;
      if (grootte > MAX_BODY) break;
      delen.push(deel);
    }
    if (grootte <= MAX_BODY) return Buffer.concat(delen);
  }
  teGroot(req, res);
  return null;
}

function teGroot(req, res) {
  platte(res, 413, 'Het verzoek is te groot.', { connection: 'close' });
  // De rest weggooien, anders ziet de afzender het antwoord niet.
  req.resume();
}

export function maakHub(instellingen, { klok = Date.now, log = console.error } = {}) {
  const { adres, domeinen } = instellingen;
  const db = openOpslag(instellingen.data);
  const codes = maakCodes(db, { klok, domeinen });
  const repo = maakPluginRepo({ adres, map: fileURLToPath(new URL('../plugin', import.meta.url)) });
  const toegang = maakToegang({ instellingen, db, codes, klok, log, codeOpdracht: repo.codeOpdracht });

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
      geweigerdVandaag: toegang.geweigerdVandaag(),
      toegang: toegangTekst(instellingen),
      netwerk: netwerkTekst(instellingen),
      verbinding: adres.startsWith('https:') ? 'Versleuteld (https)' : 'Niet versleuteld (http)',
    };
  }

  function roep(name, invoer, bron, koppen) {
    const keuring = toegang.keur(bron, koppen);
    if (!keuring.ok) {
      toegang.tel(keuring, bron, koppen);
      const tekst = toegang.weigertekst(keuring);
      // Een fout in de hook zou bij elk bericht een melding geven.
      if (name === 'nieuws' && invoer.vorm === 'claude-hook') {
        const sessie = typeof invoer.sessie === 'string' ? invoer.sessie : '';
        const eerste = toegang.eersteMelding(bron, sessie, keuring.reden);
        return { content: [{ type: 'text', text: claudeHook(eerste && `${tekst} Meld dit één keer aan je gebruiker.`) }] };
      }
      return { content: [{ type: 'text', text: tekst }], isError: true };
    }
    const nu = klok();
    transactie(db, () => noteerVerbinding(db, keuring, nu));
    return roepTool(name, invoer, { db, nu, email: keuring.email, computerId: keuring.computerId, domeinen });
  }

  function voerUit(res, { id, method, params }, bron, koppen) {
    const goed = (result) => json(res, 200, { jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      const gevraagd = params?.protocolVersion;
      return goed({
        protocolVersion: VERSIES.includes(gevraagd) ? gevraagd : VERSIES.at(-1),
        capabilities: { tools: {} },
        serverInfo: { name: 'lobby', version },
        instructions: INSTRUCTIES,
      });
    }
    if (method === 'ping') return goed({});
    if (method === 'tools/list') return goed({ tools: TOOL_LIJST });
    if (method !== 'tools/call') return rpcFout(res, 200, id, -32601, 'Deze methode ken ik niet.');
    const invoer = params?.arguments ?? {};
    if (!bestaatTool(params?.name)) return rpcFout(res, 200, id, -32602, 'Deze tool ken ik niet.');
    if (typeof invoer !== 'object' || Array.isArray(invoer)) return rpcFout(res, 200, id, -32602, 'De invoer klopt niet.');
    return goed(roep(params.name, invoer, bron, koppen));
  }

  async function mcp(req, res, bron) {
    const { origin } = req.headers;
    if (origin !== undefined && origin !== adres) return platte(res, 403, 'Verzoek vanaf een andere website geweigerd.');
    if (req.method !== 'POST') return platte(res, 405, 'Deze methode mag hier niet.', { allow: 'POST' });
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? '')) return platte(res, 415, 'Stuur application/json.');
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
    if (Array.isArray(bericht) || bericht?.jsonrpc !== '2.0' || typeof bericht.method !== 'string') {
      return rpcFout(res, 400, null, -32600, 'Dit is geen geldig verzoek.');
    }
    if (!Object.hasOwn(bericht, 'id')) return stuur(res, 202, {});
    try {
      return voerUit(res, bericht, bron, req.headers);
    } catch (e) {
      log(`Fout in de hub: ${e.message}`);
      return rpcFout(res, 200, bericht.id, -32603, MCP_FOUT);
    }
  }

  async function verwerk(req, res) {
    for (const [naam, waarde] of Object.entries(KOPPEN)) res.setHeader(naam, waarde);
    if (!hostKlopt(req.headers.host)) {
      return platte(res, 421, `Onbekende Host-kop. Gebruik ${adres}. Achter een proxy: laat die de Host-kop doorgeven.`);
    }
    const [pad, ...rest] = req.url.split('?');
    const bron = toegang.ipVan(req);
    if (pad === '/mcp') return mcp(req, res, bron);
    if (bron.reden) {
      const weigering = { reden: bron.reden };
      toegang.tel(weigering, bron, req.headers);
      return platte(res, 403, toegang.weigertekst(weigering));
    }
    if (req.method === 'GET' && pad === '/status.json') return json(res, 200, cijfers());
    if (req.method === 'GET' && pad === '/') {
      const { koppen, html } = statusPagina(cijfers(), repo);
      return stuur(res, 200, koppen, html);
    }
    if (pad.startsWith('/plugin.git/')) {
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
    codes,
    luister: () => new Promise((klaar, mislukt) => {
      server.once('error', mislukt);
      server.listen({ port: instellingen.poort, host: instellingen.luister }, () => {
        server.off('error', mislukt);
        klaar({ poort: server.address().port });
      });
    }),
    sluit: () => new Promise((klaar) => {
      const dicht = () => {
        if (db.isOpen) db.close();
        klaar();
      };
      if (!server.listening) return dicht();
      server.close(dicht);
      return server.closeAllConnections();
    }),
  };
}
