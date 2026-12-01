// MB NUTRITION — procedural studio-quality food models for Three.js 0.160 (THREE is passed in, no assets).
// makeFood(type, THREE, opts) -> Object3D (hero detail, centred, fits a unit sphere)
// makeFoodLow(type, THREE) -> {geometry, material} (single merged geometry, vertex colours, < 2k tris)
// studioLights(THREE, scene, renderer, opts) -> {key, fill, rim, ready: Promise} (ACES, sRGB, soft shadows, room env)

export const FOOD_TYPES = ['tomate', 'brocoli', 'avocat', 'oeuf', 'myrtille', 'framboise'];

// ---------- small math helpers ----------
const hash = (x, y, z) => { // integer hash -> 0..1 (much faster than sin-based)
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => fade(clamp01((x - a) / (b - a)));
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const a0 = lerp(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), a1 = lerp(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u);
  const b0 = lerp(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), b1 = lerp(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u);
  return lerp(lerp(a0, a1, v), lerp(b0, b1, v), w);
}
function fbm(x, y, z, oct = 3) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n; // 0..1
}
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Move every vertex: fn(x,y,z) -> [x,y,z]; then recompute normals, welding seams by position.
function reshape(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const r = fn(p.getX(i), p.getY(i), p.getZ(i), i); p.setXYZ(i, r[0], r[1], r[2]); }
  weldNormals(geo);
  return geo;
}
function weldNormals(geo) {
  geo.computeVertexNormals();
  const p = geo.attributes.position, n = geo.attributes.normal, m = new Map();
  const key = (i) => (Math.round(p.getX(i) * 1e4) + 5e4) + (Math.round(p.getY(i) * 1e4) + 5e4) * 1e5 + (Math.round(p.getZ(i) * 1e4) + 5e4) * 1e10; // exact (< 2^53) for |coord| < 5
  for (let i = 0; i < p.count; i++) {
    const k = key(i), a = m.get(k) || [0, 0, 0];
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); m.set(k, a);
  }
  for (let i = 0; i < p.count; i++) {
    const a = m.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1;
    n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
}
// Vertex colours: fn(x,y,z,i) -> THREE.Color (linear)
function paint(THREE, geo, fn) {
  const p = geo.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i), i); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
let _C; // mix() returns a shared scratch colour unless `out` is given: paint() copies it immediately
const mix = (THREE, a, b, t, out) => (out || (_C ||= new THREE.Color())).copy(a).lerp(b, clamp01(t));

// Merge geometries (position/normal/color) into one indexed geometry. Each part may carry a solid colour.
function merge(THREE, parts) {
  let nv = 0, ni = 0;
  for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const [g, solid] of parts) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, ov * 3);
    nor.set(g.attributes.normal.array, ov * 3);
    if (solid) for (let i = 0; i < c; i++) { col[(ov + i) * 3] = solid.r; col[(ov + i) * 3 + 1] = solid.g; col[(ov + i) * 3 + 2] = solid.b; }
    else col.set(g.attributes.color.array, ov * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi++] = g.index.array[i] + ov;
    else for (let i = 0; i < c; i++) idx[oi++] = ov + i;
    ov += c;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Centre the object and scale it so every vertex fits in a sphere of radius `r`.
function fitUnit(THREE, obj, r = 1) {
  obj.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3(), m = new THREE.Matrix4();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    if (o.isInstancedMesh) {
      o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      for (let k = 0; k < o.count; k++) {
        o.getMatrixAt(k, m); m.premultiply(o.matrixWorld);
        for (let c = 0; c < 8; c++) { v.set(c & 1 ? b.max.x : b.min.x, c & 2 ? b.max.y : b.min.y, c & 4 ? b.max.z : b.min.z).applyMatrix4(m); pts.push([v.x, v.y, v.z, 0]); }
      }
    } else {
      const step = Math.max(1, Math.floor(p.count / 4000));
      for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pts.push([v.x, v.y, v.z, 0]); }
    }
  });
  const box = new THREE.Box3();
  for (const q of pts) { box.expandByPoint(v.set(q[0] - q[3], q[1] - q[3], q[2] - q[3])); box.expandByPoint(v.set(q[0] + q[3], q[1] + q[3], q[2] + q[3])); }
  const c = box.getCenter(new THREE.Vector3());
  let R = 0;
  for (const q of pts) R = Math.max(R, Math.hypot(q[0] - c.x, q[1] - c.y, q[2] - c.z) + q[3]);
  const inner = new THREE.Group();
  while (obj.children.length) inner.add(obj.children[0]);
  inner.position.copy(c).multiplyScalar(-1);
  obj.add(inner);
  obj.scale.multiplyScalar(r / R);
  return obj;
}

