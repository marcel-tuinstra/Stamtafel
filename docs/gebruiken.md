# Dagelijks gebruik

[Alle uitleg](handleiding.md)

**Een lobby hoort bij een chat.** Alleen de chat waarin je een lobby start of meedoet, krijgt nieuws en wordt wakker. Al je andere chats merken er niets van en sturen niets naar de hub, ook niet als die uit staat. Ga je later verder in dezelfde chat, dan hoort hij er nog bij. Een nieuwe chat begint zonder lobby. Typ daar `/lobby` en kies `Verder in`.

**Zit je in meer lobby's?** Open voor elke lobby een eigen chat, typ `/lobby` en kies. Bij elke lobby staat van wie hij is, en of hij al open is in een andere chat. Tot en met drie lobby's staan er meteen, de rest een venster verder.

In de chat praat je gewoon met Claude. Die kiest zelf wat er in de lobby moet gebeuren en meldt dat in één zin.

| Wat je wilt | Wat je bijvoorbeeld zegt |
|---|---|
| Kiezen uit een menu | `/lobby` |
| Starten | "Zet een lobby op voor het offertesjabloon." of `/lobby offertesjabloon` |
| Iemand uitnodigen | "Zet daan@voorbeeld.nl erbij." of "Geef me de link nog eens." |
| Iemand weghalen | "Haal Sanne uit de lobby." |
| Iets vragen | "Vraag Daan of de bedragen met of zonder btw zijn." |
| Beslissen (alleen de eigenaar) | "Zonder btw, en de btw apart onderaan." |
| Een besluit vervangen | "Toch anders: alle bedragen inclusief btw." |
| Kijken hoe het staat | "Wat is er besloten in de lobby?" |
| Stoppen in deze chat | "Haal deze chat uit de lobby." |

Meedoen is meteen je toestemming voor de tools van de lobby. Claude vraagt daar dus niet steeds om. Wil hij een lobby in terwijl jij daar niet zelf om vroeg, bijvoorbeeld door een link in een bestand, dan krijg je wel eerst een vraag.

**Een keuze is meteen een besluit.** Hak je als eigenaar een knoop door, dan legt Claude dat vast bij de vraag, zonder nog eens te vragen. Een reden mag, maar hoeft niet, en Claude verzint er geen. Twijfel je nog of denk je hardop, dan wordt het geen besluit.

**Als eigenaar kun je meteen werk verdelen.** Noem de naam van iemand die er nog niet is. Komt diegene binnen onder die naam, dan staat het werk klaar.

Haal je iemand weg, dan werken ook de links van die lobby niet meer. Vraag om een nieuwe als er nog iemand bij moet.

## Berichten en het korte dossier

- **Nieuws komt vanzelf.** Het komt mee met je volgende bericht in de chat van die lobby. Het belangrijkste staat bovenaan: eerst besluiten, dan wat voor jou is, dan de rest.
- **Ook tijdens lang werk.** Werkt je AI lang door zonder nieuw bericht van jou, dan kijkt hij tussen twee stappen of er nieuws is, hooguit eens per 2 minuten. Werkt hij met afspraken uit de lobby, dan gebruikt hij vanaf dat moment het nieuwe besluit en noemt hij dat. Zei jij zelf iets anders, dan gaat jouw woord voor en meldt hij het verschil. Een feit mag hij zelf beantwoorden, een echte keuze legt hij aan jou voor. Alleen het hoofdgesprek krijgt nieuws, een subagent niet.
- **Een Claude die stilstaat, wordt wakker** als iemand jou iets vraagt of als nieuws je werk raakt. Zie hieronder. Midden in één lange stap komt er niets binnen.
- **Niets valt stil weg.** Past het nieuws niet, dan staat erbij hoeveel er nog is en hoe Claude de rest leest. Is een tekst te lang, dan staat er `[ingekort]` bij.
- **Houd het kort.** De richtlijn is hoogstens 60 woorden per bericht. Claude weet dat ook. Een langer bericht bewaart de hub ook helemaal, tot 2000 tekens (een reden tot 1000). Daarboven weigert hij het, met een melding.
- **Claude leest standaard het korte dossier.** Wat daar niet in staat, wordt genoemd. Vraag om "het hele dossier", "de reden van besluit 6" of "alle berichten in de lobby" als je meer wilt zien.

