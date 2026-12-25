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
// The same table as four questions, for the page. "by" is the question that decided the colour.
export function asked(f) {
  const a = (yes, quote) => ({ yes: !!yes, quote: (yes && quote) || null });
  return {
    by: [0, 0, 1, 2, 3, 3][stepOf(f)],
    answers: f.stance === 'no_tests' ? [a(true, f.stance_quote), a(f.legal_exception, f.legal_quote), a(f.covers_others, f.others_quote), a(f.certifier, f.certifier_quote)] : [{ yes: false, quote: f.stance_quote }],
  };
}

const yearOf = (ts) => Number(ts.slice(0, 4));
const months = (ts) => yearOf(ts) * 12 + Number(ts.slice(4, 6));

// An old page says nothing about today, so a light needs a page from the last two years.
const FRESH = 24;

// An "About us" page that only says "we never test" is silent on suppliers and on the law, but the policy page may still say more.
// So silence on another page is a mention. It never counts as a weaker promise, and never as an exception that was dropped.
export function settle(versions) {
  const kept = [], mentions = [];
  for (const x of [...versions].sort((a, b) => a.ts.localeCompare(b.ts))) {
    const before = kept.at(-1);
    const silent = (x.step === 3 || x.step === 4) && before && x.page !== before.page && (before.step > x.step || before.step === 2);
    (silent ? mentions : kept).push(x);
  }
  return { kept, mentions };
}

// Two pages can differ without the promise having changed. "Weaker" is only said when the same page changed.
// "Stronger" also counts when the brand went from testing, or hoping to stop, to saying that it does not test.
const sure = (a, b) => a.page === b.page || (b.step > a.step && a.step <= 1);

// versions: [{ts, step, page}] with checked steps only, mentions already set aside.
// A year without a full policy can still be likely: the copies before and after say the same, or a short line that year still says it.
// Such a year gets "like", drawn softer. It is never the light of today.
export function history(versions, now = new Date(), mentions = []) {
  const v = [...versions].sort((a, b) => a.ts.localeCompare(b.ts));
  if (!v.length) return { light: 'grey', step: null, direction: null, years: [], changes: [] };
  const last = v.at(-1), thisYear = now.getUTCFullYear();
  const stale = thisYear * 12 + now.getUTCMonth() + 1 - months(last.ts) > FRESH;
  const before = v.filter((x) => months(last.ts) - months(x.ts) >= 36).at(-1);
  let direction = null;
  if (before) direction = last.step === before.step ? 'steady' : !sure(before, last) ? 'unclear' : last.step > before.step ? 'improving' : 'slipping';
  const stuck = last.step === 1 && !!before && v.filter((x) => months(x.ts) >= months(before.ts)).every((x) => x.step === 1);
  const years = [];
  for (let y = yearOf(v[0].ts); y <= thisYear; y++) {
    const of = v.filter((x) => yearOf(x.ts) === y);
    years.push({ year: y, step: of.length ? of.at(-1).step : null });
  }
  years.forEach((y, i) => {
    if (y.step != null) return;
    const a = years.slice(0, i).findLast((x) => x.step != null).step, b = years.slice(i).find((x) => x.step != null)?.step;
    if (a === b) Object.assign(y, { like: a, why: 'between' });
    else if (b == null && mentions.some((m) => yearOf(m.ts) === y.year)) Object.assign(y, { like: a, why: 'mention' });
  });
  const changes = v.slice(1).flatMap((x, i) => (x.step === v[i].step ? [] : [{ from: v[i].ts, to: x.ts, better: x.step > v[i].step, sure: sure(v[i], x) }]));
  return { light: stale ? 'grey' : STEPS[last.step].light, step: stale ? null : last.step, direction: stale ? null : stuck ? 'stuck' : direction, years, changes, last: { ts: last.ts, step: last.step } };
}
