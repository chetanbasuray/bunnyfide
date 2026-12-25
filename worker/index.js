import { guard } from './gate.js';

// Serves the pages and keeps a copy of every finished brand in KV, so they open even when the server is off. gate.js stands in front of all of it.
const JSON_HEADERS = { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
const reply = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' } });

const origin = (env, path, init = {}) => env.ORIGIN.fetch(`http://api:8080${path}`, {
  ...init, headers: { ...init.headers, 'x-ftr-token': env.ORIGIN_TOKEN }, signal: AbortSignal.timeout(init.method === 'POST' ? 95_000 : 6_000),
});

// Every ten minutes: copy the next finished brands, a few at a time because the free plan allows 50 requests to the server per run.
export async function copy(env) {
  const since = (await env.COPY.get('since')) ?? '0';
  const changed = JSON.parse(await ok(await origin(env, `/api/changed?since=${since}`))).slice(0, 20);
  if (!changed.length) return 0;
  const pages = [];
  for (const p of ['brands', 'reading', ...changed.map((b) => `brand/${b.slug}`)]) pages.push([p, await ok(await origin(env, `/api/${p}`))]);
  for (const [k, v] of pages) await env.COPY.put(k, v);
  await env.COPY.put('since', String(changed.at(-1).published));
  return changed.length;
}
async function ok(r) { if (!r.ok) throw new Error(`origin ${r.status}`); return r.text(); }

export async function api(req, env) {
  const url = new URL(req.url), path = url.pathname.slice(5);
  const visitor = { 'x-visitor': req.headers.get('CF-Connecting-IP') ?? 'unknown' };
  try {
    if (req.method === 'GET') {
      const kept = /^(brands|reading|brand\/[a-z0-9-]{1,80})$/.test(path);
      if (!kept && !/^(popular|line\/[a-z0-9-]{1,80})$/.test(path)) return reply({ error: 'not_found' }, 404);
      // The server knows best. The copy is for when it is off.
      const r = await origin(env, `/api/${path}`, { headers: { ...visitor, 'x-country': req.cf?.country ?? '' } }).catch(() => null);
      if (r && r.status < 500) return reply(await r.text(), r.status);
      const saved = kept && (await env.COPY.get(path));
      return saved ? reply(saved) : reply({ error: 'offline' }, 503);
    }
    if (req.method === 'POST' && ['request', 'ask', 'photo'].includes(path)) {
      if (Number(req.headers.get('Content-Length') ?? 0) > 4e6) return reply({ error: 'too_big' }, 413);
      const r = await origin(env, `/api/${path}`, { method: 'POST', headers: visitor, body: await req.arrayBuffer() });
      return reply(await r.text(), r.status);
    }
    return reply({ error: 'not_found' }, 404);
  } catch { return reply({ error: 'offline' }, 503); }
}

export default {
  fetch: (req, env) => guard(req, env, () => (new URL(req.url).pathname.startsWith('/api/') ? api(req, env) : env.ASSETS.fetch(req))),
  scheduled: (event, env, ctx) => ctx.waitUntil(copy(env)),
};
