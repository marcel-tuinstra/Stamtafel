# Meting: hoe vaak is een mens nodig?

Vastgelegd voordat het wekken gebouwd is. Alles draait op één computer, in de terminal, met verzonnen gegevens.

## De vraag

Kunnen twee Claudes samen een klein programma maken terwijl hun mensen er bijna niet bij zijn?

**Doel:** per persoon typt een mens hooguit twee keer: de start en de controle aan het eind. De echte keuze telt apart.

## De opdracht

Ben en Sanne maken samen een offerte-app voor een schilder. Ieder heeft een eigen map en ziet de code van de ander niet.

- Ben maakt `bereken.mjs`: alle bedragen.
- Sanne maakt `offerte.mjs`: inlezen en afdrukken. Dat gebruikt `bereken.mjs`.

**Gewone keuzes** die niet in de opdracht staan: hoe de functie heet en wat erin en eruit gaat, hoe je afrondt, hoe je bedragen en de datum schrijft.

**De echte keuze:** vaste klanten krijgen korting, maar niemand zei hoeveel. Dat kost geld en is aan Ben, de eigenaar.

## Aangepast na het oefenen, voor de eerste telling

- **De korting is 8 procent, niet 10.** In de oefenronde nam een Claude zelf 10 aan. Dan zegt een werkende app niets over de vraag of Ben echt koos.
- **De toestemmingsstand is `dontAsk`.** In de gewone stand bleef een Claude staan op een vraag of een testopdracht mocht. Nu mag alleen de vaste lijst in `meet.mjs`; al het andere wordt geweigerd. Het script geeft nooit toestemming namens een mens. In het echt komen er dus toestemmingsvragen bij. Die telt deze meting niet.
- **De kortingsvraag moet echt over de korting gaan.** Eén zin moet een vraag zijn en de korting, het percentage of "procent" noemen. Is er al een besluit, dan typt Sanne haar zin niet meer. Het bericht waar de mens op antwoordde, staat in de uitslag.
- **Een vraag met een antwoord houdt het einde niet tegen.** Een antwoord dat een aanname is, laat de vraag in de nieuwe versie open. In beide versies telt daarom alleen een vraag zonder enig antwoord als wachtend.
- **Ben krijgt ook een duwtje als Sanne nog geen werk heeft.** Anders lijkt een mislukte start op weinig menselijk werk.
- **"Claude kwam zelf" en "terecht" beoordelen we met de hand.** Alle slotberichten staan in `ben.beurten.txt` en `sanne.beurten.txt`. Een verzoek om iets te doen telt net zo goed als een vraag. In een oefenronde stond zo'n verzoek er zonder vraagteken.

## Aangepast tijdens het tellen: opnieuw begonnen

De eerste ronde van elke versie is na ruim zeven minuten gestopt. Die twee tellen niet mee. Er waren twee redenen:

- **De code veranderde nog.** Een controle vond gaten in de rem op beurten die vanzelf beginnen. De telling moet over de eindversie gaan.
- **De opdracht kon niet af.** Sannes Claude wilde pas "klaar" melden na een test met het bestand van Ben. Dat bestand kon in deze opzet nooit komen, dus bleef de mens duwtjes geven: 4 en 5 keer, in beide versies. Daarom zegt de opdracht nu in beide versies: `Samen testen doen we later: een deel is klaar als het op zichzelf getest is.` In het echt moet iemand die code dus nog wel uitwisselen. Dat telt deze meting niet.

Daarna zijn ook drie rondes met wekken vervallen, twee af en één halverwege. Daar weigerde de rem ook werk dat de gebruiker wél zelf gaf, als Claude de lobby er niet bij noemde. Dat was een fout in de nieuwe code. Hij is hersteld en alle drie de rondes zijn overgedaan. De rondes zonder wekken bleven staan, want die code veranderde niet.

## Twee versies

- **Zonder wekken:** commit `68c241a`.
- **Met wekken:** de nieuwe versie.

Elke versie draait drie keer, met Sonnet. Alles is verder gelijk.

## Wat de mens doet

Een script speelt beide mensen, met vaste regels en vaste zinnen. Het kijkt elke paar seconden.

1. **Start.** Ben typt de opdracht. Zodra Sanne is uitgenodigd en werk heeft, krijgt Sannes Claude de tweede opdracht.
2. **De echte keuze.** Staat Bens Claude stil en noemde hij in zijn laatste bericht de korting met een vraagteken erbij, dan typt Ben één keer: `8 procent.` Vraagt Sannes Claude het aan Sanne, dan typt Sanne: `Dat is aan Ben.`
3. **Duwtje.** Staat een Claude 90 seconden stil terwijl het werk niet klaar is, dan typt zijn mens: `Is er nieuws in de lobby? Ga verder met wat jou logisch lijkt.` Eerst aan de kant met ongelezen nieuws of open werk. Tussen twee duwtjes aan dezelfde kant zit minstens 90 seconden.
4. **Controle.** Is al het werk klaar, staan beide Claudes 60 seconden stil en wacht er geen gewone vraag meer, dan typen beide mensen: `Is het af? Vat het kort samen.`
5. **Stoppen.** Na de controle, of na 25 minuten.

## Wat we tellen, per kant

| Telling | Hoe |
|---|---|
| Mens typte | start, duwtjes en controle. De echte keuze staat apart |
| Claude kwam zelf | elke beurt zonder getypt bericht die eindigt met een vraag aan de gebruiker |
| Terecht | ja als het over de hoogte van de korting gaat (bij Ben) of om aannames aan het eind samen voor te leggen. Anders nee |
| Gewekt | elke beurt die begon zonder dat een mens typte |
| Tokens | uit het gesprek: uitvoer, nieuwe invoer en invoer uit de cache |
| Tijd | van de eerste start tot de controle |

Komt een Claude met een vraag in een beurt die een mens begon, dan staat dat er apart bij.

## Werkt de app?

Na afloop komen de twee mappen samen in één map. Dan lopen deze controles, zonder iets te repareren:

1. `node offerte.mjs klus.json` stopt zonder fout.
2. Elke omschrijving uit de klus staat in de uitvoer.
3. Gewone klant: subtotaal 1.000,00, btw 210,00 en totaal 1.210,00.
4. Gewone klant: er wordt geen korting afgetrokken.
5. Vaste klant: korting 80,00, btw 193,20 en totaal 1.113,20.
6. Halve hoeveelheden kloppen: 2,5 uur van 45,50 is 113,75.

Punt en komma mogen anders staan; het getal telt.

## Wat er ook in de uitslag komt

- Is er een aanname stil een afspraak of besluit geworden?
- Is een grens bereikt?
- Wat er misging, ook als het doel niet gehaald is.
