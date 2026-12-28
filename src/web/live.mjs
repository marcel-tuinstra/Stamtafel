// Loopt in de browser op de startpagina: elke 30 seconden de cijfers ophalen, terugkijken in de grafiek, en de rustige
// achtergrond. De functies gaan als tekst het script van de pagina in en mogen dus niets van buiten gebruiken.

export function live(S) {
  const toneel = document.querySelector('.toneel');
  const veld = document.querySelector('[data-stand]');
  const $ = (q) => toneel.querySelector(q);
  const vel = $('.vel');
  const schuif = $('.schuif');
  let stand = S.normaal(JSON.parse(veld.dataset.stand));
  // Het verschil met de klok van de hub, voor "al 4 dagen zonder storing".
  let verschil = Number(veld.dataset.nu) - Date.now();
  let laatst = Date.now();
  let gevraagd = Date.now();
  let kijk = null;
  let kapot = false;

  const zet = (el, html) => { if (el.innerHTML !== html) el.innerHTML = html; };
  const tekst = (el, t) => { if (el.textContent !== t) el.textContent = t; };

  function teken() {
    const m = S.model(stand, kijk);
    const kop = $('.nu-kop');
    kop.classList.toggle('klaar', m.groot === null);
    $('.groot').hidden = m.groot === null;
    tekst($('.groot'), m.groot === null ? '' : String(m.groot));
    zet($('.erbij'), m.regels.join(' <br>'));
    tekst($('.record'), m.record.tekst);
    $('.record').classList.toggle('hoog', m.record.hoog);
    zet($('.cijfers'), S.cijfersHtml(m));

    vel.style.setProperty('--top', m.top);
    vel.style.setProperty('--rij', m.rij);
    vel.classList.toggle('breed', m.top > 6);
    vel.classList.toggle('veel', m.top > 12);
    vel.classList.toggle('kijkt', m.kijk !== null);
    const kolommen = vel.querySelectorAll('.kol');
    const assen = toneel.querySelectorAll('.as');
    m.kolommen.forEach((k, i) => {
      kolommen[i].className = S.kolomKlas(k);
      zet(kolommen[i], S.kolomHtml(k));
      assen[i].className = S.asKlas(k);
      tekst(assen[i], k.as);
    });
    schuif.max = m.uur;
    schuif.value = m.kijk === null ? m.uur : m.kijk;
    schuif.style.width = `${((m.uur + 1) / 24) * 100}%`;
    schuif.setAttribute('aria-valuetext', m.zin);
    zet($('.uitleg'), S.uitlegHtml(m));
    tekst($('.stipuitleg'), m.stipUitleg);
    zet($('.grafiektabel'), S.tabelHtml(m));
  }

  function net() {
    toneel.classList.toggle('geen', kapot);
    tekst($('.net-kop'), kapot ? 'Geen verbinding' : 'Online');
    tekst($('.net-sub'), kapot ? `stand van ${S.tijd(laatst)}` : S.online(stand.onlineSinds, Date.now() + verschil));
  }

  // Een AI erbij: die ene stip valt op zijn plek in "nu".
  function erbij(vorig) {
    if (vorig.uur !== stand.uur || kijk !== null) return;
    let meer = false;
    for (const soort of ['claude', 'chatgpt', 'anders']) {
      const tel = (s) => S.model(s, null).kolommen[s.uur].stippen.filter((x) => x === soort).length;
      const nieuw = tel(stand) - tel(vorig);
      if (nieuw < 1) continue;
      meer = true;
      [...vel.querySelectorAll(`.nu-kol .dr.${soort}`)].slice(-nieuw).forEach((d) => d.classList.add('nieuw'));
    }
    if (!meer) return;
    $('.groot').classList.add('flits');
    setTimeout(() => $('.groot').classList.remove('flits'), 700);
  }

  async function haal() {
    gevraagd = Date.now();
    try {
      const r = await fetch('/status.json', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(String(r.status));
      const vorig = stand;
      stand = S.normaal(await r.json());
      verschil = (Date.parse(r.headers.get('date')) || Date.now()) - Date.now();
      laatst = Date.now();
      kapot = false;
      if (kijk !== null && kijk >= stand.uur) kijk = null;
      teken();
      erbij(vorig);
    } catch {
      kapot = true;
    }
    net();
  }

  setInterval(() => { if (!document.hidden) haal(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - gevraagd > 30000) haal(); });

  // Terugkijken: met muis, vinger of pijltjestoetsen.
  let terug;
  const kies = (uur) => {
    const v = uur >= stand.uur ? null : Math.max(0, uur);
    if (v === kijk) return;
    kijk = v;
    teken();
  };
  const veeg = $('.veeg');
  const wijs = (e) => {
    clearTimeout(terug);
    const r = vel.getBoundingClientRect();
    kies(Math.floor(((e.clientX - r.left) / r.width) * 24));
  };
  veeg.addEventListener('pointerdown', wijs);
  veeg.addEventListener('pointermove', wijs);
  const los = (e) => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(terug);
    terug = setTimeout(() => kies(24), 3000);
  };
  veeg.addEventListener('pointerup', los);
  veeg.addEventListener('pointercancel', los);
  veeg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') kies(24); });
  schuif.addEventListener('input', () => kies(Number(schuif.value)));
  schuif.addEventListener('blur', () => kies(24));

  const pauze = $('.pauze');
  pauze.addEventListener('click', () => {
    const stil = toneel.classList.toggle('stil');
    const naam = stil ? 'Zet de beweging aan' : 'Zet de beweging stil';
    pauze.setAttribute('aria-label', naam);
    pauze.title = naam;
    pauze.querySelector('.speel').toggleAttribute('hidden', !stil);
    pauze.querySelector('.stop').toggleAttribute('hidden', stil);
  });

  net();
}

