// A trail of lipsticks, one per year, from the oldest at the back to today in front. A stronger promise is twisted up further.
// A year we know nothing about keeps its cap on. The rabbit hops along. Its fur is drawn as many thin layers, each a little higher.
import { WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, InstancedBufferGeometry, InstancedBufferAttribute, SphereGeometry, CylinderGeometry, PlaneGeometry, ShaderMaterial, MeshBasicMaterial, CanvasTexture, Vector2, Vector3, Color, Raycaster, SRGBColorSpace } from './vendor/three.js';

const MAX = 40, R = 0.4, CASE = 0.62, CAP = 0.8, WIDE = 3.05, GAP = 2.6, ROW = 6.5;
const HUES = ['#8a2230', '#cb4d44', '#dd873f', '#e2bb55', '#86ab62', '#43805a'].map((c) => new Color(c)), GREY = new Color('#5a5257');
const RISE = [0.22, 0.42, 0.64, 0.86, 1.1, 1.34]; // how far the lipstick is twisted up, by step
const small = matchMedia('(max-width: 860px)').matches;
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

// Fur on a stretched ball: body, head, ears, paws and tail. Hairs are combed back, and stay short around the eyes.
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

// Studio light for wax, plastic and metal: one soft window on the left, one thin strip on the right.
function shiny(color, metal = 0) {
  return new ShaderMaterial({ uniforms: { color: { value: new Color(color) }, metal: { value: metal }, glow: { value: 0 } }, vertexShader: `
    varying vec3 n, v; varying float low;
    void main() { vec4 w = modelMatrix * vec4(position, 1.); low = w.y; n = normalize(mat3(modelMatrix) * normal); v = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    uniform vec3 color; uniform float metal, glow; varying vec3 n, v; varying float low;
    void main() {
      if (low < 0.) discard;
      vec3 m = normalize(n), r = reflect(-v, m);
      float sun = .5 + .5 * dot(m, normalize(vec3(-.5, .75, .45)));
      float window_ = smoothstep(.30, .42, -r.x) * smoothstep(.86, .74, -r.x) * smoothstep(-.5, .1, r.z), strip = smoothstep(.70, .76, r.x) * smoothstep(.92, .86, r.x);
      vec3 c = color * mix(mix(.26, .98, sun), .25 + 1.15 * smoothstep(-.7, .9, r.y + r.z * .6), metal);
      c += (vec3(1., .97, .94) * mix(.10, .55, metal) + color * .3) * (window_ + strip * .6);
      c += color * pow(1. - max(0., dot(m, v)), 3.) * .35; c *= 1. + glow * .22;
      gl_FragColor = vec4(c, 1.);
      #include <colorspace_fragment>
    }` });
}
// A round stick with a slanted, soft-edged tip. Its middle top is at 0, and it reaches down into the case.
const wax = (() => {
  const g = new SphereGeometry(1, 40, 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const r = Math.hypot(x, z);
    if (y < 0) { x /= r || 1; z /= r || 1; y *= 2.2; } else y = 0.24 * Math.max(0, 1 - r ** 5) ** 0.45;
    p.setXYZ(i, x * R * 0.8, y - 0.24 - x * 0.2, z * R * 0.8);
  }
  g.computeVertexNormals(); return g;
})();
const tube = new CylinderGeometry(R, R, CASE, 40), collar = new CylinderGeometry(R * 0.9, R * 0.9, 0.14, 40), lid = new CylinderGeometry(R * 0.97, R, CAP, 40), sticker = new CylinderGeometry(R + 0.006, R + 0.006, 0.3, 14, 1, true, -0.62, 1.24), aim = new CylinderGeometry(R * 1.25, R * 1.25, 2.3, 8);