// Equirect canvas texture matching SphereGeometry UVs; fn(dir x,y,z) -> [r,g,b] 0..255 (sRGB).
function sphereTex(THREE, W, H, fn) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const cx = cv.getContext('2d'), img = cx.createImageData(W, H), d = img.data;
  for (let j = 0; j < H; j++) {
    const v = (j / (H - 1)) * Math.PI, sv = Math.sin(v), cvv = Math.cos(v);
    for (let i = 0; i < W; i++) {
      const u = (i / W) * Math.PI * 2, c = fn(-Math.cos(u) * sv, cvv, Math.sin(u) * sv), k = (j * W + i) * 4;
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

const mats = {}; // shared materials per key (one shader program each)
function mat(THREE, key, make) { return mats[key] || (mats[key] = make()); }
const phys = (THREE, o) => new THREE.MeshPhysicalMaterial(o);

function mesh(THREE, geo, material) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// ---------- TOMATE ----------
// Radius of the tomato along unit direction (x,y,z), before the vertical squash.
function tomatoR(x, y, z) {
  const th = Math.atan2(z, x), s = Math.sqrt(Math.max(0, 1 - y * y));
  const lobes = 0.05 * Math.cos(5 * th + 0.4 * Math.sin(3 * th)) * Math.pow(s, 1.5) * (0.35 + 0.65 * Math.abs(y));
  const top = 0.16 * Math.exp(-Math.pow((1 - y) / 0.07, 1.2)) + 0.05 * Math.exp(-(1 - y) / 0.25); // stem dimple
  const bot = 0.06 * Math.exp(-(1 + y) / 0.08);
  return 1 + lobes - top - bot + 0.012 * (fbm(x * 3 + 7, y * 3, z * 3) - 0.5);
}
const TOM_SQ = 0.8;
function tomatoBody(THREE, w, h) {
  const red = new THREE.Color('#b8140a'), deep = new THREE.Color('#8a0a06'), warm = new THREE.Color('#d2401a'), green = new THREE.Color('#7a7a1c'), streak = new THREE.Color('#e8742e');
  const g = new THREE.SphereGeometry(1, w, h);
  reshape(g, (x, y, z) => { const r = tomatoR(x, y, z); return [x * r, y * r * TOM_SQ, z * r]; });
  return paint(THREE, g, (x, y, z) => {
    const l = Math.hypot(x, y / TOM_SQ, z) || 1, ny = y / TOM_SQ / l;
    let c = mix(THREE, red, deep, fbm(x * 2.5, y * 2.5, z * 2.5) * 0.9 - 0.15);
    c = mix(THREE, c, warm, smooth(0.55, 0.95, ny) * 0.55);
    const th = Math.atan2(z, x); // faint lighter streaks radiating from the calyx
    c = mix(THREE, c, streak, smooth(0.55, 0.85, vnoise(th * 9, ny * 3, 0.5)) * smooth(0.45, 0.85, ny) * 0.45);
    return mix(THREE, c, green, smooth(0.93, 0.985, ny) * 0.5);
  });
}
// One sepal of the calyx lying on the tomato surface, curling up at the tip.
function sepalGeo(THREE, a, len, wid, curl, segs = 14) {
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, phi = 0.03 + t * len;
    const w = wid * (t < 0.12 ? 0.55 + t * 3.5 : Math.pow(1 - (t - 0.12) / 0.88, 0.9));
    for (let j = -1; j <= 1; j++) {
      const off = (j * w) / Math.sin(Math.max(phi, 0.06)) * 0.9; // angular half width
      const th = a + off, sp = Math.sin(phi), cp = Math.cos(phi);
      const x = sp * Math.cos(th), y = cp, z = sp * Math.sin(th);
      const lift = 0.012 + curl * Math.pow(t, 3) + (j === 0 ? 0.012 : 0);
      const r = tomatoR(x, y, z) + lift;
      pos.push(x * r, y * r * TOM_SQ, z * r);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < 2; j++) {
    const a0 = i * 3 + j, b0 = a0 + 3;
    idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function stemGeo(THREE, seg) {
  const topY = tomatoR(0, 1, 0) * TOM_SQ;
  const prof = [[0.0, -0.02], [0.055, -0.02], [0.05, 0.03], [0.036, 0.07], [0.033, 0.16], [0.036, 0.2], [0.0, 0.205]].map((p) => new THREE.Vector2(p[0], p[1]));
  const g = new THREE.LatheGeometry(prof, seg);
  reshape(g, (x, y, z) => [x + 0.06 * Math.pow(Math.max(0, y) / 0.2, 2), y + topY, z]); // slight bend
  return g;
}
function makeTomato(THREE) {
  const grp = new THREE.Group();
  const skin = mat(THREE, 'tom', () => phys(THREE, { vertexColors: true, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.2, specularIntensity: 0.4, envMapIntensity: 0.7 }));
  const leaf = mat(THREE, 'tomLeaf', () => phys(THREE, { color: '#2a5e17', roughness: 0.6, sheen: 0.35, sheenColor: new THREE.Color('#8fbf6a'), sheenRoughness: 0.7, side: THREE.DoubleSide }));
  grp.add(mesh(THREE, tomatoBody(THREE, 128, 96), skin));
  const r = rng(5);
  for (let k = 0; k < 6; k++) grp.add(mesh(THREE, sepalGeo(THREE, (k / 6) * Math.PI * 2 + r() * 0.3, 0.78 + r() * 0.22, 0.16, 0.04 + r() * 0.08, 20), leaf));
  grp.add(mesh(THREE, stemGeo(THREE, 20), leaf));
  return grp;
}
function lowTomato(THREE) {
  const parts = [[tomatoBody(THREE, 28, 18)]];
  for (let k = 0; k < 5; k++) parts.push([sepalGeo(THREE, (k / 5) * Math.PI * 2, 0.75, 0.15, 0.05, 5), new THREE.Color('#2f6a1a')]);
  parts.push([stemGeo(THREE, 6), new THREE.Color('#3d7322')]);
  return { geometry: merge(THREE, parts), material: mat(THREE, 'tomLow', () => phys(THREE, { vertexColors: true, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.2, side: THREE.DoubleSide })) };
}

// ---------- BROCOLI ----------
function brocoliLayout() {
  const heads = [[0, 0.42, 0, 0.36]];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; heads.push([Math.cos(a) * 0.42, 0.24 + 0.05 * Math.sin(i * 2.1), Math.sin(a) * 0.42, 0.31]); }
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + 0.75; heads.push([Math.cos(a) * 0.66, -0.02 + 0.05 * Math.cos(i * 1.7), Math.sin(a) * 0.66, 0.22]); }
  return heads;
}
// Bumpy floret head: big sub-floret lumps on a squashed sphere.
function headR(x, y, z, k) { return 1 + 0.16 * (fbm(x * 2.6 + k * 3.1, y * 2.6, z * 2.6 + k, 2) - 0.5) * 2 * 0.5 + 0.05 * (vnoise(x * 9 + k, y * 9, z * 9) - 0.5); }
function stalkGeo(THREE, seg, rows) {
  const prof = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, y = -1.02 + t * 0.92;
    prof.push(new THREE.Vector2(0.17 - 0.03 * Math.sin(t * Math.PI * 0.8) + 0.13 * Math.pow(t, 4), y));
  }
  prof.unshift(new THREE.Vector2(0, -1.02));
  return new THREE.LatheGeometry(prof, seg);
}
function makeBrocoli(THREE) {
  const grp = new THREE.Group();
  const stalkM = mat(THREE, 'brStalk', () => phys(THREE, { vertexColors: true, roughness: 0.45, sheen: 0.3, sheenColor: new THREE.Color('#e8f5c0'), clearcoat: 0.25, clearcoatRoughness: 0.4 }));
  const headM = mat(THREE, 'brHead', () => new THREE.MeshStandardMaterial({ color: '#1e3c13', roughness: 0.85 }));
  const budM = mat(THREE, 'brBud', () => phys(THREE, { roughness: 0.62, sheen: 0.5, sheenColor: new THREE.Color('#9fc48a'), sheenRoughness: 0.7 }));
  const pale = new THREE.Color('#8fb04e'), paler = new THREE.Color('#c9d88c'), dk = new THREE.Color('#4f7a26');
  const stalk = stalkGeo(THREE, 40, 24);
  paint(THREE, stalk, (x, y, z) => {
    const th = Math.atan2(z, x);
    let c = mix(THREE, pale, dk, 0.35 * vnoise(th * 6, y * 1.5, 0) + smooth(-0.4, -0.1, y) * 0.3);
    return y < -1.01 ? paler.clone() : c;
  });
  grp.add(mesh(THREE, stalk, stalkM));
  const heads = brocoliLayout();
  // branches: tubes from the stalk top to each head
  for (const h of heads.slice(1)) {
    const a = new THREE.Vector3(h[0] * 0.15, -0.22, h[2] * 0.15), b = new THREE.Vector3(h[0] * 0.75, h[1] - 0.25, h[2] * 0.75), e = new THREE.Vector3(h[0], h[1] - h[3] * 0.4, h[2]);
    const tg = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, b, e), 10, 0.035 + h[3] * 0.12, 10);
    paint(THREE, tg, () => pale);
    grp.add(mesh(THREE, tg, stalkM));
  }
  const greens = ['#1d3d15', '#24481a', '#2a521d', '#2e5a1f', '#34612a', '#2a4a30', '#3d6b26', '#1f4220'].map((s) => new THREE.Color(s));
  const r = rng(11), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // one shared bumpy head geometry, placed per head with a random spin (hides the repetition)
  const unit = reshape(new THREE.SphereGeometry(1, 40, 30), (x, y, z) => { const q = headR(x, y, z, 0); return [x * q, y * q * 0.82, z * q]; });
  const H = new THREE.Matrix4(), hq = new THREE.Quaternion(), e = new THREE.Euler();
  let total = 0;
  const counts = heads.map((h) => (total += Math.round(5200 * h[3] * h[3]), Math.round(5200 * h[3] * h[3])));
  const bg = new THREE.IcosahedronGeometry(1, 1);
  bg.setAttribute('normal', bg.attributes.position.clone()); // round shading on tiny buds
  const im = new THREE.InstancedMesh(bg, budM, total);
  const col = new THREE.Color();
  let j = 0;
  heads.forEach((h, hi) => {
    hq.setFromEuler(e.set((r() - 0.5) * 0.3, r() * 6.3, (r() - 0.5) * 0.3));
    H.compose(p.set(h[0], h[1], h[2]), hq, s.set(h[3], h[3], h[3]));
    const hm = mesh(THREE, unit, headM);
    H.decompose(hm.position, hm.quaternion, hm.scale);
    grp.add(hm);
    const n = counts[hi];
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / n) * 1.25; // upper part of the head only
      const rr = Math.sqrt(Math.max(0, 1 - y * y)), th = i * 2.39996 + r() * 0.3;
      const x = Math.cos(th) * rr, z = Math.sin(th) * rr, R = headR(x, y, z, 0);
      q.setFromUnitVectors(up, v.set(x, y * 0.82, z).normalize());
      const sc = 0.07 + r() * 0.045;
      m.compose(p.set(x * R, y * R * 0.82, z * R), q, s.set(sc, sc * 0.8, sc)).premultiply(H);
      im.setMatrixAt(j, m);
      im.setColorAt(j++, col.copy(greens[Math.floor(r() * greens.length)]).multiplyScalar(0.85 + r() * 0.3));
    }
  });
  im.castShadow = im.receiveShadow = true;
  grp.add(im);
  return grp;
}
function lowBrocoli(THREE) {
  const parts = [[stalkGeo(THREE, 10, 6), new THREE.Color('#9fbf5c')]];
  const greens = ['#24481a', '#2e5a1f', '#3b6b26'].map((s) => new THREE.Color(s));
  brocoliLayout().slice(0, 7).forEach((h, i) => {
    const g = new THREE.IcosahedronGeometry(1, 2);
    const [cx, cy, cz, r] = [h[0] * 1.15, h[1] + 0.05, h[2] * 1.15, h[3] * 1.25];
    reshape(g, (x, y, z) => { const q = headR(x, y, z, i) * r; return [cx + x * q, cy + y * q * 0.82, cz + z * q]; });
    parts.push([g, greens[i % 3]]);
  });
  return { geometry: merge(THREE, parts), material: mat(THREE, 'brLow', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: false })) };
}

