// A record made of fur. Every ring is one year, from the oldest in the middle to today at the edge.
// The rabbit is the needle. Fur is drawn as many thin layers, each a little higher, with gaps between the hairs.
import { WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, InstancedBufferGeometry, InstancedBufferAttribute, RingGeometry, SphereGeometry, CircleGeometry, CylinderGeometry, PlaneGeometry, ShaderMaterial, MeshBasicMaterial, CanvasTexture, Vector2, Vector3, Vector4, Color, Raycaster, Plane, DoubleSide, SRGBColorSpace } from './vendor/three.js';

const R0 = 1.15, R1 = 4.4, MAX = 40, PUSHES = 8;
const HUES = ['#8a2230', '#cb4d44', '#dd873f', '#e2bb55', '#86ab62', '#43805a'].map((c) => new Color(c));
const FLUFF = [0.14, 0.2, 0.3, 0.36, 0.5, 0.58]; // a stronger promise has longer fur
const small = matchMedia('(max-width: 860px)').matches, LAYERS = small ? 26 : 40;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const NOISE = `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
  // Is there a hair here at this height? x: distance from its middle, y: how tall it is, z: its own shade.
  vec3 hair(vec2 q) { vec2 c = floor(q); float a = hash(c), b = hash(c + 7.7); return vec3(length(fract(q) - .5 - (vec2(a, b) - .5) * .45), .55 + .45 * hash(c + 3.1), b); }`;

function layered(shape, n) {
  const g = new InstancedBufferGeometry(); g.index = shape.index; g.attributes.position = shape.attributes.position;
  // Top layer first, so hidden layers below are skipped by the depth test.
  g.setAttribute('layer', new InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => 1 - i / (n - 1)), 1));
  g.instanceCount = n; return g;
}

function furRecord() {
  const u = { count: { value: 1 }, ring: { value: Array.from({ length: MAX }, () => new Vector4()) }, push: { value: Array.from({ length: PUSHES }, () => new Vector4()) }, foot: { value: new Vector3(9, 9, 0) }, wind: { value: 0 }, now: { value: -1 }, spin: { value: 0 } };
  const material = new ShaderMaterial({ side: DoubleSide, uniforms: u, vertexShader: `
    attribute float layer; varying vec2 p; varying float h;
    void main() { p = position.xy; h = layer; vec3 q = vec3(position.x, layer * .62, position.y); q.xz *= 1. + layer * .02; gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }`,
  fragmentShader: `
    uniform float count, wind, now, spin; uniform vec4 ring[${MAX}], push[${PUSHES}]; uniform vec3 foot; varying vec2 p; varying float h;
    ${NOISE}
    void main() {
      vec2 around = normalize(vec2(-p.y, p.x));
      float curl = noise(p * 1.7) - .5;
      vec2 lean = around * (wind + curl * .22) + normalize(p) * (noise(p * 2.3 + 9.) - .35) * .2;
      for (int i = 0; i < ${PUSHES}; i++) { vec2 d = p - push[i].xy; lean += push[i].zw * exp(-dot(d, d) * 3.2); }
      vec2 q = p - lean * h * h * .62;
      float r = length(q), at = (r - ${R0}) / ${(R1 - R0).toFixed(2)} * count;
      if (at < 0. || at >= count) discard;
      int i = int(at); float f = fract(at); vec4 k = ring[i];
      vec2 toFoot = p - foot.xy; float under = exp(-dot(toFoot, toFoot) * 5.) * foot.z;
      float edge = smoothstep(0., .16, f) * smoothstep(1., .84, f);
      float tall = k.a * mix(.62, 1., edge) * (.85 + .3 * noise(p * 5.)) * (1. - .7 * under);
      float lift = abs(float(i) - now) < .5 ? 1. : 0.; tall *= 1. + lift * .35;
      float y = h * .62;
      vec2 light = vec2(cos(spin), sin(spin));
      if (h < .001) {
                float groove = .5 + .5 * sin(r * 260.), shine = pow(abs(dot(normalize(p), light)), 18.) + pow(abs(dot(normalize(p), vec2(-light.y, light.x))), 40.) * .5;
        vec3 c = mix(vec3(.030, .024, .028) + shine * (.16 + .1 * groove), k.rgb * .22, smoothstep(.02, .12, k.a));
        gl_FragColor = vec4(c, 1.);
      } else {
        vec3 s = hair(q * 27.); float full = tall * s.y;
        if (y > full || s.x > .62 * (1. - .72 * y / full)) discard;
        float t = y / full, sheen = pow(1. - abs(dot(normalize(around + lean), light)), 2.);
        vec3 c = k.rgb * mix(.24, 1.12, t * t * .55 + t * .45) * (.8 + .4 * s.z);
        c += (vec3(1., .95, .9) * .13 + k.rgb * .22) * t * t * sheen; c *= 1. + lift * .3; c *= 1. - under * .35;
        gl_FragColor = vec4(c, 1.);
      }
      #include <colorspace_fragment>
    }` });
  const m = new Mesh(layered(new RingGeometry(R0 - 0.02, R1, 128, 3), LAYERS), material); m.frustumCulled = false; m.u = u; return m;
}

