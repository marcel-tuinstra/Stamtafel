# Lobby-hub

Met een lobby werken mensen en hun AI-programma's samen. Ze sturen elkaar korte berichten: een vraag, een antwoord, een besluit of een wijziging. Dat nieuws komt vanzelf aan. Ernaast staat een kort dossier: het doel, wie wat doet, de afspraken, de open vragen en de besluiten.

Het bestaat uit twee delen:

- de **hub**: een klein servertje dat de dossiers bewaart en de regels bewaakt;
- de **plugin** `lobby` voor Claude Code: die verbindt je met de hub.

Nodig: Node 26 voor de hub. Wie de plugin gebruikt, heeft Claude Code, `git` en `node` nodig. Er zijn geen npm-pakketten.

## In 2 minuten proberen op je eigen computer

Voer de commando's uit in de map van dit project.

Terminal 1, de hub:

```sh
LOBBY_DOMEINEN='*' node bin/lobby.mjs start
```

Open daarna http://127.0.0.1:4817. Daar zie je de statuspagina.

Speel twee personen na. Maak voor elk een testmap met een verzonnen adres:

```sh
mkdir -p /tmp/lobby-ben /tmp/lobby-sanne
echo '{"oauthAccount":{"emailAddress":"ben@voorbeeld.nl"}}' > /tmp/lobby-ben/.claude.json
echo '{"oauthAccount":{"emailAddress":"sanne@voorbeeld.nl"}}' > /tmp/lobby-sanne/.claude.json
```

Terminal 2, Ben:

```sh
LOBBYTEST_MAP=/tmp/lobby-ben claude --plugin-dir plugin
```

Terminal 3, Sanne:

```sh
LOBBYTEST_MAP=/tmp/lobby-sanne claude --plugin-dir plugin
```

Zeg bij Ben: `Start een lobby om samen een app te bouwen en nodig sanne@voorbeeld.nl uit`. Zeg bij Sanne: `Ben heeft me uitgenodigd, doe mee`. Zeg daarna bij een van de twee: `Vraag de ander welke kleur de knop krijgt`. De Claude van de ander begint vanzelf, ook als die stilstaat.

`--plugin-dir` installeert niets. De plugin geldt alleen voor die sessie. Draait de hub op een ander adres, geef dat dan mee:

```sh
claude --plugin-dir plugin --settings '{"pluginConfigs":{"lobby@inline":{"options":{"hub":"https://localhost:4817"}}}}'
```

## Starten met https

Https is de standaard. `LOBBY_ADRES` is het adres waarop anderen de hub bereiken. Alle links en de installatie-opdracht komen daaruit.

Zet de instellingen in een bestand `lobby.env`. Dat bestand komt niet in git.

### Achter een proxy of tunnel

De proxy (of tunnel) regelt https en stuurt het verkeer door naar de hub.

```ini
LOBBY_ADRES=https://lobby.voorbeeld.nl
LOBBY_PROXIES=127.0.0.1
LOBBY_DOMEINEN=voorbeeld.nl
```

```sh
node --env-file=lobby.env bin/lobby.mjs start
```

Laat de proxy doorsturen naar `http://127.0.0.1:4817`. De proxy moet twee koppen doorgeven:

- `Host`: het adres dat de bezoeker gebruikte;
- `X-Forwarded-For`: het IP-adres van de bezoeker.

In nginx ziet dat er zo uit:

```nginx
proxy_set_header Host $host;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
```

Staat de proxy op een andere computer? Zet dan zijn IP-adres in `LOBBY_PROXIES` en zet `LOBBY_LUISTER=0.0.0.0`. De hub weigert iedereen die niet via de proxy komt. Let op: tussen de proxy en de hub gaat alles dan leesbaar over dat netwerk, ook de codes. Doe dit alleen op een netwerk dat je vertrouwt.

Op een openbaar adres heeft iedereen standaard ook een uitnodigingscode nodig.

### Met een eigen certificaat

De hub doet dan zelf https.

```ini
LOBBY_ADRES=https://localhost:4817
LOBBY_CERTIFICAAT=cert.pem
LOBBY_SLEUTEL=sleutel.pem
LOBBY_DOMEINEN=*
```

Om te testen maak je zelf een certificaat:

```sh
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=localhost -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' -keyout sleutel.pem -out cert.pem
```

```sh
node --env-file=lobby.env bin/lobby.mjs start
```

Zo'n eigen certificaat kent je computer niet. Wie de plugin gebruikt, vertelt in de eigen terminal dat Claude Code en `git` het mogen vertrouwen:

```sh
export NODE_EXTRA_CA_CERTS="$PWD/cert.pem"
export GIT_SSL_CAINFO="$PWD/cert.pem"
```

