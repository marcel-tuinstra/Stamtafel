# Versleutelde kopieën

De hub kan elke dag een kopie van de database maken. De kopie is versleuteld. Op de server staat alleen de openbare helft van de sleutel. Wie de server overneemt, kan de kopieën dus niet lezen.

## Aanzetten

Maak de sleutel **op je eigen computer**, niet op de server:

```sh
node bin/lobby.mjs kopiesleutel kopiesleutel.pem
```

In `kopiesleutel.pem` staat de geheime helft. Bewaar dat bestand goed, bijvoorbeeld in je wachtwoordkluis. Ben je het kwijt, dan kan niemand de kopieën nog openen.

Het commando print één regel. Zet die in `lobby.env` op de server, met een map erbij, en start de hub opnieuw:

```ini
LOBBY_KOPIE_SLEUTEL=...
LOBBY_KOPIE_MAP=/var/backups/lobby
```

De hub maakt nu elke dag één kopie (de dag volgens wereldtijd) en bewaart er 14: van elke dag de laatste. Andere bestanden in de map laat hij staan. Lukt een kopie niet, dan staat er een regel in het log en de hub draait door.

Zet de kopieën ook ergens buiten de server. Wie de server overneemt, kan ze niet lezen maar wel weggooien.

Nu meteen een kopie maken:

```sh
node --env-file=lobby.env bin/lobby.mjs kopie
```

**Gedeelde [beelden](beelden.md) zitten er niet in.** Na het terugzetten zijn ze er alleen nog als de map `beelden` in `LOBBY_DATA` er nog staat. Is een bestand weg, dan zegt de hub dat het beeld er niet meer is. Beelden zijn na 30 dagen toch weg.

## Terugzetten

Haal de kopie naar de computer waar het sleutelbestand staat:

```sh
node bin/lobby.mjs herstel lobby-2027-01-15-030000-000.kopie kopiesleutel.pem terug.db
```

Dat maakt een nieuw bestand. Het overschrijft nooit iets. Is de kopie veranderd of de sleutel verkeerd, dan komt er geen bestand.

Gebruiken: stop de hub, zet de oude `lobby.db`, `lobby.db-wal` en `lobby.db-shm` in een andere map, zet `terug.db` neer als `lobby.db` in de map van `LOBBY_DATA`, en start de hub. Was er een hack, lees dan de [noodkaart](noodkaart.md): de oude sleutels staan in zo'n kopie weer aan.

**Kijk daarna wie erin mag** met `lobby toegang`, en draai `lobby beheerder weg`. Een kopie van vóór uitgave 15 heeft geen lijsten: dan komt iedereen erin tot je ze op [`/hubbeheer`](hubbeheer.md) weer invult.

## Terug naar een hub van voor uitgave 14

Een oudere hub kent `LOBBY_KOPIE_SLEUTEL` en `LOBBY_KOPIE_MAP` niet en start dan niet. Haal die twee regels eerst uit je instellingen. De database kun je gewoon blijven gebruiken.
