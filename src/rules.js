import { readFileSync } from 'node:fs';
import { flat, onPage } from './archive.js';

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

const RULED = JSON.parse(readFileSync(new URL('./rulings.json', import.meta.url)));
const FIELDS = [['legal_exception', 'legal_quote'], ['covers_others', 'others_quote'], ['certifier', 'certifier_quote']];

// "Never tested on animals and made with good ingredients" says nothing about who tests the ingredients.
export const aboutOthers = (quote) => {
  const q = quote.replace(/animal[- ](derived )?ingredients/gi, '');
  return /behalf|\bfor us\b|\b(others|anyone|any ?one else|third.part|suppliers?|vendors?|manufacturers?|commission|contract out|order|subcontract|through|directly or indirectly)\b/i.test(q)
    || /test\w*[^.]{0,90}\b(ingredients?|raw materials?|components|materials)\b|\b(ingredients?|raw materials?|materials)\b[^.]{0,60}\btest/i.test(q);
};

// The model was sometimes unsure about plain words like "nor do we ask others to test on our behalf". Those need no second look.
const PLAIN = /(\b(not|nor|never|no|or)\b|n[’']t\b).*\b(ask|commission|order|pay|authori[sz]ation|contract out|third part(y|ies)|behalf|anyone else|suppliers)\b/i;
export const clear = (f) => RULED.clear.some((x) => onPage(x, f.stance_quote) || onPage(x, f.others_quote)) || (f.doubts?.join() === 'covers_others: unsure' && PLAIN.test(f.others_quote));

// Each copy was read on its own, so the same sentence could count in one year and be missed in the next.
// Here a brand's copies are read together: a sentence gives the same answer on every copy that has it.
export function agree(copies) {
  const facts = copies.map(({ facts: f }) => {
    f = { ...f };
    if (f.stance === 'tests' && f.legal_exception && f.stance_quote === f.legal_quote) f.stance = 'no_tests'; // "we do not test, except where the law requires it"
    for (const [k, q] of FIELDS) if (f[k] && RULED.no[k].some((x) => onPage(x, f[q]))) f[k] = k === 'certifier' ? '' : false;
    if (f.covers_others && f.others_quote === f.stance_quote && !aboutOthers(f.others_quote)) f.covers_others = false;
    return f;
  });
  const texts = []; // flattened once per copy, because the list page reads every brand
  for (const [k, q] of FIELDS) {
    const known = [...new Map([...(RULED.yes[k] ?? []).map((x) => [x, true]), ...facts.filter((f) => f[k] && f[q]?.length >= 20).map((f) => [f[q], f[k]])])].map((x) => [flat(x[0]), x]);
    facts.forEach((f, i) => {
      if (f.stance !== 'no_tests' || f[k]) return;
      if (!known.length) return;
      const text = (texts[i] ??= flat(copies[i].passages)), hit = known.find(([x]) => text.includes(x));
      if (hit) [f[q], f[k]] = hit[1];
    });
  }
  // Leaping Bunny only approves a brand whose suppliers do not test either (leapingbunny.org, The Standard). So its approval answers that question too.
  const bunny = (q) => /leaping bunny|cruelty free international/i.test(q), approvals = [...new Set(facts.filter((f) => f.certifier && bunny(f.certifier_quote)).map((f) => f.certifier_quote))];
  facts.forEach((f, i) => {
    if (f.stance !== 'no_tests' || f.covers_others) return;
    const q = f.certifier && bunny(f.certifier_quote) ? f.certifier_quote : approvals.find((x) => onPage(x, copies[i].passages));
    if (q) Object.assign(f, { approved: true, covers_others: true, others_quote: q, certifier: f.certifier || 'Leaping Bunny', certifier_quote: f.certifier ? f.certifier_quote : q });
  });
  return facts;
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
// So silence on another page is a mention. If no full policy was seen again for two years, the newer page counts.
// A mention never counts as a weaker promise, and never as an exception that was dropped.
export function settle(versions) {
  const kept = [], mentions = [];
  for (const x of [...versions].sort((a, b) => a.ts.localeCompare(b.ts))) {
    const before = kept.at(-1);
    const silent = (x.step === 3 || x.step === 4) && before && x.page !== before.page && (before.step > x.step || before.step === 2);
    (silent ? mentions : kept).push(x);
  }
  const last = kept.at(-1), late = (x) => x.ts > last.ts && months(x.ts) - months(last.ts) > FRESH;
  return { kept: [...kept, ...mentions.filter(late)], mentions: mentions.filter((x) => !late(x)) };
}

// Two pages can differ without the promise having changed. "Weaker" is only said when the same page changed.
// "Stronger" also counts when the brand went from testing, or hoping to stop, to saying that it does not test.
const sure = (a, b) => a.page === b.page || (b.step > a.step && a.step <= 1);

// A page that no longer names its certifier still makes the same promise.
const same = (a, b) => a.step === b.step || (a.step === 5 && (b.step === 4 || (b.step === 3 && a.approved)));

// versions: [{ts, step, page, approved}] with checked steps only, mentions already set aside.
// A year without a full policy can still be likely: the copies before and after say the same, or a short line that year still says it.
// Such a year gets "like", drawn softer. It is never the light of today.
export function history(versions, now = new Date(), mentions = []) {
  const v = [...versions].sort((a, b) => a.ts.localeCompare(b.ts));
  if (!v.length) return { light: 'grey', step: null, direction: null, years: [], changes: [] };
  const last = v.at(-1), thisYear = now.getUTCFullYear();
  const stale = thisYear * 12 + now.getUTCMonth() + 1 - months(last.ts) > FRESH;
  const before = v.filter((x) => months(last.ts) - months(x.ts) >= 36).at(-1);
  let direction = null;
  if (before) direction = same(before, last) ? 'steady' : !sure(before, last) ? 'unclear' : last.step > before.step ? 'improving' : 'slipping';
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
  const changes = v.slice(1).flatMap((x, i) => (same(v[i], x) ? [] : [{ from: v[i].ts, to: x.ts, better: x.step > v[i].step, sure: sure(v[i], x) }]));
  return { light: stale ? 'grey' : STEPS[last.step].light, step: stale ? null : last.step, direction: stale ? null : stuck ? 'stuck' : direction, years, changes, last: { ts: last.ts, step: last.step } };
}
