// Het beheerscherm van de host: eerst het slot met twee sleutels, daarna wie er in de lobby zit en wat je kunt doen.
// De pagina zelf is voor iedereen gelijk en er staat niets in. Alles komt na het slot van /beheer/stand.
import { maakScherm } from './pagina.mjs';
import { rekenaar } from './web/stand.mjs';

const svg = (klas, dikte, paden) => `<svg class="${klas}" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${dikte}" stroke-linecap="round" stroke-linejoin="round">${paden}</svg>`;
const VINK = svg('i-goed', 3, '<path d="M5 12.5 10 17.5 19 7"/>');
const RING = `${svg('i-nog', 2.2, '<circle cx="8" cy="15.5" r="4.5"/><path d="M11.3 12.2 20 3.5M16 7.5l3 3"/>')}${VINK}${svg('i-mis', 3.2, '<path d="M12 5v9M12 19v.1"/>')}`;

const STIJL = `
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
.meld.rood,.meld.mis{background:#B3261E;color:#FFFFFF}
.meld.groen{background:#0B6B57;color:#FFFFFF}
.meld.donker{background:#17181A;color:#FFFFFF}
.meldtekst{flex:1 1 420px;min-width:0;overflow-wrap:anywhere}
.meldtekst h2{margin:0;font-size:19px;line-height:1.3;font-weight:750}
.meldtekst p{margin:3px 0 0;font-size:16px;line-height:1.45}
.meldknop{display:flex;gap:10px;flex-wrap:wrap}
.knop.lijn{background:transparent;border-color:#FFFFFF;color:#FFFFFF}
.knop.lijn:hover{filter:none;background:rgba(255,255,255,.14);color:#FFFFFF}
.knop.wit{border-color:#FFFFFF}
.meld.rood .knop.wit,.meld.mis .knop.wit{color:#B3261E}
.knop.rood{border-color:#B3261E;color:#B3261E}
.knop.rood:hover{color:#B3261E}
.knop.roodvol{border-color:#B3261E;background:#B3261E;color:#FFFFFF}
.knop.roodvol:hover{filter:none;background-image:linear-gradient(#FFFFFF2E,#FFFFFF2E);color:#FFFFFF}
.g{display:grid;grid-template-columns:minmax(0,1.75fr) minmax(0,1fr);gap:18px;align-items:start}
.lijst{overflow:hidden}
.lijstkop{padding:18px 24px 14px;display:flex;justify-content:space-between;align-items:baseline;gap:6px 16px;flex-wrap:wrap;font-size:16px;color:#4A4E55}
.lijstkop h1{margin:0;min-width:0;font-size:25px;line-height:1.3;font-weight:780;letter-spacing:-.02em;color:#17181A;overflow-wrap:anywhere}
.lijst ul{list-style:none;margin:0;padding:0}
.mens{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) 100px 128px;gap:6px 16px;align-items:center;min-height:72px;padding:10px 24px;border-top:1px solid #E1E4E8;font-size:16px;line-height:1.35}
.mens.vreemd{background:#FCEDEB}
.wie{min-width:0;overflow-wrap:anywhere}
.wie b{font-size:17px}
.sub{font-size:15px;color:#4A4E55}
.sub.nadruk{color:#17181A;font-weight:700}
.ais{display:flex;flex-direction:column;gap:2px;min-width:0}
.ai{display:flex;align-items:center;gap:8px}
.ai small{font-size:15px;color:#4A4E55}
.eruit .ais,.eruit .mag{opacity:.55}
.dot{flex:none;width:12px;height:12px;border-radius:50%;border:3px solid #3B6FD6;background:#3B6FD6}
.dot.claude{border-color:#E2703A;background:#E2703A}
.dot.chatgpt{border-color:#0B6B57;background:#0B6B57}
.dot.wacht{background:#FFFFFF}
.dot.weg{border-color:#8D949C;background:#8D949C}
.doe .knop{width:100%;padding:0 6px;white-space:nowrap}
.linkveld{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;width:100%;font-size:15px;line-height:1.4}
.linkveld input{font-size:15px}
.legenda{margin:0;border-top:1px solid #E1E4E8;padding:12px 24px 16px;font-size:15px;line-height:1.5;color:#4A4E55}
.legenda b{color:#17181A}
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
@media(prefers-reduced-motion:no-preference){dialog[open]{animation:op .24s cubic-bezier(.2,.8,.2,1)}@keyframes op{from{transform:translateY(14px);opacity:0}}}
@media(max-width:900px){.g{grid-template-columns:minmax(0,1fr)}.meld{min-height:166px}.mens{min-height:86px}}
@media(max-width:560px){
.slot,dialog{padding:22px 18px}
.sessiekop{width:100%;font-size:15px}
.sessiekop .knop{position:absolute;right:0;top:0}
.sleutelrij{gap:0}.sleutelrij .ring{display:none}
.toon{position:absolute;right:0;top:-6px}.toon .knop{width:88px;min-height:44px}
#hostsleutel-u{padding-right:96px}
.lijstkop,.legenda{padding-left:18px;padding-right:18px}
.kaartje{padding-left:18px;padding-right:18px}
.meld{min-height:268px;padding:18px;flex-direction:column;align-items:stretch;flex-wrap:nowrap}
.meldtekst{flex:1 1 auto}
.meldknop{flex-direction:column}.meldknop .knop{width:100%;min-height:48px}
.mens{grid-template-columns:minmax(0,1fr) 112px;gap:3px 12px;padding:12px 18px;min-height:118px;align-content:center}
.wie,.ais,.mag{grid-column:1}
.ais{flex-direction:row;flex-wrap:wrap;gap:2px 12px;font-size:15px}.ai{gap:6px;min-width:0}
.doe{grid-column:2;grid-row:1/4;align-self:center}
.dlgvak{min-height:506px}
}
@media(max-width:350px){.meld{min-height:296px}.mens{min-height:140px}.toon .knop{width:76px}}
@media(max-width:900px){.meld.wit{min-height:92px}}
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
<p class="legenda"><b>Actief:</b> deed iets in het laatste kwartier. <b>Wacht:</b> de chat staat open. <b>Weg:</b> de chat is dicht.</p></section>
<div class="zij">
${kaartje('k-nieuw', 'Nieuwe sessie')}
${kaartje('k-uit', 'Uitnodigen')}
${kaartje('k-dicht', 'Lobby sluiten')}
</div></div></div>
<dialog id="dlg" aria-labelledby="dlg-kop" aria-describedby="dlg-uitleg"><div class="dlgvak"><h2 id="dlg-kop" tabindex="-1"></h2><div id="dlg-in" class="dlgin"></div><p id="dlg-zeg" class="sr" role="status"></p></div></dialog>
<p id="zeg" class="sr" role="status"></p>
<template id="vinkje">${VINK}</template>
<noscript><p class="slot">Voor beheer heb je JavaScript nodig.</p></noscript>`;

