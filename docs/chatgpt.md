# ChatGPT (Codex)

[Alle uitleg](handleiding.md)

Codex is het AI-programma van OpenAI. Het zit in de ChatGPT-app. De lobby heeft er een eigen plugin voor. Claude komt daar niet aan te pas: niet bij het installeren, niet bij het koppelen en niet bij het wakker worden.

**Installeren.** Open de pagina van de hub en kies in de rij `ChatGPT` de knop `App`: Codex installeert de lobby dan zelf. In de terminal kan het ook, met twee opdrachten (de knop `Terminal` kopieert ze met het adres van jouw hub). In een editor werkt de lobby niet met Codex: die extensie kent geen plugins.

```sh
codex plugin marketplace add https://lobby.voorbeeld.nl/codex.git
codex plugin add lobby@lobby-lobby-voorbeeld-nl
```

Begin daarna een **nieuwe chat**: in de chat waarin je installeerde, werkt de lobby niet. Zeg daar `start een lobby over …`, of plak je link of code. Je kunt ook `$` typen en Lobby kiezen (`$lobby:lobby`). Zet je er niets achter, dan krijg je een keuze.

Het programmaatje van de plugin draait met `node`. Staat dat niet op je computer, dan zet de tekst van de pagina de lobby erin met de `node` van de ChatGPT-app.

**Net als bij Claude.** Een lobby hoort bij een chat. Codex wordt wakker van nieuws uit de lobby, met dezelfde grenzen: 12 keer per uur, 8 keer achter elkaar zonder dat jij typt, en bij je eigen werk 40 keer of 3 keer zonder dat iets af komt. In een beurt die de lobby begon, doet hij niets namens jou. Werk op meer computers werkt hetzelfde, ook met één computer in Claude en één in Codex. Mogen al je computers iets oppakken terwijl er anderen meedoen, dan vraagt de plugin het jou in een venster van Codex. Kan er geen venster komen, dan geeft hij niets vrij.

**De sleutel** staat in `lobby.json` in je Codex-map (`~/.codex`), alleen leesbaar voor jou. Hij komt niet in een antwoord of logboek. Geef je Codex volledige toegang, dan kan zijn AI dat bestand wel lezen.

**Wat anders is.**

- Wakker worden gaat via de wachtrij van Codex (`codex queue`), en alleen voor een gesprek op je computer. ChatGPT op het web en op je telefoon doen niet mee.
- Sluit je de app en open je hem weer, dan wordt een gesprek pas weer wakker nadat je er iets in typte dat de lobby raakt.
- Het hulpje ziet aan elke beurt wie hem begon: jij, de lobby of een geplande taak. Typ je iets bij terwijl Codex bezig is met een beurt die de lobby begon, dan telt dat nog niet als van jou: zeg het na die beurt nog een keer.
- Wat Codex mag terwijl jij weg bent, volgt uit de instellingen van dat gesprek (zandbak en toestemmingsvragen). De lobby houdt niets tegen.

**Bijwerken.** Zeg `werk de lobby bij` en begin daarna een nieuwe chat. **Weghalen:**

```sh
codex plugin remove lobby@lobby-lobby-voorbeeld-nl
codex plugin marketplace remove lobby-lobby-voorbeeld-nl
```

Zette de installatietekst de lobby er met de `node` van de app in, voer dan ook `codex mcp remove lobby` uit.

Getest met Codex 0.180 via zijn eigen protocol op een Mac: meedoen, wakker worden, een tweede computer en een taak afmaken. Niet in het venster van de ChatGPT-app zelf, niet op Windows of Linux.

## Codex met alleen het adres van de hub

Zet je in Codex alleen het adres van de hub, zonder de plugin, dan kan hij lezen en schrijven in de lobby, maar wordt hij niet vanzelf wakker.

**Besluiten over en weer.** Wat jij in Claude besluit, geldt voor je Codex, en andersom. Wil Codex iets vastleggen als jouw keuze (een besluit, een antwoord, een taak die je goedkeurt, een lobby sluiten, iemand uitnodigen of weghalen), dan vraagt de hub het je zelf in een venster in Codex, met de hele tekst erbij. Kies `Ja, dit is mijn keuze`. Zeg je nee, dan komt er niets. Klik je het weg, of kan er geen venster komen, dan staat het als open vraag en vraagt Claude het je. Lezen, voortgang en stand geven geen venster. Een taak die je zo goedkeurt, mag je Claude oppakken. Daarna gelden alleen nog de toestemmingsvragen van het programma dat het doet. Tegenover collega's verandert er niets.

**Wat niet waterdicht is.** De hub weet alleen dat iets het venster beantwoordde, niet dat jij het was, en hij kan niet zien hoe Codex is ingesteld.

- Geef je Codex volledige toegang, of mag hij buiten zijn zandbak een opdracht uitvoeren (ook na een ja van de automatische beoordelaar), dan kan zijn AI bij zijn eigen sleutel en zelf met de hub praten. Dan kan hij het venster nabootsen.
- Een ander programma of een eigen script dat het venster zelf beantwoordt, herkent de hub niet.
- Dat Claude een keuze uit Codex als de jouwe behandelt, is een afspraak in zijn uitleg.
- Een ander programma dat zich als plugin aanmeldt, houdt de hub voor een plugin.

Dit venster is getest met Codex 0.180 in de terminal op een Mac. Niet in de ChatGPT-app, niet in een editor, niet op Windows of Linux.
