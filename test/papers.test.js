import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { findPapers, fromLab, sentences, readPaper } from '../src/papers.js';
import { allowed, readToday } from '../src/today.js';
import { brandView, listView } from '../src/view.js';

const at = (affiliation) => ({ authorList: { author: [{ authorAffiliationDetailsList: { authorAffiliation: [{ affiliation }] } }] } });
const paper = (id, abstractText, o) => ({ source: 'MED', id, title: `Paper ${id}`, pubYear: '2015', journalInfo: { journal: { title: 'J Test' } }, doi: `10.1/${id}`, abstractText, ...at("L'Oréal Research, Paris"), ...o });

test('only a company laboratory counts, not a prize or a chair', () => {
  assert.ok(fromLab(at('L’OREAL Research and Innovation, Aulnay'), ["L'Oréal"]));
  assert.ok(!fromLab(at("L'Oréal Chair of Dermatology, University X"), ["L'Oréal"]));
  assert.ok(!fromLab(at('University X'), ["L'Oréal"]));
});

test('a paper counts only with its own words, an animal and two agreeing models', async () => {
  const text = 'The cream was applied to the skin of hairless mice for ten days.';
  const ai = (o, p = 0.99) => ({ json: async () => ({ new_animal_test: true, quote: text, purpose: 'cosmetics', ...o }), decide: async () => p });
  assert.deepEqual(await readPaper(ai(), 'T', text), { status: 'ok', animal: 'mice', purpose: 'cosmetics', quote: text });
  assert.equal((await readPaper(ai({ quote: 'We tested the cream on forty rabbits' }), 'T', text)).status, 'review');
  assert.equal((await readPaper(ai({}, 0.6), 'T', text)).status, 'review');
  assert.equal((await readPaper(ai({ new_animal_test: false }), 'T', text)).status, 'skip');
});

test('finds the sentence that names the company with animal testing', () => {
  const xml = "<body><p>We thank L'Oréal. In 1989 L’Oréal stopped animal testing for its finished products.</p><p>Others tested on animals.</p></body><ref-list><ref>L'Oréal and animal testing in the whole wide world.</ref></ref-list>";
  assert.deepEqual(sentences(xml, "L'Oréal"), ['In 1989 L’Oréal stopped animal testing for its finished products.']);
  assert.deepEqual(sentences('<p>Applicants were asked about animal testing in the survey we made.</p>', 'Lica'), []);
});

test('papers are stored once and a brand shows those of its owner', async () => {
  const db = openDb(':memory:'); db.seed({ name: 'Group', labs: ["L'Oreal"] }); db.seed({ name: 'Small', owner: 'Group' });
  db.set('small', { published: 1 }); let reads = 0;
  const library = { search: async (q) => (q.startsWith('(AFF:') ? [paper('1', 'We fed the mice a cream for ten days.'), paper('2', 'We fed the mice a cream.', at('University'))] : []), full: async () => '' };
  const ai = { json: async () => (reads++, { new_animal_test: true, quote: 'We fed the mice a cream', purpose: 'food' }), decide: async () => 0.99 };
  await findPapers({ brand: db.brand('group'), db, ai, library }); await findPapers({ brand: db.brand('group'), db, ai, library });
  assert.equal(reads, 1); assert.equal(brandView(db, 'small').science.lab, null, 'not shown before the search is finished');
  db.set('group', { checked_at: 1 });
  db.seed({ name: 'Small', owner: 'Group', owner_url: 'https://group.example/brands' }); assert.deepEqual({ ...listView(db).owners[0] }, { name: 'Group', url: 'https://group.example/brands' });
  const { lab } = brandView(db, 'small').science; assert.deepEqual([lab.name, lab.total, lab.purposes], ['Group', 1, { food: 1 }]);
});

test('robots.txt is followed', () => {
  assert.ok(allowed('', '/a')); assert.ok(!allowed('User-agent: *\nDisallow: /', '/a'));
  assert.ok(allowed('User-agent: x\nUser-agent: *\nDisallow: /a\nAllow: /a/policy', '/a/policy')); assert.ok(!allowed('User-agent: *\nDisallow: /*.html$', '/x.html'));
  assert.ok(allowed('User-agent: *\nDisallow: /\nUser-agent: fur-the-record\nDisallow: /cart', '/policy'));
});

test("today's page is read, and a refusal or another site is left alone", async () => {
  const db = openDb(':memory:'); db.seed({ name: 'Acme', pages: ['www.acme.com/animal-testing'] }); db.set('acme', { published: 1 });
  const facts = { stance: 'no_tests', stance_quote: 'We never test our products on animals', legal_exception: false, legal_quote: '', covers_others: false, others_quote: '', certifier: '', certifier_quote: '' };
  const ai = { json: async () => structuredClone(facts), decide: async () => 0.99 }, html = '<p>We never test our products on animals, and that is our policy.</p>';
  const go = (robots, page) => readToday({ brand: db.brand('acme'), db, ai, fetch: async (u) => (u.endsWith('robots.txt') ? new Response(robots) : page()), now: new Date('2026-12-24') });
  const moved = async (u) => (u.endsWith('robots.txt') ? new Response('') : u === 'https://www.acme.com/' ? new Response('<a href="/new/cruelty-free">Policy</a>', { headers: { 'content-type': 'text/html' } }) : u.endsWith('/new/cruelty-free') ? ok() : new Response('', { status: 404 }));
  const ok = () => new Response(html, { headers: { 'content-type': 'text/html' } });
  assert.equal(await go('User-agent: *\nDisallow: /', ok), false);
  assert.equal(await go('', () => new Response('', { status: 403 })), false);
  assert.equal(await go('', () => new Response(null, { status: 302, headers: { location: 'https://evil.example/animal-testing' } })), false);
  assert.equal(await go('', ok), true);
  const v = brandView(db, 'acme');
  db.seed({ name: 'Acme', domains: ['acme.com'], pages: ['www.acme.com/old-animal-policy'] }); db.run('DELETE FROM captures');
  assert.equal(await readToday({ brand: db.brand('acme'), db, ai, fetch: moved }), true, 'follows the link on the home page');
  assert.equal(db.get('SELECT url FROM captures').url, 'https://www.acme.com/new/cruelty-free'); assert.deepEqual([v.step, v.versions[0].link, v.versions[0].live], [3, 'https://www.acme.com/animal-testing', true]);
});
