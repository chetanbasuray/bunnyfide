import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS brands(slug TEXT PRIMARY KEY, name TEXT NOT NULL, domains TEXT NOT NULL DEFAULT '[]', pages TEXT NOT NULL DEFAULT '[]', aliases TEXT NOT NULL DEFAULT '[]',
  owner TEXT, owner_url TEXT, seed INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'queued', progress TEXT, tries INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0, researched_at INTEGER, published INTEGER, updated_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS captures(slug TEXT, url TEXT, ts TEXT, passages TEXT, step INTEGER, facts TEXT, status TEXT, warc TEXT, PRIMARY KEY(slug, url, ts));
CREATE TABLE IF NOT EXISTS scans(slug TEXT, crawl TEXT, host TEXT, PRIMARY KEY(slug, crawl, host));
CREATE TABLE IF NOT EXISTS sources(slug TEXT, kind TEXT, title TEXT, url TEXT, publisher TEXT, excerpt TEXT, PRIMARY KEY(slug, url));
CREATE TABLE IF NOT EXISTS papers(slug TEXT, kind TEXT, id TEXT, status TEXT, year INTEGER, title TEXT, journal TEXT, url TEXT, animal TEXT, purpose TEXT, quote TEXT, PRIMARY KEY(slug, kind, id));
CREATE TABLE IF NOT EXISTS requests(slug TEXT, day TEXT, visitor TEXT, PRIMARY KEY(slug, day, visitor));
CREATE TABLE IF NOT EXISTS spend(day TEXT, pool TEXT, usd REAL NOT NULL, PRIMARY KEY(day, pool));
`;
export const slugify = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Same but for one letter added, missing or changed.
function oneOff(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + (a.length >= b.length)) === b.slice(i + (b.length >= a.length));
}
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;' + SCHEMA);
  const get = (q, ...a) => db.prepare(q).get(...a);
  const all = (q, ...a) => db.prepare(q).all(...a);
  const run = (q, ...a) => db.prepare(q).run(...a);

  // Columns added after the first version.
  for (const c of ["labs TEXT NOT NULL DEFAULT '[]'", 'checked_at INTEGER NOT NULL DEFAULT 0']) if (!all("SELECT 1 FROM pragma_table_info('brands') WHERE name=?", c.split(' ')[0]).length) db.exec(`ALTER TABLE brands ADD COLUMN ${c}`);

  // Visitors' requests first (most wanted first), then the starting list, then the oldest check.
  const LINE = `SELECT b.*, (SELECT count(*) FROM requests r WHERE r.slug=b.slug) AS wanted FROM brands b
    WHERE b.status IN ('queued','researching') ORDER BY (b.status='researching') DESC, wanted DESC, seed DESC, b.rowid`;
  return {
    get, all, run,
    close: () => db.close(),
    backup(path) { rmSync(path, { force: true }); run('VACUUM INTO ?', path); },
    brand: (slug) => get('SELECT * FROM brands WHERE slug=?', slug),
    // "NYX" and "MAC Cosmetics" are brands we already have.
    // People type "cover girl", "l oreal" and "maybeline". Exact names win, then spacing, then one wrong letter in a longer name.
    find(slug) {
      const rows = all('SELECT * FROM brands ORDER BY seed DESC, rowid'), names = (b) => [b.slug, ...JSON.parse(b.aliases)], bare = (x) => x.replaceAll('-', ''), me = bare(slug);
      return rows.find((b) => b.slug === slug) ?? rows.find((b) => names(b).includes(slug)) ?? rows.find((b) => names(b).some((n) => bare(n) === me))
        ?? (me.length >= 7 ? rows.find((b) => names(b).some((n) => oneOff(bare(n), me))) : undefined);
    },
    set(slug, fields) {
      const k = Object.keys(fields);
      run(`UPDATE brands SET ${k.map((x) => x + '=?').join(',')}, updated_at=? WHERE slug=?`, ...Object.values(fields), Date.now(), slug);
    },
    line: () => all(LINE),
    next(now = Date.now(), staleMs = 30 * 864e5) {
      return all(LINE).find((b) => b.retry_at <= now)
        ?? get("SELECT * FROM brands WHERE status IN ('done','none','failed') AND researched_at < ? AND retry_at <= ? ORDER BY researched_at LIMIT 1", now - staleMs, now);
    },
    // Papers and today's page: once a month, for companies with a laboratory and for every finished brand.
    due: (now = Date.now()) => get("SELECT * FROM brands WHERE (labs<>'[]' OR published IS NOT NULL) AND checked_at < ? ORDER BY published IS NULL, checked_at, rowid LIMIT 1", now - 30 * 864e5),
    seed(b) {
      run(`INSERT INTO brands(slug,name,domains,pages,owner,owner_url,aliases,labs,seed) VALUES(?,?,?,?,?,?,?,?,1) ON CONFLICT(slug) DO UPDATE SET
        name=excluded.name, domains=excluded.domains, pages=excluded.pages, owner=excluded.owner, owner_url=excluded.owner_url, aliases=excluded.aliases, labs=excluded.labs, seed=1`,
      slugify(b.name), b.name, JSON.stringify(b.domains ?? []), JSON.stringify(b.pages ?? []), b.owner ? slugify(b.owner) : null, b.owner_url ?? null, JSON.stringify((b.aliases ?? []).map(slugify)), JSON.stringify(b.labs ?? []));
    },
    // A daily changing hash, so an address can never be read back or followed to the next day.
    visitor: (ip, salt, now) => createHash('sha256').update(`${salt}|${today(now)}|${ip}`).digest('hex').slice(0, 16),
    newToday: (visitor, now) => get('SELECT count(*) n FROM requests WHERE visitor=? AND day=?', visitor, today(now)).n,
    want(slug, name, visitor, now) {
      run("INSERT OR IGNORE INTO brands(slug,name,updated_at) VALUES(?,?,?)", slug, name, Date.now());
      run('INSERT OR IGNORE INTO requests VALUES(?,?,?)', slug, today(now), visitor);
    },
    spent: (pool, day = today()) => get('SELECT coalesce(sum(usd),0) s FROM spend WHERE pool=? AND day=?', pool, day).s,
    spentTotal: () => get('SELECT coalesce(sum(usd),0) s FROM spend').s,
    addSpend: (pool, usd, day = today()) => run('INSERT INTO spend VALUES(?,?,?) ON CONFLICT(day,pool) DO UPDATE SET usd=usd+excluded.usd', day, pool, usd),
  };
}
