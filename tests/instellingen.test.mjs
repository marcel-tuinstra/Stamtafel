import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { InstellingFout, leesInstellingen } from '../src/instellingen.mjs';
import { certificaat, heeft, tijdelijk } from './hulp.mjs';

const PROXY = { LOBBY_ADRES: 'https://lobby.voorbeeld.nl', LOBBY_PROXIES: '127.0.0.1' };
const LAN = { LOBBY_ADRES: 'http://192.168.1.10:4817', LOBBY_HTTP_IN_EIGEN_NETWERK: 'ja' };
const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };

const fout = (env, verwacht) => assert.throws(() => leesInstellingen(env), (e) => {
  assert.ok(e instanceof InstellingFout, `geen InstellingFout: ${e.stack}`);
  if (verwacht instanceof RegExp) assert.match(e.message, verwacht);
  else assert.equal(e.message, verwacht);
  return true;
}, JSON.stringify(env));

test('standaardwaarden zijn lokaal en dicht', () => {
  const i = leesInstellingen({});
  assert.equal(i.adres, 'http://127.0.0.1:4817');
  assert.equal(i.manier, 'lokaal');
  assert.equal(i.bereik, 'lokaal');
  assert.equal(i.luister, '127.0.0.1');
  assert.equal(i.poort, 4817);
  assert.equal(i.tls, null);
  assert.equal(i.proxies, null);
  assert.equal(i.ipLijst, null);
  assert.deepEqual(i.domeinen, { alle: false, lijst: [] });
  assert.equal(i.codeVerplicht, true);
  assert.match(i.data, /[/\\]data$/);
  assert.deepEqual(i.waarschuwingen, []);
});

test('lege waarden tellen als niet gezet en waarden worden getrimd', () => {
  const i = leesInstellingen({ LOBBY_ADRES: '  ', LOBBY_DOMEINEN: '', LOBBY_CODE_VERPLICHT: ' ', LOBBY_POORT: ' 0 ' });
  assert.equal(i.adres, 'http://127.0.0.1:4817');
  assert.equal(i.codeVerplicht, true);
  assert.equal(i.poort, 0);
});

test('luisteradres en poort volgen de manier', () => {
  const proxy = leesInstellingen(PROXY);
  assert.deepEqual([proxy.manier, proxy.bereik, proxy.luister, proxy.poort], ['proxy', 'openbaar', '127.0.0.1', 4817]);
  const lan = leesInstellingen({ ...LAN, LOBBY_ADRES: 'http://192.168.1.10:8080' });
  assert.deepEqual([lan.manier, lan.bereik, lan.luister, lan.poort], ['lan', 'eigen-netwerk', '0.0.0.0', 8080]);
  assert.equal(leesInstellingen({ ...LAN, LOBBY_ADRES: 'http://nas.local' }).poort, 80);
});

test('domeinen: lijst met of zonder @, en *', () => {
  assert.deepEqual(leesInstellingen({ LOBBY_DOMEINEN: '@voorbeeld.nl, voorbeeld.test' }).domeinen,
    { alle: false, lijst: ['voorbeeld.nl', 'voorbeeld.test'] });
  assert.equal(leesInstellingen({ LOBBY_DOMEINEN: '*' }).domeinen.alle, true);
});

test('wanneer is een code verplicht', () => {
  const code = (env) => leesInstellingen(env).codeVerplicht;
  assert.equal(code(DOMEIN), false, 'lokaal met domeinlijst');
  assert.equal(code({ ...LAN, ...DOMEIN }), false, 'eigen netwerk met domeinlijst');
  assert.equal(code({ ...PROXY, ...DOMEIN }), true, 'openbaar zonder IP-lijst');
  assert.equal(code({ ...PROXY, LOBBY_DOMEINEN: '*' }), true, 'openbaar met *');
  assert.equal(code({ ...PROXY, ...DOMEIN, LOBBY_IP_ADRESSEN: '203.0.113.0/24' }), false, 'openbaar met IP-lijst');
  assert.equal(code({ ...PROXY, ...DOMEIN, LOBBY_CODE_VERPLICHT: 'nee' }), false, 'bewust uit');
  assert.equal(code({ ...DOMEIN, LOBBY_CODE_VERPLICHT: 'ja' }), true);
  assert.equal(code({ LOBBY_IP_ADRESSEN: '127.0.0.1' }), true, 'zonder domeinen altijd');
});

