// De pagina achter een uitnodigingslink: in gewone taal, zonder scripts, en zonder namen als de link niet werkt.
import { urenOver } from './namen.mjs';
import { linkFout } from './sleutels.mjs';
import { maakPagina, veilig } from './status.mjs';

const KOP = '\n<meta name="robots" content="noindex">';

// Het deel voor de @, met een hoofdletter.
const hostNaam = (wie) => wie.split('@')[0].replace(/^./u, (letter) => letter.toUpperCase());

export function uitnodigingsPagina(zicht, { repo, nu }) {
  if (!zicht.ok) {
    const { status, tekst } = linkFout(zicht.reden, zicht.max);
    return { status, ...maakPagina('Deze link werkt niet', `<h1>Deze link werkt niet</h1>\n<p>${veilig(tekst)}</p>`, KOP) };
  }
  // Zonder lobby is het een persoonlijke link: daarmee krijgt iemand zijn plek terug, bijvoorbeeld op een nieuwe computer.
  const { code, lobby, door, wie, verlooptOp } = zicht;
  const titel = lobby ? `${hostNaam(door)} nodigt je uit` : `Dit is de link van ${hostNaam(wie)}`;
  const onder = lobby ? `Het gaat over: ${lobby.naam}` : `Ben jij ${hostNaam(wie)}? Dan ga je hiermee op deze computer verder in je lobby's.`;
  const { prompt, link } = repo.uitnodiging(code);

  return {
    status: 200,
    ...maakPagina(titel, `<h1>${veilig(titel)}</h1>
<p>${veilig(onder)}</p>
<p>In een lobby werken jullie samen, ieder met zijn eigen Claude. Jij praat gewoon met jouw Claude. Die houdt bij wat jullie afspreken.</p>
<a class="btn" href="${veilig(link)}">${lobby ? 'Meedoen in Claude' : 'Openen in Claude'}</a>
<ol>
<li>Claude opent met een ingevuld bericht. Druk op Enter.</li>
<li>Vraagt Claude of hij iets mag uitvoeren? Dat is het installeren van de lobby. Sta het toe.</li>
<li>${lobby ? 'Kies je naam. Klaar.' : 'Klaar. Typ /lobby om verder te gaan.'}</li>
</ol>
<section>
<h2>Nog geen Claude-app?</h2>
<p>Haal hem op <a href="https://claude.com/download">claude.com/download</a>, log in en klik daarna weer op de knop.</p>
</section>
<section>
<h2>Heb je de lobby al in Claude?</h2>
<p>Typ /lobby en plak daarachter deze code:</p>
<pre tabindex="0">${veilig(code)}</pre>
</section>
<section>
<h2>Doet de knop niets?</h2>
<p>Zit je op je telefoon? Open deze link dan op je computer.</p>
<p>Zit je al op je computer? Open de Claude-app, kies Code en plak dit bericht in een nieuwe chat. Het is voor Claude bedoeld, dus je hoeft het niet te begrijpen:</p>
<pre tabindex="0">${veilig(prompt)}</pre>
</section>
<section>
<p class="klein">Deze link werkt nog ${urenOver(verlooptOp - nu)}.</p>
</section>`, KOP),
  };
}