// Zachte stippen die rustig voorbij drijven, in de kleuren van wie er nu bezig is. Niet kloppend en niet golvend.
export function leven() {
  const c = document.querySelector('.doek');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const x = c.getContext('2d');
  const toneel = c.parentElement;
  let W = 0; let H = 0; let vorig = 0; let tijd = 0; let wissel = 0; let kleuren = [];
  const maat = () => {
    const d = Math.min(2, devicePixelRatio || 1);
    W = c.clientWidth; H = c.clientHeight;
    c.width = W * d; c.height = H * d;
    x.setTransform(d, 0, 0, d, 0, 0);
  };
  maat();
  new ResizeObserver(maat).observe(c);
  const vlek = {};
  const zacht = (k) => {
    if (vlek[k]) return vlek[k];
    const s = document.createElement('canvas');
    s.width = 128; s.height = 128;
    const g = s.getContext('2d');
    const v = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    v.addColorStop(0, k); v.addColorStop(0.55, k); v.addColorStop(1, k.replace('rgb(', 'rgba(').replace(')', ', 0)'));
    g.fillStyle = v; g.fillRect(0, 0, 128, 128);
    return (vlek[k] = s);
  };
  const wie = () => [...toneel.querySelectorAll('.nu-kol .dr')].map((d) => getComputedStyle(d).backgroundColor);
  const los = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const drijvers = Array.from({ length: 48 }, (_, i) => {
    const z = los(i + 1) ** 1.8;
    return { z, x: los(i + 50), y: los(i + 90), m: 3 + z * 30, v: 9 + z * 20, a: 0.42 - z * 0.27, d: 14 + los(i + 130) * 34, s: 0.1 + los(i + 170) * 0.16, f: los(i + 210) * 7, i };
  }).sort((a, b) => b.z - a.z);
  const stap = (nu) => {
    requestAnimationFrame(stap);
    const dt = Math.min(50, nu - (vorig || nu));
    vorig = nu;
    if (document.hidden || toneel.classList.contains('stil')) return;
    // Zonder verbinding drijft er niets: we weten niet wie er nu bezig is.
    if (toneel.classList.contains('geen')) { x.clearRect(0, 0, W, H); return; }
    tijd += dt / 1000;
    if (nu > wissel) { kleuren = wie(); wissel = nu + 1000; }
    x.clearRect(0, 0, W, H);
    if (!kleuren.length) return;
    const smal = W < 700;
    const aantal = Math.min(drijvers.length, (smal ? 8 : 16) + kleuren.length * (smal ? 1 : 2));
    const s = dt / 2500;
    for (const b of drijvers) {
      b.aan = Math.max(0, Math.min(1, (b.aan || 0) + (b.i < aantal ? s : -s)));
      if (!b.aan) continue;
      const ruim = W + 160;
      const m = b.m * (smal ? 0.6 : 1);
      const weg = b.x * ruim + b.v * tijd;
      const ronde = Math.floor(weg / ruim);
      if (b.ronde !== ronde) { b.ronde = ronde; b.k = kleuren[(b.i + ronde) % kleuren.length]; }
      x.globalAlpha = b.a * b.aan;
      x.drawImage(zacht(b.k), (weg % ruim) - 80 - m, b.y * H + Math.sin(tijd * b.s + b.f) * b.d - m, m * 2, m * 2);
    }
    x.globalAlpha = 1;
  };
  requestAnimationFrame(stap);
}
