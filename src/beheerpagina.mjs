// Het beheerscherm van de host: eerst het slot met twee sleutels, daarna wie er in de lobby zit en wat je kunt doen.
// De pagina zelf is voor iedereen gelijk en er staat niets in. Alles komt na het slot van /beheer/stand.
import { maakScherm } from './pagina.mjs';
import { beheerRekenaar } from './web/beheer.mjs';
import { rekenaar } from './web/stand.mjs';

const svg = (klas, dikte, paden) => `<svg class="${klas}" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${dikte}" stroke-linecap="round" stroke-linejoin="round">${paden}</svg>`;
const VINK = svg('i-goed', 3, '<path d="M5 12.5 10 17.5 19 7"/>');
const RING = `${svg('i-nog', 2.2, '<circle cx="8" cy="15.5" r="4.5"/><path d="M11.3 12.2 20 3.5M16 7.5l3 3"/>')}${VINK}${svg('i-mis', 3.2, '<path d="M12 5v9M12 19v.1"/>')}`;

// Ook voor /hubbeheer: zelfde kaarten en knoppen.
export const STIJL = `
.sessiekop{display:flex;align-items:center;gap:16px;flex-wrap:wrap;font-size:16px}
.slot{width:100%;max-width:580px;margin:26px auto 0;background:#FFFFFF;border-radius:20px;padding:28px 32px 24px;box-shadow:0 18px 50px rgba(6,18,22,.16);display:flex;flex-direction:column;gap:22px}
.slot h1{margin:0;font-size:28px;line-height:1.25;font-weight:780;letter-spacing:-.02em;outline:none}
.intro{margin:6px 0 0;min-height:51px;font-size:17px;line-height:1.5;color:#4A4E55}
.sleutelrij{display:flex;gap:16px}
.ring{width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#E4E8EA;color:#4A4E55;transition:background-color .25s,color .25s}
.ring svg{display:none}
.ring.nog .i-nog,.ring.goed .i-goed,.ring.mis .i-mis{display:block}
.ring.goed{background:#0B6B57;color:#FFFFFF}
.ring.mis{background:#B3261E;color:#FFFFFF}
.veld{flex:1;min-width:0;position:relative}
.veld label{display:block;font-size:18px;line-height:1.3;font-weight:720}
.veld p{margin:2px 0 8px;font-size:16px;line-height:1.4;color:#4A4E55}
.invoer{display:flex;gap:8px}
.veld input,.linkveld input{flex:1;width:100%;min-width:0;min-height:48px;border:1px solid #8D949C;border-radius:10px;padding:0 14px;background:#FFFFFF;color:#17181A;font:500 17px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.veld input[aria-invalid=true]{border-color:#B3261E}
.toon .knop{width:104px;padding:0 8px}
.openknop{width:100%;min-height:52px;border-radius:12px;font-size:18px;font-weight:720}
.openknop[aria-disabled=true]{opacity:.5}
.slotfout{margin:10px 0 0;min-height:48px;font-size:16px;line-height:1.5;color:#B3261E;font-weight:600}
.slotonder{margin:0;border-top:1px solid #DDE1E5;padding-top:18px;font-size:16px;line-height:1.5;color:#4A4E55}
.slotonder b{color:#17181A}
.binnenkant{display:flex;flex-direction:column;gap:18px}
.meld{min-height:92px;border-radius:20px;padding:16px 24px;display:flex;align-items:center;justify-content:space-between;gap:12px 24px;flex-wrap:wrap;background:#FFFFFF}
.meld.rood{background:#B3261E;color:#FFFFFF}
.meld.groen{background:#0B6B57;color:#FFFFFF}
.meld.rand{box-shadow:inset 0 0 0 3px #FFFFFF,inset 0 0 0 6px #17181A}
.meldtekst{flex:1 1 420px;min-width:0;overflow-wrap:anywhere}
.meldtekst h2{margin:0;font-size:19px;line-height:1.3;font-weight:750}
.meldtekst p{margin:3px 0 0;font-size:16px;line-height:1.45}
.meldknop{display:flex;gap:10px;flex-wrap:wrap}
.meldknop:empty{display:none}
.knop.lijn{background:transparent;border-color:#FFFFFF;color:#FFFFFF}
.knop.lijn:hover{filter:none;background:rgba(255,255,255,.14);color:#FFFFFF}
.knop.wit{border-color:#FFFFFF}
.meld.rood .knop.wit{color:#B3261E}
.meld.rand .knop.wit{border-color:#17181A}
.meld.rand .knop.lijn{border-color:#8D949C;color:#17181A}
.meld.rand .knop.lijn:hover{background:#F1F3F5;color:#17181A}
.knop.rood{border-color:#B3261E;color:#B3261E}
.knop.rood:hover{color:#B3261E}
.knop.roodvol{border-color:#B3261E;background:#B3261E;color:#FFFFFF}
.knop.roodvol:hover{filter:none;background-image:linear-gradient(#FFFFFF2E,#FFFFFF2E);color:#FFFFFF}
.knop[aria-busy=true]{position:relative;color:transparent!important;cursor:progress}
.knop[aria-busy=true]::after{content:'';position:absolute;inset:0;width:18px;height:18px;margin:auto;border:3px solid #8D949C;border-top-color:#17181A;border-radius:50%}
.g{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);gap:18px;align-items:start}
.lijst{overflow:hidden}
.lijstkop{padding:18px 24px 14px;display:flex;justify-content:space-between;align-items:baseline;gap:6px 16px;flex-wrap:wrap;font-size:16px;color:#4A4E55}
.lijstkop h1{margin:0;min-width:0;font-size:25px;line-height:1.3;font-weight:780;letter-spacing:-.02em;color:#17181A;overflow-wrap:anywhere}
.lijst ul{list-style:none;margin:0;padding:0}
.mens{display:grid;grid-template-columns:150px minmax(0,1fr) 112px;gap:4px 16px;align-items:center;align-content:center;min-height:72px;padding:12px 24px;border-top:1px solid #E1E4E8;font-size:16px;line-height:1.35}
.mens.zelf{grid-template-columns:150px minmax(0,1fr);align-items:start}
.mens.vreemd{background:#FCEDEB}
.wie{min-width:0;overflow-wrap:anywhere}
.wie b{font-size:17px}
.wie small{font-size:15px;color:#4A4E55}
.zelf .wie{padding-top:8px}
.sub{font-size:15px;color:#4A4E55}
.sub.nadruk{color:#17181A;font-weight:700}
.pcs{min-width:0;display:grid;grid-template-columns:fit-content(45%) minmax(0,1fr);align-items:center}
.pc{display:contents}
.pc>:first-child{min-width:86px;color:#4A4E55;overflow-wrap:anywhere}
/* 44 px om te raken. De negatieve marge houdt de regel even hoog als een AI: zo verschuift er niets. */
.pc>.pcnaam{justify-self:stretch;display:flex;align-items:center;min-width:92px;min-height:44px;margin:-3px 0 -3px -6px;padding:0 6px;border:0;border-radius:10px;background:transparent;text-decoration:underline;text-underline-offset:4px}
.pcnaam[aria-pressed=true]{color:#17181A;text-decoration-thickness:2px}
.ai.vanpc:not(:focus-visible){box-shadow:inset 0 0 0 2px #17181A}
.ais{display:flex;flex-wrap:wrap;gap:0 4px;min-width:0}
.mens:not(.zelf)>.ais{margin-left:-10px}
.ais>.sub{padding:0 10px}
.ai{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:38px;border:0;border-radius:10px;background:transparent;padding:0 10px;color:#4A4E55}
@media(hover:hover){.ai:hover{background:#F1F3F5;color:#17181A}}
.ai[aria-pressed=true]{background:#F1F3F5;color:#17181A}
.ai[aria-pressed=true] .woord{text-decoration:underline 2px;text-underline-offset:4px}
.ai:active{background:#E1E4E8}
.ai.aan{font-weight:700;color:#17181A}
.ai:not(.aan){margin-right:19px}
.woord{display:inline-flex;flex-direction:column;align-items:center}
.woord::before,.woord::after{content:attr(data-t);height:0;overflow:hidden;visibility:hidden;font-weight:400}
.woord::after{font-weight:700}
.dot{flex:none;width:12px;height:12px;border-radius:50%;background:#3B6FD6}
.dot.claude{background:#E2703A}
.dot.chatgpt{background:#0B6B57}
.doe .knop{width:100%;padding:0 6px;white-space:nowrap}
.linkveld{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;width:100%;font-size:15px;line-height:1.4}
.linkveld input{font-size:15px}
.legenda{margin:0;border-top:1px solid #E1E4E8;padding:10px 24px;min-height:52px;display:grid;align-items:center;font-size:15px;line-height:1.35;color:#4A4E55}
.legenda>*{grid-area:1/1;min-width:0;overflow-wrap:anywhere}
.maat{display:grid;visibility:hidden}
.maat>*{grid-area:1/1;min-width:0}
.zij{display:flex;flex-direction:column;gap:18px;min-width:0}
.kaartje{padding:20px 24px;display:flex;flex-direction:column;gap:12px}
.kaartje h2{margin:0;font-size:20px;line-height:1.3;font-weight:780}
.lijf{display:flex;flex-direction:column;gap:12px}
.lijf p{margin:0;min-height:48px;font-size:16px;line-height:1.5;color:#4A4E55}
.knoppen{display:flex;gap:10px;flex-wrap:wrap;min-height:46px}
.knoppen .knop{min-width:118px}
#meld-kop,#dlg-kop{outline:none}
#meld-kop:focus-visible{outline:3px solid currentColor;outline-offset:3px;box-shadow:none}
dialog{width:min(560px,calc(100vw - 28px));max-height:calc(100dvh - 28px);overflow:auto;border:0;border-radius:20px;padding:28px 32px 26px;background:#FFFFFF;color:#17181A;box-shadow:0 30px 90px rgba(6,18,22,.45)}
dialog::backdrop{background:rgba(5,16,19,.62)}
.dlgvak{min-height:440px;display:flex;flex-direction:column;gap:16px}
.dlgvak h2{margin:0;font-size:25px;line-height:1.25;font-weight:780;letter-spacing:-.02em}
.dlgin{flex:1;display:flex;flex-direction:column;gap:16px}
.dlgin p{margin:0;font-size:16px;line-height:1.5;color:#4A4E55}
.vink{display:flex;align-items:center;gap:14px;min-height:52px;border-top:1px solid #E1E4E8;font-size:17px;cursor:pointer;overflow-wrap:anywhere}
.vink input{flex:none;width:22px;height:22px;margin:0;accent-color:#17181A}
.grijs{color:#4A4E55}
.onderaan{margin-top:auto;display:flex;gap:10px;flex-wrap:wrap}
.stappen{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.stap{display:flex;align-items:center;gap:12px;font-size:17px;line-height:1.35;color:#4A4E55}
.stap .bol{flex:none;width:28px;height:28px;border-radius:50%;background:#8D949C;color:#FFFFFF;display:flex;align-items:center;justify-content:center}
.stap .bol svg{display:none}
.stap.af{color:#17181A}
.stap.af .bol{background:#0B6B57}
.stap.af .bol svg{display:block}
.nieuwelink{display:grid;grid-template-columns:minmax(0,1fr) 140px;gap:6px 12px;align-items:center;border-top:1px solid #E1E4E8;padding:9px 0;font-size:17px;overflow-wrap:anywhere}
.nieuwelink b{display:block}
.nieuwelink .grijs{font-size:15px}
@media(prefers-reduced-motion:no-preference){dialog[open]{animation:op .24s cubic-bezier(.2,.8,.2,1)}@keyframes op{from{transform:translateY(14px);opacity:0}}.knop[aria-busy=true]::after{animation:draai .8s linear infinite}@keyframes draai{to{transform:rotate(1turn)}}}
@media(forced-colors:active){
.ai .dot{forced-color-adjust:none;background:CanvasText}
.ai.vanpc{outline:2px solid CanvasText;outline-offset:-2px}
.knop[aria-busy=true]{forced-color-adjust:none;background:ButtonFace;border-color:ButtonText}
.knop[aria-busy=true]::after{border-color:ButtonText;border-top-color:transparent}
}
@media(max-width:900px){.g{grid-template-columns:minmax(0,1fr)}.meld{min-height:166px}.meld:has(.meldknop:empty){min-height:92px}}
@media(max-width:700px){
.lijstkop,.legenda{padding-left:18px;padding-right:18px}
.legenda{min-height:60px}
.mens{grid-template-columns:minmax(0,1fr) 112px;column-gap:12px;padding:12px 18px}
.mens.zelf{grid-template-columns:minmax(0,1fr)}
.zelf .wie{padding-top:0}
.mens>.wie,.mens>.ais,.mens>.pcs{grid-column:1}
.doe{grid-column:2;grid-row:1/3}
.pcs{align-items:start}
.pc>:first-child{min-width:72px}
.pc>span:first-child{padding-top:11px}
.pc>.pcnaam{min-width:76px;margin:0 0 0 -4px;padding:0 4px}
.ai{min-height:44px;padding:0 7px}
.pc .ais{gap:0}
.mens:not(.zelf)>.ais{margin-left:-7px}
.ais>.sub{padding:0 7px}
}
@media(max-width:560px){
.slot,dialog{padding:22px 18px}
.sessiekop{width:100%;font-size:15px}
.sessiekop .knop{position:absolute;right:0;top:0}
.sleutelrij{gap:0}.sleutelrij .ring{display:none}
.toon{position:absolute;right:0;top:-6px}.toon .knop{width:88px;min-height:44px}
#hostsleutel-u{padding-right:96px}
.lijstkop{flex-direction:column}
.kaartje{padding-left:18px;padding-right:18px}
.meld{min-height:268px;padding:18px;flex-direction:column;align-items:stretch;flex-wrap:nowrap}
.meld.rood,.meld.rand{min-height:0}
.meldtekst{flex:1 1 auto}
.meldknop{flex-direction:column}.meldknop .knop{width:100%;min-height:48px}
.dlgvak{min-height:506px}
}
@media(max-width:350px){.meld{min-height:296px}.toon .knop{width:76px}}
`;