function lipstick(shade) {
  const all = new Group(), stick = new Mesh(wax, shiny('#fff')), cap = new Mesh(lid, shiny('#453c42', 0.25)), body = new Mesh(tube, shiny('#2c2227', 0.25)), ring = new Mesh(collar, shiny('#cfa566', 1)), hit = new Mesh(aim);
  const c = document.createElement('canvas'); c.width = 160; c.height = 64; const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  const print = new Mesh(sticker, new MeshBasicMaterial({ map: t, transparent: true }));
  body.position.y = print.position.y = CASE / 2; ring.position.y = CASE + 0.07; hit.position.y = 1.15; hit.visible = false;
  const dark = new Mesh(new PlaneGeometry(1.9, 1.9), shade); dark.rotation.x = -Math.PI / 2; dark.position.set(0.12, 0.004, 0.1);
  all.add(dark, body, ring, stick, cap, print, hit);
  return Object.assign(all, { stick, cap, hit, glow: [stick.material.uniforms.glow, body.material.uniforms.glow, cap.material.uniforms.glow], up: 0, want: 0, lid: 0, wantLid: 0, dip: 0, fall: 0, hue: new Color(), wait: 0,
    write(year) { const x = c.getContext('2d'); x.clearRect(0, 0, 160, 64); x.fillStyle = '#f3dcd6'; x.font = '600 46px Schibsted, sans-serif'; x.textAlign = 'center'; x.fillText(year, 80, 48); t.needsUpdate = true; } });
}

