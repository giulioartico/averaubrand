/* ------------------------------------------------------------------
   Averau — prova virtuale (motore)

   Come funziona
   1. MediaPipe Face Landmarker trova i visi (fino a 4) in ogni fotogramma
      e per ognuno dà la posa della testa (matrice) + 478 punti, iridi comprese.
   2. Gli occhiali restano SEMPRE della loro misura reale (142 / 141 mm).
      Per sapere quanto è grande ogni viso si usa l'iride: il suo diametro
      è quasi uguale in tutti gli adulti (11,7 mm). Così un viso piccolo
      vede occhiali "grandi" e viceversa, come allo specchio del negozio.
   3. Resa: modelli e studio HDR del sito, ombre dell'occhiale sul viso,
      aste nascoste dietro testa e orecchie, lenti scure ma trasparenti
      con riflessi, luce ed esposizione adattate all'ambiente ripreso.
------------------------------------------------------------------- */
import * as THREE from '../vendor/three.tryon.min.js';
import { FACE_POSITIONS, FACE_INDEX } from './face-geometry.js';

const here = (p) => new URL(p, import.meta.url).href;

/* ---------- Impostazioni (tutte modificabili) ---------- */
export const CONFIG = {
  hdrUrl: here('../models/studio.hdr'),
  wasmDir: here('../vendor/mediapipe/wasm'),
  mpBundle: here('../vendor/mediapipe/vision_bundle.mjs'),
  // modello di MediaPipe: prima la copia sul sito (se c'è), poi quello ufficiale di Google
  modelUrls: [
    here('../models/face_landmarker.task'),
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  ],
  maxFaces: 4,            // quante persone insieme

  irisMM: 11.7,           // diametro medio dell'iride negli adulti (mm)
  scaleRange: [0.84, 1.18], // limiti della misura del viso rispetto al volto medio
  calibSamples: 24,       // fotogrammi frontali per fissare la misura (~1 s)
  calibTimeout: 6000,     // ms: dopo, se non c'è stata una misura, si usa il volto medio

  // calzata comune (volto canonico, cm)
  eyeSurfaceZ: 3.9,       // profondità della superficie dell'occhio
  tiltDeg: 7,             // inclinazione pantoscopica del frontale
  earY: 2.45,             // dove l'asta appoggia sull'orecchio
  earZ: -5.9,             // ~10 cm dietro la superficie dell'occhio
  headHalfW: 7.55,        // mezza larghezza della testa sopra le orecchie

  // lenti: quanta luce bloccano in alto e in basso (0 = trasparente, 1 = nera). Più bassa = occhi più visibili
  lensBlock: [0.68, 0.42],

  fovY: 63,               // campo visivo verticale usato da MediaPipe per la matrice
};

/* ---------- Modelli ----------
   pupilYmm: altezza delle pupille sull'occhiale (mm dal centro del frontale)
   lensBackMM: profondità della lente davanti alla pupilla (mm, nel modello)
   vertexCM: distanza lente-occhio (cm del volto medio)
   templeDir: direzione dell'asta destra nel modello (serve per orientarla verso l'orecchio)
   lensBlock: (facoltativo) quanto è scura la lente di questo modello, se diversa da CONFIG.lensBlock
   tex(colore, pezzo): texture per quel colore ('baked' = quella dentro al .glb)                */
export const MODELS = {
  wandering: {
    label: 'Wandering', glb: here('../models/averau.glb'),
    pupilYmm: 1.0, lensBackMM: 2.24, vertexCM: 1.25,
    lensBlock: [0.6, 0.34],   // lente un po' più chiara degli altri modelli
    templeDir: [0.003, -0.007, -0.091], ao: true,
    tex: (cw, part) => (cw === 'avana' ? 'baked' : cw === 'ocra' ? `ocra_${part}.jpg` : null),
  },
  aviator: {
    label: 'Aviator', glb: here('../models/aviator.glb'),
    // frontale piatto senza naselli: appoggia sul naso col ponte, quindi sta un po' più avanti
    pupilYmm: 3.5, lensBackMM: 1.5, vertexCM: 1.75,
    templeDir: [-0.005, 0.0212, -0.9998], ao: false,
    tex: (cw) => (cw === 'avana' ? 'aviator_avana.jpg' : cw === 'ocra' ? 'aviator_ocra.jpg' : null),
  },
};

/* ---------- Colorazioni: stessi valori del sito (js/glasses.js) ---------- */
export const COLORWAYS = {
  avana: { label: 'Avana', color: '#ffffff', roughness: 0.32, clearcoat: 0.55, glow: 0.22, opacity: 1, lens: ['#0c1710', '#4a6650'], swatch: '#4a2a12' },
  pece:  { label: 'Pece', color: '#0b0b0b', roughness: 0.26, clearcoat: 0.7, opacity: 1, lens: ['#0e1111', '#4b5150'], swatch: '#121212' },
  // rosso traslucido sabbiato (dic. 2026): superficie opaca, senza velo lucido, la luce passa e fa brillare i bordi; lenti rosate
  enrosadira: { label: 'Enrosadira', color: '#4a0509', roughness: 0.64, clearcoat: 0, coatRoughness: 0.6, glow: 0.07, glowColor: '#9a0c13', opacity: 0.9, lens: ['#3b1a17', '#b0706a'], swatch: '#9b1b20' },
};

