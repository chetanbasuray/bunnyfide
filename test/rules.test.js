import test from 'node:test';
import assert from 'node:assert/strict';
import { agree, aboutOthers, asked, clear, stepOf, settle, history as at } from '../src/rules.js';

const history = (v, now = '2024-06-01') => at(v, new Date(now));

test('colour table', () => {
  const no = { stance: 'no_tests' };
  assert.equal(stepOf({ stance: 'tests' }), 0);
  assert.equal(stepOf({ stance: 'wants_to_end', certifier: 'PETA' }), 1);
  assert.equal(stepOf({ ...no, legal_exception: true, covers_others: true, certifier: 'PETA' }), 2);
  assert.equal(stepOf({ ...no, certifier: 'PETA' }), 3);
  assert.equal(stepOf({ ...no, covers_others: true }), 4);
  assert.equal(stepOf({ ...no, covers_others: true, certifier: 'PETA' }), 5);
  assert.equal(stepOf({ stance: 'unclear' }), null);
});

test('one sentence gives one answer on every copy that has it', () => {
  const ours = 'We do not test on animals and never ask others to do so on our behalf.', none = { stance: 'no_tests', stance_quote: ours, legal_exception: false, legal_quote: '', covers_others: false, others_quote: '', certifier: '', certifier_quote: '' };
  const steps = (...c) => agree(c.map(([facts, passages]) => ({ facts: { ...none, ...facts }, passages }))).map(stepOf);
  const law = 'We do NOT test our products on animals except where governments or laws require it.', pharma = 'If there is no alternative method available, the pharmaceuticals industry still has to test on animals by law.';
  assert.deepEqual(steps([{ covers_others: true, others_quote: ours }, ours], [{}, `Hello. ${ours}`], [{}, 'We do not test on animals.']), [4, 4, 3], 'a missed sentence counts, a sentence that is gone does not');
  assert.deepEqual(steps([{ stance: 'tests', stance_quote: law, legal_exception: true, legal_quote: law }, law]), [2], 'an exception for the law is never red');
  assert.deepEqual(steps([{ stance: 'tests', stance_quote: 'As a last resort we must test on animals.', legal_exception: true, legal_quote: law }, law]), [0]);
  assert.deepEqual(steps([{ legal_exception: true, legal_quote: pharma }, pharma]), [3], 'a law for another industry is not this brand');
  for (const q of [ours, 'We do not test our products or ingredients on animals.', 'Nor do our suppliers.']) assert.ok(aboutOthers(q), q);
  for (const q of ['Our products are vegan, cruelty-free and developed with effective ingredients.', 'Never tested on animals and contain no animal ingredients.']) assert.ok(!aboutOthers(q), q);
});

test('a Leaping Bunny approval covers suppliers, a PETA one does not', () => {
  const f = (certifier, certifier_quote, more) => ({ passages: certifier_quote, facts: { stance: 'no_tests', stance_quote: 'We never test on animals.', legal_exception: false, legal_quote: '', covers_others: false, others_quote: '', certifier, certifier_quote, ...more } });
  assert.deepEqual(agree([f('Leaping Bunny', 'We are Leaping Bunny certified.')]).map(stepOf), [5]);
  assert.deepEqual(agree([f('PETA', 'We are certified by PETA.')]).map(stepOf), [3]);
  const law = 'except where required by law in some countries'; assert.deepEqual(agree([f('Leaping Bunny', 'We are Leaping Bunny certified.', { legal_exception: true, legal_quote: law })]).map(stepOf), [2]);
});

test('plain words need no second look', () => {
  const f = (others_quote, doubts = ['covers_others: unsure']) => clear({ stance_quote: 'We do not test on animals.', others_quote, doubts });
  assert.ok(f('nor do we ask others to test on our behalf')); assert.ok(f('or commission any outside facility to conduct tests that involve the use of animals'));
  assert.ok(!f('Our global supply chain undergoes a rigorous audit to ensure all products comply.')); assert.ok(!f('and our ingredients have been selected based on strict criteria.'));
  assert.ok(!f('nor do we ask others to test on our behalf', ['stance: unsure', 'covers_others: unsure']));
});

test('a newer page replaces an old one after two years', () => {
  const v = (ts, step, page) => ({ ts, step, page });
  assert.deepEqual(settle([v('20230101', 2, 'policy'), v('20260101', 4, 'faq')]).kept.map((x) => x.step), [2, 4]);
  assert.deepEqual(settle([v('20250101', 2, 'policy'), v('20260101', 4, 'faq')]).kept.map((x) => x.step), [2]);
});

