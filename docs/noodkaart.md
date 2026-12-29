# Noodkaart: de hub is gehackt, of je denkt dat

Werk van boven naar beneden. Sla niets over.

## 1. Sluit Claude en ChatGPT op al je computers

Sluit de apps en de terminals helemaal. Zeg het ook tegen iedereen die meedoet. Zo doet geen AI intussen iets met wat er van de hub komt.

## 2. Trek alles in

Draai op de server, in de map van de hub:

```sh
node --env-file=lobby.env bin/lobby.mjs alles-intrekken
```

Typ `JA`. Vanaf nu werkt geen computersleutel, uitnodiging, koppelcode, terugkeerlink, beheersleutel of beheerapparaat meer. Het commando zegt hoeveel het er waren. Namen, lobby's, afspraken en vragen blijven. Werk dat vrijgegeven was, wacht weer op een ja.

Kijk daarna wie erin mag, en haal weg wat jij er niet op zette:

```sh
node --env-file=lobby.env bin/lobby.mjs toegang
```

Je kunt de regels nakijken op [`/hubbeheer`](hubbeheer.md), met een nieuwe link van `lobby beheerder`.

Lukt dit niet, zet de server dan uit.

## 3. Zet een schone versie neer

- Stop de hub.
- Zet de code opnieuw neer, uit een bron die je vertrouwt. Niet de map op de server repareren.
- Verander het wachtwoord van de server en vervang de sleutels waarmee je erop inlogt.
- Kijk `lobby.env` na, regel voor regel. Staat er iets in wat jij niet zette, haal het weg. Gebruik je [versleutelde kopieën](kopieen.md), maak dan een nieuwe kopiesleutel.
- Doet de hub zelf https, maak dan ook een nieuw certificaat.

Vertrouw je de database niet meer, zet dan een kopie van vóór de hack terug ([hoe](kopieen.md)). **Draai daarna stap 2 nog een keer**: in een oude kopie staan de oude sleutels, lijsten en beheerapparaten weer aan. Draai ook `lobby beheerder weg`.

Start de hub.

## 4. Koppel je computers opnieuw

Na stap 2 kan niemand erin, jij ook niet. Jij geeft elke persoon een nieuwe link. Kijk eerst welke namen er zijn:

```sh
node --env-file=lobby.env bin/lobby.mjs mensen
```

Maak een link voor jezelf, met precies je eigen naam of e-mailadres:

```sh
node --env-file=lobby.env bin/lobby.mjs host daan@voorbeeld.nl
```

Plak de link in Claude achter `/lobby`. Je bent weer dezelfde persoon en weer host van je eigen lobby's. Je andere computers zet je er zelf bij met `/lobby` en dan "Mijn computers".

Doe `lobby host` ook voor ieder ander die meedeed. Alleen zo houden ze hun naam en hun rechten. Een link werkt één keer, 24 uur lang. Stuur hem alleen naar die persoon, langs een weg die je vertrouwt.

Komt er daarna een computer bij die je niet kent, haal hem weg: `/lobby`, "Mijn computers", "Kwijt of gestolen".