/* ---------- Punti del volto (indici MediaPipe) ---------- */
const LM = {
  eyeR: [33, 133], eyeL: [362, 263],
  irisR: { c: 468, h: [469, 471], v: [470, 472] },
  irisL: { c: 473, h: [474, 476], v: [475, 477] },
  cheekR: 205, cheekL: 425, forehead: 151, chin: 199,
};
const canon = (i) => new THREE.Vector3(FACE_POSITIONS[i * 3], FACE_POSITIONS[i * 3 + 1], FACE_POSITIONS[i * 3 + 2]);
const midCanon = ([a, b]) => canon(a).add(canon(b)).multiplyScalar(0.5);
const EYE_R = midCanon(LM.eyeR), EYE_L = midCanon(LM.eyeL);
const EYE_MID = EYE_R.clone().add(EYE_L).multiplyScalar(0.5);

/* ---------- Filtro "One Euro": toglie il tremolio senza ritardo nei movimenti ---------- */
class OneEuro {
  constructor(minCutoff, beta, dCutoff = 1) { Object.assign(this, { minCutoff, beta, dCutoff, x: null, dx: 0 }); }
  static alpha(cutoff, dt) { const r = 2 * Math.PI * cutoff * dt; return r / (r + 1); }
  reset() { this.x = null; this.dx = 0; }
  filter(v, dt) {
    if (this.x === null) { this.x = v; return v; }
    const d = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (d - this.dx);
    const a = OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt);
    this.x += a * (v - this.x);
    return this.x;
  }
}
class PoseFilter {
  constructor() {
    this.p = [0, 1, 2].map(() => new OneEuro(1.1, 0.45));
    this.q = null; this.qSpeed = 0;
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion(); this.scl = new THREE.Vector3();
    this.out = new THREE.Matrix4();
  }
  reset() { this.p.forEach((f) => f.reset()); this.q = null; }
  filter(m, dt) {
    m.decompose(this.pos, this.quat, this.scl);
    const x = this.p[0].filter(this.pos.x, dt), y = this.p[1].filter(this.pos.y, dt), z = this.p[2].filter(this.pos.z, dt);
    if (!this.q) { this.q = this.quat.clone(); this.qSpeed = 0; }
    else {
      const ang = this.q.angleTo(this.quat);
      this.qSpeed += OneEuro.alpha(1, dt) * (ang / dt - this.qSpeed);
      this.q.slerp(this.quat, OneEuro.alpha(1.2 + 3.5 * this.qSpeed, dt));
    }
    this.pos.set(x, y, z);
    return this.out.compose(this.pos, this.q, this.scl);
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* =================================================================== */
export async function createTryOn({ canvas, onStatus = () => {}, onCalibrated = () => {}, model = 'wandering', colorway = 'avana' }) {
  /* ---------- renderer e scena ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); // la risoluzione la decidiamo noi (= quella della fotocamera)
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.fovY, 1, 1, 10000); // unità: cm, come MediaPipe

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envReady = new THREE.HDRLoader().loadAsync(CONFIG.hdrUrl).then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
  }).catch((e) => console.warn('Studio HDR non disponibile', e));

  /* ---------- pezzi condivisi da tutti i visi ---------- */
  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.BufferAttribute(FACE_POSITIONS.slice(), 3));
  faceGeo.setIndex(new THREE.BufferAttribute(FACE_INDEX, 1));
  faceGeo.computeVertexNormals();
  const inset = (geo, d) => {
    const g = geo.clone(), p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
    p.needsUpdate = true; g.computeBoundingSphere();
    return g;
  };
  const occFaceGeo = inset(faceGeo, -0.3);     // maschera invisibile, rientrata: il ponte non "sparisce" nel naso
  const shadowFaceGeo = inset(faceGeo, -0.05); // superficie che riceve le ombre
  const sphereGeo = new THREE.SphereGeometry(1, 32, 24);
  const occMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  const shadowMat = new THREE.ShadowMaterial({ color: '#1c0d05', opacity: 0.42, depthWrite: false });
  shadowMat.polygonOffset = true; shadowMat.polygonOffsetFactor = -2; shadowMat.polygonOffsetUnits = -2;

  /* ---------- luci (ombre sui visi) ---------- */
  const key = new THREE.DirectionalLight('#fff4e8', 0.7);   // dall'alto: ombra netta su zigomi e naso
  key.castShadow = true; key.shadow.intensity = 0.42; key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.04;
  const fill = new THREE.DirectionalLight('#ffffff', 0.25);  // frontale morbida: alone attorno alla montatura
  fill.castShadow = true; fill.shadow.intensity = 0.28; fill.shadow.mapSize.set(512, 512);
  fill.shadow.radius = 11; fill.shadow.bias = -0.0008; fill.shadow.normalBias = 0.05;
  for (const l of [key, fill]) {
    const c = l.shadow.camera;
    c.left = c.bottom = -11; c.right = c.top = 11; c.near = 1; c.far = 220;
    scene.add(l, l.target);
  }

  /* ---------- modelli (caricati una volta, poi copiati per ogni viso) ---------- */
  const kits = new Map();
  const kitOf = (name) => { if (!kits.has(name)) kits.set(name, loadGlasses(name)); return kits.get(name); };
  let modelName = MODELS[model] ? model : 'wandering';
  let cwName = COLORWAYS[colorway] ? colorway : 'avana';
  let kit = await kitOf(modelName);
  kit.setColorway(cwName);

  /* ---------- un "binario" per ogni viso ---------- */
  class Track {
    constructor() {
      this.face = new THREE.Group();
      this.face.matrixAutoUpdate = false;
      this.face.visible = false;
      scene.add(this.face);
      const occ = new THREE.Mesh(occFaceGeo, occMat); occ.renderOrder = -3; this.face.add(occ);
      const head = new THREE.Mesh(sphereGeo, occMat);      // la testa dietro al viso
      head.scale.set(7.15, 9.4, 9.6); head.position.set(0, 2.6, -4.9); head.renderOrder = -3; this.face.add(head);
      for (const side of [-1, 1]) {                         // orecchie: la punta dell'asta ci sparisce dietro
        const ear = new THREE.Mesh(sphereGeo, occMat);
        ear.scale.set(0.75, 2.6, 1.5); ear.position.set(side * 7.45, -0.3, -6.5); ear.rotation.x = -0.25; ear.renderOrder = -3;
        this.face.add(ear);
      }
      const sh = new THREE.Mesh(shadowFaceGeo, shadowMat); sh.receiveShadow = true; sh.renderOrder = -2; this.face.add(sh);
      this.fit = new THREE.Group();   // calzata: posizione, inclinazione, misura reale
      this.inner = new THREE.Group(); // porta il punto "pupille" del modello all'origine
      this.fit.add(this.inner);
      this.fit.rotation.x = THREE.MathUtils.degToRad(CONFIG.tiltDeg);
      this.face.add(this.fit);
      this.filter = new PoseFilter();
      this.calib = { k: [], dx: [], dy: [], locked: false, scale: 1, off: new THREE.Vector2(), start: 0 };
      this.active = false; this.lastSeen = 0; this.lastT = 0;
      this.pos = new THREE.Vector3();
      this.setModel(kit);
    }
    setModel(k) {
      if (this.glasses) this.inner.remove(this.glasses.object);
      this.glasses = k.instance();
      this.inner.add(this.glasses.object);
      this.inner.position.set(0, -k.cfg.pupilYmm / 10, -k.cfg.lensBackMM / 10);
      this.applyFit();
    }
    applyFit() {
      const c = this.calib, cfg = kit.cfg;
      this.fit.scale.setScalar(1 / c.scale); // occhiali in mm reali → unità del volto
      this.fit.position.set(EYE_MID.x + c.off.x, EYE_MID.y + c.off.y, CONFIG.eyeSurfaceZ + cfg.vertexCM);
      this.face.updateMatrixWorld(true);
      this.glasses.aimTemples(this.face);
    }
    start(t) {
      Object.assign(this.calib, { k: [], dx: [], dy: [], locked: false, scale: 1, start: t });
      this.calib.off.set(0, 0);
      this.filter.reset();
      this.active = true; this.lastT = 0;
      this.applyFit();
    }
    stop() { this.active = false; this.face.visible = false; }
  }
  const tracks = Array.from({ length: CONFIG.maxFaces }, () => new Track());

  /* ---------- video / foto come sfondo ---------- */
  let source = null; // { el, w, h, mirror, texture, live }
  const sampler = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  sampler.canvas.width = 96; sampler.canvas.height = 96;
  const lightState = { lum: 0.45, x: 0, y: 0.4, tint: new THREE.Color(1, 1, 1), t: 0 };

  function setSource(el, w, h, { mirror, live }) {
    source?.texture?.dispose();
    const texture = live ? new THREE.VideoTexture(el) : new THREE.Texture(el);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    source = { el, w, h, mirror, live, texture };
    scene.background = texture;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    resize();
  }
  function resize() {
    if (!source) return;
    // risoluzione di resa ≈ quella della fotocamera: l'occhiale ha la stessa nitidezza del video
    const rect = canvas.getBoundingClientRect();
    const cover = Math.max(rect.width / source.w, rect.height / source.h) * Math.min(devicePixelRatio || 1, 2);
    const k = clamp(cover, 1, 1.25) * Math.min(1, 1920 / Math.max(source.w, source.h));
    renderer.setSize(Math.round(source.w * k), Math.round(source.h * k), false);
    canvas.style.transform = source.mirror ? 'scaleX(-1)' : '';
  }
  addEventListener('resize', resize);

  /* ---------- MediaPipe ---------- */
  let landmarker = null, mode = null;
  async function getLandmarker(runningMode) {
    if (!landmarker) {
      onStatus('loading');
      const { FilesetResolver, FaceLandmarker } = await import(CONFIG.mpBundle);
      const fileset = await FilesetResolver.forVisionTasks(CONFIG.wasmDir);
      let err;
      for (const url of CONFIG.modelUrls) {
        if (url.startsWith(location.origin)) {
          const ok = await fetch(url, { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
          if (!ok) continue;
        }
        for (const delegate of ['GPU', 'CPU']) {
          try {
            landmarker = await FaceLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: url, delegate },
              runningMode, numFaces: CONFIG.maxFaces,
              outputFacialTransformationMatrixes: true, outputFaceBlendshapes: false,
              minFaceDetectionConfidence: 0.5, minFacePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
            });
            mode = runningMode;
            break;
          } catch (e) { err = e; console.warn('Face Landmarker', delegate, e); }
        }
        if (landmarker) break;
      }
      if (!landmarker) throw err || new Error('Face Landmarker non disponibile');
    }
    if (mode !== runningMode) { await landmarker.setOptions({ runningMode }); mode = runningMode; }
    return landmarker;
  }

