// Reads old pages from Common Crawl, an open archive made for programs, one request at a time.
// Its search service is often down, so this reads the published index files: a sorted list, searched by halving.
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';

// The project's first name, kept on purpose: archives know this reader by it.
const UA = 'fur-the-record/1.0 (open source; reads public policy pages)';
const DATA = 'https://data.commoncrawl.org/', LIST = 'https://index.commoncrawl.org/collinfo.json';
const CHUNK = 65_536, MANY = 12, END = '\uffff';
export class ArchiveError extends Error {}

// "www.brand.com/Animal" becomes "com,brand)/animal", the order the index is sorted in.
export function surt(url) {
  const [, host, path] = url.replace(/^https?:\/\//i, '').match(/^([^/?]*)(.*)$/);
  let p = path.toLowerCase().replace(/\/$/, '') || '/';
  try { p = decodeURIComponent(p); } catch { /* keep as it is */ }
  return `${host.toLowerCase().replace(/:\d+$/, '').replace(/^www\d*\./, '').split('.').reverse().join(',')})${p}`;
}

export function createArchive({ fetch = globalThis.fetch, now = Date.now, gap = 1000, waits = [10_000, 60_000, 180_000], cool = 600_000 } = {}) {
  let chain = Promise.resolve(), last = 0;
  async function once(url, range) {
    for (let i = 0; ; i++) {
      await sleep(Math.max(0, last + gap - Date.now()));
      let problem, wait = waits[i];
      try {
        const r = await fetch(url, { headers: { 'User-Agent': UA, ...(range && { Range: `bytes=${range[0]}-${range[1] - 1}` }) }, signal: AbortSignal.timeout(60_000) });
        if (r.status === (range ? 206 : 200)) { const body = Buffer.from(await r.arrayBuffer()); last = Date.now(); return { body, size: Number(r.headers.get('content-range')?.split('/')[1]) }; }
        await r.body?.cancel();
        if (r.status === 404 || r.status === 416) { last = Date.now(); return null; }
        problem = `status ${r.status}`;
        // Told to slow down: stay away for a while, or the block only gets longer.
        if (r.status === 429 || r.status === 403) wait = Math.max(cool, Number(r.headers.get('retry-after')) * 1000 || 0);
      } catch (e) { problem = e.name; }
      last = Date.now();
      if (i >= waits.length) throw new ArchiveError(`archive did not answer (${problem})`);
      console.warn(`archive: ${problem}, waiting ${Math.round(wait / 1000)} s`);
      await sleep(wait);
    }
  }
  const get = (url, range) => (chain = chain.catch(() => {}).then(() => once(url, range)));

  let list = null, listed = 0;
  const sizes = new Map(), firsts = new Map(); // where the halving has been, shared by all brands
  const keyOf = (line) => line.slice(0, line.indexOf(' '));
  async function firstKey(file, n) {
    const id = `${file}#${n}`;
    if (!firsts.has(id)) {
      const r = await get(DATA + file, [n * CHUNK, n * CHUNK + 8192]);
      if (!r) return null;
      sizes.set(file, r.size);
      const lines = r.body.toString('latin1').split('\n');
      firsts.set(id, keyOf(lines[n ? 1 : 0] ?? '') || END);
    }
    return firsts.get(id);
  }
  // Index blocks that may hold keys between lo and hi.
  async function blocks(crawl, lo, hi) {
    const file = `cc-index/collections/${crawl}/indexes/cluster.idx`;
    if ((await firstKey(file, 0)) === null) return [];
    let a = 0, b = Math.ceil(sizes.get(file) / CHUNK) - 1;
    while (a < b) { const m = Math.ceil((a + b) / 2); if ((await firstKey(file, m)) <= lo) a = m; else b = m - 1; }
    const r = await get(DATA + file, [a * CHUNK, Math.min((a + 2) * CHUNK, sizes.get(file))]);
    const lines = (r?.body.toString('latin1') ?? '').split('\n').slice(a ? 1 : 0, -1);
    return lines.filter((l, i) => keyOf(l) <= hi && (i + 1 >= lines.length || keyOf(lines[i + 1]) >= lo));
  }
  return {
    // Newest first. It grows once a month, so we ask once a day, and an old list will do when the service is down.
    async crawls() {
      if (list && now() - listed < 864e5) return list;
      const r = await get(LIST).catch((e) => { if (!list) throw e; });
      listed = now(); if (!r) return list ?? [];
      return list = JSON.parse(r.body).map(({ id }) => {
        const [, y, w] = id.match(/^CC-MAIN-(\d{4})-(\d\d)$/) ?? [];
        return { id, half: y ? y + (Number(w) > 26 ? 'b' : 'a') : null };
      });
    },
    // Every saved address of a site in one crawl. For very large sites only addresses that start with one of the paths.
    async rows(crawl, host, paths = []) {
      const root = surt(`${host}/`);
      let found = await blocks(crawl, root, root + END);
      if (found.length > MANY) {
        const some = new Set();
        for (const p of paths) for (const l of (await blocks(crawl, root + p, root + p + END)).slice(0, 3)) some.add(l);
        found = [...some];
      }
      const out = [];
      for (const l of found) {
        const [, file, offset, length] = l.split('\t');
        const r = await get(`${DATA}cc-index/collections/${crawl}/indexes/${file}`, [Number(offset), Number(offset) + Number(length)]);
        for (const row of r ? gunzipSync(r.body).toString().split('\n') : []) {
          if (!row.startsWith(root)) continue;
          const [key, ts] = row.split(' ', 2);
          try {
            const d = JSON.parse(row.slice(key.length + ts.length + 2));
            out.push({ key, ts, url: d.url, status: d.status, mime: d['mime-detected'] ?? d.mime, languages: d.languages, file: d.filename, offset: Number(d.offset), length: Number(d.length) });
          } catch { /* a damaged row */ }
        }
      }
      return out;
    },
    async page(c) {
      const r = await get(DATA + c.file, [c.offset, c.offset + c.length]);
      try { return r && unpack(r.body); } catch { return null; } // one damaged page must not stop a brand
    },
  };
}

// A stored page: gzip around an archive header, the site's own header, and the page.
export function unpack(gz) {
  const b = gunzipSync(gz, { maxOutputLength: 2e7 });
  const start = b.subarray(0, 5).toString() === 'WARC/' ? b.indexOf('\r\n\r\n') + 4 : b.indexOf('\n') + 1; // crawls before 2013 have one line
  let end = b.indexOf('\r\n\r\n', start), skip = 4;
  if (end < 0) { end = b.indexOf('\n\n', start); skip = 2; }
  if (end < 0) return '';
  const body = b.subarray(end + skip);
  const named = (b.subarray(start, end).toString('latin1') + body.subarray(0, 2048).toString('latin1')).match(/charset=["']?([\w-]+)/i)?.[1];
  try { return new TextDecoder('utf-8', { fatal: true }).decode(body); } catch { /* an older encoding */ }
  try { return new TextDecoder(/^utf-?8$/i.test(named ?? '') ? 'windows-1252' : named ?? 'windows-1252').decode(body); } catch { return body.toString('latin1'); }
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

export const flat = (s) => s.normalize('NFKC').toLowerCase().replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
export const onPage = (quote, text) => { const q = flat(quote ?? ''); return q.length >= 12 && flat(text).includes(q); };
