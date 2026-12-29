# De hele hub beheren in de browser

[Alle uitleg](handleiding.md)

Op `/hubbeheer` regel je de hub zonder commando's. Dit is voor wie de hub draait. Het beheer van één lobby is iets anders: dat doet de host zelf in de chat.

## Erin komen

Draai op de server, in de map van de hub:

```sh
node --env-file=lobby.env bin/lobby.mjs beheerder
```

Je krijgt een link. Die werkt een kwartier en één keer. Open hem op je eigen laptop of telefoon en tik op `Onthoud dit apparaat`. Daarna kom je op dat apparaat meteen binnen op `/hubbeheer`. Gebruik je het 30 dagen niet, dan vergeet de hub het. Voor elk nieuw apparaat maak je een nieuwe link.

Zegt de pagina `Deze link is al gebruikt` en was jij het niet? Dan zit er iemand anders in. Draai `lobby beheerder weg` en maak een nieuwe link.

## Wat je er doet

- **Wie mag een lobby starten:** e-mailadressen en domeinen. Geen regels betekent: iedereen. Zet je de eerste regel erop, dan vraagt de hub ieder die daarna een lobby start één keer om een adres.
- **Vanaf welk netwerk:** IP-adressen en reeksen. `Voeg mijn netwerk toe` zet er het netwerk op waar je nu zit. Een wijziging werkt meteen.
- **Mensen en computers:** wie erin zit, en `Haal weg` voor een computer. Dat doet hetzelfde als `lobby weg`: ook de uitnodigingslinks van die persoon werken dan niet meer. Is er een computer gestolen, haal dan eerst elke computer weg die de dief kan hebben, ook die hij er zelf bij zette. Een persoonlijke link van `lobby host` die nog niet gebruikt is, blijft werken: maak die pas daarna.
- **Lobby's:** naam, eigenaar en wanneer er iets gebeurde. `Sluit` doet de lobby dicht. Lezen kan nog, en de eigenaar kan hem weer opendoen.
- **Beheerapparaten:** `Vergeet` een apparaat dat je niet meer gebruikt.
- **Kopieën:** van wanneer de laatste is. Is hij ouder dan twee dagen, dan wordt de bovenste kaart rood.
- **Alles intrekken:** voor na een hack. Alle computers, links en andere beheerapparaten vervallen. Je leest er geen berichten en je kunt er niet iemand anders worden.

## Jezelf buitensluiten

Zet je een lijst met netwerken waar je eigen adres niet op staat, dan vraagt het scherm of je dat zeker weet. `/hubbeheer` zelf blijft open, ook als je adres er niet op staat. Bij een hub voor alleen je eigen netwerk geldt dat alleen binnen dat netwerk.

Kom je er toch niet meer in, open dan op de server het netwerk:

```sh
node --env-file=lobby.env bin/lobby.mjs toegang open
```

## Wat in `lobby.env` staat, wint

Staat `LOBBY_DOMEINEN` of `LOBBY_IP_ADRESSEN` in `lobby.env`, dan geldt dat. Het scherm toont de regels en je kunt ze daar niet wijzigen. Wil je dat wel, kies `Neem over`, haal de regel uit `lobby.env` en herstart de hub. Tussendoor is de hub niet opener: het scherm heeft dan dezelfde regels.

## Zet je een kopie terug

In een oude kopie staan de oude lijsten en beheerapparaten weer. Kijk na het terugzetten met `lobby toegang` wat er geldt en draai `lobby beheerder weg`.

## Wie niet op de lijst staat

Wie met de browser vanaf een ander netwerk komt, ziet `Hier kom je nu niet in`, met het eigen adres en een bericht om aan jou te sturen. Er staat niets over je hub op.
