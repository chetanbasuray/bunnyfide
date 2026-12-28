const main = document.getElementById('main');
const LIGHTS = { red: 'Red', yellow: 'Yellow', green: 'Green', grey: 'No data' };
const MARK = { red: 'M5 5l10 10M15 5L5 15', yellow: 'M4 10h12', green: 'M4 11l4 4 8-9' };
const ICON = {
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 10a3.500 3.500 0 100 7 3.500 3.500 0 000-7z',
  back: 'M15 6l-6 6 6 6',
};
let STEPS = [], brands = [], owners = [], popular = [], stop = () => {};

// Text always goes in as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return n;
}
function svg(d, cls, box = 24) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  s.setAttribute('viewBox', `0 0 ${box} ${box}`); s.setAttribute('aria-hidden', 'true'); if (cls) s.setAttribute('class', cls);
  p.setAttribute('d', d); s.append(p); return s;
}
const icon = (n) => svg(ICON[n], 'i');
const link = (href, ...kids) => el('a', { href, 'data-link': true }, ...kids);
const out = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
function pan(step, tag = 'span', props = {}) {
  const p = el(tag, { ...props, class: step == null ? 'pan empty' : `pan full s${step}` });
  if (step != null) p.append(svg(MARK[STEPS[step].light], '', 20));
  return p;
}
// One year of a brand: a colour, a softer colour when it is only likely, or grey.
const yearPan = (y, ...a) => { const p = pan(y?.step ?? y?.like ?? null, ...a); if (y?.like != null) p.classList.add('like'); return p; };
const yearName = (y) => (y?.step != null ? STEPS[y.step].name : y?.like != null ? `Likely ${lower(STEPS[y.like].name)}` : 'No saved page');
const lower = (s) => s[0].toLowerCase() + s.slice(1);
const yr = (ts) => ts.slice(0, 4);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const month = (ts) => `${MONTHS[ts.slice(4, 6) - 1]} ${yr(ts)}`;

const SAY = {
  paused: 'This part is paused because the AI budget for today is used up. Brand pages still work.',
  offline: 'This part is paused because the research server is off. Brand pages still work.',
  slow_down: 'That was a lot of questions in one hour. Try again a little later.',
  enough_today: 'You have added five new brands today, which is the daily limit. You can add more tomorrow.',
  not_a_brand: 'That does not look like a makeup or skincare brand. Check the spelling and try again.',
  not_sure: 'We could not tell if that is a makeup brand. Try the full name as it is printed on the product.',
  not_an_image: 'That file is not a photo we can read. Use a JPEG, PNG or WebP image.',
  too_big: 'That photo is too large. Try a smaller one.',
  bad_question: 'Write a question of up to 300 characters.',
  bad_name: 'Type a brand name of up to 60 characters.',
};
async function api(path, options) {
  let r; try { r = await fetch('/api/' + path, options); } catch { throw new Error('No connection. Check your internet and try again.'); }
  const d = await r.json().catch(() => ({}));
  if (d.error === 'check') { location.reload(); return new Promise(() => {}); } // the visit ran out, so the check at the door runs again
  if (!r.ok) throw Object.assign(new Error(SAY[d.error] ?? 'That did not work. Try again in a minute.'), { code: d.error, status: r.status });
  return d;
}
const post = (path, body) => api(path, { method: 'POST', body: body instanceof Blob ? body : JSON.stringify(body) });

// Theme: shows the other theme, never a "system" choice. Picking what the device uses goes back to following it.
const dark = matchMedia('(prefers-color-scheme: dark)'), themeButton = document.getElementById('theme');
const isDark = () => (document.documentElement.dataset.theme ?? (dark.matches ? 'dark' : 'light')) === 'dark';
function drawTheme() {
  themeButton.replaceChildren(icon(isDark() ? 'sun' : 'moon'));
  themeButton.setAttribute('aria-label', isDark() ? 'Use the light theme' : 'Use the dark theme');
}
themeButton.onclick = () => {
  const next = isDark() ? 'light' : 'dark';
  if ((next === 'dark') === dark.matches) { delete document.documentElement.dataset.theme; localStorage.removeItem('theme'); } else { document.documentElement.dataset.theme = next; localStorage.setItem('theme', next); }
  drawTheme();
};
dark.addEventListener('change', drawTheme);

