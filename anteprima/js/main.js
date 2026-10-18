/* ------------------------------------------------------------------
   Averau — scena 3D legata allo scroll + interfaccia
------------------------------------------------------------------- */
import * as THREE from '../vendor/three.bundle.min.js';
import { createGlasses, createGlassesFromGLB, COLORWAYS, FRONT_WIDTH } from './glasses.js';
import { createStudio } from './studio.js';

const CONFIG = {
  // Modello Blender esportato (vedi models/convert-blend.py). null = modello di riserva in codice
  modelUrl: 'models/averau.glb',
  defaultColorway: 'avana',
};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

$('#year').textContent = new Date().getFullYear();

/* ================= Interfaccia ================= */

// menu
const menu = $('#menu');
const menuBtn = $('#menu-btn');
function setMenu(open) {
  menu.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.textContent = open ? 'Chiudi' : 'Menu';
  document.body.classList.toggle('menu-open', open);
  if (open) $('a', menu).focus();
}
menuBtn.addEventListener('click', () => setMenu(menu.hidden));
$$('a', menu).forEach((a) => a.addEventListener('click', () => setMenu(false)));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); menuBtn.focus(); } });

// barra chiara sopra il video
const bar = $('#bar');
new IntersectionObserver(([e]) => bar.classList.toggle('on-media', e.isIntersecting), {
  rootMargin: '0px 0px -92% 0px',
}).observe($('#living'));

