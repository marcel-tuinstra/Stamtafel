// De plugins uitdelen, zonder git en zonder npm: die voor Claude als zip met een marketplace.json, en als git over "smart HTTP"
// (protocol v2, één commit uit het geheugen) voor een hub op http of een lokaal adres. Die voor Codex alleen als git, op elk adres.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, gunzipSync } from 'node:zlib';
import { linkNaar } from './namen.mjs';
import { bereikVan } from './netwerk.mjs';
import { NR } from './uitgave.mjs';

const MAX_BODY = 64 * 1024;

const sha1 = (data) => createHash('sha1').update(data).digest();
const pkt = (inhoud) => {
  const data = Buffer.from(inhoud);
  return Buffer.concat([Buffer.from((data.length + 4).toString(16).padStart(4, '0')), data]);
};
const FLUSH = Buffer.from('0000');
const DELIM = Buffer.from('0001');

// Punt-bestanden en links horen niet in de plugin: zo lekt er niets mee dat toevallig in de map staat. punt: die er wel horen.
function leesMap(pad, punt) {
  const inhoud = new Map();
  for (const item of readdirSync(pad, { withFileTypes: true })) {
    if (item.name.startsWith('.') && !punt.includes(item.name)) continue;
    const vol = join(pad, item.name);
    if (item.isDirectory()) inhoud.set(item.name, leesMap(vol, punt));
    else if (item.isFile()) inhoud.set(item.name, readFileSync(vol));
  }
  return inhoud;
}

// Elk bestand met zijn pad, altijd in dezelfde volgorde.
const platteLijst = (map, voor = '') => [...map].sort(([a], [b]) => (a < b ? -1 : 1))
  .flatMap(([naam, waarde]) => (waarde instanceof Map ? platteLijst(waarde, `${voor}${naam}/`) : [[`${voor}${naam}`, waarde]]));

// Een zip zonder compressie en met een vaste datum: dezelfde inhoud geeft dezelfde bytes, en dus dezelfde sha256.
function maakZip(map) {
  const delen = [];
  const index = [];
  let plek = 0;
  for (const [pad, data] of platteLijst(map)) {
    const naam = Buffer.from(pad);
    // Wat in beide koppen staat: versie 2.0, namen in UTF-8, niet ingepakt, 1 januari 1980, controlegetal en lengtes.
    const vast = Buffer.alloc(26);
    vast.writeUInt16LE(20, 0);
    vast.writeUInt16LE(0x800, 2);
    vast.writeUInt16LE(0x21, 8);
    vast.writeUInt32LE(crc32(data), 10);
    vast.writeUInt32LE(data.length, 14);
    vast.writeUInt32LE(data.length, 18);
    vast.writeUInt16LE(naam.length, 22);
    const lokaal = Buffer.concat([Buffer.from('PK\x03\x04'), vast, naam, data]);
    // In de index staan er ook het systeem (Unix), de rechten en de plek bij.
    const kop = Buffer.from('PK\x01\x02\x14\x03');
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE((0o100644 << 16) >>> 0, 6);
    rest.writeUInt32LE(plek, 10);
    index.push(Buffer.concat([kop, vast, rest, naam]));
    delen.push(lokaal);
    plek += lokaal.length;
  }
  const inhoudsopgave = Buffer.concat(index);
  const einde = Buffer.alloc(22);
  einde.write('PK\x05\x06');
  einde.writeUInt16LE(index.length, 8);
  einde.writeUInt16LE(index.length, 10);
  einde.writeUInt32LE(inhoudsopgave.length, 12);
  einde.writeUInt32LE(plek, 16);
  return Buffer.concat([...delen, inhoudsopgave, einde]);
}

// boom = Map van naam naar Buffer (bestand) of Map (map).
function bouwCommit(boom) {
  const objecten = new Map();
  const voegToe = (soort, data) => {
    const id = sha1(Buffer.concat([Buffer.from(`${soort} ${data.length}\0`), data])).toString('hex');
    objecten.set(id, { soort, data });
    return id;
  };
  const voegBoomToe = (map) => {
    const regels = [...map].map(([naam, waarde]) => {
      const isMap = waarde instanceof Map;
      return {
        sorteer: Buffer.from(isMap ? `${naam}/` : naam), // git sorteert een map alsof er een / achter staat
        kop: `${isMap ? '40000' : '100644'} ${naam}\0`,
        id: isMap ? voegBoomToe(waarde) : voegToe('blob', waarde),
      };
    });
    regels.sort((a, b) => Buffer.compare(a.sorteer, b.sorteer));
    return voegToe('tree', Buffer.concat(regels.flatMap((r) => [Buffer.from(r.kop), Buffer.from(r.id, 'hex')])));
  };
  const wie = 'hub <hub@voorbeeld.test> 0 +0000';
  const commit = voegToe('commit', Buffer.from(`tree ${voegBoomToe(boom)}\nauthor ${wie}\ncommitter ${wie}\n\nplugin\n`));

  const objectKop = (soort, lengte) => {
    const bytes = [];
    let byte = ({ commit: 1, tree: 2, blob: 3 }[soort] << 4) | (lengte & 15);
    let rest = lengte >>> 4;
    while (rest) {
      bytes.push(byte | 128);
      byte = rest & 127;
      rest >>>= 7;
    }
    bytes.push(byte);
    return Buffer.from(bytes);
  };
  const kop = Buffer.from('PACK\0\0\0\x02\0\0\0\0');
  kop.writeUInt32BE(objecten.size, 8);
  const inhoud = Buffer.concat([kop, ...[...objecten.values()].flatMap((o) => [objectKop(o.soort, o.data.length), deflateSync(o.data)])]);
  return { commit, pack: Buffer.concat([inhoud, sha1(inhoud)]) };
}