/* Search */
const plain = (s) => s.normalize('NFKD').replace(/[^a-z0-9]/gi, '').toLowerCase();
function searchBox(start = '') {
  const input = el('input', { type: 'search', name: 'q', placeholder: 'Brand name', 'aria-label': 'Brand name', autocomplete: 'off', maxlength: 60, value: start, role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'options', 'aria-autocomplete': 'list' });
  const list = el('ul', { class: 'options', id: 'options', role: 'listbox', 'aria-label': 'Brands', hidden: true });
  const note = el('div', { class: 'note', role: 'status', hidden: true });
  const file = el('input', { type: 'file', accept: 'image/*', hidden: true });
  let hits = [], at = -1;
  const tell = (...k) => { note.hidden = !k.length; note.replaceChildren(...k); };
  function draw() {
    const q = plain(input.value);
    hits = q ? brands.filter((b) => [b.name, ...b.aliases].some((n) => plain(n).includes(q))).slice(0, 6) : []; at = Math.min(at, hits.length - 1);
    list.hidden = !hits.length; input.setAttribute('aria-expanded', String(!!hits.length));
    if (at >= 0) input.setAttribute('aria-activedescendant', `o${at}`); else input.removeAttribute('aria-activedescendant');
    list.replaceChildren(...hits.map((b, i) => el('li', { id: `o${i}`, role: 'option', 'aria-selected': String(i === at), onmousedown: (e) => { e.preventDefault(); go(`/brand/${b.slug}`); } }, dot(b.step), b.name)));
  }
  async function find(name) {
    const exact = brands.find((b) => [b.name, ...b.aliases].some((n) => plain(n) === plain(name))) ?? (at >= 0 ? hits[at] : null);
    if (exact) return go(`/brand/${exact.slug}`);
    if (!plain(name)) return input.focus();
    list.hidden = true; tell('Checking the name');
    try { const r = await post('request', { name }); go(`/brand/${r.slug}`); } catch (e) { tell(e.message); }
  }
  input.oninput = () => { at = -1; tell(); draw(); };
  input.onblur = () => { list.hidden = true; }; input.onfocus = draw;
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!hits.length) return; e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length + (at < 0 && e.key === 'ArrowUp' ? 1 : 0)) % hits.length; draw(); }
    if (e.key === 'Escape') list.hidden = true;
  };
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    tell('Reading the photo');
    try {
      const { brand } = await post('photo', await shrink(f));
      if (!brand) return tell('We could not read a brand name in that photo. Try again closer to the label, or type the name.');
      tell(`We read “${brand}”. Is that right?`, el('div', { class: 'row' }, el('button', { class: 'btn', type: 'button', onclick: () => { input.value = brand; at = -1; find(brand); } }, `Look up ${brand}`), el('button', { class: 'btn second', type: 'button', onclick: () => { tell(); input.focus(); } }, 'Type it instead')));
    } catch (e) { tell(e.message); }
  };
  return el('div', { class: 'find' },
    el('form', { role: 'search', onsubmit: (e) => { e.preventDefault(); find(input.value.trim()); } }, input,
      el('button', { class: 'icon', type: 'button', 'aria-label': 'Look up by photo', title: 'Look up by photo', onclick: () => file.click() }, icon('camera')), el('button', { class: 'btn' }, 'Look up'), file),
    list, note);
}
const dot = (step) => { const p = pan(step); p.style.cssText = 'width:24px;height:24px;border-radius:6px;flex:none'; return p; };
async function shrink(f) {
  let bmp; try { bmp = await createImageBitmap(f); } catch { throw new Error(SAY.not_an_image); }
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), c = el('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

const loaded = new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true })));
const painted = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50))));
const idle = () => loaded.then(painted).then(() => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 2000 }) : setTimeout(r, 200))));
/* The lipstick trail. It is decoration for a mouse or finger: the same years are in the buttons and tables below. */
// Without a graphics card the fur would freeze the whole page, so those visitors get the page without it.
let card;
const canDraw = () => (card ??= (() => { const g = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); const name = g?.getParameter(g.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? g.RENDERER) ?? ''; g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name); })());
function stage(years, onpick, ready) {
  const box = el('div', { class: 'stage' }); let r, at;
  box.year = (i) => { at = i; r?.year(i); };
  box.play = (y) => { years = y; at = undefined; r?.play(y); };
  box.alive = (yes) => { if (r) r.alive = yes; };
  if (!canDraw()) { queueMicrotask(() => box.remove()); return box; } // gone before the first paint, so nothing jumps
  // Text first: the trail waits until the page is there and the browser has nothing better to do.
  idle().then(() => import('/trail.js')).then((m) => {
    if (!box.isConnected) return;
    r = m.trail(); r.mount(box); r.play(years); r.onpick = onpick; if (at != null) r.year(at); ready?.();
  }).catch((e) => { console.warn('No 3D here:', e.message); box.remove(); });
  return box;
}

