// Versleutelde kopieën van de database. Op de server staat alleen de openbare helft van de sleutel: wie de server
// overneemt, kan de kopieën niet lezen. De geheime helft bewaart de beheerder ergens anders.
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from 'node:crypto';
import { chmodSync, closeSync, createReadStream, createWriteStream, fsyncSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { appendFile, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { pipeline } from 'node:stream/promises';

const UUR = 60 * 60 * 1000;
const BEWAREN = 14;
// Begin van elk bestand, dan de eenmalige openbare sleutel, het zout en de iv. Achteraan het merkteken van GCM.
const MERK = Buffer.from('LOBBYKOPIE1\n');
const KOP = MERK.length + 32 + 16 + 12;
const STAART = 16;
// Alleen bestanden die zo heten ruimen we op: in de map kan ook iets anders staan.
const EIGEN = /^lobby-\d{4}-\d{2}-\d{2}-\d{6}-\d{3}\.kopie$/;
const HALF = /^lobby-\d{4}-\d{2}-\d{2}-\d{6}-\d{3}\.kopie\.deel$/;
const TUSSEN = /^\.kopie-/;

// Van wanneer is de nieuwste kopie? De naam draagt de tijd. null: er is er geen te zien.
export function laatsteKopie(map) {
  let namen;
  try {
    namen = readdirSync(map);
  } catch {
    return null;
  }
  const naam = namen.filter((n) => EIGEN.test(n)).sort().at(-1);
  return naam ? Date.parse(naam.replace(/^lobby-(.{10})-(\d\d)(\d\d)(\d\d)-(\d{3})\.kopie$/, '$1T$2:$3:$4.$5Z')) : null;
}

const openbareSleutel = (x) => createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x }, format: 'jwk' });
const ruw = (sleutel) => Buffer.from(sleutel.export({ format: 'jwk' }).x, 'base64url');
const geheimeSleutel = (geheim, openbaar, salt, efemeer, ontvanger) => Buffer.from(
  hkdfSync('sha256', diffieHellman({ privateKey: geheim, publicKey: openbaar }), salt, Buffer.concat([Buffer.from('lobby kopie'), efemeer, ontvanger]), 32));

export function isOpenbareSleutel(x) {
  if (!/^[\w-]{43}$/.test(x)) return false;
  try {
    openbareSleutel(x);
    return true;
  } catch {
    return false;
  }
}