  /* ---------- risultati del riconoscimento → visi, misure, luce ---------- */
  const v3 = new THREE.Vector3(), v3b = new THREE.Vector3(), inv = new THREE.Matrix4();
  let lastStatus = '';
  const status = (s, p) => { if (s !== lastStatus || s === 'calibrating') onStatus(s, p); lastStatus = s; };

  function handleResult(res, t, { smooth }) {
    const faces = (res?.faceLandmarks || []).map((lms, i) => {
      const mat = res.facialTransformationMatrixes?.[i];
      if (!mat) return null;
      const m = new THREE.Matrix4().fromArray(mat.data);
      return { lms, m, pos: new THREE.Vector3().setFromMatrixPosition(m) };
    }).filter(Boolean);

    // abbina ogni viso al binario più vicino del fotogramma prima (le persone si muovono poco tra due fotogrammi)
    const free = new Set(tracks.filter((tr) => tr.active));
    const pairs = [];
    for (const f of faces) for (const tr of free) pairs.push({ f, tr, d: f.pos.distanceTo(tr.pos) });
    pairs.sort((a, b) => a.d - b.d);
    const used = new Set();
    for (const p of pairs) {
      if (used.has(p.f) || !free.has(p.tr) || p.d > 14) continue;
      p.f.track = p.tr; used.add(p.f); free.delete(p.tr);
    }
    for (const f of faces) {
      if (f.track) continue;
      const tr = tracks.find((x) => !x.active);
      if (!tr) continue;
      tr.start(t); f.track = tr;
    }

    for (const f of faces) {
      const tr = f.track;
      if (!tr) continue;
      tr.lastSeen = t; tr.pos.copy(f.pos);
      const dt = clamp((t - tr.lastT) / 1000 || 1 / 30, 1 / 120, 0.25); tr.lastT = t;
      tr.face.matrix.copy(smooth ? tr.filter.filter(f.m, dt) : f.m);
      tr.face.matrixWorldNeedsUpdate = true;
      tr.face.visible = true;
      tr.face.updateMatrixWorld(true);
      if (!tr.calib.locked) measure(tr, f.lms, f.m, t);
    }
    // chi non si vede più: nascosto subito, dimenticato dopo 1,2 s
    for (const tr of tracks) {
      if (!tr.active || faces.some((f) => f.track === tr)) continue;
      if (t - tr.lastSeen > 250) tr.face.visible = false;
      if (t - tr.lastSeen > 1200) tr.stop();
    }

    // la luce si stima sul viso più grande (il più vicino)
    if (faces.length && (!smooth || t - lightState.t > 250)) {
      const main = faces.reduce((a, b) => (a.pos.z > b.pos.z ? a : b));
      sampleLight(main.lms); lightState.t = t;
    }

    const shown = tracks.filter((tr) => tr.active && tr.face.visible);
    if (!shown.length) status('noface');
    else {
      const pending = shown.filter((tr) => !tr.calib.locked);
      if (pending.length) status('calibrating', Math.min(...pending.map((tr) => tr.calib.k.length / CONFIG.calibSamples)));
      else status('tracking');
    }
  }

