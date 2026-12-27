// Gaat een opdracht in de terminal naar buiten, of raakt hij een server, een account of het systeem? Hij leest de opdracht woord voor woord,
// zodat "push" in een commitbericht iets anders is dan git push. Compleet is zo'n lijst nooit: een eigen script kan van alles doen.

const ALTIJD = new Set(['glab', 'ssh', 'scp', 'sftp', 'rsync', 'ftp', 'telnet', 'nc', 'ncat', 'mail', 'mailx', 'sendmail', 'kubectl', 'helm', 'terraform', 'tofu',
  'pulumi', 'ansible', 'ansible-playbook', 'aws', 'gcloud', 'az', 'doctl', 'hcloud', 'flyctl', 'fly', 'heroku', 'vercel', 'netlify', 'wrangler', 'cloudflared',
  'sudo', 'doas', 'security', 'crontab', 'launchctl', 'systemctl', 'twine']);
const GH = new Set(['pr', 'issue', 'release', 'repo', 'api', 'workflow', 'secret', 'gist', 'run', 'variable', 'auth']);
const PAKKET = new Set(['npm', 'pnpm', 'yarn', 'bun', 'cargo', 'gem', 'poetry', 'uv', 'make', 'just', 'rake', 'task', 'mvn', 'gradle', 'gradlew']);
const DOEL = /^(?:(?:publish|deploy|push|upload)(?:[:._-].*)?|release(?:[:.].*)?|login)$/i;
const SCRIPT = /^(?:deploy|release|publish)[\w-]*\.(?:sh|mjs|cjs|js|ts|py|rb|ps1)$/i;
const SHELL = new Set(['bash', 'sh', 'zsh', 'dash', 'fish', 'eval', 'pwsh', 'powershell']);
const TOLK = new Set([...SHELL, 'node', 'python', 'python3', 'ruby', 'deno', 'tsx', 'source', '.']);
// Deze draaien een andere opdracht, die erachter staat.
const DRAAIT = new Set(['npx', 'bunx', 'env', 'exec', 'nohup', 'time', 'command', 'builtin', 'xargs', 'nice', 'stdbuf', 'caffeinate', 'timeout', 'gtimeout',
  'do', 'then', 'else', 'if', 'elif', 'while', 'until', '!', '{', '&']);
const CURL = /^(?:-[a-zA-Z]*[XdFT]|--(?:request|data|form|upload|json|post))/;
const POST = /^-(?:me|b|inf)/i; // -Method, -Body en -InFile van PowerShell
const DIEP = 5;

