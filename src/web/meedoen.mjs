// De kaart "Meedoen" op de startpagina en bij een uitnodiging: installeer, typ in een nieuwe chat, kies wat je wilt.
import { veilig } from '../pagina.mjs';

// Windows opent geen langere link. Dan wordt het bericht gekopieerd in plaats van geopend.
const MAX_LINK = 2000;

const APPS = {
  claude: { naam: 'Claude', uitleg: 'claude.com/download', download: 'https://claude.com/download', open: 'Open de Claude-app, kies Code en begin een nieuwe chat.' },
  chatgpt: { naam: 'ChatGPT', uitleg: 'learn.chatgpt.com/docs/app', download: 'https://learn.chatgpt.com/docs/app', open: 'Open de ChatGPT-app, kies Codex en begin een nieuwe chat.' },
};

const CHIPS = { claude: [['/lobby', 'app en terminal', 'beide']], chatgpt: [['@lobby', 'in de app', 'app'], ['$lobby', 'in de terminal', 'term']] };

const nr = (n, klein) => `<span class="nr${klein ? ' klein' : ''}" data-nr="${n}">${n}</span>`;

function appKnop(ai, { link, prompt }) {
  const { naam, download, open } = APPS[ai];
  const gemeen = `class="knop vol" data-ai="${ai}" data-plek="app" aria-label="Installeer in de app van ${naam}"`;
  if (link.length > MAX_LINK) {
    return `<button type="button" ${gemeen} data-kopieer="${veilig(prompt)}" data-na="${veilig(`Gekopieerd: een bericht voor ${naam}. ${open} Plak het daar en druk op Enter.`)}">App</button>`;
  }
  const na = `${naam} gaat open met een bericht dat al klaarstaat. Druk daar op Enter en sta toe wat hij vraagt. Gebeurt er niets? <a href="${download}">Zet de app eerst op je computer</a>.`;
  return `<a ${gemeen} href="${veilig(link)}" data-na="${veilig(na)}">App</a>`;
}

function rij(ai, gegevens) {
  const { naam } = APPS[ai];
  const na = ai === 'claude'
    ? `Gekopieerd: de regel om te installeren. Plak hem in je terminal en begin daarna een nieuwe chat.${gegevens.git ? ' Je hebt git nodig.' : ''} <a href="https://code.claude.com/docs/en/setup">Nog geen claude in je terminal?</a>`
    : 'Gekopieerd: twee regels om te installeren. Plak ze in je terminal en begin daarna een nieuwe chat. Je hebt git en node nodig.';
  const chips = CHIPS[ai].map(([cmd, bij, plek]) => `<button type="button" class="chip" data-ai="${ai}" data-plek="${plek}" data-chip data-kopieer="${cmd}" data-na="${cmd} is gekopieerd. Plak het in een nieuwe chat." aria-label="Kopieer ${cmd}, ${bij}"><code>${cmd}</code><span>${bij}</span></button>`).join('');
  return `<tr><th scope="row"><span class="ai"><span aria-hidden="true" class="stip ${ai}"></span>${naam}</span></th>
<td><span class="stapkop">${nr(1, true)}Installeer</span><span class="optel">In de app of terminal op je computer.</span><div class="knoppen nietel">${appKnop(ai, gegevens)}<button type="button" class="knop" data-ai="${ai}" data-plek="term" data-kopieer="${veilig(gegevens.opdracht)}" data-na="${veilig(na)}" aria-label="Kopieer de regel voor ${naam} in de terminal">Terminal</button></div></td>
<td><span class="stapkop">${nr(2, true)}Typ in nieuwe chat</span><div class="chips">${chips}</div></td></tr>`;
}

