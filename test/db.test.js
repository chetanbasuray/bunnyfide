import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, slugify } from '../src/db.js';

test('spellings of one brand share a slug', () => {
  assert.equal(slugify("L'Oréal"), slugify('L’OREAL'));
  assert.equal(slugify('e.l.f.'), 'elf');
  assert.equal(slugify('Procter & Gamble'), 'procter-and-gamble');
});

test('queue: most wanted first, then seeds, then the oldest check', () => {
  const db = openDb(':memory:');
  db.seed({ name: 'Seed One' });
  db.want('rare', 'Rare', 'v1'); db.want('popular', 'Popular', 'v1'); db.want('popular', 'Popular', 'v2'); db.want('popular', 'Popular', 'v2');
  assert.deepEqual(db.line().map((b) => [b.slug, b.wanted]), [['popular', 2], ['rare', 1], ['seed-one', 0]]);
  db.set('popular', { retry_at: Date.now() + 1e6 });
  assert.equal(db.next().slug, 'rare');
  for (const s of ['popular', 'rare', 'seed-one']) db.set(s, { status: 'done', retry_at: 0, researched_at: Date.now() });
  assert.equal(db.next(), undefined);
  db.set('rare', { researched_at: Date.now() - 31 * 864e5 });
  assert.equal(db.next().slug, 'rare');
});

test('visitor hash changes every day; spending adds up', () => {
  const db = openDb(':memory:');
  assert.notEqual(db.visitor('1.2.3.4', 's', 0), db.visitor('1.2.3.4', 's', 864e5));
  db.addSpend('research', 0.1); db.addSpend('research', 0.2); db.addSpend('visitors', 1);
  assert.ok(Math.abs(db.spent('research') - 0.3) < 1e-9);
  assert.ok(Math.abs(db.spentTotal() - 1.3) < 1e-9);
});

test('a backup can be opened and replaced', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ftr-')), db = openDb(':memory:');
  db.seed({ name: 'Acme' });
  db.backup(join(dir, 'b.db')); db.backup(join(dir, 'b.db'));
  assert.equal(openDb(join(dir, 'b.db')).brand('acme').name, 'Acme');
});

test('finds a brand the way people type it', () => {
  const db = openDb(':memory:');
  for (const b of JSON.parse(readFileSync(new URL('../data/brands.json', import.meta.url)))) db.seed(b);
  const is = (typed, name) => assert.equal(db.find(slugify(typed))?.name, name, typed);
  for (const x of ['loreal', "L'Oreal", 'l oreal', 'Loreal Paris']) is(x, "L'Oréal Paris");
  is('estee lauder', 'Estée Lauder'); is('cover girl', 'CoverGirl'); is('maybeline', 'Maybelline'); is('ysl', 'YSL Beauty'); is('fenty', 'Fenty Beauty'); is('p&g', 'Procter & Gamble');
  is('mars', undefined); is('Acme', undefined);
  const slugs = db.all('SELECT slug, owner FROM brands'); for (const b of slugs) assert.ok(!b.owner || slugs.some((x) => x.slug === b.owner), b.slug);
});
