// Haalt EXIF, XMP en IPTC (dus ook de plek van een foto) uit jpg, png en webp. Draaiing en kleurprofiel blijven, zodat
// het beeld er hetzelfde uitziet. In stukken gelezen en geschreven, zodat de hub niet stilstaat.
// Alles wat we niet kennen en niet nodig is om te tekenen, gaat eruit. Snappen we een bestand niet, dan weigeren we het:
// anders staat er misschien nog iets in.
import { open } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

const STUK = 64 * 1024;

export class KapotBeeld extends Error {
  name = 'KapotBeeld';
}

// Deze zinnen komen achter het nummer van het beeld.
const kapot = () => {
  throw new KapotBeeld('is beschadigd of niet te lezen.');
};

function maakLezer(bestand) {
  const lezer = {
    buf: Buffer.alloc(0),
    // Zorgt voor minstens n bytes in buf, tenzij het bestand eerder op is.
    async vul(n) {
      while (lezer.buf.length < n) {
        const nieuw = Buffer.allocUnsafe(STUK);
        const { bytesRead } = await bestand.read(nieuw, 0, STUK, null);
        if (!bytesRead) return;
        const deel = nieuw.subarray(0, bytesRead);
        lezer.buf = lezer.buf.length ? Buffer.concat([lezer.buf, deel]) : deel;
      }
    },
    schuif(n) {
      const deel = lezer.buf.subarray(0, n);
      lezer.buf = lezer.buf.subarray(n);
      return deel;
    },
    async neem(n) {
      if (lezer.buf.length < n) await lezer.vul(n);
      if (lezer.buf.length < n) kapot();
      return lezer.schuif(n);
    },
    // De volgende n bytes naar uit, of weg als uit er niet is.
    async door(n, uit) {
      for (let over = n; over > 0;) {
        if (!lezer.buf.length) await lezer.vul(1);
        if (!lezer.buf.length) kapot();
        const deel = lezer.schuif(Math.min(over, lezer.buf.length));
        over -= deel.length;
        if (uit) await uit.schrijf(deel);
      }
    },
  };
  return lezer;
}

function maakSchrijver(bestand) {
  let delen = [];
  let wacht = 0;
  const uit = {
    lengte: 0,
    async schrijf(deel) {
      delen.push(deel);
      wacht += deel.length;
      uit.lengte += deel.length;
      if (wacht >= STUK) await uit.spoel();
    },
    async spoel() {
      if (!wacht) return;
      const alles = Buffer.concat(delen);
      delen = [];
      wacht = 0;
      await bestand.writeFile(alles);
    },
    // Iets achteraf invullen, zoals een lengte vooraan.
    async op(plek, data) {
      await uit.spoel();
      await bestand.write(data, 0, data.length, plek);
    },
  };
  return uit;
}

// De draaiing (1 t/m 8) uit een TIFF-blok, of 0 als die er niet is of het blok niet klopt.
function draaiing(blok) {
  const tiff = blok.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? blok.subarray(6) : blok;
  if (tiff.length < 8) return 0;
  const volgorde = tiff.toString('latin1', 0, 2);
  if (volgorde !== 'II' && volgorde !== 'MM') return 0;
  const klein = volgorde === 'II';
  const u16 = (o) => (klein ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o) => (klein ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  if (u16(2) !== 42) return 0;
  const begin = u32(4);
  if (begin < 8 || begin + 2 > tiff.length) return 0;
  for (let i = 0, o = begin + 2; i < u16(begin) && o + 12 <= tiff.length; i += 1, o += 12) {
    if (u16(o) !== 0x112) continue;
    const soort = u16(o + 2);
    const waarde = soort === 3 ? u16(o + 8) : soort === 4 ? u32(o + 8) : 0;
    return waarde >= 1 && waarde <= 8 ? waarde : 0;
  }
  return 0;
}

// Een TIFF-blok met alleen de draaiing.
function alleenDraaiing(waarde) {
  const blok = Buffer.from('4d4d002a00000008000101120003000000010000000000000000', 'hex');
  blok.writeUInt16BE(waarde, 18);
  return blok;
}

const begintMet = (data, tekst) => data.length >= tekst.length && data.toString('latin1', 0, tekst.length) === tekst;

// Wat er van een APP- of commentaarblok overblijft: niets, hetzelfde, of iets kleiners.
function jpgBlok(merk, data) {
  if (merk === 0xfe) return null;
  if (merk < 0xe0 || merk > 0xef) return data;
  // Zonder het kleine voorbeeldplaatje: dat kan nog tonen wat er later uit geknipt is.
  if (merk === 0xe0) return begintMet(data, 'JFIF\0') && data.length >= 14 ? Buffer.concat([data.subarray(0, 12), Buffer.alloc(2)]) : null;
  if (merk === 0xe1 && begintMet(data, 'Exif\0\0')) {
    const stand = draaiing(data);
    return stand > 1 ? Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), alleenDraaiing(stand)]) : null;
  }
  // Het kleurprofiel, en het blok van Adobe dat zegt hoe de kleuren gelezen worden.
  if (merk === 0xe2) return begintMet(data, 'ICC_PROFILE\0') ? data : null;
  if (merk === 0xee) return begintMet(data, 'Adobe') ? data : null;
  return null;
}