// The same idea on a stretched ball: body, head, ears, paws and tail. Hairs are combed back, and stay short around the eyes.
const ball = new SphereGeometry(1, 48, 32), balls = layered(ball, small ? 16 : 26);
const sway = { value: new Vector3() };
function furBall([x, y, z], size, long, { inner = 0, dense = 24, comb = 1, white = 0, face = 0 } = {}) {
  const m = new Mesh(balls, new ShaderMaterial({ uniforms: { size: { value: new Vector3(...size) }, len: { value: long }, inner: { value: inner }, dense: { value: dense }, comb: { value: comb }, white: { value: white }, face: { value: face }, sway }, vertexShader: `
    attribute float layer; uniform vec3 size, sway; uniform float len, comb, face; varying vec3 d, n; varying float h, eye;
    void main() { d = position; h = layer; vec3 out_ = normalize(position / size); n = normalize(mat3(modelMatrix) * out_);
      eye = face * smoothstep(.62, .2, distance(vec3(d.xy, abs(d.z)), vec3(.50, .30, .81)));
      float l = len * (1. - .9 * eye) * (1. - .55 * face * smoothstep(.3, 1., d.x));
      vec3 back = vec3(-1., -.25, 0.); back -= out_ * dot(back, out_);
      vec4 w = modelMatrix * vec4(position * size + (out_ * layer * .8 + back * comb * layer * layer * 1.25) * l, 1.);
      w.xyz += (sway - vec3(0, .3, 0)) * layer * layer * l; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    uniform float inner, dense, white, face; varying vec3 d, n; varying float h, eye; ${NOISE}
    void main() {
      vec3 a = abs(d); vec2 q = a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x + 5. : d.xy / a.z + 11.;
      vec3 s = hair(q * dense); float t = h / s.y;
      if (h > .001 && (t > 1. || s.x > .72 * (1. - .75 * t))) discard;
      float sun = .5 + .5 * dot(n, normalize(vec3(-.45, .85, .5))), patch_ = noise(q * 2.6);
      // A wild rabbit's coat: grey roots, fawn hairs with dark tips, pale underneath and around the eyes.
      vec3 fawn = mix(vec3(.24, .15, .09), vec3(.50, .34, .20), patch_ * .6 + s.z * .4);
      fawn = mix(fawn, vec3(.15, .10, .075), step(.72, s.z) * smoothstep(.45, .9, t) * .75);
      vec3 pale = vec3(.93, .86, .78);
      float under = max(white, smoothstep(.0, -.5, d.y + (patch_ - .5) * .3));
      under = max(under, face * smoothstep(.72, .98, d.x) * .55); under = max(under, eye * .6);
      vec3 c = mix(fawn, pale, under) * mix(vec3(.42, .40, .46), vec3(1.14, 1.08, 1.), sun) * mix(.55, 1.12, t);
      c = mix(c, vec3(.66, .40, .35) * mix(.6, 1.1, sun) * mix(.8, 1.1, t), inner * smoothstep(.35, .85, d.x) * smoothstep(1., .75, abs(d.y)));
      c += vec3(1., .9, .75) * .10 * t * pow(sun, 4.);
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }` }));
  m.position.set(x, y, z); m.frustumCulled = false; return m;
}
function solid(color, [x, y, z], [a, b, c]) { const m = new Mesh(ball, new MeshBasicMaterial({ color })); m.position.set(x, y, z); m.scale.set(a, b, c); return m; }