describe('de hub start niet', () => {
  test('onbekende instelling, zoals een tikfout', () => {
    fout({ LOBBY_DOMEIN: 'voorbeeld.nl' }, 'Onbekende instelling LOBBY_DOMEIN.');
  });

  test('ja, nee en auto', () => {
    fout({ LOBBY_HTTP_IN_EIGEN_NETWERK: 'yes' }, 'LOBBY_HTTP_IN_EIGEN_NETWERK moet ja of nee zijn.');
    fout({ LOBBY_CODE_VERPLICHT: 'soms' }, 'LOBBY_CODE_VERPLICHT moet auto, ja of nee zijn.');
  });

  test('vreemd adres, ook met tekens die in een shell iets doen', () => {
    const vreemd = [
      'lobby.voorbeeld.nl', 'ftp://lobby.voorbeeld.nl', 'https://lobby.voorbeeld.nl/pad',
      'https://lobby.voorbeeld.nl/?q=1', 'https://ben@lobby.voorbeeld.nl', 'https://lobby.voorbeeld.nl.',
      'https://lobby_1.voorbeeld.nl', 'https://a;b.voorbeeld.nl', "https://a'b.voorbeeld.nl",
      'https://a$(id).voorbeeld.nl', 'https://a&b.voorbeeld.nl', 'http://0.0.0.0:4817', 'http://[::]:4817',
    ];
    for (const adres of vreemd) {
      fout({ ...PROXY, LOBBY_ADRES: adres }, 'LOBBY_ADRES moet eruitzien als https://lobby.voorbeeld.nl, zonder pad.');
    }
  });

  test('luisteradres en poort', () => {
    fout({ LOBBY_LUISTER: 'localhost' }, 'LOBBY_LUISTER moet een IP-adres zijn.');
    for (const poort of ['70000', '-1', 'abc']) {
      fout({ LOBBY_POORT: poort }, 'LOBBY_POORT moet een getal van 0 tot en met 65535 zijn.');
    }
  });

  test('fout in een IP-lijst', () => {
    for (const naam of ['LOBBY_IP_ADRESSEN', 'LOBBY_PROXIES']) {
      for (const waarde of ['kantoor', '10.0.0.0/33', '2001:db8::/129', ',,']) {
        fout({ ...PROXY, [naam]: waarde }, `${naam}: "${waarde}" is geen IP-adres of reeks.`);
      }
      for (const waarde of ['0.0.0.0/0', '::/0', '10.1.2.3/0']) {
        fout({ ...PROXY, [naam]: waarde }, `${naam}: "${waarde}" laat iedereen toe. Haal hem weg.`);
      }
    }
  });

  test('fout domein', () => {
    for (const waarde of ['voor beeld.nl', 'ben@voorbeeld.nl', '*.voorbeeld.nl', '*, voorbeeld.nl']) {
      fout({ LOBBY_DOMEINEN: waarde }, /^LOBBY_DOMEINEN: ".+" is geen domein\.$/);
    }
  });

  test('maar één van certificaat en sleutel', () => {
    for (const env of [{ LOBBY_CERTIFICAAT: '/x.pem' }, { LOBBY_SLEUTEL: '/x.key' }]) {
      fout({ LOBBY_ADRES: 'https://localhost', ...env }, 'Zet LOBBY_CERTIFICAAT en LOBBY_SLEUTEL allebei, of geen van beide.');
    }
  });

  test('http op een openbaar adres, ook met de keuze voor eigen netwerk', () => {
    for (const adres of ['http://lobby.voorbeeld.nl', 'http://8.8.8.8', 'http://nas', 'http://172.32.0.1']) {
      for (const ja of ['nee', 'ja']) {
        fout({ LOBBY_ADRES: adres, LOBBY_HTTP_IN_EIGEN_NETWERK: ja }, 'LOBBY_ADRES is openbaar en gebruikt http. Gebruik https.');
      }
    }
  });

  test('http in het eigen netwerk alleen als bewuste keuze', () => {
    for (const adres of ['http://192.168.1.10:4817', 'http://10.0.0.5', 'http://nas.local', 'http://[fd00::1]:4817']) {
      fout({ LOBBY_ADRES: adres },
        'LOBBY_ADRES gebruikt http in je eigen netwerk. Sleutels gaan dan leesbaar over het netwerk. Gebruik https, of zet LOBBY_HTTP_IN_EIGEN_NETWERK=ja.');
    }
    fout({ ...PROXY, LOBBY_HTTP_IN_EIGEN_NETWERK: 'ja' }, 'LOBBY_HTTP_IN_EIGEN_NETWERK hoort niet bij een https-adres.');
  });

  test('manieren die niet samengaan', () => {
    fout({ LOBBY_PROXIES: '127.0.0.1' }, 'LOBBY_CERTIFICAAT en LOBBY_PROXIES horen bij een https-adres.');
    fout({ LOBBY_CERTIFICAAT: '/x.pem', LOBBY_SLEUTEL: '/x.key' }, 'LOBBY_CERTIFICAAT en LOBBY_PROXIES horen bij een https-adres.');
    fout({ ...PROXY, LOBBY_CERTIFICAAT: '/x.pem', LOBBY_SLEUTEL: '/x.key' }, 'Kies één manier: een eigen certificaat of een proxy.');
    fout({ LOBBY_ADRES: 'https://lobby.voorbeeld.nl' }, 'Voor https is een eigen certificaat nodig, of een proxy in LOBBY_PROXIES.');
    fout({ LOBBY_LUISTER: '0.0.0.0' }, 'LOBBY_ADRES is lokaal, maar LOBBY_LUISTER staat open voor het netwerk.');
  });

  test('zo open dat iedereen erin kan', () => {
    fout({ LOBBY_CODE_VERPLICHT: 'nee' }, 'Zonder LOBBY_DOMEINEN kom je alleen met een uitnodiging binnen. Zet LOBBY_CODE_VERPLICHT niet op nee.');
    const open = { ...PROXY, LOBBY_DOMEINEN: '*', LOBBY_CODE_VERPLICHT: 'nee' };
    fout(open, 'Zo kan iedereen op internet erin. Zet LOBBY_CODE_VERPLICHT=ja, een IP-lijst of LOBBY_DOMEINEN.');
    assert.doesNotThrow(() => leesInstellingen({ ...open, LOBBY_IP_ADRESSEN: '203.0.113.0/24' }));
  });

  test('certificaat en sleutel', { skip: !heeft('openssl') && 'openssl ontbreekt' }, (t) => {
    const map = tijdelijk(t);
    const goed = certificaat(map);
    const ander = certificaat(map, { naam: 'ander.voorbeeld.test', san: 'DNS:ander.voorbeeld.test' });
    const env = (cert, key, adres = 'https://localhost') =>
      ({ LOBBY_ADRES: adres, LOBBY_CERTIFICAAT: cert, LOBBY_SLEUTEL: key, LOBBY_DOMEINEN: 'voorbeeld.nl' });

    const i = leesInstellingen(env(goed.cert, goed.key));
    assert.equal(i.manier, 'certificaat');
    assert.equal(i.poort, 443);
    assert.ok(i.tls);

    const weg = join(map, 'bestaat-niet.pem');
    fout(env(weg, goed.key), 'LOBBY_CERTIFICAAT is niet te lezen.');
    fout(env(goed.cert, weg), 'LOBBY_SLEUTEL is niet te lezen.');
    fout(env(goed.cert, ander.key), 'LOBBY_SLEUTEL hoort niet bij LOBBY_CERTIFICAAT.');
    fout(env(goed.cert, goed.key, 'https://lobby.voorbeeld.nl'), 'Het certificaat hoort niet bij lobby.voorbeeld.nl.');
  });
});

describe('waarschuwingen', () => {
  const waarschuwingen = (env) => leesInstellingen(env).waarschuwingen;

  test('http in het eigen netwerk', () => {
    assert.ok(waarschuwingen(LAN).includes('Sleutels en berichten gaan onversleuteld over je netwerk.'));
  });

  test('openbaar zonder code en zonder IP-lijst', () => {
    assert.ok(waarschuwingen({ ...PROXY, ...DOMEIN, LOBBY_CODE_VERPLICHT: 'nee' })
      .includes('Het e-mailadres is te vervalsen. Wie een toegestaan domein kent, komt erin.'));
  });

  test('elk domein zonder code in het eigen netwerk', () => {
    assert.ok(waarschuwingen({ ...LAN, LOBBY_DOMEINEN: '*' }).includes('Iedereen in je netwerk kan erin.'));
  });
});