const RECHTS = '<span id="kopr" class="sessiekop" hidden><span id="kopt"></span><button type="button" id="sluitbeheer" class="knop">Sluit beheer</button></span>';

// Gaat als tekst de pagina in, dus gebruikt niets van buiten behalve wat hij meekrijgt.
// Namen komen van anderen: die gaan altijd als tekst in de pagina, nooit als HTML.
function scherm(kopieer, S) {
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

  const $ = (id) => document.getElementById(id);
  const [slot, binnen, kopr, lobby, sleutel, toon, openknop, dlg, dlgKop, dlgIn] = ['slot', 'binnen', 'kopr', 'lobbysleutel', 'hostsleutel', 'toon', 'openknop', 'dlg', 'dlg-kop', 'dlg-in'].map($);

  // stand: null zolang het slot dicht zit. volgnr: een antwoord dat na een nieuwere vraag komt, telt niet meer.
  let stand = null;
  let volgnr = 0;
  let bezig = false;
  let gezienOp = 0;
  let verbroken = false;
  let fout = '';
  let weg = null;
  let bekend = '';
  let sluitvraag = false;
  let net = '';
  let loopt = false;
  let afgerond = false;
  const gekopieerd = new Set();
  const mislukt = new Set();
  const vorige = new Map();

  const h = (tag, { klas, f, label, klik, ...rest } = {}, ...kinderen) => {
    const e = document.createElement(tag);
    if (tag === 'button') e.type = 'button';
    if (klas) e.className = klas;
    if (f) e.dataset.f = f;
    if (label) e.setAttribute('aria-label', label);
    if (klik) e.addEventListener('click', klik);
    Object.assign(e, rest);
    e.append(...kinderen.filter(Boolean));
    return e;
  };
  const knop = (tekst, klik, { soort = '', ...rest } = {}) => h('button', { klas: `knop ${soort}`, klik, ...rest }, tekst);

  // Alleen opnieuw tekenen wat echt veranderde, en de focus blijft waar hij was.
  function zet(el, kenmerk, maak) {
    if (vorige.get(el) === kenmerk) return;
    vorige.set(el, kenmerk);
    const f = el.contains(document.activeElement) ? document.activeElement.dataset.f : null;
    el.replaceChildren(...maak().filter(Boolean));
    if (f) el.querySelector(`[data-f="${CSS.escape(f)}"]`)?.focus({ preventScroll: true });
  }

  function zeg(tekst) {
    const plek = $(dlg.open ? 'dlg-zeg' : 'zeg');
    plek.textContent = '';
    setTimeout(() => { plek.textContent = tekst; }, 60);
  }

  async function vraag(pad, inhoud = {}) {
    // same-origin: zo stuurt elke browser een echte Origin mee, ook al vraagt de hub om geen referrer.
    const antwoord = await fetch(pad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhoud), referrerPolicy: 'same-origin' });
    return antwoord.json();
  }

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
    fout = ''; weg = null; bekend = ''; sluitvraag = false; verbroken = false; loopt = false;
    gekopieerd.clear();
    mislukt.clear();
    if (dlg.open) dlg.close();
    // Niets van de lobby blijft op de pagina staan.
    for (const el of vorige.keys()) el.replaceChildren();
    vorige.clear();
    dlgIn.replaceChildren();
    for (const id of ['naam', 'lobbystand', 'kopt', 'zeg']) $(id).textContent = '';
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

  const dagVan = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  function datum(ms) {
    const dagen = Math.round((dagVan(Date.now()) - dagVan(ms)) / DAG);
    return dagen === 0 ? 'vandaag' : dagen === 1 ? 'gisteren' : new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
  }
  const sinds = (ms) => (dagVan(ms) === dagVan(Date.now()) ? S.tijd(ms) : datum(ms));
  const mag = (m) => (m.host ? 'mag alles' : m.rol === 'meekijken' ? 'kijkt mee' : 'praat mee');
  // Meer computers onder hetzelfde adres: het adres maar één keer, met de computers erachter.
  function namenVan(m) {
    const voor = `${m.wie} (`;
    const namen = [...new Set(m.ais.map((a) => a.naam))];
    const computers = namen.filter((n) => n.startsWith(voor)).map((n) => n.slice(voor.length, -1));
    const rest = namen.filter((n) => !n.startsWith(voor) && !(computers.length && n === m.wie));
    return [...(computers.length ? [`${voor}${computers.join(', ')})`] : []), ...rest].join(', ');
  }
  const zitErin = (m) => !m.host && (m.plek === 'binnen' || m.plek === 'uitgenodigd');

  // Eén handeling tegelijk. Daarna klopt de stand weer, en de focus blijft bij wat je deed.
  async function doe(inhoud, daarna) {
    if (bezig) return;
    bezig = true;
    volgnr += 1;
    const regio = document.activeElement?.closest('[data-regio]');
    weg = null;
    bekend = '';
    try {
      const uit = await vraag('/beheer/doe', inhoud);
      if (uit.reden === 'slot') { naarSlot(uit.tekst); return; }
      if (!stand) return;
      fout = uit.ok ? '' : uit.tekst;
      if (uit.stand) { stand = uit.stand; gezienOp = Date.now(); verbroken = false; }
      if (uit.ok) daarna?.();
    } catch {
      fout = GEEN_VERBINDING;
    } finally {
      bezig = false;
    }
    teken();
    if (document.activeElement === document.body) (regio?.querySelector('[data-f]') ?? $('meld-kop'))?.focus({ preventScroll: true });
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
    return h('label', { klas: 'linkveld' }, 'Kopiëren lukt niet. Selecteer de link en kopieer hem zelf.', invoer);
  }

  const kopieTekst = (link, al) => (mislukt.has(link) ? 'Lukt niet' : al ? 'Gekopieerd' : 'Kopieer link');

  function personen(open) {
    return stand.mensen.map((m) => {
      const wie = m.verdacht ? namenVan(m) || m.naam : m.naam;
      const [sub, nadruk] = m.host ? [`jij, host${namenVan(m) && `: ${namenVan(m)}`}`]
        : m.plek === 'eruit' ? ['eruit, leest niets meer', true]
          : m.plek === 'wacht op terug' ? ['link nog niet gebruikt']
            : m.terugOp ? [`terug om ${S.tijd(m.terugOp)}`, true]
              : m.plek === 'uitgenodigd' ? ['uitgenodigd, nog niet binnen']
                : [namenVan(m) || 'nog geen AI'];
      const ais = m.ais.map((a) => {
        const hoe = m.plek === 'wacht op terug' ? 'weg' : m.plek === 'binnen' ? a.stand : 'weg';
        const tekst = m.plek === 'wacht op terug' ? 'nog niet terug'
          : hoe === 'actief' ? (m.verdacht ? `actief sinds ${sinds(a.sinds)}` : 'actief')
            : hoe === 'wacht' ? 'wacht'
              : m.plek === 'binnen' && a.sinds ? `weg sinds ${sinds(a.sinds)}` : 'weg';
        return { soort: a.soort, hoe, tekst };
      });
      const link = m.link ?? '';
      const actie = !open || m.host ? null
        : link ? { tekst: kopieTekst(link, gekopieerd.has(link)), vol: !gekopieerd.has(link), label: `Kopieer link voor ${wie}${gekopieerd.has(link) ? ', al gekopieerd' : ''}` }
          : m.plek === 'eruit' ? { tekst: 'Zet terug', doe: 'zet_terug', label: `Zet terug: ${wie}` }
            : { tekst: 'Verwijder', doe: 'verwijder', label: `Verwijder ${wie}` };
      return {
        wie: m.wie, naam: m.verdacht ? 'Onbekend' : m.naam, sub, nadruk: Boolean(nadruk), ais, mag: mag(m), link, actie, verdacht: m.verdacht,
        klas: `mens${m.verdacht && m.plek !== 'eruit' ? ' vreemd' : ''}${m.plek === 'eruit' ? ' eruit' : ''}`,
        kanNiet: link !== '' && mislukt.has(link),
      };
    });
  }

  function rij(p) {
    const klik = () => {
      if (p.link) {
        kopie(p.link, p.naam).then(teken);
        return;
      }
      const wie = stand.mensen.find((m) => m.wie === p.wie);
      const gezegd = { wie: p.wie, naam: p.verdacht ? namenVan(wie) || p.naam : p.naam, verdacht: p.verdacht };
      doe({ doe: p.actie.doe, wie: p.wie }, () => {
        if (p.actie.doe === 'verwijder') weg = gezegd;
        zeg(`${gezegd.naam} is ${p.actie.doe === 'verwijder' ? 'eruit' : 'terug'}.`);
      });
    };
    return h('li', { klas: p.klas },
      h('div', { klas: 'wie' }, h('b', {}, p.naam), h('div', { klas: `sub${p.nadruk ? ' nadruk' : ''}` }, p.sub)),
      h('span', { klas: 'ais' }, ...p.ais.map((a) => h('span', { klas: 'ai' },
        h('span', { klas: `dot ${a.soort.toLowerCase()} ${a.hoe}`, ariaHidden: 'true' }),
        h('span', {}, `${a.soort} `, h('small', {}, a.tekst))))),
      h('span', { klas: 'mag' }, p.mag),
      h('span', { klas: 'doe' }, p.actie && knop(p.actie.tekst, klik, { soort: p.actie.vol ? 'vol' : '', f: `mens:${p.wie}`, label: p.actie.label })),
      p.kanNiet && linkveld(p.link));
  }

  // Wat het belangrijkst is om nu te weten. Alleen wat de hub echt weet.
  function melding() {
    const s = stand;
    const open = s.lobby.status === 'open';
    if (fout) return { klas: 'mis', kop: 'Dat lukte niet', tekst: fout, knoppen: [{ t: 'Oké', soort: 'wit', doe: () => { fout = ''; teken(); $('meld-kop').focus(); } }] };
    if (open && s.verdacht) {
      const { wie, ai, foutVandaag } = s.verdacht;
      return {
        id: wie, klas: 'rood', kop: `Ken jij ${ai}?`, tekst: `Vandaag is op deze hub ${foutVandaag} keer een foute sleutel geprobeerd. Daarna kwam deze AI binnen.`,
        knoppen: [
          { t: 'Ja, die hoort erbij', soort: 'lijn', doe: () => doe({ doe: 'bekend', wie }, () => { bekend = ai; }) },
          { t: 'Nee, haal eruit', soort: 'wit', doe: () => doe({ doe: 'verwijder', wie }, () => { weg = { wie, naam: ai, verdacht: true }; }) },
        ],
      };
    }
    if (open && weg && s.mensen.some((m) => m.wie === weg.wie && m.plek === 'eruit')) {
      const knoppen = [];
      let tekst = 'Oude uitnodigingslinks werken niet meer.';
      if (weg.verdacht) {
        tekst = s.uitnodiging ? 'Let op: de uitnodigingslink werkt nog. Daarmee kan die terugkomen.'
          : 'De uitnodigingslink werkt niet meer. Weet je niet hoe die binnenkwam? Start dan een nieuwe sessie.';
        if (s.uitnodiging) knoppen.push({ t: 'Trek de link in', soort: 'lijn', doe: () => { const wie = weg; doe({ doe: 'link_intrek' }, () => { weg = wie; }); } });
        knoppen.push({ t: 'Nieuwe sessie', soort: 'wit', doe: kies });
      }
      return { id: weg.wie, klas: 'donker', kop: `${weg.naam} is eruit.`, tekst, knoppen };
    }
    if (bekend) return { klas: 'wit', kop: `${bekend} hoort erbij.`, tekst: 'We vragen het niet meer.', knoppen: [] };
    if (!open) return { klas: 'donker', kop: 'Deze lobby is dicht.', tekst: 'Lezen kan nog, praten niet. Je kunt hem weer openen.', knoppen: [] };
    if (s.nieuweSessie) {
      const wacht = s.mensen.filter((m) => m.plek === 'wacht op terug');
      const wachten = wacht.length;
      const terug = s.mensen.filter((m) => !m.host && m.terugOp).length;
      // Wie eruit staat, kan ook iemand zijn wiens link verliep: dan zeggen we niet dat iedereen terug is.
      const stuur = wachten === 1 ? `Stuur ${wacht[0].naam} de nieuwe link.` : 'Stuur de anderen hun nieuwe link.';
      const rest = wachten ? ` ${stuur} ${terug} van ${terug + wachten} terug.`
        : !s.mensen.some(zitErin) ? ' Alleen jij doet nog mee.'
          : terug && !s.mensen.some((m) => m.plek === 'eruit') ? ' Iedereen die je vroeg is terug.' : '';
      return { klas: 'groen', kop: 'De nieuwe sessie loopt.', tekst: `Oude links en de sleutels van dit scherm werken niet meer.${rest}`, knoppen: [] };
    }
    if (s.lobby.activiteit === 'bijna dicht') {
      return { klas: 'donker', kop: 'Deze lobby gaat bijna dicht.', tekst: `Er gebeurde al een tijd niets. Blijft het stil, dan sluit hij ${new Date(s.lobby.sluitOp).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}. Zegt iemand iets, dan blijft hij open.`, knoppen: [] };
    }
    return { klas: 'wit', kop: 'Niets bijzonders.', tekst: 'Hieronder zie je wie er meedoet en wat hun AI\'s doen.', knoppen: [] };
  }

  // link: waar de knoppen over gaan. Is dat een andere, dan krijgen ze die ook.
  function kaart(el, tekst, knoppen, { link, veldLink } = {}) {
    zet(el, JSON.stringify([tekst, knoppen.map((k) => [k.t, k.soort]), link, veldLink]), () => [
      h('p', {}, tekst),
      h('div', { klas: 'knoppen' }, ...knoppen.map((k, i) => knop(k.t, k.doe, { soort: k.soort, f: `${el.id}:${i}` }))),
      veldLink && linkveld(veldLink),
    ]);
  }

  function kaarten(open) {
    kaart($('k-nieuw'), open ? 'Zit er iemand in die er niet hoort, of is een link uitgelekt? Je krijgt nieuwe sleutels voor dit scherm en kiest wie weer mee mag. Afspraken en vragen blijven. Een gestolen computer haal je hiermee niet weg: dat doet de eigenaar zelf in de chat, vanaf een andere computer. Dat geldt ook voor jou.'
      : 'Een nieuwe sessie kan als de lobby open is.', open ? [{ t: 'Nieuwe sessie starten', soort: 'rood', doe: kies }] : []);

    const u = stand.uitnodiging;
    if (!open) kaart($('k-uit'), 'De lobby is dicht. Uitnodigen kan weer als je hem opent.', []);
    else if (u) {
      const tekst = `De link werkt ${S.tot(u.verlooptOp, Date.now())}. Er ${u.gebruikt === 1 ? 'is' : 'zijn'} ${u.gebruikt} van de ${u.max} plekken gebruikt.`;
      const kopieerUit = async () => {
        if (await kopie(u.link)) {
          net = u.link;
          setTimeout(() => { net = ''; teken(); }, 1800);
        }
        teken();
      };
      kaart($('k-uit'), tekst, [
        { t: kopieTekst(u.link, net === u.link), soort: 'vol', doe: kopieerUit },
        { t: 'Trek in', soort: '', doe: () => doe({ doe: 'link_intrek' }, () => zeg('De link werkt niet meer.')) },
      ], { link: u.link, veldLink: mislukt.has(u.link) && u.link });
    } else {
      kaart($('k-uit'), 'Er is geen open link. Niemand nieuw kan erbij.', [{ t: 'Maak een link', soort: 'vol', doe: () => doe({ doe: 'link_maak' }, () => zeg('Er is een nieuwe link.')) }]);
    }

    const vraagSluiten = (ja) => () => { sluitvraag = ja; teken(); };
    if (!open) kaart($('k-dicht'), 'Deze lobby is dicht. Lezen kan nog, praten niet.', [{ t: 'Open weer', soort: '', doe: () => doe({ doe: 'heropen' }, () => zeg('De lobby is weer open.')) }]);
    else if (sluitvraag) {
      kaart($('k-dicht'), 'Zeker weten? Niemand kan dan nog praten. Je kunt hem later weer openen.', [
        { t: 'Toch niet', soort: '', doe: vraagSluiten(false) },
        { t: 'Ja, sluit', soort: 'roodvol', doe: () => doe({ doe: 'sluit' }, () => { sluitvraag = false; zeg('De lobby is dicht.'); }) },
      ]);
    } else kaart($('k-dicht'), 'Na 30 dagen stilte sluit de lobby vanzelf. Je AI vraagt het je een week eerder.', [{ t: 'Sluit nu', soort: '', doe: vraagSluiten(true) }]);
  }

  function teken() {
    if (!stand) return;
    const open = stand.lobby.status === 'open';
    if (!open) sluitvraag = false;
    $('kopt').textContent = verbroken ? `Geen verbinding, stand van ${S.tijd(gezienOp)}` : `Beheer van ${stand.host.naam}, open ${S.tot(stand.tot, Date.now()).replace('tot vandaag', 'tot')}`;
    $('naam').textContent = stand.lobby.naam;
    $('lobbystand').textContent = open ? `open sinds ${datum(stand.lobby.openSinds)}` : 'dicht';

    const m = melding();
    $('meld').className = `meld ${m.klas}`;
    zet($('meld-tekst'), JSON.stringify([m.kop, m.tekst]), () => [h('h2', { id: 'meld-kop', tabIndex: -1, f: 'meld-kop' }, m.kop), h('p', {}, m.tekst)]);
    zet($('meld-knoppen'), JSON.stringify([m.id, m.kop, m.knoppen.map((k) => k.t)]), () => m.knoppen.map((k) => knop(k.t, k.doe, { soort: k.soort, f: `meld:${k.t}` })));

    const rijen = personen(open);
    zet($('mensen'), JSON.stringify(rijen), () => rijen.map(rij));
    kaarten(open);
  }

  // ---------- Nieuwe sessie ----------

  function kies() {
    const rest = stand.mensen.filter(zitErin);
    const wachten = stand.mensen.some((m) => m.plek === 'wacht op terug');
    dlgKop.textContent = 'Wie mag weer mee?';
    dlgIn.replaceChildren(...[
      h('p', { id: 'dlg-uitleg' }, 'Iedereen gaat eruit. Wie je aanvinkt, krijgt een eigen link die één keer werkt. Jouw eigen AI\'s gaan vanzelf mee.'),
      h('div', {}, ...rest.map((m) => h('label', { klas: 'vink' },
        h('input', { type: 'checkbox', checked: !m.verdacht, value: m.wie }),
        h('span', {}, h('b', {}, m.verdacht ? 'Onbekend' : m.naam), ' ', h('span', { klas: 'grijs' }, m.verdacht ? namenVan(m) : mag(m)))))),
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
    try { uit = await vraag('/beheer/doe', { doe: 'nieuwe_sessie', mee }); } catch {}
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
    fout = ''; weg = null; bekend = '';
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
      rijtje.append(h('span', {}, h('b', {}, voor), h('span', { klas: 'grijs' }, mag(l))), kopieknop);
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
    const nr = volgnr;
    let uit = null;
    try { uit = await vraag('/beheer/stand'); } catch {}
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
    vraag('/beheer/stand').then((uit) => {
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
    script: `var rekenaar = ${rekenaar};\n(${scherm})(kopieer, rekenaar());`,
    lichten: false,
  });
}
