// MB NUTRITION site: UI wiring + one shared WebGL overlay (scissored views) + a hero back layer.
const STRIPE_LINK = ''; // set to a Stripe Payment Link to replace the WhatsApp "Commencer" CTAs

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MOBILE = matchMedia('(max-width: 700px), (pointer: coarse)').matches;
const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeBack = t => { const c = 1.5; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };

/* ---------------- UI (works without WebGL) ---------------- */
if (STRIPE_LINK) $$('[data-cta=main]').forEach(a => { a.href = STRIPE_LINK; });

const nav = $('#nav');
const story = $('#story');
const phone = $('#phone');
let uiQueued = false;
function onScrollUI() {
  uiQueued = false;
  nav.classList.toggle('solid', scrollY > 40);
  if (!RM) {
    const r = phone.getBoundingClientRect();
    phone.style.setProperty('--tilt', clamp(1 - Math.abs((r.top + r.height / 2) / innerHeight - .5) * 2).toFixed(3));
  }
}
addEventListener('scroll', () => { if (!uiQueued) { uiQueued = true; requestAnimationFrame(onScrollUI); } }, { passive: true });
onScrollUI();

// Objectives carousel: native scroll-snap + buttons + dots.
const track = $('#track');
const dots = $$('.dots i');
$$('.arrow').forEach(b => b.addEventListener('click', () =>
  track.scrollBy({ left: +b.dataset.dir * track.clientWidth, behavior: RM ? 'auto' : 'smooth' })));
track.addEventListener('scroll', () => {
  const i = Math.round(track.scrollLeft / track.clientWidth);
  dots.forEach((d, k) => d.classList.toggle('on', k === i));
}, { passive: true });