// Faces +x.
function rabbit() {
  const all = new Group(), body = new Group(), head = new Group(), nose = new Group(), ears = [], paws = [], eyes = [];
  body.add(furBall([0.14, 0.5, 0], [0.5, 0.39, 0.36], 0.15), furBall([-0.26, 0.54, 0], [0.5, 0.48, 0.45], 0.16), furBall([0.38, 0.52, 0], [0.24, 0.3, 0.27], 0.15, { white: 0.45 }), furBall([-0.8, 0.5, 0], [0.17, 0.18, 0.16], 0.1, { dense: 16, white: 1 }));
  head.position.set(0.6, 0.92, 0);
  head.add(furBall([0, 0, 0], [0.35, 0.27, 0.255], 0.075, { dense: 26, face: 1 }), furBall([0.24, -0.075, 0], [0.165, 0.125, 0.15], 0.04, { dense: 16, white: 0.55 }));
  nose.position.set(0.4, -0.025, 0); nose.add(solid('#a8655f', [0, 0, 0], [0.022, 0.02, 0.034]), solid('#5d322f', [0.004, -0.03, 0], [0.014, 0.02, 0.006])); head.add(nose);
  for (const s of [1, -1]) {
    const eye = new Group(); eye.position.set(0.175, 0.08, 0.205 * s); eye.rotation.y = 0.55 * s;
    eye.add(solid('#1a0f0b', [0, 0, 0], [0.066, 0.066, 0.05]), solid('#4a2a18', [0, 0, 0.012 * s], [0.053, 0.054, 0.047]), solid('#0b0607', [0, 0, 0.026 * s], [0.034, 0.038, 0.04]), solid('#fffaf2', [-0.014, 0.024, 0.056 * s], [0.012, 0.013, 0.008])); eyes.push(eye); head.add(eye);
    for (const [y, tilt] of [[-0.05, 0.16], [-0.075, -0.02], [-0.1, -0.2]]) { const w = solid('#cbbfb2', [0.24, y + tilt * 0.17, 0.27 * s], [0.0035, 0.0035, 0.17]); w.rotation.set(-tilt * s, -0.5 * s, 0); head.add(w); }
    const ear = new Group(); ear.position.set(-0.13, 0.19, 0.11 * s); ear.rotation.x = 0.2 * s; ear.add(furBall([0, 0.42, 0], [0.05, 0.46, 0.115], 0.035, { inner: 1, dense: 22, comb: 0.3 })); ears.push(ear); head.add(ear);
    for (const x of [0.4, -0.34]) { const paw = new Group(); paw.position.set(x, 0.2, (x > 0 ? 0.17 : 0.27) * s); paw.add(furBall(x > 0 ? [0.05, -0.06, 0] : [0, 0.04, 0.04 * s], x > 0 ? [0.11, 0.12, 0.08] : [0.27, 0.23, 0.13], 0.06, { dense: 16, white: x > 0 ? 0.6 : 0 })); if (x < 0) paw.add(furBall([0.13, -0.12, 0.03 * s], [0.22, 0.06, 0.085], 0.04, { dense: 14, white: 0.6 })); paw.front = x > 0; paws.push(paw); body.add(paw); }
  }
  body.add(head); all.add(body); all.scale.setScalar(1.18);
  return Object.assign(all, { body, head, ears, paws, eyes, nose });
}

function label() {
  const c = document.createElement('canvas'); c.width = c.height = 512; const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  t.write = (name) => {
    const x = c.getContext('2d'); x.fillStyle = '#f3dcd6'; x.fillRect(0, 0, 512, 512);
    x.strokeStyle = '#d9b3ac'; x.lineWidth = 3; for (const r of [236, 226, 60]) { x.beginPath(); x.arc(256, 256, r, 0, 7); x.stroke(); }
    x.fillStyle = '#2a1c22'; x.textAlign = 'center'; let size = 74; do x.font = `600 ${size--}px Schibsted, sans-serif`; while (x.measureText(name).width > 380 && size > 20); x.fillText(name, 256, 172);
    x.font = '500 30px Schibsted, sans-serif'; x.fillText('Bunnyfide', 256, 372); x.beginPath(); x.arc(256, 256, 13, 0, 7); x.fill(); t.needsUpdate = true;
  };
  return t;
}

let one; // one canvas for the whole visit, moved from page to page
export function record() { return (one ??= create()); }

