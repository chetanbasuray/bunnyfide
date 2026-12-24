// The colour table. Models only report facts; this file alone turns them into a light.
export const STEPS = [
  { light: 'red', name: 'Says it tests', says: 'The policy says it tests on animals or pays others to' },
  { light: 'red', name: 'Hopes to stop', says: 'The policy wants to end testing but does not say it has stopped' },
  { light: 'yellow', name: 'Except by law', says: 'No testing, except where the law or an authority requires it' },
  { light: 'yellow', name: 'Silent on suppliers', says: 'No testing by the brand, silent about suppliers and others' },
  { light: 'green', name: 'Says nobody tests', says: 'No testing by the brand, its suppliers or anyone acting for it' },
  { light: 'green', name: 'Says nobody tests, names a certifier', says: 'No testing by anyone, and the policy names an independent certifier' },
];

export function stepOf(f) {
  if (f.stance === 'tests') return 0;
  if (f.stance === 'wants_to_end') return 1;
  if (f.stance !== 'no_tests') return null;
  if (f.legal_exception) return 2;
  if (!f.covers_others) return 3;
  return f.certifier ? 5 : 4;
}

const yearOf = (ts) => Number(ts.slice(0, 4));
const months = (ts) => yearOf(ts) * 12 + Number(ts.slice(4, 6));

// An old page says nothing about today, so a light needs a page from the last two years.
const FRESH = 24;

// An "About us" page that only says "we never test" is silent on suppliers, but the policy page may still say more.
// So a weaker step that comes from silence on another page is a mention. It never counts as a weaker promise.
const NEAR = 36;
export function settle(versions) {
  const v = [...versions].sort((a, b) => a.ts.localeCompare(b.ts)), kept = [], mentions = [];
  const fuller = (x, y) => y.step > x.step && y.page !== x.page;
  v.forEach((x, i) => {
    const before = kept.at(-1), after = v.slice(i + 1).find((y) => fuller(x, y));
    const silent = (x.step === 3 || x.step === 4) && before && fuller(x, before)
      && (months(x.ts) - months(before.ts) <= NEAR || (after && months(after.ts) - months(x.ts) <= NEAR));
    (silent ? mentions : kept).push(x);
  });
  return { kept, mentions };
}

// versions: [{ts, step}] with checked steps only, mentions already set aside.
export function history(versions, now = new Date()) {
  const v = [...versions].sort((a, b) => a.ts.localeCompare(b.ts));
  if (!v.length) return { light: 'grey', step: null, direction: null, years: [], changes: [] };
  const last = v.at(-1), thisYear = now.getUTCFullYear();
  const stale = thisYear * 12 + now.getUTCMonth() + 1 - months(last.ts) > FRESH;
  const before = v.filter((x) => months(last.ts) - months(x.ts) >= 36).at(-1);
  let direction = null;
  if (before) direction = last.step > before.step ? 'improving' : last.step < before.step ? 'slipping' : 'steady';
  const stuck = last.step === 1 && !!before && v.filter((x) => months(x.ts) >= months(before.ts)).every((x) => x.step === 1);
  const years = [];
  for (let y = yearOf(v[0].ts); y <= thisYear; y++) {
    const of = v.filter((x) => yearOf(x.ts) === y);
    years.push({ year: y, step: of.length ? of.at(-1).step : null });
  }
  const changes = v.slice(1).flatMap((x, i) => (x.step === v[i].step ? [] : [{ from: v[i].ts, to: x.ts, better: x.step > v[i].step }]));
  return { light: stale ? 'grey' : STEPS[last.step].light, step: stale ? null : last.step, direction: stale ? null : stuck ? 'stuck' : direction, years, changes, last: { ts: last.ts, step: last.step } };
}
