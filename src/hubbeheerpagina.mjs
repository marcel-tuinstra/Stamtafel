// Het scherm van /hubbeheer (zie hubbeheer.mjs). De pagina zelf is voor iedereen gelijk en er staat niets over de hub in:
// alles komt pas van /hubbeheer/stand, en dat alleen met het koekje van een onthouden apparaat.
import { STIJL } from './beheerpagina.mjs';
import { maakScherm } from './pagina.mjs';

const CSS = `
.kopnaam{font-size:16px}
.twee{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;align-items:stretch}
.toegang h2{min-height:26px}
.kaartje p{margin:0;font-size:16px;line-height:1.5;color:#4A4E55}
.kaartje code,.slot code{font-size:14px;background:#F1F3F5;border-radius:6px;padding:2px 6px;overflow-wrap:anywhere}
.kaartje h2,.lijstkop h1{outline:none}
.kaartje p.stand{min-height:48px}
.stand b{color:#17181A}
.regels{list-style:none;margin:0;padding:0;height:159px;overflow:auto;border-top:1px solid #E1E4E8;border-bottom:1px solid #E1E4E8}
.regels li{display:flex;align-items:center;justify-content:space-between;gap:12px;height:53px;border-bottom:1px solid #E1E4E8;font-size:16px;line-height:1.3}
.regels li:last-child{border-bottom:0}
.regels li>span{min-width:0;overflow:hidden}
.regels b,.regels small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.regels small{font-size:14px;color:#4A4E55}
.regels .knop{flex:none;min-height:40px}
.regels .leeg{justify-content:center;color:#4A4E55;height:157px;text-align:center}
.erbij{display:flex;gap:8px}
.erbij input,.dlgin input,.zoek input{flex:1;width:100%;min-width:0;min-height:46px;border:1px solid #8D949C;border-radius:10px;padding:0 14px;background:#FFFFFF;color:#17181A;font:500 16px/1.3 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.erbij input:disabled{background:#F1F3F5}
.dlgin input{flex:none}
.knop:disabled{opacity:.5;cursor:default}
.onder-knop{min-height:46px;display:flex;align-items:center}
.onder-knop .knop{width:100%}
.kaartje p.fout{min-height:22px;font-size:15px;line-height:1.4;color:#17181A;font-weight:650}
.kaartje p.voet{min-height:66px;font-size:15px;line-height:1.45}
.zoek{display:flex;padding:0 24px 14px}
.hubrij{display:grid;grid-template-columns:150px minmax(0,1fr);gap:4px 16px;padding:10px 24px;border-top:1px solid #E1E4E8;font-size:16px;line-height:1.35}
.hubrij>.wie{padding-top:11px}
.hubrij .wie small{display:block}
.computers{display:flex;flex-direction:column;min-width:0}
.computer{display:grid;grid-template-columns:minmax(0,1fr) 112px;gap:12px;align-items:center;min-height:56px}
.computer small,.lobbyrij small,.app small{display:block;font-size:15px;color:#4A4E55}
.computer b,.lobbyrij b{display:flex;align-items:center;gap:8px;overflow-wrap:anywhere}
.computer>span,.lobbyrij>span,.app>span{min-width:0;overflow-wrap:anywhere}
.lobbyrij{display:grid;grid-template-columns:minmax(0,1fr) 112px;gap:12px;align-items:center;min-height:72px;padding:10px 24px;border-top:1px solid #E1E4E8;font-size:16px;line-height:1.35}
.niets{margin:0;border-top:1px solid #E1E4E8;padding:22px 24px;color:#4A4E55;font-size:16px}
.meer{display:flex;border-top:1px solid #E1E4E8;padding:12px 24px}
.meer .knop{width:100%}
.app{display:grid;grid-template-columns:minmax(0,1fr) 100px;gap:10px;align-items:center;min-height:52px;border-top:1px solid #E1E4E8;font-size:16px}
.dlgvak{min-height:340px}
@media(max-width:900px){.twee{grid-template-columns:minmax(0,1fr)}.hub .meld{min-height:92px}.onder-knop:empty{display:none}.kaartje p.voet{min-height:0}}
@media(max-width:560px){
.hub .meld{min-height:132px}
.kaartje p.fout{min-height:42px}
.hubrij{grid-template-columns:minmax(0,1fr);padding:12px 18px}
.hubrij>.wie{padding-top:0}
.computer,.lobbyrij{grid-template-columns:minmax(0,1fr) 104px}
.lobbyrij{padding-left:18px;padding-right:18px}
.zoek,.meer{padding-left:18px;padding-right:18px}
.niets{padding-left:18px;padding-right:18px}
}
`;

