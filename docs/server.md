# Je eigen hub

[Alle uitleg](handleiding.md)

Voer de commando's uit in de map van dit project.

Terminal 1, de hub:

```sh
node bin/lobby.mjs start
```

Speel twee personen na, elk met een eigen testmap:

```sh
mkdir -p /tmp/lobby-ben /tmp/lobby-sanne
```

Terminal 2, Daan:

```sh
LOBBYTEST_MAP=/tmp/lobby-ben claude --plugin-dir plugin
```

Terminal 3, Sanne:

```sh
LOBBYTEST_MAP=/tmp/lobby-sanne claude --plugin-dir plugin
```

Typ bij Daan `/lobby samen een app bouwen` en kies een naam. Typ bij Sanne `/lobby` met de link die Daan krijgt. Zeg dan bij een van de twee: `Vraag de ander welke kleur de knop krijgt`. De Claude van de ander begint vanzelf, ook als die stilstaat.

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

### Ruimte voor beelden

De hub bewaart gedeelde [beelden](beelden.md) in de map `beelden` in `LOBBY_DATA`, samen hooguit 10 GB. Stel dat in met `LOBBY_BEELDEN_MB` (in megabytes). `0` zet delen uit.

```ini
LOBBY_BEELDEN_MB=10240
```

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

**Beelden delen** gaat in stukken van 1.000.000 bytes. Dat past in de standaard van nginx (`client_max_body_size 1m`). Staat die bij jou lager, zet hem dan op minstens `1m`. Elk stuk moet binnen 10 seconden binnen zijn: op een lijn met minder dan ongeveer 1 Mbit per seconde omhoog lukt delen niet.

```nginx
client_max_body_size 2m;
```

Staat de proxy op een andere computer? Zet dan zijn IP-adres in `LOBBY_PROXIES` en zet `LOBBY_LUISTER=0.0.0.0`. De hub weigert iedereen die niet via de proxy komt. Let op: tussen de proxy en de hub gaat alles dan leesbaar over dat netwerk, ook de sleutels. Doe dit alleen op een netwerk dat je vertrouwt.

Meer hoeft niet. Iedereen die het adres kent, kan nu een lobby starten. Meedoen kan alleen met een uitnodiging. Wil je het starten beperken, lees dan [Wie mag erin?](veiligheid.md)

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

De hub laat dan alleen adressen uit je eigen netwerk toe. Een doorgezette poort in de router opent hem niet. Stel je zelf `LOBBY_IP_ADRESSEN` in, of zet je netwerken op [`/hubbeheer`](hubbeheer.md), dan geldt alleen jouw lijst.
