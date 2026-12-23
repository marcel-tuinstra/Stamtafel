import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nummer, persoon, sectie, startHub } from './hulp.mjs';

const [sanne, ben, milan] = ['sanne', 'ben', 'milan'].map((n) => persoon(n));
const VOETNOOT = '"persoon" en "ai" geeft de afzender zelf op. De hub kan dat niet controleren.';
const GEEN_AFSPRAAK = (n) => `Een afspraak moet van een persoon komen. Bewaard als open vraag #${n}.`;

async function opzet(t) {
  const h = await startHub(t, { LOBBY_DOMEINEN: 'voorbeeld.nl' });
  const lobby = await h.lobby(sanne, { meepraten: [ben, milan] });
  const doe = (wie, tool, args) => h.goed(wie, tool, { lobby, ...args });
  const mis = (wie, tool, args) => h.mis(wie, tool, { lobby, ...args });
  const dossier = () => h.goed(sanne, 'lees', { lobby, wat: 'alles' });
  return { h, lobby, doe, mis, dossier };
}

test('een besluit komt van de eigenaar zelf, een reden mag', async (t) => {
  const { doe, mis, dossier } = await opzet(t);
  const goed = { tekst: 'grens 36 uur', reden: 'tijd om te bellen', van: 'persoon' };
  assert.equal(await mis(ben, 'besluit', goed), 'Fout: Alleen de eigenaar van de lobby kan dit.');
  assert.equal(await mis(sanne, 'besluit', { ...goed, van: 'ai' }), 'Fout: Een besluit komt van de eigenaar zelf. Stel het voor met vraag.');
  assert.equal(sectie(await dossier(), 'Besluiten'), '');
  for (const reden of [undefined, '', '   ', '\u200b\u200b']) {
    const n = nummer(await doe(sanne, 'besluit', { tekst: 'zonder btw', van: 'persoon', reden }));
    assert.match(await doe(ben, 'lees', { nummer: n }), /zonder btw/);
  }
  assert.match(sectie(await dossier(), 'Besluiten'), /^\| #\d+ \(persoon, sanne@voorbeeld\.nl\) zonder btw$/m);
  assert.doesNotMatch(await dossier(), /Reden|null|undefined/);
  assert.match(await doe(sanne, 'besluit', goed), /^Besluit #\d+ vastgelegd\./);
  assert.match(sectie(await dossier(), 'Besluiten'), /^\| #\d+ \(persoon, sanne@voorbeeld\.nl\) grens 36 uur\. Reden: tijd om te bellen\.$/m);
});

test('van moet er staan en mag alleen persoon of ai zijn', async (t) => {
  const { mis, dossier } = await opzet(t);
  const soorten = [['noteer', { soort: 'afspraak', tekst: 'zonder van' }], ['vraag', { tekst: 'zonder van' }]];
  for (const [tool, args] of soorten) {
    assert.equal(await mis(ben, tool, args), 'Fout: Veld "van" ontbreekt.');
    for (const van of ['mens', 'Persoon', '', 1, null]) {
      assert.match(await mis(ben, tool, { ...args, van }), /^Fout: Veld "van" /, String(van));
    }
  }
  assert.equal(await mis(ben, 'vraag', { tekst: 'x', van: 'ai', door: sanne.email }), 'Fout: Veld "door" ken ik niet.');
  assert.doesNotMatch(await dossier(), /zonder van/);
});

test('een besluit sluit de vraag en kan alleen vervangen worden', async (t) => {
  const { doe, mis, dossier } = await opzet(t);
  const vraag = nummer(await doe(ben, 'vraag', { tekst: 'welke grens?', van: 'persoon' }));
  const eerste = nummer(await doe(sanne, 'besluit', { tekst: 'grens 12 uur', reden: 'kort', van: 'persoon', vraag }));
  assert.equal(await mis(milan, 'antwoord', { nummer: vraag, tekst: 'x', van: 'ai' }), `Fout: Vraag #${vraag} is al besloten.`);
  assert.equal(await mis(sanne, 'besluit', { tekst: 'x', reden: 'y', van: 'persoon', vraag }), `Fout: Vraag #${vraag} is al besloten.`);
  assert.doesNotMatch(sectie(await dossier(), 'Open vragen'), /welke grens/);
  await doe(sanne, 'besluit', { tekst: 'grens 36 uur', reden: 'bellen', van: 'persoon', vervangt: eerste });
  const na = await dossier();
  assert.match(na, /grens 36 uur/);
  assert.doesNotMatch(na, /grens 12 uur/);
});

test('een aanname staat nooit bij de afspraken', async (t) => {
  const { doe, dossier } = await opzet(t);
  const a = nummer(await doe(ben, 'noteer', { soort: 'aanname', tekst: 'aanname van een mens', van: 'persoon' }));
  const b = await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'bedacht door de ai', van: 'ai' });
  assert.equal(b.split('\n')[0], GEEN_AFSPRAAK(nummer(b)));
  const c = await doe(sanne, 'noteer', { soort: 'aanname', tekst: 'aanname van de ai', van: 'ai' });
  assert.equal(c.split('\n')[0], `Bewaard als open vraag #${nummer(c)} (aanname).`);

  const d = await dossier();
  assert.equal(sectie(d, 'Afspraken'), '');
  for (const tekst of ['aanname van een mens', 'bedacht door de ai', 'aanname van de ai']) {
    assert.ok(sectie(d, 'Open vragen').includes(tekst), tekst);
  }
  assert.ok(sectie(d, 'Open vragen').includes(`| #${a} (persoon, ben@voorbeeld.nl) aanname: aanname van een mens`));
  assert.ok(d.trimEnd().endsWith(VOETNOOT), d);
});

test('een antwoord sluit een aanname niet, een besluit wel', async (t) => {
  const { doe, mis, dossier } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'aanname', tekst: 'tot 24 uur vooraf', van: 'ai' }));
  const antwoord = await doe(milan, 'antwoord', { nummer: n, tekst: 'ja, klopt', van: 'persoon' });
  assert.match(antwoord, /De aanname blijft open tot de eigenaar besluit\./);
  assert.ok(sectie(await dossier(), 'Open vragen').includes('tot 24 uur vooraf'));
  // Ook niet met een omweg: de aanname omzetten naar een afspraak.
  assert.equal(await mis(sanne, 'noteer', { soort: 'afspraak', nummer: n, tekst: 'x', van: 'persoon' }), `Fout: Nummer #${n} is geen afspraak.`);
  assert.equal(sectie(await dossier(), 'Afspraken'), '');
  await doe(sanne, 'besluit', { tekst: '36 uur', reden: 'bellen', van: 'persoon', vraag: n });
  assert.doesNotMatch(sectie(await dossier(), 'Open vragen'), /tot 24 uur vooraf/);
});