// De beeldgegevens na SOS, tot het volgende merkteken. Geeft false als het bestand hier ophoudt.
async function jpgScan(lezer, uit) {
  for (;;) {
    await lezer.vul(2);
    const { buf } = lezer;
    if (buf.length < 2) {
      if (buf.length && buf[0] !== 0xff) await uit.schrijf(lezer.schuif(buf.length));
      return false;
    }
    let i = 0;
    let merk = false;
    while ((i = buf.indexOf(0xff, i)) !== -1 && i < buf.length - 1) {
      const na = buf[i + 1];
      if (na === 0 || (na >= 0xd0 && na <= 0xd7)) i += 2;
      else if (na === 0xff) i += 1;
      else {
        merk = true;
        break;
      }
    }
    await uit.schrijf(lezer.schuif(i === -1 ? buf.length : i));
    if (merk) return true;
  }
}

const EINDE = Buffer.from([0xff, 0xd9]);

async function jpg(lezer, uit) {
  const begin = await lezer.neem(2);
  if (begin[0] !== 0xff || begin[1] !== 0xd8) kapot();
  await uit.schrijf(begin);
  let kader = false;
  let scan = false;
  for (;;) {
    if ((await lezer.neem(1))[0] !== 0xff) kapot();
    let merk = 0xff;
    while (merk === 0xff) merk = (await lezer.neem(1))[0];
    // Wat er na het einde komt, gaat niet mee: daar plakken telefoons een tweede foto of een filmpje, met eigen gegevens.
    // Een tweede begin hoort hier niet: dan houdt het hier op.
    if (merk === 0xd9 || (merk === 0xd8 && scan)) {
      if (!scan) kapot();
      await uit.schrijf(EINDE);
      return;
    }
    if (merk === 0 || merk === 0xd8) kapot();
    if (merk === 1 || (merk >= 0xd0 && merk <= 0xd7)) {
      await uit.schrijf(Buffer.from([0xff, merk]));
      continue;
    }
    const lengte = (await lezer.neem(2)).readUInt16BE(0);
    if (lengte < 2) kapot();
    const data = jpgBlok(merk, await lezer.neem(lengte - 2));
    if (merk >= 0xc0 && merk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(merk)) kader = true;
    if (data) {
      const kop = Buffer.from([0xff, merk, 0, 0]);
      kop.writeUInt16BE(data.length + 2, 2);
      await uit.schrijf(kop);
      await uit.schrijf(data);
    }
    if (merk !== 0xda) continue;
    if (!kader) kapot();
    scan = true;
    // Een afgekapte foto laten de meeste programma's ook zien. Alles ervoor is al nagekeken.
    if (!await jpgScan(lezer, uit)) {
      await uit.schrijf(EINDE);
      return;
    }
  }
}

const PNG_KOP = Buffer.from('89504e470d0a1a0a', 'hex');
// Alles wat nodig is om te tekenen, met kleur, doorzicht, grootte en beweging. Tekst, tijd en EXIF staan er niet bij.
const PNG_BLIJFT = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCv', 'cLLi', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'acTL', 'fcTL', 'fdAT']);

async function png(lezer, uit) {
  if (!(await lezer.neem(8)).equals(PNG_KOP)) kapot();
  await uit.schrijf(PNG_KOP);
  let eerste = true;
  let beeld = false;
  for (;;) {
    const kop = await lezer.neem(8);
    const lengte = kop.readUInt32BE(0);
    const naam = kop.toString('latin1', 4, 8);
    if (lengte > 0x7fffffff || !/^[A-Za-z]{4}$/.test(naam) || (eerste && (naam !== 'IHDR' || lengte !== 13))) kapot();
    eerste = false;
    if (naam === 'IDAT') beeld = true;
    if (naam === 'eXIf' && lengte <= STUK) {
      const stand = draaiing(await lezer.neem(lengte));
      await lezer.neem(4);
      if (stand > 1) {
        const inhoud = Buffer.concat([Buffer.from('eXIf'), alleenDraaiing(stand)]);
        const blok = Buffer.alloc(inhoud.length + 8);
        blok.writeUInt32BE(inhoud.length - 4, 0);
        inhoud.copy(blok, 4);
        blok.writeUInt32BE(crc32(inhoud), inhoud.length + 4);
        await uit.schrijf(blok);
      }
      continue;
    }
    // Een onbekend blok met een hoofdletter is nodig om het beeld te lezen. De rest mag weg.
    const blijft = PNG_BLIJFT.has(naam);
    if (blijft) await uit.schrijf(kop);
    else if (/^[A-Z]/.test(naam)) kapot();
    await lezer.door(lengte + 4, blijft ? uit : null);
    if (naam === 'IEND') break;
  }
  if (!beeld) kapot();
}

