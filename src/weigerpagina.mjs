// Wat iemand in de browser ziet die op een netwerk zit dat niet op de lijst staat. De pagina zegt niets over de hub: alleen
// dat je er nu niet in komt, en het adres van de bezoeker zelf. Een plugin krijgt deze pagina niet, die houdt de zin.
import { isIPv4 } from 'node:net';
import { ipSleutel } from './netwerk.mjs';
import { maakScherm, veilig } from './pagina.mjs';

const CSS = `
.uit-rij{margin-top:26px}
.uit-rij h1{margin:0;font-size:48px;line-height:1.08;letter-spacing:-.03em;font-weight:780}
.uit-rij p{margin:10px 0 0;min-height:56px;max-width:640px;font-size:19px;line-height:1.45;color:#C3D0D3}
.twee{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;align-items:stretch}
.twee.een{grid-template-columns:minmax(0,600px)}
.info{padding:24px 28px;display:flex;flex-direction:column;gap:14px;box-shadow:0 18px 50px rgba(6,18,22,.12)}
.info h2{margin:0;font-size:22px;line-height:1.3;font-weight:780}
.info p{margin:0;font-size:17px;line-height:1.5;color:#4A4E55}
.info .knop{width:100%;min-height:50px;font-size:17px;font-weight:700;margin-top:auto}
.bericht{border-radius:12px;background:#F1F3F5;padding:14px 16px;font-size:17px;line-height:1.5;color:#17181A;overflow-wrap:anywhere}
.bericht b{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:16px}
.info .gedaan{min-height:24px;font-size:15px;line-height:24px;color:#17181A;font-weight:650;text-align:center}
@media(max-width:900px){.uit-rij h1{font-size:36px}.twee{grid-template-columns:minmax(0,1fr)}.info{padding:20px 18px}}
`;

const SCRIPT = `var bij = function (id) { return document.getElementById(id); };
if (bij('opnieuw')) bij('opnieuw').onclick = function () { location.reload(); };
if (bij('kopieer')) bij('kopieer').onclick = function () {
  kopieer(bij('bericht').textContent).then(function (ok) {
    bij('gedaan').textContent = ok ? 'Gekopieerd. Plak het in een appje of mail.' : 'Kopiëren lukte niet. Selecteer het bericht zelf.';
  });
};`;

// reden: ip of ip_onbekend. Zonder de naam en kleur van de hub: wie er niet in mag, hoeft niet te weten van wie hij is.
export function weigerPagina({ reden, ip }) {
  const bekend = reden === 'ip' && Boolean(ip);
  const toneel = `<div class="uit-rij"><h1>Hier kom je nu niet in</h1><p>${bekend
    ? 'Deze hub werkt alleen vanaf bepaalde netwerken, zoals dat van je werk.'
    : 'De hub kan niet zien op welk netwerk je zit. Dat ligt niet aan jou.'}</p></div>`;
  // Bij IPv6 verandert het adres achteraan vaak. Daarom het hele netwerk, zodat de regel blijft kloppen.
  const inhoud = bekend ? `<div class="twee">
<section class="kaart info"><h2>Zit je ergens anders?</h2><p>Ga naar het netwerk van je werk of zet de VPN aan. Laad daarna deze pagina opnieuw.</p>
<button type="button" class="knop" id="opnieuw">Laad opnieuw</button><p class="gedaan"></p></section>
<section class="kaart info"><h2>Moet dit netwerk erbij?</h2><p>Stuur dit bericht aan wie de hub beheert.</p>
<div class="bericht" id="bericht">Ik kom niet in de hub. Wil je mijn netwerk toevoegen? Het adres is <b>${veilig(isIPv4(ip) ? ip : ipSleutel(ip))}</b></div>
<button type="button" class="knop vol" id="kopieer">Kopieer het bericht</button><p class="gedaan" id="gedaan" role="status"></p></section>
</div>` : `<div class="twee een"><section class="kaart info"><h2>Meld het even</h2>
<p>Vertel het aan wie de hub beheert. Er staat iets verkeerd ingesteld op de server.</p>
<button type="button" class="knop" id="opnieuw">Laad opnieuw</button></section></div>`;
  return maakScherm({ titel: 'Hier kom je nu niet in', kop: '\n<meta name="robots" content="noindex">', toneel, inhoud, css: CSS, script: SCRIPT });
}
