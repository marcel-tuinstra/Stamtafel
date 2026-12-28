// Het skelet van elk scherm van de hub: gedeelde stijl, de kop met het tafel-icoon, de kleuren van het merk, een strenge
// CSP en een gedeeld kopieerscript. Er komt niets van buiten; de letter komt van /letter.woff2 van de hub zelf.
//
// Zo gebruik je het:
//   const { koppen, html } = maakScherm({ titel, merk, inhoud, css, script });
//     titel    tekst voor in het tabblad (wordt ge-escaped)
//     merk     { naam, kleur }, kleur als #rrggbb; alles wat niet klopt wordt de standaard
//     inhoud   HTML onder de kop. Wat niet van de hub zelf komt, gaat eerst door veilig().
//     css      eigen stijl, komt na de gedeelde. Geen style-attributen in de HTML: die blokkeert de CSP.
//              Kleuren en maten die per keer verschillen: zet ze hier, of in JavaScript via element.style.
//     script   eigen JavaScript, loopt in een eigen blok na het gedeelde. Het gedeelde geeft je
//              kopieer(tekst) -> Promise<true|false>, ook zonder clipboard-API en binnen een open <dialog>.
//              Aanroepen van fetch mogen alleen naar de hub zelf (connect-src 'self').
//     rechts   HTML rechts in de kop (bijvoorbeeld "open tot 15:05" en een knop)
//     kop      extra HTML in <head>, bijvoorbeeld een meta robots
//
// Zonder toneel krijg je de indeling van het beheer: een donkere band bovenaan, daaronder een kolom (max 1200px)
// met de kop en daarna je inhoud. Met toneel (HTML) komt er een donker vlak met de kop en dat toneel erin, en
// daaronder `inhoud` die er deels overheen schuift (de openbare pagina's). lichten: 'altijd' | 'eenmaal' | false,
// doek: true zet een <canvas class="doek"> achter het toneel.
//
// Gedeelde klassen: .knop (wit) en .knop.vol (merkkleur), .kaart (wit, rond) en .sr (alleen voor schermlezers).
// Kleuren als variabelen: --toneel --gloed --gloed2 --vlak --blad1 --blad2 --kant --knop --knopop --tint --gloedring.
import { createHash } from 'node:crypto';