  // misura del viso dall'iride: quanto è grande questo volto rispetto a quello medio
  function measure(tr, lms, m, t) {
    const c = tr.calib, W = source.w, H = source.h;
    const px = (i) => new THREE.Vector2(lms[i].x * W, lms[i].y * H);
    const dist = ([a, b]) => px(a).distanceTo(px(b));
    const iris = (dist(LM.irisR.h) + dist(LM.irisR.v) + dist(LM.irisL.h) + dist(LM.irisL.v)) / 4;

    // dal vivo si aspetta un momento frontale; su una foto si accetta un viso un po' girato
    const pos = v3.setFromMatrixPosition(m);
    const fwd = v3b.setFromMatrixColumn(m, 2).normalize();
    const facing = fwd.dot(pos.clone().negate().normalize());
    const frontal = facing > Math.cos(THREE.MathUtils.degToRad(source.live ? 14 : 22));

    if (frontal && iris > 4) {
      const eye = new THREE.Vector3(EYE_MID.x, EYE_MID.y, CONFIG.eyeSurfaceZ).applyMatrix4(m);
      const f = (H / 2) / Math.tan(THREE.MathUtils.degToRad(CONFIG.fovY / 2));
      c.k.push(clamp((f * CONFIG.irisMM) / (iris * -eye.z * 10), ...CONFIG.scaleRange));

      // dove sono davvero le pupille rispetto al volto canonico (altezza degli occhiali)
      const cc = px(LM.irisR.c).add(px(LM.irisL.c)).multiplyScalar(0.5);
      const ndc = new THREE.Vector3((cc.x / W) * 2 - 1, -((cc.y / H) * 2 - 1), 0.5).unproject(camera);
      inv.copy(m).invert();
      const o = new THREE.Vector3().applyMatrix4(inv);
      const d = ndc.applyMatrix4(inv).sub(o).normalize();
      const p = o.addScaledVector(d, (CONFIG.eyeSurfaceZ - o.z) / d.z);
      c.dx.push(clamp(p.x - EYE_MID.x, -0.5, 0.5));
      c.dy.push(clamp(p.y - EYE_MID.y, -0.6, 0.6));

      c.scale = median(c.k);
      c.off.set(median(c.dx), median(c.dy));
      tr.applyFit();
    }
    if (c.k.length >= CONFIG.calibSamples || !source.live || t - c.start > CONFIG.calibTimeout) {
      c.locked = true;
      tr.applyFit();
      onCalibrated({ measured: c.k.length > 0, scale: c.scale });
    }
  }

