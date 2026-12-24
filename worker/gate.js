// The door. Nobody gets a page, a file or any data before Cloudflare Turnstile has checked that they are a person.
const DAY = 86_400, COOKIE = '__Host-person';
const text = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const key = (env) => crypto.subtle.importKey('raw', text.encode(env.GATE_KEY || crypto.randomUUID()), // no key set: no pass is ever valid
  { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
// The pass is tied to the browser it was given to.
const claim = (until, id, req) => text.encode(`${until}.${id}.${req.headers.get('User-Agent') ?? ''}`);
const HEADERS = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
const no = (error, status) => new Response(JSON.stringify({ error }), { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });

export async function pass(req, env, now = Date.now()) {
  const until = Math.floor(now / 1000) + DAY, id = crypto.randomUUID();
  return `${until}.${id}.${hex(await crypto.subtle.sign('HMAC', await key(env), claim(until, id, req)))}`;
}
// Gives the id of a valid pass, or null.
export async function holder(req, env, now = Date.now()) {
  const m = (req.headers.get('Cookie') ?? '').match(new RegExp(`(?:^|; )${COOKIE}=(\\d+)\\.([0-9a-f-]{36})\\.([0-9a-f]{64})(?:;|$)`));
  if (!m || Number(m[1]) * 1000 < now) return null;
  const sig = Uint8Array.from(m[3].match(/../g), (x) => parseInt(x, 16));
  return (await crypto.subtle.verify('HMAC', await key(env), sig, claim(m[1], m[2], req))) ? m[2] : null;
}

async function check(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await env.DOOR.limit({ key: ip })).success) return no('slow_down', 429);
  const token = (await req.text()).slice(0, 2100);
  if (!token) return no('check', 403);
  let r;
  try {
    r = await (await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }), signal: AbortSignal.timeout(10_000) })).json();
  } catch { return no('offline', 503); } // a check that cannot run lets nobody in
  if (!r.success || r.hostname !== env.SITE_HOST) return no('check', 403);
  return new Response(null, { status: 204, headers: { ...HEADERS, 'Set-Cookie': `${COOKIE}=${await pass(req, env)}; Path=/; Max-Age=${DAY}; Secure; HttpOnly; SameSite=Lax` } });
}

export async function guard(req, env, next) {
  const { pathname } = new URL(req.url);
  if (pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { ...HEADERS, 'Content-Type': 'text/plain' } });
  if (pathname === '/check' && req.method === 'POST') return check(req, env);
  const id = await holder(req, env);
  if (!id) return req.method === 'GET' && (req.headers.get('Accept') ?? '').includes('text/html') ? door(env) : no('check', 403);
  // A pass can be handed to a script, so one pass can only go as fast as a person.
  if (!(await env.PACE.limit({ key: id })).success) return no('slow_down', 429);
  const r = await next(), out = new Response(r.body, r);
  out.headers.set('X-Robots-Tag', HEADERS['X-Robots-Tag']);
  // Fonts and the 3D library never change, so the visitor's own browser may keep them. "private" keeps them out of shared caches.
  if (r.ok && /^\/(fonts|vendor)\//.test(pathname) && !/html/.test(r.headers.get('Content-Type') ?? '')) out.headers.set('Cache-Control', 'private, max-age=2592000');
  return out;
}

function door(env) {
  const n = crypto.randomUUID();
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark"><title>One quick check | Bunnyfide</title>
<style nonce="${n}">:root{color-scheme:light;--bg:#f5f5f5;--text:#231c20;--soft:#5c5358}@media(prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#141213;--text:#f0eeee;--soft:#b3abae}}:root[data-theme=dark]{color-scheme:dark;--bg:#141213;--text:#f0eeee;--soft:#b3abae}
body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--text);font:17px/1.6 system-ui,sans-serif}main{max-width:26rem;padding:32px 24px}h1{font-size:32px;line-height:1.15;font-weight:500;letter-spacing:-.02em;margin:0 0 12px}p{margin:0 0 24px;color:var(--soft)}.box{min-height:65px}#say{margin:16px 0 0}small{display:block;margin-top:24px;font-size:14px;color:var(--soft)}</style>
<script nonce="${n}">
const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t;
const say = (x) => { document.getElementById('say').textContent = x; };
async function enter(token) {
  if (!navigator.cookieEnabled) return say('Please allow cookies for this site. We need one to remember the check.');
  say('Opening the site');
  const r = await fetch('/check', { method: 'POST', body: token }).catch(() => null);
  if (r && r.ok) return location.reload();
  say(r && r.status === 429 ? 'Too many tries. Wait a minute, then reload this page.' : 'The check did not pass. Please try again.');
  if (!r || r.status !== 429) turnstile.reset();
}
function stuck() { say('The check did not finish. Reload the page to try again. If you block scripts, allow them for this site.'); return true; }
</script>
<script nonce="${n}" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script></head>
<body><main><h1>One quick check</h1><p>Bunnyfide is for people, so we keep bots out. This usually takes a second.</p>
<div class="box cf-turnstile" data-sitekey="${env.TURNSTILE_SITE_KEY}" data-callback="enter" data-error-callback="stuck"></div><p id="say" role="status"></p>
<noscript><p>Please turn on JavaScript. The check and the site both need it.</p></noscript>
<small>Cloudflare runs the check. We set one cookie, which remembers for a day that you passed.</small></main></body></html>`, { status: 403, headers: { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${n}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'nonce-${n}'; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` } });
}
