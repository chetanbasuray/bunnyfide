import test from 'node:test';
import assert from 'node:assert/strict';
import { api, copy } from '../worker/index.js';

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
  assert.ok(e.kv.has('brand/sister'));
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
