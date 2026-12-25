import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createArchive, surt, unpack, textOf, passages, onPage, ArchiveError } from '../src/archive.js';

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
test('addresses become index keys', () => {
  assert.equal(surt('https://www.Brand.co.uk/Animal-Testing/'), 'uk,co,brand)/animal-testing');
  assert.equal(surt('brand.com/'), 'com,brand)/');
  assert.equal(surt("usa.brand.com/l%27x"), "com,brand,usa)/l'x");
});
test('unpacks new and old records, in old encodings too', () => {
  const http = 'HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=iso-8859-1\r\n\r\n';
  assert.equal(unpack(gzipSync(Buffer.from(`WARC/1.0\r\nWARC-Type: response\r\n\r\n${http}caf\xe9`, 'latin1'))), 'café');
  assert.equal(unpack(gzipSync(Buffer.from(`http://a.com/ 1.2.3.4 20090101 text/html 9\n${http}hi`))), 'hi');
  assert.equal(unpack(gzipSync(Buffer.from(`WARC/1.0\r\n\r\n${http}é`))), 'é');
});

// A small copy of the real layout: sorted rows in blocks, and a list of the first key of every block.
function crawl(keys, per) {
  const files = {}, idx = []; let cdx = Buffer.alloc(0);
  for (let i = 0; i < keys.length; i += per) {
    const gz = gzipSync(keys.slice(i, i + per).map((k) => `${k} 20200101000000 ${JSON.stringify({ url: k, status: '200', mime: 'text/html', filename: 'w', offset: '0', length: '5' })}\n`).join(''));
    idx.push(`${keys[i]} 20200101000000\tcdx-0.gz\t${cdx.length}\t${gz.length}\t${idx.length + 1}\n`); cdx = Buffer.concat([cdx, gz]);
  }
  files['cluster.idx'] = Buffer.from(idx.join('')); files['cdx-0.gz'] = cdx;
  let n = 0;
  const fetch = async (url, { headers }) => {
    n++; const f = files[url.split('/').at(-1)]; if (!f) return new Response('', { status: 404 });
    const [a, b] = headers.Range.match(/\d+/g).map(Number);
    return a >= f.length ? new Response('', { status: 416 }) : new Response(f.subarray(a, b + 1), { status: 206, headers: { 'content-range': `bytes ${a}-${b}/${f.length}` } });
  };
  return { fetch, calls: () => n };
}
test('finds every page of a site, wherever it is in the index', async () => {
  const hosts = Array.from({ length: 3000 }, (_, i) => `com,site${String(i).padStart(5, '0')})/`);
  const keys = hosts.flatMap((h) => [h, `${h}animal`, `${h}zebra`]);
  const c = crawl(keys, 2), a = createArchive({ gap: 0, waits: [], fetch: c.fetch });
  for (const i of [0, 1, 777, 1500, 2998, 2999]) {
    const d = `site${String(i).padStart(5, '0')}.com`;
    assert.deepEqual((await a.rows('X', d)).map((r) => r.key), [hosts[i], `${hosts[i]}animal`, `${hosts[i]}zebra`], d);
  }
  assert.deepEqual(await a.rows('X', 'aaa.com'), []); assert.deepEqual(await a.rows('X', 'zzz.com'), []);
  assert.ok(c.calls() < 80);
});
test('a very large site is searched only at the given paths', async () => {
  const keys = ['com,a)/', ...Array.from({ length: 9000 }, (_, i) => `com,big)/p${String(i).padStart(5, '0')}`), 'com,big)/zoo/animal', 'com,c)/'];
  const c = crawl(keys, 3), a = createArchive({ gap: 0, waits: [], fetch: c.fetch });
  assert.ok((await a.rows('X', 'big.com', ['zoo/'])).some((r) => r.key === 'com,big)/zoo/animal'));
  assert.ok(c.calls() < 40);
});
test('archive waits and retries, then gives up clearly', async () => {
  let n = 0; const list = JSON.stringify([{ id: 'CC-MAIN-2020-50' }, { id: 'CC-MAIN-2012' }]);
  const flaky = createArchive({ gap: 0, waits: [0, 0], fetch: async () => (++n < 3 ? new Response('', { status: 503 }) : new Response(list)) });
  assert.deepEqual(await flaky.crawls(), [{ id: 'CC-MAIN-2020-50', half: '2020b' }, { id: 'CC-MAIN-2012', half: null }]);
  const down = createArchive({ gap: 0, waits: [0], fetch: async () => new Response('', { status: 503 }) });
  await assert.rejects(down.crawls(), ArchiveError);
});
test('a rate limit means a long rest', async () => {
  let n = 0; const t = Date.now();
  const a = createArchive({ gap: 0, waits: [0], cool: 60, fetch: async () => (n++ ? new Response('[]') : new Response('', { status: 429 })) });
  assert.deepEqual(await a.crawls(), []);
  assert.ok(Date.now() - t >= 55);
});

test('the list of crawls is asked once a day, and an old one is used when the service is down', async () => {
  let up = true, asked = 0, time = 1e12;
  const a = createArchive({ gap: 0, waits: [], now: () => time, fetch: async () => { asked++; if (!up) throw new TypeError('down'); return new Response('[{"id":"CC-MAIN-2020-50"}]'); } });
  const first = await a.crawls(); await a.crawls(); assert.equal(asked, 1);
  up = false; time += 2 * 864e5; assert.deepEqual(await a.crawls(), first); assert.equal(asked, 2);
});
