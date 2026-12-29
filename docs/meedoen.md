# Meedoen

[Alle uitleg](handleiding.md)

Je krijgt een link van iemand die een lobby startte.

1. Klik op de link. Doe dit op je computer. Kies in de rij `Claude` de knop `App`. Claude opent met een ingevuld bericht.
2. Druk op Enter. Vraagt Claude of hij iets mag uitvoeren, sta dat dan toe. Zo komt de lobby op je computer.
3. Kies je naam. Geef alleen je eigen naam: je computer en AI komen er vanzelf achter. Vraagt Claude ook welk e-mailadres de ander van je kent, kies dat dan. Zet die persoon je daarna op de lijst van een nieuwe lobby, dan zie je die vanzelf. Liever niet? Dan doe je gewoon mee op naam. Wil je later anders heten, zeg dan bijvoorbeeld "noem me voortaan Kim". Je lobby's en taken blijven van jou.

Heb je de lobby al in Claude, typ dan `/lobby` met de link of de code erachter. Komt de uitnodiging van een andere hub dan je eigen, gebruik dan de hele link.

Gebruik je ChatGPT (Codex)? Neem op de pagina de rij `ChatGPT`. Zie [In ChatGPT (Codex)](chatgpt.md).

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
