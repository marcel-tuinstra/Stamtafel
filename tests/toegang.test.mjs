import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { MINUUT, UUR, persoon, startHub, tijdelijk, weiger } from './hulp.mjs';

const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };
const PROXY = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const PROXY_MET_LIJST = { ...PROXY, ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.0/24, 2001:db8::/32' };

const CODE_OPDRACHT = 'read -rs C; printf \'{"code":"%s"}\' "$C" | claude plugin configure lobby@lobby-127-0-0-1-4817 --values-stdin; unset C';
const T = {
  ip_onbekend: 'je IP-adres is niet vast te stellen. De beheerder moet de proxy nakijken.',
  ip: 'je IP-adres mag niet in deze hub.',
  computer: 'de plugin stuurt geen goed computerkenmerk mee. Kijk of node is geïnstalleerd en werk de plugin bij.',
  te_veel: 'er waren te veel foute codes vanaf je netwerk. Probeer het over 15 minuten opnieuw.',
  fout: 'je uitnodigingscode klopt niet. Vraag de beheerder om een nieuwe.',
  ingetrokken: 'je uitnodigingscode is ingetrokken. Vraag de beheerder om een nieuwe.',
  verlopen: 'je uitnodigingscode is verlopen. Vraag de beheerder om een nieuwe.',
  andere_computer: 'je uitnodigingscode hoort bij een andere computer. Vraag de beheerder om een nieuwe.',
  ander_adres: 'je uitnodigingscode hoort bij een ander e-mailadres dan je account.',
  email: 'je e-mailadres ontbreekt of klopt niet.',
  domein: (d) => `het e-maildomein "${d}" mag niet in deze hub. Vraag de beheerder om toegang.`,
  code_nodig: `je hebt een uitnodigingscode nodig. Vraag die aan de beheerder en vul hem zelf in, in een eigen terminal:\n${CODE_OPDRACHT}\nBegin daarna een nieuwe sessie. Zet de code nooit in dit gesprek.`,
};

const foutCode = (i) => `lob_${'a'.repeat(30)}${'abcdefghijklmnopqrstuvwxyz'[i % 26]}${'abcdefghijklmnopqrstuvwxyz'[Math.floor(i / 26)]}`;
const metCode = (naam, code, extra) => persoon(naam, { code, ...extra });
const maak = (h, naam, extra) => h.hub.codes.maak({ email: `${naam}@voorbeeld.nl`, ...extra });

describe('beslistabel', () => {
  test('regel 1: niet via de proxy', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN, LOBBY_PROXIES: '10.9.9.9' });
    await h.geweigerd(persoon('ben'), 'deze hub werkt alleen via https://lobby.voorbeeld.nl.');
    const pagina = await h.haal('/');
    assert.equal(pagina.status, 403);
    assert.equal(pagina.tekst.trim(), weiger('deze hub werkt alleen via https://lobby.voorbeeld.nl.'));
  });

  test('regel 2 en 3: IP onbekend of niet op de lijst', async (t) => {
    const h = await startHub(t, PROXY_MET_LIJST);
    await h.geweigerd(persoon('ben'), T.ip_onbekend);
    await h.geweigerd(persoon('ben', { xff: 'onzin' }), T.ip_onbekend);
    await h.geweigerd(persoon('ben', { xff: '198.51.100.1' }), T.ip);
    await h.geweigerd(persoon('ben', { xff: '203.0.113.7, 198.51.100.1' }), T.ip);
    await h.toegelaten(persoon('ben', { xff: '198.51.100.1, 203.0.113.7' }));
    await h.toegelaten(persoon('ben', { xff: '2001:db8::5' }));
  });

  test('eigen netwerk zonder lijst laat geen adres van buiten toe', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN, LOBBY_ADRES: 'https://192.168.1.10' });
    await h.geweigerd(persoon('ben', { xff: '8.8.8.8' }), T.ip);
    await h.geweigerd(persoon('ben'), T.ip_onbekend);
    await h.toegelaten(persoon('ben', { xff: '10.0.0.5' }));
    await h.toegelaten(persoon('ben', { xff: 'fd00::5' }));
  });

  test('een ingestelde lijst vervangt de lijst van het eigen netwerk helemaal', async (t) => {
    const h = await startHub(t, { ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.5' });
    await h.geweigerd(persoon('ben'), T.ip);
  });

  test('openbaar zonder lijst gaat door als het IP onbekend is', async (t) => {
    const h = await startHub(t, { ...PROXY, ...DOMEIN, LOBBY_CODE_VERPLICHT: 'nee' });
    await h.toegelaten(persoon('ben'));
  });

  test('regel 4: computerkenmerk', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (const kenmerk of [undefined, '', 'kort', 'x'.repeat(65), 'met spatie erin 1234']) {
      await h.geweigerd(persoon('ben', { kenmerk }), T.computer);
    }
  });

  test('regel 6: een foute code, ook als een code niet hoeft', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (const code of [foutCode(1), 'onzin', 'lob_', 'x'.repeat(500)]) {
      await h.geweigerd(metCode('ben', code), T.fout);
    }
  });

  test('regel 7: ingetrokken en ongebruikt verlopen', async (t) => {
    const h = await startHub(t, {});
    const weg = maak(h, 'ben');
    await h.toegelaten(metCode('ben', weg.code));
    assert.equal(h.hub.codes.trekIn(weg.id), true);
    await h.geweigerd(metCode('ben', weg.code), T.ingetrokken);

    const laat = maak(h, 'sanne', { uren: 1 });
    const optijd = maak(h, 'milan', { uren: 1 });
    h.klok.verder(59 * MINUUT);
    await h.toegelaten(metCode('milan', optijd.code));
    h.klok.verder(2 * MINUUT);
    await h.geweigerd(metCode('sanne', laat.code), T.verlopen);
    h.klok.verder(1000 * UUR);
    await h.toegelaten(metCode('milan', optijd.code));
  });

  test('standaard verloopt een ongebruikte code na 24 uur', async (t) => {
    const h = await startHub(t, {});
    const een = maak(h, 'ben');
    const twee = maak(h, 'sanne');
    h.klok.verder(23 * UUR);
    await h.toegelaten(metCode('ben', een.code));
    h.klok.verder(2 * UUR);
    await h.geweigerd(metCode('sanne', twee.code), T.verlopen);
  });

  test('regel 8: een code hoort bij de eerste computer', async (t) => {
    const h = await startHub(t, {});
    const { code } = maak(h, 'ben');
    await h.toegelaten(metCode('ben', code));
    await h.geweigerd(metCode('ben', code, { kenmerk: 'andere-computer-000000' }), T.andere_computer);
    // Het kenmerk telt, niet de naam van de computer.
    await h.toegelaten(metCode('ben', code, { computer: 'nieuwe naam' }));
  });

  test('regel 8: twee computers tegelijk winnen niet allebei', async (t) => {
    const h = await startHub(t, {});
    const { code } = maak(h, 'ben');
    const uitkomsten = await Promise.all(['a', 'b', 'c', 'd'].map((x) =>
      h.probeer(metCode('ben', code, { kenmerk: `computer-${x}-0000000000` }))));
    assert.equal(uitkomsten.filter((u) => !u.isFout).length, 1);
    for (const u of uitkomsten.filter((u) => u.isFout)) assert.equal(u.tekst, weiger(T.andere_computer));
  });

  test('regel 9 en 11: de identiteit komt uit de code, niet uit de kop', async (t) => {
    const h = await startHub(t, DOMEIN);
    const { code } = maak(h, 'ben');
    await h.geweigerd(metCode('ben', code, { email: 'sanne@voorbeeld.nl' }), T.ander_adres);
    await h.toegelaten(metCode('ben', code, { email: ' BEN@Voorbeeld.NL ' }));
    const leeg = metCode('ben', code, { email: '' });
    await h.lobby(leeg);
    assert.match(await h.goed(leeg, 'lees'), /Eigenaar: ben@voorbeeld\.nl/);
  });

  test('regel 10: een code opent geen domein dat niet (meer) mag', async (t) => {
    const env = { LOBBY_DATA: join(tijdelijk(t), 'data') };
    const eerst = await startHub(t, { ...env, ...DOMEIN });
    const { code } = maak(eerst, 'ben');
    await eerst.sluit();
    const daarna = await startHub(t, { ...env, LOBBY_DOMEINEN: 'voorbeeld.test' });
    await daarna.geweigerd(metCode('ben', code), T.domein('voorbeeld.nl'));
    await daarna.geweigerd(metCode('ben', code, { email: '' }), T.domein('voorbeeld.nl'));
  });

  test('regel 12 en 13: e-mail en domein', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (const email of [undefined, '', 'ben', 'ben@', '@voorbeeld.nl', 'a@b@voorbeeld.nl', 'ben <ben@voorbeeld.nl>', 'ben@voorbeeld.nl, x@voorbeeld.nl']) {
      await h.geweigerd(persoon('ben', { email }), T.email);
    }
    for (const domein of ['voorbeeld.test', 'sub.voorbeeld.nl', 'nietvoorbeeld.nl', 'voorbeeld.nl.elders.test']) {
      await h.geweigerd(persoon('ben', { email: `ben@${domein}` }), T.domein(domein));
    }
    await h.toegelaten(persoon('ben', { email: ' Ben@VOORBEELD.nl ' }));
  });

  test('regel 12 en 14: zonder domeinen of met verplichte code', async (t) => {
    const dicht = await startHub(t, {});
    await dicht.geweigerd(persoon('ben'), T.code_nodig);
    await dicht.geweigerd(persoon('ben', { email: '' }), T.code_nodig);
    await dicht.geweigerd(persoon('ben', { code: '' }), T.code_nodig);
    const verplicht = await startHub(t, { ...DOMEIN, LOBBY_CODE_VERPLICHT: 'ja' });
    await verplicht.geweigerd(persoon('ben'), T.code_nodig);
  });

  test('regel 15 en 16: wie ooit een code kreeg, kan niet meer zonder', async (t) => {
    const h = await startHub(t, DOMEIN);
    await h.toegelaten(persoon('milan'));
    const code = maak(h, 'ben', { uren: 1 });
    await h.geweigerd(persoon('ben'), T.code_nodig);
    await h.geweigerd(persoon('ben', { email: 'BEN@voorbeeld.nl' }), T.code_nodig);
    h.hub.codes.trekIn(code.id);
    await h.geweigerd(persoon('ben'), T.code_nodig);
    h.klok.verder(1000 * UUR);
    await h.geweigerd(persoon('ben'), T.code_nodig);
    await h.toegelaten(persoon('milan'));
  });

  test('toegang wordt bij elke aanroep gekeurd en een geweigerde aanroep doet niets', async (t) => {
    const h = await startHub(t, DOMEIN);
    await h.mis(persoon('ben', { email: 'ben@voorbeeld.test' }), 'start', { naam: 'x', doel: 'y', van: 'persoon' });
    assert.equal((await h.status()).lobbysOpen, 0);
    const { id, code } = maak(h, 'sanne');
    const sanne = metCode('sanne', code);
    await h.lobby(sanne);
    h.hub.codes.trekIn(id);
    for (const [tool, args] of [['lees', {}], ['vraag', { tekst: 'x', van: 'ai' }], ['sluit', {}]]) {
      assert.equal(await h.mis(sanne, tool, args), weiger(T.ingetrokken));
    }
    assert.equal((await h.status()).lobbysOpen, 1);
  });
});

