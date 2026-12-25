// Google Lighthouse scores for our pages, with an invented brand. Fails when a page drops below the limits.
// It runs here because the live site lets no bot in. Pages go one at a time, or they would slow each other down.
import { execFile } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { openDb } from '../src/db.js';
import { createApp } from '../src/server.js';

const LIMIT = { performance: 80, accessibility: 100, 'best-practices': 100, seo: 100 };
const PAGES = [['/', 'phone'], ['/brand/softpaw', 'phone'], ['/sources', 'phone'], ['/', 'desktop'], ['/brand/softpaw', 'desktop']];

const db = openDb(':memory:'); db.seed({ name: 'Softpaw', domains: ['softpaw.example'], pages: [] }); db.set('softpaw', { published: 1 });
const SAID = [[2010, 0, 'We test on animals when we have to.'], [2013, 2, 'We do not test on animals, except where the law requires it.'], [2017, 2, 'We do not test on animals, except where the law requires it.'], [2021, 4, 'We never test on animals, and nobody tests for us.'], [2026, 5, 'We never test on animals, and an independent group checks our suppliers.']];
for (const [year, step, quote] of SAID) db.run('INSERT INTO captures VALUES(?,?,?,?,?,?,?,?)', 'softpaw', 'https://softpaw.example/animals', `${year}0601000000`, `x\n${quote}`, step, JSON.stringify({ stance: 'no_tests', stance_quote: quote, ...(step ? {} : { stance: 'tests' }), legal_exception: step === 2, legal_quote: quote, covers_others: step > 3, others_quote: quote, certifier: step === 5 ? 'Certified Kind' : '', certifier_quote: quote, doubts: [] }), 'ok', 'x 0 0');

const app = createApp({ db, ai: {} }); await new Promise((r) => app.listen(0, r));
const base = `http://localhost:${app.address().port}`, run = promisify(execFile);
// GitHub's machines have no graphics card, so there the pages are scored without the 3D trail. Run this on a normal computer to include it.
async function score(path, device) {
  const { stdout } = await run('npx', ['--yes', 'lighthouse@13.9.1', base + path, '--quiet', '--output=json', `--only-categories=${Object.keys(LIMIT)}`, '--chrome-flags=--headless=new', ...(device === 'desktop' ? ['--preset=desktop'] : [])], { maxBuffer: 1e8, timeout: 120_000 });
  const { categories, audits } = JSON.parse(stdout), got = Object.keys(LIMIT).map((k) => Math.round(categories[k].score * 100));
  const low = Object.keys(LIMIT).filter((k, i) => !(got[i] >= LIMIT[k]));
  const why = low.flatMap((k) => categories[k].auditRefs.filter((r) => r.weight && audits[r.id].score < 0.9).map((r) => `${audits[r.id].title} ${audits[r.id].displayValue ?? ''} ${(audits[r.id].details?.items ?? []).map((i) => i.description ?? '').join(' ').slice(0, 300)}`.trim()));
  return { got, low, why };
}
const lines = ['| Page | Speed | Accessibility | Best practices | Search |', '|---|---|---|---|---|']; let bad = 0;
for (const [path, device] of PAGES) {
  let r = await score(path, device);
  if (r.low.length === 1 && r.low[0] === 'performance') r = await score(path, device); // a busy machine can spoil one speed run
  lines.push(`| ${path} on a ${device} | ${r.got.join(' | ')} |`);
  if (r.low.length) { bad++; console.error(`${path} on a ${device} is too low in ${r.low.join(', ')}: ${r.why.join('; ')}`); }
}
console.log(lines.join('\n')); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
app.close(); process.exit(bad ? 1 : 0);
