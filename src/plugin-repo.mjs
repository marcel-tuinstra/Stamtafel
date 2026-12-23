// Git over "smart HTTP", protocol v2, zonder git en zonder npm: één commit uit het geheugen.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, gunzipSync } from 'node:zlib';

const MAX_BODY = 64 * 1024;
const PAD_REFS = '/plugin.git/info/refs';
const PAD_PACK = '/plugin.git/git-upload-pack';

const sha1 = (data) => createHash('sha1').update(data).digest();
const pkt = (inhoud) => {
  const data = Buffer.from(inhoud);
  return Buffer.concat([Buffer.from((data.length + 4).toString(16).padStart(4, '0')), data]);
};
const FLUSH = Buffer.from('0000');
const DELIM = Buffer.from('0001');

// Punt-bestanden en links horen niet in de plugin: zo lekt er niets mee dat toevallig in de map staat.
function leesMap(pad) {
  const inhoud = new Map();
  for (const item of readdirSync(pad, { withFileTypes: true })) {
    if (item.name.startsWith('.') && item.name !== '.claude-plugin' && item.name !== '.mcp.json') continue;
    const vol = join(pad, item.name);
    if (item.isDirectory()) inhoud.set(item.name, leesMap(vol));
    else if (item.isFile()) inhoud.set(item.name, readFileSync(vol));
  }
  return inhoud;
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

export function maakPluginRepo({ adres, map }) {
  const marketplace = `lobby-${new URL(adres).host}`.replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');

  const plugin = leesMap(map);
  const manifestMap = plugin.get('.claude-plugin');
  // Claude Code zet dit er zelf bij als je de map met --plugin-dir gebruikt.
  manifestMap.delete('types');
  plugin.delete('tsconfig.json');
  const manifest = JSON.parse(manifestMap.get('plugin.json'));
  manifest.userConfig.hub.default = adres;
  manifestMap.set('plugin.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
  const catalogus = { name: marketplace, owner: { name: 'Lobby-hub' }, plugins: [{ name: 'lobby', source: './plugins/lobby' }] };
  const { commit, pack } = bouwCommit(new Map([
    ['.claude-plugin', new Map([['marketplace.json', Buffer.from(`${JSON.stringify(catalogus)}\n`)]])],
    ['plugins', new Map([['lobby', plugin]])],
  ]));

  // Een adres met [ ] (IPv6) is voor de shell een patroon.
  const q = adres.includes('[') ? "'" : '';
  const opdracht = `claude plugin install lobby --marketplace ${q}${adres}/plugin.git${q} --config ${q}hub=${adres}${q}`;
  const codeOpdracht = `read -rs C; printf '{"code":"%s"}' "$C" | claude plugin configure lobby@${marketplace} --values-stdin; unset C`;
  const prompt = `Installeer de lobby-plugin van ${adres} op deze computer. Vraag mij eerst of het mag. Voer dan uit:\n\n${opdracht}\n\nZeg daarna dat ik een nieuwe sessie moet beginnen. Vraag niet om een uitnodigingscode en laat mij die niet in dit gesprek zetten.`;
  const link = `claude://code/new?q=${encodeURIComponent(prompt)}`;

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
    const { methode, pad, zoek, koppen } = verzoek;
    if (pad !== PAD_REFS && pad !== PAD_PACK) return null;
    const hoort = pad === PAD_REFS ? 'GET' : 'POST';
    if (methode !== hoort) {
      const r = fout(405, 'Deze methode mag hier niet.');
      r.koppen.allow = hoort;
      return r;
    }
    const v2 = String(koppen['git-protocol'] ?? '').split(':').includes('version=2');
    if (!v2 || (pad === PAD_REFS && zoek.get('service') !== 'git-upload-pack')) return fout(400, 'Werk git bij: protocol versie 2 is nodig.');
    return pad === PAD_REFS ? advertentie() : uploadPack(verzoek);
  }

  return { marketplace, commit, opdracht, codeOpdracht, prompt, link, behandel };
}
