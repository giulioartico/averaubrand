/* ------------------------------------------------------------------
   Averau — scena 3D legata allo scroll + interfaccia
------------------------------------------------------------------- */
import * as THREE from '../vendor/three.bundle.min.js';
import { createGlasses, createGlassesFromGLB, COLORWAYS, FRONT_WIDTH } from './glasses.js';
import { createStudio } from './studio.js';

const CONFIG = {
  // Modello Blender esportato (vedi models/convert-blend.py). null = modello di riserva in codice
  modelUrl: 'models/averau.glb',
  // studio fotografico renderizzato in Blender (Cycles): luce e riflessi delle softbox
  studioUrl: 'models/studio.hdr',
  defaultColorway: 'avana',
};
// direzione della softbox principale nello studio (in alto a sinistra, davanti):
// la luce che proietta le ombre arriva da qui, così ombre e riflessi coincidono
const KEY_DIR = new THREE.Vector3(-0.75, 0.65, 0.75).normalize();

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
  $('.menu-label', menuBtn).textContent = open ? 'Chiudi' : 'Menu';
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

// video: pausa e riproduzione (i video che partono da soli devono potersi fermare)
const video = $('#living-video');
const videoBtn = $('#video-toggle');
if (reduceMotion) { video.removeAttribute('autoplay'); video.pause(); }
function syncVideoBtn() {
  const paused = video.paused;
  videoBtn.classList.toggle('is-paused', paused);
  videoBtn.setAttribute('aria-label', paused ? 'Riproduci il video' : 'Metti in pausa il video');
}
videoBtn.addEventListener('click', () => { if (video.paused) video.play(); else video.pause(); });
video.addEventListener('play', syncVideoBtn);
video.addEventListener('pause', syncVideoBtn);
syncVideoBtn();

// carosello collezione
const carousel = $('#carousel');
const cards = $$('.card', carousel);
const dots = $('#dots');
const colorName = $('#color-name');
cards.forEach((card) => {
  const cw = COLORWAYS[card.dataset.colorway];
  if (cw) card.style.setProperty('--swatch', cw.swatch);
  const sw = document.createElement('button');
  sw.type = 'button';
  sw.className = 'swatch';
  sw.style.setProperty('--swatch', cw ? cw.swatch : '#888');
  sw.setAttribute('aria-label', cw ? cw.label : card.dataset.colorway);
  sw.setAttribute('aria-pressed', 'false');
  sw.addEventListener('click', () => card.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', inline: 'center', block: 'nearest' }));
  dots.appendChild(sw);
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
    dots.children[i].setAttribute('aria-pressed', String(on));
  });
  const name = card.dataset.colorway;
  colorName.textContent = COLORWAYS[name]?.label || name;
  if (name !== activeColorway) { activeColorway = name; onColorway(name); }
}
setActiveCard(cards[0]);
const cardObserver = new IntersectionObserver((entries) => {
  const best = entries.filter((e) => e.isIntersecting && e.intersectionRatio > 0.6)
    .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
  if (best) setActiveCard(best.target);
}, { root: carousel, threshold: [0.6, 0.85, 1] });
cards.forEach((c) => cardObserver.observe(c));

/* ================= Anteprima 3: schemi delle pagine Apple ================= */

// barra: sezione corrente (nome su mobile, link evidenziato su desktop)
{
  const NAMES = { 'in-breve': 'In breve', vision: 'Vision', artigianato: 'Artigianato', dettagli: 'Dettagli', collezione: 'Collezione', valori: 'Perché Averau', domande: 'Domande', contatti: 'Contatti' };
  const label = $('#bar-section');
  const links = $$('.bar-links a');
  const seen = new Map();
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => seen.set(e.target.id, e.isIntersecting));
    const cur = Object.keys(NAMES).filter((id) => seen.get(id)).pop();
    label.textContent = cur ? NAMES[cur] : '';
    label.classList.toggle('is-on', !!cur);
    links.forEach((a) => a.classList.toggle('is-current', a.dataset.sec === cur));
  }, { rootMargin: '-45% 0px -50% 0px' });
  Object.keys(NAMES).forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
}

