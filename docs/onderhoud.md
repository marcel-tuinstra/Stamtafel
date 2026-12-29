# Onderhoud van je hub

[Alle uitleg](handleiding.md)

Gebruik hetzelfde `lobby.env` als de hub. Dit werkt terwijl de hub draait. Veel kan ook in de browser, op [`/hubbeheer`](hubbeheer.md).

Iemand is zijn computer kwijt, of krijgt er een tweede bij. Met een persoonlijke link houdt die persoon zijn eigen naam en zijn lobby's:

```sh
node --env-file=lobby.env bin/lobby.mjs host daan
```

De link werkt één keer, 24 uur lang. Stuur hem alleen naar die persoon: wie hem gebruikt, is `daan`. Kijk eerst met `lobby mensen` of dat echt de naam van die persoon is. Iedereen kiest zelf een naam, dus een ander kan hem ook hebben. Bestaat de naam al, dan zegt het commando dat erbij. Is er een lijst van wie mag starten, dan mag die persoon daarna ook lobby's starten.

Wie heeft er een sleutel?

```sh
node --env-file=lobby.env bin/lobby.mjs mensen
```

Een sleutel intrekken:

```sh
node --env-file=lobby.env bin/lobby.mjs weg <id>
```

De uitnodigingslinks van de lobby's van die persoon werken dan ook niet meer. De host maakt zo een nieuwe.

**Is de computer gestolen?** Trek dan eerst elke sleutel in die de dief kan hebben, ook van computers die hij er zelf bij zette. Maak daarna pas een nieuwe link met `lobby host`. Doe je het andersom, dan kan de dief de nieuwe computer er weer uit halen.

De opdrachten voor het beheer van de hele hub:

```sh
node --env-file=lobby.env bin/lobby.mjs beheerder      # link om een apparaat in te loggen op /hubbeheer
node --env-file=lobby.env bin/lobby.mjs beheerder weg  # alle beheerapparaten vergeten
node --env-file=lobby.env bin/lobby.mjs toegang        # wie mag starten en vanaf welk netwerk
node --env-file=lobby.env bin/lobby.mjs toegang open   # de netwerklijst van het scherm leegmaken
```

## De hub bijwerken

Stop de hub eerst, zet dan de nieuwe versie neer en start hem opnieuw. Voer ook geen ander `lobby`-commando van de nieuwe versie uit terwijl de oude hub nog draait: dat past de database al aan. Een hub van heel vroeger start daarna niet meer met die database.

**Terug naar een hub van voor uitgave 15?** Die kent de lijsten van `/hubbeheer` niet: dan komt iedereen er weer in. Draai eerst `lobby toegang` en zet de regels die je krijgt in `lobby.env`. Losse e-mailadressen kent een oudere hub niet. Ga je later weer vooruit, draai dan `lobby beheerder weg`: anders komen oude beheerapparaten er weer in, ook als je tussendoor alles introk.

**Terug naar een vorige versie** kan (gebruik je versleutelde kopieën, [haal dan eerst twee regels weg](kopieen.md#terug-naar-een-hub-van-voor-uitgave-14)): stop de hub, zet de oude versie terug en start hem weer. Tot en met uitgave 11 hoef je verder niets te doen. Je lobby's, mensen en links blijven werken. Het nummer van een uitgave staat onderaan de lijst in `src/uitgave.mjs`.

**Terug naar een hub van voor uitgave 16?** Die kent geen beelden. De database blijft werken. Gedeelde beelden zijn dan niet te halen, en een oudere hub ruimt de map `beelden` in `LOBBY_DATA` niet op: gooi die zelf weg als je niet meer vooruit gaat. In het nieuws kan een oudere hub een regel tonen als `beelden #null`. Ga je later weer vooruit, dan ruimt de hub op wat intussen verlopen is.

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

**Stond er `LOBBY_CODE_VERPLICHT` in je instellingen?** Haal die regel weg, anders start de hub niet. Iedereen mag nu een lobby starten, tenzij je een lijst zet: op `/hubbeheer`, of met `LOBBY_DOMEINEN` of `LOBBY_IP_ADRESSEN`.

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
- De oude codes werken niet meer. Geef wie er al in zat een link voor het oude adres: `lobby host daan@voorbeeld.nl`. Zo houdt die persoon zijn lobby's en zijn rechten.
- Iedereen haalt de oude plugin weg en zet de nieuwe neer. De oude werkt niet met deze hub.