// Clever detail: copying the number throws a pinch of "macro-coloured" seeds.
$$('[data-copy]').forEach(btn => btn.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(btn.dataset.copy); }
  catch { getSelection().selectAllChildren($('#tel')); }
  btn.textContent = 'Copié';
  if (!RM) {
    const cols = ['--kcal', '--prot', '--steps', '--carb'];
    for (let i = 0; i < 10; i++) {
      const s = document.createElement('i');
      const a = (i / 10) * Math.PI * 2 + Math.random() * .4, d = 26 + Math.random() * 22;
      s.className = 'spark';
      s.style.cssText = `background:var(${cols[i % 4]});--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
      btn.append(s);
      setTimeout(() => s.remove(), 800);
    }
  }
  setTimeout(() => { btn.textContent = 'Copier'; }, 1600);
}));

// Magnetic CTAs (fine pointers only).
if (FINE && !RM) $$('.magnet').forEach(b => {
  let raf = 0, ev = null;
  b.addEventListener('pointermove', e => {
    ev = e;
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      const r = b.getBoundingClientRect();
      b.style.setProperty('--mx', ((ev.clientX - r.left - r.width / 2) * .22).toFixed(1) + 'px');
      b.style.setProperty('--my', ((ev.clientY - r.top - r.height / 2) * .3).toFixed(1) + 'px');
    });
  });
  b.addEventListener('pointerleave', () => { b.style.setProperty('--mx', '0px'); b.style.setProperty('--my', '0px'); });
});

/* ---------------- WebGL ---------------- */
const pointer = { x: -1e4, y: -1e4, vx: 0, vy: 0, t: 0 };
addEventListener('pointermove', e => {
  const now = performance.now(), dt = Math.max(8, now - pointer.t);
  if (pointer.t) { pointer.vx = (e.clientX - pointer.x) / dt; pointer.vy = (e.clientY - pointer.y) / dt; }
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.t = now;
}, { passive: true });

let THREE, RoomEnvironment, F, STUB;
try {
  THREE = await import('three');
  ({ RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'));
  STUB = await import('./foods3d.stub.js');
  try { F = await import('./foods3d.js'); } catch { F = STUB; }
  start();
} catch (e) {
  console.warn('[mb] WebGL scene disabled:', e);
}

function start() {
  const glCanvas = document.createElement('canvas');
  glCanvas.className = 'gl';
  glCanvas.setAttribute('aria-hidden', 'true');
  document.body.append(glCanvas);
  const DPR = Math.min(devicePixelRatio || 1, MOBILE ? 1.5 : 2);

  function makeRenderer(canvas) {
    const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(DPR);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.setClearColor(0x000000, 0);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    const pm = new THREE.PMREMGenerator(r);
    r.mbEnv = pm.fromScene(new RoomEnvironment(r), .04).texture;
    pm.dispose();
    return r;
  }
  let front;
  try { front = makeRenderer(glCanvas); }
  catch (e) { glCanvas.remove(); console.warn('[mb] no WebGL', e); return; }
  document.documentElement.classList.add('webgl');

  /* ---------- food prototypes, normalised to a unit sphere ---------- */
  const protoCache = {};
  function normalise(obj) {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3());
    let r = 0; const v = new THREE.Vector3();
    obj.traverse(m => {
      if (!m.isMesh) return;
      const p = m.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 3) r = Math.max(r, v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).distanceTo(c));
    });
    obj.position.sub(c);
    const norm = new THREE.Group(); norm.scale.setScalar(1 / (r || 1)); norm.add(obj);
    const outer = new THREE.Group(); outer.add(norm);
    outer.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    return outer;
  }
  function proto(type, low) {
    const k = type + (low ? ':low' : '');
    if (!protoCache[k]) {
      let o;
      try { o = (low ? F.makeFoodLow : F.makeFood)(type, THREE, {}); } catch (e) { console.warn('[mb] food', type, e); }
      if (!o) o = (low ? STUB.makeFoodLow : STUB.makeFood)(type, THREE);
      if (!o.isObject3D) o = new THREE.Mesh(o.geometry, o.material); // makeFoodLow returns {geometry, material}
      protoCache[k] = normalise(o);
    }
    return protoCache[k];
  }
  const food = (t, low) => proto(t, low).clone();

  // Same rig as foods3d.studioLights (key/fill/rim/hemi), but one shared PMREM env per renderer
  // and shadows only where a scene has a floor: studioLights per scene would build 7 envs + 2k shadow maps.
  function scene3(renderer, shadow) {
    const s = new THREE.Scene();
    s.environment = renderer.mbEnv;
    const key = new THREE.DirectionalLight(0xfff1e0, 2.6);
    key.position.set(-4, 7, 5);
    if (shadow) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.bias = -.0004; key.shadow.normalBias = .02;
      Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: .5, far: 60 });
    }
    const fill = new THREE.DirectionalLight(0xe6efff, .7); fill.position.set(6, 2, 4);
    const rim = new THREE.DirectionalLight(0xffffff, 1.8); rim.position.set(2, 4, -7);
    s.add(key, key.target, fill, rim, new THREE.HemisphereLight(0xfff8ee, 0xd9c7b0, .35));
    s.userData.key = key;
    return s;
  }

  function canvasTex(draw, size = 256) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  const blobTex = canvasTex((g, n) => {
    const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    gr.addColorStop(0, 'rgba(40,20,5,.42)'); gr.addColorStop(.55, 'rgba(40,20,5,.14)'); gr.addColorStop(1, 'rgba(40,20,5,0)');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }, 128);
  const blob = () => new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false }));

  /* ---------- view registry + shared render loop ---------- */
  const views = [];
  const io = new IntersectionObserver(es => {
    for (const e of es) { const v = e.target.__view; if (e.isIntersecting && !v.visible) v.age = 0; v.visible = e.isIntersecting; }
    kick();
  }, { rootMargin: '15% 15%' });
  function addView(v) { v.visible = false; v.age = 0; v.el.__view = v; views.push(v); io.observe(v.el); }

  const FIXED_DT = +new URLSearchParams(location.search).get('dt') || 0; // test hook: deterministic time step
  let running = false, last = 0, T = 0, W = 0, H = 0;
  function kick() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  addEventListener('scroll', kick, { passive: true });
  addEventListener('resize', kick);
  addEventListener('pointermove', kick, { passive: true });

  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!RM) T += FIXED_DT || dt;
    if (glCanvas.clientWidth !== W || glCanvas.clientHeight !== H) {
      W = glCanvas.clientWidth; H = glCanvas.clientHeight; front.setSize(W, H, false);
    }
    front.setScissorTest(false); front.clear();
    let any = false;
    for (const v of views) {
      if (!v.visible) continue;
      any = true; v.age += dt;
      const r = v.el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      v.camera.aspect = r.width / r.height; v.camera.updateProjectionMatrix();
      v.update(dt, T, r);
      const x = r.left, y = H - r.bottom;
      const sx = Math.max(0, x), sy = Math.max(0, y);
      const sw = Math.min(W, x + r.width) - sx, sh = Math.min(H, y + r.height) - sy;
      if (sw <= 0 || sh <= 0) continue;
      front.setViewport(x, y, r.width, r.height);
      front.setScissor(sx, sy, sw, sh);
      front.setScissorTest(true);
      front.render(v.scene, v.camera);
    }
    frames++;
    // Animated views keep the loop alive; with reduced motion we only redraw on scroll/resize.
    if (any && !RM) requestAnimationFrame(frame);
    else if (any && RM && performance.now() - lastNudge < 400) requestAnimationFrame(frame);
    else running = false;
  }
  let frames = 0, lastNudge = performance.now();
  if (RM) for (const ev of ['scroll', 'resize']) addEventListener(ev, () => { lastNudge = performance.now(); }, { passive: true });
  window.__mbFrames = () => frames;

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  function pointerOnPlane(cam, rect, plane) {
    ndc.set((pointer.x - rect.left) / rect.width * 2 - 1, -((pointer.y - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    return ray.ray.intersectPlane(plane, hit);
  }


  /* ---------- 1. HERO: foods burst around the wordmark, some behind it ---------- */
  function hero() {
    const el = $('#hero');
    let back;
    try { back = makeRenderer($('.hero-back')); } catch { back = null; }
    const fs = scene3(front, false), bs = back ? scene3(back, false) : fs;
    const cam = new THREE.PerspectiveCamera(30, 1, .1, 100);
    cam.position.set(0, 0, 14);
    const D = [ // fx/fy: -1..1 of the hero box, z: depth (<0 = behind the letters), d: diameter as share of min(w,h)
      { t: 'avocat', fx: -.56, fy: .5, z: -2.5, d: .34, back: 1, rx: .5, ry: .9, rz: -.5 },
      { t: 'brocoli', fx: .44, fy: .66, z: -3, d: .2, back: 1, rx: -.3, ry: 0, rz: .3 },
      { t: 'framboise', fx: -.22, fy: .74, z: -1, d: .08, back: 1, rx: .4, ry: .2, rz: 0 },
      { t: 'myrtille', fx: .2, fy: .8, z: -1.5, d: .07, back: 1, rx: 1, ry: 0, rz: 0 },
      { t: 'tomate', fx: -.06, fy: .34, z: 2.2, d: .33, rx: .35, ry: 0, rz: .1 },
      { t: 'brocoli', fx: .64, fy: .02, z: 1, d: .42, rx: .25, ry: .6, rz: -.35 },
      { t: 'oeuf', fx: -.62, fy: -.22, z: 1.6, d: .22, rx: 0, ry: 0, rz: -.6 },
      { t: 'myrtille', fx: .14, fy: -.36, z: 3, d: .07, rx: .3, ry: 0, rz: 0 },
      { t: 'framboise', fx: .9, fy: .58, z: 2, d: .085, rx: -.4, ry: 0, rz: .5 },
      { t: 'myrtille', fx: -.36, fy: .12, z: 2.6, d: .055, rx: 1.2, ry: 0, rz: 0 },
      { t: 'framboise', fx: .3, fy: .44, z: 2.4, d: .07, rx: .2, ry: 1, rz: 0 },
      { t: 'avocat', fx: -.12, fy: -.3, z: -.5, d: .17, back: 1, rx: -.9, ry: 2.4, rz: .4 },
    ];
    const M = [
      { t: 'avocat', fx: .5, fy: .62, z: -2.5, d: .5, back: 1, rx: .5, ry: .9, rz: -.5 },
      { t: 'framboise', fx: -.15, fy: .82, z: -1, d: .13, back: 1, rx: .4, ry: .2, rz: 0 },
      { t: 'tomate', fx: .62, fy: .2, z: 2, d: .42, rx: .35, ry: 0, rz: .1 },
      { t: 'brocoli', fx: -.42, fy: -.12, z: 1, d: .6, rx: .25, ry: .6, rz: -.35 },
      { t: 'oeuf', fx: .5, fy: -.22, z: 1.6, d: .3, rx: 0, ry: 0, rz: -.6 },
      { t: 'myrtille', fx: .05, fy: .1, z: 3, d: .11, rx: .3, ry: 0, rz: 0 },
      { t: 'framboise', fx: .9, fy: .48, z: 2, d: .12, rx: -.4, ry: 0, rz: .5 },
      { t: 'myrtille', fx: -.82, fy: .3, z: 2.6, d: .1, rx: 1.2, ry: 0, rz: 0 },
    ];
    const items = (MOBILE ? M : D).map((d, i) => {
      const o = food(d.t, d.d < .15); // small ones: low-poly is indistinguishable
      (d.back ? bs : fs).add(o);
      return { ...d, o, i, off: new THREE.Vector3(), spin: 0, dir: i % 2 ? 1 : -1 };
    });
    const tan = Math.tan(THREE.MathUtils.degToRad(15));
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    let bw = 0, bh = 0;
    addView({
      el, scene: fs, camera: cam,
      update(dt, T, r) {
        const px = pointer.x / innerWidth * 2 - 1, py = pointer.y / innerHeight * 2 - 1;
        if (pointer.t && !RM) {
          cam.position.x = lerp(cam.position.x, px * .45, .05);
          cam.position.y = lerp(cam.position.y, -py * .3, .05);
          cam.lookAt(0, 0, 0);
        }
        const sp = clamp(-r.top / r.height);
        const minPx = Math.min(r.width, r.height);
        for (const it of items) {
          const halfH = (cam.position.z - it.z) * tan, halfW = halfH * cam.aspect;
          const s = it.d * minPx * (2 * halfH / r.height) / 2;
          const k = RM ? 1 : clamp((T - .25 - it.i * .07) / 1.2);
          const tx = it.fx * halfW + Math.sin(T * .45 + it.i * 1.7) * halfH * .025;
          const ty = it.fy * halfH + Math.cos(T * .38 + it.i * 2.3) * halfH * .03 + sp * halfH * (.5 + (it.z + 3) * .12);
          // pointer nudge
          plane.constant = -it.z;
          const p = pointer.t && !RM && pointerOnPlane(cam, r, plane);
          if (p) {
            const dx = it.o.position.x - p.x, dy = it.o.position.y - p.y, L = Math.hypot(dx, dy) || 1, R = s * 1.9;
            if (L < R) { it.off.x = lerp(it.off.x, dx / L * (R - L) * .9, .12); it.off.y = lerp(it.off.y, dy / L * (R - L) * .9, .12); it.spin += (R - L) / R * dt * 6; }
          }
          it.off.multiplyScalar(.96); it.spin *= .96;
          const e = easeOut(k);
          it.o.position.set(lerp(tx * .15, tx, e) + it.off.x, lerp(-halfH * .2, ty, e) + it.off.y, lerp(it.z - 5, it.z, e));
          it.o.scale.setScalar(Math.max(.001, s * (RM ? 1 : easeBack(k))));
          it.o.rotation.set(it.rx + T * .12 * it.dir + sp * 1.5 + (1 - e) * 4, it.ry + T * .2 * it.dir + it.spin, it.rz + (1 - e) * 2 * it.dir);
        }
        if (back) {
          const c = back.domElement;
          if (c.clientWidth !== bw || c.clientHeight !== bh) { bw = c.clientWidth; bh = c.clientHeight; back.setSize(bw, bh, false); }
          back.render(bs, cam);
        }
      },
    });
  }

  /* ---------- 2. STORY: tomato flies in, splits, everything converges onto a plate ---------- */
  function sectionOf(proto0) {
    // cross-section of the biggest mesh at x = 0 (normalised space) to size the cut face
    proto0.updateMatrixWorld(true);
    let best = null;
    proto0.traverse(m => { if (m.isMesh && (!best || m.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = m; });
    const p = best.geometry.attributes.position, v = new THREE.Vector3();
    let y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9, xMax = 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(best.matrixWorld);
      xMax = Math.max(xMax, Math.abs(v.x));
      if (Math.abs(v.x) < .07) { y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
    }
    if (y0 > y1) { y0 = z0 = -.9; y1 = z1 = .9; }
    return { cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, ry: (y1 - y0) / 2 * .985, rz: (z1 - z0) / 2 * .985, xMax };
  }
  function halves(type, tex) {
    const base = proto(type), sec = sectionOf(base);
    const capMat = new THREE.MeshPhysicalMaterial({ map: tex, roughness: .38, clearcoat: .6, clearcoatRoughness: .25 });
    return [-1, 1].map(side => {
      const outer = base.clone();
      const local = new THREE.Plane(new THREE.Vector3(side, 0, 0), 0), world = local.clone();
      outer.traverse(m => {
        if (!m.isMesh) return;
        m.material = (Array.isArray(m.material) ? m.material : [m.material]).map(mt => {
          const c = mt.clone(); c.clippingPlanes = [world]; c.clipShadows = true; c.side = THREE.DoubleSide; return c;
        });
        if (m.material.length === 1) m.material = m.material[0];
      });
      const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 64), capMat);
      cap.scale.set(sec.rz, sec.ry, 1);
      cap.position.set(side * .002, sec.cy, sec.cz);
      cap.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      cap.castShadow = true;
      outer.add(cap);
      outer.userData = { local, world, side, xMax: sec.xMax };
      return outer;
    });
  }
  const tomatoTex = canvasTex((g, n) => {
    const c = n / 2;
    g.fillStyle = '#b8200f'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
    let gr = g.createRadialGradient(c, c, 0, c, c, c * .95);
    gr.addColorStop(0, '#f26a3c'); gr.addColorStop(.45, '#e0301a'); gr.addColorStop(1, '#c41a0c');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, c * .94, 0, 7); g.fill();
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + k * Math.PI * 2 / 3;
      g.save(); g.translate(c + Math.cos(a) * c * .47, c + Math.sin(a) * c * .47); g.rotate(a);
      gr = g.createRadialGradient(0, 0, 2, 0, 0, c * .32);
      gr.addColorStop(0, '#f9b070'); gr.addColorStop(.7, '#f07440'); gr.addColorStop(1, '#e2522a');
      g.fillStyle = gr; g.beginPath(); g.ellipse(0, 0, c * .3, c * .24, 0, 0, 7); g.fill();
      g.fillStyle = '#e8c45a';
      for (let s = 0; s < 9; s++) { const b = s / 9 * 7; g.beginPath(); g.ellipse(Math.cos(b) * c * .17, Math.sin(b) * c * .13, 5, 3, b, 0, 7); g.fill(); }
      g.restore();
    }
    gr = g.createRadialGradient(c, c, 0, c, c, c * .22);
    gr.addColorStop(0, '#f59a6a'); gr.addColorStop(1, '#e0502e');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c, c * .2, 0, 7); g.fill();
  });
  const eggTex = canvasTex((g, n) => {
    const c = n / 2;
    g.fillStyle = '#fbfaf4'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
    const gr = g.createRadialGradient(c * .92, c * .9, 4, c, c * 1.02, c * .5);
    gr.addColorStop(0, '#ffb81a'); gr.addColorStop(.75, '#f08a00'); gr.addColorStop(1, '#e07800');
    g.fillStyle = gr; g.beginPath(); g.arc(c, c * 1.04, c * .5, 0, 7); g.fill();
  });

  function storyScene() {
    // Reduced motion: no pin, the plate renders in a reserved slot between the lines.
    const el = RM ? $('.story .cf-layer') : $('.pin');
    const sc = scene3(front, true);
    const cam = new THREE.PerspectiveCamera(30, 1, .1, 200);
    const tan = Math.tan(THREE.MathUtils.degToRad(15));
    // plate
    const prof = [[0, .02], [2.3, .02], [2.45, .07], [3.05, .36], [3.22, .44], [3.26, .48], [3.12, .47], [2.92, .38], [2.38, .15], [2.2, .12], [0, .12]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const plate = new THREE.Mesh(new THREE.LatheGeometry(prof, 96),
      new THREE.MeshPhysicalMaterial({ color: 0xfbfaf6, roughness: .28, clearcoat: 1, clearcoatRoughness: .15 }));
    plate.castShadow = plate.receiveShadow = true;
    sc.add(plate);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .16 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    sc.add(ground);

    const [tL, tR] = halves('tomate', tomatoTex);
    const [eL, eR] = halves('oeuf', eggTex);
    sc.add(tL, tR, eL, eR);
    const up = (side, yaw = 0) => new THREE.Euler(0, yaw, -side * Math.PI / 2); // cut face to +y
    const Y = .12, DZ = .4;
    const R = (a, b) => a + Math.random() * (b - a);
    // plate targets: [object, x, z, scale, final euler]
    const parts = [
      { o: tL, x: -1.5, z: .2, s: .78, e: up(-1, .2), half: 1, late: -.04 },
      { o: tR, x: -.55, z: 1.3, s: .78, e: up(1, .8), half: 1, late: -.03 },
      { o: eL, x: 1.35, z: .25, s: .78, e: up(-1, .3), half: 1, late: .05 },
      { o: eR, x: 1.05, z: 1.3, s: .78, e: up(1, -.5), half: 1, late: .06 },
      { o: food('avocat'), x: -1.15, z: -1.05, s: 1.05, e: new THREE.Euler(-.2, .6, 0), late: .02 },
      { o: food('brocoli'), x: .55, z: -1.15, s: 1, e: new THREE.Euler(0, .4, 0), late: .03 },
      { o: food('brocoli'), x: 1.6, z: -.55, s: .72, e: new THREE.Euler(.3, 2, .2), late: .07 },
    ];
    for (let i = 0; i < 12; i++) {
      const a = R(-.4, 1.9), d = R(.35, 1.0);
      parts.push({ o: food(i % 2 ? 'framboise' : 'myrtille', true), x: .15 + Math.cos(a) * d * .9 - .2, z: .2 + Math.sin(a) * d * .55 - .1, s: R(.2, .25), e: new THREE.Euler(R(0, 6), R(0, 6), R(0, 6)), late: .08 + i * .008 });
    }
    parts.forEach((p, i) => {
      if (!p.half) sc.add(p.o);
      const a = (i / parts.length) * Math.PI * 2 + 1;
      p.from = new THREE.Vector3(Math.cos(a) * 7, R(11, 15), Math.sin(a) * 4 - 2);
      p.spin = new THREE.Euler(R(-4, 4), R(-4, 4), R(-4, 4));
      p.q1 = new THREE.Quaternion().setFromEuler(p.e);
      p.late ||= 0;
    });
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), tmpE = new THREE.Euler();
    const focus = new THREE.Vector3(0, 2.2, 0);
    const v3 = new THREE.Vector3();

    addView({
      el, scene: sc, camera: cam,
      update(dt, T, r) {
        const sr = story.getBoundingClientRect();
        const span = Math.max(1, sr.height - innerHeight);
        const pRaw = RM ? 1 : -sr.top / span;
        const p = clamp(pRaw);
        story.style.setProperty('--p', p.toFixed(4));
        const aspect = cam.aspect;
        // cameras: frontal close-up -> plate from 3/4 above; pulled back on narrow screens
        const fd = Math.max(16, 3.6 / (tan * aspect));
        const pd = Math.max(16.5, 4.6 / (tan * aspect));
        const c = smooth(clamp((p - .55) / .3));
        const cpos = v3.set(0, lerp(focus.y, pd * .76, c), lerp(fd, pd * .64, c));
        cam.position.copy(cpos);
        cam.lookAt(0, lerp(focus.y, -.3, c), lerp(0, .9, c));
        // tomato size: big enough to hide the line behind it
        const halfH = fd * tan;
        const big = Math.min(halfH * .62, halfH * aspect * .5);
        const fly = smooth(clamp((pRaw + .3) / .45));
        const split = smooth(clamp((p - .28) / .26));
        plate.scale.setScalar(Math.max(.001, smooth(clamp((p - .58) / .2))));
        plate.position.y = (1 - smooth(clamp((p - .58) / .2))) * -2;
        for (const [i, part] of parts.entries()) {
          const k = smooth(clamp((p - .6 - part.late) / .26));
          const o = part.o;
          let pos, s, q;
          if (o === tL || o === tR || o === eL || o === eR) {
            const isT = o === tL || o === tR, side = o.userData.side;
            if (isT) {
              const ent = new THREE.Vector3(halfH * aspect * 1.4, halfH * 1.3, -6);
              const base = v3.copy(ent).lerp(focus, fly).clone();
              base.x += side * split * halfH * Math.max(aspect * .78, .5);
              base.y += 0;
              tmpE.set(.25 + (1 - fly) * 3 + p * .6, side * split * .62 + (1 - fly) * 2 - .5 * (1 - split) + T * .05 * (1 - split), .1);
              qa.setFromEuler(tmpE);
              pos = base; s = big * (1 - split * .42); q = qa;
            } else {
              pos = part.from.clone(); s = part.s; q = qa.setFromEuler(part.spin);
            }
            const tgt = new THREE.Vector3(part.x, Y + o.userData.xMax * part.s * .98, part.z + DZ);
            o.position.copy(pos.lerp(tgt, k)); o.position.y += Math.sin(k * Math.PI) * 2.5 * (isT ? 0 : 1);
            o.scale.setScalar(Math.max(.001, lerp(s, part.s, k)));
            o.quaternion.copy(qb.copy(q).slerp(part.q1, k));
            if (!isT) o.visible = k > 0.001;
          } else {
            const tgt = new THREE.Vector3(part.x, Y + part.s * .8, part.z + DZ);
            o.position.copy(part.from).lerp(tgt, k); o.position.y += Math.sin(k * Math.PI) * 3;
            o.scale.setScalar(Math.max(.001, part.s * k));
            o.quaternion.copy(qa.setFromEuler(part.spin).slerp(part.q1, k));
            o.visible = k > 0.001;
          }
        }
        sc.updateMatrixWorld();
        for (const h of [tL, tR, eL, eR]) h.userData.world.copy(h.userData.local).applyMatrix4(h.matrixWorld);
        const key = sc.userData.key;
        key.position.set(-5, 11, 7); key.target.position.set(0, 0, 0);
      },
    });
  }

  /* ---------- 3. OBJECTIVES: one big turning food per colour field ---------- */
  function objectives() {
    $$('.slide').forEach((slide, n) => {
      const el = $('.stage', slide), type = slide.dataset.food;
      const sc = scene3(front, false);
      const cam = new THREE.PerspectiveCamera(30, 1, .1, 100); cam.position.set(0, .4, 9); cam.lookAt(0, 0, 0);
      const hero = food(type);
      const sh = blob(); sh.rotation.x = -Math.PI / 2;
      const sats = Array.from({ length: 6 }, (_, i) => {
        const o = food(i % 3 === 2 ? (type === 'oeuf' ? 'framboise' : 'myrtille') : type, true);
        return { o, a: i / 6 * Math.PI * 2 + n, r: 2.5 + (i % 3) * .4, y: ((i * 37) % 7) / 7 * 2.4 - 1.2, s: .2 + (i % 3) * .07 };
      });
      sc.add(hero, sh, ...sats.map(s => s.o));
      let tiltX = 0, tiltY = 0;
      addView({
        el, scene: sc, camera: cam,
        update(dt, T, r) {
          const fit = Math.min(1, cam.aspect * 1.15);
          const size = 1.9 * fit;
          const intro = RM ? 1 : easeBack(clamp(this.age / 1.1));
          const inside = pointer.x > r.left && pointer.x < r.right && pointer.y > r.top && pointer.y < r.bottom;
          tiltY = lerp(tiltY, inside ? ((pointer.x - r.left) / r.width - .5) * 1.2 : 0, .06);
          tiltX = lerp(tiltX, inside ? ((pointer.y - r.top) / r.height - .5) * .8 : 0, .06);
          hero.scale.setScalar(Math.max(.001, size * (.55 + .45 * intro)));
          hero.position.y = Math.sin(T * .9) * .12 + .15;
          hero.rotation.set(.25 + tiltX + Math.sin(T * .5) * .08, T * .45 + tiltY + (1 - clamp(this.age / 1.1)) * 3, .12);
          sh.position.set(0, -size - .35, 0); sh.scale.setScalar(size * 2.4 * (1 - hero.position.y * .15));
          for (const s of sats) {
            const a = s.a + T * .18;
            s.o.position.set(Math.cos(a) * s.r * fit * 1.2, s.y * fit + Math.sin(T + s.a) * .15, Math.sin(a) * s.r * .8);
            s.o.scale.setScalar(s.s * fit * clamp(intro));
            s.o.rotation.set(T * .6 + s.a, T * .4, 0);
          }
        },
      });
    });
  }

  /* ---------- 4. PILE: hundreds of berries, real-time physics, pointer + touch ---------- */
  function pile() {
    const el = $('#fruits');
    const sc = scene3(front, true);
    const cam = new THREE.PerspectiveCamera(30, 1, .1, 200);
    const N = MOBILE ? 240 : 620, nBlue = Math.round(N * .56);
    const DIST = 30, tan = Math.tan(THREE.MathUtils.degToRad(15)), Hw = 2 * DIST * tan;
    const aspect0 = el.clientWidth / Math.max(1, el.clientHeight);
    const r = Math.sqrt(9.6 * Hw / 2 * aspect0 * (Hw * (MOBILE ? .19 : .2)) / (4.19 * N)), D = 4 * r;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 60), new THREE.ShadowMaterial({ opacity: .2 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);

    // physics state (Verlet)
    const P = new Float32Array(N * 3), O = new Float32Array(N * 3);
    const Q = Array.from({ length: N }, () => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)));
    let halfW = Hw / 2 * aspect0;
    for (let i = 0; i < N; i++) {
      P[i * 3] = (Math.random() * 2 - 1) * (halfW - r);
      P[i * 3 + 1] = Hw * (1.05 + Math.random() * 1.6) + (i / N) * Hw * .6;
      P[i * 3 + 2] = (Math.random() * 2 - 1) * (D - r);
    }
    O.set(P);

    // instanced meshes built from each low-poly part
    const meshes = [];
    for (const [type, from, count] of [['myrtille', 0, nBlue], ['framboise', nBlue, N - nBlue]]) {
      const pr = proto(type, true); pr.updateMatrixWorld(true);
      pr.traverse(m => {
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, count);
        im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
        im.userData = { local: m.matrixWorld.clone(), from, count, scale: type === 'framboise' ? 1.08 : 1 };
        sc.add(im); meshes.push(im);
      });
    }

    // spatial hash (counting sort)
    const cs = 2 * r;
    let nx = 1, ny = 1, nz = 1, start, cellOf = new Int32Array(N), sorted = new Int32Array(N);
    function grid() {
      nx = Math.ceil(2 * halfW / cs) + 2; ny = Math.ceil(Hw * 3 / cs) + 2; nz = Math.ceil(2 * D / cs) + 2;
      start = new Int32Array(nx * ny * nz + 1);
    }
    grid();
    const cx = x => clamp(Math.floor((x + halfW) / cs) + 1, 0, nx - 1);
    const cyf = y => clamp(Math.floor(y / cs) + 1, 0, ny - 1);
    const czf = z => clamp(Math.floor((z + D) / cs) + 1, 0, nz - 1);

    const G = 38, plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const ptr = { x: 0, y: 0, px: 0, py: 0, on: false, splash: 0 };
    function step(h, pr) {
      const h2 = h * h, d2 = 4 * r * r;
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        for (let a = 0; a < 3; a++) {
          const p = P[k + a], v = (p - O[k + a]) * .995;
          O[k + a] = p; P[k + a] = p + v + (a === 1 ? -G * h2 : 0);
        }
      }
      // pointer: a kinematic cylinder along z that also throws berries along its motion
      if (pr) {
        const R = r * 3.2, vx = (pr.x - pr.px), vy = (pr.y - pr.py);
        for (let i = 0; i < N; i++) {
          const k = i * 3, dx = P[k] - pr.x, dy = P[k + 1] - pr.y, L2 = dx * dx + dy * dy, m = R + r;
          if (L2 < m * m) {
            const L = Math.sqrt(L2) || 1e-4, push = (m - L);
            P[k] += dx / L * push; P[k + 1] += dy / L * push;
            O[k] = P[k] - (vx * .5 + dx / L * push * .3); O[k + 1] = P[k + 1] - (vy * .5 + dy / L * push * .3);
          }
        }
      }
      // collisions via hash
      start.fill(0);
      for (let i = 0; i < N; i++) { const c = cx(P[i * 3]) + nx * (cyf(P[i * 3 + 1]) + ny * czf(P[i * 3 + 2])); cellOf[i] = c; start[c + 1]++; }
      for (let c = 0; c < start.length - 1; c++) start[c + 1] += start[c];
      const fill = start.slice();
      for (let i = 0; i < N; i++) sorted[fill[cellOf[i]]++] = i;
      for (let i = 0; i < N; i++) {
        const k = i * 3, ix = cx(P[k]), iy = cyf(P[k + 1]), iz = czf(P[k + 2]);
        for (let z = Math.max(0, iz - 1); z <= Math.min(nz - 1, iz + 1); z++)
          for (let y = Math.max(0, iy - 1); y <= Math.min(ny - 1, iy + 1); y++)
            for (let x = Math.max(0, ix - 1); x <= Math.min(nx - 1, ix + 1); x++) {
              const c = x + nx * (y + ny * z);
              for (let s = start[c]; s < start[c + 1]; s++) {
                const j = sorted[s]; if (j <= i) continue;
                const l = j * 3, dx = P[l] - P[k], dy = P[l + 1] - P[k + 1], dz = P[l + 2] - P[k + 2], q = dx * dx + dy * dy + dz * dz;
                if (q < d2 && q > 1e-9) {
                  const L = Math.sqrt(q), m = (2 * r - L) / L * .5;
                  P[k] -= dx * m; P[k + 1] -= dy * m; P[k + 2] -= dz * m;
                  P[l] += dx * m; P[l + 1] += dy * m; P[l + 2] += dz * m;
                }
              }
            }
      }
      // floor (with friction) + walls
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        if (P[k + 1] < r) { P[k + 1] = r; O[k] = lerp(O[k], P[k], .25); O[k + 2] = lerp(O[k + 2], P[k + 2], .25); O[k + 1] = Math.min(O[k + 1], r + (r - O[k + 1]) * .2); }
        if (P[k] < -halfW + r) { P[k] = -halfW + r; } else if (P[k] > halfW - r) { P[k] = halfW - r; }
        if (P[k + 2] < -D + r) P[k + 2] = -D + r; else if (P[k + 2] > D - r) P[k + 2] = D - r;
      }
    }

    // touch & mouse: hover pushes, a tap/click splashes
    el.addEventListener('pointerenter', () => { ptr.on = true; });
    el.addEventListener('pointerleave', () => { ptr.on = false; });
    el.addEventListener('pointerdown', () => { ptr.splash = 1; ptr.on = true; });

    if (RM) { for (let i = 0; i < 900; i++) step(1 / 120, null); O.set(P); }

    const m4 = new THREE.Matrix4(), m5 = new THREE.Matrix4(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    const qd = new THREE.Quaternion(), axis = new THREE.Vector3();
    const prevP = new Float32Array(P);
    addView({
      el, scene: sc, camera: cam,
      update(dt) {
        const hw = Hw / 2 * cam.aspect;
        if (Math.abs(hw - halfW) > 1e-3) { halfW = hw; grid(); }
        cam.position.set(0, Hw * .5 + 3, DIST); cam.lookAt(0, Hw * .5 - 1.1, 0);
        const key = sc.userData.key;
        key.position.set(-halfW * .4, 26, 16); key.target.position.set(0, 0, 0);
        Object.assign(key.shadow.camera, { left: -halfW - 2, right: halfW + 2, top: 20, bottom: -20 });
        key.shadow.camera.updateProjectionMatrix();
        if (!RM) {
          let pr = null;
          if (ptr.on && pointer.t) {
            const hp = pointerOnPlane(cam, el.getBoundingClientRect(), plane);
            if (hp) {
              if (!ptr.had) { ptr.px = hp.x; ptr.py = hp.y; }
              ptr.x = hp.x; ptr.y = hp.y; ptr.had = true; pr = ptr;
            }
          } else ptr.had = false;
          if (pr && ptr.splash) {
            for (let i = 0; i < N; i++) {
              const k = i * 3, dx = P[k] - pr.x, dy = P[k + 1] - pr.y, L = Math.hypot(dx, dy);
              if (L < r * 9) { const f = (1 - L / (r * 9)) * r * .9; O[k] -= dx / (L || 1) * f; O[k + 1] -= f * (.8 + Math.abs(dy) / (L || 1) * .4); }
            }
            ptr.splash = 0;
          }
          const h = 1 / 180, sub = FIXED_DT ? 36 : Math.max(1, Math.round(Math.min(dt, 1 / 30) * 180)); // 180 Hz substeps
          prevP.set(P);
          for (let s = 0; s < sub; s++) {
            const st = pr && { x: lerp(pr.px, pr.x, (s + 1) / sub), y: lerp(pr.py, pr.y, (s + 1) / sub), px: lerp(pr.px, pr.x, s / sub), py: lerp(pr.py, pr.y, s / sub) };
            step(h, st);
          }
          if (pr) { ptr.px = ptr.x; ptr.py = ptr.y; }
          // rolling: rotate each berry by the distance it travelled
          for (let i = 0; i < N; i++) {
            const k = i * 3, dx = P[k] - prevP[k], dz = P[k + 2] - prevP[k + 2], dy = P[k + 1] - prevP[k + 1], L = Math.hypot(dx, dz) + Math.abs(dy) * .3;
            if (L > 1e-4) { axis.set(dz, 0, -dx).normalize(); if (axis.lengthSq() < .5) axis.set(1, 0, 0); Q[i].premultiply(qd.setFromAxisAngle(axis, L / r)); }
          }
        }
        for (const im of meshes) {
          const { local, from, count, scale } = im.userData;
          for (let n = 0; n < count; n++) {
            const i = from + n;
            m4.compose(pv.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), Q[i], sv.setScalar(r * scale));
            im.setMatrixAt(n, m5.multiplyMatrices(m4, local));
          }
          im.instanceMatrix.needsUpdate = true;
        }
      },
    });
  }

  // Hero first; the other scenes build when the main thread is idle (model generation is ~250 ms).
  const idle = window.requestIdleCallback || (f => setTimeout(f, 60));
  const queue = [hero, storyScene, objectives, pile];
  (function next() {
    const f = queue.shift(); if (!f) return;
    try { f(); } catch (e) { console.warn('[mb] scene failed:', f.name, e); }
    kick(); idle(next, { timeout: 800 });
  })();
}
