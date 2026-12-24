import { history, STEPS } from './rules.js';

const link = (ts, url) => `https://web.archive.org/web/${ts}/${/^https?:/.test(url) ? url : 'https://' + url}`;

function versions(db, slug) {
  return db.all("SELECT * FROM captures WHERE slug=? AND status='ok' ORDER BY ts", slug).map((c) => {
    const f = JSON.parse(c.facts);
    const quotes = [f.stance_quote, f.legal_exception && f.legal_quote, f.covers_others && f.others_quote, f.certifier && f.certifier_quote].filter(Boolean);
    return { ts: c.ts, step: c.step, link: link(c.ts, c.url), certifier: f.certifier || null, quotes: quotes.filter((q, i) => !quotes.some((o, j) => j !== i && o.includes(q) && (o !== q || j < i))) };
  });
}
const judge = (db, slug) => history(versions(db, slug), { reported: Boolean(db.get('SELECT 1 FROM sources WHERE slug=? AND contradicts=1', slug)) });

export function card(db, b) {
  const h = judge(db, b.slug);
  return { slug: b.slug, name: b.name, status: b.status, light: h.light, step: h.step, direction: h.direction, years: h.years };
}

export function brandView(db, slug) {
  const b = db.brand(slug);
  if (!b || !['done', 'none'].includes(b.status) && !db.get("SELECT 1 FROM captures WHERE slug=? AND status='ok'", slug)) return null;
  const family = (q, ...a) => db.all(q, ...a).map((x) => { const { light, step, name, slug: s } = card(db, x); return { slug: s, name, light, step }; });
  return {
    ...card(db, b), history: judge(db, slug), versions: versions(db, slug), updated: b.updated_at,
    owner: b.owner ? { ...family('SELECT * FROM brands WHERE slug=?', b.owner)[0], source: b.owner_url } : null,
    sisters: b.owner ? family('SELECT * FROM brands WHERE owner=? AND slug<>? ORDER BY name', b.owner, slug) : [],
    owns: family('SELECT * FROM brands WHERE owner=? ORDER BY name', slug),
    unsure: db.get("SELECT count(*) n FROM captures WHERE slug=? AND status='review'", slug).n,
    sources: db.all('SELECT kind,title,url,publisher,excerpt,contradicts FROM sources WHERE slug=?', slug),
  };
}

export const listView = (db) => ({ brands: db.all("SELECT * FROM brands WHERE status IN ('done','none') OR slug IN (SELECT slug FROM captures WHERE status='ok') ORDER BY name").map((b) => card(db, b)), steps: STEPS });
