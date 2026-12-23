// Haalt lobbynieuws op terwijl de AI doorwerkt. Draait na elke stap, dus: meteen klaar als het nog geen tijd is,
// en nooit een fout. Lukt er iets niet, dan komt het nieuws een volgende keer.
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MINUUT = 60_000;
const VAAK = 2 * MINUUT;
// Zonder open lobby, of als de hub ons weigert.
const RUSTIG = 15 * MINUUT;
const GEDULD = 2000;

// Mag deze stap iets vragen? Onthoudt dat ook meteen, zodat een trage hub niet bij elke stap wacht.
function aanDeBeurt(map, sessie, stappen) {
  const bestand = join(map, sessie);
  let vorige = null;
  try {
    vorige = JSON.parse(readFileSync(bestand, 'utf8'));
  } catch {
    // Eerste stap van deze sessie: ruim meteen oude sessies op.
    mkdirSync(map, { recursive: true, mode: 0o700 });
    for (const naam of readdirSync(map)) {
      const oud = join(map, naam);
      if (Date.now() - statSync(oud).mtimeMs > 7 * 24 * 60 * MINUUT) rmSync(oud, { force: true });
    }
  }
  const bewaar = (op, rustig) => writeFileSync(bestand, JSON.stringify({ op, rustig }), { mode: 0o600 });
  // Net een lobby gestart of ingestapt? Dan is er weer reden om vaker te vragen.
  const rustig = vorige?.rustig === true && !stappen.some((s) => /^mcp__plugin_lobby_hub__/.test(s?.tool_name));
  const verstreken = Date.now() - vorige?.op;
  if (verstreken >= 0 && verstreken < (rustig ? RUSTIG : VAAK)) {
    if (rustig !== vorige.rustig) bewaar(vorige.op, rustig);
    return null;
  }
  bewaar(Date.now(), rustig);
  return { rustig: (waarde) => bewaar(Date.now(), waarde) };
}

async function vraagHub(invoer) {
  const { koppen } = await import('./identiteit.mjs');
  const antwoord = await fetch(`${process.env.CLAUDE_PLUGIN_OPTION_HUB}/mcp`, {
    method: 'POST',
    redirect: 'error', // de code gaat alleen naar de hub zelf
    signal: AbortSignal.timeout(GEDULD),
    headers: { ...koppen, 'X-Lobby-Code': process.env.CLAUDE_PLUGIN_OPTION_CODE ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'nieuws', arguments: { vorm: 'tussendoor', ...invoer } } }),
  });
  const { result } = await antwoord.json();
  // Een weigering hoort de gebruiker al bij zijn volgende bericht.
  return result.isError ? { lobby: false } : JSON.parse(result.content[0].text);
}

async function tussendoor() {
  const { session_id: sessie, agent_id: agent, tool_calls: stappen = [] } = JSON.parse(readFileSync(0, 'utf8'));
  // Een subagent deelt de sessie. Zag alleen hij het nieuws, dan miste het hoofdgesprek het.
  if (agent || !/^[A-Za-z0-9_-]{1,100}$/.test(sessie)) return;
  const beurt = aanDeBeurt(join(process.env.LOBBYTEST_MAP || process.env.CLAUDE_PLUGIN_DATA, 'tussendoor'), sessie, stappen);
  if (!beurt) return;
  const { tekst, tot, lobby } = await vraagHub({ sessie });
  beurt.rustig(!lobby);
  if (!tekst) return;
  // Eerst bevestigen, dan pas tonen: anders komt het bij het volgende bericht nog eens. Lukt dat niet, dan liever dubbel dan kwijt.
  const { nieuw } = await vraagHub({ sessie, gezien: tot }).catch(() => ({}));
  if (nieuw === false) return; // intussen al getoond bij een gewoon bericht
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolBatch', additionalContext: tekst } }));
}

await tussendoor().catch(() => {});
// Een verbinding die nog hangt, houdt Node anders seconden langer wakker.
process.stdout.write('', () => process.exit(0));