// carosello collezione
const carousel = $('#carousel');
const cards = $$('.card', carousel);
const dots = $('#dots');
cards.forEach((card) => {
  const cw = COLORWAYS[card.dataset.colorway];
  if (cw) card.style.setProperty('--swatch', cw.swatch);
  dots.appendChild(document.createElement('i'));
  const photo = card.dataset.photo;
  if (photo) { const img = $('img', card); img.src = photo; img.removeAttribute('data-render'); }
  card.addEventListener('click', () => card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', inline: 'center', block: 'nearest' }));
});
let activeColorway = CONFIG.defaultColorway;
let onColorway = () => {};
function setActiveCard(card) {
  cards.forEach((c, i) => {
    const on = c === card;
    c.classList.toggle('is-active', on);
    dots.children[i].classList.toggle('is-active', on);
  });
  const name = card.dataset.colorway;
  if (name !== activeColorway) { activeColorway = name; onColorway(name); }
}
setActiveCard(cards[0]);
const cardObserver = new IntersectionObserver((entries) => {
  const best = entries.filter((e) => e.isIntersecting && e.intersectionRatio > 0.6)
    .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (best) setActiveCard(best.target);
}, { root: carousel, threshold: [0.6, 0.85, 1] });
cards.forEach((c) => cardObserver.observe(c));

/* ================= Misure della pagina ================= */

const steps = $$('#steps .step');
const stepBar = $('#step-bar');
const stage = $('#artisan-stage');
const progress = $('#progress');

// i 4 colori del marchio: Notte #14263f, Genziana #1f4a73, Braies #2f8a9b, Dolomia #e9e4d9
// `accent` è il colore di righe, numeri e dettagli: Braies, tranne sul blu medio dove non avrebbe contrasto
const COLORS = {
  notte: { bg: [20, 38, 63], fg: [233, 228, 217], accent: [47, 138, 155] },
  dolomia: { bg: [233, 228, 217], fg: [20, 38, 63], accent: [47, 138, 155] },
  genziana: { bg: [31, 74, 115], fg: [233, 228, 217], accent: [233, 228, 217] },
};
const THEME = { notte: '#14263f', dolomia: '#e9e4d9', genziana: '#1f4a73' };

let L = null; // layout corrente

function measure() {
  const sy = scrollY;
  const vh = innerHeight;
  const top = (el) => el.getBoundingClientRect().top + sy;

  const track = $('#artisan-track');
  const trackTop = top(track);
  const trackEnd = trackTop + track.offsetHeight - vh;

  const slot = (id) => {
    const el = $(id);
    const r = el.getBoundingClientRect();
    const stage = el.closest('.stage');
    const info = { left: r.left, w: r.width, h: r.height };
    if (stage) {
      info.sticky = true;
      info.off = r.top - stage.getBoundingClientRect().top;
    } else {
      info.pageTop = r.top + sy;
    }
    return info;
  };
  const slots = {
    hero: slot('#slot-hero'),
    vision: slot('#slot-vision'),
    artisan: slot('#slot-artisan'),
    collection: slot('#slot-collection'),
  };

  const visionTop = top($('#vision'));
  const storyTop = top($('#timeline'));
  const living = $('#living');
  const livingTop = top(living);
  const livingBottom = livingTop + living.offsetHeight;
  const collectionTop = top($('#collezione'));
  const visitTop = top($('#contatti'));

  const P = (o) => ({ rotX: 0, rotY: 0, rotZ: 0, explode: 0, fold: 0, draw: 0, lens: 1, sway: 0, zoom: 1, ...o });
  const heroP = P({ rotX: 0.08, rotY: -0.42, rotZ: 0.02, sway: 1 });
  const visionP = P({ rotX: 0.62, rotY: 0.6, rotZ: -0.22, fold: 1, sway: 0.4 });
  const stepP = [
    P({ rotX: 0, rotY: 0, draw: 1, lens: 0 }),                       // disegno
    P({ rotX: 0.78, rotY: 0.22, explode: 1, lens: 0, zoom: 0.7 }),                 // lastra
    P({ rotX: 0.72, rotY: -0.38, rotZ: 0.05, explode: 1, lens: 0, zoom: 0.7 }),    // sagomatura
    P({ rotX: 0.22, rotY: 0.48, explode: 0.25, lens: 0, zoom: 0.85 }),             // finitura
    P({ rotX: 0.12, rotY: -0.42, explode: 0, lens: 1, sway: 0.5, zoom: 0.84 }),    // montaggio
  ];
  const collP = P({ rotX: 0.1, rotY: 0.4, sway: 1, zoom: 0.88 });

  const range = trackEnd - trackTop;
  const anchors = [
    { at: 0, slot: 'hero', p: heroP },
    { at: visionTop - vh * 0.05, slot: 'vision', p: visionP },
    { at: storyTop - vh * 0.3, slot: 'vision', p: visionP },
    { at: trackTop - vh - 2, slot: 'vision', p: visionP },
    { at: trackTop - vh, slot: 'artisan', p: stepP[0] },
    ...stepP.map((p, k) => ({ at: trackTop + (range * k) / 4, slot: 'artisan', p })),
    { at: collectionTop, slot: 'collection', p: collP },
    { at: Math.max(visitTop, collectionTop + 1), slot: 'collection', p: collP },
  ];
  for (let i = 1; i < anchors.length; i++) {
    if (anchors[i].at <= anchors[i - 1].at) anchors[i].at = anchors[i - 1].at + 1;
  }

  const bgAnchors = [
    { at: 0, c: 'notte' },
    { at: visionTop - vh * 0.6, c: 'notte' },
    { at: visionTop - vh * 0.25, c: 'dolomia' },
    { at: livingTop, c: 'dolomia' },
    { at: livingBottom - vh * 0.6, c: 'genziana' },
    { at: collectionTop - vh * 0.55, c: 'genziana' },
    { at: collectionTop - vh * 0.2, c: 'notte' },
  ];

  L = {
    vh, slots, anchors, bgAnchors, trackTop, trackEnd,
    docH: document.documentElement.scrollHeight,
  };
}

function slotAt(info, s) {
  let top;
  if (info.sticky) {
    const stageVT = s < L.trackTop ? L.trackTop - s : s > L.trackEnd ? L.trackEnd - s : 0;
    top = stageVT + info.off;
  } else {
    top = info.pageTop - s;
  }
  return { x: info.left + info.w / 2, y: top + info.h / 2, w: info.w };
}

function sampleAnchors(s) {
  const A = L.anchors;
  let i = 0;
  while (i < A.length - 1 && s > A[i + 1].at) i++;
  const a = A[i], b = A[Math.min(i + 1, A.length - 1)];
  const raw = b === a ? 0 : clamp((s - a.at) / (b.at - a.at));
  const t = ease(raw);
  const pa = slotAt(L.slots[a.slot], a.at);
  const pb = slotAt(L.slots[b.slot], b.at);
  const tp = a.slot === b.slot ? raw : t; // stesso slot: segue il contenuto
  const out = {
    x: lerp(pa.x, pb.x, tp),
    y: lerp(pa.y, pb.y, tp),
    w: lerp(pa.w, pb.w, tp),
  };
  for (const k in a.p) out[k] = lerp(a.p[k], b.p[k], t);
  if (s <= A[0].at) Object.assign(out, pa, A[0].p);
  return out;
}

function sampleBg(s) {
  const A = L.bgAnchors;
  let i = 0;
  while (i < A.length - 1 && s > A[i + 1].at) i++;
  const a = A[i], b = A[Math.min(i + 1, A.length - 1)];
  const t = b === a ? 0 : clamp((s - a.at) / (b.at - a.at));
  const ca = COLORS[a.c], cb = COLORS[b.c];
  const mix = (x, y) => x.map((v, j) => Math.round(lerp(v, y[j], t)));
  return { bg: mix(ca.bg, cb.bg), fg: mix(ca.fg, cb.fg), accent: mix(ca.accent, cb.accent), name: t < 0.5 ? a.c : b.c };
}

/* ================= Aggiornamenti legati allo scroll ================= */
const root = document.documentElement;
const themeMeta = $('meta[name="theme-color"]');
let lastTheme = '';
let lastBg = '';

function updatePage(s) {
  const c = sampleBg(s);
  const bg = `rgb(${c.bg.join(',')})`;
  if (bg !== lastBg) {
    root.style.setProperty('--bg', bg);
    root.style.setProperty('--fg', `rgb(${c.fg.join(',')})`);
    root.style.setProperty('--accent', `rgb(${c.accent.join(',')})`);
    lastBg = bg;
  }
  if (c.name !== lastTheme) { themeMeta.content = THEME[c.name]; lastTheme = c.name; }

  progress.style.transform = `scaleX(${clamp(s / Math.max(1, L.docH - L.vh))})`;

  const p = clamp((s - L.trackTop) / Math.max(1, L.trackEnd - L.trackTop));
  stepBar.style.transform = `scaleX(${p})`;
  const idx = s > L.trackEnd + L.vh * 0.05 ? -1 : Math.round(p * (steps.length - 1));
  steps.forEach((st, i) => st.classList.toggle('is-active', i === idx));
  stage.classList.toggle('is-done', idx < 0);
}

/* ================= Scena 3D ================= */
const canvas = $('#stage3d');
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) {
  renderer = null;
}

