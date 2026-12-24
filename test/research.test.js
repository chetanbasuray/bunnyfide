import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { researchBrand, readPolicy, policyRows, aboutOther } from '../src/research.js';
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
  let fail = true; const read = [], scanned = [];
  const archive = {
    crawls: async () => ['2012', '2013', '2014'].map((y) => ({ id: `CC-MAIN-${y}-10`, half: `${y}a` })),
    rows: async (id) => { scanned.push(id); return [{ key: 'com,acme)/animal', url: 'http://acme.com/animal', ts: `${id.slice(8, 12)}0301000000`, status: '200', mime: 'text/html', file: 'f', offset: 1, length: 2 }]; },
    page: async ({ ts }) => { if (ts.startsWith('2013') && fail) throw new ArchiveError('down'); read.push(ts.slice(0, 4)); return `<p>${TEXT} Saved in ${ts}</p>`; },
  };
  const go = () => researchBrand({ brand: db.brand('acme'), db, ai: fake(facts()), archive, web: { on: false } });
  await assert.rejects(go(), ArchiveError);
  assert.equal(brandView(db, 'acme'), null, 'half a history stays hidden');
  fail = false;
  assert.equal(await go(), 3);
  assert.deepEqual(read, ['2012', '2013', '2014']);
  assert.deepEqual(scanned.map((x) => x.slice(8, 12)), ['2012', '2013', '2013', '2014'], 'finished crawls are not searched again');
  assert.equal(db.get('SELECT warc FROM captures').warc, 'f 1 2');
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

test('picks English policy pages, the best address first', () => {
  const row = (url, o) => ({ url, status: '200', mime: 'text/html', ...o });
  const got = policyRows([row('https://b.com/'), row('https://b.com/cruelty-free'), row('https://b.com/animal-testing'), row('https://b.com/fr/animal-testing', { languages: 'fra' }), row('https://b.com/products/animal-print'), row('https://b.com/animal-x', { status: '301' }), row('https://b.com/faq/')], ['com,b)/faq']);
  assert.deepEqual(got.map((r) => r.url), ['https://b.com/faq/', 'https://b.com/animal-testing', 'https://b.com/cruelty-free']);
});

test('falls back to other pages, and prefers an English site', () => {
  const row = (url) => ({ url, status: '200', mime: 'text/html', languages: 'eng' });
  assert.deepEqual(policyRows([row('https://b.com/our-values'), row('https://b.com/shop')], []).map((r) => r.url), ['https://b.com/our-values']);
  assert.equal(policyRows([row('https://b.com/pl/pl/a/animal-testing'), row('https://b.com/uk/en/a/animal-testing-policy')], [])[0].url, 'https://b.com/uk/en/a/animal-testing-policy');
});

test('half promises, other languages and news about one brand do not count for the whole', async () => {
  const most = 'Most of the raw materials that we use are not tested on animals';
  assert.equal((await readPolicy(fake(facts({ covers_others: true, others_quote: most })), `${TEXT} ${most}`)).step, 3);
  assert.equal((await readPolicy(fake(facts()), 'Svi proizvodi imaju potvrdu programa')).status, 'skip');
  assert.deepEqual(policyRows([{ url: 'https://b.com/hr-hr/animal-testing', status: '200', mime: 'text/html' }], []), []);
  assert.equal(aboutOther({ status: 'ok', step: 5, facts: { stance_quote: 'Garnier does not test', certifier_quote: '' } }, ['Garnier']).status, 'review');
});

test('an approval with a supplier rule covers suppliers, a bare mention of suppliers does not', async () => {
  const cert = "We're approved by Cruelty Free International", text = `${TEXT} ${cert}. We monitor our suppliers to ensure our products meet its criteria.`;
  const ai = (f) => ({ json: async () => facts({ covers_others: true, others_quote: 'We monitor our suppliers to ensure our products meet its criteria', ...f }), decide: async (_, q) => (q.includes('suppliers') ? 0.5 : 0.99) });
  assert.deepEqual((({ status, step }) => [status, step])(await readPolicy(ai({ certifier: 'Cruelty Free International', certifier_quote: cert }), text)), ['ok', 5]);
  assert.equal((await readPolicy(ai({}), text)).status, 'review');
});