test('another page saying less is not called a weaker promise', () => {
  const v = (ts, step, page) => ({ ts, step, page }), one = (...x) => history(x), c = (h) => h.changes.map((x) => x.sure);
  assert.deepEqual(c(one(v('20200101', 4, 'about'), v('20240101', 2, 'ethics'))), [false]); assert.equal(one(v('20200101', 4, 'about'), v('20240101', 2, 'ethics')).direction, 'unclear');
  assert.deepEqual(c(one(v('20200101', 4, 'about'), v('20240101', 2, 'about'))), [true]);
  assert.deepEqual(c(one(v('20200101', 0, 'old'), v('20240101', 2, 'new'))), [true], 'from testing to not testing counts on any page');
  assert.deepEqual(c(one(v('20200101', 5, 'faq'), v('20240101', 4, 'faq'))), [], 'not naming the certifier is not a weaker promise');
  assert.deepEqual(c(one({ ...v('20200101', 5, 'faq'), approved: true }, v('20240101', 3, 'faq'))), [], 'the same when only the approval covered suppliers');
  assert.deepEqual(c(one(v('20200101', 2, 'us'), v('20200601', 0, 'uk'))), [false]);
});

test('the four questions say which one decided the colour', () => {
  const no = { stance: 'no_tests', stance_quote: 'We do not test.' };
  assert.deepEqual(asked({ stance: 'tests', stance_quote: 'We test.' }), { by: 0, answers: [{ yes: false, quote: 'We test.' }] });
  const law = asked({ ...no, legal_exception: true, legal_quote: 'Unless the law asks.', covers_others: false, others_quote: 'left over' });
  assert.equal(law.by, 1); assert.deepEqual(law.answers[1], { yes: true, quote: 'Unless the law asks.' }); assert.deepEqual(law.answers[2], { yes: false, quote: null });
  assert.equal(asked({ ...no, certifier: 'PETA' }).by, 2); assert.equal(asked({ ...no, covers_others: true }).by, 3);
});

test('history: direction, gaps and changes', () => {
  const h = history([{ ts: '20201127000000', step: 5 }, { ts: '20120610000000', step: 2 }, { ts: '20121127000000', step: 5 }], '2021-03-01');
  assert.equal(h.light, 'green');
  assert.equal(h.direction, 'steady');
  assert.deepEqual(h.years[1], { year: 2013, step: null, like: 5, why: 'between' });
  assert.equal(h.changes.length, 1);
  assert.equal(h.changes[0].better, true);
  assert.equal(history([{ ts: '20180101', step: 5 }, { ts: '20240101', step: 2 }]).direction, 'slipping');
});

test('history: promised but not moved, too short to judge, empty', () => {
  assert.equal(history([{ ts: '20180101', step: 1 }, { ts: '20240101', step: 1 }]).direction, 'stuck');
  assert.equal(history([{ ts: '20230101', step: 1 }, { ts: '20240101', step: 1 }]).direction, null);
  assert.equal(history([]).light, 'grey');
});

test('an old policy is never shown as the light of today', () => {
  const h = history([{ ts: '20130601', step: 5 }], '2026-12-24');
  assert.deepEqual([h.light, h.step, h.direction], ['grey', null, null]);
  assert.deepEqual(h.last, { ts: '20130601', step: 5 });
  assert.deepEqual(h.years.at(-1), { year: 2026, step: null });
  assert.equal(history([{ ts: '20250601', step: 5 }], '2026-12-24').light, 'green');
});

test('a shorter mention on another page is not a weaker promise', () => {
  const v = (ts, step, page) => ({ ts, step, page });
  const all = [v('20081001', 3, 'about'), v('20140401', 5, 'policy'), v('20171101', 3, 'article'), v('20191001', 5, 'policy'), v('20210101', 3, 'about'), v('20220101', 3, 'about'), v('20231201', 5, 'policy')];
  const { kept, mentions } = settle(all);
  assert.deepEqual(kept.map((x) => x.step), [3, 5, 5, 5]); assert.equal(mentions.length, 3);
  assert.deepEqual(settle([v('20200101', 5, 'policy'), v('20260101', 3, 'our-story')]).kept.map((x) => x.step), [5, 3], 'after two years the newer page counts');
  assert.deepEqual(settle([v('20200101', 2, 'policy'), v('20210101', 3, 'purpose'), v('20220101', 2, 'policy')]).kept.map((x) => x.step), [2, 2], 'silence does not drop an exception');
  // The same page getting shorter is a real change, and so is an exception on any page.
  assert.equal(settle([v('20200101', 5, 'policy'), v('20210101', 3, 'policy')]).mentions.length, 0);
  assert.equal(settle([v('20200101', 5, 'policy'), v('20210101', 2, 'faq')]).mentions.length, 0);
});

test('a year without a page is only called likely when the copies around it agree, or a short line repeats it', () => {
  const y = (v, m) => at(v, new Date('2024-06-01'), m).years.map((x) => x.step ?? (x.like != null ? `~${x.like}` : '-')).join(' ');
  assert.equal(y([{ ts: '20180101', step: 2 }, { ts: '20200101', step: 2 }, { ts: '20220101', step: 5 }]), '2 ~2 2 - 5 - -');
  assert.equal(y([{ ts: '20200101', step: 5 }], [{ ts: '20230101', step: 3 }]), '5 - - ~5 -');
  assert.equal(at([{ ts: '20200101', step: 5 }], new Date('2024-06-01'), [{ ts: '20240101', step: 3 }]).light, 'grey', 'likely is never the light of today');
});