measure();
updatePage(scrollY);

if (!renderer) {
  root.classList.add('no-webgl');
  let raf = 0;
  addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => updatePage(scrollY)); }, { passive: true });
  addEventListener('resize', () => { measure(); updatePage(scrollY); });
  new ResizeObserver(() => { measure(); updatePage(scrollY); }).observe($('main'));
} else {
  init3D();
}

async function init3D() {
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 6);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(createStudio(THREE), 0.07).texture;
  scene.environmentIntensity = 1.6;

  // luce calda dell'ora dorata + controluce freddo dell'acqua
  const key = new THREE.DirectionalLight('#fff0dc', 1.4);
  key.position.set(-3, 3.5, 5);
  const rim = new THREE.DirectionalLight('#d8ecf0', 0.9);
  rim.position.set(4, 1.5, -4);
  const fill = new THREE.HemisphereLight('#e9e4d9', '#14263f', 0.6);
  scene.add(key, rim, fill);

  const glasses = await makeGlasses();
  glasses.setColorway(activeColorway);
  scene.add(glasses.object);

  // cambio colore dal carosello: un giro completo dell'occhiale
  let flipStart = -1;
  onColorway = (name) => {
    glasses.setColorway(name);
    if (!reduceMotion) flipStart = performance.now();
  };

  // dimensioni
  let W = 0, H = 0, viewW = 1, viewH = 1;
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w === W && Math.abs(h - H) < 2) return;
    W = w; H = h;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    viewH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    viewW = viewH * camera.aspect;
  }
  resize();

  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resize(); measure(); }, 120);
  });
  addEventListener('load', () => measure());
  document.fonts?.ready.then(() => measure());
  // la pagina cambia altezza (font, immagini, foto rimosse): ricalcola
  let roFrame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(roFrame);
    roFrame = requestAnimationFrame(() => measure());
  }).observe($('main'));

  // stato corrente (smorzato) e di partenza (ingresso iniziale)
  const cur = sampleAnchors(scrollY);
  if (!reduceMotion && scrollY < 50) { cur.rotY -= 1.4; cur.rotX += 0.3; }

  let last = performance.now();
  let visibleLast = true;

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const s = scrollY;
    updatePage(s);

    const tgt = sampleAnchors(s);
    // salti fuori schermo: riposiziona senza animare
    const off = (y, w) => y < -w || y > H + w;
    if (off(tgt.y, tgt.w) && off(cur.y, cur.w) && Math.abs(tgt.y - cur.y) > H) Object.assign(cur, tgt);
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 9);
    for (const key in tgt) cur[key] += (tgt[key] - cur[key]) * k;

    const t = now / 1000;
    const sway = reduceMotion ? 0 : cur.sway;
    let flip = 0;
    if (flipStart > 0) {
      const f = clamp((now - flipStart) / 1100);
      flip = Math.PI * 2 * (1 - Math.pow(1 - f, 3));
      if (f >= 1) flipStart = -1;
    }

    const o = glasses.object;
    o.position.set(
      (cur.x / W - 0.5) * viewW,
      (0.5 - cur.y / H) * viewH + sway * Math.sin(t * 0.9) * 0.025,
      0,
    );
    o.scale.setScalar(((cur.w / W) * viewW * cur.zoom) / FRONT_WIDTH);
    o.rotation.set(
      cur.rotX + sway * Math.sin(t * 0.6) * 0.05,
      cur.rotY + sway * Math.sin(t * 0.45) * 0.28 + flip,
      cur.rotZ + sway * Math.sin(t * 0.7) * 0.02,
    );
    glasses.setState({
      explode: ease(clamp(cur.explode)),
      fold: clamp(cur.fold),
      draw: clamp(cur.draw),
      lens: clamp(cur.lens),
    });

    // non disegnare quando l'occhiale è fuori schermo
    const visible = !off(cur.y, cur.w * 0.8);
    if (visible || visibleLast) renderer.render(scene, camera);
    visibleLast = visible;

    requestAnimationFrame(frame);
  }
  requestAnimationFrame((n) => { last = n; frame(n); canvas.classList.add('is-ready'); });

  // immagini della collezione generate dal modello 3D
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 600));
  idle(() => renderCardImages(), { timeout: 2500 });
}

