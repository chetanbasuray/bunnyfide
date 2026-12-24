import { history, settle, STEPS } from './rules.js';
import { surt } from './archive.js';

const link = (ts, url) => `https://web.archive.org/web/${ts}/${/^https?:/.test(url) ? url : 'https://' + url}`;

const versions = (db, slug) => settle(read(db, slug)).kept;
function read(db, slug) {
  return db.all("SELECT * FROM captures WHERE slug=? AND status='ok' ORDER BY ts", slug).map((c) => {
    const f = JSON.parse(c.facts);
    const quotes = [f.stance_quote, f.legal_exception && f.legal_quote, f.covers_others && f.others_quote, f.certifier && f.certifier_quote].filter(Boolean);
    return { ts: c.ts, step: c.step, page: surt(c.url).replace(/\?.*/, ''), link: link(c.ts, c.url), certifier: f.certifier || null, quotes: quotes.filter((q, i) => !quotes.some((o, j) => j !== i && o.includes(q) && (o !== q || j < i))) };
  });
}

// Only brands that were read from start to end are shown. Half a history can look like the wrong light.
const SHOWN = 'published IS NOT NULL';

function card(db, b) {
  const { light, step, direction, years, last } = b.published ? history(versions(db, b.slug)) : { light: 'grey', step: null, direction: null, years: [] };
  return { slug: b.slug, name: b.name, aliases: JSON.parse(b.aliases), light, step, direction, years, last };
}

export function brandView(db, slug) {
  const b = db.get(`SELECT * FROM brands WHERE slug=? AND ${SHOWN}`, slug);
  if (!b) return null;
  const family = (q, ...a) => db.all(q, ...a).map((x) => { const { light, step, name, slug: s } = card(db, x); return { slug: s, name, light, step }; });
  const { kept: v, mentions } = settle(read(db, slug));
  return {
    ...card(db, b), changes: history(v).changes, versions: v, mentions, checked: b.published,
    owner: b.owner ? { ...family('SELECT * FROM brands WHERE slug=?', b.owner)[0], source: b.owner_url } : null,
    sisters: b.owner ? family('SELECT * FROM brands WHERE owner=? AND slug<>? ORDER BY name', b.owner, slug) : [],
    owns: family('SELECT * FROM brands WHERE owner=? ORDER BY name', slug),
    unsure: db.get("SELECT count(*) n FROM captures WHERE slug=? AND status='review'", slug).n,
    sources: db.all('SELECT kind,title,url,publisher,excerpt FROM sources WHERE slug=?', slug),
  };
}

export const listView = (db) => ({ brands: db.all(`SELECT * FROM brands WHERE ${SHOWN} ORDER BY name`).map((b) => card(db, b)), steps: STEPS });