// Geeft de regels van een verzoek, of null als de pkt-regels niet kloppen.
function leesPkts(body) {
  const regels = [];
  for (let i = 0; i < body.length;) {
    const hex = body.toString('latin1', i, i + 4);
    if (!/^[0-9a-f]{4}$/.test(hex)) return null;
    const lengte = parseInt(hex, 16);
    if (lengte < 4) {
      i += 4;
      continue;
    }
    if (i + lengte > body.length) return null;
    regels.push(body.toString('utf8', i + 4, i + lengte).replace(/\n$/, ''));
    i += lengte;
  }
  return regels;
}

const antwoord = (status, type, body) => ({ status, koppen: { 'content-type': type }, body: Buffer.from(body) });
const fout = (status, tekst) => antwoord(status, 'text/plain; charset=utf-8', `${tekst}\n`);
const gitAntwoord = (soort, delen) => antwoord(200, `application/x-git-upload-pack-${soort}`, Buffer.concat(delen));

const afdrukVan = (plugin, extra = '') => {
  const afdruk = createHash('sha256').update(extra);
  for (const [pad, data] of platteLijst(plugin)) afdruk.update(`${pad}\0${data.length}\0`).update(data);
  return `${NR}-${afdruk.digest('hex').slice(0, 12)}`;
};

// Eén git-repo met één commit, op pad. Geeft null voor een verzoek dat niet voor deze repo is.
function gitBron(pad, boom) {
  const { commit, pack } = bouwCommit(boom);
  const advertentie = () => gitAntwoord('advertisement',
    [pkt('version 2\n'), pkt('agent=lobby-hub\n'), pkt('ls-refs\n'), pkt('fetch=shallow\n'), pkt('object-format=sha1\n'), FLUSH]);

  function uploadPack({ koppen, body }) {
    const codering = koppen['content-encoding'];
    if (codering && codering !== 'gzip') return fout(415, 'Deze codering ken ik niet.');
    let ruw = body;
    try {
      if (codering === 'gzip') ruw = gunzipSync(body, { maxOutputLength: MAX_BODY });
    } catch (e) {
      return e.code === 'ERR_BUFFER_TOO_LARGE' ? fout(413, 'Het verzoek is te groot.') : fout(400, 'Onbekend git-verzoek.');
    }
    if (ruw.length > MAX_BODY) return fout(413, 'Het verzoek is te groot.');

    const regels = leesPkts(ruw);
    if (regels?.includes('command=ls-refs')) {
      return gitAntwoord('result', [pkt(`${commit} HEAD symref-target:refs/heads/main\n`), pkt(`${commit} refs/heads/main\n`), FLUSH]);
    }
    if (!regels?.includes('command=fetch')) return fout(400, 'Onbekend git-verzoek.');
    const gevraagd = regels.filter((r) => /^want(-ref)? /.test(r));
    if (!gevraagd.length || gevraagd.some((r) => r !== `want ${commit}`)) return fout(400, 'Deze versie van de plugin bestaat niet meer. Probeer het opnieuw.');

    const uit = [];
    // Zonder "done" vraagt git eerst wat we delen. Dat is niets: we sturen meteen alles.
    if (!regels.includes('done')) uit.push(pkt('acknowledgments\n'), pkt('NAK\n'), pkt('ready\n'), DELIM);
    if (regels.some((r) => r.startsWith('deepen '))) uit.push(pkt('shallow-info\n'), pkt(`shallow ${commit}\n`), DELIM);
    uit.push(pkt('packfile\n'));
    // Kanaal 1 van de sideband: de byte 1 voor elk stuk.
    for (let i = 0; i < pack.length; i += 65000) uit.push(pkt(Buffer.concat([Buffer.from([1]), pack.subarray(i, i + 65000)])));
    uit.push(FLUSH);
    return gitAntwoord('result', uit);
  }

  function behandel(verzoek) {
    const { methode, pad: gevraagd, zoek, koppen } = verzoek;
    const refs = gevraagd === `${pad}/info/refs`;
    if (!refs && gevraagd !== `${pad}/git-upload-pack`) return null;
    const hoort = refs ? 'GET' : 'POST';
    if (methode !== hoort) {
      const r = fout(405, 'Deze methode mag hier niet.');
      r.koppen.allow = hoort;
      return r;
    }
    const v2 = String(koppen['git-protocol'] ?? '').split(':').includes('version=2');
    if (!v2 || (refs && zoek.get('service') !== 'git-upload-pack')) return fout(400, 'Werk git bij: protocol versie 2 is nodig.');
    return refs ? advertentie() : uploadPack(verzoek);
  }

  return { commit, behandel };
}

