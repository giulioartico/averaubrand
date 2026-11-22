/* ------------------------------------------------------------------
   Averau — modello 3D degli occhiali
   Il sito usa il modello Blender esportato in models/averau.glb
   (createGlassesFromGLB). Il modello costruito in codice qui sotto
   (createGlasses) resta come riserva se il file non si carica.
------------------------------------------------------------------- */
import * as THREE from '../vendor/three.bundle.min.js';

const V2 = THREE.Vector2;

/* curvatura del frontale (wrap): z = -K·x² */
const WRAP = 0.0022;
const bendZ = (x) => -WRAP * x * x;

/* Larghezza del frontale in unità di scena (serve per dimensionare) */
export const FRONT_WIDTH = 1.38;

/* ---------- Colorazioni (modificabili) ---------- */
export const COLORWAYS = {
  avana: {
    label: 'Avana',
    texture: 'tortoise', // modello di riserva
    glb: 'baked',        // texture del file Blender (dark havana)
    color: '#ffffff',
    roughness: 0.32,
    clearcoat: 0.55,
    glow: 0.22,          // luce che attraversa le zone ambrate (finta traslucenza)
    opacity: 1,
    lens: ['#0c1710', '#4a6650'],
    swatch: '#4a2a12',
  },
  pece: {
    label: 'Pece',
    texture: null,
    color: '#0b0b0b',
    roughness: 0.26,
    clearcoat: 0.7,
    opacity: 1,
    lens: ['#0e1111', '#4b5150'],
    swatch: '#121212',
  },
  ocra: {
    label: 'Ocra',
    texture: 'honey',
    glb: 'ocra',         // models/textures/ocra_*.jpg
    color: '#ffffff',
    roughness: 0.28,
    clearcoat: 0.6,
    glow: 0.35,
    opacity: 0.92,
    lens: ['#3a2312', '#a8743e'],
    swatch: '#c48a35',
  },
  aria: {
    label: 'Aria',
    texture: null,
    color: '#d7ddda',
    roughness: 0.12,
    clearcoat: 0.8,
    opacity: 0.42,
    lens: ['#18241c', '#5b6f57'],
    swatch: '#c9d1ce',
  },
  marne: {
    label: 'Marne',
    texture: null,
    color: '#5c554d',
    roughness: 0.55,
    clearcoat: 0.12,
    opacity: 1,
    lens: ['#1b2320', '#58635d'],
    swatch: '#857d72',
  },
};

/* ---------- Geometria 2D ---------- */

/* Forma della lente destra (vista da davanti), +x = lato tempia.
   Ottagono: alto dritto, smussi piccoli in alto, grandi in basso. */
const LENS = [
  [-14, -21], [18, -21], [27, -12], [27, 15],
  [22, 21], [-20, 21], [-25, 16], [-24, -11],
].map(([x, y]) => new V2(x, y));

/* spessore del cerchio per ogni lato (mm) — più spesso in alto */
const RIM = [5, 5.5, 6, 7, 7.5, 6, 5, 5];
const EYE_CX = 34;

function offsetPoly(pts, d) {
  const n = pts.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const e = b.clone().sub(a).normalize();
    const nrm = new V2(e.y, -e.x);
    const di = Array.isArray(d) ? d[i] : d;
    lines.push({ p: a.clone().addScaledVector(nrm, di), e });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n], L2 = lines[i];
    const cross = L1.e.x * L2.e.y - L1.e.y * L2.e.x;
    const dp = L2.p.clone().sub(L1.p);
    const t = (dp.x * L2.e.y - dp.y * L2.e.x) / cross;
    out.push(L1.p.clone().addScaledVector(L1.e, t));
  }
  return out;
}