async function makeGlasses() {
  if (CONFIG.modelUrl) {
    try { return await createGlassesFromGLB(CONFIG.modelUrl); } catch (e) { console.warn(e); }
  }
  return createGlasses();
}

async function renderCardImages() {
  const imgs = cards.map((c) => [c.dataset.colorway, $('img[data-render]', c)]).filter(([, img]) => img);
  if (!imgs.length) return;
  let r;
  try {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch (e) { return; }
  const w = 640, h = 400;
  r.setPixelRatio(1);
  r.setSize(w, h, false);
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(r);
  scene.environment = pmrem.fromScene(createStudio(THREE), 0.07).texture;
  scene.environmentIntensity = 1.6;
  const key = new THREE.DirectionalLight('#fff0dc', 1.4);
  key.position.set(-3, 3.5, 5);
  const rim = new THREE.DirectionalLight('#d8ecf0', 0.9);
  rim.position.set(4, 1.5, -4);
  scene.add(key, rim, new THREE.HemisphereLight('#e9e4d9', '#14263f', 0.55));
  const camera = new THREE.PerspectiveCamera(26, w / h, 0.1, 50);
  camera.position.set(0, 0.25, 6);
  camera.lookAt(0, 0, 0);
  const g = await makeGlasses();
  await g.ready;
  g.object.rotation.set(0.14, 0.5, 0);
  g.object.position.set(-0.12, -0.06, 0);
  g.object.scale.setScalar(2.0);
  scene.add(g.object);
  for (const [name, img] of imgs) {
    g.setColorway(name);
    r.render(scene, camera);
    img.src = r.domElement.toDataURL('image/png');
  }
  pmrem.dispose();
  r.dispose();
  r.forceContextLoss?.();
}
