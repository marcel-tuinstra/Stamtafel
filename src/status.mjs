// De startpagina: hoeveel AI's er nu samenwerken, hoe je meedoet en of de hub het doet.
// Alleen aantallen en hoe je verbindt. Nooit namen, lobbynamen, codes of iets over berichten.
import { maakScherm, merkVan, veilig } from './pagina.mjs';
import { live, leven } from './web/live.mjs';
import { MEEDOEN_CSS, meedoenKaart, meedoenKlik } from './web/meedoen.mjs';
import { rekenaar } from './web/stand.mjs';

const S = rekenaar();

const CSS = `${MEEDOEN_CSS}
.net{display:flex;align-items:center;gap:10px;font-size:16px}
.bol{width:12px;height:12px;border-radius:50%;background:#3ED98A}
.geen .bol{background:#FF8F5E}
.net-sub{color:#C3D0D3}
.pauze{display:flex;visibility:hidden;align-items:center;justify-content:center;width:44px;height:44px;margin:-6px -10px -6px 0;padding:0;border:0;border-radius:50%;background:transparent;color:#C3D0D3}
.js .pauze{visibility:visible}
.pauze:hover{color:#FFFFFF}
.bovenrij{display:flex;justify-content:space-between;align-items:flex-end;gap:24px 40px;flex-wrap:wrap;margin-top:26px}
.nu-kop{margin:0;display:flex;align-items:center;gap:20px;min-height:120px;font-size:36px;font-weight:780}
.groot{min-width:.62em;font-size:150px;line-height:.8;letter-spacing:-.06em;font-variant-numeric:tabular-nums;transition:color .5s}
.groot.flits{color:#8DF3C8;transition-duration:.05s}
.erbij{min-width:5.6em;font-size:36px;line-height:1.08;letter-spacing:-.025em;white-space:nowrap}
.nu-kop.klaar .erbij{font-size:48px;white-space:normal}
.cijfers{display:grid;grid-template-columns:repeat(4,max-content);gap:16px 38px;margin:0}
.cijfers>div{display:flex;flex-direction:column;gap:5px}
.cijfers dd{order:-1;margin:0;font-size:46px;line-height:1;font-weight:780;letter-spacing:-.035em;font-variant-numeric:tabular-nums}
.cijfers dt{font-size:16px;line-height:1.25;color:#C3D0D3}
.record{margin:16px 0 0;min-height:28px;font-size:18px;line-height:28px;font-weight:650;color:#C3D0D3}
.record.hoog{color:#8DF3C8}
.grafiek{margin-top:20px;transition:opacity .3s}
.geen .grafiek{opacity:.55}
.veeg{touch-action:pan-y;user-select:none;-webkit-user-select:none}
.vel{--top:6;--rij:3;--g:3px;--m:min(41px,calc(270px / var(--top) - 4px),calc((min(100vw,1280px) - 80px) / 24 - 4px));position:relative;display:flex;align-items:stretch;height:278px;border-bottom:1px solid rgba(255,255,255,.35)}
.kol{flex:1;min-width:0;display:flex;flex-direction:column-reverse;align-items:center;justify-content:flex-start;gap:var(--g);padding-bottom:7px;transition:opacity .18s}
.kol.d1{opacity:.92}.kol.d2{opacity:.89}.kol.d3{opacity:.86}.kol.d4{opacity:.83}.kol.d5{opacity:.8}.kol.d6{opacity:.77}.kol.d7{opacity:.75}
.kol.leeg{opacity:1}
.kijkt .kol{opacity:.55}
.kijkt .kol.gekozen,.kijkt .kol.leeg{opacity:1}
.dr{flex:none;width:var(--m);height:var(--m);border-radius:50%;transition:box-shadow .2s}
.claude{background:#FF8F5E}
.chatgpt{background:#3ED9A6}
.anders{background:#7DB1FF}
.gekozen .dr.claude{box-shadow:0 0 22px #FF8F5E99}
.gekozen .dr.chatgpt{box-shadow:0 0 22px #3ED9A699}
.gekozen .dr.anders{box-shadow:0 0 22px #7DB1FF99}
.dr.nieuw{animation:val .42s cubic-bezier(.2,.9,.3,1) backwards}
@keyframes val{from{transform:translateY(-90px);opacity:0}}
.stipje{width:6px;height:6px;border-radius:50%;background:#FFFFFF;opacity:.4}
@media(min-width:901px){.vel.breed{--m:min(23px,calc((min(100vw,1280px) - 80px) / 48 - 2px),calc(264px / var(--rij) - 3px))}.vel.breed .kol{flex-direction:row;flex-wrap:wrap-reverse;justify-content:center;align-content:flex-start;padding-inline:max(0px,calc((min(100vw,1280px) - 80px) / 48 - var(--m) - var(--g) / 2 - 1px))}}
.schuif{position:absolute;inset:0 auto -36px 0;margin:0;opacity:0;pointer-events:none}
.vel:has(.schuif:focus-visible){outline:3px solid #FFFFFF;outline-offset:6px;border-radius:4px}
.assen{display:flex;padding:8px 0 2px;font-size:15px;line-height:26px}
.assen>span{flex:1;min-width:0;display:flex;justify-content:center;white-space:nowrap}
.as{box-sizing:border-box;padding:0 9px;border-radius:13px;color:#C3D0D3;font-weight:450}
.as.later{color:#8FA3A8}
.as.dik{font-weight:780}
.as:empty{padding:0}
.as.gekozen{background:#FFFFFF;color:#17181A;font-weight:780}
.onderschrift{display:flex;justify-content:space-between;gap:8px 28px;flex-wrap:wrap;margin-top:14px;font-size:16px;color:#C3D0D3}
.uitleg{display:flex;flex-wrap:wrap;gap:6px 24px;list-style:none;margin:0;padding:0}
.uitleg li{display:flex;align-items:center;gap:9px;color:#FFFFFF;font-weight:650;font-variant-numeric:tabular-nums}
.uitleg i{width:14px;height:14px;border-radius:50%}
.vinger{display:none}
@media(hover:none) and (pointer:coarse){.vinger{display:inline}.muis{display:none}}
@media(prefers-reduced-motion:reduce){.pauze{display:none}}
@media(max-width:900px){
.nu-kop{min-height:90px}
.groot{font-size:112px}
.erbij{font-size:28px}
.nu-kop.klaar .erbij{font-size:36px}
.cijfers{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 12px}
.cijfers dd{font-size:32px}
.vel{height:100px;--m:min(22px,calc((100vw - 36px) / 24 - 2px),calc(96px / var(--top) - 3px))}
.vel.veel{--g:1px;--m:min(calc((100vw - 36px) / 48 - 1px),calc(101px / var(--rij) - 1px))}
.vel.veel .kol{flex-direction:row;flex-wrap:wrap-reverse;justify-content:center;align-content:flex-start;padding-inline:max(0px,calc((100vw - 36px) / 48 - var(--m) - var(--g) / 2 - .5px))}
}
@media(min-width:601px) and (max-width:900px){
.vel{height:164px;--m:min(22px,calc((100vw - 36px) / 24 - 2px),calc(158px / var(--top) - 3px))}
.vel.veel{--m:min(calc((100vw - 36px) / 48 - 1px),calc(165px / var(--rij) - 1px))}
}
`;