// ---------- AVOCAT (halved, pit in the cut face facing +Z) ----------
const avoR = (y) => Math.sqrt(Math.max(0, 1 - y * y)) * (0.56 + 0.3 * (0.5 - 0.5 * y)) * 0.92;
const PIT = { y: -0.3, r: 0.34 };
function avoProfile(THREE, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const y = -Math.cos((i / n) * Math.PI); pts.push(new THREE.Vector2(Math.max(1e-4, avoR(y)), y)); }
  pts[0].x = pts[n].x = 0;
  return pts;
}
function avoSkin(THREE, seg, rows, bumps) {
  const g = new THREE.LatheGeometry(avoProfile(THREE, rows), seg, Math.PI / 2, Math.PI);
  if (bumps) reshape(g, (x, y, z) => {
    const l = Math.hypot(x, z) || 1, d = 0.016 * (fbm(x * 13, y * 13, z * 13, 3) - 0.5) + 0.006 * vnoise(x * 40, y * 40, z * 40);
    return [x + (x / l) * d * Math.min(1, l * 8), y, z + (z / l) * d * Math.min(1, l * 8)];
  });
  const a = new THREE.Color('#1c2a0b'), b = new THREE.Color('#3d4f17'), c = new THREE.Color('#5a5a1f');
  return paint(THREE, g, (x, y, z) => mix(THREE, mix(THREE, a, b, fbm(x * 4, y * 4, z * 4)), c, bumps ? smooth(0.62, 0.75, vnoise(x * 30, y * 30, z * 30)) * 0.5 : 0));
}
// Cut face: polar grid from the pit centre to the outline, flesh gradient by normalised radius.
function avoFace(THREE, M, K) {
  const pos = [], col = [], idx = [];
  const cols = [[0, '#eedc52'], [0.45, '#e2d94a'], [0.7, '#bdd03c'], [0.87, '#8fba33'], [0.95, '#5a8a24'], [0.975, '#3d6a18'], [0.985, '#1c2c08'], [1, '#141f06']].map(([t, s]) => [t, new THREE.Color(s)]);
  const grad = (t) => { for (let i = 1; i < cols.length; i++) if (t <= cols[i][0]) return mix(THREE, cols[i - 1][1], cols[i][1], (t - cols[i - 1][0]) / (cols[i][0] - cols[i - 1][0])); return cols[cols.length - 1][1]; };
  const bound = (a) => { // ray from pit centre at angle a hits outline: bisection on distance
    const dx = Math.cos(a), dy = Math.sin(a);
    let lo = 0, hi = 2.2;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2, y = PIT.y + dy * m; (Math.abs(y) < 1 && Math.abs(dx * m) < avoR(y)) ? (lo = m) : (hi = m); }
    return lo;
  };
  for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2, L = bound(a) * 0.997;
    for (let k = 0; k <= K; k++) {
      const s = 1 - Math.pow(1 - k / K, 1.6), d = L * s, // denser rings near the rind
        x = Math.cos(a) * d, y = PIT.y + Math.sin(a) * d;
      const n = fbm(x * 9, y * 9, 1.3, 2);
      pos.push(x, y, 0.003 * n);
      const fib = vnoise(a * 40, s * 3, 2.7) - 0.5; // radial fibres
      const c = grad(Math.pow(s, 1.1) + 0.04 * (n - 0.5) + 0.05 * fib * s);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < M; i++) for (let k = 0; k < K; k++) {
    const a = i * (K + 1) + k, b = ((i + 1) % M) * (K + 1) + k;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function pitGeo(THREE, w, h) {
  const g = new THREE.SphereGeometry(PIT.r, w, h);
  reshape(g, (x, y, z) => [x, y * 1.08 + PIT.y, z * 0.9 - 0.02]);
  return g;
}
const pitColor = (x, y, z) => {
  const tan = fbm(x * 2.5 + 4, y * 5, z * 2.5, 3), v1 = Math.abs(fbm(x * 3, y * 1.6, z * 3, 3) - 0.5), v2 = Math.abs(fbm(x * 7 + 9, y * 3, z * 7, 2) - 0.5);
  const vein = 0.55 * Math.max(1 - smooth(0, 0.014, v1), 0.6 * (1 - smooth(0, 0.01, v2)));
  const t = smooth(0.4, 0.75, tan);
  return [lerp(lerp(112, 150, t), 58, vein), lerp(lerp(64, 98, t), 28, vein), lerp(lerp(30, 56, t), 12, vein)];
};
function makeAvocat(THREE) {
  const grp = new THREE.Group();
  const skinM = mat(THREE, 'avSkin', () => phys(THREE, { vertexColors: true, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.5, side: THREE.DoubleSide }));
  const fleshM = mat(THREE, 'avFlesh', () => phys(THREE, { vertexColors: true, roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.1, sheen: 0.15, sheenColor: new THREE.Color('#e8e070') }));
  const pitM = mat(THREE, 'avPit', () => { const t = sphereTex(THREE, 256, 128, pitColor); return phys(THREE, { map: t, bumpMap: t, bumpScale: 0.6, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }); });
  grp.add(mesh(THREE, avoSkin(THREE, 96, 90, true), skinM));
  grp.add(mesh(THREE, avoFace(THREE, 200, 36), fleshM));
  grp.add(mesh(THREE, pitGeo(THREE, 48, 36), pitM));
  grp.rotation.z = -0.12;
  return grp;
}
function lowAvocat(THREE) {
  return {
    geometry: merge(THREE, [[avoSkin(THREE, 14, 14, false)], [avoFace(THREE, 22, 5)], [pitGeo(THREE, 12, 8), new THREE.Color('#6b3a1c')]]),
    material: mat(THREE, 'avLow', () => phys(THREE, { vertexColors: true, roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide })),
  };
}

// ---------- OEUF ----------
const eggR = (y) => 0.74 * Math.sqrt(Math.max(0, 1 - y * y)) * (1 - 0.13 * y);
function eggGeo(THREE, seg, rows) {
  const pts = [];
  for (let i = 0; i <= rows; i++) { const y = -Math.cos((i / rows) * Math.PI); pts.push(new THREE.Vector2(eggR(y), y)); }
  return new THREE.LatheGeometry(pts, seg);
}
function eggTex(THREE) {
  const W = 1024, H = 512, cv = document.createElement('canvas'), sm = document.createElement('canvas');
  cv.width = W; cv.height = H; sm.width = 128; sm.height = 64;
  const sx = sm.getContext('2d'), img = sx.createImageData(128, 64), d = img.data;
  for (let j = 0; j < 64; j++) for (let i = 0; i < 128; i++) { // soft mottling, upscaled
    const u = (i / 128) * Math.PI * 2, t = fbm(Math.cos(u) * 2.2, (j / 64) * 4.4, Math.sin(u) * 2.2, 4), k = (j * 128 + i) * 4;
    d[k] = 184 + 36 * t; d[k + 1] = 122 + 34 * t; d[k + 2] = 78 + 28 * t; d[k + 3] = 255;
  }
  sx.putImageData(img, 0, 0);
  const x = cv.getContext('2d');
  x.drawImage(sm, 0, 0, W, H);
  const r = rng(3);
  for (let i = 0; i < 2600; i++) { // speckles
    const big = r() < 0.08, a = big ? 0.18 + r() * 0.2 : 0.12 + r() * 0.3;
    x.fillStyle = r() < 0.75 ? `rgba(110,60,32,${a})` : `rgba(250,225,195,${a})`;
    x.beginPath();
    x.ellipse(r() * W, 20 + r() * (H - 40), big ? 1.5 + r() * 2.5 : 0.5 + r() * 1.1, big ? 1 + r() * 1.5 : 0.4 + r() * 0.8, r() * 3, 0, 7);
    x.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function makeOeuf(THREE) {
  const m = mat(THREE, 'egg', () => { const t = eggTex(THREE); return phys(THREE, { map: t, bumpMap: t, bumpScale: 1.2, roughness: 0.58, sheen: 0.35, sheenColor: new THREE.Color('#fff2e0'), sheenRoughness: 0.8, clearcoat: 0.08, clearcoatRoughness: 0.6 }); });
  const grp = new THREE.Group();
  grp.add(mesh(THREE, eggGeo(THREE, 72, 64), m));
  grp.rotation.z = -0.18;
  return grp;
}
function lowOeuf(THREE) {
  const g = eggGeo(THREE, 22, 16);
  const a = new THREE.Color('#cf9466'), b = new THREE.Color('#bd7f52');
  paint(THREE, g, (x, y, z) => mix(THREE, a, b, fbm(x * 3, y * 3, z * 3)));
  return { geometry: merge(THREE, [[g]]), material: mat(THREE, 'eggLow', () => phys(THREE, { vertexColors: true, roughness: 0.6, sheen: 0.3, sheenColor: new THREE.Color('#fff2e0') })) };
}

// ---------- MYRTILLE ----------
function blueR(x, y, z) {
  const phi = Math.acos(Math.max(-1, Math.min(1, y))), th = Math.atan2(z, x);
  const dip = 0.24 * Math.exp(-Math.pow(phi / 0.27, 2));
  const pt = Math.pow(Math.max(0, Math.cos(5 * th)), 6); // five sharp sepal points
  const lip = 0.1 * Math.exp(-Math.pow((phi - 0.27 - 0.08 * pt) / 0.06, 2)) * (0.15 + 0.85 * pt);
  return 1 - dip + lip - 0.03 * Math.exp(-(1 + y) / 0.1) + 0.012 * (fbm(x * 2.5, y * 2.5, z * 2.5) - 0.5);
}
function blueGeo(THREE, w, h, tex) {
  const g = new THREE.SphereGeometry(1, w, h);
  reshape(g, (x, y, z) => { const r = blueR(x, y, z); return [x * r, y * r * 0.8, z * r]; });
  const navy = new THREE.Color(tex ? '#ffffff' : '#141a40'), dusty = new THREE.Color('#2a3768'), crown = new THREE.Color(tex ? '#5a3a50' : '#2a1a2c'), brown = new THREE.Color(tex ? '#806070' : '#4a3238');
  return paint(THREE, g, (x, y, z) => {
    const l = Math.hypot(x, y / 0.8, z) || 1, phi = Math.acos(Math.max(-1, Math.min(1, y / 0.8 / l)));
    let c = tex ? navy : mix(THREE, navy, dusty, smooth(0.35, 0.75, fbm(x * 2 + 3, y * 2, z * 2, 3)) * 0.85);
    c = mix(THREE, c, crown, smooth(0.38, 0.26, phi));
    return mix(THREE, c, brown, smooth(0.16, 0.05, phi) * 0.8);
  });
}
// Deep navy skin under a crisp, patchy matte bloom with fine dust specks.
const blueColor = (x, y, z) => {
  const rub = smooth(0.6, 0.72, fbm(x * 3.5 + 3, y * 3.5, z * 3.5, 3)), fine = vnoise(x * 90, y * 90, z * 90), mid = vnoise(x * 14, y * 14, z * 14);
  const b = clamp01(0.78 - 0.7 * rub + 0.22 * (mid - 0.5) + (fine > 0.75 ? 0.1 : 0)); // b=1: full bloom, 0: rubbed glossy skin
  return [lerp(16, 56, b), lerp(20, 66, b), lerp(48, 104, b)];
};
function makeMyrtille(THREE) {
  const m = mat(THREE, 'blue', () => { const t = sphereTex(THREE, 384, 192, blueColor); return phys(THREE, { map: t, vertexColors: true, roughness: 0.66, sheen: 0.45, sheenColor: new THREE.Color('#6a7db4'), sheenRoughness: 0.5 }); });
  const grp = new THREE.Group();
  grp.add(mesh(THREE, blueGeo(THREE, 128, 96, true), m));
  grp.rotation.x = 0.55;
  return grp;
}
function lowMyrtille(THREE) {
  return { geometry: merge(THREE, [[blueGeo(THREE, 22, 16)]]), material: mat(THREE, 'blueLow', () => phys(THREE, { vertexColors: true, roughness: 0.5, sheen: 0.75, sheenColor: new THREE.Color('#5d6fa6'), sheenRoughness: 0.4 })) };
}

// ---------- FRAMBOISE ----------
// Thimble profile: wide rounded base, rounded tip at +Y.
const raspR = (y) => 0.66 * Math.sqrt(Math.max(0, 1 - Math.pow((y + 0.05) / 0.9, 2))) * (1 - 0.18 * y) * (y < -0.6 ? 1 - Math.pow((-0.6 - y) / 0.4, 2) * 0.35 : 1);
function raspDrupelets(n, seed) {
  const out = [], r = rng(seed);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, y = 0.86 - t * 1.52, th = i * 2.39996 + r() * 0.15;
    const R = raspR(y), x = Math.cos(th) * R, z = Math.sin(th) * R;
    const dy = (raspR(y + 0.01) - raspR(y - 0.01)) / 0.02; // outward normal from profile slope
    const nrm = [Math.cos(th), -dy, Math.sin(th)], l = Math.hypot(...nrm);
    out.push({ p: [x, y, z], n: nrm.map((v) => v / l), s: (0.15 + 0.03 * r()) * (0.55 + 0.45 * Math.sqrt(Math.min(1, R / 0.55))), v: r() });
  }
  return out;
}
function raspCore(THREE, seg, rows) {
  const pts = [];
  for (let i = 0; i <= rows; i++) { const y = 0.82 - (i / rows) * 1.6; pts.push(new THREE.Vector2(raspR(y) * 0.92, y)); }
  pts.unshift(new THREE.Vector2(0, 0.84));
  return new THREE.LatheGeometry(pts.reverse(), seg);
}
function makeFramboise(THREE) {
  const grp = new THREE.Group();
  const dm = mat(THREE, 'rasp', () => phys(THREE, { roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.22, sheen: 0.3, sheenColor: new THREE.Color('#d0102c'), sheenRoughness: 0.4 }));
  const cm = mat(THREE, 'raspCore', () => new THREE.MeshStandardMaterial({ color: '#5e0614', roughness: 0.6 }));
  const hm = mat(THREE, 'raspHair', () => new THREE.MeshStandardMaterial({ color: '#e8c9b0', roughness: 0.7 }));
  grp.add(mesh(THREE, raspCore(THREE, 32, 24), cm));
  const ds = raspDrupelets(96, 7);
  const dg = new THREE.SphereGeometry(1, 16, 12);
  const im = new THREE.InstancedMesh(dg, dm, ds.length), hairs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0015, 0.003, 1, 3).translate(0, 0.5, 0), hm, ds.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), r = rng(9);
  const c1 = new THREE.Color('#6e0418'), c2 = new THREE.Color('#a80c28'), c3 = new THREE.Color('#c41a3a');
  ds.forEach((d, i) => {
    v.set(...d.n); q.setFromUnitVectors(up, v);
    m.compose(new THREE.Vector3(...d.p), q, new THREE.Vector3(d.s * 1.08, d.s * 0.78, d.s * 1.08));
    im.setMatrixAt(i, m);
    im.setColorAt(i, mix(THREE, mix(THREE, c1, c2, d.v), c3, r() * 0.25));
    const tip = new THREE.Vector3(...d.p).addScaledVector(v, d.s * 0.85), hq = new THREE.Quaternion().setFromUnitVectors(up, v.clone().add(new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.8)).normalize());
    hairs.setMatrixAt(i, m.compose(tip, hq, new THREE.Vector3(1, r() < 0.5 ? 0 : 0.035 + r() * 0.04, 1)));
  });
  for (const o of [im, hairs]) { o.castShadow = o.receiveShadow = true; grp.add(o); }
  return grp;
}
function lowFramboise(THREE) {
  const parts = [[raspCore(THREE, 10, 8), new THREE.Color('#6a0818')]];
  const c1 = new THREE.Color('#7a0619'), c2 = new THREE.Color('#b0102c');
  for (const d of raspDrupelets(64, 7)) {
    const g = new THREE.IcosahedronGeometry(d.s * 1.45, 0);
    g.setAttribute('normal', g.attributes.position.clone());
    g.attributes.normal.array.forEach((_, i, a) => { if (i % 3 === 0) { const l = Math.hypot(a[i], a[i + 1], a[i + 2]); a[i] /= l; a[i + 1] /= l; a[i + 2] /= l; } }); // round shading
    g.translate(...d.p);
    parts.push([g, mix(THREE, c1, c2, d.v, new THREE.Color())]);
  }
  return { geometry: merge(THREE, parts), material: mat(THREE, 'raspLow', () => phys(THREE, { vertexColors: true, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.15, sheen: 0.3, sheenColor: new THREE.Color('#d0102c') })) };
}