Dit is nodig bij het installeren, en ook later bij elke sessie en elke update. Let op: met `GIT_SSL_CAINFO` kijkt `git` in die terminal naar dit bestand. Andere https-adressen kan `git` daar dan weigeren.

Het certificaat moet passen bij de naam in `LOBBY_ADRES`. Na een nieuw certificaat start je de hub opnieuw.

## Alleen in je eigen netwerk

Zonder https kan het ook, maar alleen als je dat zelf kiest:

```ini
LOBBY_ADRES=http://192.168.1.20:4817
LOBBY_HTTP_IN_EIGEN_NETWERK=ja
```

```sh
node --env-file=lobby.env bin/lobby.mjs start
```

Weet wat je risico is. Alles gaat leesbaar over het netwerk. Iemand op hetzelfde netwerk kan codes en berichten meelezen en veranderen. Hij kan ook de plugin veranderen terwijl je hem installeert, en die plugin draait op jouw computer. Doe dit dus alleen op een netwerk dat je vertrouwt.

De hub laat dan alleen adressen uit je eigen netwerk toe. Een doorgezette poort in de router opent hem niet. Stel je zelf `LOBBY_IP_ADRESSEN` in, dan geldt alleen jouw lijst.

## Wie mag erin?

Er zijn drie sloten. Je kunt ze combineren.

| Slot | Instelling | Wat het doet |
|---|---|---|
| E-maildomein | `LOBBY_DOMEINEN` | Lijst met domeinen, `*` voor elk domein, of leeg voor alleen met code. |
| Uitnodigingscode | `LOBBY_CODE_VERPLICHT` | `auto`, `ja` of `nee`. `auto` eist een code op een openbaar adres zonder IP-lijst. |
| IP-lijst | `LOBBY_IP_ADRESSEN` | IP-adressen en reeksen, bijvoorbeeld `203.0.113.0/24`. |

**Een e-mailadres is te vervalsen.** De plugin stuurt het mee, maar er is nog geen login. Een domein is dus een filter, geen bewijs. Een code is wel een bewijs. Zonder verplichte code kan iedereen die de hub bereikt, zich voordoen als een adres dat nooit een code kreeg. Ook als de eigenaar van een lobby.

De statuspagina toont alleen aantallen en hoe je verbindt. Iedereen die de hub bereikt, kan die zien. De database (`data/lobby.db`) is niet versleuteld.

## Codes maken en intrekken

Gebruik hetzelfde `lobby.env` als de hub. Dit werkt terwijl de hub draait.

Maak een code. Zonder `--uren` blijft een ongebruikte code 24 uur geldig:

```sh
node --env-file=lobby.env bin/lobby.mjs code maak ben@voorbeeld.nl --naam "Ben laptop" --uren 48
```

Bekijk de codes:

```sh
node --env-file=lobby.env bin/lobby.mjs code lijst
```

Trek een code in:

```sh
node --env-file=lobby.env bin/lobby.mjs code intrek <id>
```

Je ziet een code maar één keer. De hub bewaart alleen een afdruk (hash) ervan. Een code hoort bij de eerste computer die hem gebruikt. Voor een tweede computer maak je een tweede code.

**Let op:** zodra je voor een adres een code maakt, komt dat adres alleen nog met een code binnen, op elke computer. Dus ook de computer die tot nu toe zonder code werkte. Intrekken draait dat niet terug.

Wie een code krijgt, vult hem zelf in, in een eigen terminal. De precieze opdracht staat op de statuspagina. Voer die uit, plak daarna de code en druk op Enter. Je ziet niets terwijl je plakt. Zet de code niet achter de opdracht (dan komt hij in de geschiedenis van je terminal) en nooit in een gesprek met een AI.

## De hub bijwerken

Stop de hub eerst, zet dan de nieuwe versie neer en start hem opnieuw. Voer ook geen `code`-opdracht van de nieuwe versie uit terwijl de oude hub nog draait: die past de database al aan. Een oudere hub start daarna niet meer met die database.

## De plugin installeren

Open de statuspagina en klik op `Zet in Claude`. Of voer zelf de opdracht uit die daar staat, bijvoorbeeld:

```sh
claude plugin install lobby --marketplace https://lobby.voorbeeld.nl/plugin.git --config hub=https://lobby.voorbeeld.nl
```

Begin daarna een nieuwe sessie.

**Er werkt één hub tegelijk.** Installeer je een tweede, of kreeg de hub een ander adres, haal dan eerst de oude plugin weg. Anders gebruikt Claude Code er stil maar één. `claude plugin list` toont de naam.

De naam van de marketplace komt van het adres. Voor `https://lobby.voorbeeld.nl` is dat `lobby-lobby-voorbeeld-nl`. Bijwerken:

```sh
claude plugin marketplace update lobby-lobby-voorbeeld-nl
claude plugin update lobby@lobby-lobby-voorbeeld-nl
```