describe('foute pogingen', () => {
  const probeerFout = async (h, aantal, vanaf = 0, extra) => {
    for (let i = vanaf; i < vanaf + aantal; i++) await h.geweigerd(metCode('eva', foutCode(i), extra), T.fout);
  };

  test('na 10 verschillende foute codes blokkeert het IP, zonder bestaande gebruikers buiten te sluiten', async (t) => {
    const h = await startHub(t, DOMEIN);
    const ben = maak(h, 'ben');
    const sanne = maak(h, 'sanne');
    await h.toegelaten(metCode('ben', ben.code));
    await probeerFout(h, 10);
    await h.geweigerd(metCode('eva', foutCode(10)), T.te_veel);
    await h.geweigerd(metCode('sanne', sanne.code), T.te_veel);
    assert.equal(h.hub.codes.lijst().find((c) => c.id === sanne.id).status, 'wacht', 'niet opgezocht, dus niet gekoppeld');
    await h.toegelaten(metCode('ben', ben.code));
    await h.toegelaten(persoon('milan'));
    h.klok.verder(16 * MINUUT);
    await h.toegelaten(metCode('sanne', sanne.code));
  });

  test('de 15 minuten tellen vanaf de eerste foute code', async (t) => {
    const h = await startHub(t, DOMEIN);
    await probeerFout(h, 1);
    h.klok.verder(14 * MINUUT);
    await probeerFout(h, 9, 1);
    await h.geweigerd(metCode('eva', foutCode(20)), T.te_veel);
    h.klok.verder(MINUUT + 1000);
    await h.geweigerd(metCode('eva', foutCode(21)), T.fout);
  });

  test('dezelfde foute code nog eens telt niet', async (t) => {
    const h = await startHub(t, DOMEIN);
    for (let i = 0; i < 30; i++) await h.geweigerd(metCode('eva', foutCode(0)), T.fout);
    await probeerFout(h, 9, 1);
    await h.geweigerd(metCode('eva', foutCode(10)), T.te_veel);
  });

  test('per IP, bij IPv6 per /64', async (t) => {
    const h = await startHub(t, PROXY_MET_LIJST);
    await probeerFout(h, 10, 0, { xff: '2001:db8:1::1' });
    await h.geweigerd(metCode('eva', foutCode(10), { xff: '2001:db8:1::ffff' }), T.te_veel);
    await h.geweigerd(metCode('eva', foutCode(11), { xff: '2001:db8:2::1' }), T.fout);
    await h.geweigerd(metCode('eva', foutCode(12), { xff: '203.0.113.7' }), T.fout);
    // Een vervalst deel links ontwijkt de blokkade niet.
    await h.geweigerd(metCode('eva', foutCode(13), { xff: '203.0.113.99, 2001:db8:1::1' }), T.te_veel);
  });
});