  // luce dell'ambiente: luminosità, colore e lato da cui arriva (guancia più chiara)
  function sampleLight(lms) {
    const s = sampler, W = s.canvas.width, H = s.canvas.height;
    try { s.drawImage(source.el, 0, 0, W, H); } catch { return; }
    const img = s.getImageData(0, 0, W, H).data;
    const at = (i) => {
      const x = clamp(Math.round(lms[i].x * W), 1, W - 2), y = clamp(Math.round(lms[i].y * H), 1, H - 2);
      let r = 0, g = 0, b = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const o = ((y + dy) * W + x + dx) * 4; r += img[o]; g += img[o + 1]; b += img[o + 2];
      }
      return [r / 2295, g / 2295, b / 2295];
    };
    const luma = ([r, g, b]) => 0.2126 * r * r + 0.7152 * g * g + 0.0722 * b * b; // ~lineare
    const lr = luma(at(LM.cheekR)), ll = luma(at(LM.cheekL)), lf = luma(at(LM.forehead)), lc = luma(at(LM.chin));
    let sum = 0, rr = 0, gg = 0, bb = 0;
    for (let i = 0; i < img.length; i += 16) { const r = img[i] / 255, g = img[i + 1] / 255, b = img[i + 2] / 255; sum += luma([r, g, b]); rr += r; gg += g; bb += b; }
    const n = img.length / 16;
    const mix = (a, b, k) => a + (b - a) * k;
    const sm = source.live ? 0.35 : 1;
    lightState.lum = mix(lightState.lum, sum / n, sm);
    lightState.x = mix(lightState.x, clamp(((ll - lr) / (ll + lr + 1e-4)) * 3, -1, 1), sm);
    lightState.y = mix(lightState.y, clamp(0.4 + ((lf - lc) / (lf + lc + 1e-4)) * 2, -0.2, 1), sm);
    const m = Math.max(rr, gg, bb) || 1;
    lightState.tint.setRGB(mix(1, rr / m, 0.35), mix(1, gg / m, 0.35), mix(1, bb / m, 0.35));
  }

  const center = new THREE.Vector3();
  function updateLights() {
    // esposizione: in una stanza buia l'occhiale non deve "brillare" più del viso
    const e = clamp(Math.sqrt(lightState.lum / 0.18), 0.45, 1.35);
    scene.environmentIntensity = 0.95 * e;
    scene.environmentRotation.y = -lightState.x * 0.9;
    key.intensity = 0.7 * e; fill.intensity = 0.22 * e;
    key.color.setRGB(1, 0.96, 0.91).multiply(lightState.tint);
    kit.setAmbient(lightState.tint, e);

    // le luci sono "della stanza": puntano al centro dei visi e l'ombra li copre tutti
    const shown = tracks.filter((tr) => tr.face.visible);
    if (!shown.length) return;
    center.set(0, 0, 0);
    shown.forEach((tr) => center.add(v3.setFromMatrixPosition(tr.face.matrixWorld)));
    center.divideScalar(shown.length);
    let ext = 11;
    shown.forEach((tr) => { ext = Math.max(ext, 11 + v3.setFromMatrixPosition(tr.face.matrixWorld).distanceTo(center)); });
    ext = Math.min(ext, 60);
    for (const l of [key, fill]) {
      const c = l.shadow.camera;
      if (c.right !== ext) { c.left = c.bottom = -ext; c.right = c.top = ext; c.updateProjectionMatrix(); }
      l.target.position.copy(center); l.target.updateMatrixWorld();
    }
    key.position.set(center.x + lightState.x * 45, center.y + 25 + lightState.y * 40, center.z + 55);
    fill.position.set(center.x, center.y + 4, center.z + 80);
  }

  /* ---------- ciclo ---------- */
  let running = false, raf = 0, lastVideoTime = -1;
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!source) return;
    const t = performance.now();
    if (source.live && landmarker && source.el.readyState >= 2 && source.el.currentTime !== lastVideoTime) {
      lastVideoTime = source.el.currentTime;
      let res = null;
      try { res = landmarker.detectForVideo(source.el, t); } catch (e) { console.warn(e); }
      handleResult(res, t, { smooth: true });
    }
    render();
  }
  function render() {
    updateLights();
    renderer.render(scene, camera);
  }
  const resetTracks = () => tracks.forEach((tr) => tr.stop());

  /* ---------- API ---------- */
  let stream = null;
  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('nocamera'), { code: 'nocamera' });
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
    // su iOS il video deve stare nella pagina perché i fotogrammi si aggiornino (resta invisibile)
    video.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none';
    canvas.parentElement.append(video);
    const lmP = getLandmarker('VIDEO');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
    });
    video.srcObject = stream;
    await video.play();
    await Promise.all([lmP, envReady]);
    const onSize = () => setSource(video, video.videoWidth, video.videoHeight, { mirror: true, live: true });
    onSize();
    video.addEventListener('resize', () => { if (video.videoWidth && (video.videoWidth !== source.w || video.videoHeight !== source.h)) onSize(); });
    resetTracks(); lastStatus = ''; status('noface');
    running = true; cancelAnimationFrame(raf); frame();
  }

  async function usePhoto(file) {
    stopCamera();
    const lm = await getLandmarker('IMAGE');
    await envReady;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => loadImage(file));
    if (!bmp) throw Object.assign(new Error('badimage'), { code: 'badimage' });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)); // foto grandi ridotte a 1600 px
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    if (bmp.src) URL.revokeObjectURL(bmp.src);
    setSource(c, c.width, c.height, { mirror: false, live: false });
    resetTracks(); lastStatus = '';
    const res = lm.detect(c);
    if (!res.faceLandmarks?.length) { render(); throw Object.assign(new Error('noface'), { code: 'noface' }); }
    handleResult(res, performance.now(), { smooth: false });
    running = true; cancelAnimationFrame(raf); frame();
  }

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    canvas.parentElement.querySelectorAll('video').forEach((v) => { v.srcObject = null; v.remove(); });
  }
  function stop() { running = false; cancelAnimationFrame(raf); stopCamera(); }

  async function setModel(name) {
    if (!MODELS[name] || name === modelName) return;
    modelName = name;
    const k = await kitOf(name);
    if (modelName !== name) return; // nel frattempo è stato scelto un altro modello
    kit = k;
    kit.setColorway(cwName);
    tracks.forEach((tr) => tr.setModel(kit));
    if (!running) render();
  }
  function setColorway(name) {
    cwName = COLORWAYS[name] ? name : 'avana';
    kit.setColorway(cwName);
    if (!running && source) render();
  }

  // foto ricordo: com'era sullo schermo (a specchio se dal vivo) + firma Averau
  async function snapshot({ logo } = {}) {
    render();
    const w = canvas.width, h = canvas.height;
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const g = out.getContext('2d');
    if (source?.mirror) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(canvas, 0, 0);
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (logo?.complete && logo.naturalWidth) {
      const lw = Math.round(w * 0.2), lh = Math.round(lw * (logo.naturalHeight / logo.naturalWidth));
      g.globalAlpha = 0.85;
      g.drawImage(logo, Math.round((w - lw) / 2), h - lh - Math.round(h * 0.035), lw, lh);
      g.globalAlpha = 1;
    }
    return new Promise((r) => out.toBlob(r, 'image/jpeg', 0.92));
  }

  // per le prove senza fotocamera: inietta un risultato finto
  function _inject(res, el, w, h) {
    if (!source || source.el !== el) setSource(el, w, h, { mirror: false, live: false });
    resetTracks();
    handleResult(res, performance.now(), { smooth: false });
    render();
  }

  return {
    startCamera, usePhoto, stop, setModel, setColorway, snapshot,
    get model() { return modelName; },
    get frameWidthMM() { return kit.widthMM; },
    widthOf: async (name) => (await kitOf(name)).widthMM,
    _inject, _tracks: tracks,
  };
}

