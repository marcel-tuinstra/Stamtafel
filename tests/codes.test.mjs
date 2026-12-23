import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { draai, persoon, project, startHub, tijdelijk } from './hulp.mjs';

const DOMEIN = { LOBBY_DOMEINEN: 'voorbeeld.nl' };

test('vorm van een code en controle bij maken', async (t) => {
  const h = await startHub(t, DOMEIN);
  const een = h.hub.codes.maak({ email: 'ben@voorbeeld.nl' });
  const twee = h.hub.codes.maak({ email: 'ben@voorbeeld.nl' });
  assert.match(een.code, /^lob_[a-z2-7]{32}$/);
  assert.notEqual(een.code, twee.code);
  assert.notEqual(een.id, twee.id);
  assert.throws(() => h.hub.codes.maak({ email: 'geen adres' }), { message: 'Dit is geen geldig e-mailadres.' });
  assert.throws(() => h.hub.codes.maak({ email: 'ben@voorbeeld.test' }),
    { message: 'Het domein van dit adres staat niet in LOBBY_DOMEINEN.' });
});

test('lijst toont de stand en nooit de code of de hash', async (t) => {
  const h = await startHub(t, {});
  const { codes } = h.hub;
  const wacht = codes.maak({ email: 'ben@voorbeeld.nl' });
  const gekoppeld = codes.maak({ email: 'sanne@voorbeeld.nl' });
  const verlopen = codes.maak({ email: 'milan@voorbeeld.nl', uren: 1 });
  const weg = codes.maak({ email: 'noor@voorbeeld.nl' });
  await h.toegelaten(persoon('sanne', { code: gekoppeld.code }));
  assert.equal(codes.trekIn(weg.id), true);
  assert.equal(codes.trekIn(weg.id), false);
  assert.equal(codes.trekIn('bestaat-niet'), false);
  h.klok.verder(2 * 3_600_000);

  const lijst = codes.lijst();
  const status = (c) => lijst.find((r) => r.id === c.id).status;
  assert.deepEqual([wacht, gekoppeld, verlopen, weg].map(status), ['wacht', 'gekoppeld', 'verlopen', 'ingetrokken']);
  assert.equal(lijst.find((r) => r.id === gekoppeld.id).computer, 'laptop-sanne');
  const alles = JSON.stringify(lijst);
  for (const { code } of [wacht, gekoppeld, verlopen, weg]) {
    assert.ok(!alles.includes(code.slice(4)));
    assert.ok(!alles.includes(createHash('sha256').update(code).digest('hex')));
  }
});

test('in de database staat alleen de hash, en niemand anders kan hem lezen', async (t) => {
  const data = join(tijdelijk(t), 'data');
  const h = await startHub(t, { LOBBY_DATA: data });
  const { id, code } = h.hub.codes.maak({ email: 'ben@voorbeeld.nl' });
  await h.toegelaten(persoon('ben', { code }));

  const nergens = () => {
    for (const bestand of readdirSync(data)) {
      const inhoud = readFileSync(join(data, bestand));
      assert.ok(!inhoud.includes(code.slice(4)), `code leesbaar in ${bestand}`);
    }
  };
  nergens();
  if (process.platform !== 'win32') {
    assert.equal(statSync(data).mode & 0o777, 0o700);
    assert.equal(statSync(join(data, 'lobby.db')).mode & 0o777, 0o600);
  }
  await h.sluit();
  nergens();

  const db = new DatabaseSync(join(data, 'lobby.db'), { readOnly: true });
  const rij = db.prepare('SELECT * FROM codes WHERE id = ?').get(id);
  db.close();
  const hash = createHash('sha256').update(code).digest();
  const opgeslagen = typeof rij.hash === 'string' ? rij.hash : Buffer.from(rij.hash).toString('hex');
  assert.ok([hash.toString('hex'), hash.toString('base64'), hash.toString('base64url')].includes(opgeslagen));
});

test('codecommando\'s werken terwijl de hub draait', async (t) => {
  const map = tijdelijk(t);
  const data = join(map, 'data');
  // De echte klok: het commando is een eigen proces en kent geen testklok.
  const h = await startHub(t, { ...DOMEIN, LOBBY_DATA: data }, { klok: Date.now });
  const lobby = (...args) => draai(process.execPath, [join(project, 'bin', 'lobby.mjs'), ...args], {
    env: { PATH: process.env.PATH, HOME: map, LOBBY_DATA: data, ...DOMEIN },
  });
  const mislukt = (r, tekst) => {
    assert.equal(r.code, 1, r.stdout + r.stderr);
    if (tekst) assert.ok(r.stderr.includes(`Fout: ${tekst}`), r.stderr);
    else assert.match(r.stderr, /^Fout: /m);
    assert.doesNotMatch(r.stderr, /^\s+at /m, 'geen stacktrace');
  };

  const gemaakt = await lobby('code', 'maak', 'ben@voorbeeld.nl', '--naam', 'Ben');
  assert.equal(gemaakt.code, 0, gemaakt.stderr);
  const [, id, code] = gemaakt.stdout.match(/^Code (\S+) voor ben@voorbeeld\.nl: (lob_[a-z2-7]{32})$/m) ?? [];
  assert.ok(code, gemaakt.stdout);
  assert.match(gemaakt.stdout, /Koppelt aan de eerste computer\. Ongebruikt verloopt hij op .+\./);

  const ben = persoon('ben', { code });
  await h.toegelaten(ben);

  const lijst = await lobby('code', 'lijst');
  assert.ok(lijst.stdout.includes(id) && lijst.stdout.includes('gekoppeld'), lijst.stdout);
  assert.ok(!lijst.stdout.includes(code.slice(4)));

  const ingetrokken = await lobby('code', 'intrek', id);
  assert.equal(ingetrokken.stdout.trim(), `Code ${id} is ingetrokken.`);
  await h.geweigerd(ben, 'je uitnodigingscode is ingetrokken. Vraag de beheerder om een nieuwe.');

  mislukt(await lobby('code', 'intrek', id), `Er is geen actieve code met id ${id}.`);
  mislukt(await lobby('code', 'maak', 'ben@elders.test'), 'Het domein van dit adres staat niet in LOBBY_DOMEINEN.');
  mislukt(await lobby('code', 'maak', 'sanne@voorbeeld.nl', '--uren', '721'));
});
