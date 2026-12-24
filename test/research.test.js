import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { researchBrand, readPolicy } from '../src/research.js';
import { ArchiveError } from '../src/archive.js';
import { brandView } from '../src/view.js';

const facts = (o) => ({ stance: 'no_tests', stance_quote: 'We never test our products on animals', legal_exception: false, legal_quote: '', covers_others: false, others_quote: '', certifier: '', certifier_quote: '', ...o });
const TEXT = 'We never test our products on animals, except where required by law.';
const fake = (f, p = 0.99) => { const ai = { n: 0, decide: async () => p, json: async () => (ai.n++, structuredClone(f)) }; return ai; };

test('an exception is read as step 2', async () => {
  const r = await readPolicy(fake(facts({ legal_exception: true, legal_quote: 'except where required by law' })), TEXT);
  assert.deepEqual([r.status, r.step], ['ok', 2]);
});
test('an invented quote is never published', async () => {
  const r = await readPolicy(fake(facts({ stance_quote: 'We have always been completely cruelty free' })), TEXT);
  assert.equal(r.status, 'review');
});
test('an unsure decision goes to review, an invented certifier is dropped', async () => {
  assert.equal((await readPolicy(fake(facts(), 0.5), TEXT)).status, 'review');
  const r = await readPolicy(fake(facts({ covers_others: true, others_quote: 'never test our products', certifier: 'Leaping Bunny', certifier_quote: 'certified by Leaping Bunny' })), TEXT);
  assert.equal(r.step, 4);
});

test('work resumes after the archive fails, without reading a page twice', async () => {
  const db = openDb(':memory:'); db.seed({ name: 'Acme', pages: ['acme.com/animal'] });
  let fail = true; const read = [];
  const archive = {
    under: async () => [], captures: async (url) => ['20120101', '20130101', '20140101'].map((ts) => ({ ts, url })),
    page: async (ts) => { if (ts === '20130101' && fail) throw new ArchiveError('down'); read.push(ts); return `<p>${TEXT} Saved in ${ts}</p>`; },
  };
  const go = () => researchBrand({ brand: db.brand('acme'), db, ai: fake(facts()), archive, web: { on: false } });
  await assert.rejects(go(), ArchiveError);
  assert.equal(brandView(db, 'acme'), null, 'half a history stays hidden');
  fail = false;
  assert.equal(await go(), 3);
  assert.deepEqual(read, ['20120101', '20130101', '20140101']);
  assert.deepEqual([brandView(db, 'acme').light, brandView(db, 'acme').last.step], ['grey', 3]);
  assert.equal(db.brand('acme').status, 'done');
});

test('doubt that cannot change the colour does not hide a page', async () => {
  const f = facts({ legal_exception: true, legal_quote: 'except where required by law', covers_others: true, others_quote: 'never test our products' });
  const ai = { json: async () => structuredClone(f), decide: async (_, q) => (q.includes('suppliers') ? 0.5 : 0.99) };
  assert.deepEqual([(await readPolicy(ai, TEXT)).status, (await readPolicy(ai, TEXT)).step], ['ok', 2]);
  f.legal_exception = false;
  assert.equal((await readPolicy(ai, TEXT)).status, 'review');
});

test('a brand is never shown as worse than its page', async () => {
  const f = facts({ stance: 'wants_to_end', stance_quote: 'We never test our products' });
  assert.equal((await readPolicy(fake(f), TEXT)).status, 'review');
});