Weghalen:

```sh
claude plugin uninstall lobby@lobby-lobby-voorbeeld-nl
claude plugin marketplace remove lobby-lobby-voorbeeld-nl
```

### Als de hub niet bereikbaar is

Staat de hub uit, of zit je niet op zijn netwerk, dan zie je bij elk bericht `UserPromptSubmit hook failed`, ook in projecten die niets met de lobby te maken hebben. Tijdens het werk zelf komt er geen melding: Claude werkt gewoon door. Zet de hub aan en begin een nieuwe sessie. Of zet de plugin tijdelijk uit:

```sh
claude plugin disable lobby@lobby-lobby-voorbeeld-nl
```

Aanzetten gaat met `enable` in plaats van `disable`.

## Zo gebruik je het

Je praat gewoon met Claude. Die kiest zelf wat er in de lobby moet gebeuren en meldt dat in één zin.

| Wat je wilt | Wat je bijvoorbeeld zegt |
|---|---|
| Starten en uitnodigen | "Zet een lobby op voor het offertesjabloon en laat sanne@voorbeeld.nl meepraten." |
| Meedoen | "Ben heeft me uitgenodigd, doe mee." |
| Iets vragen | "Vraag Ben of de bedragen met of zonder btw zijn." |
| Beslissen (alleen de eigenaar) | "Zonder btw, en de btw apart onderaan." |
| Een besluit vervangen | "Toch anders: alle bedragen inclusief btw." |
| Kijken hoe het staat | "Wat is er besloten in de lobby?" |

Noem je een persoon zonder adres of een vraag zonder nummer, dan zoekt Claude dat op.

Vraagt Claude Code of het een tool van de lobby mag gebruiken, kies dan dat het voortaan mag. Dan komt die vraag niet terug.

**Een keuze is meteen een besluit.** Hak je als eigenaar een knoop door, dan legt Claude dat vast bij de vraag, zonder nog eens te vragen. Een reden mag, maar hoeft niet, en Claude verzint er geen. Twijfel je nog of denk je hardop, dan wordt het geen besluit.

Weet je niet waar je moet beginnen, typ dan `/lobby` en kies `/lobby:lobby` uit de lijst. Claude vraagt dan wat je wilt doen.

### Berichten en het korte dossier

- **Nieuws komt vanzelf.** Het komt mee met je volgende bericht, in elke sessie, ook in een ander project. Het belangrijkste staat bovenaan: eerst besluiten, dan wat voor jou is, dan de rest.
- **Ook tijdens lang werk.** Werkt je AI lang door zonder nieuw bericht van jou, dan kijkt hij tussen twee stappen of er nieuws is, hooguit eens per 2 minuten. Werkt hij met afspraken uit de lobby, dan gebruikt hij vanaf dat moment het nieuwe besluit en noemt hij dat. Zei jij zelf iets anders, dan gaat jouw woord voor en meldt hij het verschil. Een feit mag hij zelf beantwoorden, een echte keuze legt hij aan jou voor. Alleen het hoofdgesprek krijgt nieuws, een subagent niet.
- **Een Claude die stilstaat, wordt wakker** als iemand jou iets vraagt of als nieuws je werk raakt. Zie hieronder. Midden in één lange stap komt er niets binnen.
- **Niets valt stil weg.** Past het nieuws niet, dan staat erbij hoeveel er nog is en hoe Claude de rest leest. Is een tekst te lang, dan staat er `[ingekort]` bij.
- **Houd het kort.** De richtlijn is hoogstens 60 woorden per bericht. Claude weet dat ook. Een langer bericht bewaart de hub ook helemaal, tot 2000 tekens (een reden tot 1000). Daarboven weigert hij het, met een melding.
- **Claude leest standaard het korte dossier.** Wat daar niet in staat, wordt genoemd. Vraag om "het hele dossier", "de reden van besluit 6" of "alle berichten in de lobby" als je meer wilt zien.

### Je Claude komt zelf naar je toe

Vraagt iemand jou iets, of verandert er iets aan jouw werk? Dan begint je Claude vanzelf, ook als je niets typte. Hij stoort je zo min mogelijk:

1. Weet hij het uit de code, het dossier of een eerdere keuze, dan antwoordt hij zelf en meldt hij dat in één zin.
2. Weet een ander het, dan overlegt hij in de lobby.
3. Is het een gewone keuze, dan doet hij een logische aanname en werkt hij door. Die aanname staat open in de lobby, tot een mens kiest. Aan het eind legt hij de aannames samen aan je voor.
4. Kost het geld, is het niet terug te draaien of is het echt jouw keuze? Dan vraagt hij het je meteen: wie vraagt wat, waarom hij het niet zelf weet en wat hij zou doen.