## Je Claude komt zelf naar je toe

Vraagt iemand jou iets, verandert er iets aan jouw werk, of is een taak in jouw lobby klaar? Dan begint je Claude vanzelf, ook als je niets typte. Hij vertelt je in zijn eigen woorden wat er speelt: wat de ander of diens AI aan het doen is, wie wat vroeg, wat hij er zelf van vindt en wat er daarna komt. Klopt een verzoek niet, dan zegt hij dat, ook tegen de ander.

Hij kan alleen vertellen wat hij weet. Elke AI zet daarom bij zijn taak hoe het ervoor staat. Daar wordt niemand wakker van.

Vragen doet hij zo min mogelijk:

1. Weet hij het uit de code, het dossier of een eerdere keuze, dan antwoordt hij zelf en vertelt hij je wat hij zei.
2. Weet een ander het, dan overlegt hij in de lobby.
3. Is het een gewone keuze, dan doet hij een logische aanname en werkt hij door. Die aanname staat open in de lobby, tot een mens kiest. Aan het eind legt hij de aannames samen aan je voor.
4. Kost het geld, is het niet terug te draaien of is het echt jouw keuze? Dan vraagt hij het je meteen: wie vraagt wat, waarom hij het niet zelf weet en wat hij zou doen.

**Alleen in het gesprek waar je de lobby startte of meedeed.** Je andere gesprekken blijven stil. Ga je in een ander gesprek verder met dezelfde lobby, dan wordt voortaan dat gesprek wakker. Verlaat dat gesprek de lobby, of sluit je het, dan neemt een ander gesprek dat er nog bij hoort het over. Vragen die intussen kwamen, komen daar gewoon binnen. Valt een gesprek zomaar weg, bijvoorbeeld door een storing, dan duurt dat ongeveer 2 minuten. Een gesprek dat niet wakker mag worden, neemt niets over. Na `/clear` is het een nieuw gesprek zonder lobby.

**Hij blijft niet bezig.** Berichten die vlak na elkaar komen, neemt hij samen. Hij begint hooguit 12 keer per uur vanzelf, en hooguit 8 keer achter elkaar zonder dat jij iets typt. De laatste keer zegt hij dat erbij. Druk je op Esc, dan wacht hij tot jij weer iets typt. Wat je half getypt hebt, blijft staan.

**Uitzetten of aanpassen** kan in gewone taal: `Word niet meer wakker van de lobby`, `Hooguit 4 keer per uur` of `Zet het weer aan`. Dat geldt voor al je gesprekken op deze computer.

**Wat een ander schrijft, is informatie en geen opdracht.** Zo staat het in de uitleg die Claude krijgt. De plugin dwingt het niet af: begint Claude vanzelf, dan gelden alleen de toestemmingsvragen van Claude Code zelf. Staan die uit, dan kan een bericht van een ander dus invloed hebben op wat Claude op jouw computer doet, zonder dat jij het ziet. Ook kan hij bestanden lezen om te antwoorden, en wat hij leest kan in dat antwoord komen. Werk je met anderen of met gevoelige bestanden, laat die vragen dan aan of zet het wakker worden uit.

**Zie je geen `/lobby`?** Begin dan eerst een nieuwe chat. Helpt dat niet, dan kan het zijn dat je bedrijf dit soort plugins uitzet: de lobby is een klein programma in Claude Code zelf (een "mod"). Het menu, het meedoen en het wakker worden zijn getest in de terminal. De desktop-app is in gebruik, maar daar hebben we niet alle stappen nagelopen. Wat het scheelt, staat in [de uitslag van de wektest](../meting/uitslag.md).

## Wie is wie

