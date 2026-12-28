import { agree, asked, clear, history, settle, stepOf, STEPS } from './rules.js';
import { surt } from './archive.js';

const link = (ts, url, warc) => (warc === 'live' ? url : `https://web.archive.org/web/${ts}/${/^https?:/.test(url) ? url : 'https://' + url}`);

// Reading a brand's copies together takes a moment, and a page shows every sister brand too. So the result is kept until a copy is added.
const kept = new WeakMap();
function read(db, slug) {
  if (!kept.has(db)) kept.set(db, new Map());
  const { n, top } = db.get('SELECT count(*) n, max(rowid) top FROM captures WHERE slug=?', slug), key = `${n} ${top}`, had = kept.get(db).get(slug);
  if (had?.key === key) return had.versions;
  const versions = readAll(db, slug);
  kept.get(db).set(slug, { key, versions });
  return versions;
}

function readAll(db, slug) {
  const copies = db.all("SELECT * FROM captures WHERE slug=? AND status IN ('ok','review') ORDER BY ts", slug).map((c) => ({ ...c, facts: JSON.parse(c.facts) })).filter((c) => c.status === 'ok' || (c.facts && clear(c.facts))), facts = agree(copies);
  return copies.map((c, i) => {
    const f = facts[i];
    const quotes = [f.stance_quote, f.legal_exception && f.legal_quote, f.covers_others && f.others_quote, f.certifier && f.certifier_quote].filter(Boolean);
    return { ts: c.ts, step: stepOf(f), approved: !!f.approved, page: surt(c.url).replace(/\?.*/, ''), link: link(c.ts, c.url, c.warc), live: c.warc === 'live', certifier: f.certifier || null, why: asked(f), quotes: quotes.filter((q, i) => !quotes.some((o, j) => j !== i && o.includes(q) && (o !== q || j < i))) };
  });
}

// Only brands that were read from start to end are shown. Half a history can look like the wrong light.
const SHOWN = 'published IS NOT NULL';

function card(db, b) {
  const s = b.published && settle(read(db, b.slug));
  const { light, step, direction, years, last } = s ? history(s.kept, undefined, s.mentions) : { light: 'grey', step: null, direction: null, years: [] };
  return { slug: b.slug, name: b.name, aliases: JSON.parse(b.aliases), light, step, direction, years, last };
}

export function brandView(db, slug) {
  const b = db.get(`SELECT * FROM brands WHERE slug=? AND ${SHOWN}`, slug);
  if (!b) return null;
  const family = (q, ...a) => db.all(q, ...a).map((x) => { const { light, step, name, slug: id } = card(db, x); return { slug: id, name, light, step }; });
  const { kept: v, mentions } = settle(read(db, slug));
  return {
    ...card(db, b), changes: history(v).changes, versions: v, mentions, checked: b.published,
    owner: b.owner ? { ...family('SELECT * FROM brands WHERE slug=?', b.owner)[0], source: b.owner_url } : null,
    sisters: b.owner ? family('SELECT * FROM brands WHERE owner=? AND slug<>? ORDER BY name', b.owner, slug) : [],
    owns: family('SELECT * FROM brands WHERE owner=? ORDER BY name', slug),
    unsure: db.all("SELECT facts FROM captures WHERE slug=? AND status='review'", slug).filter((c) => !clear(JSON.parse(c.facts) ?? {})).length,
    science: science(db, b),
    sources: db.all('SELECT kind,title,url,publisher,excerpt FROM sources WHERE slug=?', slug),
  };
}

// A brand inherits the papers of its owner's laboratory, and the page says whose they are.
function science(db, b) {
  const lab = b.labs !== '[]' ? b : b.owner && db.get("SELECT * FROM brands WHERE slug=? AND labs<>'[]'", b.owner);
  const q = (slug, kind) => db.all("SELECT year,title,journal,url,animal,purpose,quote FROM papers WHERE slug=? AND kind=? AND status='ok' ORDER BY year DESC, title", slug, kind);
  const own = lab && lab.checked_at ? q(lab.slug, 'own') : null, count = (k) => own.filter((p) => p.purpose === k).length;
  const others = [...q(b.slug, 'others'), ...(lab && lab !== b ? q(lab.slug, 'others') : [])];
  return {
    lab: own && { slug: lab.slug, name: lab.name, total: own.length, from: own.at(-1)?.year, to: own[0]?.year, purposes: Object.fromEntries(['cosmetics', 'medicine', 'food', 'other'].map((k) => [k, count(k)]).filter(([, n]) => n)), papers: own.slice(0, 60) },
    others: others.filter((p, i) => others.findIndex((x) => x.url === p.url) === i),
  };
}

export const listView = (db) => ({ brands: db.all(`SELECT * FROM brands WHERE ${SHOWN} ORDER BY name`).map((b) => card(db, b)), steps: STEPS,
  owners: db.all('SELECT DISTINCT o.name, b.owner_url url FROM brands b JOIN brands o ON o.slug=b.owner WHERE b.owner_url IS NOT NULL ORDER BY o.name, url') });
