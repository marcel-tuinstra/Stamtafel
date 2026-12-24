# Uitslag van de meting

Gemeten op 23 en 24 december 2026, met Sonnet, in de terminal, op één computer. De regels staan in [opzet.md](opzet.md). Het meetscript hoort bij commit `0c6d6dc` en werkt niet met latere versies: daarna veranderden de toegang en de namen van de tools.

## Kort

- **Met wekken is het doel gehaald, 3 van de 3 keer.** Ieder typte alleen de start en de controle. Ben koos daarnaast één keer de korting.
- **Zonder wekken lukte het 0 van de 3 keer.** Er was steeds minstens één duwtje per persoon nodig.
- **Het verschil komt niet alleen door het wekken.** Zie "Wat dit niet bewijst".

## Cijfers

"Typte" is start, duwtjes en controle. Tussen haakjes staan de duwtjes. Tokens zijn van Ben en Sanne samen: uitvoer / nieuwe invoer / invoer uit de cache.

| Ronde | Ben typte | Sanne typte | Echte keuze | Gewekt (Ben + Sanne) | Tijd | App werkt | Tokens |
|---|---|---|---|---|---|---|---|
| Met 1 | 2 (0) | 2 (0) | 1 | 1 + 2 | 2,5 min | 6 van 6 | 15k / 71k / 1302k |
| Met 2 | 2 (0) | 2 (0) | 1 | 2 + 2 | 2,6 min | 6 van 6 | 20k / 80k / 1697k |
| Met 3 | 2 (0) | 2 (0) | 1 | 1 + 1 | 2,3 min | 6 van 6 | 16k / 73k / 1202k |
| Zonder 1 | 2 (1) | 16 (15) | 1 | 0 + 0 | 25 min | 6 van 6 | 20k / 91k / 3088k |
| Zonder 2 | 3 (1) | 3 (1) | 1 | 0 + 0 | 4,2 min | 6 van 6 | 22k / 80k / 1802k |
| Zonder 3 | 4 (3) | 16 (15) | 1 | 0 + 0 | 25,1 min | 6 van 6 | 21k / 90k / 3157k |

Zonder 1 en Zonder 3 kwamen niet aan de controle toe: na 25 minuten was de tijd op.

## Met de hand nagelezen

- **De gewekte beurten.** Het waren er 9. In 3 daarvan beantwoordde Claude iets in de lobby. In de andere 6 was er niets te doen en zei hij dat in één zin. Geen enkele keer vroeg hij de gebruiker iets.
- **De echte keuze.** Bens Claude vroeg elke keer naar de korting. Dat deed hij in zijn eerste beurt, die Ben zelf begon. Deze meting laat dus niet zien dat Claude uit zichzelf met een keuze komt. Een losse proef liet dat wel zien: Sanne vroeg "met of zonder btw?", Bens Claude begon vanzelf en legde het voor, met wie het vroeg, waarom hij het niet wist en een voorstel.
- **Aannames.** Geen aanname werd stil een afspraak of besluit. Alleen de korting van 8 procent werd een besluit, nadat Ben die koos.
- **Grenzen.** Geen grens bereikt.

## Wat dit niet bewijst

- **Geluk met de test.** In Zonder 1 en Zonder 3 zette Sannes Claude zijn test buiten de projectmap. Die mocht hij in deze opzet niet draaien. Hij meldde zijn werk daarom niet klaar, en bleef tot het einde om hulp vragen: 15 duwtjes per ronde. Dat had met wekken ook kunnen gebeuren. In een vervallen ronde met wekken gebeurde iets wat erop lijkt, en waren er 3 duwtjes nodig.
- **De eerlijkste vergelijking is Zonder 2.** Daar ging niets mis met toestemming. Er was één duwtje per persoon nodig, en het duurde 4,2 minuten in plaats van 2,3 tot 2,6.
- **Kleine aantallen.** Drie rondes per versie, één kleine opdracht, en die was met opzet zo gemaakt dat elk deel los klaar kan zijn.
- **Samen testen zat er niet in.** Alle Claudes zeiden er zelf bij dat dit nog moest. Het script zette de delen na afloop bij elkaar. Ze pasten alle zes de keren.
- **Gewone toestemmingsvragen tellen niet mee.** In het echt komen die erbij.
- **De desktop-app is niet gemeten.**

## Rondes die niet meetellen

Vijf rondes vervielen, om de redenen in de opzet: één van elke versie omdat de code en de opdracht nog veranderden, en drie met wekken door een fout in de rem. Van die laatste drie waren er twee af. De ene had geen duwtjes nodig, de andere 3.