const WEBP_BLIJFT = new Set(['VP8X', 'VP8 ', 'VP8L', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

async function webp(lezer, uit, grootte) {
  const kop = await lezer.neem(12);
  if (kop.toString('latin1', 0, 4) !== 'RIFF' || kop.toString('latin1', 8, 12) !== 'WEBP') kapot();
  let over = kop.readUInt32LE(4) - 4;
  if (over < 0 || over + 12 > grootte) kapot();
  await uit.schrijf(Buffer.from('RIFF\0\0\0\0WEBP', 'latin1'));
  // Waar de vlaggen van VP8X staan, en wat erin stond.
  let vlaggen = null;
  let exif = false;
  let beeld = false;
  while (over >= 8) {
    const blok = await lezer.neem(8);
    const naam = blok.toString('latin1', 0, 4);
    const lengte = blok.readUInt32LE(4);
    over -= 8;
    if (lengte > over) kapot();
    // Een oneven blok heeft een vulbyte, die bij het laatste soms ontbreekt.
    const vol = Math.min(lengte + (lengte % 2), over);
    over -= vol;
    if (naam === 'EXIF' && vlaggen && !exif && lengte <= STUK) {
      const stand = draaiing(await lezer.neem(lengte));
      await lezer.door(vol - lengte, null);
      if (stand > 1) {
        const tiff = alleenDraaiing(stand);
        const nieuw = Buffer.from('EXIF\0\0\0\0', 'latin1');
        nieuw.writeUInt32LE(tiff.length, 4);
        await uit.schrijf(nieuw);
        await uit.schrijf(tiff);
        exif = true;
      }
      continue;
    }
    if (!WEBP_BLIJFT.has(naam)) {
      await lezer.door(vol, null);
      continue;
    }
    if (['VP8 ', 'VP8L', 'ANMF'].includes(naam)) beeld = true;
    await uit.schrijf(blok);
    if (naam === 'VP8X') {
      if (vlaggen || lengte < 10 || lengte > STUK) kapot();
      const data = await lezer.neem(vol);
      vlaggen = { plek: uit.lengte, waarde: data[0] };
      await uit.schrijf(data);
    } else await lezer.door(vol, uit);
    if (vol % 2) await uit.schrijf(Buffer.alloc(1));
  }
  if (!beeld) kapot();
  // Bit 3 zegt dat er EXIF is, bit 2 XMP.
  if (vlaggen) await uit.op(vlaggen.plek, Buffer.from([(vlaggen.waarde & ~0x0c) | (exif ? 0x08 : 0)]));
  const lengte = Buffer.alloc(4);
  lengte.writeUInt32LE(uit.lengte - 8, 0);
  await uit.op(4, lengte);
}

// Uit een gif halen we niets. Zonder goede kop en eerste beeldblok is het er geen, en dan komt hij er niet in.
export async function keurGif(pad) {
  const in_ = await open(pad, 'r');
  try {
    const lezer = maakLezer(in_);
    const kop = await lezer.neem(13);
    if (!/^GIF8[79]a$/.test(kop.toString('latin1', 0, 6))) kapot();
    const kleuren = async (vlaggen) => {
      if (vlaggen & 0x80) await lezer.door(3 * 2 ** ((vlaggen & 7) + 1), null);
    };
    await kleuren(kop[10]);
    for (;;) {
      const merk = (await lezer.neem(1))[0];
      if (merk === 0x2c) break;
      if (merk !== 0x21) kapot();
      await lezer.neem(1);
      for (let n = (await lezer.neem(1))[0]; n; n = (await lezer.neem(1))[0]) await lezer.door(n, null);
    }
    const beeld = await lezer.neem(9);
    if (!beeld.readUInt16LE(4) || !beeld.readUInt16LE(6)) kapot();
    await kleuren(beeld[8]);
    const [code, eerste] = await lezer.neem(2);
    if (code < 1 || code > 11 || !eerste) kapot();
    await lezer.door(eerste, null);
  } finally {
    await in_.close();
  }
}

export const OPSCHONERS = { 'image/jpeg': jpg, 'image/png': png, 'image/webp': webp };

// Schrijft een schone versie van bron naar doel. Gooit KapotBeeld als dat niet kan.
export async function maakSchoon(soort, bron, doel, grootte) {
  const in_ = await open(bron, 'r');
  try {
    const uit_ = await open(doel, 'w', 0o600);
    try {
      const uit = maakSchrijver(uit_);
      await OPSCHONERS[soort](maakLezer(in_), uit, grootte);
      await uit.spoel();
    } finally {
      await uit_.close();
    }
  } finally {
    await in_.close();
  }
}
