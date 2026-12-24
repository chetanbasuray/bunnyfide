import test from 'node:test';
import assert from 'node:assert/strict';
import { createArchive, thin, textOf, passages, onPage, policyLinks, ArchiveError } from '../src/archive.js';

test('keeps two captures a year', () => {
  assert.deepEqual(thin([{ ts: '20120101' }, { ts: '20120301' }, { ts: '20120801' }, { ts: '20130101' }]).map((r) => r.ts), ['20120101', '20120801', '20130101']);
});
test('page text drops scripts and decodes entities', () => {
  assert.equal(textOf('<script>animal</script><p>We don&#39;t test &amp; never will</p><p>L&rsquo;Or&eacute;al</p>'), "We don't test & never will\nL’Oréal");
  assert.equal(textOf('&#99999999999;ok'), 'ok');
});
test('a quote must really be on the page', () => {
  const page = 'We   don’t test our\nproducts on animals.';
  assert.ok(onPage("don't test our products on animals", page));
  assert.ok(!onPage('we never test our products', page));
  assert.ok(!onPage('test', page)); assert.ok(!onPage(null, page));
});
test('passages stay near the topic and within the limit', () => {
  const t = 'x '.repeat(3000) + 'not tested on animals ' + 'y '.repeat(3000);
  assert.ok(passages(t).includes('not tested on animals')); assert.ok(passages(t).length < 1000);
  assert.equal(passages('nothing here'), '');
  assert.ok(passages('animal testing '.repeat(2000)).length <= 6000);
});
test('finds policy links on the same site only', () => {
  const html = '<a href="/pages/animal-testing">Policy</a><a href="https://other.com/animal">x</a><a href="/faq">Is it cruelty free?</a><a href="/products/animal-print-bag">Bag</a>';
  assert.deepEqual(policyLinks(html, 'https://www.brand.com/'), ['www.brand.com/pages/animal-testing', 'www.brand.com/faq']);
});
test('archive waits and retries, then gives up clearly', async () => {
  let n = 0;
  const flaky = createArchive({ gap: 0, waits: [0, 0], fetch: async () => (++n < 3 ? new Response('', { status: 503 }) : new Response('hi')) });
  assert.equal(await flaky.page('2012', 'a.com'), 'hi');
  const down = createArchive({ gap: 0, waits: [0], fetch: async () => new Response('', { status: 503 }) });
  await assert.rejects(down.page('2012', 'a.com'), ArchiveError);
});
test('a rate limit means a long rest', async () => {
  let n = 0; const t = Date.now();
  const a = createArchive({ gap: 0, waits: [0], cool: 60, fetch: async () => (n++ ? new Response('hi') : new Response('', { status: 429 })) });
  assert.equal(await a.page('2012', 'a.com'), 'hi');
  assert.ok(Date.now() - t >= 55);
});
