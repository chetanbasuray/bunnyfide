import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/server.js';
import { ask } from '../src/ask.js';
import { BudgetError } from '../src/ai.js';

async function up(ai, opt = {}) {
  const db = openDb(':memory:'), app = createApp({ db, ai, ...opt });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = async (p, b, headers) => { const r = await fetch(base + p, { method: 'POST', body: b instanceof Uint8Array ? b : JSON.stringify(b), headers }); return [r.status, await r.json()]; };
  return { db, base, post, down: () => app.close() };
}

test('requests: real brands join the line once, nonsense does not, five a day', async () => {
  const s = await up({ decide: async (_, q, t) => (t === 'asdf' ? 0.01 : t === 'Hmm' ? 0.5 : 0.99) });
  assert.deepEqual((await s.post('/api/request', { name: 'asdf' }))[1], { error: 'not_a_brand' });
  assert.deepEqual((await s.post('/api/request', { name: 'Hmm' }))[1], { error: 'not_sure' });
  for (let i = 0; i < 5; i++) assert.equal((await s.post('/api/request', { name: `Brand ${i}` }))[1].place, i + 1);
  assert.deepEqual(await s.post('/api/request', { name: 'Brand 6' }), [429, { error: 'enough_today' }]);
  assert.equal((await s.post('/api/request', { name: 'BRAND 0' }))[0], 200);
  assert.equal(s.db.line()[0].wanted, 1);
  s.db.seed({ name: 'Big Group' }); s.db.seed({ name: 'Small', owner: 'Big Group' });
  const line = async () => (await (await fetch(`${s.base}/api/line/small`)).json()).owner;
  assert.equal(await line(), null, 'an owner without a result is not offered');
  s.db.set('big-group', { published: 1 }); assert.deepEqual(await line(), { slug: 'big-group', name: 'Big Group' });
  s.down();
});

test('bad input is refused, budget end says paused, token is required behind Cloudflare', async () => {
  const s = await up({ decide: async () => { throw new BudgetError('x'); } });
  assert.equal((await s.post('/api/ask', { question: '' }))[0], 400);
  assert.equal((await s.post('/api/photo', new Uint8Array([1, 2, 3])))[0], 415);
  assert.deepEqual(await s.post('/api/ask', { question: 'Who owns it?' }), [503, { error: 'paused' }]);
  assert.equal((await fetch(s.base + '/%2e%2e/package.json')).status, 404);
  assert.equal((await fetch(s.base + '/api/brand/none')).status, 404);
  s.down();
  const t = await up({}, { token: 'secret' });
  assert.equal((await fetch(t.base + '/api/brands')).status, 403);
  assert.equal((await fetch(t.base + '/api/brands', { headers: { 'x-ftr-token': 'secret' } })).status, 200);
  t.down();
});

test('answers without a real source are dropped', async () => {
  const reading = [{ title: 'A', publisher: 'P', url: 'https://a', says: 'x' }, { title: 'B', publisher: 'P', url: 'https://b', says: 'y' }];
  const sentences = [{ text: 'good', sources: [2] }, { text: 'no source', sources: [] }, { text: 'made up', sources: [9] }, { text: 'unsupported', sources: [1] }];
  const ai = { decide: async (_, q) => (q.includes('unsupported') ? 0.1 : 0.95), json: async () => ({ sentences }) };
  const r = await ask({ question: 'q?', db: openDb(':memory:'), ai, web: { on: false }, reading });
  assert.deepEqual(r.sentences, [{ text: 'good', cites: [1] }]);
  assert.equal(r.sources[0].url, 'https://b');
  assert.equal((await ask({ question: 'q?', db: openDb(':memory:'), ai: { ...ai, json: async () => ({ sentences: [] }) }, web: { on: false }, reading })).status, 'no_source');
});

test('another spelling leads to the brand we have', async () => {
  const s = await up({ decide: async () => { throw new Error('no need to ask'); } });
  s.db.seed({ name: 'NYX Professional Makeup', aliases: ['NYX'] });
  assert.equal((await s.post('/api/request', { name: 'nyx' }))[1].slug, 'nyx-professional-makeup');
  s.down();
});
test('the best-known brands of a country come first, and an unknown country still gets a list', async () => {
  const s = await up({}), list = async (c) => (await fetch(`${s.base}/api/popular`, { headers: { 'x-country': c } })).json();
  const fr = await list('FR'), none = await list('XX');
  assert.equal(fr[1], 'yves-rocher'); assert.equal(new Set(fr).size, fr.length); assert.ok(none.length > 10); assert.deepEqual(await list('constructor'), none);
  s.down();
});