const veld = ({ id, naam, label, uitleg, extra, knop = '' }) => `<div class="sleutelrij"><div><span id="ring-${naam}" class="ring nog" aria-hidden="true">${RING}</span></div>
<div class="veld"><label for="${id}">${label}</label><p id="${id}-u">${uitleg}</p><div class="invoer"><input id="${id}" name="${naam}" ${extra} autocorrect="off" spellcheck="false" aria-describedby="${id}-u slot-fout">${knop}</div></div></div>`;

const kaartje = (id, titel) => `<section class="kaart kaartje" data-regio><h2>${titel}</h2><div id="${id}" class="lijf"></div></section>`;

// method="post": stuurt een browser het formulier ooit zelf, dan komen de sleutels nooit in het adres.
const INHOUD = `<form id="slot" class="slot" method="post" novalidate hidden>
<div><h1 id="slot-kop" tabindex="-1">Beheer openen</h1><p id="intro" class="intro"></p></div>
${veld({ id: 'lobbysleutel', naam: 'lobby', label: 'Sleutel van de lobby', uitleg: 'Die staat ook in de link die je deelt.', extra: 'type="text" autocomplete="username" autocapitalize="characters"' })}
${veld({
    id: 'hostsleutel', naam: 'host', label: 'Sleutel van de host', uitleg: 'Alleen van jou, en alleen voor deze sessie.', extra: 'type="password" autocomplete="current-password" autocapitalize="none"',
    knop: '<span class="toon"><button type="button" id="toon" class="knop" aria-label="Toon de sleutel van de host">Toon</button></span>',
  })}
<div><button type="submit" id="openknop" class="knop vol openknop">Open beheer</button><p id="slot-fout" class="slotfout" role="alert"></p></div>
<p class="slotonder"><b>Sleutel niet bij de hand?</b> Pak de computer waarmee je de lobby startte. Open daar in je chat het menu en kies Beheren. Je AI vult beide sleutels in.</p>
</form>
<div id="binnen" class="binnenkant" hidden>
<section id="meld" class="meld" data-regio><div id="meld-tekst" class="meldtekst" role="status"></div><div id="meld-knoppen" class="meldknop"></div></section>
<div class="g">
<section class="kaart lijst" data-regio><div class="lijstkop"><h1 id="naam"></h1><span id="lobbystand"></span></div><ul id="mensen" role="list"></ul>
<p class="legenda"><span id="uitleg" role="status"></span><span id="maat" class="maat"></span></p></section>
<div class="zij">
${kaartje('k-uit', 'Uitnodigen')}
${kaartje('k-nieuw', 'Nieuwe sessie')}
${kaartje('k-dicht', 'Lobby sluiten')}
</div></div></div>
<dialog id="dlg" aria-labelledby="dlg-kop" aria-describedby="dlg-uitleg dlg-meer"><div class="dlgvak"><h2 id="dlg-kop" tabindex="-1"></h2><div id="dlg-in" class="dlgin"></div><p id="dlg-zeg" class="sr" role="status"></p></div></dialog>
<p id="zeg" class="sr" role="status"></p>
<template id="vinkje">${VINK}</template>
<noscript><p class="slot">Voor beheer heb je JavaScript nodig.</p></noscript>`;