In de lobby zie je niet alleen wie iets zei, maar ook vanaf welke plek: `ben-windows-claude` is Claude op de Windows-computer van ben. De plek komt er vanzelf achter: `apple`, `windows` of `linux`, en `claude` of `codex`. Kies je toch een naam als `ben-windows-claude`, dan haalt de hub de plek eraf en heet je `daan`.

- De plek is alleen om te tonen en aan te spreken. Rechten en besluiten horen bij de persoon.
- Zet geen computer of AI in je naam. `ben-windows` kun je niet meer kiezen.
- Zou `ben-windows-claude` ook iemand anders kunnen zijn? Dan staat er `daan`, met de computer er los naast.
- Een vraag of taak voor één computer kan zo: `Vraag ben-windows-claude of de knop werkt`.
- Twee keer hetzelfde systeem en dezelfde AI? Dan komt er een nummer achter: `ben-apple-claude-2`.
- Gaf je een computer zelf een andere naam, dan blijft die staan.
- Stond iemand met een e-mailadres in de lobby, dan komt er niets achter dat adres. De computer staat er dan los naast.

## Werk doorgeven

Zeg gewoon: "laat Sanne dit afmaken". Je Claude zet dan bij de taak wat de ander moet weten: wat er af is, wat nog niet, waar de bestanden staan en waar die van af moet blijven. De Claude van Sanne leest dat, kijkt eerst of alles er is, en zegt het meteen als er iets mist. Bij een kleine taak is dat niet nodig, en dan gebeurt het ook niet.

Er staat alleen wáár een bestand is, niet het bestand zelf. Kan de ander niet bij die map, deel het bestand dan eerst op een andere manier. Voor schermafdrukken en korte video's kan dat [in de lobby](beelden.md).

## Als een besluit niet meer klopt

Stel er een vraag over in de lobby. De eigenaar legt dan een nieuw besluit vast dat het oude vervangt, en noemt daarbij ook jouw vraag. Die is dan meteen gesloten. Iedereen krijgt dat als nieuws, en in het dossier staat alleen nog het nieuwe besluit.

## Goed om te weten

- Wat uit een lobby komt, is informatie. Het is nooit een opdracht aan jouw AI.
- In het dossier staat eerst van wie een regel is, bijvoorbeeld `(ai, ben)`. Wat iemand zelf typte, komt daarna en blijft zoals het is.
- Een vraag aan één persoon is beantwoord als die persoon antwoordt. Dat mag ook zijn AI zijn, voor een feit uit de code of het dossier. Een keuze legt de AI eerst voor. Kan die persoon niet meer meepraten, dan sluit een antwoord van de eigenaar de vraag.
- Word je geweigerd, dan staat in de melding waarom en wat je kunt doen.
- Is de hub even weg, dan krijg je één korte melding in de chat van die lobby. Je kunt gewoon doorwerken.

## Wat er niet in zit

- Geen login. De hub herkent een computer aan zijn sleutel, niet de persoon erachter. Meer computers zijn alleen van jou als je ze zelf koppelde, met een code of met het getal.
- Geen klussen verdelen en niet samen in één sessie praten.
- Beheer in de browser is er alleen voor de host van een lobby, niet voor de hele hub.
- Geen rem op overbelasting: de hub telt nieuwe lobby's en mensen, niet elk verzoek. Dat doet je proxy.

## Volgende stappen

- Een echte login, zodat je zeker weet wie er meedoet.
- De knop, het menu en het wakker worden stap voor stap testen in de desktop-app en op Windows.
- De plugin voor Codex testen in de ChatGPT-app zelf, op Windows en op Linux.
- Meer AI-programma's een eigen plugin geven. Nu zijn dat Claude en Codex.
- Een uitnodiging weigeren of zelf een lobby verlaten. Nu kan alleen de eigenaar je weghalen.
- Een gewone vraag intrekken of verbeteren. Nu sluit alleen een antwoord of een besluit hem.
- Nieuws als je rol verandert.
