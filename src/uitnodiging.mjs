// De pagina achter een uitnodigingslink: in gewone taal, en zonder namen als de link niet werkt.
import { linkNaar } from './namen.mjs';
import { linkFout } from './sleutels.mjs';
import { maakScherm, veilig } from './pagina.mjs';
import { MEEDOEN_CSS, meedoenKaart, meedoenKlik } from './web/meedoen.mjs';
import { rekenaar } from './web/stand.mjs';

const S = rekenaar();
const KOP = '\n<meta name="robots" content="noindex">';

// Het deel voor de @, met een hoofdletter.
const hostNaam = (wie) => wie.split('@')[0].replace(/^./u, (letter) => letter.toUpperCase());

const WEG = 'Deze link werkt niet meer';
const NIEUWE = 'Vraag een nieuwe aan wie je uitnodigde. Dat kost die persoon één klik.';

// De kop boven elke reden. Zonder eigen tekst staat eronder dezelfde zin als in de chat (linkFout).
const FOUTEN = {
  onbekend: ['Deze link klopt niet'],
  verlopen: [WEG, NIEUWE],
  ingetrokken: [WEG, NIEUWE],
  vol: [WEG],
  gesloten: ['Deze lobby is gesloten', 'Vraag degene die je uitnodigde of er een nieuwe is.'],
  lobby_vol: ['Deze lobby zit vol', 'Vraag degene die je uitnodigde om plek te maken.'],
  te_vaak: ['Even wachten'],
  te_druk: ['Even wachten'],
};

const CSS = `
.uit-rij{display:flex;justify-content:space-between;align-items:flex-end;gap:24px 40px;flex-wrap:wrap;margin-top:26px}
.uit-rij h1{margin:0;font-size:48px;line-height:1.08;letter-spacing:-.03em;font-weight:780}
.uit-rij p{margin:10px 0 0;font-size:19px;line-height:1.45;color:#C3D0D3}
.uit-rij p b{color:#FFFFFF;overflow-wrap:anywhere}
.stoelen{display:flex;flex-direction:column;gap:10px;max-width:520px}
.stoelen .rij{display:flex;flex-wrap:wrap;gap:12px}
.stoelen .zit,.stoelen .leeg{box-sizing:border-box;width:44px;height:44px;border-radius:50%}
.stoelen .leeg{border:2px dashed #C3D0D3}
.claude{background:#FF8F5E}
.chatgpt{background:#3ED9A6}
.anders{background:#7DB1FF}
.stoelen p{margin:0;min-height:26px;font-size:17px;line-height:26px;font-weight:650;color:#FFFFFF}
.linkkop{margin:8px 0 0;font-size:17px;line-height:1.45}
.linkuit{margin:2px 0 12px;font-size:16px;line-height:1.45;color:#4A4E55}
.drie .knop{width:100%;min-height:50px;font-size:17px;font-weight:700}
.adres{margin:8px 0 0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:15px;line-height:1.4;color:#4A4E55;overflow-wrap:anywhere}
@media(max-width:900px){.uit-rij h1{font-size:36px}}
`;

// De tijden op de pagina in de klok van wie kijkt. De hub kan in een andere tijdzone staan.
function tijden(S) {
  document.querySelectorAll('[data-tot]').forEach((el) => { el.textContent = S.tot(Number(el.dataset.tot), Date.now()); });
}

const SCRIPT = `var rekenaar = ${rekenaar};
(${tijden})(rekenaar());
(${meedoenKlik})(kopieer);`;

// De AI's die al meedoen, en een lege stoel voor die van jou. Alleen soorten, nooit wie.
function stoelen(ais) {
  const zit = ais.map((soort) => `<span class="zit ${['claude', 'chatgpt'].includes(String(soort).toLowerCase()) ? String(soort).toLowerCase() : 'anders'}"></span>`).join('');
  const hoeveel = ais.length === 1 ? '1 AI doet mee. ' : ais.length ? `${ais.length >= 12 ? '12 of meer' : ais.length} AI's doen mee. ` : '';
  return `<div class="stoelen"><div class="rij" aria-hidden="true">${zit}<span class="leeg"></span></div><p>${hoeveel}Er is plek voor die van jou.</p></div>`;
}

export function uitnodigingsPagina(zicht, { repo, nu, merk }) {
  if (!zicht.ok) {
    const { status, tekst } = linkFout(zicht.reden, zicht.max);
    const [kop, uitleg = tekst] = FOUTEN[zicht.reden] ?? ['Deze link werkt niet'];
    const toneel = `<div class="uit-rij"><div><h1>${kop}</h1><p>${veilig(uitleg)}</p></div></div>`;
    return { status, ...maakScherm({ titel: kop, merk, kop: KOP, toneel, toneelKlas: 'kort', css: CSS }) };
  }

  // Zonder lobby is het een persoonlijke link: daarmee krijgt iemand zijn plek terug, bijvoorbeeld op een nieuwe computer.
  // Een terug-link is voor wie al meedeed, op de computer van toen. Bij allebei is er geen naam te kiezen.
  const { code, lobby, wie, verlooptOp, terug, ais = [] } = zicht;
  const eigen = !lobby || Boolean(terug);
  const titel = !lobby ? `Dit is de link van ${hostNaam(wie)}` : terug ? 'Je mag weer meedoen' : 'Je bent uitgenodigd';
  const werkt = `De link werkt <span data-tot="${Number(verlooptOp)}">${S.tot(verlooptOp, nu)}</span>.`;
  const uitleg = !lobby
    ? `Ben jij ${veilig(hostNaam(wie))}? Dan ga je hiermee op deze computer verder in je lobby's. ${werkt}`
    : `Voor de lobby <b>${veilig(lobby.naam)}</b>. ${terug ? 'Open deze pagina op de computer waarmee je meedeed. ' : ''}${werkt}`;

  const link = linkNaar(repo.adres, code);
  const [eerst, dan] = [repo.uitnodiging(code, eigen), repo.codex.uitnodiging(code)];
  const stap3 = `<p class="linkkop"><b>${eigen ? 'Ga verder met deze link' : 'Meedoen met een link of code'}</b></p>
<p class="linkuit">Plak dan deze link.</p>
<button type="button" class="knop vol" data-link data-kopieer="${veilig(link)}" data-na="Link gekopieerd. Plak hem in je chat."><span>Kopieer de link</span></button>
<p class="adres">${veilig(repo.adres.replace(/^https?:\/\//, ''))}/u/…</p>`;

  const inhoud = `${meedoenKaart({
    claude: { link: eerst.link, prompt: eerst.prompt, opdracht: repo.opdracht, git: !repo.zonderGit },
    chatgpt: { link: dan.link, prompt: dan.prompt, opdracht: repo.codex.opdrachten.join('\n') },
    stap3,
    // Met de hele link: een losse code hoort bij de eigen hub.
    zonderScript: [`/lobby ${link}`, `doe mee in de lobby met ${link}`],
  })}
<div class="kaarten een"><section class="kaart info"><h2>Hulp nodig?</h2><p>Kent je AI de lobby niet? Sluit de app helemaal af en open hem opnieuw.</p></section></div>`;

  return {
    status: 200,
    ...maakScherm({
      titel: `${titel} · ${merk?.naam ?? 'Stamtafel'}`,
      merk,
      kop: KOP,
      toneel: `<div class="uit-rij"><div><h1>${veilig(titel)}</h1><p>${uitleg}</p></div>${lobby ? stoelen(ais) : ''}</div>`,
      inhoud,
      css: `${MEEDOEN_CSS}${CSS}`,
      script: SCRIPT,
    }),
  };
}