function roundedPath(path, pts, r) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const v1 = p0.clone().sub(p1).normalize();
    const v2 = p2.clone().sub(p1).normalize();
    const rr = Math.min(r, p0.distanceTo(p1) / 2.2, p2.distanceTo(p1) / 2.2);
    const a = p1.clone().addScaledVector(v1, rr);
    const b = p1.clone().addScaledVector(v2, rr);
    if (i === 0) path.moveTo(a.x, a.y); else path.lineTo(a.x, a.y);
    path.quadraticCurveTo(p1.x, p1.y, b.x, b.y);
  }
  path.closePath();
  return path;
}

function placePts(pts, cx, s) {
  const out = pts.map((p) => new V2(cx + s * p.x, p.y));
  return s < 0 ? out.reverse() : out;
}

/* applica la curvatura a posizioni e normali */
function bendGeometry(geo) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, pos.getZ(i) + bendZ(x));
    if (nor) {
      const nx = nor.getX(i) + 2 * WRAP * x * nor.getZ(i);
      const ny = nor.getY(i), nz = nor.getZ(i);
      const l = Math.hypot(nx, ny, nz) || 1;
      nor.setXYZ(i, nx / l, ny / l, nz / l);
    }
  }
  pos.needsUpdate = true;
  if (nor) nor.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

function lineLoop(points2d, zFn, mat) {
  const arr = [];
  for (const p of points2d) arr.push(p.x, p.y, zFn(p));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  return new THREE.LineLoop(g, mat);
}