// claude en chatgpt: { link, prompt, opdracht }. stap3: HTML onder "Kies wat je wilt". extra: HTML zonder script.
export function meedoenKaart({ claude, chatgpt, stap3, zonderScript = [] }) {
  const regels = [claude.opdracht, chatgpt.opdracht, ...zonderScript].map((tekst) => `<pre>${veilig(tekst)}</pre>`).join('');
  return `<section class="kaart meedoen">
<div>
<div class="tel"><div><b>Doe dit op je computer</b><span>Je telefoon stuurt de link zo door.</span></div><button type="button" class="knop vol stuur">Stuur naar mijn computer</button></div>
<table class="mee"><thead><tr><th><h2>Meedoen</h2></th><th scope="col"><span class="stapnaam">${nr(1)}Installeer</span></th><th scope="col"><span class="stapnaam">${nr(2)}Typ in nieuwe chat</span></th></tr></thead>
<tbody>
${rij('claude', claude)}
${rij('chatgpt', chatgpt)}
</tbody></table>
<p role="status" class="melding nietel">Drie stappen, en je AI doet mee.</p>
<pre class="zelf" tabindex="0" aria-label="Kopieer deze tekst zelf" hidden></pre>
<noscript><div class="zelf-lijst"><p>Zonder JavaScript kun je niet op de knoppen drukken. Kopieer de regel zelf.</p>${regels}</div></noscript>
</div>
<div class="drie"><h3><span class="stapnaam">${nr(3)}Kies wat je wilt</span></h3>
${stap3}
</div>
</section>`;
}

export const MEEDOEN_CSS = `
.meedoen{display:grid;grid-template-columns:minmax(0,2.2fr) minmax(0,1fr);gap:24px 44px;padding:26px 32px 20px;box-shadow:0 18px 50px rgba(6,18,22,.16)}
.meedoen h2{margin:0;font-size:26px;line-height:1.25;font-weight:780;letter-spacing:-.02em}
.meedoen h3{margin:0 0 4px}
.tel{display:none}
.mee{width:100%;border-collapse:collapse}
.mee th{text-align:left;padding:0}
.mee thead th{padding:0 0 12px}
.mee thead th:first-child{width:21%}
.mee thead th:last-child{width:37%}
.stapnaam{display:flex;align-items:center;gap:11px;font-size:19px;line-height:1.25;font-weight:750}
.nr{flex:none;width:32px;height:32px;border-radius:50%;background:var(--knop);color:var(--knopop);display:flex;align-items:center;justify-content:center;font-size:17px;transition:box-shadow .25s,background-color .25s}
.nr.klein{width:24px;height:24px;font-size:15px}
.nr.aan{box-shadow:0 0 0 3px #FFFFFF,0 0 0 6px var(--knop)}
.nr.af{background:#0B6B57;color:#FFFFFF}
.stapkop,.optel{display:none}
.mee tbody th{padding:9px 16px 9px 0;font-size:19px;font-weight:750;white-space:nowrap}
.ai{display:inline-flex;align-items:center;gap:11px}
.stip{width:16px;height:16px;border-radius:50%}
.stip.claude{background:#E2703A}
.stip.chatgpt{background:#0B6B57}
.mee td{padding:9px 0}
.mee td:nth-child(2){padding-right:28px}
.knoppen{display:flex;gap:10px;align-items:center}
.knoppen .knop{flex:1 1 0;min-width:118px;padding:0 12px;white-space:nowrap}
.chips{display:flex;gap:8px}
.chip{box-sizing:border-box;width:128px;min-height:50px;padding:4px 12px 5px;border:0;border-radius:12px;background:var(--vlak);color:#FFFFFF;text-align:left;transition:filter .15s,transform .1s,box-shadow .2s}
.chip code{display:block;font-weight:650;font-size:18px;line-height:1.3}
.chip span{display:block;font-size:14px;line-height:1.2;white-space:nowrap}
.chip:hover{background-image:linear-gradient(#FFFFFF2E,#FFFFFF2E)}
.chip:active{transform:scale(.97)}
.chip.aan{box-shadow:0 0 0 3px #FFFFFF,0 0 0 6px var(--knop)}
.chip:focus-visible{outline:3px solid #17181A;outline-offset:8px}
.melding{margin:10px 0 0;min-height:48px;font-size:16px;line-height:1.5;color:#4A4E55}
.zelf,.zelf-lijst pre{margin:6px 0 0;padding:10px 12px;border:1px solid #8D949C;border-radius:10px;font-size:14px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;-webkit-user-select:all}
.zelf{max-height:9em;overflow:auto}
.zelf-lijst p{margin:6px 0 0;font-size:15px;color:#4A4E55}
.drie ul{list-style:none;margin:0;padding:0}
.drie li{padding:12px 0}
.drie li+li{border-top:1px solid #DDE1E5}
.drie li b{display:block;font-size:17px;line-height:1.35}
.drie li span{font-size:16px;line-height:1.4;color:#4A4E55}
.kaarten{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
.kaarten.een{grid-template-columns:minmax(0,1fr)}
.info{padding:20px 22px}
.info h2{margin:0 0 6px;font-size:19px;line-height:1.3;font-weight:750}
.info p{margin:0;font-size:15px;line-height:1.5;color:#4A4E55}
.info b{color:#17181A}
@media(hover:none) and (pointer:coarse){.tel{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;padding:0 0 18px}.nietel{display:none!important}.optel{display:block;font-size:16px;line-height:1.4}}
.tel div{flex:1 1 200px}
.tel b{display:block;font-size:18px;line-height:1.35}
.tel span{font-size:16px;line-height:1.4;color:#4A4E55}
.tel .knop{flex:1 1 210px;min-height:50px;font-size:17px;font-weight:700}
@media(max-width:900px){.meedoen{grid-template-columns:minmax(0,1fr);padding:20px 18px}.mee,.mee tbody,.mee thead,.mee tr,.mee th,.mee td{display:block}.mee thead th:first-child,.mee thead th:last-child{width:auto}.mee thead th{padding-bottom:8px}.mee thead th:not(:first-child){display:none}.mee tbody tr{border-top:1px solid #E1E4E8;padding:14px 0 16px}.mee tbody th,.mee td{padding:5px 0}.mee td:nth-child(2){padding-right:0}.stapkop{display:flex;align-items:center;gap:9px;margin:4px 0 8px;font-size:16px;font-weight:720}.chip{flex:1 1 0;width:auto}.kaarten{grid-template-columns:minmax(0,1fr)}.info{padding:20px 18px}}
`;

