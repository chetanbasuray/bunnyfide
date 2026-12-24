// Serves the pages and keeps a copy of every finished brand in KV, so they open even when the server is off.
const JSON_HEADERS = { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };
const reply = (body, status = 200, cache = 'no-store') => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { ...JSON_HEADERS, 'Cache-Control': cache } });

const origin = (env, path, init = {}) => env.ORIGIN.fetch(`http://api:8080${path}`, {
  ...init, headers: { ...init.headers, 'x-ftr-token': env.ORIGIN_TOKEN }, signal: AbortSignal.timeout(init.method === 'POST' ? 95_000 : 15_000),
});

// Every ten minutes, if a brand was finished: refresh every page, because family lights appear on other brands too.
export async function copy(env) {
  const since = (await env.COPY.get('since')) ?? '0';
  const changed = JSON.parse(await ok(await origin(env, `/api/changed?since=${since}`)));
  if (!changed.length) return 0;
  const list = await ok(await origin(env, '/api/brands'));
  const pages = [['brands', list], ['reading', await ok(await origin(env, '/api/reading'))]];
  for (const { slug } of JSON.parse(list).brands) pages.push([`brand/${slug}`, await ok(await origin(env, `/api/brand/${slug}`))]);
  // The free plan allows 1000 writes a day, so only what differs is written.
  for (const [k, v] of pages) if ((await env.COPY.get(k)) !== v) await env.COPY.put(k, v);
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
      if (!kept && !/^line\/[a-z0-9-]{1,80}$/.test(path)) return reply({ error: 'not_found' }, 404);
      const saved = kept && (await env.COPY.get(path));
      if (saved) return reply(saved, 200, 'public, max-age=60');
      const r = await origin(env, `/api/${path}`, { headers: visitor });
      return reply(await r.text(), r.status);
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
  fetch: (req, env) => (new URL(req.url).pathname.startsWith('/api/') ? api(req, env) : env.ASSETS.fetch(req)),
  scheduled: (event, env, ctx) => ctx.waitUntil(copy(env)),
};