// Equal steps along a path that winds from the back to the front, seven or so to a row.
function path(n) {
  const rows = Math.max(1, Math.ceil(n / ROW)), wide = n < 4 ? n * 0.6 : WIDE, at = (t) => [-wide * Math.cos(Math.PI * t), (t - rows / 2) * GAP], far = [0], N = 400;
  for (let i = 1; i <= N; i++) { const a = at(((i - 1) / N) * rows), b = at((i / N) * rows); far.push(far[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
  let k = 0;
  return { rows, spots: Array.from({ length: n }, (_, i) => { const d = n > 1 ? (i / (n - 1)) * far[N] : far[N] / 2; while (k < N && far[k] < d) k++; return at((k / N) * rows); }) };
}

let one; // one canvas for the whole visit, moved from page to page
export function trail() { return (one ??= create()); }

function create() {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement; canvas.setAttribute('aria-hidden', 'true');
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 80), walk = new Group(), bun = rabbit();
  const blob = document.createElement('canvas'); blob.width = blob.height = 128; { const x = blob.getContext('2d'), g = x.createRadialGradient(64, 64, 18, 64, 64, 63); g.addColorStop(0, '#0009'); g.addColorStop(1, '#0000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); }
  const shade = new MeshBasicMaterial({ map: new CanvasTexture(blob), transparent: true, opacity: 0.75, depthWrite: false });
  const sticks = Array.from({ length: MAX }, () => lipstick(shade)); bun.scale.setScalar(0.92); walk.add(bun, ...sticks); scene.add(walk);

  let years = [], now = 0, from = 0, hop = 1, landed = true, seen = false, last = 0, clock = 0, mood = 0.5, heading = 0, over = -1, yaw = 0, wantYaw = 0, drag = null, frame = 0, rows = 3;
  const ray = new Raycaster(), look = new Vector2();
  const top = (s) => CASE + 0.1 + Math.max(s.up - s.dip, s.lid * (CAP - 0.1));
  const near = (a, b, k) => a + (b - a) * k;

  function draw(ms) {
    frame = 0; const dt = Math.min(0.05, (ms - last) / 1000 || 0.016), still = calm.matches; last = ms; clock += dt;
    const quick = still ? 1 : 1 - Math.exp(-dt * 6); let moving = hop < 1 || Math.abs(wantYaw - yaw) > 0.002;
    yaw = near(yaw, wantYaw, quick); walk.rotation.y = yaw;

    hop = still ? 1 : Math.min(1, hop + dt * 1.75);
    if (hop === 1 && !landed) { landed = true; if (sticks[now]) sticks[now].fall = still ? 0 : 3.2; }
    sticks.forEach((s, i) => {
      if (!(s.visible = i < years.length)) return;
      if ((s.wait -= dt) > 0 && !still) { moving = true; return; }
      const want = s.want + (i === over ? 0.14 : 0);
      if (Math.abs(want - s.up) + Math.abs(s.wantLid - s.lid) + Math.abs(s.dip) + Math.abs(s.fall) > 0.004) moving = true;
      s.up = near(s.up, want, quick); s.lid = near(s.lid, s.wantLid, quick); s.stick.material.uniforms.color.value.lerp(s.hue, quick);
      // The rabbit lands, the lipstick gives way and springs back.
      s.fall += (-s.dip * 170 - s.fall * 9) * dt; s.dip = still ? 0 : s.dip + s.fall * dt;
      s.stick.position.y = CASE + 0.14 + s.up - Math.max(-0.12, Math.min(s.dip, s.up * 0.8)); s.stick.rotation.y = 0.9 - (s.want - s.up) * 5; s.stick.visible = s.lid < 0.9;
      s.cap.visible = s.lid > 0.02; s.cap.scale.y = Math.max(0.01, s.lid); s.cap.position.y = CASE + (CAP / 2) * s.lid;
      for (const g of s.glow) g.value = near(g.value, i === now || i === over ? 1 : 0, quick);
    });

    // The rabbit: cheerful on green, slow and flat-eared on red.
    const step = years[now]?.step ?? years[now]?.like, target = step == null ? 0.45 : step / 5; mood = near(mood, target, quick);
    const a = sticks[from], b = sticks[now], e = hop * hop * (3 - 2 * hop), dx = b.position.x - a.position.x, dz = b.position.z - a.position.z, far = Math.hypot(dx, dz), air = Math.sin(hop * Math.PI);
    const up = hop < 1 ? air * (0.75 + mood * 0.35 + Math.min(1.2, far * 0.12)) : 0;
    bun.position.set(a.position.x + dx * e, near(top(a), top(b), e) - 0.03 + up, a.position.z + dz * e);
    // In the air it looks where it goes. Sitting, it turns towards you and the middle.
    const aimAt = hop < 1 ? Math.atan2(-dz, dx) : (b.position.x > 0 ? -2.4 : -0.75) - yaw; let d = aimAt - heading; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > 0.01) moving = true; heading += d * (still ? 1 : 1 - Math.exp(-dt * 9)); bun.rotation.y = heading;
    const tilt = hop < 1 ? Math.cos(hop * Math.PI) * 0.42 : 0, squash = Math.max(-0.12, Math.min(0.16, b.dip)) * (hop < 1 ? 0 : 1);
    bun.body.rotation.z = near(bun.body.rotation.z, tilt, 0.35); bun.body.scale.set(1 + squash * 0.5, 0.88 + mood * 0.12 - squash + air * (hop < 1 ? 0.08 : 0), 1 + squash * 0.5);
    bun.head.rotation.set(0, near(bun.head.rotation.y, over < 0 ? 0.25 : 0.25 - look.x * 0.7, quick), -bun.body.rotation.z * 0.7 - (1 - mood) * 0.22);
    bun.ears.forEach((ear, i) => { ear.rotation.z = 1.3 - mood * 1.15 + (hop < 1 ? Math.cos(hop * Math.PI) * 0.5 : b.dip * 2) + Math.sin(clock * 2 + i) * 0.03; });
    bun.paws.forEach((p) => { p.rotation.z = hop < 1 ? (p.front ? 0.9 : -0.8) * Math.cos(hop * Math.PI) : 0; });
    const blink = still ? 0 : Math.max(0, 1 - Math.abs((clock % 3.4) - 0.12) / 0.09);
    bun.eyes.forEach((x) => { x.scale.y = 1 - blink * 0.92; }); bun.nose.position.y = -0.025 + (still ? 0 : Math.sin(clock * 22) * 0.006 * Math.max(0, Math.sin(clock * 1.1)));
    sway.value.set(0, hop < 1 ? -Math.cos(hop * Math.PI) * 1.2 : b.dip * 3, 0);
    renderer.render(scene, camera); if (moving || (api.lively && !still)) ask();
  }
  // The graphics card prepares in the background, so the page stays usable meanwhile.
  let ready = false; renderer.compileAsync(scene, camera).finally(() => { ready = true; ask(); });
  const ask = () => { if (ready && !frame && seen && !document.hidden) frame = requestAnimationFrame(draw); };
  function fit() {
    const w = canvas.parentElement?.clientWidth, h = canvas.parentElement?.clientHeight; if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h);
    // Far enough back for the width of the trail, and for its depth when there are many rows.
    const ratio = w / h, tan = Math.tan(Math.PI / 12), away = Math.max((WIDE + 1.2) / (tan * ratio) + rows * 0.9, (rows * GAP * 0.36 + 1.7) / tan);
    camera.aspect = ratio; camera.position.set(0, away * 0.62, away * 0.785); camera.lookAt(0, ratio < 1.02 ? 1.45 : 1.05, 0); camera.updateProjectionMatrix(); ask();
  }
  const sizes = new ResizeObserver(fit), views = new IntersectionObserver(([x]) => { seen = x.isIntersecting; last = performance.now(); ask(); });
  document.addEventListener('visibilitychange', () => { last = performance.now(); ask(); }); calm.addEventListener('change', ask);

  function touch(e) {
    const b = canvas.getBoundingClientRect(); look.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2); ray.setFromCamera(look, camera);
    const hit = ray.intersectObjects(sticks.slice(0, years.length).map((s) => s.hit), false)[0]; return hit ? sticks.findIndex((s) => s.hit === hit.object) : -1;
  }
  // Point at a lipstick to raise it, click to send the rabbit there, drag to look around the trail.
  canvas.addEventListener('pointermove', (e) => {
    if (drag) { const far = e.clientX - drag.x; if (Math.abs(far) > 6) drag.far = true; if (drag.far) wantYaw = Math.max(-0.4, Math.min(0.4, drag.yaw + far * 0.003)); }
    else over = e.pointerType === 'mouse' ? touch(e) : -1;
    canvas.style.cursor = drag?.far ? 'grabbing' : over >= 0 ? 'pointer' : 'grab'; ask();
  });
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, yaw: wantYaw, far: false }; canvas.setPointerCapture(e.pointerId); });
  const drop = (e) => { if (drag && !drag.far && e.type === 'pointerup') { const i = touch(e); if (i >= 0) api.onpick?.(i); } drag = null; wantYaw = 0; ask(); };
  canvas.addEventListener('pointerup', drop); canvas.addEventListener('pointercancel', drop); canvas.addEventListener('pointerleave', () => { over = -1; ask(); });

  const api = {
    onpick: null, lively: false,
    mount(box) { sizes.disconnect(); views.disconnect(); api.onpick = null; api.lively = false; wantYaw = 0; box.prepend(canvas); sizes.observe(box); views.observe(box); fit(); },
    play(list) {
      years = list.slice(-MAX); const p = path(years.length); rows = p.rows;
      const print = () => years.forEach((y, i) => sticks[i].write(y.year));
      years.forEach(({ step, like }, i) => {
        const s = sticks[i], c = HUES[step ?? like]; s.position.set(p.spots[i][0], 0, p.spots[i][1]); s.wait = i * 0.035;
        // Likely years are paler and shorter.
        s.want = !c ? 0.1 : step != null ? RISE[step] : RISE[like] * 0.62; s.wantLid = c ? 0 : 1; s.hue.copy(c ?? GREY); if (c && step == null) s.hue.lerp(new Color('#d8cfcd'), 0.3);
      });
      now = from = Math.max(0, years.length - 1); hop = 1; landed = true; print(); document.fonts.ready.then(() => { print(); ask(); }); fit(); ask();
    },
    year(i) { if (i === now || !years[i]) return; from = now; now = i; hop = 0; landed = false; ask(); },
    set alive(yes) { api.lively = yes; last = performance.now(); ask(); },
  };
  return api;
}