// Geeft de openbare helft. De geheime gaat alleen naar het bestand, en nooit over een bestaand heen.
export function maakKopieSleutel(bestand) {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  writeFileSync(bestand, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
  chmodSync(bestand, 0o600);
  return publicKey.export({ format: 'jwk' }).x;
}

// Elke kopie krijgt een eigen sleutel.
async function versleutel(bron, doel, ontvanger) {
  const openbaar = openbareSleutel(ontvanger);
  const eenmalig = generateKeyPairSync('x25519');
  const [efemeer, salt, iv] = [ruw(eenmalig.publicKey), randomBytes(16), randomBytes(12)];
  const cipher = createCipheriv('aes-256-gcm', geheimeSleutel(eenmalig.privateKey, openbaar, salt, efemeer, ruw(openbaar)), iv);
  const kop = Buffer.concat([MERK, efemeer, salt, iv]);
  cipher.setAAD(kop);
  writeFileSync(doel, kop, { flag: 'wx', mode: 0o600 });
  await pipeline(createReadStream(bron), cipher, createWriteStream(doel, { flags: 'a' }));
  await appendFile(doel, cipher.getAuthTag());
}

const stempel = (nu) => new Date(nu).toISOString().replace(/^(.{10})T(\d\d):(\d\d):(\d\d)\.(\d{3})Z$/, '$1-$2$3$4-$5');

// Ook van een hub die midden in een kopie stopte. Vers laten staan: die kan van een ander proces zijn.
function ruimResten(map, vorm) {
  for (const naam of readdirSync(map).filter((n) => vorm.test(n))) {
    const pad = join(map, naam);
    if (Date.now() - statSync(pad).mtimeMs > UUR) rmSync(pad, { recursive: true, force: true });
  }
}

// tussen: waar de onversleutelde tussenstap even staat. Naast de database, nooit in de map met kopieën.
export async function maakKopie(db, { sleutel, map }, { nu = Date.now(), tussen = tmpdir(), inEen = false } = {}) {
  mkdirSync(map, { recursive: true, mode: 0o700 });
  ruimResten(tussen, TUSSEN);
  ruimResten(map, HALF);
  const werk = mkdtempSync(join(tussen, '.kopie-'));
  const doel = join(map, `lobby-${stempel(nu)}.kopie`);
  try {
    const plat = join(werk, 'lobby.db');
    closeSync(openSync(plat, 'wx', 0o600));
    // Het kopiëren loopt naast de hub. Per stap 4 MB, zodat een vraag aan de database hooguit even wacht.
    // Vanuit een los commando in één keer: schrijft de hub ertussendoor, dan begint SQLite anders steeds opnieuw.
    await backup(db, plat, { rate: inEen ? 2 ** 31 - 1 : 1000 });
    await versleutel(plat, `${doel}.deel`, sleutel);
    // Eerst echt op de schijf, dan pas de goede naam: na een stroomstoring staat er nooit een half bestand.
    const fd = openSync(`${doel}.deel`, 'r+');
    try { fsyncSync(fd); } finally { closeSync(fd); }
    await rename(`${doel}.deel`, doel);
  } finally {
    rmSync(werk, { recursive: true, force: true });
    rmSync(`${doel}.deel`, { force: true });
  }
  // Van elke dag de laatste, en dan 14 dagen. Zo verdringt een kopie met de hand geen andere dag.
  const perDag = new Map(readdirSync(map).filter((n) => EIGEN.test(n)).sort().map((n) => [n.slice(6, 16), n]));
  const blijft = new Set([...perDag.values()].slice(-BEWAREN));
  for (const naam of readdirSync(map)) if (EIGEN.test(naam) && !blijft.has(naam)) rmSync(join(map, naam), { force: true });
  return doel;
}

const NIET_GELEZEN = 'Deze kopie is niet te openen: het is de verkeerde sleutel, of het bestand is veranderd.';

function leesKop(bron) {
  const grootte = statSync(bron).size;
  const kop = Buffer.alloc(KOP);
  const merk = Buffer.alloc(STAART);
  const fd = openSync(bron, 'r');
  try {
    readSync(fd, kop, 0, KOP, 0);
    if (grootte > KOP + STAART) readSync(fd, merk, 0, STAART, grootte - STAART);
  } finally {
    closeSync(fd);
  }
  if (grootte <= KOP + STAART || !kop.subarray(0, MERK.length).equals(MERK)) throw new Error('Dit is geen kopie van de lobby.');
  return { grootte, kop, merk };
}

function controleer(pad) {
  const db = new DatabaseSync(pad);
  try {
    const uit = db.prepare('PRAGMA integrity_check').all();
    return uit.length === 1 && uit[0].integrity_check === 'ok' && Boolean(db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'sleutels'").get());
  } finally {
    db.close();
  }
}

// Zet terug naar een nieuw bestand. Klopt er iets niet, dan blijft er niets van staan.
export async function herstel(bron, sleutelbestand, doel) {
  const { grootte, kop, merk } = leesKop(bron);
  const pem = readFileSync(sleutelbestand);
  const efemeer = kop.subarray(MERK.length, MERK.length + 32);
  const salt = kop.subarray(MERK.length + 32, MERK.length + 48);
  let decipher;
  try {
    const geheim = createPrivateKey(pem);
    const ontvanger = ruw(createPublicKey(geheim));
    decipher = createDecipheriv('aes-256-gcm', geheimeSleutel(geheim, openbareSleutel(efemeer.toString('base64url')), salt, efemeer, ontvanger), kop.subarray(MERK.length + 48));
  } catch {
    throw new Error(NIET_GELEZEN);
  }
  decipher.setAAD(kop);
  decipher.setAuthTag(merk);
  let fd;
  try {
    fd = openSync(doel, 'wx', 0o600);
  } catch (e) {
    throw new Error(e.code === 'EEXIST' ? `${doel} bestaat al. Kies een nieuw bestand: er wordt nooit iets overschreven.` : `${doel} is niet te maken.`);
  }
  try {
    try {
      await pipeline(createReadStream(bron, { start: KOP, end: grootte - STAART - 1 }), decipher, createWriteStream(doel, { fd }));
    } catch {
      throw new Error(NIET_GELEZEN);
    }
    if (!controleer(doel)) throw new Error('De kopie ging open, maar de database erin is niet heel.');
  } catch (e) {
    rmSync(doel, { force: true });
    throw e;
  }
}

const vandaag = (nu) => stempel(nu).slice(0, 10);

// Elke dag één kopie, ook als de hub tussendoor herstart. De hub wacht er niet op: alles gaat in stukjes.
export function maakKopieKlok(db, kopie, { klok = Date.now, log = console.error, tussen } = {}) {
  let bezig = null;
  const nodig = () => {
    mkdirSync(kopie.map, { recursive: true, mode: 0o700 });
    return !readdirSync(kopie.map).some((n) => EIGEN.test(n) && n.startsWith(`lobby-${vandaag(klok())}`));
  };
  const mislukt = (e) => log(`Kopie maken lukte niet: ${e.code ?? e.message}`);
  function kijk() {
    if (bezig) return bezig;
    try {
      if (!nodig()) return Promise.resolve();
    } catch (e) {
      mislukt(e);
      return Promise.resolve();
    }
    bezig = maakKopie(db, kopie, { nu: klok(), tussen }).catch(mislukt).finally(() => { bezig = null; });
    return bezig;
  }
  const uur = setInterval(kijk, UUR);
  uur.unref();
  return {
    kijk,
    stop: async () => {
      clearInterval(uur);
      await bezig;
    },
  };
}
