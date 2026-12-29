// Wat er op de openbare pagina staat, uit de cijfers van /status.json. De hub rekent hiermee de eerste HTML uit en de
// pagina rekent er na elke keer ophalen hetzelfde mee. Daarom staat alles in deze ene functie: die gaat als tekst het
// script van de pagina in, dus hij mag niets van buiten gebruiken. De uitkomst is alleen getallen en vaste teksten.
export function rekenaar() {
  const SOORTEN = ['Claude', 'ChatGPT', 'Anders'];
  // Meer stippen dan dit boven elkaar worden te klein. Dan staat een stip voor meer AI's.
  const MEESTE_STIPPEN = 48;
  const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

  const heel = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.floor(Number(x)) : 0);
  const perSoort = (o) => ({ Claude: heel(o && o.Claude), ChatGPT: heel(o && o.ChatGPT), Anders: heel(o && o.Anders) });
  const som = (o) => SOORTEN.reduce((t, s) => t + o[s], 0);
  const getal = (n) => n.toLocaleString('nl-NL');
  const een = (n, enkel, meer) => (n === 1 ? enkel : meer);

  // Alleen de getallen die de pagina nodig heeft, en niets anders.
  function normaal(c) {
    const totaal = c.totaal || {};
    const uur = c.uur === undefined ? new Date().getHours() : Math.min(23, heel(c.uur));
    const actiefNu = perSoort(c.actiefNu);
    // Het huidige uur is precies wie er nu bezig is.
    const uren = Array.from({ length: 24 }, (_, i) => perSoort(i === uur ? actiefNu : i < uur && c.uren ? c.uren[i] : null));
    return {
      actiefNu,
      uren,
      uur,
      aisVandaag: heel(c.aisVandaag),
      drukste: { aantal: heel(c.drukste && c.drukste.aantal) },
      onlineSinds: heel(c.onlineSinds),
      totaal: {
        ais: heel(totaal.ais), urenSamen: heel(totaal.urenSamen), klussenKlaar: heel(totaal.klussenKlaar),
        foutGeweerd: heel(totaal.foutGeweerd), lobbys: heel(totaal.lobbys),
      },
    };
  }

  // kijk: het uur waar de bezoeker naar terugkijkt, of null voor nu. c is al door normaal gegaan.
  function model(c, kijk) {
    const uur = c.uur;
    const gekozen = kijk === null ? uur : kijk;
    const hoogste = Math.max(...c.uren.map(som));
    const perStip = hoogste > MEESTE_STIPPEN ? Math.ceil(hoogste / MEESTE_STIPPEN) : 1;
    const stippen = c.uren.map((u) => SOORTEN.flatMap((s) => Array(Math.ceil(u[s] / perStip)).fill(s.toLowerCase())));
    const top = Math.max(6, ...stippen.map((s) => s.length));
    const n = som(c.actiefNu);

    let groot = n;
    let regels = [een(n, 'AI werkt', "AI's werken"), een(n, 'nu', 'nu samen')];
    if (kijk !== null) {
      groot = som(c.uren[kijk]);
      regels = [een(groot, 'AI bezig', "AI's samen"), `om ${kijk} uur`];
    } else if (!n && c.aisVandaag) {
      groot = c.aisVandaag;
      regels = [een(groot, 'AI deed', "AI's deden"), 'vandaag mee'];
    } else if (!n) {
      groot = null;
      regels = ['De tafel staat klaar'];
    }

    // Een AI alleen is nog geen druk moment.
    const druk = Math.max(c.drukste.aantal, n);
    const record = druk < 2 ? { tekst: '', hoog: false }
      : n >= druk ? { tekst: 'Drukste moment van vandaag', hoog: true }
        : { tekst: `Drukste moment vandaag: ${druk} samen`, hoog: false };

    const kolommen = stippen.map((s, i) => ({
      stippen: s,
      leeg: !s.length && i <= uur,
      nu: i === uur,
      gekozen: i === gekozen,
      afstand: i < uur ? Math.min(7, uur - i) : 0,
      as: i === uur ? 'nu' : i === kijk || (i % 3 === 0 && Math.abs(i - uur) > 2 && (kijk === null || Math.abs(i - kijk) > 2)) ? String(i) : '',
      later: i > uur,
    }));

    const metAnders = c.uren.some((u) => u.Anders > 0);
    const soorten = SOORTEN.filter((s) => s !== 'Anders' || metAnders);
    const wie = soorten.filter((s) => c.uren[gekozen][s]).map((s) => `${c.uren[gekozen][s]} ${s}`).join(', ');

    const t = c.totaal;
    const cijfers = [
      [t.ais, een(t.ais, 'AI deed al mee', "AI's deden al mee")],
      [t.urenSamen, 'uur samengewerkt'],
      [t.klussenKlaar, een(t.klussenKlaar, 'klus klaar', 'klussen klaar')],
      [t.foutGeweerd, een(t.foutGeweerd, 'foute sleutel geweerd', 'foute sleutels geweerd')],
      [t.lobbys, een(t.lobbys, 'lobby gestart', "lobby's gestart")],
    ].filter(([aantal]) => aantal > 0).slice(0, 4).map(([aantal, naam]) => ({ getal: getal(aantal), naam }));

    return {
      uur, kijk, groot, regels, record, kolommen, top, rij: Math.ceil(top / 2), cijfers,
      uitleg: soorten.map((s) => ({ soort: s, aantal: c.uren[gekozen][s] })),
      stipUitleg: perStip > 1 ? `Elke stip staat voor zo'n ${perStip} AI's die dat uur iets deden.` : 'Elke stip is een AI in een lobby die dat uur iets deed.',
      zin: `${kijk === null ? 'Nu' : `${kijk} uur`}: ${wie || 'niemand actief'}`,
      tabel: { soorten, rijen: c.uren.slice(0, uur + 1).map((u, i) => [i === uur ? 'nu' : `${i} uur`, ...soorten.map((s) => u[s])]) },
    };
  }

  function online(sinds, nu) {
    if (!sinds) return '';
    const minuten = Math.floor(Math.max(0, nu - sinds) / 60000);
    if (minuten < 1) return 'net gestart';
    const uren = Math.floor(minuten / 60);
    const dagen = Math.floor(uren / 24);
    const hoelang = dagen ? `${dagen} ${een(dagen, 'dag', 'dagen')}` : uren ? `${uren} uur` : `${minuten} ${een(minuten, 'minuut', 'minuten')}`;
    return `al ${hoelang} zonder storing`;
  }

  const tijd = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  // "tot morgen 14:20", in de tijd van wie kijkt.
  function tot(ms, nu) {
    const dag = (x) => new Date(x).setHours(0, 0, 0, 0);
    const verschil = Math.round((dag(ms) - dag(nu)) / 86400000);
    const welke = ['vandaag', 'morgen', 'overmorgen'][verschil] || `${new Date(ms).getDate()} ${MAANDEN[new Date(ms).getMonth()]}`;
    return `tot ${welke} ${tijd(ms)}`;
  }

  const kolomHtml = (k) => (k.leeg ? '<span class="stipje"></span>' : k.stippen.map((s) => `<span class="dr ${s}"></span>`).join(''));
  const kolomKlas = (k) => `kol${k.nu ? ' nu-kol' : ''}${k.gekozen ? ' gekozen' : ''}${k.leeg ? ' leeg' : ''}${k.afstand ? ` d${k.afstand}` : ''}`;
  const asKlas = (k) => `as${k.gekozen ? ' gekozen' : ''}${k.later ? ' later' : ''}${k.nu ? ' dik' : ''}`;
  const uitlegHtml = (m) => m.uitleg.map((u) => `<li><i aria-hidden="true" class="${u.soort.toLowerCase()}"></i>${u.aantal} ${u.soort}</li>`).join('');
  const cijfersHtml = (m) => m.cijfers.map((c) => `<div><dt>${c.naam}</dt><dd>${c.getal}</dd></div>`).join('');
  const tabelHtml = (m) => `<thead><tr><th scope="col">Uur</th>${m.tabel.soorten.map((s) => `<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${
    m.tabel.rijen.map(([naam, ...aantallen]) => `<tr><th scope="row">${naam}</th>${aantallen.map((n) => `<td>${n}</td>`).join('')}</tr>`).join('')}</tbody>`;

  return { normaal, model, online, tijd, tot, kolomHtml, kolomKlas, asKlas, uitlegHtml, cijfersHtml, tabelHtml };
}
