import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { api, copy } from '../worker/index.js';
import { pass, holder } from '../worker/gate.js';

function env(routes) {
  const kv = new Map();
  return { kv, ORIGIN_TOKEN: 't', seen: [], COPY: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) },
    ORIGIN: { async fetch(u, i) { if (!routes) throw new Error('off'); const p = u.replace('http://api:8080', ''); this.last = i; const v = routes[p]; return new Response(JSON.stringify(v ?? { error: 'unknown' }), { status: v ? 200 : 404 }); } } };
}
const get = (p, i) => new Request('https://x' + p, i);

test('copies changed brands, then serves them while the server is off', async () => {
  const e = env({ '/api/changed?since=0': [{ slug: 'acme', published: 5 }], '/api/brands': { brands: [{ slug: 'acme' }, { slug: 'sister' }] }, '/api/reading': [], '/api/brand/acme': { name: 'Acme' }, '/api/brand/sister': { name: 'Sister' } });
  assert.equal(await copy(e), 1);
  assert.equal(e.kv.get('since'), '5');
  e.ORIGIN = env(null).ORIGIN;
  assert.deepEqual(await (await api(get('/api/brand/acme'), e)).json(), { name: 'Acme' });
  const r = await api(get('/api/ask', { method: 'POST', body: '{}' }), e);
  assert.deepEqual([r.status, await r.json()], [503, { error: 'offline' }]);
});
test('a failed copy does not move the marker', async () => {
  const e = env({ '/api/changed?since=0': [{ slug: 'acme', published: 5 }], '/api/brands': { brands: [{ slug: 'acme' }] }, '/api/reading': [] });
  await assert.rejects(copy(e)); assert.equal(e.kv.get('since'), undefined);
});
test('passes the real visitor address and hides internal routes', async () => {
  const e = env({ '/api/ask': { status: 'ok' } });
  await api(get('/api/ask', { method: 'POST', body: '{}', headers: { 'CF-Connecting-IP': '9.9.9.9', 'x-visitor': 'fake' } }), e);
  assert.equal(e.ORIGIN.last.headers['x-visitor'], '9.9.9.9'); assert.equal(e.ORIGIN.last.headers['x-ftr-token'], 't');
  assert.equal((await api(get('/api/changed?since=0'), e)).status, 404);
});

const UA = { 'User-Agent': 'Browser' };
const gated = (o) => ({ ...env({ '/api/brands': { brands: [] } }), GATE_KEY: 'k', TURNSTILE_SECRET: 's', SITE_HOST: 'x', PACE: { limit: async () => ({ success: true }) }, DOOR: { limit: async () => ({ success: true }) }, ASSETS: { fetch: async () => new Response('page') }, ...o });
test('without a pass nothing opens: no page, file or data', async () => {
  for (const p of ['/', '/brand/acme', '/app.js', '/index.html', '/api/brands', '/check']) for (const h of [{}, { Accept: 'text/html' }, { 'User-Agent': 'Googlebot' }, { Cookie: `__Host-person=9999999999.${crypto.randomUUID()}.${'0'.repeat(64)}` }]) {
    const r = await worker.fetch(get(p, { headers: h }), gated()); assert.equal(r.status, 403); assert.ok(!(await r.text()).includes('brands'));
  }
});
test('a pass opens the site, only in the same browser, for a day, at a human pace', async () => {
  const e = gated(), c = `a=1; __Host-person=${await pass(get('/', { headers: UA }), e)}`, req = (h) => get('/', { headers: { Cookie: c, ...h } });
  const r = await worker.fetch(req(UA), e); assert.deepEqual([r.status, await r.text()], [200, 'page']); assert.match(r.headers.get('X-Robots-Tag'), /noindex/);
  assert.equal(await holder(req({ 'User-Agent': 'curl' }), e), null);
  assert.equal(await holder(req(UA), { GATE_KEY: 'other' }), null);
  assert.equal(await holder(req(UA), e, Date.now() + 25 * 3600e3), null);
  assert.equal((await worker.fetch(req(UA), gated({ PACE: { limit: async () => ({ success: false }) } }))).status, 429);
});
test('a pass is only given after Turnstile says yes for this site', async (t) => {
  const ask = (answer) => { t.mock.method(globalThis, 'fetch', async () => { if (!answer) throw new Error('down'); return Response.json(answer); }); return worker.fetch(get('/check', { method: 'POST', body: 'token', headers: UA }), gated()); };
  assert.deepEqual([(await ask({ success: false })).status, (await ask({ success: true, hostname: 'evil' })).status, (await ask(null)).status], [403, 403, 503]);
  const r = await ask({ success: true, hostname: 'x' }); assert.equal(r.status, 204); assert.match(r.headers.get('Set-Cookie'), /HttpOnly; SameSite=Lax/);
});

test('fonts and the 3D library stay in the visitor\'s own browser, pages and data do not', async () => {
  const assets = { fetch: async (r) => new Response('x', { headers: { 'Content-Type': new URL(r.url).pathname.endsWith('.js') ? 'text/javascript' : 'text/html', 'Cache-Control': 'no-store' } }) };
  const e = gated({ ASSETS: assets }), Cookie = `__Host-person=${await pass(get('/', { headers: UA }), e)}`;
  const kept = async (p) => (await worker.fetch(get(p, { headers: { Cookie, ...UA } }), e)).headers.get('Cache-Control');
  assert.equal(await kept('/vendor/three.js'), 'private, max-age=2592000');
  for (const p of ['/', '/app.js', '/vendor/missing', '/api/brands']) assert.equal(await kept(p), 'no-store', p);
});
test('tells the server the country Cloudflare saw, not one the visitor sent', async () => {
  const e = env({ '/api/popular': ['acme'] }), r = get('/api/popular', { headers: { 'x-country': 'DE' } });
  assert.deepEqual(await (await api(Object.assign(r, { cf: { country: 'FR' } }), e)).json(), ['acme']);
  assert.equal(e.ORIGIN.last.headers['x-country'], 'FR');
});