// "In breve": galleria che avanza da sola, con pallini-avanzamento e pausa
{
  const track = $('#hl-track');
  const cardsHL = $$('.hl-card', track);
  const dotsHL = $('#hl-dots');
  const play = $('#hl-play');
  const DUR = 5000;
  let idx = 0, playing = !reduceMotion, visible = false, t0 = 0, raf = 0, userAt = 0;
  const btns = cardsHL.map((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hl-dot';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-label', `Punto ${i + 1} di ${cardsHL.length}`);
    b.appendChild(document.createElement('span'));
    b.addEventListener('click', () => { go(i, true); });
    dotsHL.appendChild(b);
    return b;
  });
  function mark(i) {
    idx = i;
    btns.forEach((b, j) => { b.setAttribute('aria-selected', String(j === i)); if (j !== i) b.style.setProperty('--prog', 0); });
  }
  function go(i, user) {
    const c = cardsHL[(i + cardsHL.length) % cardsHL.length];
    track.scrollTo({ left: c.offsetLeft - track.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft), behavior: reduceMotion ? 'auto' : 'smooth' });
    mark(cardsHL.indexOf(c));
    t0 = performance.now();
    if (user) userAt = t0;
  }
  function syncPlay() {
    play.classList.toggle('is-paused', !playing);
    play.setAttribute('aria-label', playing ? 'Metti in pausa' : 'Riproduci');
  }
  play.addEventListener('click', () => { playing = !playing; t0 = performance.now(); syncPlay(); });
  function tick(n) {
    raf = requestAnimationFrame(tick);
    if (!playing || !visible) return;
    const p = clamp((n - t0) / DUR);
    btns[idx].style.setProperty('--prog', p);
    if (p >= 1) go(idx + 1);
  }
  // scorrendo a mano la galleria, il pallino segue
  let sr = 0;
  track.addEventListener('scroll', () => {
    cancelAnimationFrame(sr);
    sr = requestAnimationFrame(() => {
      const x = track.scrollLeft;
      let best = 0;
      cardsHL.forEach((c, i) => { if (Math.abs(c.offsetLeft - track.offsetLeft - x) < Math.abs(cardsHL[best].offsetLeft - track.offsetLeft - x)) best = i; });
      if (best !== idx) { mark(best); t0 = performance.now(); }
    });
  }, { passive: true });
  track.addEventListener('pointerdown', () => { t0 = performance.now(); });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) t0 = performance.now(); }, { threshold: 0.5 }).observe(track);
  mark(0);
  syncPlay();
  raf = requestAnimationFrame(tick);
}

// testo che si accende parola per parola scorrendo
const reveals = $$('.reveal').map((el) => {
  const words = el.textContent.trim().split(/\s+/);
  el.textContent = '';
  const spans = words.map((w, i) => {
    const s = document.createElement('span');
    s.className = 'w';
    s.textContent = w;
    el.append(s);
    if (i < words.length - 1) el.append(' ');
    return s;
  });
  if (reduceMotion) spans.forEach((s) => s.classList.add('on'));
  return { el, spans, n: 0 };
});
function updateReveals() {
  if (reduceMotion) return;
  const vh = innerHeight;
  for (const r of reveals) {
    const b = r.el.getBoundingClientRect();
    if (b.bottom < -vh || b.top > vh * 2) continue;
    const p = clamp((vh * 0.88 - b.top) / (b.height + vh * 0.3));
    const n = Math.round(p * r.spans.length);
    if (n === r.n) continue;
    r.spans.forEach((s, i) => s.classList.toggle('on', i < n));
    r.n = n;
  }
}