describe('geweigerd vandaag en het log', () => {
  test('telt verschillende weigeringen per dag', async (t) => {
    const h = await startHub(t, DOMEIN);
    const vandaag = async () => (await h.status()).geweigerdVandaag;
    const fout = persoon('eva', { email: 'eva@elders.test' });
    assert.equal(await vandaag(), 0);
    for (let i = 0; i < 3; i++) await h.probeer(fout);
    assert.equal(await vandaag(), 1);
    await h.probeer(persoon('noor', { email: 'noor@elders.test' }));
    await h.probeer(persoon('eva', { email: 'eva@elders.test', kenmerk: 'kort' }));
    assert.equal(await vandaag(), 3);
    h.klok.verder(24 * UUR);
    assert.equal(await vandaag(), 0);
    await h.probeer(fout);
    assert.equal(await vandaag(), 1);
  });

  test('fouten binnen een lobby, een foute Host en foute invoer tellen niet', async (t) => {
    const h = await startHub(t, DOMEIN);
    await h.mis(persoon('ben'), 'lees', { lobby: 'bestaat-niet' });
    await h.mis(persoon('ben'), 'start', {});
    await h.haal('/', { koppen: { host: 'elders.test' } });
    assert.equal((await h.status()).geweigerdVandaag, 0);
  });

  test('het log bevat nooit een code of een heel adres', async (t) => {
    const h = await startHub(t, DOMEIN);
    const echt = maak(h, 'ben');
    await h.probeer(persoon('eva', { email: 'eva.geheim@elders.test' }));
    await h.probeer(metCode('eva', foutCode(3), { email: 'eva.geheim@voorbeeld.nl' }));
    await h.probeer(metCode('ben', echt.code, { email: 'ander.adres@voorbeeld.nl' }));
    const log = h.logregels.join('\n');
    assert.ok(h.logregels.length >= 1, 'een weigering hoort in het log');
    for (const geheim of ['eva.geheim', 'ander.adres', 'ben@voorbeeld.nl', foutCode(3), echt.code, echt.code.slice(4)]) {
      assert.ok(!log.includes(geheim), `in het log: ${geheim}`);
    }
  });
});
