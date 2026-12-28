-- Het schema van de hub op commit ef62f42, vóór activiteit en beheer. Niet aanpassen.
CREATE TABLE sleutels (
  id TEXT PRIMARY KEY, hash BLOB NOT NULL UNIQUE, wie TEXT NOT NULL, host INTEGER NOT NULL CHECK (host IN (0, 1)),
  gemaakt_op INTEGER NOT NULL, laatst_gebruikt_op INTEGER, ingetrokken_op INTEGER
) STRICT;
CREATE TABLE verbindingen (
  email TEXT NOT NULL, computer_id TEXT NOT NULL, computer_naam TEXT NOT NULL,
  eerst_op INTEGER NOT NULL, laatst_op INTEGER NOT NULL, PRIMARY KEY (email, computer_id)
) STRICT;
CREATE TABLE lobbys (
  id TEXT PRIMARY KEY, naam TEXT NOT NULL, eigenaar TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'gesloten')),
  volgend_nummer INTEGER NOT NULL, gemaakt_op INTEGER NOT NULL
) STRICT;
CREATE TABLE deelnemers (
  lobby_id TEXT NOT NULL REFERENCES lobbys, email TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('eigenaar', 'meepraten', 'meekijken')),
  status TEXT NOT NULL CHECK (status IN ('uitgenodigd', 'actief')),
  PRIMARY KEY (lobby_id, email)
) STRICT;
CREATE TABLE links (
  code TEXT PRIMARY KEY, lobby_id TEXT REFERENCES lobbys, rol TEXT NOT NULL CHECK (rol IN ('meepraten', 'meekijken')),
  wie TEXT, door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, verloopt_op INTEGER NOT NULL,
  max INTEGER NOT NULL, gebruikt INTEGER NOT NULL DEFAULT 0, ingetrokken_op INTEGER
) STRICT;
CREATE TABLE regels (
  lobby_id TEXT NOT NULL REFERENCES lobbys, nummer INTEGER NOT NULL,
  soort TEXT NOT NULL CHECK (soort IN ('doel', 'verdeling', 'afspraak', 'vraag', 'besluit')),
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL, gewijzigd_op INTEGER NOT NULL,
  vervallen INTEGER NOT NULL DEFAULT 0 CHECK (vervallen IN (0, 1)),
  wie TEXT, stand TEXT CHECK (stand IN ('te doen', 'bezig', 'klaar')),
  voor TEXT, aanname INTEGER NOT NULL DEFAULT 0 CHECK (aanname IN (0, 1)),
  status TEXT CHECK (status IN ('open', 'beantwoord', 'besloten')),
  reden TEXT, vraag_nummer INTEGER, vervangt INTEGER, computer_id TEXT,
  PRIMARY KEY (lobby_id, nummer),
  CHECK (soort <> 'afspraak' OR van = 'persoon'),
  CHECK (soort <> 'besluit' OR van = 'persoon'),
  CHECK (aanname = 0 OR soort = 'vraag')
) STRICT;
CREATE TABLE voortgang (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, tekst TEXT NOT NULL,
  van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')), door TEXT NOT NULL, op INTEGER NOT NULL, computer_id TEXT, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE hernoemd (
  oud TEXT PRIMARY KEY, nu TEXT NOT NULL, op INTEGER NOT NULL
) STRICT;
CREATE TABLE antwoorden (
  id INTEGER PRIMARY KEY, lobby_id TEXT NOT NULL REFERENCES lobbys, vraag_nummer INTEGER NOT NULL,
  tekst TEXT NOT NULL, van TEXT NOT NULL CHECK (van IN ('persoon', 'ai')),
  door TEXT NOT NULL, gemaakt_op INTEGER NOT NULL
, computer_id TEXT) STRICT;
CREATE TABLE gebeurtenissen (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lobby_id TEXT NOT NULL REFERENCES lobbys, soort TEXT NOT NULL,
  nummer INTEGER, tekst TEXT, van TEXT, door TEXT NOT NULL, computer_id TEXT NOT NULL,
  voor_email TEXT, op INTEGER NOT NULL, ingekort INTEGER NOT NULL DEFAULT 0 CHECK (ingekort IN (0, 1))
) STRICT;
CREATE TABLE gelezen (
  email TEXT NOT NULL, computer_id TEXT NOT NULL, sessie TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys,
  laatste_id INTEGER NOT NULL, gezien_op INTEGER NOT NULL, herinnerd_op INTEGER,
  PRIMARY KEY (email, computer_id, sessie, lobby_id)
) STRICT;
CREATE TABLE wekkers (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
  vanaf_id INTEGER NOT NULL, mens_id INTEGER NOT NULL, verwerkt_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (email, lobby_id)
) STRICT;
CREATE TABLE wekplekken (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, computer_id TEXT NOT NULL, sessie TEXT NOT NULL,
  vanaf_id INTEGER NOT NULL, mens_id INTEGER NOT NULL, verwerkt_id INTEGER NOT NULL DEFAULT 0, mens_op INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, lobby_id, computer_id)
) STRICT;
CREATE TABLE computers (
  id TEXT PRIMARY KEY, naam TEXT NOT NULL, op INTEGER NOT NULL
, plek TEXT) STRICT;
CREATE TABLE koppels (
  code TEXT PRIMARY KEY, naam TEXT, computer_id TEXT NOT NULL, lobby_id TEXT
, soort TEXT) STRICT;
CREATE TABLE programmas (
  computer_id TEXT PRIMARY KEY, soort TEXT NOT NULL CHECK (soort IN ('codex', 'ander')),
  venster INTEGER NOT NULL DEFAULT 0 CHECK (venster IN (0, 1)), gekoppeld INTEGER NOT NULL DEFAULT 0 CHECK (gekoppeld IN (0, 1)), op INTEGER NOT NULL
) STRICT;
CREATE TABLE werk (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, bij TEXT, bezig TEXT,
  vrij INTEGER NOT NULL DEFAULT 0 CHECK (vrij IN (0, 1, 2)), tot INTEGER NOT NULL DEFAULT 0, klaar_op INTEGER, terug TEXT, voor TEXT, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE overdrachten (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, tekst TEXT NOT NULL,
  van TEXT NOT NULL, door TEXT NOT NULL, computer_id TEXT NOT NULL, op INTEGER NOT NULL, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE via (
  gebeurtenis_id INTEGER NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, wie TEXT NOT NULL,
  PRIMARY KEY (gebeurtenis_id, wie)
) STRICT;
CREATE TABLE getoond (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, email TEXT NOT NULL, computer_id TEXT NOT NULL,
  PRIMARY KEY (lobby_id, nummer, email, computer_id)
) STRICT;
CREATE TABLE taakpost (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, nummer INTEGER NOT NULL, email TEXT NOT NULL, computer_id TEXT NOT NULL,
  tot INTEGER NOT NULL, stand INTEGER NOT NULL CHECK (stand IN (0, 1, 2, 3)), PRIMARY KEY (lobby_id, nummer, email, computer_id)
) STRICT;
CREATE TABLE plugins (
  computer_id TEXT PRIMARY KEY, versie TEXT NOT NULL, op INTEGER NOT NULL,
  gemeld TEXT, verteld INTEGER NOT NULL DEFAULT 0 CHECK (verteld IN (0, 1)), sessie TEXT
) STRICT;
CREATE TABLE eigen_werk (
  email TEXT NOT NULL, lobby_id TEXT NOT NULL REFERENCES lobbys, nummer INTEGER NOT NULL, PRIMARY KEY (lobby_id, nummer)
) STRICT;
CREATE TABLE lijst (
  lobby_id TEXT NOT NULL REFERENCES lobbys ON DELETE CASCADE, adres TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('meepraten', 'meekijken')),
  wie TEXT, vanzelf INTEGER NOT NULL DEFAULT 0 CHECK (vanzelf IN (0, 1)), ook TEXT, PRIMARY KEY (lobby_id, adres)
) STRICT;
CREATE TABLE adresboek (
  eigenaar TEXT NOT NULL, wie TEXT NOT NULL, adres TEXT NOT NULL, sinds INTEGER NOT NULL, PRIMARY KEY (eigenaar, wie, adres)
) STRICT;
CREATE TABLE weigeringen (
  dag TEXT NOT NULL, sleutel TEXT NOT NULL, PRIMARY KEY (dag, sleutel)
) STRICT;
CREATE INDEX gebeurtenissen_lobby ON gebeurtenissen (lobby_id, id);
CREATE INDEX gebeurtenissen_door ON gebeurtenissen (door);
CREATE INDEX gebeurtenissen_voor ON gebeurtenissen (voor_email);
CREATE INDEX deelnemers_email ON deelnemers (email);
CREATE INDEX sleutels_wie ON sleutels (wie);
CREATE INDEX links_wie ON links (wie);
CREATE INDEX lobbys_eigenaar ON lobbys (eigenaar);
CREATE INDEX antwoorden_vraag ON antwoorden (lobby_id, vraag_nummer);
CREATE INDEX links_lobby ON links (lobby_id);
CREATE INDEX gelezen_lobby ON gelezen (lobby_id);
CREATE INDEX wekkers_lobby ON wekkers (lobby_id);
CREATE INDEX wekplekken_lobby ON wekplekken (lobby_id);
CREATE INDEX via_lobby ON via (lobby_id);
CREATE INDEX hernoemd_nu ON hernoemd (nu);
CREATE INDEX lijst_adres ON lijst (adres);
CREATE UNIQUE INDEX adresboek_adres ON adresboek (eigenaar, adres) WHERE adres <> '';
PRAGMA user_version = 4;