// numeri grandi che contano fino al valore
$$('.count').forEach((el) => {
  const to = +el.dataset.to;
  if (reduceMotion) return;
  el.textContent = '0';
  new IntersectionObserver(([e], io) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const t0 = performance.now(), dur = 1400;
    const step = (n) => {
      const k = clamp((n - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, { threshold: 0.6 }).observe(el);
});

// "Guardali da vicino": scelta della parte
{
  const tabs = $$('.closer-tabs [data-part]');
  const text = $('#closer-text');
  tabs.forEach((b) => b.addEventListener('click', () => {
    const part = CLOSER[b.dataset.part];
    // su schermo largo lo spazio è più grande: ingrandimenti più contenuti
    const pose = { ...part.pose };
    if (matchMedia('(min-width: 900px)').matches && pose.zoom > 1) {
      const z = 1 + (pose.zoom - 1) * 0.55, f = z / pose.zoom;
      pose.zoom = z; pose.offX = (pose.offX || 0) * f; pose.offY = (pose.offY || 0) * f;
    }
    Object.assign(closerP, poseOf(pose));
    text.innerHTML = part.text;
    tabs.forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  }));
}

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

// posa dell'occhiale: rotazioni, esploso, aste chiuse, disegno a linee, lenti, oscillazione, zoom
// offX / offY spostano l'occhiale nel suo spazio (in frazioni della larghezza dello spazio)
const poseOf = (o) => ({ rotX: 0, rotY: 0, rotZ: 0, explode: 0, fold: 0, draw: 0, lens: 1, sway: 0, zoom: 1, offX: 0, offY: 0, ...o });

// "Guardali da vicino": la posa cambia quando scegli una parte (l'occhiale ci arriva da solo, smorzato)
const CLOSER = {
  frontale: { pose: { rotX: 0.04, rotY: 0, zoom: 1.0 }, text: '<strong>Il frontale.</strong> Ricavato da una lastra di acetato e sagomato a mano, un pezzo alla volta.' },
  cerniere: { pose: { rotX: 0.18, rotY: -1.0, zoom: 2.2, offX: -0.58, offY: -0.02 }, text: '<strong>Le cerniere.</strong> Prodotte da un\'azienda specializzata del Cadore e montate a mano, con i rivetti in vista.' },
  aste: { pose: { rotX: 0.06, rotY: -1.5, zoom: 1.1, offX: -0.52 }, text: '<strong>Le aste.</strong> In acetato, con un\'anima metallica all\'interno che le rende robuste e regolabili.' },
  naselli: { pose: { rotX: -0.42, rotY: 0.3, zoom: 2.0, offX: -0.04, offY: 0.06 }, text: '<strong>I naselli.</strong> Ricavati nello stesso acetato del frontale, per un appoggio morbido sul naso.' },
  lenti: { pose: { rotX: 0.12, rotY: 0.32, zoom: 1.7, offX: 0.4, offY: 0.0 }, text: '<strong>Le lenti.</strong> Prodotte da un\'azienda specializzata del Cadore, nelle tinte di ogni colore.' },
};
const closerP = poseOf(CLOSER.frontale.pose);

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
    closer: slot('#slot-closer'),
  };

  const visionTop = top($('#vision'));
  const storyTop = top($('#timeline'));
  const living = $('#living');
  const livingTop = top(living);
  const livingBottom = livingTop + living.offsetHeight;
  const collectionTop = top($('#collezione'));
  const closerTop = top($('#dettagli'));
  const valuesTop = top($('#valori'));
  const visitTop = top($('#contatti'));

  const P = poseOf;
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
    { at: closerTop, slot: 'closer', p: closerP },
    { at: collectionTop - vh * 0.45, slot: 'closer', p: closerP },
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
    { at: closerTop - vh * 0.55, c: 'genziana' },
    { at: closerTop - vh * 0.2, c: 'notte' },
    { at: valuesTop - vh * 0.6, c: 'notte' },
    { at: valuesTop - vh * 0.25, c: 'dolomia' },
    { at: visitTop - vh * 0.6, c: 'dolomia' },
    { at: visitTop - vh * 0.25, c: 'notte' },
  ];

  L = {
    vh, slots, anchors, bgAnchors, trackTop, trackEnd,
    docH: document.documentElement.scrollHeight,
  };
  buildSnaps();
}

/* ================= Scorrimento a tappe =================
   Ogni swipe (o scatto della rotella) porta alla tappa successiva, invece di scorrere libero.
   Tappe: l'inizio di ogni blocco, le 5 fasi dell'artigianato, il video centrato, la fine pagina.
   Dove il testo è più lungo di uno schermo si aggiungono tappe intermedie, così non si salta nulla.
   Durante lo swipe la pagina segue il dito; al rilascio va alla tappa successiva (o precedente)
   con un'animazione morbida. Rotella, trackpad e tastiera fanno lo stesso, un passo per gesto. */
