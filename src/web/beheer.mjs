// Wat er in de lijst en in de bovenste kaart van het beheerscherm staat, uit de stand van /beheer/stand. Zonder pagina,
// zodat het te testen is. Gaat als tekst het script van de pagina in (zoals stand.mjs): niets van buiten gebruiken.
export function beheerRekenaar(tijd) {
  const DAG = 24 * 60 * 60 * 1000;
  const SYSTEMEN = ['apple', 'windows', 'linux'];
  const SYSTEEMNAMEN = ['Mac', 'Windows', 'Linux'];
  const SOORTEN = ['Claude', 'ChatGPT', 'Anders'];

  const dagVan = (ms) => new Date(ms).setHours(0, 0, 0, 0);
  function datum(ms) {
    const dagen = Math.round((dagVan(Date.now()) - dagVan(ms)) / DAG);
    return dagen === 0 ? 'vandaag' : dagen === 1 ? 'gisteren' : new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' });
  }
  const vandaag = (ms) => dagVan(ms) === dagVan(Date.now());

  const zitErin = (m) => !m.host && (m.plek === 'binnen' || m.plek === 'uitgenodigd');

  // Meer computers onder hetzelfde adres: het adres maar één keer, met de computers erachter.
  function namenVan(m) {
    const voor = `${m.wie} (`;
    const namen = [...new Set(m.ais.map((a) => a.naam))];
    const computers = namen.filter((n) => n.startsWith(voor)).map((n) => n.slice(voor.length, -1));
    const rest = namen.filter((n) => !n.startsWith(voor) && !(computers.length && n === m.wie));
    return [...(computers.length ? [`${voor}${computers.join(', ')})`] : []), ...rest].join(', ');
  }

  // Waar een AI van de host onder valt: het soort computer, of anders de naam van de computer zelf.
  function regelVan(a) {
    const rang = a.eigen ? -1 : SYSTEMEN.indexOf(/^(apple|windows|linux)-(?:claude|codex)(?:-\d+)?$/.exec(a.computer)?.[1]);
    return rang < 0 ? { rang: SYSTEMEN.length, naam: a.computer } : { rang, naam: SYSTEEMNAMEN[rang] };
  }

  function standVan(m, a, verbroken, gezienOp) {
    if (m.plek === 'wacht op terug') return 'nog niet terug';
    if (m.plek !== 'binnen') return 'weg';
    if (a.stand === 'actief') return verbroken ? `werkte om ${tijd(gezienOp)}` : 'werkt nu';
    if (a.stand === 'wacht') return a.sinds ? `chat staat open, laatst bezig ${vandaag(a.sinds) ? '' : `${datum(a.sinds)} `}om ${tijd(a.sinds)}` : 'chat staat open';
    return a.sinds ? `weg sinds ${vandaag(a.sinds) ? tijd(a.sinds) : datum(a.sinds)}` : 'weg';
  }

  // De AI's van één mens: bij de host een regel per soort computer, bij een ander alles op één regel. De volgorde is vast
  // (Mac, Windows, Linux, eigen namen; daarbinnen Claude, ChatGPT, andere) en hangt nooit aan de stand.
  // aan: werkt nu, met een stip. Zonder verbinding weten we dat niet.
  function regels(m, { verbroken = false, gezienOp = 0 } = {}) {
    const opNaam = (x, y) => x.localeCompare(y, 'nl', { numeric: true });
    const uit = [];
    const geteld = new Map();
    for (const { a, regel } of m.ais.map((a) => ({ a, regel: m.host ? regelVan(a) : { rang: 0, naam: '' } }))
      .sort((x, y) => x.regel.rang - y.regel.rang || opNaam(x.regel.naam, y.regel.naam)
        || SOORTEN.indexOf(x.a.soort) - SOORTEN.indexOf(y.a.soort) || opNaam(x.a.computer, y.a.computer))) {
      let laatste = uit.at(-1);
      if (!laatste || laatste.rang !== regel.rang || laatste.naam !== regel.naam) uit.push(laatste = { ...regel, ais: [] });
      const soort = `${regel.rang} ${regel.naam} ${a.soort}`;
      geteld.set(soort, (geteld.get(soort) ?? 0) + 1);
      laatste.ais.push({
        sleutel: `${m.wie}|${a.kenmerk}`, naam: a.naam, soort: a.soort,
        label: geteld.get(soort) > 1 ? `${a.soort} ${geteld.get(soort)}` : a.soort,
        aan: !verbroken && m.plek === 'binnen' && a.stand === 'actief',
        stand: standVan(m, a, verbroken, gezienOp),
      });
    }
    return uit;
  }

  const werkenNu = (mensen) => mensen.flatMap((m) => regels(m)).flatMap((r) => r.ais).filter((a) => a.aan).length;

  // Alleen de soorten computer kun je aantikken: daar kan de hub iets over zeggen.
  const isSysteem = (regel) => regel.rang < SYSTEMEN.length;

  // De regel onderaan na een tik op de naam van een soort computer.
  function kwijtTekst(regel) {
    const hoe = 'Typ op een andere computer /lobby en kies Mijn computers.';
    // Twee keer dezelfde AI: dat zijn meer computers, en die staan hier samen.
    if (new Set(regel.ais.map((a) => a.soort)).size < regel.ais.length) return `Dit zijn meer computers samen. Eén kwijt? ${hoe}`;
    return `${regel.naam} kwijt? ${regel.ais.length === 1 ? 'Dan stopt deze AI' : `Dan stoppen deze ${regel.ais.length} AI's`}. ${hoe}`;
  }

  // De bovenste kaart: wat het belangrijkst is om nu te weten. Alleen wat de hub echt weet. doe: wat een knop doet.
  function melding(s, { verbroken = false, gezienOp = 0, fout = '', weg = null, bekend = '', eruit = '' } = {}) {
    const open = s.lobby.status === 'open';
    // Niet rood: rood is voor een onbekende AI en voor de laatste bevestiging.
    if (fout) return { klas: 'rand', kop: 'Dat lukte niet', tekst: fout, knoppen: [{ t: 'Oké', soort: 'wit', doe: 'oke' }] };
    if (verbroken) return { klas: 'rand', kop: 'Geen verbinding.', tekst: `Dit is de stand van ${tijd(gezienOp)}.`, knoppen: [] };
    if (open && s.verdacht) {
      const { wie, ai } = s.verdacht;
      return {
        id: wie, klas: 'rood', kop: `Ken jij ${ai}?`, tekst: 'Deze AI kwam binnen nadat er foute sleutels waren geprobeerd.',
        knoppen: [{ t: 'Ja, die hoort erbij', soort: 'lijn', doe: 'ja' }, { t: 'Nee, haal eruit', soort: 'wit', doe: 'nee' }],
      };
    }
    // Ook bij een dichte lobby: die computer kan overal bij waar de host bij kan.
    const nieuw = s.nieuweComputer;
    if (nieuw) {
      return {
        id: nieuw.id, klas: 'rand', kop: `Nieuwe computer: ${nieuw.naam}`, tekst: `Sinds ${vandaag(nieuw.sinds) ? tijd(nieuw.sinds) : datum(nieuw.sinds)} op jouw naam. Niet van jou? Haal hem weg.`,
        knoppen: [{ t: 'Is van mij', soort: 'lijn', doe: 'mijn' }, { t: 'Haal weg', soort: 'rood', doe: 'haalWeg' }],
      };
    }
    if (eruit) return { klas: 'rand', kop: `${eruit} is eruit.`, tekst: 'Oude uitnodigingslinks werken niet meer.', knoppen: [] };
    if (open && weg && s.mensen.some((m) => m.wie === weg.wie && m.plek === 'eruit')) {
      const knoppen = [];
      let tekst = 'Oude uitnodigingslinks werken niet meer.';
      if (weg.verdacht) {
        tekst = s.uitnodiging ? 'Let op: de uitnodigingslink werkt nog. Daarmee kan die terugkomen.'
          : 'De uitnodigingslink werkt niet meer. Weet je niet hoe die binnenkwam? Start dan een nieuwe sessie.';
        if (s.uitnodiging) knoppen.push({ t: 'Trek de link in', soort: 'lijn', doe: 'trek' });
        knoppen.push({ t: 'Nieuwe sessie', soort: 'wit', doe: 'kies' });
      }
      return { id: weg.wie, klas: 'rand', kop: `${weg.naam} is eruit.`, tekst, knoppen };
    }
    if (bekend) return { klas: 'wit', kop: `${bekend} hoort erbij.`, tekst: 'We vragen het niet meer.', knoppen: [] };
    if (!open) return { klas: 'rand', kop: 'Deze lobby is dicht.', tekst: 'Lezen kan nog, praten niet. Je kunt hem weer openen.', knoppen: [] };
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
      return { klas: 'rand', kop: 'Deze lobby gaat bijna dicht.', tekst: `Er gebeurde al een tijd niets. Blijft het stil, dan sluit hij ${new Date(s.lobby.sluitOp).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}. Zegt iemand iets, dan blijft hij open.`, knoppen: [] };
    }
    const n = werkenNu(s.mensen);
    return { klas: 'wit', kop: n === 0 ? 'Niemand werkt nu.' : n === 1 ? '1 AI werkt nu.' : `${n} AI's werken nu.`, tekst: 'Verder niets bijzonders.', knoppen: [] };
  }

  return { datum, zitErin, namenVan, regels, isSysteem, kwijtTekst, melding };
}