function create() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: !small, powerPreference: 'high-performance' });
  const canvas = renderer.domElement; canvas.setAttribute('aria-hidden', 'true');
  const scene = new Scene(), camera = new PerspectiveCamera(33, 1, 0.1, 60), disc = new Group(), fur = furRecord(), bun = rabbit(), text = label();
  const base = new Mesh(new CylinderGeometry(R1 + 0.06, R1 + 0.06, 0.1, 128), new MeshBasicMaterial({ color: '#171215' })); base.position.y = -0.055;
  const middle = new Mesh(new CircleGeometry(R0, 64), new MeshBasicMaterial({ map: text })); middle.rotation.x = -Math.PI / 2; middle.position.y = 0.02;
  const shade = document.createElement('canvas'); shade.width = shade.height = 128; { const x = shade.getContext('2d'), g = x.createRadialGradient(64, 64, 40, 64, 64, 63); g.addColorStop(0, '#0006'); g.addColorStop(1, '#0000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  const shadow = new Mesh(new PlaneGeometry(10.6, 10.6), new MeshBasicMaterial({ map: new CanvasTexture(shade), transparent: true, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, -0.3, 0.3);
  disc.add(base, middle, fur); scene.add(shadow, disc, bun);

  let years = [], want = [], now = 0, from = 0, hop = 1, turn = 0, speed = 0, push = 0, on = true, seen = false, last = 0, stride = 0, mood = 0.5, drag = null, frame = 0, still = true;
  const angle = 1.02, ray = new Raycaster(), floor = new Plane(new Vector3(0, 1, 0), -0.25), hit = new Vector3(), old = new Vector2(9, 9);
  const ringR = (i) => R0 + ((i + 0.5) / Math.max(1, years.length)) * (R1 - R0);
  const spinning = () => on && !calm.matches;

  function draw(ms) {
    frame = 0; const dt = Math.min(0.05, (ms - last) / 1000 || 0.016); last = ms;
    const u = fur.u, quick = calm.matches ? 1 : 1 - Math.exp(-dt * 5);
    if (!drag) speed += ((spinning() ? 0.62 : 0) - speed) * (1 - Math.exp(-dt * 2.5));
    turn += speed * dt; disc.rotation.y = turn; u.spin.value = turn + 0.9; u.wind.value += (Math.max(-1, Math.min(1, speed * 0.42)) - u.wind.value) * 0.15;
    let moving = Math.abs(speed) > 0.003 || hop < 1;
    want.forEach((w, i) => { const v = u.ring.value[i]; if (Math.abs(v.w - w.w) > 0.002) moving = true; v.lerp(w, quick); });
    u.push.value.forEach((v) => { const k = Math.exp(-dt * 1.5); v.z *= k; v.w *= k; if (Math.abs(v.z) + Math.abs(v.w) > 0.01) moving = true; });

    // The rabbit: cheerful on green, slow and flat-eared on red.
    const step = years[now]?.step ?? years[now]?.like, target = step == null ? 0.45 : step / 5; mood += (target - mood) * quick;
    hop = calm.matches ? 1 : Math.min(1, hop + dt * 1.9);
    const e = hop * hop * (3 - 2 * hop), r = ringR(from) + (ringR(now) - ringR(from)) * e, x = Math.cos(angle) * r, z = Math.sin(angle) * r;
    const run = Math.min(1, Math.abs(speed) / 0.5); stride += dt * (5 + mood * 4) * run;
    const beat = Math.sin(stride), up = Math.max(0, beat) * (0.05 + mood * 0.3) * run + Math.sin(e * Math.PI) * (hop < 1 ? 0.9 : 0), shiver = (1 - Math.min(1, mood * 3)) * Math.sin(ms / 28) * 0.012 * (calm.matches ? 0 : 1);
    bun.position.set(x + shiver, 0.12 + (u.ring.value[now]?.w ?? 0) * 0.28 + up, z); bun.rotation.y = Math.PI + 0.52;
    bun.body.rotation.z = Math.cos(stride) * 0.16 * run * (0.4 + mood); bun.body.scale.set(1, 0.86 + mood * 0.14 + up * 0.05, 1);
    bun.head.rotation.set(0, 0.5, -bun.body.rotation.z * 0.7 - (1 - mood) * 0.22);
    bun.ears.forEach((ear, i) => { ear.rotation.z = 1.35 - mood * 1.15 + Math.cos(stride - 0.8 - i * 0.25) * 0.2 * run + up * 0.5; });
    // Small signs of life: a blink every few seconds, a nose that never quite stops.
    const live = calm.matches ? 0 : 1, blink = live * Math.max(0, 1 - Math.abs((ms % 4300) - 120) / 90);
    bun.eyes.forEach((x) => { x.scale.y = 1 - blink * 0.92; }); bun.nose.position.y = -0.025 + live * Math.sin(ms / 45) * 0.006 * Math.max(0, Math.sin(ms / 900));
    bun.paws.forEach((p, i) => { p.rotation.z = Math.sin(stride + (p.front ? 1.6 : 0) + (i % 2) * 0.3) * 0.7 * run; });
    sway.value.set(0.5 * speed, -up * 0.8, -0.3 * speed);
    const c = Math.cos(turn), s = Math.sin(turn); u.foot.value.set(x * c - z * s, x * s + z * c, Math.max(0, 1 - up * 2.5)); u.now.value = now;
    renderer.render(scene, camera); still = !moving; if (!still) ask();
  }
  // The graphics card prepares in the background, so the page stays usable meanwhile.
  let ready = false; renderer.compileAsync(scene, camera).finally(() => { ready = true; ask(); });
  const ask = () => { if (ready && !frame && seen && !document.hidden) frame = requestAnimationFrame(draw); };
  function fit() {
    const w = canvas.parentElement?.clientWidth, h = canvas.parentElement?.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 1.6)); renderer.setSize(w, h);
    camera.aspect = w / h; const far = Math.max(0.96, 1.07 / camera.aspect); camera.position.set(0, 10.6 * far, 11.6 * far); camera.lookAt(0, -0.05, 0.3); camera.updateProjectionMatrix(); ask();
  }
  const sizes = new ResizeObserver(fit), views = new IntersectionObserver(([x]) => { seen = x.isIntersecting; last = performance.now(); ask(); });
  document.addEventListener('visibilitychange', () => { last = performance.now(); ask(); }); calm.addEventListener('change', ask);

  // Where the pointer touches the record, in the record's own turning space.
  function touch(e) {
    const b = canvas.getBoundingClientRect(); ray.setFromCamera(new Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), camera);
    if (!ray.ray.intersectPlane(floor, hit) || Math.hypot(hit.x, hit.z) > R1 + 0.3) return null;
    const c = Math.cos(turn), s = Math.sin(turn); return { x: hit.x * c - hit.z * s, y: hit.x * s + hit.z * c, r: Math.hypot(hit.x, hit.z), a: Math.atan2(hit.z, hit.x) };
  }
  canvas.addEventListener('pointermove', (e) => {
    const t = touch(e); canvas.style.cursor = t ? (drag ? 'grabbing' : 'grab') : '';
    if (!t) return old.set(9, 9);
    if (drag) { let d = drag.a - t.a; d = Math.atan2(Math.sin(d), Math.cos(d)); turn += d; const s = Math.max(0.008, (e.timeStamp - drag.t) / 1000); speed += (Math.max(-9, Math.min(9, d / s)) - speed) * 0.4; drag.a = t.a; drag.t = e.timeStamp; drag.far += Math.abs(d); }
    else if (old.x < 9) {
      const dx = t.x - old.x, dy = t.y - old.y, far = Math.hypot(dx, dy); if (far < 0.12) return;
      const k = Math.min(1.5, far * 3) / far; fur.u.push.value[push++ % PUSHES].set(t.x, t.y, dx * k, dy * k);
    }
    old.set(t.x, t.y); ask();
  });
  canvas.addEventListener('pointerdown', (e) => { const t = touch(e); if (t) { drag = { a: t.a, t: e.timeStamp, r: t.r, far: 0 }; canvas.setPointerCapture(e.pointerId); } });
  const drop = (e) => { if (drag && drag.far < 0.04 && e.type === 'pointerup' && drag.r > R0) api.onpick?.(Math.min(years.length - 1, Math.floor(((drag.r - R0) / (R1 - R0)) * years.length))); drag = null; old.set(9, 9); ask(); };
  canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop); canvas.addEventListener('pointerleave', () => old.set(9, 9));

  const api = {
    onpick: null,
    mount(box) { sizes.disconnect(); views.disconnect(); api.onpick = null; on = true; box.prepend(canvas); sizes.observe(box); views.observe(box); fit(); },
    play(name, list) {
      years = list.slice(-MAX); fur.u.count.value = Math.max(1, years.length);
      want = Array.from({ length: MAX }, (_, i) => { const { step, like } = years[i] ?? {}, c = HUES[step ?? like];
        // Likely years are paler and shorter. A year we know nothing about is thin grey felt.
        return !years[i] ? new Vector4() : !c ? new Vector4(0.085, 0.075, 0.08, 0.07) : step != null ? new Vector4(c.r, c.g, c.b, FLUFF[step]) : new Vector4(...['r', 'g', 'b'].map((k) => c[k] * 0.5 + 0.17), FLUFF[like] * 0.6); });
      now = from = Math.max(0, years.length - 1); text.write(name); document.fonts.ready.then(() => { text.write(name); ask(); }); ask();
    },
    year(i) { if (i === now || !years[i]) return; from = now; now = i; hop = 0; ask(); },
    spin(yes) { on = yes; last = performance.now(); ask(); },
  };
  return api;
}