let snapPts = [0];

function buildSnaps() {
  const sy = scrollY, vh = L.vh;
  const maxS = L.docH - vh;
  const barOff = $('#bar .bar-pill').getBoundingClientRect().bottom + 14;
  const top = (el) => el.getBoundingClientRect().top + sy;
  const pts = [0];
  const at = (sel, off = barOff) => { const el = $(sel); if (el) pts.push(top(el) - off); };
  at('#in-breve');
  at('#vision .vision-intro');
  at('#vision .vision-text h2');
  $$('#vision .vision-cards .tile').forEach((t) => pts.push(top(t) - barOff));
  at('#numeri');
  at('#timeline');
  const living = $('#living');
  pts.push(top(living) - (vh - living.offsetHeight) / 2);
  at('#artigianato .artisan-intro', 0);
  at('#artigianato .artisan-intro h2');
  for (let k = 0; k < 5; k++) pts.push(L.trackTop + ((L.trackEnd - L.trackTop) * k) / 4);
  at('#dettagli', 0);
  at('#collezione', 0);
  at('#collezione .picker');
  at('#valori');
  at('#domande');
  at('#contatti', 0);
  pts.push(maxS);

  // ordina, tiene dentro la pagina, unisce le tappe troppo vicine
  const sorted = pts.map((p) => clamp(Math.round(p), 0, maxS)).sort((a, b) => a - b);
  const merged = [];
  for (const p of sorted) if (!merged.length || p - merged[merged.length - 1] > vh * 0.3) merged.push(p);
  // riempie i tratti più lunghi di uno schermo
  const out = [];
  merged.forEach((p, i) => {
    out.push(p);
    const next = merged[i + 1];
    if (next === undefined) return;
    const gap = next - p;
    const n = Math.ceil(gap / (vh * 1.1)) - 1;
    for (let j = 1; j <= n; j++) out.push(Math.round(p + (gap * j) / (n + 1)));
  });

  snapPts = out;
}

