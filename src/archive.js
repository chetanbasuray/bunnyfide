// Reads old pages from the Wayback Machine, one request at a time.
import { setTimeout as sleep } from 'node:timers/promises';

const UA = 'fur-the-record/1.0 (open source; reads public policy pages)';
export class ArchiveError extends Error {}

export function createArchive({ fetch = globalThis.fetch, gap = 4000, waits = [10_000, 60_000, 180_000], cool = 600_000 } = {}) {
  let chain = Promise.resolve(), last = 0;
  async function once(url) {
    for (let i = 0; ; i++) {
      await sleep(Math.max(0, last + gap - Date.now()));
      let problem, wait = waits[i];
      try {
        const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(45_000) });
        if (r.ok) { const t = await r.text(); last = Date.now(); return t; }
        if (r.status === 404 || r.status === 403 || r.status === 451) { last = Date.now(); return null; }
        problem = `status ${r.status}`;
        // Told to slow down: stay away for a while, or the block only gets longer.
        if (r.status === 429) wait = Math.max(cool, Number(r.headers.get('retry-after')) * 1000 || 0);
      } catch (e) { problem = e.name; }
      last = Date.now();
      if (i >= waits.length) throw new ArchiveError(`archive did not answer (${problem})`);
      console.warn(`archive: ${problem}, waiting ${Math.round(wait / 1000)} s`);
      await sleep(wait);
    }
  }
  const get = (url) => (chain = chain.catch(() => {}).then(() => once(url)));
  return {
    // Two captures a year at most: enough to see a change, light on the archive.
    async captures(url) {
      const q = new URLSearchParams({ url, output: 'json', fl: 'timestamp,original', filter: 'statuscode:200', collapse: 'timestamp:6', limit: '400' });
      const rows = JSON.parse((await get(`https://web.archive.org/cdx/search/cdx?${q}`)) || '[]').slice(1);
      return thin(rows.map(([ts, original]) => ({ ts, url: original })));
    },
    // Addresses that start with this, one row each. Fast, unlike a search of the whole domain.
    async under(prefix) {
      const q = new URLSearchParams({ url: `${prefix}*`, output: 'json', fl: 'original', filter: 'statuscode:200', collapse: 'urlkey', limit: '15' });
      q.append('filter', 'mimetype:text/html');
      const rows = JSON.parse((await get(`https://web.archive.org/cdx/search/cdx?${q}`)) || '[]').slice(1);
      return [...new Set(rows.map(([u]) => u.replace(/^https?:\/\//, '').replace(/:80\//, '/').replace(/[?#].*$/, '')))];
    },
    page: (ts, url) => get(`https://web.archive.org/web/${ts}id_/${url}`),
  };
}

export function thin(rows) {
  const half = new Map();
  for (const r of rows) {
    const k = r.ts.slice(0, 4) + (Number(r.ts.slice(4, 6)) > 6 ? 'b' : 'a');
    if (!half.has(k)) half.set(k, r);
  }
  return [...half.values()];
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', eacute: 'é', Eacute: 'É', reg: '®', trade: '™', hellip: '…', copy: '©' };
export const decode = (s) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
});
export const textOf = (html) => decode(html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, ' ').replace(/<\/?(p|div|li|h\d|br|td|tr|section)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' '))
  .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();

// Shop pages about animal prints and the like, never a policy.
export const SKIP = /product|\/p\/|print|\.(jpg|png|pdf)|vegan-?(brush|leather)/i;

const TOPIC = /animal|cruelty|vivisect/gi;
// Only the parts of the page near the topic go to a model.
export function passages(text, reach = 450, max = 6000) {
  const spans = [];
  for (const m of text.matchAll(TOPIC)) {
    const a = Math.max(0, m.index - reach), b = Math.min(text.length, m.index + reach);
    if (spans.length && a <= spans.at(-1)[1]) spans.at(-1)[1] = b; else spans.push([a, b]);
  }
  // Densest parts first when the page is long, then back in reading order.
  const score = ([a, b]) => (text.slice(a, b).match(/test(ed|ing|s)?\b/gi) ?? []).length;
  let left = max; const keep = [];
  for (const s of spans.sort((x, y) => score(y) - score(x))) { if (left <= 0) break; s[1] = Math.min(s[1], s[0] + left); left -= s[1] - s[0]; keep.push(s); }
  return keep.sort((x, y) => x[0] - y[0]).map(([a, b]) => text.slice(a, b)).join('\n[...]\n');
}

const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
export const onPage = (quote, text) => { const q = flat(quote ?? ''); return q.length >= 12 && flat(text).includes(q); };

// Links on an old home page that look like an animal-testing policy.
export function policyLinks(html, base) {
  const out = new Map();
  for (const m of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = textOf(m[2]), href = decode(m[1]);
    const hit = /animal|cruelty/i.test(href) || (/animal|cruelty/i.test(label) && label.length < 80);
    if (!hit || SKIP.test(href)) continue;
    try {
      const u = new URL(href.replace(/^https?:\/\/web\.archive\.org\/web\/\d+\w*\//, ''), base);
      if (/^https?:$/.test(u.protocol) && site(u.hostname) === site(new URL(base).hostname)) out.set(u.host.replace(/:80$/, '') + u.pathname + u.search, true);
    } catch { /* broken link on the page */ }
  }
  return [...out.keys()];
}
const site = (h) => h.split('.').slice(-2).join('.');
