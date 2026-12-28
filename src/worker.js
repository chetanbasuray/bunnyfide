// The researcher: one brand after another, for as long as the daily budget lasts.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { openDb, today } from './db.js';
import { createAI, BudgetError } from './ai.js';
import { createArchive, ArchiveError } from './archive.js';
import { createWeb } from './evidence.js';
import { researchBrand } from './research.js';
import { createLibrary, findPapers } from './papers.js';
import { readToday } from './today.js';

const file = process.env.DB ?? 'data/record.db';
const db = openDb(file);
const ai = createAI({ key: process.env.NEBIUS_API_KEY, db });
const library = createLibrary(), archive = createArchive(), web = createWeb({ key: process.env.TAVILY_API_KEY });
for (const b of JSON.parse(readFileSync(new URL('../data/brands.json', import.meta.url)))) db.seed(b);
const log = (t) => console.log(new Date().toISOString(), t);
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0)); // finished pages are already stored
const once = process.argv.includes('--once');

let saved;
for (;;) {
  // One copy a day, kept for a week.
  if (saved !== today()) { saved = today(); db.backup(`${file}.${new Date().getDay()}.bak`); }
  const due = db.due();
  if (due) {
    try {
      log(`${due.slug}: papers and today's page`);
      if (due.published) await readToday({ brand: due, db, ai }); // first, so a library that is down does not hold it up
      await findPapers({ brand: due, db, ai, library, log });
      db.set(due.slug, { checked_at: Date.now(), ...(due.published && { published: Date.now() }) });
    } catch (e) {
      log(`${due.slug}: ${e.message}`);
      if (!(e instanceof BudgetError)) db.set(due.slug, { checked_at: Date.now() - 29 * 864e5 }); // tomorrow again
      else { if (once) break; await sleep(10 * 60_000); }
    }
    continue;
  }
  const brand = db.next();
  if (!brand) { if (once) break; await sleep(15_000); continue; }
  try {
    log(`${brand.slug}: ${await researchBrand({ brand, db, ai, archive, web, log })} readable versions`);
  } catch (e) {
    if (e instanceof BudgetError) {
      log(e.message);
      db.set(brand.slug, { status: 'queued', progress: null });
      if (once) break;
      await sleep(10 * 60_000); continue;
    }
    // Try again later and let other brands go first. Stored pages are not read twice.
    // An archive that is down says nothing about the brand, so that never counts as failed.
    const tries = brand.tries + 1, over = tries >= 6 && !(e instanceof ArchiveError);
    log(`${brand.slug}: ${e.message}, try ${tries}`);
    db.set(brand.slug, { status: over ? 'failed' : 'queued', progress: null, tries: over ? 0 : tries, researched_at: Date.now(), retry_at: Date.now() + Math.min(tries, 8) * 15 * 60_000 });
  }
}
db.close();