test('een afspraak wijzigen met van ai verandert niets en geeft een voorstel', async (t) => {
  const { doe, dossier } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'afspraak', tekst: 'blauwe knop', van: 'persoon' }));
  // De schrijver, een andere meeprater en de eigenaar: voor alle drie geldt hetzelfde.
  for (const wie of [ben, milan, sanne]) {
    const nieuw = await doe(wie, 'noteer', { soort: 'afspraak', nummer: n, tekst: `rood van ${wie.computer}`, van: 'ai' });
    assert.equal(nieuw.split('\n')[0], GEEN_AFSPRAAK(nummer(nieuw)));
    const weg = await doe(wie, 'noteer', { soort: 'afspraak', nummer: n, vervallen: true, van: 'ai' });
    assert.equal(weg.split('\n')[0], GEEN_AFSPRAAK(nummer(weg)));
  }
  const d = await dossier();
  const afspraken = sectie(d, 'Afspraken');
  assert.match(afspraken, /^\| #\d+ \(persoon, ben@voorbeeld\.nl\) blauwe knop$/m);
  assert.doesNotMatch(afspraken, /rood/);
  assert.ok(sectie(d, 'Open vragen').includes(`Voorstel bij #${n}: rood van laptop-milan`));
  assert.ok(sectie(d, 'Open vragen').includes(`Voorstel bij #${n}: laten vervallen`));
});

test('van staat per regel en verandert alleen met de tekst', async (t) => {
  const { doe, dossier } = await opzet(t);
  const n = nummer(await doe(ben, 'noteer', { soort: 'verdeling', tekst: 'de API', van: 'ai' }));
  await doe(sanne, 'noteer', { soort: 'verdeling', tekst: 'het scherm', van: 'persoon' });
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, stand: 'bezig', van: 'persoon' });
  let werk = sectie(await dossier(), 'Verdeling');
  assert.match(werk, /^\| #\d+ \(ai, ben@voorbeeld\.nl\) ben@voorbeeld\.nl \[bezig\]: de API$/m);
  assert.match(werk, /^\| #\d+ \(persoon, sanne@voorbeeld\.nl\) sanne@voorbeeld\.nl \[te doen\]: het scherm$/m);
  await doe(sanne, 'noteer', { soort: 'verdeling', nummer: n, tekst: 'de hele API', van: 'persoon' });
  werk = sectie(await dossier(), 'Verdeling');
  assert.match(werk, /^\| #\d+ \(persoon, sanne@voorbeeld\.nl\) ben@voorbeeld\.nl \[bezig\]: de hele API$/m);
});

test('van en afzender staan bij elk antwoord', async (t) => {
  const { doe, dossier } = await opzet(t);
  const n = nummer(await doe(ben, 'vraag', { tekst: 'welke kleur?', van: 'persoon' }));
  await doe(milan, 'antwoord', { nummer: n, tekst: 'blauw denk ik', van: 'ai' });
  await doe(sanne, 'antwoord', { nummer: n, tekst: 'groen', van: 'persoon' });
  const regel = await doe(ben, 'lees', { nummer: n });
  assert.match(regel, /\(ai, milan@voorbeeld\.nl\): blauw denk ik/);
  assert.match(regel, /\(persoon, sanne@voorbeeld\.nl\): groen/);
  const d = await dossier();
  assert.doesNotMatch(sectie(d, 'Open vragen'), /welke kleur/);
  assert.match(sectie(d, 'Beantwoord'), /^\| #\d+ \(persoon, ben@voorbeeld\.nl\) welke kleur\?\n\|   -> \(persoon, sanne@voorbeeld\.nl\) groen$/m);
});
