// Wie er verbindt: e-mail, computernaam en kenmerk, als koppen voor de hub. Werkt vanaf Node 18 en geeft nooit een fout:
// een lege kop geeft een duidelijke weigering van de hub, een fout hier geeft alleen "geen verbinding".
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

const { LOBBYTEST_MAP, CLAUDE_CONFIG_DIR } = process.env;

const probeer = (maak) => {
  try {
    return maak();
  } catch {
    return '';
  }
};

const email = probeer(() => {
  const map = LOBBYTEST_MAP || CLAUDE_CONFIG_DIR || homedir();
  const adres = JSON.parse(readFileSync(join(map, '.claude.json'), 'utf8')).oauthAccount.emailAddress;
  // Alleen gewone tekens passen in een HTTP-kop.
  return /^[\x20-\x7e]+$/.test(adres) ? adres : '';
});

const computer = probeer(() => encodeURIComponent(Array.from(hostname()).slice(0, 60).join('')));

const kenmerk = probeer(() => {
  const map = LOBBYTEST_MAP || CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const bestand = join(map, 'lobby-computer-id');
  try {
    return readFileSync(bestand, 'utf8').trim();
  } catch {
    mkdirSync(map, { recursive: true });
    try {
      writeFileSync(bestand, randomBytes(16).toString('hex'), { flag: 'wx', mode: 0o600 });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e; // een andere sessie was eerder
    }
    return readFileSync(bestand, 'utf8').trim();
  }
});

export const koppen = { 'X-Lobby-Email': email, 'X-Lobby-Computer': computer, 'X-Lobby-Computer-Id': kenmerk };