export const veilig = (waarde) => String(waarde).replace(/[&<>"']/g, (teken) => `&#${teken.charCodeAt(0)};`);

export function merkVan(merk) {
  const naam = typeof merk?.naam === 'string' && merk.naam.trim() ? merk.naam : 'Stamtafel';
  const kleur = /^#[0-9a-f]{6}$/i.test(merk?.kleur ?? '') ? merk.kleur : '#12343B';
  return { naam, kleur };
}

// Een lichtvlek schuift over de cijfers en de tekst. Feller dan die van de standaardkleur, en die zijn niet meer te lezen.
const LICHTST = 0.12;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const helder = (kanalen) => kanalen.map((k) => (k / 255 <= 0.04045 ? k / 255 / 12.92 : ((k / 255 + 0.055) / 1.055) ** 2.4))
  .reduce((som, k, i) => som + k * [0.2126, 0.7152, 0.0722][i], 0);

// Zoals color-mix in srgb, en daarna zo nodig donkerder.
function vlek(kleur, procent, ander) {
  const b = rgb(ander);
  let kanalen = rgb(kleur).map((k, i) => (k * procent + b[i] * (100 - procent)) / 100);
  while (helder(kanalen) > LICHTST) kanalen = kanalen.map((k) => k * 0.95);
  return `#${kanalen.map((k) => Math.round(k).toString(16).padStart(2, '0')).join('')}`;
}

// Uit de ene merkkleur komt het hele palet. Op een lichte kleur (zoals geel) past geen witte tekst: dan is het toneel
// donkergrijs en de tekst op de knop donker.
export function kleuren(kleur) {
  const n = parseInt(kleur.slice(1), 16);
  const zwart = ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150;
  const meng = (c, p, d) => `color-mix(in srgb,${c} ${p}%,${d})`;
  return {
    zwart,
    toneel: zwart ? '#121416' : meng(kleur, 72, '#02080A'),
    gloed: zwart ? '#33363A' : vlek(kleur, 82, '#5FD0C4'),
    gloed2: zwart ? vlek(kleur, 18, '#121416') : vlek(kleur, 66, '#3ED9A6'),
    vlak: zwart ? '#17181A' : meng(kleur, 86, '#FFFFFF'),
    blad1: zwart ? kleur : meng(kleur, 45, '#B9EDE4'),
    blad2: zwart ? meng(kleur, 70, '#6B4E00') : meng(kleur, 80, '#5FB5AB'),
    kant: zwart ? meng(kleur, 45, '#2A1F00') : meng(kleur, 60, '#000000'),
    knop: kleur,
    knopop: zwart ? '#17181A' : '#FFFFFF',
    tint: meng(kleur, zwart ? 30 : 13, '#FFFFFF'),
    gloedring: meng(kleur, 28, '#FFFFFF'),
  };
}

// Drie mensen aan een tafel. De tafel heeft de merkkleur als achtergrond.
export function icoon(maat = 44, vlak = 'class="ic-vlak"') {
  return `<svg aria-hidden="true" width="${maat}" height="${maat}" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" ${vlak}/><path d="M4.4 37v-2.8a8.1 7.6 0 0 1 16.1 0v2.8z" fill="#FF8F5E"/><circle cx="12.5" cy="19" r="5.1" fill="#FF8F5E"/><path d="M43.4 37v-2.8a8.1 7.6 0 0 1 16.1 0v2.8z" fill="#3ED9A6"/><circle cx="51.5" cy="19" r="5.1" fill="#3ED9A6"/><path d="M22.6 36.9v-3.3a9.4 8.8 0 0 1 18.7 0v3.3z" fill="#fff"/><circle cx="32" cy="16" r="5.9" fill="#fff"/><rect x="3.5" y="36" width="57" height="9" ${vlak}/><rect x="5" y="38" width="54" height="6" rx="3" fill="#fff"/><rect x="29" y="43" width="6" height="10" fill="#fff"/><rect x="21" y="51.5" width="22" height="4.5" rx="2.25" fill="#fff"/></svg>`;
}

// De noodletter heeft dezelfde maten als Rethink Sans, zodat er niets verschuift als die binnenkomt.
const BASIS = `
@font-face{font-family:'Rethink Sans';src:url(/letter.woff2) format('woff2');font-weight:400 800;font-display:swap}
@font-face{font-family:'Stam Nood';src:local('Arial'),local('ArialMT');font-weight:400 500;size-adjust:103%;ascent-override:96%;descent-override:30%;line-gap-override:0%}
@font-face{font-family:'Stam Nood';src:local('Arial Bold'),local('Arial-BoldMT');font-weight:600 800;size-adjust:95%;ascent-override:104%;descent-override:33%;line-gap-override:0%}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--tint);color:#17181A;font-family:'Rethink Sans','Stam Nood',system-ui,-apple-system,"Segoe UI",sans-serif}
a{color:#17181A}a:hover{color:#55585E}
button,input,select,textarea{font:inherit}
button{color:inherit;cursor:pointer;text-align:left}
[hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
:focus-visible{outline:3px solid #FFFFFF;outline-offset:1px;box-shadow:0 0 0 7px #17181A}
.knop{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:46px;border:1px solid #8D949C;border-radius:10px;background:#FFFFFF;color:#17181A;padding:0 16px;font-size:16px;font-weight:680;text-align:center;text-decoration:none;transition:background-color .15s,border-color .15s,filter .15s,transform .1s,box-shadow .2s}
.knop:hover{filter:brightness(.94);color:#17181A}
.knop.vol{border-color:var(--knop);background:var(--knop);color:var(--knopop)}
.knop.vol:hover{filter:none;background-image:linear-gradient(#FFFFFF2E,#FFFFFF2E);color:var(--knopop)}
.knop:active{transform:scale(.97)}
.kaart{background:#FFFFFF;border-radius:20px;min-width:0}
.binnen{position:relative;max-width:1200px;margin:0 auto}
.kolom{display:flex;flex-direction:column;gap:18px}
.band{min-height:100vh;padding:24px 40px 32px;background:linear-gradient(var(--toneel) 0 176px,var(--tint) 176px)}
.toneel{position:relative;overflow:hidden;background:var(--toneel);color:#FFFFFF;padding:24px 40px 118px}
.toneel.kort{padding-bottom:60px}
.onder{position:relative;margin-top:-84px;padding:0 40px 32px}
.kop{display:flex;justify-content:space-between;align-items:center;gap:12px 24px;flex-wrap:wrap;min-height:46px;color:#FFFFFF}
.merk{display:flex;align-items:center;gap:12px;min-width:0}
.merk svg{flex:none;display:block}
.ic-vlak{fill:var(--vlak)}
.merknaam{font-size:23px;font-weight:780;letter-spacing:-.015em;overflow-wrap:anywhere}
.lichten{position:absolute;inset:0;pointer-events:none}
.licht{position:absolute;border-radius:50%;will-change:transform}
.l1{width:900px;height:900px;left:48%;top:-34%;background:radial-gradient(closest-side,var(--gloed2),transparent)}
.l2{width:1100px;height:1100px;left:-22%;top:-10%;background:radial-gradient(closest-side,var(--gloed),transparent)}
.js .altijd .l1,.eenmaal .l1{animation:zweef1 19s ease-in-out infinite alternate}
.js .altijd .l2,.eenmaal .l2{animation:zweef2 27s ease-in-out infinite alternate}
.eenmaal .licht{animation-duration:4.8s!important;animation-iteration-count:1!important;animation-fill-mode:both}
.stil .licht{animation-play-state:paused!important}
@keyframes zweef1{from{transform:translate(0,0) scale(1)}to{transform:translate(-420px,130px) scale(1.2)}}
@keyframes zweef2{from{transform:translate(0,120px) scale(.85)}to{transform:translate(460px,-90px) scale(1.1)}}
.doek{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
@media(max-width:900px){.band{padding:18px 16px 28px}.toneel{padding:18px 18px 112px}.onder{padding:0 14px 24px}.licht{scale:.6}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after,::backdrop{animation:none!important;transition:none!important}}
`;

// Het gedeelde script. Werkt de clipboard-API niet (http in een eigen netwerk), dan via een onzichtbaar tekstvak.
const GEDEELD = `document.documentElement.classList.add('js');
function kopieer(tekst) {
  function viaVeld() {
    var v = document.createElement('textarea'), bij = document.querySelector('dialog[open]') || document.body, f = document.activeElement, ok = false;
    v.value = tekst; v.className = 'sr'; v.readOnly = true; bij.append(v); v.select();
    try { ok = document.execCommand('copy'); } catch (e) {}
    v.remove(); if (f && f.focus) f.focus({ preventScroll: true });
    return ok;
  }
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(tekst).then(function () { return true; }, viaVeld);
  return Promise.resolve(viaVeld());
}`;

const sha = (tekst) => `'sha256-${createHash('sha256').update(tekst).digest('base64')}'`;

export function maakScherm({ titel, merk, inhoud = '', css = '', script = '', kop = '', rechts = '', toneel, toneelKlas = '', lichten = 'eenmaal', doek = false }) {
  const { naam, kleur } = merkVan(merk);
  const k = kleuren(kleur);
  const vars = `:root{--accent:${kleur};--toneel:${k.toneel};--gloed:${k.gloed};--gloed2:${k.gloed2};--vlak:${k.vlak};--blad1:${k.blad1};--blad2:${k.blad2};--kant:${k.kant};--knop:${k.knop};--knopop:${k.knopop};--tint:${k.tint};--gloedring:${k.gloedring}}`;
  const stijl = `${vars}${BASIS}${css}`;
  const code = `${GEDEELD}\n{\n${script}\n}`;
  // Een favicon kan geen variabelen: hier de merkkleur zelf.
  const favicon = icoon(64, `fill="${k.zwart ? '#17181A' : kleur}"`).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  const merkHtml = `<span class="merk">${icoon()}<span class="merknaam">${veilig(naam)}</span></span>`;
  const kopregel = `<header class="kop">${merkHtml}${rechts}</header>`;
  const lagen = `${lichten ? '<div aria-hidden="true" class="lichten"><span class="licht l1"></span><span class="licht l2"></span></div>' : ''}${doek ? '<canvas aria-hidden="true" class="doek"></canvas>' : ''}`;
  const lijf = toneel === undefined
    ? `<main class="band ${lichten ? lichten : ''}"><div class="binnen kolom">${kopregel}${inhoud}</div></main>`
    : `<main><section class="toneel ${lichten || ''} ${toneelKlas}">${lagen}<div class="binnen">${kopregel}${toneel}</div></section>${inhoud && `<div class="onder"><div class="binnen kolom">${inhoud}</div></div>`}</main>`;

  const csp = `default-src 'none'; style-src ${sha(stijl)}; script-src ${sha(code)}; connect-src 'self'; font-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;
  const html = `<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="${kleur}">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(favicon)}">${kop}
<title>${veilig(titel)}</title>
<style>${stijl}</style>
</head>
<body>
${lijf}
<script>${code}</script>
</body>
</html>
`;
  return { koppen: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': csp }, html };
}