// Loopt in de browser. kopieer komt uit het gedeelde script.
export function meedoenKlik(kopieer) {
  const kaart = document.querySelector('.meedoen');
  if (!kaart) return;
  const melding = kaart.querySelector('.melding');
  const zelf = kaart.querySelector('.zelf');

  // Stap 1 gedaan geeft een groen vinkje, de stap waar je nu bent een ring.
  function stap(nu, ai, plek) {
    kaart.querySelectorAll('.nr').forEach((nr) => {
      const n = Number(nr.dataset.nr);
      nr.classList.toggle('af', n < nu && n < 3);
      nr.classList.toggle('aan', n === nu);
      nr.textContent = n < nu && n < 3 ? '✓' : n;
    });
    kaart.querySelectorAll('.chip').forEach((c) => c.classList.toggle('aan', nu === 2 && c.dataset.ai === ai && (c.dataset.plek === plek || c.dataset.plek === 'beide')));
  }

  // Even een ander woord op de knop, en dan weer terug.
  function zegOp(knop, woord) {
    const plek = knop.querySelector('span') || knop;
    if (knop.oud === undefined) knop.oud = plek.textContent;
    plek.textContent = woord;
    clearTimeout(knop.klok);
    knop.klok = setTimeout(() => { plek.textContent = knop.oud; }, 1800);
  }

  function lukteNiet(tekst) {
    melding.textContent = 'Kopiëren lukt niet. Selecteer de tekst hieronder en kopieer hem zelf.';
    melding.classList.remove('nietel');
    zelf.textContent = tekst;
    zelf.hidden = false;
    zelf.focus();
  }

  kaart.addEventListener('click', (e) => {
    const knop = e.target.closest('.knop,.chip');
    if (!knop) return;
    const { kopieer: tekst, na, ai, plek } = knop.dataset;
    if (knop.classList.contains('stuur')) {
      if (navigator.share) navigator.share({ url: location.href }).catch(() => {});
      else kopieer(location.href).then((ok) => (ok ? zegOp(knop, 'Link gekopieerd') : lukteNiet(location.href)));
      return;
    }
    const volgende = () => stap('chip' in knop.dataset || 'link' in knop.dataset ? 3 : 2, ai, plek);
    // De app-knop is een gewone link: die opent vanzelf.
    if (tekst === undefined) {
      zegOp(knop, 'Gaat open…');
      melding.innerHTML = na;
      zelf.hidden = true;
      volgende();
      return;
    }
    kopieer(tekst).then((ok) => {
      if (!ok) { zegOp(knop, 'chip' in knop.dataset ? 'lukt niet' : 'Lukt niet'); lukteNiet(tekst); return; }
      zegOp(knop, 'chip' in knop.dataset ? 'gekopieerd' : 'Gekopieerd');
      melding.innerHTML = na;
      zelf.hidden = true;
      volgende();
    });
  });
}