const toegangKaart = (soort, titel, voorbeeld) => `<section class="kaart kaartje toegang"><h2 id="${soort}-titel" tabindex="-1">${titel}</h2><p class="stand" id="${soort}-stand"></p>
<ul class="regels" id="${soort}-regels" role="list"></ul>
<form class="erbij" id="${soort}-form" method="post" novalidate><input id="${soort}-invoer" placeholder="${voorbeeld}" aria-label="${titel}: nieuwe regel" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="254"><button class="knop" type="submit" id="${soort}-erbij">Voeg toe</button></form>
<p class="fout" id="${soort}-fout" role="alert"></p>
<div class="onder-knop" id="${soort}-extra"></div>
<p class="voet" id="${soort}-voet"></p></section>`;

const lijstKaart = (id, titel, zoek) => `<section class="kaart lijst"><div class="lijstkop"><h1 id="${id}-titel" tabindex="-1">${titel}</h1><span id="${id}-aantal"></span></div>
<div class="zoek" id="${id}-zoek" hidden><input id="${id}-zoekveld" type="search" placeholder="${zoek}" aria-label="${zoek}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="100"></div>
<div id="${id}-rijen"></div></section>`;

const kaartje = (id, titel, inhoud) => `<section class="kaart kaartje"><h2 id="${id}-titel" tabindex="-1">${titel}</h2>${inhoud}</section>`;

const INHOUD = `<div id="slot" class="slot" hidden>
<div><h1 id="slot-kop" tabindex="-1">Hubbeheer</h1><p class="intro" id="slot-intro" role="status"></p></div>
<p class="slotonder" id="slot-uitleg"></p>
<button class="knop vol openknop" type="button" id="onthoud" hidden>Onthoud dit apparaat</button>
<p class="slotonder" id="slot-onder"></p>
</div>
<div id="scherm" class="binnenkant hub" hidden>
<section class="meld" id="meld"><div class="meldtekst" role="status"><h2 id="meld-kop" tabindex="-1"></h2><p id="meld-tekst"></p></div><div class="meldknop" id="meld-knoppen"></div></section>
<div class="twee">${toegangKaart('wie', 'Wie mag een lobby starten', 'adres of domein')}${toegangKaart('net', 'Vanaf welk netwerk', 'IP-adres of reeks')}</div>
<div class="g">
<div class="zij">${lijstKaart('mensen', 'Mensen en computers', 'Zoek op naam of computer')}${lijstKaart('lobbys', "Lobby's", 'Zoek op lobby of eigenaar')}</div>
<div class="zij">
${kaartje('apparaten', 'Beheerapparaten', '<div id="apparaten-rijen"></div><p>Een nieuw apparaat? Draai op de server <code>lobby beheerder</code> en open de link daar.</p>')}
${kaartje('kopie', 'Kopieën', '<p id="kopie-tekst"></p>')}
${kaartje('alles', 'Alles intrekken', '<p>Voor na een hack. Alle computers, links en andere beheerapparaten vervallen. Lobby\'s en teksten blijven.</p><div class="knoppen"><button class="knop" type="button" id="alles">Alles intrekken</button></div>')}
</div></div></div>
<dialog id="dlg" aria-labelledby="dlg-kop" aria-describedby="dlg-uitleg"><div class="dlgvak"><h2 id="dlg-kop" tabindex="-1"></h2><div id="dlg-in" class="dlgin"></div></div></dialog>
<noscript><p class="slot">Voor het beheer van de hub heb je JavaScript nodig.</p></noscript>`;