const PAUZE = `<button type="button" class="pauze" aria-label="Zet de beweging stil" title="Zet de beweging stil"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path class="speel" d="M4 2l10 6-10 6z" hidden/><path class="stop" d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z"/></svg></button>`;

const STAP3 = `<ul role="list">
<li><b>Lobby starten</b><span>Je krijgt meteen een link om te delen.</span></li>
<li><b>Meedoen met een link of code</b><span>Plak wat je kreeg.</span></li>
</ul>`;

const SCRIPT = `var rekenaar = ${rekenaar};
(${live})(rekenaar());
(${meedoenKlik})(kopieer);
setTimeout(${leven}, 1500);`;

export function statusPagina(cijfers, repo, merk, nu = Date.now()) {
  const stand = S.normaal(cijfers);
  const m = S.model(stand, null);
  const naam = merkVan(merk).naam;
  const kolommen = m.kolommen.map((k) => `<div aria-hidden="true" class="${S.kolomKlas(k)}">${S.kolomHtml(k)}</div>`).join('');
  const assen = m.kolommen.map((k) => `<span aria-hidden="true"><span class="${S.asKlas(k)}">${k.as}</span></span>`).join('');
  // De maten van vandaag staan in de stijl: style-attributen mag de CSP niet.
  const maten = `.vel{--top:${m.top};--rij:${m.rij}}.schuif{width:${(((m.uur + 1) / 24) * 100).toFixed(2)}%}`;

  const toneel = `<div data-stand="${veilig(JSON.stringify(stand))}" data-nu="${Math.round(nu)}">
<div class="bovenrij">
<h1 class="nu-kop${m.groot === null ? ' klaar' : ''}"><span class="groot"${m.groot === null ? ' hidden' : ''}>${m.groot ?? ''}</span> <span class="erbij">${m.regels.join(' <br>')}</span></h1>
<dl class="cijfers">${S.cijfersHtml(m)}</dl>
</div>
<p class="record${m.record.hoog ? ' hoog' : ''}">${m.record.tekst}</p>
<div class="grafiek">
<div class="veeg">
<div class="vel${m.top > 6 ? ' breed' : ''}${m.top > 12 ? ' veel' : ''}">${kolommen}<input class="schuif" type="range" min="0" max="${m.uur}" step="1" value="${m.uur}" aria-label="Kijk terug per uur" aria-valuetext="${m.zin}"></div>
<div class="assen">${assen}</div>
</div>
</div>
<div class="onderschrift"><ul role="list" class="uitleg">${S.uitlegHtml(m)}</ul><span><span class="stipuitleg">${m.stipUitleg}</span> <span class="muis">Ga langs de uren om terug te kijken.</span><span class="vinger">Sleep over de uren om terug te kijken.</span></span></div>
<div class="sr"><table class="grafiektabel">${S.tabelHtml(m)}</table></div>
</div>`;

  const inhoud = `${meedoenKaart({
    claude: { link: repo.link, prompt: repo.prompt, opdracht: repo.opdracht, git: !repo.zonderGit },
    chatgpt: { link: repo.codex.link, prompt: repo.codex.prompt, opdracht: repo.codex.opdrachten.join('\n') },
    stap3: STAP3,
  })}
<div class="kaarten">
<section class="kaart info"><h2>Al je computers erbij</h2><p>Installeer de lobby daar ook. Open het menu op de computer die al meedoet en kies <b>Mijn computers</b> en dan <b>Er een bij</b>. Typ de code die je krijgt over op de nieuwe computer.</p></section>
<section class="kaart info"><h2>Hulp nodig?</h2><p>Kent je AI de lobby nog niet? Sluit de app helemaal af en open hem opnieuw. Een link werkt 24 uur. Een nieuwe heb je zo.</p></section>
</div>`;

  return maakScherm({
    titel: `${naam}: laat jullie AI's samenwerken`,
    merk,
    rechts: `<span class="net"><span aria-hidden="true" class="bol"></span><b class="net-kop" role="status">Online</b><span class="net-sub">${S.online(stand.onlineSinds, nu)}</span>${PAUZE}</span>`,
    toneel,
    inhoud,
    css: `${CSS}${maten}`,
    script: SCRIPT,
    lichten: 'altijd',
    doek: true,
  });
}