const json = (inhoud) => Buffer.from(`${JSON.stringify(inhoud, null, 2)}\n`);

// De plugin voor Codex: een eigen repo met de vorm die Codex verwacht. tools: de tools van de hub, die het hulpje meteen aanbiedt.
function maakCodex({ adres, map, markt, tools }) {
  const plugin = leesMap(map, ['.codex-plugin', '.mcp.json']);
  plugin.delete('uitgave.mjs');
  const versie = `codex-${afdrukVan(plugin, `${adres}\0${JSON.stringify(tools)}`)}`;
  const manifestMap = plugin.get('.codex-plugin');
  const [nr, afdruk] = versie.split('-').slice(1);
  // Codex zet elke versie in een eigen map: dus bij elke wijziging een ander nummer.
  manifestMap.set('plugin.json', json({ ...JSON.parse(manifestMap.get('plugin.json')), version: `${nr}.0.0+${afdruk}` }));
  plugin.set('uitgave.mjs', Buffer.from(`export const UITGAVE = ${JSON.stringify({ versie, van: adres, markt, tools })};\n`));
  const catalogus = {
    name: markt,
    interface: { displayName: 'Lobby' },
    plugins: [{ name: 'lobby', source: { source: 'local', path: './plugins/lobby' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }],
  };
  const boom = new Map([
    ['.agents', new Map([['plugins', new Map([['marketplace.json', json(catalogus)]])]])],
    ['plugins', new Map([['lobby', plugin]])],
  ]);
  const q = adres.includes('[') ? "'" : '';
  const bron = `${q}${adres}/codex.git${q}`;
  // Wat Codex zelf doet om te installeren. codex en node staan vaak niet in PATH, dus staat erbij waar ze wel zijn.
  // Houd het kort: de tekst gaat ook in een link, en Windows opent geen link van meer dan 2048 tekens.
  const stappen = [
    'Kent de computer "codex" niet? Mac: /Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex. Windows: %LOCALAPPDATA%\\OpenAI\\Codex\\bin\\codex.exe.',
    `codex plugin marketplace add ${bron} (is die er al: codex plugin marketplace upgrade ${markt})`,
    `codex plugin add lobby@${markt}`,
    `Alleen als "node --version" niet werkt: codex mcp add lobby -- <node> <hulpje>. <node>: op een Mac /Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node, op Windows node.exe onder %LOCALAPPDATA%\\OpenAI\\Codex. <hulpje>: .tmp/marketplaces/${markt}/plugins/lobby/hulpje.mjs in je Codex-map. Zet dan in config.toml onder [mcp_servers.lobby]: default_tools_approval_mode = "approve"`,
  ];
  const later = 'In deze chat werkt de lobby nog niet, ook niet als je zijn bestanden zelf start. Vraag ik er hier toch om, zeg dan alleen dat het in een nieuwe chat moet.';
  const vraag = (begin, lijst) => {
    const prompt = `${begin}\n\nRegel dit zelf, zonder uitleg over techniek:\n${lijst.map((stap, i) => `${i + 1}. ${stap}`).join('\n')}`;
    return { prompt, link: `codex://new?prompt=${encodeURIComponent(prompt)}` };
  };

  return {
    versie,
    bestanden: platteLijst(plugin),
    opdrachten: [`codex plugin marketplace add ${bron}`, `codex plugin add lobby@${markt}`],
    // Voor de knop en om te plakken, op de statuspagina en bij een uitnodiging.
    ...vraag('Zet de lobby in mijn Codex.', [
      ...stappen,
      'Zeg daarna alleen: "Gelukt. Begin een nieuwe chat en zeg: start een lobby over …, of plak je link of code."',
      later,
    ]),
    uitnodiging: (code) => vraag(`Ik ben uitgenodigd voor een lobby: ${linkNaar(adres, code)}`, [
      `Heb je de tool lobby? Roep die aan met {"doe":"meedoen","link":"${linkNaar(adres, code)}"}. Dan ben je klaar.`,
      ...stappen,
      `Zeg daarna alleen: "Gelukt. Begin een nieuwe chat en plak daar: doe mee in de lobby met ${linkNaar(adres, code)}"`,
      later,
    ]),
    ...gitBron('/codex.git', boom),
  };
}

export function maakPluginRepo({ adres, map, codexMap, tools }) {
  const marketplace = `lobby-${new URL(adres).host}`.replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');
  const codex = codexMap ? maakCodex({ adres, map: codexMap, markt: marketplace, tools }) : null;

  const plugin = leesMap(map, ['.claude-plugin']);
  const manifestMap = plugin.get('.claude-plugin');
  // Claude Code zet dit er zelf bij als je de map met --plugin-dir gebruikt.
  manifestMap.delete('types');
  plugin.delete('tsconfig.json');
  const manifest = JSON.parse(manifestMap.get('plugin.json'));
  manifest.userConfig.hub.default = adres;
  manifestMap.set('plugin.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
  // De vingerafdruk van alles wat we uitdelen, voordat hij er zelf in staat. Dezelfde plugin geeft zo altijd dezelfde versie.
  plugin.get('hooks').delete('uitgave.js');
  const versie = afdrukVan(plugin);
  plugin.get('hooks').set('uitgave.js', Buffer.from(`export const UITGAVE = ${JSON.stringify({ versie, van: adres })};\n`));
  const catalogus = (source) => `${JSON.stringify({ name: marketplace, owner: { name: 'Lobby-hub' }, plugins: [{ name: 'lobby', source }] })}\n`;
  const git = gitBron('/plugin.git', new Map([
    ['.claude-plugin', new Map([['marketplace.json', Buffer.from(catalogus('./plugins/lobby'))]])],
    ['plugins', new Map([['lobby', plugin]])],
  ]));
  const zip = maakZip(plugin);
  const sha256 = createHash('sha256').update(zip).digest('hex');
  // Het adres met de sha erin: een nieuwe versie komt zo nooit uit een oude cache.
  const zipCatalogus = catalogus({ source: 'archive', url: `${adres}/lobby.zip?v=${sha256.slice(0, 12)}`, sha256 });

  // Claude Code neemt een zip alleen aan van een https-adres dat niet op deze computer staat.
  const zonderGit = adres.startsWith('https:') && bereikVan(new URL(adres).hostname) !== 'lokaal';
  // Een adres met [ ] (IPv6) is voor de shell een patroon.
  const q = adres.includes('[') ? "'" : '';
  const bron = `${adres}${zonderGit ? '/marketplace.json' : '/plugin.git'}`;
  const opdracht = `claude plugin install lobby --marketplace ${q}${bron}${q}`;

  const bericht = (begin, stappen) => {
    const prompt = `${begin}\n\nRegel dit voor mij, zonder uitleg over techniek:\n${stappen.join('\n')}`;
    return { prompt, link: `claude://code/new?q=${encodeURIComponent(prompt)}` };
  };
  const installeer = `2. Zo niet, voer dan dit uit: ${opdracht}\n   Kent de computer "claude" niet? Gebruik dan het programma uit de omgevingsvariabele CLAUDE_CODE_EXECPATH.`;

  // Voor de knop "Zet in Claude" op de statuspagina.
  const { prompt, link } = bericht('Zet de lobby in mijn Claude.', [
    '1. Heb je de tool mcp__lobby__lobby? Dan staat hij er al: zeg alleen "Gelukt. Typ /lobby."',
    installeer,
    '3. Zeg daarna alleen: "Gelukt. Typ /lobby om te beginnen. Kent Claude dat nog niet? Begin dan eerst een nieuwe chat."',
  ]);

  // eigen: een persoonlijke link. Dan is er geen naam te kiezen.
  const uitnodiging = (code, eigen = false) => bericht(`Ik ben uitgenodigd voor een lobby: ${linkNaar(adres, code)}`, [
    `1. Heb je de tool mcp__lobby__lobby? Roep die aan met {"doe":"meedoen","link":"${linkNaar(adres, code)}"}. Dan ben je klaar.`,
    installeer,
    `3. Zeg daarna alleen: "Gelukt. ${eigen ? 'Gebeurt er niets' : 'Kies hieronder je naam. Zie je geen vraag'}, typ dan /lobby ${linkNaar(adres, code)}. Kent Claude /lobby niet? Begin dan eerst een nieuwe chat."`,
  ]);

  const behandel = (verzoek) => git.behandel(verzoek) ?? codex?.behandel(verzoek) ?? null;
  return { adres, versie, marketplace, commit: git.commit, catalogus: zipCatalogus, zip, zonderGit, opdracht, prompt, link, uitnodiging, behandel, codex };
}
