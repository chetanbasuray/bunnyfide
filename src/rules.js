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

// versions: [{ts, step}] with checked steps only. reported: reliable reporting contradicts the policy.
export function history(versions, { reported = false } = {}) {
  const v = [...versions].sort((a, b) => a.ts.localeCompare(b.ts));
  if (!v.length) return { light: 'grey', step: null, direction: null, years: [], changes: [] };
  const last = v.at(-1);
  const before = v.filter((x) => months(last.ts) - months(x.ts) >= 36).at(-1);
  let direction = null;
  if (before) direction = last.step > before.step ? 'improving' : last.step < before.step ? 'slipping' : 'steady';
  const stuck = last.step === 1 && !!before && v.filter((x) => months(x.ts) >= months(before.ts)).every((x) => x.step === 1);
  const years = [];
  for (let y = yearOf(v[0].ts); y <= yearOf(last.ts); y++) {
    const of = v.filter((x) => yearOf(x.ts) === y);
    years.push({ year: y, step: of.length ? of.at(-1).step : null });
  }
  const changes = v.slice(1).flatMap((x, i) => (x.step === v[i].step ? [] : [{ from: v[i].ts, to: x.ts, better: x.step > v[i].step }]));
  let light = STEPS[last.step].light;
  if (reported && light === 'green') light = 'yellow';
  return { light, step: last.step, direction: stuck ? 'stuck' : direction, years, changes, lastSeen: last.ts };
}