// De losse opdrachten, elk als een rij woorden. binnen: wat tussen $( ) of ` ` staat.
function lees(tekst) {
  const opdrachten = [];
  const binnen = [];
  const heredocs = [];
  let woorden = [];
  let woord = null;
  const klaarWoord = () => {
    if (woord !== null) woorden.push(woord);
    woord = null;
  };
  const klaar = () => {
    klaarWoord();
    if (woorden.length) opdrachten.push(woorden);
    woorden = [];
  };
  // Tot het haakje of de ` die erbij hoort. Ook als die in tekst tussen dubbele aanhalingstekens staat, voert de terminal hem uit.
  const genest = (i) => {
    let j;
    if (tekst[i] === '`') {
      j = tekst.indexOf('`', i + 1);
      if (j < 0) j = tekst.length;
      binnen.push(tekst.slice(i + 1, j));
      return j;
    }
    let diep = 0;
    for (j = i + 1; j < tekst.length; j += 1) {
      if (tekst[j] === '(') diep += 1;
      else if (tekst[j] === ')') {
        diep -= 1;
        if (!diep) break;
      }
    }
    binnen.push(tekst.slice(i + 2, j));
    return j;
  };
  for (let i = 0; i < tekst.length; i += 1) {
    const c = tekst[i];
    if (c === '\\') {
      if (tekst[i + 1] === '\r' && tekst[i + 2] === '\n') i += 2;
      else if (tekst[i + 1] === '\n') i += 1;
      // In een pad van Windows is een \ gewoon een teken.
      else if (/\w/.test(tekst[i + 1] ?? '')) woord = `${woord ?? ''}\\`;
      else woord = `${woord ?? ''}${tekst[i += 1] ?? ''}`;
    } else if (c === "'") {
      let j = tekst.indexOf("'", i + 1);
      if (j < 0) j = tekst.length;
      woord = (woord ?? '') + tekst.slice(i + 1, j);
      i = j;
    } else if (c === '"') {
      woord ??= '';
      for (i += 1; i < tekst.length && tekst[i] !== '"'; i += 1) {
        if (tekst[i] === '\\' && /\W/.test(tekst[i + 1] ?? '')) woord += tekst[i += 1];
        else if (tekst[i] === '`' || (tekst[i] === '$' && tekst[i + 1] === '(')) i = genest(i);
        else woord += tekst[i];
      }
    } else if (c === '`' || (c === '$' && tekst[i + 1] === '(')) {
      woord ??= '';
      i = genest(i);
    } else if (c === '#' && woord === null) {
      while (i + 1 < tekst.length && tekst[i + 1] !== '\n') i += 1;
    } else if (c === '<' && tekst[i + 1] === '<' && tekst[i + 2] !== '<') {
      klaarWoord();
      const merk = /^<<-?\s*(['"]?)([\w.-]+)\1/.exec(tekst.slice(i, i + 80));
      if (merk) {
        heredocs.push({ eind: merk[2], uitvoeren: SHELL.has(naam(woorden[0])) });
        i += merk[0].length - 1;
      } else i += 1;
    } else if (c === '\n') {
      klaar();
      // De tekst van een heredoc is geen opdracht, tenzij hij naar een shell gaat.
      while (heredocs.length) {
        const { eind, uitvoeren } = heredocs.shift();
        const regels = [];
        while (i < tekst.length) {
          let j = tekst.indexOf('\n', i + 1);
          if (j < 0) j = tekst.length;
          const regel = tekst.slice(i + 1, j);
          i = j;
          if (regel.trim() === eind) break;
          regels.push(regel);
        }
        if (uitvoeren) binnen.push(regels.join('\n'));
      }
    } else if (c === '&' && (tekst[i - 1] === '>' || tekst[i + 1] === '>')) {
      klaarWoord();
    } else if (';|&()'.includes(c)) klaar();
    else if (/\s/.test(c) || c === '<' || c === '>') klaarWoord();
    else woord = (woord ?? '') + c;
  }
  klaar();
  return { opdrachten, binnen };
}

const naam = (woord) => String(woord ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.(?:exe|cmd|bat)$/, '');
const optie = (woord) => woord.startsWith('-');

function raakt(woorden, diep) {
  let begin = 0;
  while (/^\w+=/.test(woorden[begin] ?? '')) begin += 1;
  const programma = naam(woorden[begin]);
  const rest = woorden.slice(begin + 1);
  if (!programma || diep > DIEP) return Boolean(programma);
  if (ALTIJD.has(programma) || SCRIPT.test(programma)) return true;
  const los = rest.filter((x) => !optie(x));
  // Na een optie kan een waarde staan. Zo ver vooraan proberen we elk woord als begin van de opdracht.
  const verder = (n = 0) => {
    let over = n;
    for (let i = 0; i < Math.min(rest.length, 12); i += 1) {
      if (optie(rest[i]) || /^\w+=/.test(rest[i])) continue;
      if (raakt(rest.slice(i), diep + 1)) return true;
      if (i > 0 && optie(rest[i - 1])) continue;
      if (!over) return false;
      over -= 1;
    }
    return false;
  };
  if (DRAAIT.has(programma)) return verder(/timeout$/.test(programma) ? 1 : 0);
  if (TOLK.has(programma)) {
    if (los.slice(0, 2).some((x) => SCRIPT.test(naam(x)))) return true;
    return SHELL.has(programma) && (programma === 'eval' ? gaat(rest.join(' '), diep + 1) : rest.some((x, i) => /^-\w*c/i.test(rest[i - 1] ?? '') && gaat(x, diep + 1)));
  }
  if (programma === 'git') {
    let i = 0;
    while (optie(rest[i] ?? '')) i += /^(?:-[Cc]|--(?:git-dir|work-tree|namespace|exec-path))$/.test(rest[i]) ? 2 : 1;
    return ['push', 'send-email'].includes(rest[i]) || (['subtree', 'lfs'].includes(rest[i]) && rest.includes('push'));
  }
  if (programma === 'gh') return los.slice(0, 3).some((x) => GH.has(x));
  if (programma === 'docker' || programma === 'podman') return los.slice(0, 3).some((x) => x === 'push' || x === 'login') || rest.includes('--push');
  if (programma === 'curl') return rest.some((x) => CURL.test(x) && !/^-X?GET$/.test(x));
  if (programma === 'wget') return rest.some((x) => /^--(?:post|method|body)/.test(x));
  if (['invoke-webrequest', 'invoke-restmethod', 'iwr', 'irm'].includes(programma)) return rest.some((x) => POST.test(x));
  if (programma === 'find' || programma === 'fd') return rest.some((x, i) => /^-(?:exec|ok|x)/i.test(x) && raakt(rest.slice(i + 1), diep + 1));
  if (PAKKET.has(programma)) {
    if (los.slice(0, 4).some((x) => DOEL.test(x))) return true;
    // yarn vercel, pnpm dlx vercel, npm exec -- vercel
    return ['npm', 'pnpm', 'yarn', 'bun', 'uv'].includes(programma) && verder(['exec', 'dlx', 'x', 'run', 'tool'].includes(los[0]) ? 1 : 0);
  }
  return false;
}

function gaat(tekst, diep) {
  if (diep > DIEP) return true;
  const { opdrachten, binnen } = lees(tekst);
  return opdrachten.some((woorden) => raakt(woorden, diep)) || binnen.some((x) => gaat(x, diep + 1));
}

export const gaatNaarBuiten = (opdracht) => gaat(String(opdracht ?? ''), 0);

// Start deze opdracht Codex? Wat via een variabele of een eigen script gaat, zien we niet: daarvoor zijn de gewone toestemmingsvragen.
const CODEX = /^codex(?:-(?:x86_64|aarch64)[\w-]*|-companion)?(?:\.(?:m?js|ps1))?(?:@[\w.-]+)?$/;
const NOEMT_CODEX = /\bcodex\b/i;
// Deze krijgen een opdracht als tekst. Wat daarin staat, lezen we niet woord voor woord.
const NEEMT_TEKST = new Set(['node', 'python', 'python3', 'ruby', 'deno', 'tsx', 'perl', 'osascript', 'screen', 'tmux', 'script', 'watch', 'parallel', 'at', 'su', 'cmd']);
const START_OOK = new Set([...DRAAIT, ...PAKKET, 'start', 'start-process', 'saps', 'sudo', 'doas', 'setsid', 'chronic', 'sandbox-exec', 'arch', 'open', 'function',
  'mise', 'volta', 'direnv', 'asdf', 'op', 'coproc', 'uvx', 'pipx', 'rtx', 'proto', 'unbuffer', 'flock', 'ionice', 'chrt', 'taskset']);
// Een opdracht in één woord, zoals env -S "..." of npx -c "...".
const ALS_TEKST = /^(?:-\w*[Sc]|--split-string|--call)$/;

const programmaIn = (woorden) => naam(woorden.find((x) => !/^\w+=/.test(x)));
// Leest dit programma zijn opdracht van de invoer, uit een pijp of een heredoc?
const leestInvoer = (woorden) => {
  const programma = programmaIn(woorden);
  return (SHELL.has(programma) || NEEMT_TEKST.has(programma)) && woorden.slice(woorden.findIndex((x) => !/^\w+=/.test(x)) + 1).every((x) => optie(x) || x === '-');
};

function startCodex(woorden, diep) {
  let begin = 0;
  while (/^\w+=/.test(woorden[begin] ?? '')) begin += 1;
  const programma = naam(woorden[begin]);
  const rest = woorden.slice(begin + 1);
  if (!programma) return false;
  if (diep > DIEP || CODEX.test(programma)) return true;
  if (SHELL.has(programma)) {
    if (programma === 'eval') return noemtStart(rest.join(' '), diep + 1);
    const metTekst = rest.some((x) => /^-\w*c/i.test(x));
    return rest.some((x) => CODEX.test(naam(x)) || (metTekst && !optie(x) && noemtStart(x, diep + 1)));
  }
  // Een bestandsnaam met codex erin mag, code die het noemt niet.
  if (NEEMT_TEKST.has(programma)) return rest.some((x) => CODEX.test(naam(x)) || (/[\s'"();`]/.test(x) && NOEMT_CODEX.test(x)));
  if (programma === 'find' || programma === 'fd') return rest.some((x, i) => /^-(?:exec|ok|x)/i.test(x) && startCodex(rest.slice(i + 1), diep + 1));
  if (programma === 'alias') return rest.some((x) => NOEMT_CODEX.test(x));
  if (programma === 'git') {
    return rest.some((x, i) => (/^(?:alias\.[\w.-]+=)?!/.test(x) && NOEMT_CODEX.test(x))
      || (['run', 'foreach', '--exec', '-x'].includes(rest[i - 1]) && (noemtStart(x, diep + 1) || startCodex(rest.slice(i), diep + 1))));
  }
  return START_OOK.has(programma) && rest.slice(0, 12).some((x, i) => (ALS_TEKST.test(rest[i - 1] ?? '') && noemtStart(x, diep + 1))
    || (!optie(x) && startCodex(rest.slice(i), diep + 1)));
}

function noemtStart(tekst, diep) {
  if (diep > DIEP) return true;
  const { opdrachten, binnen } = lees(tekst);
  // $(which codex) exec: het programma komt uit wat ertussen staat.
  if (binnen.some((x) => NOEMT_CODEX.test(x)) && opdrachten.some((woorden) => woorden.some((x) => !/^\w+=/.test(x)) && !programmaIn(woorden))) return true;
  if (/<<|\|/.test(tekst) && NOEMT_CODEX.test(tekst) && opdrachten.some(leestInvoer)) return true;
  return opdrachten.some((woorden) => startCodex(woorden, diep)) || binnen.some((x) => noemtStart(x, diep + 1));
}

const CODEXMAP = /(?:^|[\\/\s'"=>~])\.codex(?:[\\/'"\s]|$)/i;

// Zonder gebruiker: Codex starten buiten de tool van de lobby, ook als koppeling in Claude, of in zijn map kijken of iets wijzigen.
// In die map staan zijn instellingen, zijn eigen inlog en de sleutel die de lobby voor hem maakte.
export function raaktCodex({ tool, input }) {
  // Een andere weg naar Codex: als koppeling in Claude, of via een skill of subagent die hem start.
  if (/^mcp__(?!lobby__).*codex/i.test(tool) || /codex/i.test(tool === 'Skill' ? input?.skill : tool === 'Agent' ? input?.subagent_type : '')) return true;
  if (JSON.stringify(input ?? {}).includes('lobby-sleutel')) return true;
  if (typeof input?.command === 'string') {
    return noemtStart(input.command, 0) || CODEXMAP.test(input.command) || /\bCODEX_HOME\b/.test(input.command);
  }
  // Bij zoeken is het patroon van Grep de gezochte tekst, niet een pad.
  const velden = tool === 'Glob' ? /path|pattern/i : tool === 'Grep' ? /path|glob/i : /path/i;
  return Object.entries(input ?? {}).some(([veld, x]) => velden.test(veld) && typeof x === 'string' && CODEXMAP.test(x));
}

const PLUGINWERK = new Set(['update', 'install', 'i', 'uninstall', 'remove', 'rm', 'enable', 'disable', 'marketplace']);
const INSTELLING = /(?:^|[\\/=])(?:settings[\w.-]*|known_marketplaces)\.json$/i;
const VANZELF = /autoupdate/i;

function plugins(tekst, vanzelf, diep) {
  if (diep > DIEP) return true;
  const { opdrachten, binnen } = lees(tekst);
  return binnen.some((x) => plugins(x, vanzelf, diep + 1)) || opdrachten.some((woorden) => {
    const los = woorden.filter((x) => !optie(x));
    if (los.some((x, i) => /^plugins?$/i.test(x) && PLUGINWERK.has(los[i + 1]))) return true;
    const programma = naam(los.find((x) => !/^(?:\w+=|\d)/.test(x) && !DRAAIT.has(naam(x))));
    if (programma === 'git') return false;
    // Wat een eigen stukje code doet, lezen we niet. Dan telt dat het bestand erin staat.
    if (TOLK.has(programma)) return woorden.some((x) => /\s/.test(x) && plugins(x, vanzelf, diep + 1)) || (vanzelf && /(?:settings[\w.-]*|known_marketplaces)\.json/i.test(tekst));
    return vanzelf && woorden.some((x) => INSTELLING.test(x));
  });
}

// Werkt dit een plugin bij, of zet het vanzelf bijwerken aan of uit? Erover schrijven of ernaar zoeken mag gewoon.
export function raaktPlugins({ input, isReadOnly }) {
  if (typeof input?.command === 'string') return !isReadOnly && plugins(input.command, VANZELF.test(input.command), 0);
  return Object.entries(input ?? {}).some(([veld, x]) => /path/i.test(veld) && typeof x === 'string' && INSTELLING.test(x)) && VANZELF.test(JSON.stringify(input));
}
