import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { InstellingFout } from '../src/instellingen.mjs';
import { bereikVan, ipSleutel, klantIp, maakIpLijst, normaalIp } from '../src/netwerk.mjs';

test('normaalIp', () => {
  assert.equal(normaalIp('10.0.0.1'), '10.0.0.1');
  assert.equal(normaalIp('::ffff:10.0.0.1'), '10.0.0.1');
  assert.equal(normaalIp('::FFFF:a00:1'), '10.0.0.1');
  assert.equal(normaalIp('2001:DB8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(normaalIp('fe80::1%en0'), 'fe80::1');
  for (const onzin of ['', 'abc', '999.1.1.1', '1.2.3', '1.2.3.4.5', '2001:db8:::1', 'localhost']) {
    assert.equal(normaalIp(onzin), null, onzin);
  }
});

describe('maakIpLijst', () => {
  const zit = (lijst, binnen, buiten) => {
    const l = maakIpLijst(lijst, 'LOBBY_IP_ADRESSEN');
    for (const ip of binnen) assert.equal(l.bevat(ip), true, `${ip} hoort in ${lijst}`);
    for (const ip of buiten) assert.equal(l.bevat(ip), false, `${ip} hoort niet in ${lijst}`);
  };

  test('grenzen van een reeks', () => {
    zit('10.0.0.0/8', ['10.0.0.0', '10.255.255.255'], ['9.255.255.255', '11.0.0.0']);
    zit('172.16.0.0/12', ['172.16.0.0', '172.31.255.255'], ['172.15.255.255', '172.32.0.0']);
    zit('192.0.2.128/25', ['192.0.2.128', '192.0.2.255'], ['192.0.2.127', '192.0.3.0']);
    zit('2001:db8:1::/48', ['2001:db8:1::', '2001:db8:1:ffff:ffff:ffff:ffff:ffff'], ['2001:db8:2::', '2001:db8::1']);
  });

  test('losse adressen en meer dan één deel', () => {
    zit('203.0.113.7, 2001:db8::7', ['203.0.113.7', '2001:db8::7'], ['203.0.113.8', '2001:db8::8']);
  });

  test('IPv4-mapped telt als IPv4, aan beide kanten', () => {
    zit('10.0.0.0/8', ['::ffff:10.1.2.3'], ['::ffff:11.0.0.1', '::1']);
    zit('::ffff:203.0.113.7', ['203.0.113.7'], ['203.0.113.8']);
  });

  test('gooit InstellingFout', () => {
    assert.throws(() => maakIpLijst('10.0.0.0/8, x', 'LOBBY_PROXIES'), InstellingFout);
  });
});

test('bereikVan', () => {
  const soorten = {
    lokaal: ['localhost', 'a.localhost', '127.0.0.1', '127.200.3.4', '::1', '[::1]'],
    'eigen-netwerk': ['10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.1.1',
      'fc00::1', '[fd12::1]', 'fe80::1', 'nas.local', '::ffff:192.168.1.1'],
    openbaar: ['8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.0.1', '11.0.0.1', '2001:db8::1',
      '::ffff:8.8.8.8', 'lobby.voorbeeld.nl', 'nas', 'localhost.voorbeeld.nl', '127.0.0.1.voorbeeld.nl',
      '10.voorbeeld.nl', 'fd.voorbeeld.nl', 'local.voorbeeld.nl'],
  };
  for (const [bereik, hosts] of Object.entries(soorten)) {
    for (const host of hosts) assert.equal(bereikVan(host), bereik, host);
  }
});

describe('klantIp', () => {
  const proxies = maakIpLijst('127.0.0.1, 10.0.0.1', 'LOBBY_PROXIES');
  const via = (xff, remote = '127.0.0.1') => klantIp({ remote, xff, proxies });

  test('zonder proxies telt alleen de verbinding', () => {
    assert.equal(klantIp({ remote: '203.0.113.5', xff: '10.0.0.9', proxies: null }), '203.0.113.5');
    assert.equal(klantIp({ remote: '::ffff:203.0.113.5', xff: undefined, proxies: null }), '203.0.113.5');
  });

  test('een afzender die geen proxy is, mag niets beweren', () => {
    assert.equal(via('10.0.0.9', '203.0.113.5'), '203.0.113.5');
    assert.equal(via('onzin', '203.0.113.5'), '203.0.113.5');
  });

  test('vervalste delen links tellen niet', () => {
    assert.equal(via('10.0.0.1, 203.0.113.7'), '203.0.113.7');
    assert.equal(via('198.51.100.9, 203.0.113.7'), '203.0.113.7');
    assert.equal(via('onzin, 203.0.113.7'), '203.0.113.7');
  });

  test('meer proxies achter elkaar', () => {
    assert.equal(via('198.51.100.9, 203.0.113.7, 10.0.0.1'), '203.0.113.7');
    assert.equal(via('10.0.0.1, 127.0.0.1'), '10.0.0.1');
  });

  test('IPv4-mapped en IPv6', () => {
    assert.equal(via('::ffff:203.0.113.7', '::ffff:127.0.0.1'), '203.0.113.7');
    assert.equal(via('2001:DB8::1'), '2001:db8::1');
    assert.equal(via('[2001:db8::1]'), '2001:db8::1');
    assert.equal(via('[2001:db8::1]:567'), '2001:db8::1');
    assert.equal(via('203.0.113.7:567'), '203.0.113.7');
    assert.equal(via('203.0.113.7, ::ffff:10.0.0.1'), '203.0.113.7');
  });

  test('niet vast te stellen geeft null, nooit het adres van de proxy', () => {
    const lang = `${'198.51.100.9, '.repeat(80)}203.0.113.7`;
    assert.ok(lang.length > 1000);
    for (const xff of [undefined, '', '   ', 'onzin', 'unknown', '203.0.113.7, onzin', '203.0.113.7,', 'onzin, 10.0.0.1', lang]) {
      assert.equal(via(xff), null, String(xff).slice(0, 40));
    }
  });
});

test('ipSleutel: IPv4 heel, IPv6 per /64', () => {
  assert.notEqual(ipSleutel('203.0.113.7'), ipSleutel('203.0.113.8'));
  assert.equal(ipSleutel('2001:db8::1'), ipSleutel('2001:db8:0:0:ffff:ffff:ffff:ffff'));
  assert.notEqual(ipSleutel('2001:db8::1'), ipSleutel('2001:db8:0:1::1'));
  assert.notEqual(ipSleutel('2001:db8:1::'), ipSleutel('2001:db8::1'));
});
