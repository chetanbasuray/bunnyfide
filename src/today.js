// Once a month: the policy page as it is on the company's own website today. We follow robots.txt, and a site that refuses us is left alone.
import { createHash } from 'node:crypto';
import { passages, textOf, surt, SKIP } from './archive.js';
import { BudgetError } from './ai.js';
import { readPolicy, aboutOther } from './research.js';

const UA = 'fur-the-record/1.0', ME = 'fur-the-record';
const host = (u) => new URL(u).hostname.replace(/^www\./, '');

// The rules for us, or for everyone. The longest matching rule wins, as in RFC 9309.
export function allowed(robots, path) {
  const groups = []; let g = null, open = false;
  for (const line of robots.split(/\r?\n/)) {
    const [, k, v] = line.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/) ?? []; if (!k) continue;
    if (/^user-agent$/i.test(k)) { if (!open) groups.push(g = { who: [], rules: [] }); g.who.push(v.toLowerCase()); open = true; }
    else { open = false; if (g && v && /^(dis)?allow$/i.test(k)) g.rules.push([v, /^allow$/i.test(k)]); }
  }
  const mine = groups.filter((x) => x.who.includes(ME)), rules = (mine.length ? mine : groups.filter((x) => x.who.includes('*'))).flatMap((x) => x.rules);
  const hits = rules.filter(([v]) => new RegExp('^' + v.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\$(?!$)/g, '\\$')).test(path));
  return hits.sort((a, b) => b[0].length - a[0].length || b[1] - a[1])[0]?.[1] ?? true;
}

export async function readToday({ brand, db, ai, fetch = globalThis.fetch, now = new Date() }) {
  const { slug } = brand, pages = db.all("SELECT url, step FROM captures WHERE slug=? AND status='ok' ORDER BY (step=3), ts DESC", slug).map((c) => c.url);
  const policy = (u) => /animal|cruelty/i.test(u), secure = (u) => u.replace(/^(https?:\/\/)?/, 'https://');
  const urls = [...new Map([...pages, ...JSON.parse(brand.pages)].map((u) => [surt(u), secure(u)])).values()].sort((a, b) => policy(b) - policy(a)).slice(0, 5);
  const get = async (url) => {
    for (let i = 0; i < 5; i++) {
      const r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
      const to = r.status >= 300 && r.status < 400 && r.headers.get('location'); if (!to) return { r, url };
      const next = new URL(to, url); if (next.protocol !== 'https:' || next.port || host(next.href) !== host(url)) return null; // never follow a site somewhere else
      url = next.href;
    }
    return null;
  };
  // Policies move. The home page often links to the new place.
  const home = JSON.parse(brand.domains)[0], tried = new Set();
  if (home) urls.push(`https://www.${home.replace(/^www\./, '')}/`);
  for (const u of urls) {
    if (tried.has(u)) continue; tried.add(u);
    try {
      const { hostname, port, origin } = new URL(u); if (port || !/\.[a-z]{2,}$/i.test(hostname)) continue;
      const rules = await get(`${origin}/robots.txt`);
      if (!rules || rules.r.status >= 500 || rules.r.status === 401 || rules.r.status === 403 || (rules.r.ok && !allowed(await rules.r.text(), new URL(u).pathname))) continue;
      const got = await get(u); if (!got?.r.ok || !/html/.test(got.r.headers.get('content-type') ?? '')) continue;
      const html = await got.r.text();
      if (new URL(got.url).pathname === '/') {
        if (u === urls.at(-1) && new URL(u).pathname === '/') urls.push(...[...html.matchAll(/<a\b[^>]*\bhref="([^"#]+)"/gi)].map((m) => URL.parse(m[1], got.url)?.href).filter((x) => x && policy(new URL(x).pathname) && !SKIP.test(x) && host(x) === host(got.url)).slice(0, 2));
        continue;
      }
      const text = passages(textOf(html)); if (!text) continue;
      const hash = createHash('sha1').update(text).digest('hex'), same = db.get('SELECT * FROM captures WHERE slug=? AND passages=? AND status=\'ok\' LIMIT 1', slug, `${hash}\n${text}`);
      const r = same ? { status: same.status, facts: JSON.parse(same.facts), step: same.step } : aboutOther(await readPolicy(ai, text), db.all('SELECT name FROM brands WHERE owner=?', slug).map((b) => b.name));
      if (r.status !== 'ok') continue;
      db.run('INSERT OR REPLACE INTO captures VALUES(?,?,?,?,?,?,?,?)', slug, got.url, now.toISOString().replace(/\D/g, '').slice(0, 14), `${hash}\n${text}`, r.step, JSON.stringify(r.facts), r.status, 'live');
      return true;
    } catch (e) { if (e instanceof BudgetError) throw e; } // a site that is down today is simply not read
  }
  return false;
}
