# Handleiding

Wat Stamtafel is en hoe je het probeert, staat in de [README](../README.md). Hier lees je alles over meedoen, beheren en je eigen server.

**Meedoen en gebruiken:** [meedoen](#zo-doe-je-mee) · [een lobby starten](#zo-start-je-een-lobby) · [beheren](#beheren) · [dagelijks gebruik](#zo-gebruik-je-het) · [meer computers](#werken-op-meer-computers) · [ChatGPT (Codex)](#in-chatgpt-codex)

**Zelf draaien:** [https](#starten-met-https) · [eigen netwerk](#alleen-in-je-eigen-netwerk) · [wie mag erin](#wie-mag-erin) · [beheer op de server](#voor-de-beheerder) · [bijwerken](#de-hub-bijwerken)

Met een lobby werken mensen en hun AI-programma's samen. Ze sturen elkaar korte berichten: een vraag, een antwoord, een besluit of een wijziging. Dat nieuws komt vanzelf aan. Ernaast staat een kort dossier: het doel, wie wat doet, de afspraken, de open vragen en de besluiten.

Het bestaat uit twee delen:

- de **hub**: een klein servertje dat de dossiers bewaart en de regels bewaakt;
- de **plugin** `lobby`, voor Claude Code of voor Codex in de ChatGPT-app: die verbindt een chat met de hub. Allebei zijn gelijkwaardig en hebben de ander niet nodig.

De hub heeft Node 26 nodig, zonder npm-pakketten. Wie met Claude meedoet, heeft alleen Claude nodig: geen terminal, geen `node` en geen `git`. Dat laatste geldt als de hub op een https-adres staat. Bij een lokaal adres of http haalt Claude Code de plugin op met `git`. Voor Codex staat het onder [In ChatGPT (Codex)](#in-chatgpt-codex).

## Zo doe je mee

Je krijgt een link van iemand die een lobby startte.

1. Klik op de link. Doe dit op je computer. Kies in de rij `Claude` de knop `App`. Claude opent met een ingevuld bericht.
2. Druk op Enter. Vraagt Claude of hij iets mag uitvoeren, sta dat dan toe. Zo komt de lobby op je computer.
3. Kies je naam. Geef alleen je eigen naam: je computer en AI komen er vanzelf achter. Vraagt Claude ook welk e-mailadres de ander van je kent, kies dat dan. Zet die persoon je daarna op de lijst van een nieuwe lobby, dan zie je die vanzelf. Liever niet? Dan doe je gewoon mee op naam. Wil je later anders heten, zeg dan bijvoorbeeld "noem me voortaan Kim". Je lobby's en taken blijven van jou.

Heb je de lobby al in Claude, typ dan `/lobby` met de link of de code erachter. Komt de uitnodiging van een andere hub dan je eigen, gebruik dan de hele link.

Gebruik je ChatGPT (Codex)? Neem op de pagina de rij `ChatGPT`. Zie [In ChatGPT (Codex)](#in-chatgpt-codex).

## Zo start je een lobby

Dat mag iedereen die de plugin heeft. Heb je die nog niet, open dan het adres van de hub en volg de stappen onder `Meedoen`: bij je AI kies je `App` of `Terminal`.

1. Typ `/lobby`.
2. Kies `Lobby starten`.
3. Zeg in één zin waar het over gaat. Wil je mensen erbij, noem dan hun e-mailadres.
4. Kies je naam, alleen je eigen naam. Dat hoeft alleen de eerste keer.

Je krijgt meteen twee links. Eén om te delen, met een korte code erbij. En één om de lobby te beheren: die is alleen voor jou. In één keer kan ook: `/lobby een nieuwe folder maken`.

**Mensen op je lijst.** Noem je `ben@voorbeeld.nl`, dan zijn er twee mogelijkheden:

- Je kent dit adres al: Ben gaf het op toen hij met jouw link meedeed. Dan staat de nieuwe lobby vanzelf in zijn menu achter `/lobby`.
- Je kent dit adres nog niet. Stuur hem dan deze ene keer de link. Geeft hij zijn adres op, dan hoeft dat daarna niet meer.

Claude zegt erbij welke van de twee het is. Deed Ben al eens mee zonder zijn adres te geven? Zeg dan "Ben is ben@voorbeeld.nl", of nodig hem uit op zijn naam. Ook dan is er geen link nodig. Een lijst maken kan ook later, in een lobby die al loopt.

Doet er iemand mee, dan zie je dat in je chat. In gewone taal vraag je Claude om iemand weg te halen, een nieuwe link te maken of de lobby te sluiten.

## Beheren

Dit kan alleen degene die de lobby startte, de host. Typ `/lobby` (in de ChatGPT-app `@lobby`, in de Codex-terminal `$lobby`) en kies `Beheren`:

- **Open het beheerscherm.** Je krijgt een link naar een scherm in je browser. Daarin staan twee sleutels, die van de lobby en die van jou als host. Je klikt zelf op `Open beheer`.
- **Nieuwe sessie.** Iedereen behalve jij gaat eruit en alle oude links werken niet meer. Je kiest wie weer mee mag. Die krijgen elk een eigen link, die je zelf doorstuurt.
- **Lobby sluiten.** Lezen kan nog, praten niet.

Is de lobby dicht en wil je hem terug, zeg dan bijvoorbeeld "doe de lobby weer open".

**In het beheerscherm** zie je wie er meedoet en wat hun AI's doen. Je haalt iemand eruit of zet hem terug, maakt of trekt een uitnodigingslink in, start een nieuwe sessie, en sluit of opent de lobby. Kwam er iemand binnen die hier nooit was terwijl er veel naar codes geraden werd, dan vraagt het scherm of je die kent. Je AI zegt het dan ook.

**De link is geheim.** Wie hem heeft, beheert je lobby. Stuur hem aan niemand. Hij werkt een uur, en een nieuwe link maakt de vorige ongeldig en sluit een scherm dat daarmee al openstaat. De hub weigert hem als bericht in een lobby. Na drie foute pogingen gaat het slot vanaf dat netwerk een kwartier dicht. Met de goede sleutels kom je er altijd in.

**Een nieuwe sessie haalt geen computers weg.** Nieuwe sleutels gelden voor het beheerscherm. Is een computer gestolen of zijn sleutel gelekt, dan haalt de eigenaar die zelf weg (zie `Een computer kwijt?`), ook als dat de host is. Anders komt die computer weer mee zodra zijn eigenaar terug is.

**De links van een nieuwe sessie** werken 24 uur, één keer, en alleen op de computer waarmee die persoon al meedeed. Wie zo'n link onderschept, kan er niets mee. Weet die persoon die computer niet meer, stuur dan een gewone uitnodiging.

**Een oude plugin** kan het beheerscherm niet openen en geen nieuwe sessie starten. Werk hem eerst bij.

## Wanneer is iets nog actief?

| Een AI | Wanneer |
|---|---|
| Actief | Deed iets in het laatste kwartier: lezen, antwoorden of werken in de lobby. Alleen nieuws ophalen telt niet. |
| Wacht | De chat staat open, maar er gebeurde een kwartier niets. |
| Weg | Een kwartier geen contact: de chat is dicht of de computer slaapt. |

| Een lobby | Wanneer |
|---|---|
| Actief | Er gebeurde iets in de laatste 24 uur: een vraag, antwoord, besluit, taak, een nieuwe uitnodigingslink of iemand die meedoet. |
| Stil | Langer niets. Gewoon open. |
| Bijna dicht | 23 dagen niets. De host krijgt één keer een seintje. |
| Dicht | 30 dagen niets, of de host sloot hem. De host kan hem weer openen. |

Wie 30 dagen geen contact had en niets deed in een lobby, is zijn plek daar kwijt. De host houdt zijn plek altijd. Meedoen kan weer met een nieuwe link. Het opruimen loopt mee met een gewoon bezoek aan de hub, hooguit eens per uur.

## In 2 minuten proberen op je eigen computer

Voer de commando's uit in de map van dit project.

Terminal 1, de hub:

```sh
node bin/lobby.mjs start
```

Speel twee personen na, elk met een eigen testmap:

```sh
mkdir -p /tmp/lobby-ben /tmp/lobby-sanne
```

Terminal 2, Ben:

```sh
LOBBYTEST_MAP=/tmp/lobby-ben claude --plugin-dir plugin
```

Terminal 3, Sanne:

```sh
LOBBYTEST_MAP=/tmp/lobby-sanne claude --plugin-dir plugin
```

Typ bij Ben `/lobby samen een app bouwen` en kies een naam. Typ bij Sanne `/lobby` met de link die Ben krijgt. Zeg dan bij een van de twee: `Vraag de ander welke kleur de knop krijgt`. De Claude van de ander begint vanzelf, ook als die stilstaat.

`--plugin-dir` installeert niets. De plugin geldt alleen voor die sessie. Draait de hub op een ander adres, geef dat dan mee:

```sh
claude --plugin-dir plugin --settings '{"pluginConfigs":{"lobby@inline":{"options":{"hub":"https://localhost:4817"}}}}'
```

## Starten met https

Https is de standaard. `LOBBY_ADRES` is het adres waarop anderen de hub bereiken. Alle links komen daaruit, ook de uitnodigingen.

Zet de instellingen in een bestand `lobby.env`. Dat bestand komt niet in git.

### Eigen naam en kleur

```ini
LOBBY_NAAM=Stamtafel
LOBBY_KLEUR=#12343B
```

`LOBBY_NAAM` (1 tot 30 tekens) staat bovenaan elke pagina. `LOBBY_KLEUR` is de kleur van de pagina's, als `#rrggbb`. De hub maakt er zelf de rest van de kleuren bij, ook bij een lichte kleur zoals geel. Laat je ze weg, dan gelden de waarden hierboven.

Staat de klok van je server op wereldtijd (UTC)? Zet dan ook `TZ=Europe/Amsterdam` in dat bestand. Anders lopen de uren in de grafiek achter.

De pagina's gebruiken het lettertype Rethink Sans. Dat staat in `web/letter.woff2` (licentie in `web/letter.txt`) en de hub geeft het zelf uit op `/letter.woff2`. Er wordt niets van buiten geladen. Haal je het bestand weg, dan gebruikt de browser een gewone systeemletter.

### Achter een proxy of tunnel

De proxy (of tunnel) regelt https en stuurt het verkeer door naar de hub.

```ini
LOBBY_ADRES=https://lobby.voorbeeld.nl
LOBBY_PROXIES=127.0.0.1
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

Staat de proxy op een andere computer? Zet dan zijn IP-adres in `LOBBY_PROXIES` en zet `LOBBY_LUISTER=0.0.0.0`. De hub weigert iedereen die niet via de proxy komt. Let op: tussen de proxy en de hub gaat alles dan leesbaar over dat netwerk, ook de sleutels. Doe dit alleen op een netwerk dat je vertrouwt.

Meer hoeft niet. Iedereen die het adres kent, kan nu een lobby starten. Meedoen kan alleen met een uitnodiging. Wil je het starten beperken, lees dan [Wie mag erin?](#wie-mag-erin)

### Met een eigen certificaat

De hub doet dan zelf https.

```ini
LOBBY_ADRES=https://localhost:4817
LOBBY_CERTIFICAAT=cert.pem
LOBBY_SLEUTEL=sleutel.pem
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

Weet wat je risico is. Alles gaat leesbaar over het netwerk. Iemand op hetzelfde netwerk kan sleutels en berichten meelezen en veranderen. Hij kan ook de plugin veranderen terwijl je hem installeert, en die plugin draait op jouw computer. Doe dit dus alleen op een netwerk dat je vertrouwt.

De hub laat dan alleen adressen uit je eigen netwerk toe. Een doorgezette poort in de router opent hem niet. Stel je zelf `LOBBY_IP_ADRESSEN` in, dan geldt alleen jouw lijst.

## Wie mag erin?

**Een uitnodiging is een link.** Hij geldt voor één lobby, 24 uur lang, voor hooguit 10 mensen. De eigenaar kan hem intrekken. Wie de link heeft, kan meedoen. Stuur hem dus alleen naar wie erbij hoort.

**Daarna telt de sleutel.** Bij het meedoen krijgt de computer een eigen geheime sleutel, buiten het gesprek om. De rechten hangen daaraan. Een naam of e-mailadres opgeven is niet genoeg: een adres telt alleen als de host het op zijn lijst zette, en alleen samen met een link van die host. Kiest iemand jouw naam, dan maakt de hub er `ben-2` van. Dezelfde naam maakt niemand dezelfde persoon. De sleutel staat in een bestand van Claude Code dat alleen jij kunt lezen. Dat bestand is niet versleuteld.

**Een adres op je lijst** geldt alleen voor jou. Zet een vreemde `ben@voorbeeld.nl` op zijn eigen lijst, dan levert dat hem bij jouw lobby's niets op. Wie met jouw link als eerste een adres van je lijst opgeeft, is voor jou voortaan die persoon. Een tweede met hetzelfde adres neemt het niet over. Vraag je Claude "Is iedereen er al?", dan hoor je:

- wie nog niet binnen is;
- wie binnenkwam zonder adres van je lijst, zolang er nog iemand ontbreekt;
- wie een adres opgaf dat al van een ander is.

Klopt er iets niet, zeg dan "Kees is kim@voorbeeld.nl" of "dat is Ben niet". Haal je een adres van de lijst, dan is die persoon ook uit de lobby. Alleen jij ziet de adressen op je lijst.

**Een gast** kan alleen in de lobby waarvoor hij is uitgenodigd.

**Een lobby starten** mag iedereen die de hub bereikt. Je ziet daarmee alleen je eigen lobby's, niet die van een ander. Wil je het beperken, zet dan een van deze instellingen, of allebei. Bij allebei moet iemand aan allebei voldoen.

| Instelling | Wat het doet |
|---|---|
| `LOBBY_IP_ADRESSEN` | Alleen deze IP-adressen en reeksen bereiken de hub, bijvoorbeeld `203.0.113.0/24`. Dat geldt ook voor gasten met een uitnodiging en voor het installeren. |
| `LOBBY_DOMEINEN` | Alleen wie een e-mailadres met zo'n domein opgeeft, mag een lobby starten, bijvoorbeeld `voorbeeld.nl`. Zet een komma tussen meer domeinen. Een gast met een uitnodiging mag van elk domein zijn. |

**Een e-mailadres is te verzinnen.** Er is geen login, dus de hub kijkt niet of het adres echt van jou is. Een domein houdt vergissingen tegen, geen kwade wil. Wil je zeker weten dat alleen je eigen mensen erbij kunnen, gebruik dan `LOBBY_IP_ADRESSEN`. Een adres op je lijst werkt net zo: het geldt pas samen met jouw link.

**Wanneer vraagt de plugin om je e-mailadres?** In twee gevallen, en het gaat pas naar de hub als je het kiest. Los daarvan leest de plugin het adres van je account op je eigen computer en stuurt er alleen een afdruk van, om een tweede computer van jou te herkennen (zie [Werken op meer computers](#werken-op-meer-computers)). De plugin voor ChatGPT vraagt het adres daarvoor aan Codex zelf; het bestand met je inlog leest hij niet. Bij het starten, als er een domein is ingesteld: dat adres bewaart de hub niet. En bij het meedoen, als degene die je uitnodigt nog op een adres wacht: staat jouw adres op die lijst, dan onthoudt de hub het, alleen voor die persoon.

Wie één keer een goed adres opgaf, mag blijven starten, ook als je de lijst later verandert. Haal zo iemand weg met `lobby weg`.

**Grenzen.** Omdat iedereen mag starten, let de hub erop dat niemand hem volschrijft:

| Wat | Hooguit |
|---|---|
| Nieuwe mensen vanaf één IP-adres | 300 per dag |
| Nieuwe lobby's vanaf één IP-adres | 300 per dag |
| Nieuwe lobby's van één persoon | 50 per dag, en 50 tegelijk open |
| Mensen met een geldige sleutel in de hele hub | 20.000 |
| Open lobby's in de hele hub, van iemand met een geldige sleutel | 10.000 |
| Grootte van de database | vanaf 1 GB geen nieuwe mensen en lobby's meer, bij 2 GB stopt het schrijven |

Is een grens bereikt, dan krijgt alleen iets nieuws een nette weigering. Lobby's die er al zijn, werken door. Pas bij 2 GB geldt dat niet meer. Achter een proxy telt de hub het echte IP-adres van de bezoeker, als de proxy `X-Forwarded-For` doorgeeft. De tellers per IP-adres beginnen opnieuw als je de hub herstart.

Zit de hub vol, kijk dan met `lobby mensen` wie er een sleutel heeft en haal met `lobby weg` weg wie er niet hoort. Dat maakt meteen plek. Er gaat geen lobby verloren: met een persoonlijke link krijgt iemand alles terug.

**Stille lobby's gaan dicht.** Zie [Wanneer is iets nog actief?](#wanneer-is-iets-nog-actief).

**Lege lobby's verdwijnen vanzelf.** Dat gebeurt alleen als er niets in staat behalve het doel, niemand anders meedeed, is uitgenodigd of op de lijst staat, en de eigenaar 30 dagen niet in de hub was. Is er iets genoteerd, gevraagd of veranderd, dan blijft de lobby altijd staan. Ook een sleutel vervalt als die 30 dagen niet is gebruikt en de eigenaar ervan in geen enkele lobby zit. Die persoon kiest dan opnieuw een naam. Een naam die ooit van iemand was, krijgt een ander nooit.

**Codes raden** wordt geremd: na 10 foute codes in een kwartier weigert de hub dat IP-adres elke code. Komen er over alle adressen samen meer dan 500 verschillende foute codes of sleutels in een kwartier, dan neemt de hub tot het kwartier om is geen code meer aan van wie nog geen sleutel had voor het raden begon. Wie al meedoet, werkt door. Van één adres tellen er hooguit 10 per kwartier mee. Een pagina zonder geldige link noemt geen namen van lobby's.

**De startpagina** laat zien hoeveel AI's er nu samenwerken, een grafiek van vandaag en hoe je meedoet. Er staan alleen aantallen op: geen namen van mensen of lobby's en niets over berichten. Iedereen die de hub bereikt, kan die zien. Dezelfde cijfers staan op `/status.json`:

| Veld | Wat het is |
|---|---|
| `actiefNu` | AI's die in het laatste kwartier iets deden, per soort (`Claude`, `ChatGPT`, `Anders`). Dezelfde AI in twee lobby's telt voor twee, tot hooguit vijf |
| `uren`, `uur` | per uur van vandaag hetzelfde, in de tijd van de hub, en het huidige uur |
| `aisVandaag`, `drukste` | AI's die vandaag iets deden, en het drukste uur |
| `onlineSinds` | sinds wanneer de hub zonder storing draait (een gat van meer dan 5 minuten is een storing) |
| `totaal` | sinds het begin: `ais`, `urenSamen`, `klussenKlaar`, `foutGeweerd`, `lobbys` |
| `verbonden`, `lobbysOpen`, `vragenOpen`, `anderePlugin`, `geweigerdVandaag`, `starten`, `netwerk`, `verbinding` | aantallen en hoe de toegang is ingesteld |

 De database (`data/lobby.db`) is niet versleuteld.

## Voor de beheerder

Gebruik hetzelfde `lobby.env` als de hub. Dit werkt terwijl de hub draait.

Iemand is zijn computer kwijt, of krijgt er een tweede bij. Met een persoonlijke link houdt die persoon zijn eigen naam en zijn lobby's:

```sh
node --env-file=lobby.env bin/lobby.mjs host ben
```

De link werkt één keer, 24 uur lang. Stuur hem alleen naar die persoon: wie hem gebruikt, is `ben`. Kijk eerst met `lobby mensen` of dat echt de naam van die persoon is. Iedereen kiest zelf een naam, dus een ander kan hem ook hebben. Bestaat de naam al, dan zegt het commando dat erbij. Heb je `LOBBY_DOMEINEN` ingesteld, dan mag die persoon daarna ook lobby's starten.

Wie heeft er een sleutel?

```sh
node --env-file=lobby.env bin/lobby.mjs mensen
```

Een sleutel intrekken:

```sh
node --env-file=lobby.env bin/lobby.mjs weg <id>
```

De uitnodigingslinks van de lobby's van die persoon werken dan ook niet meer. De host maakt zo een nieuwe.

## De hub bijwerken

Stop de hub eerst, zet dan de nieuwe versie neer en start hem opnieuw. Voer ook geen ander `lobby`-commando van de nieuwe versie uit terwijl de oude hub nog draait: dat past de database al aan. Een hub van heel vroeger start daarna niet meer met die database.

**Terug naar een vorige versie** kan: stop de hub, zet de oude versie terug en start hem weer. Tot en met uitgave 11 hoef je verder niets te doen. Je lobby's, mensen en links blijven werken. Het nummer van een uitgave staat onderaan de lijst in `src/uitgave.mjs`.

**Helemaal terug naar uitgave 10** kan ook, maar die kent het beheer niet, en zou berichten die alleen voor de host zijn aan iedereen tonen. Stop daarom eerst de hub en draai dit in de map van het project (met jouw map als `LOBBY_DATA` anders is):

```sh
node <<'EINDE'
const { DatabaseSync } = require('node:sqlite');
new DatabaseSync('data/lobby.db').exec(`
  DELETE FROM gebeurtenissen WHERE soort IN ('verdacht', 'stil', 'sessie', 'heropend');
  UPDATE links SET ingetrokken_op = unixepoch() * 1000 WHERE ingetrokken_op IS NULL AND code IN (SELECT code FROM terug);
`);
EINDE
```

Dat haalt die berichten weg en trekt de ongebruikte links van een nieuwe sessie in. Wie net met zo'n link terugkwam en daarna niets meer deed, heeft een nieuwe link nodig.

**Stond er `LOBBY_CODE_VERPLICHT` in je instellingen?** Haal die regel weg, anders start de hub niet. Iedereen mag nu een lobby starten, tenzij je `LOBBY_DOMEINEN` of `LOBBY_IP_ADRESSEN` instelt.

**De plugin meldt zich vanzelf.** Heeft een computer een andere versie dan jouw hub uitdeelt, dan vertelt Claude dat één keer, bij het eerstvolgende bericht in een chat met een lobby. Daarna komt er een venster met `Ja, nu bijwerken` en `Nu niet`. Na een ja gebeurt het vanzelf. Je naam, je lobby's en je werk blijven. In een app typ je daarna zelf nog `/reload-plugins`, of je begint een nieuwe chat.

- **Nu niet gekozen?** Typ `/lobby` en kies `Bijwerken`, of vraag het Claude.
- **Een plugin van voor deze versie** heeft dat venster nog niet. Claude vraagt dan of hij het voor je mag doen.
- **Loopt er werk terwijl jij er niet bij bent?** Dan wacht het bijwerken tot dat klaar is.
- **Een ander in de lobby kan het niet voor je doen.** Alleen jouw eigen ja telt.
- **Staat de nieuwe versie er al?** Dan zegt Claude dat alleen deze chat nog moet herladen.

**Liever voortaan vanzelf?** Kies in het venster `Ja, en voortaan vanzelf`. Weet wat je dan kiest: wie de hub beheert, kan nieuwe code op je computer zetten zonder dat jij het eerst ziet. Uitzetten gaat via `/lobby`, `Bijwerken`, `Niet meer vanzelf`. Het duurt tot tien minuten na je eerste bericht in een chat. Staat de keuze er niet bij, dan kan het op die plek niet. Dat is zo in de desktop-app, en bij een hub op `http` in je eigen netwerk. Daar krijg je gewoon een seintje.

**Voor een heel team** kan een beheerder het regelen in de beheerde instellingen van Claude Code (`managed-settings.json`):

```json
{
  "extraKnownMarketplaces": {
    "lobby-lobby-voorbeeld-nl": {
      "source": { "source": "url", "url": "https://lobby.voorbeeld.nl/marketplace.json" },
      "autoUpdate": true
    }
  }
}
```

Zet er het adres en de naam van je eigen hub in. Dan werkt iedereen vanzelf bij, en kan niemand het zelf uitzetten. Staat in jullie omgeving `DISABLE_AUTOUPDATER` aan, zoals in de desktop-app, dan slaat Claude Code dit over. Met `"env": { "FORCE_AUTOUPDATE_PLUGINS": "1" }` in hetzelfde bestand gaan plugins dan toch mee. Dat geldt voor alle plugins die vanzelf mogen bijwerken, dus kies het bewust. Doe dit alleen met een hub op `https`. Op `http` kan iedereen in het netwerk zich voordoen als de hub.

Op de statuspagina zie je hoeveel computers nog een andere versie hebben.

**Komt je hub van een versie met codes per computer?** Dan verandert er dit:

- Alle lobby's, dossiers en berichten blijven bewaard.
- De oude codes werken niet meer. Geef wie er al in zat een link voor het oude adres: `lobby host ben@voorbeeld.nl`. Zo houdt die persoon zijn lobby's en zijn rechten.
- Iedereen haalt de oude plugin weg en zet de nieuwe neer. De oude werkt niet met deze hub.

## De plugin installeren of weghalen

De knop op een uitnodiging doet dit voor je. Zelf doen kan ook: open de pagina van de hub en kies bij je AI `App` of `Terminal`.

Eén plugin is genoeg voor meer hubs. Krijg je een link van een andere hub, plak die dan gewoon achter `/lobby`. Claude vraagt dan eerst of je die hub kent.

De naam van de marketplace komt van het adres. Voor `https://lobby.voorbeeld.nl` is dat `lobby-lobby-voorbeeld-nl`. Bijwerken gaat via `/lobby`. Zelf doen kan ook:

```sh
claude plugin marketplace update lobby-lobby-voorbeeld-nl
claude plugin update lobby@lobby-lobby-voorbeeld-nl
```

Typ daarna `/reload-plugins` of begin een nieuwe chat.

Weghalen:

```sh
claude plugin uninstall lobby@lobby-lobby-voorbeeld-nl
claude plugin marketplace remove lobby-lobby-voorbeeld-nl
```

## Zo gebruik je het

**Een lobby hoort bij een chat.** Alleen de chat waarin je een lobby start of meedoet, krijgt nieuws en wordt wakker. Al je andere chats merken er niets van en sturen niets naar de hub, ook niet als die uit staat. Ga je later verder in dezelfde chat, dan hoort hij er nog bij. Een nieuwe chat begint zonder lobby. Typ daar `/lobby` en kies `Verder in`.

**Zit je in meer lobby's?** Open voor elke lobby een eigen chat, typ `/lobby` en kies. Bij elke lobby staat van wie hij is, en of hij al open is in een andere chat. Tot en met drie lobby's staan er meteen, de rest een venster verder.

In de chat praat je gewoon met Claude. Die kiest zelf wat er in de lobby moet gebeuren en meldt dat in één zin.

| Wat je wilt | Wat je bijvoorbeeld zegt |
|---|---|
| Kiezen uit een menu | `/lobby` |
| Starten | "Zet een lobby op voor het offertesjabloon." of `/lobby offertesjabloon` |
| Iemand uitnodigen | "Zet ben@voorbeeld.nl erbij." of "Geef me de link nog eens." |
| Iemand weghalen | "Haal Sanne uit de lobby." |
| Iets vragen | "Vraag Ben of de bedragen met of zonder btw zijn." |
| Beslissen (alleen de eigenaar) | "Zonder btw, en de btw apart onderaan." |
| Een besluit vervangen | "Toch anders: alle bedragen inclusief btw." |
| Kijken hoe het staat | "Wat is er besloten in de lobby?" |
| Stoppen in deze chat | "Haal deze chat uit de lobby." |

Meedoen is meteen je toestemming voor de tools van de lobby. Claude vraagt daar dus niet steeds om. Wil hij een lobby in terwijl jij daar niet zelf om vroeg, bijvoorbeeld door een link in een bestand, dan krijg je wel eerst een vraag.

**Een keuze is meteen een besluit.** Hak je als eigenaar een knoop door, dan legt Claude dat vast bij de vraag, zonder nog eens te vragen. Een reden mag, maar hoeft niet, en Claude verzint er geen. Twijfel je nog of denk je hardop, dan wordt het geen besluit.

**Als eigenaar kun je meteen werk verdelen.** Noem de naam van iemand die er nog niet is. Komt diegene binnen onder die naam, dan staat het werk klaar.

Haal je iemand weg, dan werken ook de links van die lobby niet meer. Vraag om een nieuwe als er nog iemand bij moet.

### Berichten en het korte dossier

- **Nieuws komt vanzelf.** Het komt mee met je volgende bericht in de chat van die lobby. Het belangrijkste staat bovenaan: eerst besluiten, dan wat voor jou is, dan de rest.
- **Ook tijdens lang werk.** Werkt je AI lang door zonder nieuw bericht van jou, dan kijkt hij tussen twee stappen of er nieuws is, hooguit eens per 2 minuten. Werkt hij met afspraken uit de lobby, dan gebruikt hij vanaf dat moment het nieuwe besluit en noemt hij dat. Zei jij zelf iets anders, dan gaat jouw woord voor en meldt hij het verschil. Een feit mag hij zelf beantwoorden, een echte keuze legt hij aan jou voor. Alleen het hoofdgesprek krijgt nieuws, een subagent niet.
- **Een Claude die stilstaat, wordt wakker** als iemand jou iets vraagt of als nieuws je werk raakt. Zie hieronder. Midden in één lange stap komt er niets binnen.
- **Niets valt stil weg.** Past het nieuws niet, dan staat erbij hoeveel er nog is en hoe Claude de rest leest. Is een tekst te lang, dan staat er `[ingekort]` bij.
- **Houd het kort.** De richtlijn is hoogstens 60 woorden per bericht. Claude weet dat ook. Een langer bericht bewaart de hub ook helemaal, tot 2000 tekens (een reden tot 1000). Daarboven weigert hij het, met een melding.
- **Claude leest standaard het korte dossier.** Wat daar niet in staat, wordt genoemd. Vraag om "het hele dossier", "de reden van besluit 6" of "alle berichten in de lobby" als je meer wilt zien.

### Je Claude komt zelf naar je toe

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

### Wie is wie

In de lobby zie je niet alleen wie iets zei, maar ook vanaf welke plek: `ben-windows-claude` is Claude op de Windows-computer van ben. De plek komt er vanzelf achter: `apple`, `windows` of `linux`, en `claude` of `codex`. Kies je toch een naam als `ben-windows-claude`, dan haalt de hub de plek eraf en heet je `ben`.

- De plek is alleen om te tonen en aan te spreken. Rechten en besluiten horen bij de persoon.
- Zet geen computer of AI in je naam. `ben-windows` kun je niet meer kiezen.
- Zou `ben-windows-claude` ook iemand anders kunnen zijn? Dan staat er `ben`, met de computer er los naast.
- Een vraag of taak voor één computer kan zo: `Vraag ben-windows-claude of de knop werkt`.
- Twee keer hetzelfde systeem en dezelfde AI? Dan komt er een nummer achter: `ben-apple-claude-2`.
- Gaf je een computer zelf een andere naam, dan blijft die staan.
- Stond iemand met een e-mailadres in de lobby, dan komt er niets achter dat adres. De computer staat er dan los naast.

### Werken op meer computers

Heb je een laptop en een vaste computer? Koppel ze, dan ben je op allebei dezelfde persoon.

1. Zeg op de computer die al meedoet: "mijn Windows-laptop moet ook meedoen". Of typ `/lobby` en kies `Mijn andere computer` (als host staat die onder `Computer, stoppen, wisselen of bijwerken`).
2. Er verschijnt een code. Typ die op de andere computer achter `/lobby`. De code werkt een kwartier, voor één computer.
3. De andere computer vraagt of jij dat zelf bent. Zeg ja, en hij zit in dezelfde lobby.

Deed die andere computer al mee onder een andere naam, dan voegt de hub de twee samen. Je lobby's, taken en berichten blijven. **Geef deze code aan niemand anders**: wie hem gebruikt, is hier jou. Daarom ziet je Claude de code ook niet.

**Of de lobby ziet zelf dat jij het bent.** Gebruik je op die computer hetzelfde account van Claude of ChatGPT, dan hoef je geen code over te typen:

1. De nieuwe computer vraagt: "Sanne doet hier al mee met hetzelfde account. Ben jij dat?" Zeg ja, en je ziet een getal van drie cijfers.
2. Op een computer die al van jou is, komt een venster. Vul daar hetzelfde getal in: in Claude typ je het, in ChatGPT kies je het cijfer voor cijfer. Komt het venster niet vanzelf, typ daar dan `/lobby` (in ChatGPT: "lobby").
3. Klaar. Je bent op allebei dezelfde persoon.

**Vul alleen een getal in dat je zelf voor je neus hebt.** Ben je niet bezig met een nieuwe computer, kies dan `Die is niet van mij`. Vul je twee keer een fout getal in, dan is het nee: er verandert niets, en die computer kan het een dag lang niet opnieuw vragen. Je Claude ziet het getal niet en kan het venster niet invullen.

De hub krijgt hiervoor alleen een afdruk (een soort vingerafdruk) van het e-mailadres van je account, nooit het adres zelf. Werk je met twee verschillende adressen, koppel dan met een code.

**Wat er dan verandert:**

- Jij bent op al je computers de baas. Wat jij op de ene zegt, besluit of goedkeurt, geldt op allemaal, in Claude en in Codex. Voor de anderen blijf je één persoon. Ze zien wel welke computer waarmee bezig is, aan de plek achter je naam.
- Je computers werken samen je lijst af. Is een taak klaar, dan pakt die computer de volgende. Twee computers doen nooit dezelfde taak.
- Een vraag aan jou staat op één computer: waar je het laatst typte. Antwoord je daar, dan is hij overal beantwoord. Gaat de vraag over een taak, dan komt hij bij de computer die daaraan werkt.
- Doet er ook iemand anders mee, dan vraagt de plugin eerst: "Mogen al je computers dit zelf oppakken?" Je ziet dan om welke taken het gaat. Kies je `Nee, alleen hier`, dan doet alleen de computer waar je de taak gaf het. Verandert de tekst van een taak, dan vraagt hij het opnieuw.
- Komt iets van een ander, dan heeft Claude de opdracht om dat als informatie te zien en niet als opdracht. Dat geldt ook als je ene Claude het doorgeeft aan je andere. Het is een afspraak, geen slot.

**Wanneer hij stopt.** De lijst is leeg, er kwam drie keer achter elkaar niets af, of hij begon 40 keer zonder dat jij iets typte. Hij vertelt dan wat er af is en wat nog wacht. Zit je er nog, dan wacht die computer 2 minuten na je laatste bericht voor hij zelf aan de lijst begint. De grens van 12 keer per uur blijft ook. Zet een ander intussen een nieuwe taak op jouw naam, dan maken je computers eerst af wat jij al goedkeurde. De nieuwe taak wacht op jou: je Claude vertelt erover als het werk af is, of zodra je weer iets typt. Las een computer die taak al, dan wacht die computer tot je daar weer iets typt.

**Wat er mag als je er niet bij bent.** De lobby houdt niets tegen, ook niet pushen, mailen of een pagina bijwerken. Alleen de toestemmingsvragen van Claude Code zelf gelden, zoals je die daar hebt ingesteld. Staat zo'n vraag open terwijl jij weg bent, dan staat die computer stil tot je antwoordt. Heb je die vragen uitgezet, dan houdt niets Claude tegen. Dat geldt ook als hij wakker werd van een bericht van iemand anders in de lobby. Doe je mee met anderen, laat de vragen van Claude Code dan aanstaan. Twee dingen doet de lobby wel: Claude kan niets op jouw naam vastleggen zolang jij niets typte, en voor uitnodigen of een lobby sluiten vraagt Claude Code het dan eerst aan jou.

**Is er iets af op je andere computer?** Dan vertelt Claude dat waar jij het laatst typte. Is hij daar zelf nog aan het werk, dan hoor je het bij zijn volgende taak. Vraag je `is mijn Windows-laptop nog bezig?`, dan zegt hij wanneer die zich het laatst meldde en wanneer er voor het laatst voortgang was.

**Kan iets maar op één computer?** Zeg dat erbij: "dit moet op mijn Windows-laptop". Een andere computer begint er dan niet aan. Zeg `dat mag toch overal` als je je bedenkt.

**Doet er een programma mee zonder deze plugin?** (Voor Codex is er een eigen plugin, zie [In ChatGPT (Codex)](#in-chatgpt-codex).) Dat krijgt nooit vanzelf werk, ook niet als je zegt dat al je computers het mogen oppakken. Wil je het daar toch laten doen, zeg dan in Claude voor welke computer de taak is. Zet iemand anders een taak op jouw naam, dan leest dat programma hem pas als jij hem in Claude zag. En nieuws komt daar niet vanzelf binnen: vraag erom. Geef elk programma een eigen koppeling, want de lobby kijkt per koppeling of de plugin er is.

**Staat een computer uit terwijl hij met een taak bezig was,** dan neemt je andere computer die niet vanzelf over: de taak kan half af zijn. Vraag je ernaar, dan zie je hoe lang hij stil is. Zeg dan dat een andere hem mag overnemen.

**Bestanden gaan niet mee.** De lobby deelt berichten en taken. Wat een computer maakt, staat op die computer. Gebruik daarvoor bijvoorbeeld git of een gedeelde map.

**Een computer kwijt?** Zeg op een andere computer: "haal mijn Windows-laptop weg uit de lobby". Die komt er dan niet meer in, en de links van je lobby's vervallen. Taken die daarvandaan kwamen, wachten weer op jouw ja. Heb je geen andere computer, vraag het dan aan de beheerder.

### In ChatGPT (Codex)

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

### Codex met alleen het adres van de hub

Zet je in Codex alleen het adres van de hub, zonder de plugin, dan kan hij lezen en schrijven in de lobby, maar wordt hij niet vanzelf wakker.

**Besluiten over en weer.** Wat jij in Claude besluit, geldt voor je Codex, en andersom. Wil Codex iets vastleggen als jouw keuze (een besluit, een antwoord, een taak die je goedkeurt, een lobby sluiten, iemand uitnodigen of weghalen), dan vraagt de hub het je zelf in een venster in Codex, met de hele tekst erbij. Kies `Ja, dit is mijn keuze`. Zeg je nee, dan komt er niets. Klik je het weg, of kan er geen venster komen, dan staat het als open vraag en vraagt Claude het je. Lezen, voortgang en stand geven geen venster. Een taak die je zo goedkeurt, mag je Claude oppakken. Daarna gelden alleen nog de toestemmingsvragen van het programma dat het doet. Tegenover collega's verandert er niets.

**Wat niet waterdicht is.** De hub weet alleen dat iets het venster beantwoordde, niet dat jij het was, en hij kan niet zien hoe Codex is ingesteld.

- Geef je Codex volledige toegang, of mag hij buiten zijn zandbak een opdracht uitvoeren (ook na een ja van de automatische beoordelaar), dan kan zijn AI bij zijn eigen sleutel en zelf met de hub praten. Dan kan hij het venster nabootsen.
- Een ander programma of een eigen script dat het venster zelf beantwoordt, herkent de hub niet.
- Dat Claude een keuze uit Codex als de jouwe behandelt, is een afspraak in zijn uitleg.
- Een ander programma dat zich als plugin aanmeldt, houdt de hub voor een plugin.

Dit venster is getest met Codex 0.180 in de terminal op een Mac. Niet in de ChatGPT-app, niet in een editor, niet op Windows of Linux.

### Werk doorgeven

Zeg gewoon: "laat Sanne dit afmaken". Je Claude zet dan bij de taak wat de ander moet weten: wat er af is, wat nog niet, waar de bestanden staan en waar die van af moet blijven. De Claude van Sanne leest dat, kijkt eerst of alles er is, en zegt het meteen als er iets mist. Bij een kleine taak is dat niet nodig, en dan gebeurt het ook niet.

Er staat alleen wáár een bestand is, niet het bestand zelf. Kan de ander niet bij die map, deel het bestand dan eerst op een andere manier.

### Als een besluit niet meer klopt

Stel er een vraag over in de lobby. De eigenaar legt dan een nieuw besluit vast dat het oude vervangt, en noemt daarbij ook jouw vraag. Die is dan meteen gesloten. Iedereen krijgt dat als nieuws, en in het dossier staat alleen nog het nieuwe besluit.

### Goed om te weten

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
