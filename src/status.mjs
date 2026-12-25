// De opmaak van elke pagina, en de statuspagina: alleen aantallen en hoe je verbindt. Nooit namen, lobbynamen of codes.
import { createHash } from 'node:crypto';

const CSS = `
:root{color-scheme:light dark;--navy:#0a1a2f;--grad:linear-gradient(135deg,#ffa524,#ff512f);--bg:#f6f2ec;--card:#fff;--fg:#0a1a2f;--body:#4d4d4d;--line:#0a1a2f29;--teal:#1f6459;--tealbg:#cfe4df;--code:#050f1d;--shadow:0 4px 12px #0a1a2f0f,0 2px 4px #0a1a2f0a}
@media(prefers-color-scheme:dark){:root{--bg:#0a1a2f;--card:#16283f;--fg:#fff;--body:#d3d9e0;--line:#ffffff2e;--teal:#6fb8ab;--tealbg:#0f3a33;--shadow:none}}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--body);font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","Helvetica Neue",Arial,sans-serif}
main{max-width:880px;margin:0 auto;padding:clamp(16px,5vw,56px) 16px}
h1,h2{margin:0;color:var(--fg);font-weight:700;line-height:1.15;letter-spacing:-.02em}
h1{font-size:30px}h2{font-size:20px;margin-bottom:8px}p{margin:0}h1,h2,p{overflow-wrap:anywhere}
p+p,p+.btn{margin-top:16px}ol{margin:16px 0 0;padding-left:20px}li+li{margin-top:6px}a{color:var(--fg)}
.win{background:var(--card);border-radius:20px;box-shadow:var(--shadow);border:1px solid var(--line);padding:clamp(16px,4vw,36px)}
header{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;margin-bottom:20px}
.ok{font-size:14px;font-weight:600;padding:6px 12px;border-radius:999px;background:var(--tealbg);color:var(--teal)}
.tiles{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.tiles li{background:var(--bg);border-radius:14px;padding:18px;font-size:15px;margin:0}
.tiles b{display:block;color:var(--fg);font-size:44px;line-height:1.05;letter-spacing:-.02em;margin-bottom:4px}
.tiles small{display:block;font-size:13px}
dl{margin:20px 0 0}dl div{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 16px;padding:12px 0;border-top:1px solid var(--line)}
dd{margin:0;font-weight:600;color:var(--fg)}
section{margin-top:28px}
.btn{display:block;background:var(--grad);color:var(--navy);font-weight:700;font-size:18px;text-align:center;text-decoration:none;border-radius:10px;padding:14px 20px;min-height:44px}
.btn:hover{filter:brightness(1.06)}.btn:focus-visible{outline:3px solid var(--fg);outline-offset:3px}
pre{background:var(--code);color:#fff;border-radius:12px;padding:16px;margin:10px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;font:600 14px/1.6 ui-monospace,"SF Mono",Menlo,Consolas,monospace}
pre:focus-visible{outline:3px solid var(--fg);outline-offset:3px}
.klein{font-size:14px;margin-top:10px}
@media(max-width:640px){.tiles{grid-template-columns:1fr 1fr}.tiles li{padding:14px}.tiles b{font-size:36px}}
`;

// Geen scripts en niets van buiten: alleen precies deze stijl mag.
const CSP = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(CSS).digest('base64')}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export const veilig = (waarde) => String(waarde).replace(/[&<>"']/g, (teken) => `&#${teken.charCodeAt(0)};`);

// De inhoud is HTML: wat niet van de hub zelf komt, gaat eerst door veilig.
export function maakPagina(titel, inhoud, kop = '') {
  const html = `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${kop}
<title>${veilig(titel)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<div class="win">
${inhoud}
</div>
</main>
</body>
</html>
`;
  return { koppen: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP }, html };
}

export function statusPagina(gegevens, repo) {
  const tegels = [
    [gegevens.verbonden, "AI's verbonden", 'actief in het laatste kwartier'],
    [gegevens.lobbysOpen, "Lobby's open"],
    [gegevens.vragenOpen, 'Vragen open'],
    [gegevens.geweigerdVandaag, 'Geweigerd vandaag'],
  ].map(([getal, naam, uitleg]) => `<li><b>${veilig(getal)}</b>${veilig(naam)}${uitleg ? `<small>${veilig(uitleg)}</small>` : ''}</li>`);
  const feiten = [
    ['Een lobby starten', gegevens.starten],
    ['Meedoen', 'Alleen met een uitnodiging'],
    ['Netwerk', gegevens.netwerk],
    ['Verbinding', gegevens.verbinding],
    ['Plugin', gegevens.anderePlugin === 0 ? 'Overal gelijk aan deze hub' : `${gegevens.anderePlugin} ${gegevens.anderePlugin === 1 ? 'computer' : 'computers'} met een andere versie`],
  ].map(([naam, waarde]) => `<div><dt>${naam}</dt><dd>${veilig(waarde)}</dd></div>`);

  return maakPagina('Lobby-hub', `<header><h1>Lobby-hub</h1><span class="ok">Werkt</span></header>
<ul class="tiles">${tegels.join('')}</ul>
<dl>${feiten.join('')}</dl>
<section>
<a class="btn" href="${veilig(repo.link)}">Zet in Claude</a>
<p class="klein">De Claude-app opent met een ingevuld bericht. Druk op Enter. Typ daarna /lobby en zeg waar het over gaat. Je krijgt een link om anderen uit te nodigen.</p>
</section>
<section>
<h2>Of zelf in een terminal</h2>
<p>Klik op de opdracht om hem te selecteren en kopieer hem.${repo.zonderGit ? '' : ' Je hebt <code>git</code> nodig.'}</p>
<pre tabindex="0">${veilig(repo.opdracht)}</pre>
<p class="klein">Heb je de lobby al van een andere hub? Dan hoef je niets te installeren: plak de link die je kreeg achter /lobby.</p>
</section>`);
}
