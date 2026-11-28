/* ------------------------------------------------------------------
   Averau — prova virtuale (motore)

   Come funziona
   1. MediaPipe Face Landmarker trova il viso in ogni fotogramma e dà
      la posa della testa (matrice) + 478 punti, iridi comprese.
   2. Gli occhiali restano SEMPRE della loro misura reale (142 mm).
      Per sapere quanto è grande il viso si usa l'iride: il suo diametro
      è quasi uguale in tutti gli adulti (11,7 mm). Così un viso piccolo
      vede occhiali "grandi" e viceversa, come allo specchio del negozio.
   3. Resa: lo stesso modello Blender e lo stesso studio HDR del sito,
      ombre dell'occhiale proiettate sul viso, aste nascoste dietro la
      testa, luce ed esposizione adattate all'ambiente ripreso.
------------------------------------------------------------------- */
import * as THREE from '../vendor/three.tryon.min.js';
import { FACE_POSITIONS, FACE_INDEX } from './face-geometry.js';

const here = (p) => new URL(p, import.meta.url).href;

/* ---------- Impostazioni (tutte modificabili) ---------- */
export const CONFIG = {
  glbUrl: here('../models/averau.glb'),
  hdrUrl: here('../models/studio.hdr'),
  wasmDir: here('../vendor/mediapipe/wasm'),
  mpBundle: here('../vendor/mediapipe/vision_bundle.mjs'),
  // modello di MediaPipe: prima la copia sul sito (se c'è), poi quello ufficiale di Google
  modelUrls: [
    here('../models/face_landmarker.task'),
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  ],

  irisMM: 11.7,           // diametro medio dell'iride negli adulti (mm)
  scaleRange: [0.84, 1.18], // limiti della misura del viso rispetto al volto medio
  calibSamples: 24,       // fotogrammi frontali per fissare la misura (~1 s)
  calibTimeout: 6000,     // ms: dopo, se non c'è stata una misura, si usa il volto medio

  // calzata (in unità del volto medio, cm)
  vertexCM: 1.25,         // distanza lente-occhio
  eyeSurfaceZ: 3.9,       // profondità della superficie dell'occhio nel volto canonico
  pupilYmm: 1.0,          // altezza della pupilla sull'occhiale (mm dal centro del frontale; + = più in alto)
  lensBackMM: 2.24,       // profondità del retro della lente al centro (mm, nel modello)
  tiltDeg: 7,             // inclinazione pantoscopica del frontale
  earY: 2.45,             // dove l'asta appoggia sull'orecchio (volto canonico, cm)
  earZ: -5.9,             // ~10 cm dietro la superficie dell'occhio
  headHalfW: 7.55,        // mezza larghezza della testa sopra le orecchie (cm)

  fovY: 63,               // campo visivo verticale usato da MediaPipe per la matrice
};

/* ---------- Colorazioni: stessi valori del sito (js/glasses.js) ---------- */
export const COLORWAYS = {
  avana: { label: 'Avana', glb: 'baked', color: '#ffffff', roughness: 0.32, clearcoat: 0.55, glow: 0.22, opacity: 1, lens: ['#0c1710', '#4a6650'], swatch: '#4a2a12' },
  pece:  { label: 'Pece', color: '#0b0b0b', roughness: 0.26, clearcoat: 0.7, opacity: 1, lens: ['#0e1111', '#4b5150'], swatch: '#121212' },
  ocra:  { label: 'Ocra', glb: 'ocra', color: '#ffffff', roughness: 0.28, clearcoat: 0.6, glow: 0.35, opacity: 0.92, lens: ['#3a2312', '#a8743e'], swatch: '#c48a35' },
  aria:  { label: 'Aria', color: '#d7ddda', roughness: 0.12, clearcoat: 0.8, opacity: 0.42, lens: ['#18241c', '#5b6f57'], swatch: '#c9d1ce' },
  marne: { label: 'Marne', color: '#5c554d', roughness: 0.55, clearcoat: 0.12, opacity: 1, lens: ['#1b2320', '#58635d'], swatch: '#857d72' },
};