/* Home */
function home() {
  document.title = 'Bunnyfide';
  const shown = brands.filter((b) => b.years.length);
  // First one of the three best-known brands in the visitor's country, then the other known ones, then those with the most different promises.
  const kinds = (b) => new Set(b.years.map((y) => y.step)).size, rest = [...shown].sort((a, b) => kinds(b) - kinds(a) || b.years.length - a.years.length);
  const known = popular.map((s) => shown.find((b) => b.slug === s)).filter(Boolean); known.unshift(...known.splice(Math.floor(Math.random() * Math.min(3, known.length)), 1));
  const shelf = [...new Set([...known, ...rest])];
  const caption = el('p', { class: 'playing', 'aria-live': 'off' }); let turn = 0, timer;
  const say = (i) => { const b = shelf[turn], y = b.years[i]; caption.replaceChildren(link(`/brand/${b.slug}`, b.name), ` in ${y.year}: ${lower(yearName(y))}`); };
  const go = (i) => { trail.year(i); say(i); };
  const halt = () => { clearTimeout(timer); timer = null; trail.alive(false); play.textContent = 'Play the years'; };
  // One brand after the other, until somebody presses Stop.
  const run = (i) => { go(i); const end = i === shelf[turn].years.length - 1; timer = setTimeout(() => { if (!end) return run(i + 1); show(turn + 1); timer = setTimeout(() => run(0), 1600); }, end ? 3200 : 1000); };
  const start = () => { play.textContent = 'Stop'; trail.alive(true); run(0); };
  const show = (n) => { turn = n % shelf.length; trail.play(shelf[turn].years); say(shelf[turn].years.length - 1); };
  const trail = stage(shelf[0]?.years ?? [], (i) => { halt(); go(i); }, () => { if (shelf.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) { play.textContent = 'Stop'; trail.alive(true); timer = setTimeout(() => run(0), 1800); } });
  const play = el('button', { class: 'btn second', type: 'button', onclick: () => (timer ? halt() : start()) }, 'Play the years');
  const next = el('button', { class: 'btn second', type: 'button', onclick: () => { halt(); show(turn + 1); } }, 'Next brand');
  stop = halt; if (shelf.length) say(shelf[0].years.length - 1);
  main.replaceChildren(
    el('section', { class: 'hero' }, trail,
      el('h1', {}, 'What makeup brands promised about animal testing, year by year'),
      el('div', {}, el('p', {}, 'Look up a brand. You get a green, yellow or red light, the exact words it published, and every time those words changed.'), searchBox()),
      shelf.length ? el('div', { class: 'deck' }, caption, el('div', { class: 'row' }, play, shelf.length > 1 ? next : ''), el('p', { class: 'legend' }, 'Each lipstick is a year, with the newest in front. The further it is twisted up, the stronger the promise. A pale one is a year we did not see, between copies that say the same. A cap means we don’t know.')) : ''),
    shown.length ? palette(shown) : el('p', { class: 'quiet' }, 'The first brands are being researched. Look one up to move it to the front.'));
}
function palette(list) {
  const last = Math.max(...list.map((b) => b.years.at(-1).year)), first = Math.max(2008, Math.min(...list.map((b) => b.years[0].year)));
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const order = [...list].sort((a, b) => b.years.filter((y) => y.step != null).length - a.years.filter((y) => y.step != null).length);
  return el('section', { class: 'case fill', 'aria-label': 'All brands by year' },
    el('table', { class: 'tray' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }), years.map((y) => el('th', { scope: 'col', 'aria-label': y }, y % 2 === last % 2 ? `’${String(y).slice(2)}` : '')))),
      el('tbody', {}, order.map((b) => {
        const row = el('tr', {}, el('th', { scope: 'row' }, link(`/brand/${b.slug}`, b.name)), years.map((y, i) => {
          const of = b.years.find((x) => x.year === y), p = yearPan(of, 'span', { role: 'img', 'aria-label': yearName(of), title: `${y}: ${lower(yearName(of))}` });
          p.style.setProperty('--i', i); return el('td', {}, p);
        }));
        row.style.setProperty('--n', years.length); return row;
      }))),
    el('ul', { class: 'key' }, STEPS.map((s, i) => el('li', {}, pan(i), s.name)), el('li', {}, yearPan({ like: 5 }), 'Paler: likely the same, no copy from that year'), el('li', {}, pan(null), 'No saved page')));
}