// riserva per i browser che non leggono l'orientamento con createImageBitmap
function loadImage(file) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight }));
    img.onerror = () => res(null);
    img.src = URL.createObjectURL(file);
  });
}

/* =================================================================== */
/* Un modello (.glb, unità in metri; nodi frame / temple_l / temple_r / lens_l / lens_r).
   Materiali come sul sito; qui in centimetri e a grandezza reale.
   Ogni viso riceve una copia (stessa geometria e stessi materiali).   */
async function loadGlasses(name) {
  const cfg = MODELS[name];
  const gltf = await new THREE.GLTFLoader().loadAsync(cfg.glb);
  const proto = gltf.scene;
  proto.scale.setScalar(100); // m → cm

  const NAMES = ['frame', 'temple_l', 'temple_r', 'lens_l', 'lens_r'];
  const partsOf = (root) => { const p = {}; root.traverse((o) => { if (NAMES.includes(o.name) && !p[o.name]) p[o.name] = o; }); return p; };
  const parts = partsOf(proto);
  const partOf = (o) => { while (o && !NAMES.includes(o.name)) o = o.parent; return o ? o.name : 'frame'; };

  const texLoader = new THREE.TextureLoader();
  const texCache = new Map();
  const tex = (file, linear = false) => {
    if (!texCache.has(file)) {
      const t = new THREE.Texture();
      t.flipY = false; t.anisotropy = 8;
      t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      const ready = texLoader.loadAsync(here(`../models/textures/${file}`)).then((img) => { t.image = img.image; t.needsUpdate = true; }).catch(() => {});
      texCache.set(file, { t, ready });
    }
    return texCache.get(file);
  };

  const metal = new THREE.MeshStandardMaterial({ color: '#d6d2ca', metalness: 1, roughness: 0.24 });
  const slotMat = new THREE.MeshStandardMaterial({ color: '#121212', metalness: 1, roughness: 0.5 });
  // lente in due strati, come un vetro vero:
  // 1) filtro: scurisce e colora ciò che sta dietro (gli occhi restano visibili), non aggiunge luce
  const tintMat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
  });
  // 2) riflessi: vetro nero lucido sommato sopra (più forti di lato, come nella realtà)
  const glossMat = new THREE.MeshPhysicalMaterial({
    color: '#000000', roughness: 0.04, metalness: 0, ior: 1.52, clearcoat: 0.35, clearcoatRoughness: 0.03,
    envMapIntensity: 0.9, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
  });

  const acetates = [], lensMeshes = [];
  const meshes = [];
  proto.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const mname = (o.material?.name || '').toLowerCase();
    if (mname.startsWith('acetate')) {
      const part = partOf(o);
      const mat = new THREE.MeshPhysicalMaterial({
        map: o.material.map, aoMapIntensity: 1, roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.08, ior: 1.49,
        emissive: '#ffffff', emissiveMap: o.material.map, emissiveIntensity: 0,
      });
      if (cfg.ao) {
        const ao = tex(`ao_${part}.jpg`, true);
        ao.ready.then(() => { if (ao.t.image) { mat.aoMap = ao.t; mat.needsUpdate = true; } });
      }
      acetates.push({ mat, part, baked: o.material.map, base: new THREE.Color(1, 1, 1) });
      o.material = mat;
      o.castShadow = true;
    } else if (mname.startsWith('lens')) {
      o.geometry = o.geometry.clone();
      const pos = o.geometry.attributes.position;
      let ymin = Infinity, ymax = -Infinity, xmin = Infinity, xmax = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        ymin = Math.min(ymin, pos.getY(i)); ymax = Math.max(ymax, pos.getY(i));
        xmin = Math.min(xmin, pos.getX(i)); xmax = Math.max(xmax, pos.getX(i));
      }
      const gy = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) gy[i] = (pos.getY(i) - ymin) / (ymax - ymin || 1);
      o.geometry.setAttribute('gy', new THREE.BufferAttribute(gy, 1));
      // normali da calotta liscia: riflesso a fascia sfumata, come una lente vera
      if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
      const nrm = o.geometry.attributes.normal;
      const cx = (xmin + xmax) / 2, cy = (ymin + ymax) / 2, k = 9 * ((xmax - xmin) / 0.055);
      const nv = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const nz = nrm.getZ(i);
        if (Math.abs(nz) < 0.6) continue;
        const s = Math.sign(nz);
        nv.set(s * (pos.getX(i) - cx) * k, s * (pos.getY(i) - cy) * k, s).normalize();
        nrm.setXYZ(i, nv.x, nv.y, nv.z);
      }
      nrm.needsUpdate = true;
      o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 4), 4)); // RGBA: colore + trasparenza
      o.material = tintMat;
      o.renderOrder = 2;
      const gloss = new THREE.Mesh(o.geometry, glossMat);
      gloss.renderOrder = 3;
      o.add(gloss);
      lensMeshes.push(o);
    } else {
      o.material = mname === 'fessura' ? slotMat : metal;
      o.castShadow = true;
    }
  }

  proto.updateMatrixWorld(true);
  const fb = new THREE.Box3().setFromObject(parts.frame);
  const widthMM = Math.round((fb.max.x - fb.min.x) * 10);

  // aste: orientate per appoggiare sopra le orecchie (calcolato per ogni viso)
  const qd = new THREE.Quaternion(), e = new THREE.Euler(), M = new THREE.Matrix4(), tgt = new THREE.Vector3();
  function instance() {
    const object = proto.clone(true);
    const p = partsOf(object);
    const temples = ['temple_l', 'temple_r'].map((n) => p[n]).filter(Boolean).map((t) => {
      const side = t.name === 'temple_r' ? 1 : -1;
      const [dx, dy, dz] = cfg.templeDir;
      return { t, side, q0: t.quaternion.clone(), dir0: new THREE.Vector3(side * dx, dy, dz).normalize() };
    });
    function aimTemples(face) {
      for (const { t, side, q0, dir0 } of temples) {
        t.quaternion.copy(q0);
        t.updateMatrixWorld(true);
        // punto d'appoggio sull'orecchio: dal sistema del volto a quello del genitore dell'asta
        M.copy(t.parent.matrixWorld).invert().multiply(face.matrixWorld);
        tgt.set(side * CONFIG.headHalfW, CONFIG.earY, CONFIG.earZ).applyMatrix4(M);
        const d1 = tgt.sub(t.position).normalize();
        const yaw = Math.atan2(d1.x, -d1.z) - Math.atan2(dir0.x, -dir0.z);
        const pitch = Math.atan2(d1.y, Math.hypot(d1.x, d1.z)) - Math.atan2(dir0.y, Math.hypot(dir0.x, dir0.z));
        // apertura massima 11°, chiusura massima 7°; inclinazione tra -17° e +7°
        const yawC = side > 0 ? clamp(yaw, -0.12, 0.2) : clamp(yaw, -0.2, 0.12);
        e.set(clamp(pitch, -0.3, 0.12), -yawC, 0, 'YXZ');
        t.quaternion.copy(q0).multiply(qd.setFromEuler(e));
      }
    }
    return { object, aimTemples };
  }

  let ambient = new THREE.Color(1, 1, 1), expo = 1, cw = COLORWAYS.avana;
  function refreshColors() {
    for (const a of acetates) {
      a.mat.color.copy(a.base).multiply(ambient);
      // bagliore interno: con la texture è "colorato" dalla texture, sul rosso viene dal colore stesso
      if (a.mat.map) { a.mat.emissive.set('#ffffff'); a.mat.emissiveIntensity = (cw.glow || 0) * expo; }
      else if (cw.glowColor) { a.mat.emissive.set(cw.glowColor); a.mat.emissiveIntensity = (cw.glow || 0) * expo; }
      else a.mat.emissiveIntensity = 0;
    }
    glossMat.envMapIntensity = 0.9 * expo;
  }
  function setAmbient(tint, ex) { ambient.copy(tint); expo = ex; refreshColors(); }

  // lente sfumata: più scura in alto, più chiara in basso (si vedono gli occhi).
  // Il colore della lente diventa il filtro: tinta normalizzata × luce che passa.
  function setLensTint([top, bottom]) {
    const hue = (hex) => { const c = new THREE.Color(hex); c.convertLinearToSRGB(); const m = Math.max(c.r, c.g, c.b) || 1; return [c.r / m, c.g / m, c.b / m]; };
    const a = hue(top), b = hue(bottom), col = new THREE.Color();
    const [kTop, kBottom] = cfg.lensBlock || CONFIG.lensBlock;
    for (const l of lensMeshes) {
      const gy = l.geometry.attributes.gy, ca = l.geometry.attributes.color;
      for (let i = 0; i < gy.count; i++) {
        const f = Math.pow(gy.getX(i), 1.3);
        const pass = 1 - (kBottom + (kTop - kBottom) * f);
        const h = [0, 1, 2].map((j) => b[j] + (a[j] - b[j]) * f);
        // un filtro vero non è mai del tutto saturo: la tinta pesa al 70%
        col.setRGB(...h.map((v) => pass * (0.3 + 0.7 * v)), THREE.SRGBColorSpace);
        ca.setXYZW(i, col.r, col.g, col.b, 1);
      }
      ca.needsUpdate = true;
    }
  }

  function setColorway(key) {
    cw = COLORWAYS[key] || COLORWAYS.avana;
    for (const a of acetates) {
      const t = cfg.tex(key, a.part);
      const map = t === 'baked' ? a.baked : t ? tex(t).t : null;
      if ((a.mat.map === null) !== (map === null)) a.mat.needsUpdate = true;
      a.mat.map = map; a.mat.emissiveMap = map;
      a.base.set(map ? '#ffffff' : cw.color);
      a.mat.roughness = cw.roughness;
      a.mat.clearcoat = cw.clearcoat;
      a.mat.clearcoatRoughness = cw.coatRoughness ?? 0.08;
      const transparent = cw.opacity < 1;
      if (a.mat.transparent !== transparent) { a.mat.transparent = transparent; a.mat.needsUpdate = true; }
      a.mat.opacity = cw.opacity;
    }
    setLensTint(cw.lens);
    refreshColors();
  }

  // precarica le texture delle colorazioni
  for (const key of Object.keys(COLORWAYS)) acetates.forEach((a) => { const t = cfg.tex(key, a.part); if (t && t !== 'baked') tex(t); });

  setColorway('avana');
  return { cfg, instance, setColorway, setAmbient, widthMM };
}