/* lente curva: anelli concentrici per poterla bombare */
function lensGeometry(boundary, z0, dome) {
  const pts = boundary.slice();
  if (pts[0].distanceTo(pts[pts.length - 1]) < 0.01) pts.pop();
  const c = new V2();
  pts.forEach((p) => c.add(p));
  c.divideScalar(pts.length);
  const R = 7, N = pts.length;
  const pos = [], gy = [];
  let ymin = Infinity, ymax = -Infinity;
  pts.forEach((p) => { ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y); });
  const push = (x, y, rho) => {
    pos.push(x, y, z0 + dome * (1 - rho * rho) + bendZ(x));
    gy.push((y - ymin) / (ymax - ymin));
  };
  push(c.x, c.y, 0);
  for (let r = 1; r <= R; r++) {
    const f = r / R;
    for (const p of pts) push(c.x + (p.x - c.x) * f, c.y + (p.y - c.y) * f, f);
  }
  const idx = [];
  for (let j = 0; j < N; j++) idx.push(0, 1 + j, 1 + ((j + 1) % N));
  for (let r = 1; r < R; r++) {
    const a = 1 + (r - 1) * N, b = 1 + r * N;
    for (let j = 0; j < N; j++) {
      const j2 = (j + 1) % N;
      idx.push(a + j, b + j, b + j2, a + j, b + j2, a + j2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('gy', new THREE.Float32BufferAttribute(gy, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(gy.length * 3), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* profilo dell'asta: dritta, poi curva dietro l'orecchio */
function templeOutline() {
  const center = [];
  const straight = 96;
  for (let i = 0; i <= 24; i++) {
    const u = (i / 24) * straight;
    center.push(new V2(u, -u * 0.02));
  }
  const bez = new THREE.CubicBezierCurve(
    new V2(straight, -straight * 0.02), new V2(112, -2.4),
    new V2(127, -8.5), new V2(139, -24),
  );
  bez.getPoints(22).slice(1).forEach((p) => center.push(p));
  // lunghezze cumulative
  const L = [0];
  for (let i = 1; i < center.length; i++) L.push(L[i - 1] + center[i].distanceTo(center[i - 1]));
  const total = L[L.length - 1];
  const h = (t) => (t < 0.14 ? 7.6 - (7.6 - 4.6) * (t / 0.14) : 4.6 - 1.1 * ((t - 0.14) / 0.86));
  const top = [], bot = [];
  for (let i = 0; i < center.length; i++) {
    const a = center[Math.max(0, i - 1)], b = center[Math.min(center.length - 1, i + 1)];
    const tg = b.clone().sub(a).normalize();
    const n = new V2(-tg.y, tg.x);
    const hh = h(L[i] / total) / 2;
    top.push(center[i].clone().addScaledVector(n, hh));
    bot.push(center[i].clone().addScaledVector(n, -hh));
  }
  // punta arrotondata
  const end = center[center.length - 1];
  const tgEnd = end.clone().sub(center[center.length - 2]).normalize();
  const nEnd = new V2(-tgEnd.y, tgEnd.x);
  const rEnd = h(1) / 2;
  const tip = [];
  for (let k = 1; k < 8; k++) {
    const a = (k / 8) * Math.PI;
    tip.push(end.clone()
      .addScaledVector(nEnd, Math.cos(a) * rEnd)
      .addScaledVector(tgEnd, Math.sin(a) * rEnd));
  }
  return [...top, ...tip, ...bot.reverse()];
}

/* ---------- Texture acetato (generate al volo) ---------- */
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function acetateTexture({ base, spots, count, seed }) {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const [cr, cg, cb] = hexRgb(spots[Math.floor(r() * spots.length)]);
    const x = r() * S, y = r() * S;
    const rx = 8 + r() * 46;
    const sy = 0.28 + r() * 0.45;
    const rot = (r() - 0.5) * 0.7;
    const a = 0.35 + r() * 0.6;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      if (x + dx + rx < 0 || x + dx - rx > S || y + dy + rx < 0 || y + dy - rx > S) continue;
      ctx.save();
      ctx.translate(x + dx, y + dy);
      ctx.rotate(rot);
      ctx.scale(1, sy);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
      g.addColorStop(0.55, `rgba(${cr},${cg},${cb},${a * 0.7})`);
      g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / 70, 1 / 70);
  tex.anisotropy = 4;
  return tex;
}
const TEXTURES = {};
function getTexture(name) {
  if (!name) return null;
  if (!TEXTURES[name]) {
    TEXTURES[name] = name === 'honey'
      ? acetateTexture({ base: '#d39a42', spots: ['#a8621c', '#8a4813', '#e8bd66', '#c27a26'], count: 150, seed: 11 })
      : acetateTexture({ base: '#5e300f', spots: ['#1a0b04', '#120703', '#2e1407', '#b8742c', '#d9a050', '#7a3e12'], count: 320, seed: 7 });
  }
  return TEXTURES[name];
}

/* ---------- Costruzione ---------- */
export function createGlasses() {
  const acetate = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.25, metalness: 0, clearcoat: 1,
    clearcoatRoughness: 0.3, transparent: true,
  });
  // lente: vetro scuro e liscissimo, riflette le softbox dello studio
  const lensMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.06, metalness: 0, ior: 1.52, clearcoat: 0,
    transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: '#dcd9d2', metalness: 1, roughness: 0.3, transparent: true,
  });
  const lineMat = new THREE.LineBasicMaterial({
    color: '#e9e4d9', transparent: true, opacity: 0, depthWrite: false,
  });

  const model = new THREE.Group();
  const front = new THREE.Group();
  model.add(front);

  const EXTRUDE = { depth: 5, bevelEnabled: true, bevelThickness: 1.3, bevelSize: 1.1, bevelSegments: 3, curveSegments: 10 };
  const FRONT_Z = 5 + 1.3;
  const frontZ = (p) => FRONT_Z + bendZ(p.x);

  const lenses = [];
  for (const s of [1, -1]) {
    const cx = EYE_CX * s;
    const inner = placePts(LENS, cx, s);
    const outer = placePts(offsetPoly(LENS, RIM), cx, s);
    const shape = roundedPath(new THREE.Shape(), outer, 6);
    const hole = roundedPath(new THREE.Path(), inner, 3.5);
    shape.holes.push(hole);
    const eye = new THREE.Mesh(bendGeometry(new THREE.ExtrudeGeometry(shape, EXTRUDE)), acetate);
    eye.add(lineLoop(shape.getPoints(10), frontZ, lineMat));
    eye.add(lineLoop(hole.getPoints(10), frontZ, lineMat));
    front.add(eye);

    // lente
    const lensPath = roundedPath(new THREE.Path(), placePts(offsetPoly(LENS, 1.2), cx, s), 4);
    const lens = new THREE.Mesh(lensGeometry(lensPath.getPoints(6), 2.0, 1.7), lensMat);
    lens.userData = { base: new THREE.Vector3(), off: new THREE.Vector3(s * 6, -6, 40) };
    lenses.push(lens);
    model.add(lens);

    // terminale (dove si attacca la cerniera)
    const ep = new THREE.Shape();
    const ex0 = s > 0 ? 58 : -69, ex1 = s > 0 ? 69 : -58;
    roundedPath(ep, [new V2(ex0, 8), new V2(ex1, 8), new V2(ex1, 24), new V2(ex0, 24)], 3);
    const epGeo = new THREE.ExtrudeGeometry(ep, { depth: 6.5, bevelEnabled: true, bevelThickness: 1, bevelSize: 0.8, bevelSegments: 2, curveSegments: 4 });
    epGeo.translate(0, 0, -7);
    front.add(new THREE.Mesh(bendGeometry(epGeo), acetate));
  }

  // ponte
  const bridge = new THREE.Shape();
  bridge.moveTo(-7.5, 24);
  bridge.lineTo(7.5, 24);
  bridge.lineTo(7.5, 8);
  bridge.quadraticCurveTo(0, 17, -7.5, 8);
  bridge.closePath();
  const bridgeMesh = new THREE.Mesh(bendGeometry(new THREE.ExtrudeGeometry(bridge, EXTRUDE)), acetate);
  bridgeMesh.add(lineLoop(bridge.getPoints(8), frontZ, lineMat));
  front.add(bridgeMesh);

  // perni decorativi sul frontale
  const rivets = new THREE.Group();
  const rivetGeo = new THREE.CylinderGeometry(1.15, 1.15, 1.6, 20);
  rivetGeo.rotateX(Math.PI / 2);
  for (const s of [1, -1]) for (const [x, y] of [[50, 25], [58, 24.5]]) {
    const m = new THREE.Mesh(rivetGeo, metal);
    m.position.set(s * x, y, FRONT_Z + bendZ(x) + 0.2);
    rivets.add(m);
  }
  rivets.userData = { base: new THREE.Vector3(), off: new THREE.Vector3(0, 0, 14) };
  model.add(rivets);

  // aste
  const outline = templeOutline();
  const tShape = new THREE.Shape(outline);
  const tGeo = new THREE.ExtrudeGeometry(tShape, { depth: 4, bevelEnabled: true, bevelThickness: 0.7, bevelSize: 0.55, bevelSegments: 2, curveSegments: 4 });
  tGeo.translate(0, 0, -2);
  tGeo.rotateY(Math.PI / 2);
  const tLinePts = outline.map((p) => new THREE.Vector3(2.7, p.y, -p.x));
  const tLineGeo = new THREE.BufferGeometry().setFromPoints(tLinePts);
  const hingeGeo = new THREE.CylinderGeometry(1.5, 1.5, 10, 16);

  const temples = [];
  for (const s of [1, -1]) {
    const hx = 64.5;
    const pivot = new THREE.Group();
    const base = new THREE.Vector3(s * hx, 16, bendZ(hx) - 7.5);
    pivot.position.copy(base);
    const temple = new THREE.Mesh(tGeo, acetate);
    temple.position.set(0, 0, -1.5);
    temple.add(new THREE.LineLoop(tLineGeo, lineMat));
    if (s < 0) temple.scale.x = -1;
    pivot.add(temple);
    const hinge = new THREE.Mesh(hingeGeo, metal);
    hinge.position.set(-s * 2.2, 0, 0);
    pivot.add(hinge);
    pivot.userData = {
      s, base, off: new THREE.Vector3(s * 22, 0, -30),
      open: -s * 0.05, folded: s * (s > 0 ? 1.5 : 1.38),
    };
    temples.push(pivot);
    model.add(pivot);
  }

  lenses.forEach((l) => l.userData.base.copy(l.position));

  // centratura: perno di rotazione dietro al frontale
  model.position.set(0, -1, 32);
  const inner = new THREE.Group();
  inner.scale.setScalar(0.01);
  inner.add(model);
  const object = new THREE.Group();
  object.add(inner);

  let baseOpacity = 1;
  let lensVis = 1;
  let drawAmt = 0;

  function setLensTint([top, bottom]) {
    const a = new THREE.Color(top), b = new THREE.Color(bottom), c = new THREE.Color();
    for (const lens of lenses) {
      const gy = lens.geometry.attributes.gy, col = lens.geometry.attributes.color;
      for (let i = 0; i < gy.count; i++) {
        const t = Math.pow(gy.getX(i), 1.3);
        c.copy(b).lerp(a, t);
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
  }

  function applyOpacity() {
    const solid = 1 - drawAmt;
    acetate.opacity = baseOpacity * solid;
    acetate.depthWrite = solid > 0.6;
    metal.opacity = solid;
    lensMat.opacity = 0.9 * lensVis * solid;
    lensMat.envMapIntensity = 1.1 * lensVis * solid;
    lensMat.clearcoat = 0.6 * lensVis * solid;
    lineMat.opacity = drawAmt;
    const showLens = lensVis * solid > 0.01;
    lenses.forEach((l) => { l.visible = showLens; });
    lineMat.visible = drawAmt > 0.01;
  }

  function setColorway(name) {
    const cw = COLORWAYS[name] || COLORWAYS.avana;
    const map = getTexture(cw.texture);
    if ((acetate.map === null) !== (map === null)) acetate.needsUpdate = true;
    acetate.map = map;
    acetate.color.set(cw.color);
    acetate.roughness = cw.roughness;
    acetate.clearcoat = cw.clearcoat;
    baseOpacity = cw.opacity;
    setLensTint(cw.lens);
    applyOpacity();
  }

  function setState({ explode = 0, fold = 0, draw = 0, lens = 1 }) {
    for (const l of lenses) l.position.copy(l.userData.base).addScaledVector(l.userData.off, explode);
    rivets.position.copy(rivets.userData.base).addScaledVector(rivets.userData.off, explode);
    for (const t of temples) {
      const u = t.userData;
      t.position.copy(u.base).addScaledVector(u.off, explode);
      t.rotation.y = u.open + (u.folded - u.open) * fold;
    }
    drawAmt = draw;
    lensVis = lens;
    applyOpacity();
  }

  setColorway('avana');
  setState({});
  return { object, setColorway, setState };
}

/* ---------- Modello Averau (.glb) ----------
   Esportato da Blender con models/convert-blend.py.
   Nodi: frame / temple_l / temple_r / lens_l / lens_r (unità: metri).
   Le aste hanno il perno sulla cerniera, così possono chiudersi. */
const gltfCache = new Map();
function loadGLTF(url) {
  if (!gltfCache.has(url)) gltfCache.set(url, new THREE.GLTFLoader().loadAsync(url));
  return gltfCache.get(url);
}
const extTextures = new Map();
function extTexture(path, linear = false) {
  if (!extTextures.has(path)) {
    const t = new THREE.Texture();
    t.flipY = false; // convenzione glTF
    t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = 4;
    const ready = new THREE.TextureLoader().loadAsync(path).then((img) => {
      t.image = img.image;
      t.needsUpdate = true;
    }).catch(() => console.warn('Texture mancante:', path));
    extTextures.set(path, { t, ready });
  }
  return extTextures.get(path);
}

export async function createGlassesFromGLB(url) {
  const gltf = await loadGLTF(url);
  const base = url.replace(/[^/]*$/, '');
  const model = gltf.scene.clone(true);

  const NAMES = ['frame', 'temple_l', 'temple_r', 'lens_l', 'lens_r'];
  const parts = {};
  model.traverse((o) => { if (NAMES.includes(o.name) && !parts[o.name]) parts[o.name] = o; });
  if (!parts.frame) throw new Error('Nel modello manca il nodo "frame"');
  const partOf = (o) => { while (o && !NAMES.includes(o.name)) o = o.parent; return o ? o.name : 'frame'; };

  const metal = new THREE.MeshStandardMaterial({ color: '#d6d2ca', metalness: 1, roughness: 0.24, transparent: true });
  const slotMat = new THREE.MeshStandardMaterial({ color: '#121212', metalness: 1, roughness: 0.5, transparent: true });
  // lente: vetro scuro e liscissimo, riflette le softbox dello studio
  const lensMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.06, metalness: 0, ior: 1.52, clearcoat: 0,
    transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1,
  });
  const lineMat = new THREE.LineBasicMaterial({ color: '#e9e4d9', transparent: true, opacity: 0, depthWrite: false });

  const acetates = [];
  const lensMeshes = [];
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const name = (o.material?.name || '').toLowerCase();
    if (name.startsWith('acetate')) {
      const part = partOf(o);
      // occlusione cotta in Blender: ombre di contatto nelle scanalature, sulle cerniere, sui naselli
      const ao = extTexture(`${base}textures/ao_${part}.jpg`, true);
      const mat = new THREE.MeshPhysicalMaterial({
        map: o.material.map, aoMapIntensity: 1, roughness: 0.32, clearcoat: 0.55,
        clearcoatRoughness: 0.08, ior: 1.49, emissive: '#ffffff', emissiveMap: o.material.map,
        emissiveIntensity: 0, transparent: true,
      });
      acetates.push({ mat, part, baked: o.material.map, ao });
      // l'occlusione si attiva quando la texture è arrivata (prima sarebbe nera)
      ao.ready.then(() => { if (ao.t.image) { mat.aoMap = ao.t; mat.needsUpdate = true; } });
      o.castShadow = o.receiveShadow = true;
      o.material = mat;
      o.add(new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 30), lineMat));
    } else if (name.startsWith('lens')) {
      o.geometry = o.geometry.clone();
      const pos = o.geometry.attributes.position;
      let ymin = Infinity, ymax = -Infinity;
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
      const gy = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) gy[i] = (pos.getY(i) - ymin) / (ymax - ymin || 1);
      o.geometry.setAttribute('gy', new THREE.BufferAttribute(gy, 1));
      // normali pulite: la lente è una calotta morbida, così il riflesso è una fascia sfumata
      // e non il ventaglio di triangoli lasciato dalla semplificazione della mesh
      const nrm = o.geometry.attributes.normal;
      if (nrm) {
        let xmin = Infinity, xmax = -Infinity;
        for (let i = 0; i < pos.count; i++) { xmin = Math.min(xmin, pos.getX(i)); xmax = Math.max(xmax, pos.getX(i)); }
        const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2, k = 9 * ((xmax - xmin) / 0.055);
        const nv = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          const nz = nrm.getZ(i);
          if (Math.abs(nz) < 0.6) continue; // il bordo conserva la sua normale
          const s = Math.sign(nz);
          nv.set(s * (pos.getX(i) - cx) * k, s * (pos.getY(i) - cy) * k, s).normalize();
          nrm.setXYZ(i, nv.x, nv.y, nv.z);
        }
        nrm.needsUpdate = true;
      }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
      o.material = lensMat;
      o.renderOrder = 2;
      lensMeshes.push(o);
    } else {
      o.material = name === 'fessura' ? slotMat : metal;
      o.castShadow = o.receiveShadow = true;
    }
  }

  // centratura: il perno di rotazione sta dietro al frontale, come nel modello di base
  model.updateMatrixWorld(true);
  const fb = new THREE.Box3().setFromObject(parts.frame);
  const W = fb.max.x - fb.min.x;
  const c = fb.getCenter(new THREE.Vector3());
  model.position.set(-c.x, -c.y, -fb.max.z + 0.27 * W);
  const inner = new THREE.Group();
  inner.scale.setScalar(FRONT_WIDTH / W);
  inner.add(model);
  const object = new THREE.Group();
  object.add(inner);

  const mm = W / 142; // 1 mm in unità del modello
  const movers = [];
  const addMover = (name, off, extra = {}) => {
    const o = parts[name];
    if (!o) return;
    o.userData = { base: o.position.clone(), rot: o.rotation.y, off: off.multiplyScalar(mm), ...extra };
    movers.push(o);
  };
  addMover('temple_l', new THREE.Vector3(-22, 0, -30), { open: 0.05, folded: -1.47, lift: 0 });
  addMover('temple_r', new THREE.Vector3(22, 0, -30), { open: -0.05, folded: 1.52, lift: -5 * mm });
  addMover('lens_l', new THREE.Vector3(-6, -6, 40));
  addMover('lens_r', new THREE.Vector3(6, -6, 40));

  let baseOpacity = 1, lensVis = 1, drawAmt = 0;

  function applyOpacity() {
    const solid = 1 - drawAmt;
    for (const a of acetates) {
      a.mat.opacity = baseOpacity * solid;
      a.mat.depthWrite = solid > 0.6;
    }
    metal.opacity = slotMat.opacity = solid;
    lensMat.opacity = 0.9 * lensVis * solid;
    lensMat.envMapIntensity = 1.1 * lensVis * solid;
    lensMat.clearcoat = 0.6 * lensVis * solid;
    const showLens = lensVis * solid > 0.01;
    lensMeshes.forEach((l) => { l.visible = showLens; });
    lineMat.opacity = drawAmt;
    lineMat.visible = drawAmt > 0.01;
  }

  function setLensTint([top, bottom]) {
    const a = new THREE.Color(top), b = new THREE.Color(bottom), col = new THREE.Color();
    for (const l of lensMeshes) {
      const gy = l.geometry.attributes.gy, ca = l.geometry.attributes.color;
      for (let i = 0; i < gy.count; i++) {
        col.copy(b).lerp(a, Math.pow(gy.getX(i), 1.3));
        ca.setXYZ(i, col.r, col.g, col.b);
      }
      ca.needsUpdate = true;
    }
  }

  function setColorway(name) {
    const cw = COLORWAYS[name] || COLORWAYS.avana;
    for (const a of acetates) {
      let map = null;
      if (cw.glb === 'baked') map = a.baked;
      else if (cw.glb) map = extTexture(`${base}textures/${cw.glb}_${a.part}.jpg`).t;
      if ((a.mat.map === null) !== (map === null)) a.mat.needsUpdate = true;
      a.mat.map = map;
      a.mat.emissiveMap = map;
      a.mat.emissiveIntensity = map ? (cw.glow || 0) : 0;
      a.mat.color.set(map ? '#ffffff' : cw.color);
      a.mat.roughness = cw.roughness;
      a.mat.clearcoat = cw.clearcoat;
    }
    baseOpacity = cw.opacity;
    setLensTint(cw.lens);
    applyOpacity();
  }

  function setState({ explode = 0, fold = 0, draw = 0, lens = 1 }) {
    for (const o of movers) {
      const u = o.userData;
      o.position.copy(u.base).addScaledVector(u.off, explode);
      if (u.folded !== undefined) {
        o.rotation.y = u.rot + u.open + (u.folded - u.open) * fold;
        o.position.z += u.lift * fold;
      }
    }
    drawAmt = draw;
    lensVis = lens;
    applyOpacity();
  }

  // precarica le texture delle altre colorazioni
  const ready = Promise.all([
    ...acetates.map((a) => a.ao.ready),
    ...Object.values(COLORWAYS)
      .filter((cw) => cw.glb && cw.glb !== 'baked')
      .flatMap((cw) => acetates.map((a) => extTexture(`${base}textures/${cw.glb}_${a.part}.jpg`).ready)),
  ]);

  setColorway('avana');
  setState({});
  return { object, setColorway, setState, ready };
}
