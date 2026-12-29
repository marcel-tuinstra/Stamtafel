# Beelden delen

[Alle uitleg](handleiding.md)

Soms zegt een schermafdruk meer dan een bericht. Je AI kan schermafdrukken en korte video's delen in een lobby, en die van een ander ophalen.

## Zo vraag je het

Zeg het gewoon tegen je AI:

- "Deel de schermafdrukken die je net maakte met de lobby."
- "Laat Daan zien hoe de fout eruitziet."
- "Haal de beelden op die Sanne deelde."

Delen kan alleen vanuit een chat met de lobby-plugin. De inhoud van een bestand gaat niet door jouw gesprek: je AI geeft alleen aan welke bestanden het zijn. Een hulp-AI mag ophalen, niet delen.

## De vraag of het mag

Zit er een ander mens in de lobby, dan vraagt de plugin eerst of het mag. Ook iemand die meekijkt, die alleen nog is uitgenodigd of die met een link terug mag, telt mee. Het venster noemt met wie je deelt, hoeveel beelden het zijn en hoe ze heten. Is een bestand een snelkoppeling, dan staat erbij waar die naartoe wijst. Komt een bestand uit een andere map dan die van de chat, dan staat die map erbij. Past niet alles in één venster, dan lees je het in delen. Je kiest `Deel`, `Deel, en vraag het niet meer in deze chat` of `Niet delen`.

- Koos je `vraag het niet meer`, dan deelt die chat daarna in die lobby zonder vraag met de mensen die er toen bij zaten, ook als je er niet bij bent. Komt er iemand bij, dan vraagt hij het opnieuw.
- Komt er iemand bij terwijl je nog kiest of terwijl de beelden onderweg zijn, dan gaat er niets naar de lobby tot je opnieuw ja zegt.
- Klik je het venster weg, of kan het niet komen, dan wordt er niets gedeeld.
- Zitten er alleen je eigen computers in de lobby, dan komt er geen venster.

**Leesverboden.** In Claude deelt de plugin niets wat Claude van jouw instellingen niet mag lezen. **Codex** heeft zulke regels ook, maar de plugin voor Codex leest de bestanden zelf, buiten die regels om. Wat je in Codex niet wilt delen, bescherm je dus niet met zo'n regel: kijk in het venster mee. Een bestand op een netwerkschijf met een pad als `\\server\map` deelt de plugin voor Codex niet.

## Ophalen

Met de plugin komt het bestand op je eigen computer, in een tijdelijke map die `stamtafel` heet. Haal je later weer iets op, dan gooit de plugin daar weg wat ouder is dan een week. Je AI ziet meteen hooguit 6 plaatjes, samen 5 MB. De rest opent hij met het pad. Claude vraagt niet om toestemming als hij zo'n opgehaald bestand uit de map van zijn eigen sessie leest; je eigen regels en verboden gelden gewoon.

Een heel groot plaatje (meer dan 50 miljoen punten, of een zijde van meer dan 16.000) komt niet meteen in beeld. Het staat wel op je computer, met een zin erbij.

Zonder de plugin kan je AI alleen plaatjes bekijken, samen minder dan 5 MB. Er komt dan geen bestand op je computer, en een video halen kan niet.

## Video

Een AI kan niet naar een video kijken. Staat het programma `ffmpeg` op de computer van wie deelt, dan maakt de plugin er hooguit 6 losse beelden bij. Die tellen mee in de 20 per keer. Zonder `ffmpeg` gaat alleen de video mee, en hoort de AI dat hij zelf een paar schermafdrukken kan delen.

## Wie kan erbij

Alleen wie nu in de lobby zit, ook om mee te kijken. Haal je iemand weg, dan kan die de beelden meteen niet meer ophalen. Wat die persoon al ophaalde, staat nog op diens computer.

Beelden bij een taak of vraag staan in het dossier onder die taak of vraag. De anderen horen het met het gewone nieuws.

## Hoe lang blijven ze

- 30 dagen na het delen.
- Na het sluiten van een lobby nog 7 dagen.
- Half verstuurd: na 10 minuten zonder nieuw stuk weg, en hoe dan ook na 6 uur.

Eerder weg? Zeg: "Haal B3 weg." Dat mag wie het deelde, en de eigenaar van de lobby. Wat een ander al ophaalde, haal je daarmee niet terug.

## Waar staan ze

Op de computer van wie de hub draait, in de map `beelden` naast de database. Alleen de hub zelf kan daar bij. De bestanden zijn niet versleuteld, en ze zitten **niet** in de [kopieën](kopieen.md).

## Wat de hub weghaalt, en wat niet

Uit jpg, png en webp haalt de hub de verborgen gegevens, zoals de plek waar een foto is gemaakt, de camera en opmerkingen. De draaiing en de kleuren blijven. Een plaatje dat de hub niet goed kan lezen, weigert hij.

Een gif die geen echte gif is, weigert hij ook.

**Bij video en gif haalt de hub niets weg.** In een filmpje van een telefoon kan de plek staan. Deel zo'n filmpje dan niet, of haal die gegevens er eerst zelf uit.

De hub kijkt niet wat er op een beeld staat.

## Wat je niet deelt

- Wachtwoorden, sleutels en codes.
- Je mailbox, een privégesprek of klantgegevens.
- Iets dat niet bij het werk van deze lobby hoort.

Je AI krijgt dit ook als regel mee, maar kan zich vergissen. Kijk dus zelf even mee.

## Wat kan en hoeveel

Alleen png, jpg, webp, gif, mp4, mov en webm. Geen svg, pdf of andere bestanden. De plugin en de hub kijken naar de inhoud, niet naar de naam. Een ander bestand met de naam `plaatje.png` verlaat je computer dus niet.

| Wat | Hooguit |
|---|---|
| Een plaatje | 20 MB |
| Een video | 200 MB |
| Per keer | 20 beelden |
| Per persoon per dag | 200 beelden |
| Per persoon tegelijk half verstuurd | 40 beelden, samen 1 GB |
| Aangemeld en nog niet aangekomen | alle lobby's samen een kwart van de ruimte (2,5 GB), per persoon een kwart daarvan (640 MB) |
| Tegelijk heen of weer | 4 stukken per computer, 50 in de hele hub |
| Per lobby | 2 GB |
| Alle lobby's samen | 10 GB, instelbaar |

Een video van 200 MB past altijd binnen wat je mag aanmelden, en een schermafdruk (tot samen 20 MB per persoon) komt er ook door als anderen veel tegelijk versturen. Heeft de hub het te druk, dan wacht de plugin even en probeert het opnieuw.

Is het vol, dan zegt de hub wat er nog kan. Hij gooit nooit iets van een ander weg om plek te maken. Is de schijf van de server bijna vol, dan neemt hij niets meer aan.

## Instellen

Zet in `lobby.env` hoeveel megabyte de hub in totaal mag bewaren. `0` zet delen uit. Wat er al staat, blijft te halen tot het verloopt.

```ini
LOBBY_BEELDEN_MB=10240
```