/* ---------- Punti del volto (indici MediaPipe) ---------- */
const LM = {
  eyeR: [33, 133], eyeL: [362, 263],          // angoli degli occhi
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
      const a = OneEuro.alpha(1.2 + 3.5 * this.qSpeed, dt);
      this.q.slerp(this.quat, a);
    }
    this.pos.set(x, y, z);
    return this.out.compose(this.pos, this.q, this.scl);
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* =================================================================== */
export async function createTryOn({ canvas, onStatus = () => {}, onCalibrated = () => {} }) {
  /* ---------- renderer e scena ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1); // la risoluzione la decidiamo noi (= quella della fotocamera)
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.fovY, 1, 1, 10000); // unità: cm, come MediaPipe

  // studio HDR del sito: riflessi delle softbox su acetato e lenti
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envReady = new THREE.HDRLoader().loadAsync(CONFIG.hdrUrl).then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
  }).catch((e) => console.warn('Studio HDR non disponibile', e));
  scene.environmentIntensity = 1;

  /* ---------- il volto: gruppo che segue la testa ---------- */
  const face = new THREE.Group();
  face.matrixAutoUpdate = false;
  face.visible = false;
  scene.add(face);

  // geometria del volto canonico, leggermente rientrata: così il nasello non "sparisce" nel naso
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
  // 1) maschera invisibile: scrive solo la profondità
  const occMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  const occFace = new THREE.Mesh(inset(faceGeo, -0.3), occMat);
  occFace.renderOrder = -3;
  face.add(occFace);
  // la testa dietro al viso (nasconde le aste verso le orecchie)
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), occMat);
  head.scale.set(7.15, 9.4, 9.6);
  head.position.set(0, 2.6, -4.9);
  head.renderOrder = -3;
  face.add(head);
  // orecchie: la punta curva dell'asta sparisce dietro, come nella realtà
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(head.geometry, occMat);
    ear.scale.set(0.75, 2.6, 1.5);
    ear.position.set(side * 7.45, -0.3, -6.5);
    ear.rotation.x = -0.25;
    ear.renderOrder = -3;
    face.add(ear);
  }
  // 2) superficie che riceve le ombre dell'occhiale (la pelle resta quella del video)
  const shadowMat = new THREE.ShadowMaterial({ color: '#1c0d05', opacity: 0.62, depthWrite: false });
  shadowMat.polygonOffset = true; shadowMat.polygonOffsetFactor = -2; shadowMat.polygonOffsetUnits = -2;
  const shadowFace = new THREE.Mesh(inset(faceGeo, -0.05), shadowMat);
  shadowFace.receiveShadow = true;
  shadowFace.renderOrder = -2;
  face.add(shadowFace);

  /* ---------- luci (ombre sul viso) ---------- */
  // luce principale dall'alto: ombra netta dell'occhiale su zigomi e naso
  const key = new THREE.DirectionalLight('#fff4e8', 0.7);
  key.castShadow = true;
  key.shadow.intensity = 0.55;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.04;
  // luce frontale morbida: alone scuro attorno alla montatura (occlusione)
  const fill = new THREE.DirectionalLight('#ffffff', 0.25);
  fill.castShadow = true;
  fill.shadow.intensity = 0.4;
  fill.shadow.mapSize.set(512, 512);
  fill.shadow.radius = 9;
  fill.shadow.bias = -0.0008;
  fill.shadow.normalBias = 0.05;
  for (const l of [key, fill]) {
    const c = l.shadow.camera;
    c.left = c.bottom = -11; c.right = c.top = 11; c.near = 1; c.far = 160;
    scene.add(l, l.target);
  }

  /* ---------- gli occhiali ---------- */
  const fit = new THREE.Group();   // calzata sul volto: posizione, inclinazione, misura reale
  const inner = new THREE.Group(); // riporta il punto pupille del modello all'origine
  fit.add(inner);
  face.add(fit);
  const glasses = await loadGlasses();
  inner.add(glasses.model);
  inner.position.set(0, -CONFIG.pupilYmm / 10, -CONFIG.lensBackMM / 10);
  fit.rotation.x = THREE.MathUtils.degToRad(CONFIG.tiltDeg);

  /* ---------- stato della misura ---------- */
  const calib = { k: [], dx: [], dy: [], locked: false, scale: 1, off: new THREE.Vector2(), start: 0 };
  const poseFilter = new PoseFilter();
  let lastSeen = 0, lastT = 0;

  function applyFit() {
    const s = 1 / calib.scale; // occhiali in mm reali → unità del volto
    fit.scale.setScalar(s);
    fit.position.set(EYE_MID.x + calib.off.x, EYE_MID.y + calib.off.y, CONFIG.eyeSurfaceZ + CONFIG.vertexCM);
    fit.updateMatrixWorld(true);
    glasses.aimTemples(face);
  }
  function resetCalibration() {
    Object.assign(calib, { k: [], dx: [], dy: [], locked: false, scale: 1, start: performance.now() });
    calib.off.set(0, 0);
    applyFit();
  }
  resetCalibration();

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
              runningMode, numFaces: 1,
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

  /* ---------- un risultato del riconoscimento → posa, misura, luce ---------- */
  const tmpM = new THREE.Matrix4(), inv = new THREE.Matrix4();
  const v3 = new THREE.Vector3(), v3b = new THREE.Vector3();

  function handleResult(res, t, { smooth }) {
    const lms = res?.faceLandmarks?.[0];
    const mat = res?.facialTransformationMatrixes?.[0];
    if (!lms || !mat) {
      if (t - lastSeen > 1200 && face.visible) { face.visible = false; poseFilter.reset(); resetCalibration(); onStatus('noface'); }
      return;
    }
    if (!face.visible) onStatus(calib.locked ? 'tracking' : 'calibrating');
    lastSeen = t;
    tmpM.fromArray(mat.data);
    const dt = clamp((t - lastT) / 1000 || 1 / 30, 1 / 120, 0.25); lastT = t;
    face.matrix.copy(smooth ? poseFilter.filter(tmpM, dt) : tmpM);
    face.matrixWorldNeedsUpdate = true;
    face.visible = true;
    face.updateMatrixWorld(true);

    if (!calib.locked) measure(lms, tmpM, t);
    if (!smooth || t - lightState.t > 250) { sampleLight(lms); lightState.t = t; }
  }

  // misura del viso dall'iride: quanto è grande questo volto rispetto a quello medio
  function measure(lms, m, t) {
    const W = source.w, H = source.h;
    const px = (i) => new THREE.Vector2(lms[i].x * W, lms[i].y * H);
    const dist = ([a, b]) => px(a).distanceTo(px(b));
    const iris = (dist(LM.irisR.h) + dist(LM.irisR.v) + dist(LM.irisL.h) + dist(LM.irisL.v)) / 4;

    // la testa deve guardare la fotocamera (iride vista di fronte)
    const pos = v3.setFromMatrixPosition(m);
    const fwd = v3b.setFromMatrixColumn(m, 2).normalize();
    const facing = fwd.dot(pos.clone().negate().normalize());
    // dal vivo si aspetta un attimo frontale; su una foto si accetta un viso un po' girato
    const frontal = facing > Math.cos(THREE.MathUtils.degToRad(source.live ? 14 : 22));

    if (frontal && iris > 4) {
      // profondità degli occhi del volto canonico (cm) e lunghezza focale in pixel
      const eye = new THREE.Vector3(EYE_MID.x, EYE_MID.y, CONFIG.eyeSurfaceZ).applyMatrix4(m);
      const f = (H / 2) / Math.tan(THREE.MathUtils.degToRad(CONFIG.fovY / 2));
      const k = (f * CONFIG.irisMM) / (iris * -eye.z * 10);
      calib.k.push(clamp(k, ...CONFIG.scaleRange));

      // dove sono davvero le pupille rispetto al volto canonico (per l'altezza degli occhiali)
      const c = px(LM.irisR.c).add(px(LM.irisL.c)).multiplyScalar(0.5);
      const ndc = new THREE.Vector3((c.x / W) * 2 - 1, -((c.y / H) * 2 - 1), 0.5).unproject(camera);
      inv.copy(m).invert();
      const o = new THREE.Vector3().applyMatrix4(inv);             // fotocamera nel volto
      const d = ndc.applyMatrix4(inv).sub(o).normalize();           // raggio nel volto
      const tt = (CONFIG.eyeSurfaceZ - o.z) / d.z;
      const p = o.addScaledVector(d, tt);
      calib.dx.push(clamp(p.x - EYE_MID.x, -0.5, 0.5));
      calib.dy.push(clamp(p.y - EYE_MID.y, -0.6, 0.6));

      calib.scale = median(calib.k);
      calib.off.set(median(calib.dx), median(calib.dy));
      applyFit();
    }
    // dal vivo servono ~24 fotogrammi frontali; su una foto basta quella
    const done = calib.k.length >= CONFIG.calibSamples || !source.live;
    const late = t - calib.start > CONFIG.calibTimeout;
    if (done || late) {
      calib.locked = true;
      applyFit();
      onCalibrated({ measured: calib.k.length > 0, scale: calib.scale, pdMM: Math.round(EYE_R.distanceTo(EYE_L) * 10 * calib.scale) });
      onStatus('tracking');
    } else {
      onStatus('calibrating', calib.k.length / CONFIG.calibSamples);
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
    const cr = at(LM.cheekR), cl = at(LM.cheekL), fh = at(LM.forehead), ch = at(LM.chin);
    const lr = luma(cr), ll = luma(cl), lf = luma(fh), lc = luma(ch);
    // media dell'immagine intera (esposizione)
    let sum = 0, rr = 0, gg = 0, bb = 0;
    for (let i = 0; i < img.length; i += 16) { const r = img[i] / 255, g = img[i + 1] / 255, b = img[i + 2] / 255; sum += luma([r, g, b]); rr += r; gg += g; bb += b; }
    const n = img.length / 16;
    const mix = (a, b, k) => a + (b - a) * k;
    const sm = source.live ? 0.35 : 1;
    lightState.lum = mix(lightState.lum, sum / n, sm);
    // nell'immagine x cresce verso la guancia sinistra della persona (landmark 425)
    lightState.x = mix(lightState.x, clamp(((ll - lr) / (ll + lr + 1e-4)) * 3, -1, 1), sm);
    lightState.y = mix(lightState.y, clamp(0.4 + ((lf - lc) / (lf + lc + 1e-4)) * 2, -0.2, 1), sm);
    const m = Math.max(rr, gg, bb) || 1;
    lightState.tint.setRGB(mix(1, rr / m, 0.35), mix(1, gg / m, 0.35), mix(1, bb / m, 0.35));
  }

  function updateLights() {
    // esposizione: in una stanza buia l'occhiale non deve "brillare" più del viso
    const e = clamp(Math.sqrt(lightState.lum / 0.18), 0.45, 1.35);
    scene.environmentIntensity = 0.95 * e;
    scene.environmentRotation.y = -lightState.x * 0.9;
    key.intensity = 0.7 * e; fill.intensity = 0.22 * e;
    key.color.setRGB(1, 0.96, 0.91).multiply(lightState.tint);
    glasses.setAmbient(lightState.tint, e);

    // le luci seguono il viso (sono "della stanza", non della testa)
    const fp = v3.setFromMatrixPosition(face.matrixWorld);
    key.target.position.copy(fp); fill.target.position.copy(fp);
    key.position.set(fp.x + lightState.x * 45, fp.y + 25 + lightState.y * 40, fp.z + 55);
    fill.position.set(fp.x, fp.y + 4, fp.z + 80);
    key.target.updateMatrixWorld(); fill.target.updateMatrixWorld();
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
    resetCalibration(); poseFilter.reset(); face.visible = false; lastSeen = performance.now();
    onStatus('noface');
    running = true; cancelAnimationFrame(raf); frame();
  }

  async function usePhoto(file) {
    stopCamera();
    const lm = await getLandmarker('IMAGE');
    await envReady;
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => loadImage(file));
    if (!bmp) throw Object.assign(new Error('badimage'), { code: 'badimage' });
    // foto grandi ridotte a 1600 px (bastano e restano leggere)
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    if (bmp.src) URL.revokeObjectURL(bmp.src);
    setSource(c, c.width, c.height, { mirror: false, live: false });
    resetCalibration(); poseFilter.reset();
    const res = lm.detect(c);
    if (!res.faceLandmarks?.length) { face.visible = false; render(); throw Object.assign(new Error('noface'), { code: 'noface' }); }
    handleResult(res, performance.now(), { smooth: false });
    running = true; cancelAnimationFrame(raf); frame();
  }

  function stopCamera() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    canvas.parentElement.querySelectorAll('video').forEach((v) => { v.srcObject = null; v.remove(); });
  }

  function stop() {
    running = false; cancelAnimationFrame(raf);
    stopCamera();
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
    if (logo?.complete) {
      const lw = Math.round(w * 0.2), lh = Math.round(lw * (logo.naturalHeight / logo.naturalWidth || 0.2));
      g.globalAlpha = 0.85;
      g.drawImage(logo, Math.round((w - lw) / 2), h - lh - Math.round(h * 0.035), lw, lh);
      g.globalAlpha = 1;
    }
    return new Promise((r) => out.toBlob(r, 'image/jpeg', 0.92));
  }

  // per le prove senza fotocamera (pagina di test): inietta un risultato finto
  function _inject(res, el, w, h) {
    if (!source || source.el !== el) setSource(el, w, h, { mirror: false, live: false });
    handleResult(res, performance.now(), { smooth: false });
    render();
  }

  return {
    startCamera, usePhoto, stop,
    setColorway: (n) => { glasses.setColorway(n); if (!running) render(); },
    snapshot, recalibrate: () => { resetCalibration(); onStatus(face.visible ? 'calibrating' : 'noface'); },
    frameWidthMM: glasses.widthMM,
    _inject, _calib: calib, _scene: scene,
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
/* Il modello Averau (.glb esportato da Blender, unità in metri).
   Stessi materiali del sito; qui in centimetri e a grandezza reale.   */
async function loadGlasses() {
  const gltf = await new THREE.GLTFLoader().loadAsync(CONFIG.glbUrl);
  const model = gltf.scene;
  model.scale.setScalar(100); // m → cm

  const NAMES = ['frame', 'temple_l', 'temple_r', 'lens_l', 'lens_r'];
  const parts = {};
  model.traverse((o) => { if (NAMES.includes(o.name) && !parts[o.name]) parts[o.name] = o; });
  const partOf = (o) => { while (o && !NAMES.includes(o.name)) o = o.parent; return o ? o.name : 'frame'; };

  const texLoader = new THREE.TextureLoader();
  const texCache = new Map();
  const tex = (path, linear = false) => {
    if (!texCache.has(path)) {
      const t = new THREE.Texture();
      t.flipY = false; t.anisotropy = 8;
      t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      const ready = texLoader.loadAsync(here(`../models/textures/${path}`)).then((img) => { t.image = img.image; t.needsUpdate = true; }).catch(() => {});
      texCache.set(path, { t, ready });
    }
    return texCache.get(path);
  };

  const metal = new THREE.MeshStandardMaterial({ color: '#d6d2ca', metalness: 1, roughness: 0.24 });
  const slotMat = new THREE.MeshStandardMaterial({ color: '#121212', metalness: 1, roughness: 0.5 });
  // lente da sole: vetro scuro, liscissimo; lascia intravedere gli occhi come una lente vera
  const lensMat = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.05, metalness: 0, ior: 1.52, clearcoat: 0.6, clearcoatRoughness: 0.03,
    transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.15,
  });

  const acetates = [], lensMeshes = [];
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const o of meshes) {
    const name = (o.material?.name || '').toLowerCase();
    if (name.startsWith('acetate')) {
      const part = partOf(o);
      const ao = tex(`ao_${part}.jpg`, true);
      const mat = new THREE.MeshPhysicalMaterial({
        map: o.material.map, aoMapIntensity: 1, roughness: 0.32, clearcoat: 0.55, clearcoatRoughness: 0.08, ior: 1.49,
        emissive: '#ffffff', emissiveMap: o.material.map, emissiveIntensity: 0,
      });
      ao.ready.then(() => { if (ao.t.image) { mat.aoMap = ao.t; mat.needsUpdate = true; } });
      acetates.push({ mat, part, baked: o.material.map, base: new THREE.Color(1, 1, 1) });
      o.material = mat;
      o.castShadow = true;
    } else if (name.startsWith('lens')) {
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
      const nrm = o.geometry.attributes.normal;
      if (nrm) {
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
      }
      o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3));
      o.material = lensMat;
      o.renderOrder = 2;
      lensMeshes.push(o);
    } else {
      o.material = name === 'fessura' ? slotMat : metal;
      o.castShadow = true;
    }
  }

  // misure reali del frontale
  model.updateMatrixWorld(true);
  const fb = new THREE.Box3().setFromObject(parts.frame);
  const widthMM = Math.round((fb.max.x - fb.min.x) * 10);

  // aste: orientate per appoggiare sopra le orecchie
  const temples = ['temple_l', 'temple_r'].map((n) => parts[n]).filter(Boolean).map((t) => {
    const side = t.name === 'temple_r' ? 1 : -1;
    return { t, side, q0: t.quaternion.clone(), dir0: new THREE.Vector3(side * 0.003, -0.007, -0.091).normalize() };
  });
  const qd = new THREE.Quaternion(), e = new THREE.Euler(), M = new THREE.Matrix4(), tgt = new THREE.Vector3();
  function aimTemples(face) {
    for (const { t, side, q0, dir0 } of temples) {
      t.quaternion.copy(q0);
      t.updateMatrixWorld(true);
      // punto d'appoggio sull'orecchio: dal sistema del volto a quello del genitore dell'asta
      M.copy(t.parent.matrixWorld).invert().multiply(face.matrixWorld);
      tgt.set(side * CONFIG.headHalfW, CONFIG.earY, CONFIG.earZ).applyMatrix4(M);
      const d1 = tgt.sub(t.position).normalize();
      // angoli da correggere: verso l'esterno (yaw, + = verso +x) e verso il basso (pitch, + = su)
      const yaw = Math.atan2(d1.x, -d1.z) - Math.atan2(dir0.x, -dir0.z);
      const pitch = Math.atan2(d1.y, Math.hypot(d1.x, d1.z)) - Math.atan2(dir0.y, Math.hypot(dir0.x, dir0.z));
      // apertura massima 11°, chiusura massima 7°; inclinazione tra -17° e +7°
      const yawC = side > 0 ? clamp(yaw, -0.12, 0.2) : clamp(yaw, -0.2, 0.12);
      e.set(clamp(pitch, -0.3, 0.12), -yawC, 0, 'YXZ');
      t.quaternion.copy(q0).multiply(qd.setFromEuler(e));
    }
  }

  let ambient = new THREE.Color(1, 1, 1), expo = 1, cw = COLORWAYS.avana;
  function refreshColors() {
    for (const a of acetates) {
      a.mat.color.copy(a.base).multiply(ambient);
      a.mat.emissiveIntensity = a.mat.map ? (cw.glow || 0) * expo : 0;
    }
  }
  function setAmbient(tint, e) { ambient.copy(tint); expo = e; refreshColors(); }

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
    cw = COLORWAYS[name] || COLORWAYS.avana;
    for (const a of acetates) {
      let map = null;
      if (cw.glb === 'baked') map = a.baked;
      else if (cw.glb) map = tex(`${cw.glb}_${a.part}.jpg`).t;
      if ((a.mat.map === null) !== (map === null)) a.mat.needsUpdate = true;
      a.mat.map = map; a.mat.emissiveMap = map;
      a.base.set(map ? '#ffffff' : cw.color);
      a.mat.roughness = cw.roughness;
      a.mat.clearcoat = cw.clearcoat;
      const transparent = cw.opacity < 1;
      if (a.mat.transparent !== transparent) { a.mat.transparent = transparent; a.mat.needsUpdate = true; }
      a.mat.opacity = cw.opacity;
    }
    setLensTint(cw.lens);
    refreshColors();
  }

  // precarica le texture delle altre colorazioni
  Object.values(COLORWAYS).filter((c) => c.glb && c.glb !== 'baked').forEach((c) => acetates.forEach((a) => tex(`${c.glb}_${a.part}.jpg`)));

  setColorway('avana');
  return { model, setColorway, setAmbient, aimTemples, widthMM };
}
