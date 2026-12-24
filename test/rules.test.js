import test from 'node:test';
import assert from 'node:assert/strict';
import { stepOf, history as at } from '../src/rules.js';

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

test('history: direction, gaps and changes', () => {
  const h = history([{ ts: '20201127000000', step: 5 }, { ts: '20120610000000', step: 2 }, { ts: '20121127000000', step: 5 }], '2021-03-01');
  assert.equal(h.light, 'green');
  assert.equal(h.direction, 'steady');
  assert.deepEqual(h.years[1], { year: 2013, step: null });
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