const snap = (() => {
  let anim = 0, animating = false, cooldownUntil = 0, lastWheel = 0, wheelAcc = 0;
  const now = () => performance.now();
  const maxScroll = () => document.documentElement.scrollHeight - innerHeight;
  const nearest = (y) => snapPts.reduce((b, p) => (Math.abs(p - y) < Math.abs(b - y) ? p : b), snapPts[0]);
  const next = (y) => snapPts.find((p) => p > y + 2) ?? snapPts[snapPts.length - 1];
  const prev = (y) => [...snapPts].reverse().find((p) => p < y - 2) ?? 0;
  const blocked = () => document.body.classList.contains('menu-open');

  function stop() { cancelAnimationFrame(anim); animating = false; }
  function go(target) {
    stop();
    target = clamp(target, 0, maxScroll());
    const from = scrollY, dist = target - from;
    if (Math.abs(dist) < 1) return;
    if (reduceMotion) { scrollTo({ top: target, behavior: 'instant' }); return; }
    const dur = clamp(420 + (Math.abs(dist) / innerHeight) * 260, 420, 820);
    const t0 = now();
    animating = true;
    const stepFn = () => {
      const k = clamp((now() - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3); // ease-out
      scrollTo({ top: from + dist * e, behavior: 'instant' });
      if (k < 1) anim = requestAnimationFrame(stepFn);
      else { animating = false; cooldownUntil = now() + 650; }
    };
    anim = requestAnimationFrame(stepFn);
  }
  const step = (dir) => go(dir > 0 ? next(scrollY) : prev(scrollY));

  // --- tocco: la pagina segue il dito, poi va alla tappa
  let t = null;
  addEventListener('touchstart', (e) => {
    if (blocked() || e.touches.length > 1) { t = null; return; }
    stop();
    const p = e.touches[0];
    t = { x: p.clientX, y: p.clientY, s: scrollY, t: now(), dir: null, last: p.clientY, lastT: now(), v: 0 };
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!t || e.touches.length > 1) return;
    const p = e.touches[0];
    const dx = p.clientX - t.x, dy = p.clientY - t.y;
    if (!t.dir) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      // swipe orizzontale (carosello, linea del tempo): lo lascia al browser
      t.dir = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
    }
    if (t.dir !== 'y') return;
    e.preventDefault();
    const tn = now();
    t.v = (p.clientY - t.last) / Math.max(1, tn - t.lastT);
    t.last = p.clientY; t.lastT = tn;
    scrollTo({ top: clamp(t.s - dy, 0, maxScroll()), behavior: 'instant' });
  }, { passive: false });
  addEventListener('touchend', () => {
    if (!t || t.dir !== 'y') { t = null; return; }
    const dy = t.last - t.y, v = t.v, s = t.s;
    t = null;
    if (dy < -40 || v < -0.4) go(next(s));
    else if (dy > 40 || v > 0.4) go(prev(s));
    else go(nearest(scrollY));
  });
  addEventListener('touchcancel', () => { if (t && t.dir === 'y') go(nearest(scrollY)); t = null; });

  // --- rotella e trackpad: un passo per gesto (l'inerzia del trackpad non conta come nuovo gesto)
  addEventListener('wheel', (e) => {
    if (blocked() || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (e.target.closest?.('.menu')) return;
    e.preventDefault();
    const tn = now(), quiet = tn - lastWheel;
    lastWheel = tn;
    if (animating) return;
    if (tn < cooldownUntil && quiet < 160) return;
    if (quiet > 300) wheelAcc = 0;
    wheelAcc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    if (Math.abs(wheelAcc) > 24) { step(Math.sign(wheelAcc)); wheelAcc = 0; }
  }, { passive: false });

  // --- tastiera
  addEventListener('keydown', (e) => {
    if (blocked() || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const k = e.key;
    let dir = 0;
    if (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) dir = 1;
    else if (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey)) dir = -1;
    else if (k === 'Home') { e.preventDefault(); go(0); return; }
    else if (k === 'End') { e.preventDefault(); go(maxScroll()); return; }
    if (!dir) return;
    e.preventDefault();
    step(dir);
  });

  // dopo un salto con i link del menu o trascinando la barra di scorrimento, si allinea alla tappa più vicina
  let idle = 0;
  addEventListener('scroll', () => {
    if (animating || t) return;
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (animating || t || blocked()) return;
      const n = nearest(scrollY);
      if (Math.abs(n - scrollY) > 2) go(n);
    }, 220);
  }, { passive: true });

  return { go, step };
})();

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
  updateReveals();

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

/* Studio fotografico: HDR renderizzato in Blender (Cycles) con softbox vere.
   Una sola richiesta: la stessa immagine illumina la scena e le schede della collezione. */
var studioPromise; // var: usata da init3D, che parte prima di questa riga
function loadStudio() {
  studioPromise ||= new THREE.HDRLoader().loadAsync(CONFIG.studioUrl).then((t) => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    return t;
  }).catch((e) => { console.warn('Studio HDR non disponibile, uso lo studio di riserva', e); return null; });
  return studioPromise;
}

async function setupLighting(r, scene) {
  r.outputColorSpace = THREE.SRGBColorSpace;
  // tone mapping neutro (Khronos PBR Neutral): conserva i colori reali dell'acetato
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.0;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;

  const pmrem = new THREE.PMREMGenerator(r);
  const hdr = await loadStudio();
  scene.environment = hdr ? pmrem.fromEquirectangular(hdr).texture : pmrem.fromScene(createStudio(THREE), 0.05).texture;
  scene.environmentIntensity = hdr ? 1.0 : 1.4;
  pmrem.dispose();

  // la luce diretta della softbox principale: dà le ombre proprie (aste sul frontale, cerniere)
  const key = new THREE.DirectionalLight('#fff6ec', hdr ? 0.9 : 1.2);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 30;
  scene.add(key, key.target);
  return key;
}

// tiene luce e ombra centrate sull'occhiale, ovunque si trovi
function aimKey(key, object, size) {
  key.target.position.copy(object.position);
  key.position.copy(object.position).addScaledVector(KEY_DIR, 8);
  const half = Math.max(0.3, size * 0.75);
  const cam = key.shadow.camera;
  if (Math.abs(cam.right - half) > half * 0.05) {
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.updateProjectionMatrix();
  }
}

