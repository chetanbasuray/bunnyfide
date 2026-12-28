import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, slugify } from './db.js';
import { createAI, BudgetError, verdict } from './ai.js';
import { createWeb } from './evidence.js';
import { brandView, listView } from './view.js';
import { ask, readPhoto } from './ask.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' };
export const NEW_PER_DAY = 5;
class Refuse extends Error { constructor(status, code) { super(code); this.status = status; } }

async function body(req, max) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Refuse(413, 'too_big'); parts.push(c); }
  return Buffer.concat(parts);
}
async function json(req) {
  let v; try { v = JSON.parse(await body(req, 4000)); } catch (e) { if (e instanceof Refuse) throw e; }
  if (!v || typeof v !== 'object') throw new Refuse(400, 'bad_request');
  return v;
}
const imageType = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.subarray(1, 4).toString() === 'PNG' ? 'image/png' : b.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null);

const POPULAR = JSON.parse(readFileSync(new URL('../data/popular.json', import.meta.url)));

export function createApp({ db, ai, web = createWeb({}), reading = [], token = '', salt = randomBytes(16).toString('hex'), perHour = 20 }) {
  const uses = new Map(); // AI questions and photos per visitor, this hour
  function limit(visitor) {
    const h = Math.floor(Date.now() / 36e5);
    if (uses.hour !== h) { uses.clear(); uses.hour = h; }
    const n = (uses.get(visitor) ?? 0) + 1;
    if (n > perHour) throw new Refuse(429, 'slow_down');
    uses.set(visitor, n);
  }
  const place = (slug) => {
    const b = db.brand(slug);
    if (!b) throw new Refuse(404, 'unknown');
    const line = db.line().map((x) => x.slug), o = b.owner && db.brand(b.owner);
    return { slug, name: b.name, shown: Boolean(b.published), status: b.status, progress: b.progress, place: line.indexOf(slug) + 1 || null, owner: o?.published ? { slug: o.slug, name: o.name } : null };
  };

  const routes = {
    'GET /api/brands': () => listView(db),
    'GET /api/reading': () => reading,
    // The best-known brands in the visitor's country, then the best-known ones anywhere. The country is used for this answer only.
    'GET /api/popular': (req) => [...new Set([...(Object.hasOwn(POPULAR, req.headers['x-country'] ?? '') ? POPULAR[req.headers['x-country']] : []), ...POPULAR.all])],
    'GET /api/health': () => ({ ok: true }),
    'GET /api/changed': (req, url) => db.all('SELECT slug, published FROM brands WHERE published > ? ORDER BY published', Number(url.searchParams.get('since')) || 0),
    async 'POST /api/request'(req, url, visitor) {
      const name = String((await json(req)).name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
      const slug = slugify(name);
      if (!slug || name.length > 60) throw new Refuse(400, 'bad_name');
      const known = db.find(slug);
      if (known?.published || known?.status === 'failed') return place(known.slug);
      if (!known) {
        if (db.newToday(visitor) >= NEW_PER_DAY) throw new Refuse(429, 'enough_today');
        limit(visitor);
        const v = verdict(await ai.decide('visitors', 'Is this the name of a real makeup, skincare or cosmetics brand?', name));
        if (v !== 'yes') throw new Refuse(422, v === 'no' ? 'not_a_brand' : 'not_sure');
      }
      db.want(known?.slug ?? slug, name, visitor);
      return place(known?.slug ?? slug);
    },
    async 'POST /api/ask'(req, url, visitor) {
      const { slug, question } = await json(req);
      const q = String(question ?? '').trim();
      if (q.length < 3 || q.length > 300) throw new Refuse(400, 'bad_question');
      limit(visitor);
      return ask({ slug: slug ? String(slug) : null, question: q, db, ai, web, reading });
    },
    async 'POST /api/photo'(req, url, visitor) {
      const bytes = await body(req, 4e6), type = imageType(bytes);
      if (!type) throw new Refuse(415, 'not_an_image');
      limit(visitor);
      return { brand: await readPhoto({ ai, type, bytes }) };
    },
  };

  return http.createServer(async (req, res) => {
    const send = (status, v) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(v)); };
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) {
        // Behind Cloudflare only our Worker knows the token, so nobody can fake the visitor address.
        if (token && req.headers['x-ftr-token'] !== token) throw new Refuse(403, 'forbidden');
        const ip = (token && req.headers['x-visitor']) || req.socket.remoteAddress;
        const route = routes[`${req.method} ${url.pathname}`];
        if (route) return send(200, await route(req, url, db.visitor(ip, salt)));
        const m = req.method === 'GET' && url.pathname.match(/^\/api\/(brand|line)\/([a-z0-9-]{1,80})$/);
        if (!m) throw new Refuse(404, 'not_found');
        const v = m[1] === 'line' ? place(m[2]) : brandView(db, m[2]);
        if (!v) throw new Refuse(404, 'unknown');
        return send(200, v);
      }
      if (req.method !== 'GET') throw new Refuse(405, 'not_allowed');
      const path = normalize(decodeURIComponent(url.pathname));
      const file = extname(path) ? join(PUBLIC, path) : join(PUBLIC, 'index.html');
      if (!file.startsWith(PUBLIC)) throw new Refuse(404, 'not_found');
      const data = await readFile(file).catch(() => { throw new Refuse(404, 'not_found'); });
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
      res.end(data);
    } catch (e) {
      if (e instanceof Refuse) return send(e.status, { error: e.message });
      if (e instanceof BudgetError) return send(503, { error: 'paused' });
      if (e instanceof URIError || e.code === 'ERR_INVALID_URL') return send(400, { error: 'bad_request' });
      console.error(e.message);
      send(502, { error: 'try_again' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb(process.env.DB ?? 'data/record.db');
  listView(db); // reads every brand once, so that no visitor has to wait for it
  const reading = JSON.parse(readFileSync(new URL('../data/reading.json', import.meta.url)));
  const port = Number(process.env.PORT ?? 8080);
  createApp({ db, reading, ai: createAI({ key: process.env.NEBIUS_API_KEY, db }), web: createWeb({ key: process.env.TAVILY_API_KEY }), token: process.env.ORIGIN_TOKEN })
    .listen(port, () => console.log(`http://localhost:${port}`));
}