/* Brand */
const TREND = { unclear: 'We read a different page three years earlier, so we can’t say if the promise changed', improving: 'Better than three years earlier', slipping: 'Weaker than three years earlier', steady: 'The same as three years earlier', stuck: 'Has hoped to stop for three years or more, and has not said it stopped' };
function story(b) {
  const c = b.changes.filter((x) => x.sure), other = b.changes.length - c.length, last = b.versions.at(-1);
  if (!b.changes.length) return `In every saved page we could read, from ${yr(b.versions[0].ts)} to ${yr(last.ts)}, the promise stayed the same.`;
  if (!c.length) return 'We read different pages over the years, and they do not say the same. That does not show that the promise itself changed.';
  const more = !other ? '' : ` ${other === 1 ? 'One other difference comes' : `${other} other differences come`} from reading a different page, so we don’t count ${other === 1 ? 'it' : 'them'}.`;
  const up = c.filter((x) => x.better).length, down = c.length - up;
  const at = (ts) => b.versions.find((v) => v.ts === ts);
  if (up && !down) return `The promise got stronger ${up === 1 ? 'once' : `${up} times`}${other ? `.${more}` : ` and never weaker. ${b.name} deserves credit for that.`}`;
  if (down && !up) return `The promise got weaker ${down === 1 ? `once, between ${month(c[0].from)} and ${month(c[0].to)}` : `${down} times`}.${more}`;
  return `The promise got stronger ${up === 1 ? 'once' : `${up} times`} and weaker ${down === 1 ? 'once' : `${down} times`}. It started at “${lower(STEPS[at(b.versions[0].ts).step].name)}” and ends at “${lower(STEPS[last.step].name)}”.${more}`;
}
async function brandPage(slug) {
  let b;
  try { b = await api(`brand/${slug}`); } catch (e) { return e.status === 404 ? waiting(slug) : problem(e.message); }
  document.title = `${b.name} and animal testing | Bunnyfide`;
  const family = [b.owner?.name && { ...b.owner, role: 'Owner' }, ...b.sisters.map((s) => ({ ...s, role: 'Same owner' })), ...b.owns.map((s) => ({ ...s, role: 'Owned brand' }))].filter(Boolean);
  const top = el('section', { class: 'head' },
    el('div', {}, el('h1', {}, b.name), el('div', { class: 'light' }, pan(b.step), el('div', {}, el('strong', {}, `${LIGHTS[b.light]}${b.step == null ? (b.last ? ' for today' : '') : `: ${lower(STEPS[b.step].name)}`}`), el('span', { class: 'quiet' }, b.step == null ? (b.last ? `Last known, ${month(b.last.ts)}: ${lower(STEPS[b.last.step].name)}` : 'No saved policy we could read') : TREND[b.direction] ?? 'Too little history to call a direction', b.versions.length ? ['. ', el('a', { href: '#why', class: 'whylink', onclick: (e) => { e.preventDefault(); lines.why(); } }, 'Why this colour?')] : ''))), signal(b)),
    b.versions.length ? el('div', {}, el('blockquote', {}, `“${b.versions.at(-1).quotes[0]}”`), el('p', { class: 'quiet small' }, `Its website in ${month(b.versions.at(-1).ts)}. `, out(b.versions.at(-1).link, b.versions.at(-1).live ? 'See the page' : 'See the saved page')))
      : el('p', { class: 'quiet' }, `We found no saved page where ${b.name} states its policy clearly. That tells you about our search. It does not count against the brand.`));
  const disc = b.versions.length ? stage(b.years, (i) => lines.pick(i)) : null, lines = disc && timeline(b, disc);
  if (disc) top.append(disc);
  main.replaceChildren(link('/', icon('back'), 'All brands'), top, lines ?? '', science(b),
    el('div', { class: 'two' },
      el('div', {}, b.changes.length ? changes(b) : '', askBox(b)),
      el('div', {},
        el('section', {}, el('h2', {}, 'Family'), family.length ? el('ul', { class: 'fam' }, family.map((f) => el('li', {}, pan(f.step), link(`/brand/${f.slug}`, f.name), el('span', { class: 'quiet' }, f.role)))) : el('p', { class: 'quiet small' }, 'We have not confirmed who owns this brand.'),
          family.length ? el('p', { class: 'quiet small' }, `Each brand keeps its own light. We found no public evidence either way on whether these brands share animal-test data. `, b.owner?.source ? out(b.owner.source, 'Source for the owner') : '') : ''),
        el('section', {}, el('h2', {}, 'Reporting and research'), sources(b.sources)),
        el('section', {}, el('h2', {}, 'See a mistake?'), el('p', { class: 'quiet small' }, b.unsure ? `${b.unsure} saved ${b.unsure === 1 ? 'page was' : 'pages were'} too unclear to use and ${b.unsure === 1 ? 'is' : 'are'} left out. ` : '', out(`https://github.com/chetanbasuray/bunnyfide/issues/new?title=${encodeURIComponent('Mistake: ' + b.name)}`, 'Report it on GitHub'))))));
  main.firstChild.className = 'back';
}
/* What scientists published, next to what the company says. A paper never changes the light. */
const USE = { cosmetics: 'cosmetics', medicine: 'medicine', food: 'food', other: 'something else' };
const papers = (n) => `${n} ${n === 1 ? 'paper' : 'papers'}`;
function signal({ science: { lab } }) {
  if (!lab) return '';
  const span = lab.from === lab.to ? `in ${lab.from}` : `from ${lab.from} to ${lab.to}`;
  return el('div', { class: 'light' }, el('span', { class: 'count', 'aria-hidden': 'true' }, lab.total),
    el('div', {}, el('strong', {}, lab.total ? `${papers(lab.total)} with animal tests` : 'No papers with animal tests found'), el('span', { class: 'quiet' }, lab.total ? `With an author from ${lab.name}, ${span}. ` : `We looked for papers with an author from ${lab.name} since 2008. `, el('a', { href: '#science', onclick: (e) => { e.preventDefault(); document.getElementById('science').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }, 'See what scientists published'))));
}
function science({ name, science: { lab, others } }) {
  if (!lab && !others.length) return '';
  const row = (p) => el('li', {}, out(p.url, p.title), el('div', { class: 'quiet small' }, [p.journal, p.year, p.animal && `tested on ${p.animal}`, p.purpose && `about ${USE[p.purpose]}`].filter(Boolean).join(', ')), el('q', {}, p.quote));
  const list = (all) => { const ul = el('ul', { class: 'src' }, all.slice(0, 5).map(row)), rest = all.slice(5); return [ul, rest.length ? el('button', { class: 'btn second', type: 'button', onclick: (e) => { const more = rest.map(row); ul.append(...more); e.target.remove(); more[0].querySelector('a').focus(); } }, `Show ${rest.length} more`) : '']; };
  return el('section', { class: 'science', id: 'science' }, el('h2', {}, 'What scientists published'),
    el('p', { class: 'quiet' }, 'A company describes itself in the best light, so we also read scientific papers. They don’t change the colour above.'),
    el('div', { class: 'pair' },
      lab ? el('section', {}, el('h3', {}, `By ${lab.name} scientists`),
        lab.total ? [el('p', { class: 'quiet small' }, `${papers(lab.total)} report new tests on mammals: ${Object.entries(lab.purposes).map(([k, n]) => `${n} about ${USE[k]}`).join(', ')}. ${lab.total > lab.papers.length ? `The newest ${lab.papers.length} are listed. ` : ''}A partner, such as a university, may have done the test. A paper does not show that a product you can buy was tested on animals.`), ...list([...lab.papers].sort((a, b) => (b.purpose === 'cosmetics') - (a.purpose === 'cosmetics') || b.year - a.year))]
          : el('p', { class: 'quiet small' }, 'We found no paper since 2008 with a company author and a new test on mammals. Companies do not publish every test, so this is no proof that there were none.')) : '',
      el('section', {}, el('h3', {}, 'By independent scientists'),
        others.length ? [el('p', { class: 'quiet small' }, `What open papers without a listed company author say about ${name}${lab && lab.name !== name ? ` or ${lab.name}` : ''} and animal testing. These are the authors’ words, and we have not checked them.`), ...list(others)]
          : el('p', { class: 'quiet small' }, `We found no open paper that says something specific about ${name} and animal testing.`))));
}
function sources(own) {
  const list = el('ul', { class: 'src' });
  const row = (s) => el('li', {}, out(s.url, s.title), el('div', { class: 'quiet small' }, `${s.publisher}`));
  list.append(...own.map(row));
  api('reading').then((r) => list.append(...r.map(row))).catch(() => {});
  return list;
}
/* Why this colour? The same four questions for every brand and every year we read. */
const ASKED = ['Does it say it does not test on animals?', 'Does it allow testing where the law requires it?', 'Does it include suppliers and others?', 'Does it name an independent certifier?'];
function why(v) {
  const { by, answers } = v.why, no = [v.step === 0 ? 'No, it says it tests' : 'No, it only hopes to stop', 'It names no exception', 'Not on this page', 'Not on this page'];
  const note = [null, /\bREACH\b/.test(answers[1]?.quote ?? '') && 'REACH is the EU law on the safety of chemicals.', /leaping bunny|cruelty free international/i.test(answers[2]?.quote ?? '') && 'Leaping Bunny only approves a brand if its suppliers don’t test either.', answers[3]?.yes && (v.step === 5 ? 'We have not asked the certifier.' : 'This only counts once the policy includes suppliers and has no exception for the law.')];
  const next = ['It can only turn yellow or green once the policy says the testing has stopped, so we ask nothing else.', 'It can only turn yellow or green once the policy says the testing has stopped, so we ask nothing else.',
    `Without the exception for the law it would be ${answers[2]?.yes ? 'green' : 'the lighter yellow, because we found nothing about suppliers'}.`, 'It would be green if the policy also included suppliers and others.', 'It would be the darkest green if the policy also named an independent certifier.', 'This is the strongest promise in our table.'][v.step];
  return el('div', {}, el('h3', {}, `Why ${STEPS[v.step].light}?`), el('p', {}, `${STEPS[v.step].says}${v.step === 5 ? `, ${v.certifier}` : ''}. `, out(v.link, v.live ? `Its website on ${Number(v.ts.slice(6, 8))} ${month(v.ts)}` : `Saved page from ${month(v.ts)}`)),
    el('ul', { class: 'asked' }, answers.map((a, i) => {
      const same = a.quote && answers.findIndex((x) => x.quote === a.quote);
      return el('li', {}, i === by ? pan(v.step) : el('span', { class: 'pan plain' }, svg(a.yes ? 'M4 10.5l4 4 8-9' : 'M5 5l10 10M15 5L5 15', '', 20)),
        el('div', {}, el('h4', {}, ASKED[i]), el('p', { class: 'yes' }, a.yes ? (i === 3 ? `Yes, ${v.certifier}` : 'Yes') : no[i], i === by && el('b', {}, ' (this decided the colour)')),
          a.quote && (same < i ? el('p', {}, 'The first quote says this too.'.replace('first', ['first', 'second', 'third'][same])) : el('q', {}, a.quote)), note[i] && el('p', {}, note[i])));
    })), el('p', { class: 'next' }, next));
}
function timeline(b, disc) {
  const when = el('div', { class: 'when', 'aria-live': 'polite' }), box = el('div', { class: 'wording', id: 'why' }, when), byYear = new Map(b.versions.map((v) => [Number(yr(v.ts)), v])), hints = new Map(b.mentions.map((v) => [Number(yr(v.ts)), v]));
  let timer; const buttons = b.years.map((y, i) => { const p = yearPan(y, 'button', { type: 'button', 'aria-label': `${y.year}: ${yearName(y)}`, onclick: () => { halt(); show(i); } }); p.style.setProperty('--i', i); return p; });
  const play = el('button', { class: 'btn', type: 'button' }, 'Play the years');
  function show(i) {
    buttons.forEach((x, j) => x.setAttribute('aria-pressed', String(i === j))); disc.year(i);
    const { year } = b.years[i], v = byYear.get(year), hint = hints.get(year);
    when.replaceChildren(String(year), el('span', { class: 'sr' }, `: ${yearName(b.years[i])}`));
    box.replaceChildren(when, v ? why(v)
      : hint ? el('div', {}, el('q', {}, hint.quotes[0]), el('p', {}, 'A short mention on another page. We did not find the full policy for this year, so ', b.years[i].like != null ? 'the paler colour repeats the last one we read. ' : 'it gets no colour. ', out(hint.link, `Saved page from ${month(hint.ts)}`)))
      : b.years[i].like != null ? el('div', {}, el('p', {}, `We have no copy from ${year}. The copies before and after it say the same: ${lower(STEPS[b.years[i].like].says)}.`))
      : el('div', {}, el('p', {}, 'We have no saved page we could read from this year. The policy may have been online anyway.')));
  }
  const halt = () => { clearInterval(timer); timer = null; play.textContent = 'Play the years'; };
  play.onclick = () => {
    if (timer) return halt();
    let i = 0; show(0); play.textContent = 'Stop';
    timer = setInterval(() => { if (++i >= buttons.length) return halt(); show(i); }, 1400);
  };
  // Start at the newest year with a policy, because that one can be explained.
  const newest = b.years.findIndex((y) => y.year === Number(yr(b.versions.at(-1).ts)));
  stop = halt; show(newest);
  const all = el('section', { class: 'case fill' }, el('div', { class: 'casehead' }, el('h2', {}, 'What it promised each year'), buttons.length > 1 ? play : ''), el('div', { class: 'years' }, buttons.map((p, i) => el('div', {}, p, el('span', {}, b.years[i].year)))), box);
  all.pick = (i) => { halt(); show(i); };
  all.why = () => { all.pick(newest); box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); };
  return all;
}
function changes(b) {
  const at = (ts) => b.versions.find((v) => v.ts === ts), said = (v) => v.quotes.map((q) => `“${q}”`).join(' ');
  return el('section', {}, el('h2', {}, 'How the words differ'), el('p', { class: 'quiet' }, story(b)), b.changes.map((c) => {
    const x = at(c.from), y = at(c.to);
    return el('div', { class: 'change' }, el('h3', {}, pan(x.step), pan(y.step), c.sure ? `${c.better ? 'Stronger' : 'Weaker'} by ${month(c.to)}` : `A different page says ${c.better ? 'more' : 'less'}, ${month(c.to)}`),
      el('dl', {}, el('dt', {}, yr(x.ts)), el('dd', {}, said(x), ' ', out(x.link, 'saved page')), el('dt', {}, yr(y.ts)), el('dd', {}, said(y), ' ', out(y.link, 'saved page'))));
  }));
}
function askBox(b) {
  const input = el('input', { maxlength: 300, 'aria-label': 'Your question', placeholder: b ? `Ask about ${b.name}` : 'Ask about animal testing' }), answer = el('div', { class: 'answer', 'aria-live': 'polite' }), send = el('button', { class: 'btn' }, 'Ask');
  async function go(q) {
    if (!q) return input.focus();
    input.value = q; send.disabled = true; answer.replaceChildren(el('p', { class: 'quiet' }, 'Reading the sources'));
    try {
      const r = await post('ask', { slug: b?.slug, question: q });
      if (r.status === 'off_topic') answer.replaceChildren(el('p', {}, 'We can only answer questions about cosmetics brands and animal testing.'));
      else if (r.status !== 'ok') answer.replaceChildren(el('p', {}, 'We could not find a reliable source that answers this.'));
      else answer.replaceChildren(el('p', {}, r.sentences.map((s) => [s.text, s.cites.map((n) => el('sup', {}, el('a', { href: r.sources[n - 1].url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Source ${n}` }, n))), ' '])), el('ol', {}, r.sources.map((s) => el('li', {}, out(s.url, s.title), `, ${s.publisher}`))));
    } catch (e) { answer.replaceChildren(el('p', {}, e.message)); }
    send.disabled = false;
  }
  const tries = b ? ['Did the promise change?', 'What does an exception for the law mean?'] : ['Is “cruelty free” a legal term?', 'Does the EU ban animal testing for cosmetics?'];
  return el('section', { class: 'ask' }, el('h2', {}, 'Ask a question'), el('p', { class: 'quiet small' }, 'AI writes the answer from the sources on this site. Sentences without a source are removed.'),
    el('form', { onsubmit: (e) => { e.preventDefault(); go(input.value.trim()); } }, input, send), el('div', { class: 'row tries' }, tries.map((t) => el('button', { class: 'btn second', type: 'button', onclick: () => go(t) }, t))), answer);
}

/* A brand we do not have yet */
async function waiting(slug) {
  let on = true; stop = () => { on = false; };
  const box = el('section', { class: 'wait', 'aria-live': 'polite' }); main.replaceChildren(box);
  let shown;
  while (on) {
    let s;
    try { s = await api(`line/${slug}`); } catch (e) {
      if (!on) return;
      if (e.status === 404) { document.title = 'Not here yet | Bunnyfide'; box.replaceChildren(el('h1', {}, 'We don’t have this brand yet'), el('p', { class: 'quiet' }, 'Look it up by name and we will add it to the research line.'), searchBox()); return; }
      box.replaceChildren(el('h1', {}, 'The research server is not answering'), el('p', { class: 'quiet' }, e.message)); return;
    }
    if (!on) return;
    if (s.shown) { await load(); return route(); }
    if (s.status === 'failed') { box.replaceChildren(el('h1', {}, `We could not finish ${s.name}`), el('p', { class: 'quiet' }, 'The web archive stopped answering, so we have no result. This says nothing about the brand. We will try again within a month.')); return; }
    const text = JSON.stringify(s);
    if (text !== shown) {
      shown = text; document.title = `${s.name}: being researched | Bunnyfide`;
      box.replaceChildren(el('h1', {}, s.status === 'researching' ? `Researching ${s.name}` : `We don’t have ${s.name} yet`),
        el('p', {}, s.status === 'researching' ? `Right now: ${s.progress ?? 'starting'}.` : `It is number ${s.place} in line. Brands that more people ask for go first.`),
        s.owner ? el('p', {}, `${s.name} belongs to ${s.owner.name}. `, link(`/brand/${s.owner.slug}`, `See what ${s.owner.name} promised`), ' while you wait.') : '',
        el('p', { class: 'quiet' }, 'We read old copies of its website one by one, slowly, so the web archive is not overloaded. This page updates by itself, and the result stays at this address.'), link('/', 'See finished brands'));
      box.lastChild.className = 'btn second';
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
}

/* Method */
function how() {
  document.title = 'How it works | Bunnyfide';
  const p = (...t) => el('p', {}, ...t);
  main.replaceChildren(el('article', { class: 'prose' },
    el('h1', {}, 'How it works'),
    p('In the US, “cruelty free” has no legal definition. A brand can change what it means by the words without telling anyone. Old copies of its website still show what it said before, so we read those.'),
    el('h2', {}, 'What the colours mean'), el('ul', { class: 'steps' }, STEPS.map((s, i) => el('li', {}, pan(i), el('div', {}, s.says))), el('li', {}, pan(null), el('div', {}, 'We found no saved page we could read. This is not a mark against the brand'))),
    p('Some pages only mention the subject, for example an “About us” page that says “we never test”. If the full policy says more, such a mention does not count as a weaker promise.'),
    p('Leaping Bunny only approves a brand if its suppliers don’t test on animals either, and it checks this. So a brand that names this approval counts as covering its suppliers. ', out('https://www.leapingbunny.org/Web/content/standard.aspx', 'Read its standard'), '.'),
    p('A paler colour marks a year that we did not see in full. Either the copies before and after it say the same, or a short line from that year repeats the promise. It is our best guess, and it never decides the light of today.'),
    p('The light needs a saved page from the last two years. If the newest one is older, we show no colour for today and say what the last known page said.'),
    p('A brand keeps its own light when its owner or a sister brand has another colour, and we show those next to it.'),
    el('h2', {}, 'From an old web page to a colour'),
    p('Common Crawl is an open archive that has kept dated copies of websites since 2008. For each brand we look for one copy of its policy per half year. The links open the closest copy in the Wayback Machine, so its date can differ a little from the one we read. Once a month we also read the policy on the brand’s own website, if the site allows it.'),
    p('A small, fast model, Nemotron 3.5 Lightning, decides if a page is about the policy at all. A larger one, Nemotron 3.5 Super VL, then picks out what the policy says and copies the exact words. Our code checks that those words are on the page, and the small model checks that they mean what the larger one said. If either check fails, that copy is left out.'),
    p('No model chooses a colour. A fixed table in our code does, and it is the table above. It comes down to four questions, and every brand page shows the answers for each year, with the brand’s own words. All models run on Nebius Token Factory. ', link('/ai', 'See everything we use AI for'), '.'),
    el('h2', {}, 'What scientists published'),
    p('Companies speak well of themselves, so we also search Europe PMC, a free library of scientific papers. We look for two things. The first is papers since 2008 with an author who works at the company, where the summary reports a new test on living mammals. The second is open papers by other scientists that say something specific about the company and animal testing.'),
    p('We show these papers beside the light and they never change it. A paper by a company scientist can be about a medicine or a food, and a partner may have done the test. We leave out studies on cells, older data, and fish embryos, which are often used to replace animal tests. We only count what the summary says, and at most the newest 400 papers we find per company.'),
    el('h2', {}, 'What this cannot tell you'),
    el('ul', {}, el('li', {}, 'What happens in a laboratory. We only see what companies and scientists publish.'), el('li', {}, 'Whether a certificate is still valid. The darkest green means the policy names a certifier. We have not asked the certifier.'), el('li', {}, 'Why a page is missing. A grey box means the archive has no copy we could read.'), el('li', {}, 'Everything a company says. A policy may also live in a report or on a page we did not find.'), el('li', {}, 'How often the AI misreads a page. We have not measured that yet, so open the saved page before you rely on a colour.')),
    p('A photo you upload is sent to the model to read the brand name and is not stored. When you look up a new brand we store its name and a scrambled visitor code that changes every day.'),
    el('div', { class: 'two' }), el('h2', {}, 'General reading'), sources([])));
  main.querySelector('.two').replaceWith(Object.assign(askBox(null)));
}
/* Where the data comes from */
function sourcesPage() {
  document.title = 'Our sources | Bunnyfide';
  const p = (...t) => el('p', {}, ...t), h = (t) => el('h2', {}, t);
  main.replaceChildren(el('article', { class: 'prose' },
    el('h1', {}, 'Our sources'),
    p('Everything on this site comes from pages and papers that anyone can open. Each quote links to the place it came from, so you can check it yourself.'),
    h('What brands said in the past'),
    p(out('https://commoncrawl.org/', 'Common Crawl'), ' is a non-profit that has kept copies of websites since 2008. We read old policy pages from its archive. This is where most of the colours come from.'),
    p('Its files are hard to open in a browser, so our links go to the closest copy in the ', out('https://web.archive.org/', 'Wayback Machine'), ', run by the Internet Archive. That copy can be from a slightly different day.'),
    h('What brands say today'),
    p('Once a month we look for the policy on the brand’s own website. We follow the rules each site sets for automated visitors, and we stay away from sites that refuse them. For those brands we only have older copies.'),
    h('What scientists published'),
    p(out('https://europepmc.org/', 'Europe PMC'), ' is a free library of life science papers. We use it to find papers with a company author, and papers by others that mention a brand and animal testing. For company papers we read the summary, not the full text.'),
    p(out('https://pmc.ncbi.nlm.nih.gov/', 'PubMed Central'), ', from the US National Library of Medicine, gives us the full text of open papers by independent scientists.'),
    h('Which brand you see first'),
    p(out('https://world.openbeautyfacts.org/', 'Open Beauty Facts'), ' is an open database of beauty products, filled in by volunteers under the ', out('https://opendatacommons.org/licenses/odbl/1-0/', 'ODbL licence'), '. We counted which brands have the most products listed per country. The home page starts with one of the top brands in the country your connection comes from. We do not store that country. It has no effect on any colour.'),
    h('Who owns which brand'),
    p('We show an owner only when we have a page that names the brand. We use the company’s own list of brands where we can.'),
    el('ul', {}, owners.map((o) => el('li', {}, `${o.name}: `, out(o.url, new URL(o.url).hostname.replace(/^www\./, ''))))),
    h('Rules and background'),
    p('These pages are about the whole industry. The question box can use them in its answers.'), sources([]),
    h('What we don’t use'),
    el('ul', {}, el('li', {}, 'News about single brands. We don’t search for it yet, so a brand page can miss something a newspaper reported.'), el('li', {}, 'Social media, reviews, blogs and tips. We can’t check them well enough.'), el('li', {}, 'What an AI model remembers about a brand’s policy. It may only use the text we give it.'), el('li', {}, 'Papers behind a paywall, beyond their free summary.')),
    h('Something missing or wrong?'),
    p('If you know a public page or paper we should read, please ', out('https://github.com/chetanbasuray/bunnyfide/issues/new', 'tell us on GitHub'), '. ', link('/how', 'How it works'), ' explains how a page becomes a colour.')));
}
/* How we use AI */
function aiPage() {
  document.title = 'How we use AI | Bunnyfide';
  const p = (...t) => el('p', {}, ...t), h = (t) => el('h2', {}, t);
  main.replaceChildren(el('article', { class: 'prose' },
    el('h1', {}, 'How we use AI'),
    p('AI reads old web pages for us, because there are too many to read by hand. It does not choose the colours, and it is not allowed to answer from memory.'),
    h('Reading a brand’s policy'),
    p('AI decides if a saved page is about animal testing, then picks out what the policy says and copies the exact words. Our code checks that those words really are on the page. A second AI model checks that they mean what the first one said. If a check fails, we leave out that point or the whole page.'),
    h('Answering your questions'),
    p('AI writes the answer from a list of sources we give it: the brand’s own pages, and journalism and research from publishers we chose. Every sentence must name its source, and a second model checks that the source supports it. Sentences that fail are removed. If nothing is left, we tell you we have no answer.'),
    h('Reading a photo'),
    p('When you upload a photo of a product, AI reads the brand name printed on it. It does nothing else with the photo.'),
    h('Adding a new brand'),
    p('When you ask for a brand we don’t have, AI checks that it is a real cosmetics brand. If we don’t know its website, AI suggests one, and our code checks that the brand’s name is on that site’s home page.'),
    h('Reading scientific papers'),
    p('AI reads the summary of each paper with a company author and decides if the study itself tested on living mammals, and what it was for. It must copy the words that show it, our code checks that they are there, and a second model has to agree. For papers by other scientists, AI picks the sentence that says something about the brand and animal testing.'),
    h('Sorting news and research'),
    p('When a search finds articles about a brand, AI decides if they are about that brand and animal testing. Only articles from publishers on our list can appear.'),
    h('What AI does not do'),
    el('ul', {}, el('li', {}, 'Choose a colour. A fixed table in our code does that. You can see it on ', link('/how', 'How it works'), '.'), el('li', {}, 'Write the quotes. They are the brand’s own words, or the scientists’ own words, copied from the page or paper.'), el('li', {}, 'Draw the record or the rabbit. Those are drawn by our code.')),
    h('What happens to what you send'),
    p('Your question, your photo or the name of a brand we don’t have goes to Nebius Token Factory, the service that runs the models. If we search the news to answer a question, the question also goes to Tavily, the search service. We do not store questions or photos on our server. Please leave personal details out of both.'),
    h('The models'),
    p('We use two open models made by NVIDIA. Nemotron 3.5 Super VL reads policies and photos and writes answers. Nemotron 3.5 Lightning is smaller and faster, and makes the yes or no checks.'),
    h('It can still be wrong'),
    p('We have not measured how often the AI misreads a page. Open the saved page before you rely on a colour. If you find a mistake, please ', out('https://github.com/chetanbasuray/bunnyfide/issues/new', 'report it on GitHub'), '.')));
}
const problem = (text) => main.replaceChildren(el('section', { class: 'wait' }, el('h1', {}, 'This page did not load'), el('p', {}, text), el('button', { class: 'btn', onclick: () => location.reload() }, 'Try again')));

async function load() { const [d, near] = await Promise.all([api('brands'), api('popular').catch(() => [])]); popular = near; STEPS = d.steps; brands = d.brands; owners = d.owners ?? []; }
async function route() {
  stop(); stop = () => {};
  const m = location.pathname.match(/^\/brand\/([a-z0-9-]+)\/?$/);
  if (m) await brandPage(m[1]); else if (location.pathname === '/how') how(); else if (location.pathname === '/ai') aiPage(); else if (location.pathname === '/sources') sourcesPage(); else home();
}
async function go(path) { history.pushState(null, '', path); await route(); scrollTo(0, 0); main.focus({ preventScroll: true }); }
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault(); go(a.getAttribute('href'));
});
addEventListener('popstate', route);
drawTheme();
load().then(route).catch((e) => problem(e.message));