// Gaat als tekst de pagina in, dus gebruikt niets van buiten. Namen komen van anderen: die gaan altijd als tekst in de
// pagina, nooit als HTML.
function scherm() {
  const DAG = 24 * 60 * 60 * 1000;
  const GEEN_VERBINDING = 'Geen verbinding met de hub. Probeer het zo nog eens.';
  const $ = (id) => document.getElementById(id);
  const dlg = $('dlg');

  // Het geheim achter het hekje meteen uit de adresbalk en de geschiedenis.
  let geheim = '';
  function leesHekje() {
    if (!location.hash) return;
    geheim = location.hash.slice(1);
    history.replaceState(null, '', location.pathname + location.search);
  }

  let stand = null;
  // Een antwoord dat na een nieuwere vraag komt, telt niet meer.
  let volgnr = 0;
  let bezig = false;
  let gezienOp = 0;
  let verbroken = false;
  // Een melding bovenaan die blijft staan tot er weer iets gebeurt.
  let melding = null;
  const vraagt = { mensen: { zoek: '', tot: 20 }, lobbys: { zoek: '', tot: 20 } };

  const h = (tag, { klas, k, f, label, klik, ...rest } = {}, ...kinderen) => {
    const e = document.createElement(tag);
    if (tag === 'button') e.type = 'button';
    if (klas) e.className = klas;
    if (k) e.dataset.k = k;
    if (f) e.dataset.f = f;
    if (label) e.setAttribute('aria-label', label);
    if (klik) e.onclick = klik;
    Object.assign(e, rest);
    e.append(...kinderen.filter(Boolean));
    return e;
  };
  // detail > 1 is de tweede klik van een dubbelklik.
  const knop = (tekst, klik, { soort = '', ...rest } = {}) => h('button', { klas: `knop ${soort}`, klik: (e) => e.detail > 1 || klik(e.currentTarget), ...rest }, tekst);

  // Alleen veranderen wat anders is: zo houdt iemand zijn plek, de focus en de schuifstand.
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

  async function vraag(pad, inhoud = {}) {
    // same-origin: zo stuurt elke browser een echte Origin mee, ook al vraagt de hub om geen referrer.
    const antwoord = await fetch(pad, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhoud), referrerPolicy: 'same-origin', signal: AbortSignal.timeout(20_000) });
    return antwoord.json();
  }

  // ---------- Tijden, met de klok van de hub als "nu" ----------

  const uurMinuut = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const middernacht = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  const dagenGeleden = (ms) => Math.max(0, Math.round((middernacht(stand.nu) - middernacht(ms)) / DAG));
  const geleden = (ms) => { const n = dagenGeleden(ms); return n === 0 ? 'vandaag' : n === 1 ? 'gisteren' : `${n} dagen geleden`; };
  function moment(ms) {
    const n = dagenGeleden(ms);
    const welke = n === 0 ? (new Date(ms).getHours() < 6 ? 'vannacht' : 'vandaag') : n === 1 ? 'gisteren' : new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
    return `${welke} om ${uurMinuut(ms)}`;
  }

  // ---------- Het slot ----------

  function slot(intro, uitleg = [], { knopje = false, onder = [] } = {}) {
    stand = null;
    volgnr += 1;
    melding = null;
    if (dlg.open) dlg.close();
    // Niets van de hub blijft op de pagina staan.
    for (const id of ['meld-kop', 'meld-tekst', 'meld-knoppen', 'wie-stand', 'wie-regels', 'wie-extra', 'net-stand', 'net-regels', 'net-extra',
      'mensen-rijen', 'mensen-aantal', 'lobbys-rijen', 'lobbys-aantal', 'apparaten-rijen', 'kopie-tekst']) $(id).replaceChildren();
    $('scherm').hidden = true;
    if ($('kopr')) $('kopr').hidden = true;
    $('slot').hidden = false;
    $('slot-intro').textContent = intro;
    $('slot-uitleg').replaceChildren(...uitleg);
    $('slot-uitleg').hidden = !uitleg.length;
    $('onthoud').hidden = !knopje;
    $('slot-onder').replaceChildren(...onder);
    $('slot-onder').hidden = !onder.length;
  }

  const opdracht = (o) => h('code', {}, o);
  const HOE = () => ['Draai op de server ', opdracht('lobby beheerder'), ' en open de link die daar komt. Die werkt een kwartier en één keer.'];
  const dicht = (intro) => slot(intro, HOE());

  function linkKlaar() {
    slot('Je opent de link van de server. Zo onthoudt de hub dit apparaat.', ['Daarna kom je op dit apparaat meteen binnen. Na 30 dagen niet gebruiken vergeet de hub je weer.'],
      { knopje: true, onder: [h('b', {}, 'Niet jouw apparaat?'), ' Sluit dit venster. De link blijft dan ongebruikt en vervalt na 15 minuten.'] });
  }

  function linkMis(uit) {
    if (uit.reden !== 'gebruikt') return dicht(uit.tekst);
    slot(uit.tekst, ['Heb je dat niet zelf gedaan? Dan kan een ander nu in het beheer. Draai op de server ', opdracht('lobby beheerder weg'), ' en daarna ', opdracht('lobby beheerder'), '.']);
  }

  async function begin() {
    leesHekje();
    try {
      // Kent de hub dit apparaat al, dan hoeft er geen link aan te pas te komen.
      const uit = await vraag('/hubbeheer/stand', vraagt);
      if (uit.ok) { geheim = ''; return naarBinnen(uit.stand); }
      if (uit.reden !== 'slot') return slot(uit.tekst);
      if (!geheim) return dicht('Dit scherm is voor wie de hub beheert. Je komt erin met een link van de server.');
      const link = await vraag('/hubbeheer/link', { geheim });
      return link.ok ? linkKlaar() : linkMis(link);
    } catch {
      return slot(GEEN_VERBINDING);
    }
  }

  $('onthoud').addEventListener('click', async () => {
    if (bezig) return;
    bezig = true;
    $('onthoud').setAttribute('aria-busy', 'true');
    try {
      const uit = await vraag('/hubbeheer/onthoud', { geheim });
      if (!uit.ok) { linkMis(uit); return; }
      const binnen = await vraag('/hubbeheer/stand', vraagt);
      if (!binnen.ok) { slot('Je browser bewaart dit niet. Zet cookies aan voor deze pagina en maak een nieuwe link.', HOE()); return; }
      geheim = '';
      naarBinnen(binnen.stand);
      $('meld-kop').focus();
    } catch {
      $('slot-intro').textContent = GEEN_VERBINDING;
    } finally {
      bezig = false;
      $('onthoud').removeAttribute('aria-busy');
    }
  });

  // ---------- Binnen ----------

  function naarBinnen(nieuw) {
    stand = nieuw;
    gezienOp = Date.now();
    verbroken = false;
    $('slot').hidden = true;
    $('scherm').hidden = false;
    $('kopr').hidden = false;
    teken();
  }

  function bovenaan() {
    const { kopie, geweigerd } = stand;
    const geweigerdTekst = geweigerd ? `Vandaag ${geweigerd} keer iemand geweigerd.` : 'Vandaag niemand geweigerd.';
    let klas = 'groen';
    let kop = 'Alles werkt';
    let uitleg = '';
    let knoppen = [];
    if (verbroken) [klas, kop, uitleg] = ['rand', 'Geen verbinding', `Dit is de stand van ${uurMinuut(gezienOp)}.`];
    else if (melding) {
      [klas, kop, uitleg] = ['rand', melding.kop, melding.tekst];
      knoppen = [knop('Oké', () => { melding = null; bovenaan(); $('meld-kop').focus(); }, { f: 'oke' })];
    } else if (kopie && (!kopie.laatst || stand.nu - kopie.laatst > 2 * DAG)) {
      [klas, kop] = ['rood', kopie.laatst ? `Al ${Math.floor((stand.nu - kopie.laatst) / DAG)} dagen geen kopie` : 'Nog geen kopie'];
      uitleg = 'Kijk op de server waarom het niet lukt. Gaat de schijf stuk, dan ben je alles kwijt.';
    } else if (!kopie) [klas, uitleg] = ['', `Er worden geen kopieën gemaakt. ${geweigerdTekst}`];
    else uitleg = `Laatste kopie ${moment(kopie.laatst)}. ${geweigerdTekst}`;
    $('meld').className = `meld ${klas}`;
    tekst($('meld-kop'), kop);
    tekst($('meld-tekst'), uitleg);
    zet($('meld-knoppen'), knoppen);
  }

  const soortRegel = (soort, regel) => (soort === 'wie'
    ? (regel.includes('@') ? 'Alleen dit adres' : 'Iedereen met dit domein')
    : (regel.includes('/') ? 'Een heel blok adressen' : 'Alleen dit adres'));

  function toegang(soort) {
    const { vast, overgenomen, regels, thuis } = stand[soort];
    const wie = soort === 'wie';
    zet($(`${soort}-regels`), regels.length ? regels.map((regel) => h('li', { k: `regel:${regel}` },
      h('span', {}, h('b', { title: regel }, regel), h('small', {}, soortRegel(soort, regel))),
      knop('Haal weg', (k) => haalRegel(soort, regel, k), { f: `${soort}:${regel}`, label: `Haal ${regel} weg`, disabled: vast })))
      : [h('li', { klas: 'leeg', k: 'leeg' }, wie ? 'Geen regels. Iedereen mag starten.'
        : thuis ? 'Geen regels. Alleen je eigen netwerk komt erin.' : 'Geen regels. Je komt er van overal in.')]);
    $(`${soort}-invoer`).disabled = vast;
    $(`${soort}-erbij`).disabled = vast;

    let zin = wie ? (regels.length ? 'Alleen wie hieronder staat.' : 'Iedereen die hier kan komen.')
      : regels.length ? 'Alleen vanaf deze adressen.' : thuis ? 'Alleen je eigen netwerk.' : 'Van overal.';
    if (vast) zin = 'Staat vast in lobby.env op de server.';
    const stukken = [zin];
    if (!wie) stukken.push(...(stand.jij.adres ? [h('br'), 'Jij komt nu van ', h('b', {}, stand.jij.adres), '.'] : [h('br'), 'De hub kan je adres niet zien.']));
    $(`${soort}-stand`).replaceChildren(...stukken);

    const extra = vast
      ? [knop(overgenomen ? 'Overgenomen' : 'Neem over', (k) => doe({ doe: 'neem_over', soort }, { knopje: k, fout: soort }), { f: `over:${soort}`, disabled: overgenomen })]
      : wie ? [] : [knop('Voeg mijn netwerk toe', mijnNetwerk, { f: 'mijn', disabled: !stand.jij.net })];
    zet($(`${soort}-extra`), extra);

    tekst($(`${soort}-voet`), vast
      ? (overgenomen ? 'Haal nu de regel uit lobby.env en herstart de hub. Daarna regel je hem hier.' : 'Wil je hem hier regelen? Neem hem over, haal de regel uit het bestand en herstart de hub.')
      : wie ? 'Een adres is te verzinnen: dit houdt vergissingen tegen, geen kwade wil. Wie al mocht starten, houdt dat.'
        : `Geldt voor meedoen, de plugin en de pagina's. Dit beheerscherm blijft ${thuis ? 'open vanuit je eigen netwerk' : 'altijd open voor jou'}.`);
  }

  const lobbys = (n) => (n === 0 ? 'Heeft geen lobby' : n === 1 ? 'Heeft 1 lobby' : `Heeft ${n} lobby's`);
  const meer = (soort, deel) => (deel.gevonden > deel.rijen.length
    ? h('div', { klas: 'meer', k: 'meer' }, knop(`Toon meer (nog ${deel.gevonden - deel.rijen.length})`, () => { vraagt[soort].tot += 20; haalStand(); }, { f: `meer:${soort}` }))
    : null);
  const niets = (tekstje) => [h('p', { klas: 'niets', k: 'niets' }, tekstje)];

  function mensen() {
    const deel = stand.mensen;
    tekst($('mensen-aantal'), `${deel.totaal} ${deel.totaal === 1 ? 'mens' : 'mensen'}, ${deel.computers} ${deel.computers === 1 ? 'computer' : 'computers'}`);
    $('mensen-zoek').hidden = deel.totaal <= 6 && !vraagt.mensen.zoek;
    const rijen = deel.rijen.map((m) => h('div', { klas: 'hubrij', k: `mens:${m.wie}` },
      h('div', { klas: 'wie' }, h('b', {}, m.naam), m.adres ? h('small', {}, m.adres) : null, h('small', {}, lobbys(m.lobbys))),
      h('div', { klas: 'computers' }, ...m.computers.map((c) => h('div', { klas: 'computer', k: `pc:${c.id}` },
        h('span', {}, h('b', {}, h('span', { klas: `dot ${c.soort.toLowerCase()}`, ariaHidden: 'true' }), c.naam),
          h('small', {}, `${c.soort === 'Anders' ? 'Ander programma' : c.soort} · ${c.bezig ? 'nu bezig' : !c.laatst ? 'nog niet gebruikt' : dagenGeleden(c.laatst) < 2 ? `${geleden(c.laatst)} ${uurMinuut(c.laatst)}` : geleden(c.laatst)}`)),
        knop('Haal weg', () => haalComputer(m, c), { f: `pc:${c.id}`, label: `Haal ${c.naam} van ${m.naam} weg` }))))));
    zet($('mensen-rijen'), rijen.length ? [...rijen, meer('mensen', deel)] : niets(deel.totaal ? 'Niemand gevonden.' : 'Nog niemand.'));
  }

  function lobbyLijst() {
    const deel = stand.lobbys;
    tekst($('lobbys-aantal'), `${deel.totaal} open`);
    $('lobbys-zoek').hidden = deel.totaal <= 6 && !vraagt.lobbys.zoek;
    const rijen = deel.rijen.map((l) => {
      const n = dagenGeleden(l.laatst);
      return h('div', { klas: 'lobbyrij', k: `lobby:${l.id}` },
        h('span', {}, h('b', {}, l.naam), h('small', {}, `Van ${l.van} · ${l.bezig ? 'nu actief' : n === 0 ? 'vandaag' : n === 1 ? 'gisteren' : `${n} dagen stil`}`)),
        knop('Sluit', () => sluitLobby(l), { f: `lobby:${l.id}`, label: `Sluit ${l.naam}` }));
    });
    zet($('lobbys-rijen'), rijen.length ? [...rijen, meer('lobbys', deel)] : niets(deel.totaal ? 'Geen lobby gevonden.' : "Geen open lobby's."));
  }

  function apparaten() {
    zet($('apparaten-rijen'), stand.apparaten.map((a) => h('div', { klas: 'app', k: `app:${a.id}` },
      h('span', {}, h('b', {}, a.naam), h('small', {}, a.dit ? 'Dit apparaat' : geleden(a.laatst))),
      a.dit ? h('span') : knop('Vergeet', () => vergeet(a), { f: `app:${a.id}`, label: `Vergeet ${a.naam}` }))));
  }

  function teken() {
    bovenaan();
    toegang('wie');
    toegang('net');
    mensen();
    lobbyLijst();
    apparaten();
    const { kopie } = stand;
    tekst($('kopie-tekst'), !kopie ? 'Kopieën staan uit. Je zet ze aan op de server.' : !kopie.laatst ? 'Er is nog geen kopie.' : `Laatste kopie: ${moment(kopie.laatst)}, versleuteld.`);
  }

  async function haalStand() {
    if (!stand || bezig) return;
    const mijn = ++volgnr;
    try {
      const uit = await vraag('/hubbeheer/stand', vraagt);
      if (mijn !== volgnr) return;
      if (uit.reden === 'slot') { dicht(uit.tekst); return; }
      if (!uit.ok) throw new Error();
      naarBinnen(uit.stand);
    } catch {
      if (mijn !== volgnr || !stand) return;
      verbroken = true;
      bovenaan();
    }
  }

  // Eén handeling tegelijk. fout: de kaart waar een weigering onder komt te staan, anders bovenaan.
  async function doe(inhoud, { knopje, fout, klaar, titel } = {}) {
    if (bezig) return;
    bezig = true;
    volgnr += 1;
    knopje?.setAttribute('aria-busy', 'true');
    let uit;
    try {
      uit = await vraag('/hubbeheer/doe', { ...inhoud, ...vraagt });
    } catch {
      uit = { ok: false, tekst: GEEN_VERBINDING };
    } finally {
      bezig = false;
      knopje?.removeAttribute('aria-busy');
    }
    if (uit.reden === 'slot') { dicht(uit.tekst); return; }
    if (!stand) return;
    for (const soort of ['wie', 'net']) tekst($(`${soort}-fout`), '');
    melding = null;
    if (uit.stand) { stand = uit.stand; gezienOp = Date.now(); verbroken = false; }
    if (uit.reden === 'eigen_adres') {
      teken();
      bevestig('Je eigen adres staat er niet bij', uit.tekst, 'Toch opslaan', () => doe({ ...inhoud, toch: true }, { fout, klaar, titel }));
      return;
    }
    if (!uit.ok) {
      if (fout) tekst($(`${fout}-fout`), uit.tekst);
      else melding = { kop: 'Dat lukte niet', tekst: uit.tekst };
    } else klaar?.();
    teken();
    // Is de knop weg door wat je zelf deed, dan naar de titel van die kaart.
    if (document.activeElement === document.body && titel) $(titel).focus({ preventScroll: true });
  }

  // ---------- Vragen voor je iets doet ----------

  function bevestig(kop, uitleg, ja, daarna, woord) {
    $('dlg-kop').textContent = kop;
    const doen = knop(ja, () => { dlg.close(); daarna(); }, { soort: 'roodvol' });
    const delen = [h('p', { id: 'dlg-uitleg' }, uitleg)];
    if (woord) {
      const veld = h('input', { id: 'woord', autocomplete: 'off', autocapitalize: 'none', spellcheck: false });
      veld.setAttribute('aria-label', `Typ ${woord}`);
      doen.disabled = true;
      veld.oninput = () => { doen.disabled = veld.value.trim().toLowerCase() !== woord; };
      delen.push(h('p', {}, `Typ "${woord}" om door te gaan.`), veld);
    }
    $('dlg-in').replaceChildren(...delen, h('div', { klas: 'onderaan' }, doen, knop('Terug', () => dlg.close())));
    dlg.showModal();
    $('dlg-kop').focus();
  }

  function haalRegel(soort, regel, knopje) {
    const stuur = (k) => doe({ doe: 'weg', soort, regel }, { knopje: k, fout: soort, titel: `${soort}-titel` });
    if (stand[soort].regels.length > 1) return stuur(knopje);
    if (soort === 'wie') return bevestig('Dit was de laatste regel', 'Daarna mag iedereen die hier kan komen weer een lobby starten.', 'Haal weg', stuur);
    return bevestig('Dit was het laatste adres', stand.net.thuis ? 'Daarna komt alleen je eigen netwerk erin.' : 'Daarna kom je van overal bij de hub.', 'Haal weg', stuur);
  }

  function mijnNetwerk(knopje) {
    if (stand.net.regels.includes(stand.jij.net)) { tekst($('net-fout'), 'Die staat er al.'); return; }
    doe({ doe: 'erbij', soort: 'net', regel: stand.jij.net }, { knopje, fout: 'net', titel: 'net-titel' });
  }

  for (const soort of ['wie', 'net']) {
    const veld = $(`${soort}-invoer`);
    $(`${soort}-form`).addEventListener('submit', (e) => {
      e.preventDefault();
      if (!stand || !veld.value.trim()) return;
      doe({ doe: 'erbij', soort, regel: veld.value }, { knopje: $(`${soort}-erbij`), fout: soort, klaar: () => { veld.value = ''; } });
    });
    veld.addEventListener('input', () => tekst($(`${soort}-fout`), ''));
  }

  const haalComputer = (m, c) => bevestig(`Haal ${c.naam} weg?`,
    `Deze computer komt dan niet meer in de lobby's van ${m.naam}. De uitnodigingslinks van die lobby's werken ook niet meer. Terug kan met een andere computer van ${m.naam}, of met een nieuwe link van de server.`,
    'Haal weg', () => doe({ doe: 'computer_weg', id: c.id }, { titel: 'mensen-titel' }));
  const sluitLobby = (l) => bevestig(`Sluit ${l.naam}?`, 'Lezen kan nog, praten niet. De eigenaar kan hem weer opendoen.', 'Sluit lobby',
    () => doe({ doe: 'lobby_sluit', id: l.id }, { titel: 'lobbys-titel' }));
  const vergeet = (a) => bevestig(`Vergeet ${a.naam}?`, 'Dat apparaat kan dit scherm dan niet meer openen.', 'Vergeet',
    () => doe({ doe: 'vergeet', id: a.id }, { titel: 'apparaten-titel' }));
  $('alles').addEventListener('click', () => bevestig('Alles intrekken?',
    'Niemand komt dan nog in een lobby van nu. Alle computers, links en andere beheerapparaten vervallen. Dit apparaat blijft. Iedereen heeft daarna een nieuwe link van de server nodig.',
    'Alles intrekken', () => doe({ doe: 'alles', woord: 'alles' }, {
      titel: 'meld-kop',
      klaar: () => { melding = { kop: 'Alles is ingetrokken', tekst: 'Geef iedereen een nieuwe link. Draai op de server lobby host met de naam erachter.' }; scrollTo(0, 0); },
    }), 'alles'));

  for (const soort of ['mensen', 'lobbys']) {
    let wacht;
    $(`${soort}-zoekveld`).addEventListener('input', (e) => {
      clearTimeout(wacht);
      wacht = setTimeout(() => { vraagt[soort] = { zoek: e.target.value, tot: 20 }; haalStand(); }, 250);
    });
  }

  setInterval(() => { if (!document.hidden && !dlg.open) haalStand(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !dlg.open) haalStand(); });
  addEventListener('hashchange', () => { leesHekje(); stand = null; begin(); });
  begin();
}

export function hubbeheerPagina({ merk }) {
  return maakScherm({
    titel: 'Hubbeheer',
    merk,
    kop: '\n<meta name="robots" content="noindex">',
    rechts: '<span id="kopr" class="kopnaam" hidden>Hubbeheer</span>',
    inhoud: INHOUD,
    css: `${STIJL}${CSS}`,
    script: `(${scherm})();`,
    lichten: false,
  });
}