// ---------- public API ----------
const HIGH = { tomate: makeTomato, brocoli: makeBrocoli, avocat: makeAvocat, oeuf: makeOeuf, myrtille: makeMyrtille, framboise: makeFramboise };
const LOW = { tomate: lowTomato, brocoli: lowBrocoli, avocat: lowAvocat, oeuf: lowOeuf, myrtille: lowMyrtille, framboise: lowFramboise };
const lowCache = {};

export function makeFood(type, THREE, opts = {}) {
  if (!HIGH[type]) throw new Error(`unknown food: ${type}`);
  const root = new THREE.Group();
  root.add(HIGH[type](THREE, opts));
  fitUnit(THREE, root, opts.radius || 1);
  root.name = type;
  return root;
}

// Cached: piles reuse one geometry/material per type. Geometry is centred and fits a unit sphere.
export function makeFoodLow(type, THREE) {
  if (lowCache[type]) return lowCache[type];
  if (!LOW[type]) throw new Error(`unknown food: ${type}`);
  const { geometry, material } = LOW[type](THREE);
  const tmp = new THREE.Group(), mm = new THREE.Mesh(geometry, material);
  const rot = { avocat: [0, 0, -0.12], oeuf: [0, 0, -0.18], myrtille: [0.55, 0, 0] }[type];
  if (rot) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  tmp.add(mm); fitUnit(THREE, tmp, 1);
  const inner = tmp.children[0];
  geometry.applyMatrix4(new THREE.Matrix4().makeScale(tmp.scale.x, tmp.scale.y, tmp.scale.z).multiply(new THREE.Matrix4().makeTranslation(inner.position.x, inner.position.y, inner.position.z)));
  geometry.computeBoundingSphere();
  return (lowCache[type] = { geometry, material });
}

// Soft studio key/fill/rim + RoomEnvironment reflections. Pass opts.RoomEnvironment to avoid the dynamic import.
export function studioLights(THREE, scene, renderer, opts = {}) {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure ?? 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const key = new THREE.DirectionalLight('#fff1e0', 2.6);
  key.position.set(-4, 7, 5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.5, far: 30 });
  const fill = new THREE.DirectionalLight('#e6efff', 0.7);
  fill.position.set(6, 2, 4);
  const rim = new THREE.DirectionalLight('#ffffff', 1.8);
  rim.position.set(2, 4, -7);
  const hemi = new THREE.HemisphereLight('#fff8ee', '#d9c7b0', 0.35);
  scene.add(key, key.target, fill, rim, hemi);
  const apply = (RoomEnvironment) => {
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    pm.dispose();
    scene.environment = env;
    return env;
  };
  const ready = opts.RoomEnvironment
    ? Promise.resolve(apply(opts.RoomEnvironment))
    : import('three/addons/environments/RoomEnvironment.js').then((m) => apply(m.RoomEnvironment));
  return { key, fill, rim, hemi, ready };
}