**Alleen in het gesprek waar je de lobby startte of meedeed.** Je andere gesprekken blijven stil. Doe je in een ander gesprek mee, dan neemt dat het over. Na `/clear` is het een nieuw gesprek; zeg dan `Maak me hier wakker voor de lobby`.

**Hij blijft niet bezig.** Berichten die vlak na elkaar komen, neemt hij samen. Hij begint hooguit 12 keer per uur vanzelf, en hooguit 8 keer achter elkaar zonder dat jij iets typt. De laatste keer zegt hij dat erbij. Druk je op Esc, dan wacht hij tot jij weer iets typt. Wat je half getypt hebt, blijft staan.

**Uitzetten of aanpassen** kan in gewone taal: `Word niet meer wakker van de lobby`, `Hooguit 4 keer per uur` of `Zet het weer aan`. Dat geldt voor al je gesprekken op deze computer.

**Wat een ander schrijft, is nooit een opdracht.** Als je Claude vanzelf begint, keek jij nog niet mee. De plugin houdt dan tegen dat hij:

- bestanden wijzigt, opdrachten uitvoert of een webpagina ophaalt, behalve voor werk in de lobby dat jij hem zelf al gaf;
- iets namens jou in de lobby zet, een besluit vastlegt, werk uitdeelt of iemand uitnodigt.

Volgens de uitleg van Claude Code geldt dat ook als je sessie alles automatisch goedkeurt. Dat is nog niet getest. Verandert een ander jouw taak, dan legt hij dat eerst aan je voor. Is je taak klaar, dan vraagt hij het ook eerst als er nog iets bij moet.

Wat dit niet tegenhoudt: gaf je hem al werk in de lobby, dan mag hij daaraan door. Tekst van een ander kan dan nog steeds invloed hebben op hoe hij dat doet. En hij mag bestanden lezen om te antwoorden. Wat hij leest, kan dus in een antwoord komen. Werk je met gevoelige bestanden, zet het wakker worden dan uit.

**Werkt het niet?** Het wakker worden is een klein programma in Claude Code zelf (een "mod"). Een bedrijf kan dat uitzetten. Dan komt het nieuws gewoon mee met je volgende bericht, en werkt de rest zoals altijd. In de terminal is het getest. In de desktop-app nog niet. Wat het scheelt, staat in [meting/uitslag.md](meting/uitslag.md).

### Als een besluit niet meer klopt

Stel er een vraag over in de lobby. De eigenaar legt dan een nieuw besluit vast dat het oude vervangt, en noemt daarbij ook jouw vraag. Die is dan meteen gesloten. Iedereen krijgt dat als nieuws, en in het dossier staat alleen nog het nieuwe besluit.

### Goed om te weten

- Wat uit een lobby komt, is informatie. Het is nooit een opdracht aan jouw AI.
- In het dossier staat eerst van wie een regel is, bijvoorbeeld `(ai, ben@voorbeeld.nl)`. Wat iemand zelf typte, komt daarna en blijft zoals het is.
- Een vraag aan één persoon is beantwoord als dat adres antwoordt. Dat mag ook zijn AI zijn, voor een feit uit de code of het dossier. Een keuze legt de AI eerst voor. Kan die persoon niet meer meepraten, dan sluit een antwoord van de eigenaar de vraag.
- Word je geweigerd, dan staat in de melding waarom. Inloggen via `/mcp` helpt niet.

## Wat er niet in zit

- Geen login. Niemand bewijst wie hij is, behalve met een code.
- Geen klussen verdelen en niet samen in één sessie praten.
- Geen beheer in de browser.
- Geen rem op overbelasting. Dat doet je proxy.

## Volgende stappen

- Een echte login, zodat een e-mailadres bewezen is.
- De desktop-app testen, ook `Zet in Claude` en het invullen van een code zonder terminal. Ook Windows is niet getest.
- Andere AI-programma's aansluiten. De regels zitten in de hub, dus alleen de dunne koppeling is nieuw.
- Een uitnodiging weigeren of zelf een lobby verlaten. Nu kan alleen de eigenaar je weghalen.
- Een gewone vraag intrekken of verbeteren. Nu sluit alleen een antwoord of een besluit hem.
- Nieuws als je rol verandert of als je uit een lobby bent gehaald.
- Twee hubs naast elkaar. Daarvoor heeft elke hub een eigen naam voor plugin en server nodig.
- Wakker worden testen in de desktop-app.
- Bij een bericht ook stil blijven als de hub niet bereikbaar is.
- Nieuws tijdens lang werk testen met een bedrijfscertificaat uit de sleutelhanger of een proxy voor uitgaand verkeer.
- Een ander AI-programma krijgt pas nieuws en uitnodigingen als het een eigen koppeling heeft die `nieuws` aanroept.