async function init3D() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 6);

  const [key, glasses] = await Promise.all([setupLighting(renderer, scene), makeGlasses()]);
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
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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
    const unit = (cur.w / W) * viewW; // larghezza dello spazio, in unità della scena
    o.position.set(
      (cur.x / W - 0.5) * viewW + cur.offX * unit,
      (0.5 - cur.y / H) * viewH + cur.offY * unit + sway * Math.sin(t * 0.9) * 0.025,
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
    aimKey(key, o, o.scale.x * FRONT_WIDTH * (1 + 0.6 * clamp(cur.explode)));
    key.castShadow = cur.draw < 0.5;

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
  const scene = new THREE.Scene();
  const key = await setupLighting(r, scene);
  const camera = new THREE.PerspectiveCamera(26, w / h, 0.1, 50);
  camera.position.set(0, 0.25, 6);
  camera.lookAt(0, 0, 0);
  const g = await makeGlasses();
  await g.ready;
  g.object.rotation.set(0.14, 0.5, 0);
  g.object.position.set(-0.12, -0.06, 0);
  g.object.scale.setScalar(2.0);
  scene.add(g.object);
  g.object.updateMatrixWorld(true);
  aimKey(key, g.object, 2.0 * FRONT_WIDTH);
  for (const [name, img] of imgs) {
    g.setColorway(name);
    r.render(scene, camera);
    img.src = r.domElement.toDataURL('image/png');
  }

  // immagini della galleria "In breve": inquadrature diverse dello stesso modello
  const shots = $$('.hl-card[data-shot]').map((c) => [c.dataset.shot, $('img[data-shot-img]', c)]).filter(([, i]) => i && !i.src);
  if (shots.length) {
    const wide = matchMedia('(min-width: 900px)').matches;
    const W2 = wide ? 1600 : 900, H2 = wide ? 900 : 1125;
    r.setSize(W2, H2, false);
    camera.aspect = W2 / H2;
    camera.position.set(0, 0.15, 6);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    const k = wide ? 1.7 : 1;          // scala in orizzontale
    const y0 = wide ? -0.22 : -0.42;    // l'occhiale sta sotto il testo
    g.setColorway('avana');
    const extra = [];
    const place = (obj, [x, y, z], [rx, ry, rz], s) => { obj.position.set(x, y, z); obj.rotation.set(rx, ry, rz); obj.scale.setScalar(s); };
    const SHOT = {
      hinge: () => { g.setState({}); place(g.object, [-0.62 * k, y0 + 0.1, 0], [0.2, -0.95, 0.05], 2.2 * (wide ? 1.35 : 1)); },
      exploded: () => { g.setState({ explode: 1 }); place(g.object, [0, y0 + 0.05, 0], [0.55, 0.35, 0], wide ? 1.75 : 1.05); },
      front: () => { g.setState({}); place(g.object, [0, y0, 0], [0.02, 0, 0], wide ? 2.3 : 1.45); },
      lineup: async () => {
        g.setState({});
        while (extra.length < 4) { const e = await makeGlasses(); await e.ready; scene.add(e.object); extra.push(e); }
        const all = [g, ...extra];
        ['avana', 'pece', 'ocra', 'aria', 'marne'].forEach((cw, i) => {
          all[i].setColorway(cw);
          if (wide) place(all[i].object, [(i - 2) * 0.95, y0 - 0.05 + (i % 2) * 0.1, -Math.abs(i - 2) * 0.3], [0.12, 0.42, 0], 0.62);
          else place(all[i].object, [((i % 2) - 0.5) * 0.35, 0.2 - i * 0.36, -i * 0.15], [0.15, 0.4, 0], 0.6);
        });
      },
    };
    for (const [name, img] of shots) {
      extra.forEach((e) => { e.object.visible = name === 'lineup'; });
      await SHOT[name]?.();
      scene.updateMatrixWorld(true);
      aimKey(key, g.object, 3.2 * FRONT_WIDTH);
      key.target.position.set(0, y0, 0);
      r.render(scene, camera);
      img.src = r.domElement.toDataURL('image/webp', 0.9);
    }
  }
  r.dispose();
  r.forceContextLoss?.();
}