const RECHTS = '<span id="kopr" class="sessiekop" hidden><span id="kopt"></span><button type="button" id="sluitbeheer" class="knop">Sluit beheer</button></span>';

// Gaat als tekst de pagina in, dus gebruikt niets van buiten behalve wat hij meekrijgt.
// Namen komen van anderen: die gaan altijd als tekst in de pagina, nooit als HTML.
function scherm(kopieer, S, beheerRekenaar) {
  const L = beheerRekenaar(S.tijd);
  // De sleutels achter het hekje meteen uit de adresbalk en de geschiedenis.
  const hekje = location.hash;
  const zonderHekje = () => history.replaceState(null, '', location.pathname + location.search);
  if (hekje) zonderHekje();

  const DAG = 24 * 60 * 60 * 1000;
  const INTRO = {
    leeg: 'Alleen de host kan dit. Vul de twee sleutels in die je AI je gaf.',
    gevuld: 'Alleen de host kan dit. Je AI heeft beide sleutels al ingevuld.',
    dicht: 'Beheer is gesloten. Vul beide sleutels opnieuw in.',
  };
  const STAPPEN = ['Iedereen is eruit', 'Oude links en de sleutels van dit scherm werken niet meer', 'Jij en je eigen AI\'s doen gewoon mee', 'Afspraken, vragen en besluiten zijn mee'];
  const GEEN_VERBINDING = 'Geen verbinding met de hub. Probeer het zo nog eens.';
  const NOG_OPEN = 'Beheer is nog open. Er is geen verbinding met de hub.';
  const LEGENDA = 'Een stip betekent: werkt nu. Tik op een AI voor meer.';

  const $ = (id) => document.getElementById(id);
  const [slot, binnen, kopr, lobby, sleutel, toon, openknop, dlg, dlgKop, dlgIn] = ['slot', 'binnen', 'kopr', 'lobbysleutel', 'hostsleutel', 'toon', 'openknop', 'dlg', 'dlg-kop', 'dlg-in'].map($);

  // stand: null zolang het slot dicht zit. volgnr: een antwoord dat na een nieuwere vraag komt, telt niet meer.
  let stand = null;
  let volgnr = 0;
  let bezig = false;
  // De knop (data-f) die op de hub wacht. Die blijft dat tonen, ook als er intussen opnieuw getekend wordt.
  let draait = '';
  let gezienOp = 0;
  let verbroken = false;
  let fout = '';
  let weg = null;
  let bekend = '';
  // De computer die je net weghaalde.
  let eruit = '';
  let sluitvraag = false;
  let net = '';
  let loopt = false;
  let afgerond = false;
  const gekopieerd = new Set();
  const mislukt = new Set();
  // Waar je op tikte: een AI, of de naam van een soort computer.
  let gekozen = '';

  // f: zo vinden we de knop met de focus terug. k: zo herkennen we een stuk bij het verversen.
  const h = (tag, { klas, f, k, t, label, klik, ...rest } = {}, ...kinderen) => {
    const e = document.createElement(tag);
    if (tag === 'button') e.type = 'button';
    if (klas) e.className = klas;
    if (f) e.dataset.f = f;
    if (k) e.dataset.k = k;
    if (t) e.dataset.t = t;
    if (label) e.setAttribute('aria-label', label);
    if (klik) e.onclick = klik;
    Object.assign(e, rest);
    e.append(...kinderen.filter(Boolean));
    return e;
  };
  // detail > 1 is de tweede klik van een dubbelklik: op die plek kan dan al Zet terug staan.
  const knop = (tekst, klik, { soort = '', ...rest } = {}) => h('button', {
    klas: `knop ${soort}`, klik: (e) => e.detail > 1 || klik(e.currentTarget), ...(draait && rest.f === draait && { ariaBusy: 'true' }), ...rest,
  }, tekst);

  // Alleen veranderen wat anders is: dan houdt iemand met een schermlezer zijn plek.
  const herken = (n) => `${n.nodeName} ${n.dataset?.k ?? n.dataset?.f ?? ''}`;

  function werkBij(oud, nieuw) {
    if (oud.nodeType === 3) {
      if (oud.data !== nieuw.data) oud.data = nieuw.data;
      return;
    }
    for (const naam of oud.getAttributeNames()) if (!nieuw.hasAttribute(naam)) oud.removeAttribute(naam);
    for (const naam of nieuw.getAttributeNames()) if (oud.getAttribute(naam) !== nieuw.getAttribute(naam)) oud.setAttribute(naam, nieuw.getAttribute(naam));
    oud.onclick = nieuw.onclick;
    zet(oud, [...nieuw.childNodes]);
  }

  function zet(ouder, kinderen) {
    const nieuwe = kinderen.filter(Boolean);
    const nodig = new Map();
    for (const n of nieuwe) nodig.set(herken(n), (nodig.get(herken(n)) ?? 0) + 1);
    // Eerst weg wat niet blijft, zodat wat wel blijft niet hoeft te verschuiven.
    for (const n of [...ouder.childNodes]) {
      const over = nodig.get(herken(n)) ?? 0;
      if (over) nodig.set(herken(n), over - 1);
      else n.remove();
    }
    nieuwe.forEach((nieuw, i) => {
      const hier = ouder.childNodes[i] ?? null;
      const oud = [...ouder.childNodes].slice(i).find((n) => herken(n) === herken(nieuw));
      if (!oud) ouder.insertBefore(nieuw, hier);
      else {
        if (oud !== hier) ouder.insertBefore(oud, hier);
        werkBij(oud, nieuw);
      }
    });
  }

  const tekst = (el, inhoud) => { if (el.textContent !== inhoud) el.textContent = inhoud; };

  function zeg(tekst) {
    const plek = $(dlg.open ? 'dlg-zeg' : 'zeg');
    plek.textContent = '';
    setTimeout(() => { plek.textContent = tekst; }, 60);
  }

  async function vraag(pad, inhoud = {}, signal) {
    // same-origin: zo stuurt elke browser een echte Origin mee, ook al vraagt de hub om geen referrer.
    const antwoord = await fetch(pad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhoud), referrerPolicy: 'same-origin', signal });
    return antwoord.json();
  }
  // Blijft het antwoord hangen, dan telt dat na 10 seconden als geen verbinding.
  const vraagStand = () => vraag('/beheer/stand', {}, AbortSignal.timeout(10_000));
  const vraagDoe = (inhoud) => vraag('/beheer/doe', inhoud, AbortSignal.timeout(20_000));

  // ---------- Het slot ----------

  function zetSlot(eerste, tweede, tekst, op = false) {
    for (const [ring, invoer, hoe] of [[$('ring-lobby'), lobby, eerste], [$('ring-host'), sleutel, tweede]]) {
      ring.className = `ring ${hoe}`;
      invoer.setAttribute('aria-invalid', String(hoe === 'mis'));
    }
    $('slot-fout').textContent = tekst;
    openknop.setAttribute('aria-disabled', String(op));
    openknop.textContent = eerste === 'goed' ? 'Klopt' : 'Open beheer';
  }

  function zetToon(zien) {
    sleutel.type = zien ? 'text' : 'password';
    toon.textContent = zien ? 'Verberg' : 'Toon';
    toon.setAttribute('aria-label', `${toon.textContent} de sleutel van de host`);
  }

  function opSlot(intro) {
    stand = null;
    volgnr += 1;
    fout = ''; weg = null; bekend = ''; eruit = ''; sluitvraag = false; verbroken = false; loopt = false; gekozen = '';
    gekopieerd.clear();
    mislukt.clear();
    if (dlg.open) dlg.close();
    // Niets van de lobby blijft op de pagina staan.
    for (const id of ['meld-tekst', 'meld-knoppen', 'mensen', 'maat', 'k-uit', 'k-nieuw', 'k-dicht']) $(id).replaceChildren();
    dlgIn.replaceChildren();
    for (const id of ['naam', 'lobbystand', 'uitleg', 'kopt', 'zeg']) $(id).textContent = '';
    kopr.hidden = true;
    binnen.hidden = true;
    slot.hidden = false;
    $('intro').textContent = intro;
    lobby.value = '';
    sleutel.value = '';
    zetToon(false);
    zetSlot('nog', 'nog', '');
  }

  const naarSlot = (intro) => {
    opSlot(intro);
    $('slot-kop').focus();
  };

  function vulUit(tekst) {
    let ruw = tekst.slice(1);
    try { ruw = decodeURIComponent(ruw); } catch {}
    const punt = ruw.indexOf('.');
    lobby.value = punt < 0 ? ruw : ruw.slice(0, punt);
    sleutel.value = punt < 0 ? '' : ruw.slice(punt + 1);
  }

  function naarBinnen(nieuw) {
    stand = nieuw;
    gezienOp = Date.now();
    lobby.value = '';
    sleutel.value = '';
    slot.hidden = true;
    kopr.hidden = false;
    binnen.hidden = false;
    teken();
  }

  slot.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (bezig) return;
    bezig = true;
    try {
      const uit = await vraag('/beheer/open', { lobby: lobby.value, host: sleutel.value });
      if (!uit.ok) {
        const leeg = uit.reden === 'leeg';
        const hoe = (invoer) => (!leeg || !invoer.value.trim() ? 'mis' : 'nog');
        const op = uit.reden === 'dicht';
        // De tijd in de klok van wie kijkt: de hub kan in een andere tijdzone staan.
        zetSlot(hoe(lobby), hoe(sleutel), op ? `Te vaak fout. Probeer het om ${S.tijd(uit.om)} weer, of kies Beheren in het menu in je chat.` : uit.tekst, op);
        return;
      }
      zetSlot('goed', 'goed', '');
      zeg('De sleutels kloppen. Beheer gaat open.');
      await new Promise((klaar) => { setTimeout(klaar, 520); });
      naarBinnen(uit.stand);
      $('meld-kop').focus();
    } catch {
      zetSlot('nog', 'nog', GEEN_VERBINDING);
    } finally {
      bezig = false;
    }
  });
  // Iets anders intypen: de knop doet weer gewoon mee. De goede sleutels werken altijd, ook na te vaak fout.
  for (const invoer of [lobby, sleutel]) invoer.addEventListener('input', () => zetSlot('nog', 'nog', ''));
  toon.addEventListener('click', () => zetToon(sleutel.type === 'password'));

  $('sluitbeheer').addEventListener('click', async () => {
    volgnr += 1;
    try {
      if (!(await vraag('/beheer/sluit')).ok) throw new Error();
      naarSlot(INTRO.dicht);
    } catch {
      zeg('Sluiten lukte niet. Probeer het zo nog eens.');
      fout = NOG_OPEN;
      teken();
    }
  });

  // ---------- Binnen ----------

  const kijktMee = (m) => (m.rol === 'meekijken' ? 'kijkt mee' : '');

  // Eén handeling tegelijk. Daarna klopt de stand weer, en de focus blijft bij wat je deed.
  async function doe(inhoud, daarna, knopje) {
    if (bezig) return;
    bezig = true;
    volgnr += 1;
    const f = knopje?.dataset.f;
    const regio = knopje?.closest('[data-regio]');
    draait = f ?? '';
    knopje?.setAttribute('aria-busy', 'true');
    try {
      // De vorige melding pas weg als de hub antwoordt: anders verdwijnt de knop die nog bezig is.
      const uit = await vraagDoe(inhoud).finally(() => { weg = null; bekend = ''; eruit = ''; });
      if (uit.reden === 'slot') { naarSlot(uit.tekst); return; }
      if (!stand) return;
      fout = uit.ok ? '' : uit.tekst;
      if (uit.stand) { stand = uit.stand; gezienOp = Date.now(); verbroken = false; }
      if (uit.ok) daarna?.();
    } catch {
      fout = GEEN_VERBINDING;
    } finally {
      bezig = false;
      draait = '';
    }
    // Is de knop weg door wat je zelf deed, dan naar de knop op dezelfde regel of kaart.
    const zelfde = () => (f?.startsWith('mens:') ? binnen.querySelector(`[data-f^="${CSS.escape(`mens:${inhoud.wie}:`)}"]`) : regio?.querySelector('[data-f]'));
    teken(zelfde);
    // Niet elke browser geeft een knop de focus bij een klik.
    if (document.activeElement === document.body) (zelfde() ?? $('meld-kop'))?.focus({ preventScroll: true });
  }

  async function kopie(link, voor) {
    const gelukt = await kopieer(link);
    if (gelukt) {
      gekopieerd.add(link);
      mislukt.delete(link);
    } else mislukt.add(link);
    zeg(gelukt ? `Link gekopieerd${voor ? ` voor ${voor}` : ''}.` : 'Kopiëren lukt niet. De link staat eronder, selecteer hem en kopieer hem zelf.');
    return gelukt;
  }

  // Lukt kopiëren niet, dan staat de link er om zelf te selecteren.
  function linkveld(link) {
    const invoer = h('input', { type: 'text', value: link, readOnly: true, f: `veld:${link}` });
    invoer.addEventListener('focus', () => invoer.select());
    return h('label', { klas: 'linkveld', k: link }, 'Kopiëren lukt niet. Selecteer de link en kopieer hem zelf.', invoer);
  }

  const kopieTekst = (link, al) => (mislukt.has(link) ? 'Lukt niet' : al ? 'Gekopieerd' : 'Kopieer link');

  // Nog eens tikken zet het terug.
  const tik = (sleutel) => { gekozen = sleutel === gekozen ? '' : sleutel; teken(); };
  const pcSleutel = (m, r) => `pc:${m.wie}|${r.naam}`;

  const chip = (a, vanpc) => h('button', {
    klas: `ai${a.aan ? ' aan' : ''}${vanpc ? ' vanpc' : ''}`, f: `ai:${a.sleutel}`, ariaPressed: String(a.sleutel === gekozen),
    klik: () => tik(a.sleutel),
  }, a.aan && h('span', { klas: `dot ${a.soort.toLowerCase()}`, k: 'stip', ariaHidden: 'true' }), h('span', { klas: 'woord', t: a.label }, a.label),
  !verbroken && h('span', { klas: 'sr' }, a.aan ? ', werkt nu' : ', werkt nu niet'));

  const pcNaam = (m, r) => (L.isSysteem(r)
    ? h('button', { klas: 'pcnaam', f: pcSleutel(m, r), ariaPressed: String(pcSleutel(m, r) === gekozen), klik: () => tik(pcSleutel(m, r)) }, r.naam)
    : h('span', {}, r.naam));

  function rij(m, regels, open) {
    const naam = m.verdacht ? 'Onbekend' : m.naam;
    const [status, nadruk] = m.host ? []
      : m.plek === 'eruit' ? ['eruit, leest niets meer', true]
        : m.plek === 'wacht op terug' ? ['link nog niet gebruikt']
          : m.terugOp ? [`terug om ${S.tijd(m.terugOp)}`, true]
            : m.plek === 'uitgenodigd' ? ['uitgenodigd, nog niet binnen']
              : [];
    const wie = m.verdacht ? L.namenVan(m) || m.naam : m.naam;
    const link = m.link ?? '';
    const actie = !open || m.host ? null
      : link ? { doe: 'link', tekst: kopieTekst(link, gekopieerd.has(link)), vol: !gekopieerd.has(link), label: `Kopieer link voor ${wie}${gekopieerd.has(link) ? ', al gekopieerd' : ''}` }
        : m.plek === 'eruit' ? { doe: 'zet_terug', tekst: 'Zet terug', label: `Zet terug: ${wie}` }
          : { doe: 'verwijder', tekst: 'Verwijder', label: `Verwijder ${wie}` };
    const klik = (knopje) => {
      if (link) {
        kopie(link, naam).then(() => teken());
        return;
      }
      const gezegd = { wie: m.wie, naam: wie, verdacht: m.verdacht };
      doe({ doe: actie.doe, wie: m.wie }, () => {
        if (actie.doe === 'verwijder') {
          weg = gezegd;
          // Zegt de bovenste kaart het al, dan niet nog eens. Bij een open waarschuwing zegt die iets anders.
          const kaartNu = L.melding(stand, { weg });
          if (kaartNu.klas === 'rand' && kaartNu.id === m.wie) return;
        }
        zeg(`${wie} is ${actie.doe === 'verwijder' ? 'eruit' : 'terug'}.`);
      }, knopje);
    };
    const ais = (r, label) => h('span', { klas: 'ais', ...(label && { role: 'group', ariaLabel: label }) },
      ...r.ais.map((a) => chip(a, m.host && pcSleutel(m, r) === gekozen)));
    return h('li', { klas: `mens${m.host ? ' zelf' : ''}${m.verdacht && m.plek !== 'eruit' ? ' vreemd' : ''}`, k: m.wie },
      h('div', { klas: 'wie' }, h('b', {}, naam), m.host && ' ', m.host && h('small', {}, '(jij)'),
        m.verdacht && h('div', { klas: 'sub', k: 'naam' }, L.namenVan(m)),
        status && h('div', { klas: `sub${nadruk ? ' nadruk' : ''}`, k: 'stand' }, status),
        !m.host && m.plek !== 'eruit' && kijktMee(m) && h('div', { klas: 'sub', k: 'rol' }, kijktMee(m))),
      m.host ? h('div', { klas: 'pcs' }, ...regels.map((r) => h('div', { klas: 'pc', k: r.naam }, pcNaam(m, r), ais(r, r.naam))))
        : regels.length ? ais(regels[0], wie) : h('span', { klas: 'ais' }, m.plek === 'binnen' && h('span', { klas: 'sub' }, 'nog geen AI')),
      !m.host && h('span', { klas: 'doe' }, actie && knop(actie.tekst, klik, { soort: actie.vol ? 'vol' : '', f: `mens:${m.wie}:${actie.doe}`, label: actie.label })),
      link && mislukt.has(link) && linkveld(link));
  }

  // De AI's en onderaan de regel over waar je op tikte. De onzichtbare regels houden die even hoog, wat je ook kiest.
  function lijst(open) {
    const mensen = stand.mensen.map((m) => [m, L.regels(m, { verbroken, gezienOp })]);
    zet($('mensen'), mensen.map(([m, regels]) => rij(m, regels, open)));
    const ais = mensen.flatMap(([, regels]) => regels.flatMap((r) => r.ais));
    const soorten = mensen.flatMap(([m, regels]) => (m.host ? regels.filter(L.isSysteem).map((r) => [pcSleutel(m, r), L.kwijtTekst(r)]) : []));
    const ai = ais.find((a) => a.sleutel === gekozen);
    const pc = soorten.find(([sleutel]) => sleutel === gekozen);
    if (!ai && !pc) gekozen = '';
    tekst($('uitleg'), pc ? pc[1] : ai ? `${ai.naam}: ${ai.stand}` : LEGENDA);
    zet($('maat'), [LEGENDA, ...soorten.map(([, t]) => t), ...ais.map((a) => `${a.naam}: chat staat open, laatst bezig 28 september om 23:59`)].map((t) => h('span', {}, t)));
  }

  function bovenaan() {
    const m = L.melding(stand, { verbroken, gezienOp, fout, weg, bekend, eruit });
    const { wie, ai } = stand.verdacht ?? {};
    const nieuw = stand.nieuweComputer;
    const acties = {
      oke: () => { fout = ''; teken(); $('meld-kop').focus(); },
      ja: (knopje) => doe({ doe: 'bekend', wie }, () => { bekend = ai; }, knopje),
      nee: (knopje) => doe({ doe: 'verwijder', wie }, () => { weg = { wie, naam: ai, verdacht: true }; }, knopje),
      trek: (knopje) => { const was = weg; doe({ doe: 'link_intrek' }, () => { weg = was; }, knopje); },
      mijn: (knopje) => doe({ doe: 'computer_van_mij', id: nieuw.id }, () => zeg('Die is van jou. We vragen het niet meer.'), knopje),
      haalWeg: (knopje) => doe({ doe: 'computer_weg', id: nieuw.id }, () => {
        eruit = nieuw.naam;
        // Staat er nog een nieuwe, dan zegt de bovenste kaart dit niet.
        if (stand.nieuweComputer) zeg(`${nieuw.naam} is eruit.`);
      }, knopje),
      kies,
    };
    if ($('meld').className !== `meld ${m.klas}`) $('meld').className = `meld ${m.klas}`;
    zet($('meld-tekst'), [h('h2', { id: 'meld-kop', tabIndex: -1, f: 'meld-kop' }, m.kop), h('p', {}, m.tekst)]);
    zet($('meld-knoppen'), m.knoppen.map((k) => knop(k.t, acties[k.doe], { soort: k.soort, f: `meld:${m.id ?? ''}:${k.doe}` })));
  }

  function kaart(el, inhoud, knoppen, veldLink) {
    zet(el, [
      h('p', {}, inhoud),
      h('div', { klas: 'knoppen' }, ...knoppen.map((k) => knop(k.t, k.doe, { soort: k.soort, f: `${el.id}:${k.f}` }))),
      veldLink && linkveld(veldLink),
    ]);
  }

  function kaarten(open) {
    const u = stand.uitnodiging;
    if (!open) kaart($('k-uit'), 'De lobby is dicht. Uitnodigen kan weer als je hem opent.', []);
    else if (u) {
      const inhoud = `De link werkt ${S.tot(u.verlooptOp, Date.now())}. Er ${u.gebruikt === 1 ? 'is' : 'zijn'} ${u.gebruikt} van de ${u.max} plekken gebruikt. Verkeerd gestuurd? Trek hem in.`;
      const kopieerUit = async () => {
        if (await kopie(u.link)) {
          net = u.link;
          setTimeout(() => { net = ''; teken(); }, 1800);
        }
        teken();
      };
      kaart($('k-uit'), inhoud, [
        { f: 'kopieer', t: kopieTekst(u.link, net === u.link), soort: 'vol', doe: kopieerUit },
        { f: 'trek', t: 'Trek in', soort: '', doe: (knopje) => doe({ doe: 'link_intrek' }, () => zeg('De link werkt niet meer.'), knopje) },
      ], mislukt.has(u.link) && u.link);
    } else {
      kaart($('k-uit'), 'Er is geen open link. Niemand nieuw kan erbij.', [{ f: 'maak', t: 'Maak een link', soort: 'vol', doe: (knopje) => doe({ doe: 'link_maak' }, () => zeg('Er is een nieuwe link.'), knopje) }]);
    }

    kaart($('k-nieuw'), open ? 'Zit er iemand in die er niet hoort? Iedereen gaat eruit en jij kiest wie weer mee mag.'
      : 'Een nieuwe sessie kan als de lobby open is.', open ? [{ f: 'start', t: 'Nieuwe sessie starten', soort: 'rood', doe: kies }] : []);

    const eerste = () => $('k-dicht').querySelector('button');
    const zeker = 'Zeker weten? Niemand kan dan nog praten. Je kunt hem later weer openen.';
    // De focus gaat naar Toch niet: zonder zeg() hoort een schermlezer de vraag niet.
    const vraagSluiten = (ja) => () => { sluitvraag = ja; teken(eerste); eerste().focus(); if (ja) zeg(zeker); };
    if (!open) kaart($('k-dicht'), 'Deze lobby is dicht. Lezen kan nog, praten niet.', [{ f: 'open', t: 'Open weer', soort: '', doe: (knopje) => doe({ doe: 'heropen' }, () => zeg('De lobby is weer open.'), knopje) }]);
    else if (sluitvraag) {
      kaart($('k-dicht'), zeker, [
        { f: 'toch', t: 'Toch niet', soort: '', doe: vraagSluiten(false) },
        { f: 'ja', t: 'Ja, sluit', soort: 'roodvol', doe: (knopje) => doe({ doe: 'sluit' }, () => { sluitvraag = false; }, knopje) },
      ]);
    } else kaart($('k-dicht'), 'Na 30 dagen stilte sluit de lobby vanzelf. Je AI vraagt het je een week eerder.', [{ f: 'sluit', t: 'Sluit nu', soort: '', doe: vraagSluiten(true) }]);
  }

  // anders: waar de focus heen kan als zijn knop weg is.
  function teken(anders) {
    if (!stand) return;
    const open = stand.lobby.status === 'open';
    if (!open) sluitvraag = false;
    const had = binnen.contains(document.activeElement) ? document.activeElement : null;
    tekst($('kopt'), verbroken ? `Geen verbinding, stand van ${S.tijd(gezienOp)}` : `Beheer van ${stand.host.naam}, open ${S.tot(stand.tot, Date.now()).replace('tot vandaag', 'tot')}`);
    tekst($('naam'), stand.lobby.naam);
    tekst($('lobbystand'), open ? `open sinds ${L.datum(stand.lobby.openSinds)}` : 'dicht');
    bovenaan();
    lijst(open);
    kaarten(open);
    // Is de knop met de focus weg, dan naar de bovenste kaart en niet naar het begin van de pagina.
    if (had && document.activeElement !== had) {
      const nieuw = had.isConnected ? had : binnen.querySelector(`[data-f="${CSS.escape(had.dataset.f ?? '')}"]`) ?? anders?.() ?? $('meld-kop');
      nieuw.focus({ preventScroll: true });
    }
  }

  // ---------- Nieuwe sessie ----------

  function kies() {
    const rest = stand.mensen.filter(L.zitErin);
    const wachten = stand.mensen.some((m) => m.plek === 'wacht op terug');
    dlgKop.textContent = 'Wie mag weer mee?';
    dlgIn.replaceChildren(...[
      h('p', { id: 'dlg-uitleg' }, 'Iedereen gaat eruit. Wie je aanvinkt, krijgt een eigen link die één keer werkt. Jouw eigen AI\'s gaan vanzelf mee.'),
      h('p', { id: 'dlg-meer' }, 'Je krijgt nieuwe sleutels voor dit scherm. Afspraken en vragen blijven. Computer kwijt? Typ op een andere computer /lobby en kies Mijn computers.'),
      h('div', {}, ...rest.map((m) => h('label', { klas: 'vink' },
        h('input', { type: 'checkbox', checked: !m.verdacht, value: m.wie }),
        h('span', {}, h('b', {}, m.verdacht ? 'Onbekend' : m.naam), ' ', h('span', { klas: 'grijs' }, m.verdacht ? L.namenVan(m) : kijktMee(m)))))),
      !rest.length && h('p', {}, 'Er zit nu niemand anders in. Alleen jij gaat mee.'),
      wachten && h('p', {}, 'Wie zijn link nog niet gebruikte, moet je daarna opnieuw uitnodigen.'),
      h('div', { klas: 'onderaan' }, knop('Start nieuwe sessie', start, { soort: 'roodvol' }), knop('Toch niet', () => dlg.close())),
    ].filter(Boolean));
    afgerond = false;
    if (!dlg.open) dlg.showModal();
    dlgKop.focus();
  }

  // De stappen worden pas groen als de hub klaar is: meer weten we niet.
  async function start() {
    if (bezig) return;
    bezig = true;
    loopt = true;
    volgnr += 1;
    const mee = [...dlgIn.querySelectorAll('input:checked')].map((invoer) => invoer.value);
    const stappen = STAPPEN.map((tekst) => h('li', { klas: 'stap' },
      h('span', { klas: 'bol', ariaHidden: 'true' }, $('vinkje').content.cloneNode(true)),
      h('span', {}, tekst, h('span', { klas: 'sr' }, ', nog bezig'))));
    dlgKop.textContent = 'Even wachten…';
    dlgIn.replaceChildren(h('ol', { klas: 'stappen' }, ...stappen));
    dlgKop.focus();
    zeg('Even wachten.');
    let uit = null;
    try { uit = await vraagDoe({ doe: 'nieuwe_sessie', mee }); } catch {}
    bezig = false;
    loopt = false;
    if (uit?.reden === 'slot') { naarSlot(uit.tekst); return; }
    if (!stand) return;
    if (uit?.stand) { stand = uit.stand; gezienOp = Date.now(); }
    const sluitknop = knop('Klaar', () => dlg.close());
    if (!uit?.ok) {
      dlgKop.textContent = uit ? 'Dat lukte niet' : 'Geen antwoord van de hub';
      dlgIn.replaceChildren(h('p', {}, uit ? uit.tekst : 'We weten niet of het gelukt is. Sluit dit venster en kijk in de lijst.'), h('div', { klas: 'onderaan' }, sluitknop));
      zeg(dlgKop.textContent);
      teken();
      return;
    }
    fout = ''; weg = null; bekend = ''; eruit = '';
    afgerond = true;
    for (const stap of stappen) {
      stap.classList.add('af');
      stap.querySelector('.sr').textContent = ', klaar';
    }
    dlgKop.textContent = 'De nieuwe sessie loopt';
    const links = uit.links.map((l) => {
      const voor = l.naam;
      const rijtje = h('div', { klas: 'nieuwelink' });
      const kopieknop = knop('Kopieer link', async () => {
        const gelukt = await kopie(l.link, voor);
        kopieknop.textContent = kopieTekst(l.link, gelukt);
        kopieknop.className = `knop${gelukt ? '' : ' vol'}`;
        kopieknop.setAttribute('aria-label', `Kopieer link voor ${voor}${gelukt ? ', al gekopieerd' : ''}`);
        rijtje.querySelector('.linkveld')?.remove();
        if (!gelukt) rijtje.append(linkveld(l.link));
        teken();
      }, { soort: 'vol', label: `Kopieer link voor ${voor}` });
      rijtje.append(h('span', {}, h('b', {}, voor), h('span', { klas: 'grijs' }, kijktMee(l))), kopieknop);
      return rijtje;
    });
    dlgIn.append(...[
      links.length && h('div', {}, ...links, h('p', {}, `Elke link werkt één keer, ${S.tot(stand.sessieSinds + DAG, Date.now())}.`)),
      h('div', { klas: 'onderaan' }, sluitknop),
    ].filter(Boolean));
    zeg(links.length ? 'Klaar. De oude links werken niet meer. Kopieer nu de nieuwe.' : 'Klaar. De oude links werken niet meer.');
    teken();
  }

  dlg.addEventListener('cancel', (e) => { if (loopt) e.preventDefault(); });
  dlg.addEventListener('close', () => {
    if (!stand) return;
    dlgIn.replaceChildren();
    (afgerond ? $('meld-kop') : $('k-nieuw').querySelector('button'))?.focus();
    afgerond = false;
  });

  // ---------- Verversen en beginnen ----------

  async function ververs() {
    if (!stand || bezig || document.hidden) return;
    // Ook een vorige verversing telt niet meer: die mag een nieuwere stand niet overschrijven.
    const nr = ++volgnr;
    let uit = null;
    try { uit = await vraagStand(); } catch {}
    if (nr !== volgnr || !stand) return;
    if (uit?.reden === 'slot') { naarSlot(uit.tekst); return; }
    verbroken = !uit?.ok;
    // De verbinding is terug: een melding daarover klopt niet meer.
    if (uit?.ok && (fout === GEEN_VERBINDING || fout === NOG_OPEN)) fout = '';
    if (uit?.ok) { stand = uit.stand; gezienOp = Date.now(); }
    teken();
  }
  setInterval(ververs, 15_000);
  document.addEventListener('visibilitychange', ververs);

  // Dezelfde link nog eens geplakt in dit tabblad.
  addEventListener('hashchange', () => {
    const nieuw = location.hash;
    if (!nieuw) return;
    zonderHekje();
    naarSlot(INTRO.gevuld);
    vulUit(nieuw);
  });

  if (hekje) {
    opSlot(INTRO.gevuld);
    vulUit(hekje);
  } else {
    vraagStand().then((uit) => {
      if (uit.ok) naarBinnen(uit.stand);
      else opSlot(uit.reden === 'slot' ? INTRO.leeg : uit.tekst);
    }, () => {
      opSlot(INTRO.leeg);
      zetSlot('nog', 'nog', GEEN_VERBINDING);
    });
  }
}

export function beheerPagina({ merk }) {
  return maakScherm({
    titel: `Beheer · ${merk.naam}`,
    merk,
    kop: '\n<meta name="robots" content="noindex">',
    rechts: RECHTS,
    inhoud: INHOUD,
    css: STIJL,
    script: `var rekenaar = ${rekenaar};\n(${scherm})(kopieer, rekenaar(), ${beheerRekenaar});`,
    lichten: false,
  });
}
