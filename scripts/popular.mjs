// Which of our brands have the most products listed per country in Open Beauty Facts (open data, ODbL licence).
// Run by hand now and then: node scripts/popular.mjs. One request at a time, so it takes about two minutes.
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { slugify } from '../src/db.js';

const COUNTRIES = { all: '', FR: 'france', DE: 'germany', ES: 'spain', IT: 'italy', GB: 'united-kingdom', IE: 'ireland', US: 'united-states', CA: 'canada', MX: 'mexico', BR: 'brazil', AR: 'argentina', CL: 'chile', CO: 'colombia', PE: 'peru', PT: 'portugal', BE: 'belgium', NL: 'netherlands', LU: 'luxembourg', CH: 'switzerland', AT: 'austria', PL: 'poland', CZ: 'czech-republic', SK: 'slovakia', HU: 'hungary', RO: 'romania', BG: 'bulgaria', GR: 'greece', HR: 'croatia', RS: 'serbia', SI: 'slovenia', SE: 'sweden', NO: 'norway', DK: 'denmark', FI: 'finland', EE: 'estonia', LV: 'latvia', LT: 'lithuania', UA: 'ukraine', TR: 'turkey', MA: 'morocco', DZ: 'algeria', TN: 'tunisia', EG: 'egypt', ZA: 'south-africa', AE: 'united-arab-emirates', SA: 'saudi-arabia', IL: 'israel', IN: 'india', TH: 'thailand', VN: 'vietnam', MY: 'malaysia', SG: 'singapore', ID: 'indonesia', PH: 'philippines', JP: 'japan', KR: 'south-korea', HK: 'hong-kong', TW: 'taiwan', AU: 'australia', NZ: 'new-zealand' };
const LEAST = 3, KEEP = 25; // fewer products than this says nothing

const brands = JSON.parse(readFileSync(new URL('../data/brands.json', import.meta.url))), companies = new Set(brands.map((b) => b.owner));
const ours = new Map(brands.filter((b) => !companies.has(b.name)).flatMap((b) => [b.name, ...(b.aliases ?? [])].map((n) => [slugify(n), slugify(b.name)])));
const out = {};
for (const [code, country] of Object.entries(COUNTRIES)) {
  const url = `https://world.openbeautyfacts.org/facets/${country && `countries/${country}/`}brands.json`;
  let tags;
  for (let i = 0; i < 3 && !tags; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': 'fur-the-record/1.0' }, signal: AbortSignal.timeout(30_000) }); if (r.ok) tags = (await r.json()).tags; else await sleep(8000); } catch { await sleep(5000); }
  }
  const n = {};
  for (const t of tags ?? []) { const s = ours.get(slugify(t.name)); if (s) n[s] = (n[s] ?? 0) + t.products; }
  const top = Object.entries(n).filter(([, k]) => k >= LEAST).sort((a, b) => b[1] - a[1]).slice(0, KEEP);
  console.log(code, tags ? top.slice(0, 5).map((x) => x.join(' ')).join(', ') || 'too few products' : 'NO ANSWER');
  if (top.length) out[code] = top.map(([s]) => s);
  await sleep(1200);
}
writeFileSync(new URL('../data/popular.json', import.meta.url), `{\n${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
