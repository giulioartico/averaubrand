/* Averau — prova virtuale: interfaccia (introduzione, prova, foto) */
import { createTryOn, COLORWAYS, MODELS } from './tryon.js';

const $ = (s) => document.querySelector(s);
const intro = $('#intro'), stage = $('#stage'), sheet = $('#sheet');
const statusEl = $('#status'), statusText = $('#status-text'), ring = $('#ring');
const chip = $('#size-chip'), errorEl = $('#error'), closeBtn = $('#close');

let tryon = null, enginePromise = null;

/* ---------- modello e colore iniziali: ?modello=aviator&colore=enrosadira (utile dai link della collezione) ---------- */
const params = new URLSearchParams(location.search);
let colorway = params.get('colore');
if (!COLORWAYS[colorway]) colorway = 'avana';
let model = params.get('modello');
if (model === 'classico') model = 'wandering'; // vecchi link
if (!MODELS[model]) model = 'wandering';

/* ---------- selettore del modello ---------- */
const modelsEl = $('#models');
for (const [key, m] of Object.entries(MODELS)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = m.label;
  b.dataset.model = key;
  b.addEventListener('click', () => pickModel(key));
  modelsEl.append(b);
}
async function pickModel(key) {
  model = key;
  modelsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.model === key)));
  if (!tryon) return;
  await tryon.setModel(key);
  showWidth(tryon.frameWidthMM);
}
const showWidth = (mm) => document.querySelectorAll('[data-width]').forEach((el) => { el.textContent = mm; });
pickModel(model);

/* ---------- selettore colore a pallini, come nella collezione ---------- */
const dots = $('#dots');
for (const [key, cw] of Object.entries(COLORWAYS)) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.style.setProperty('--swatch', cw.swatch);
  b.setAttribute('aria-label', cw.label);
  b.dataset.cw = key;
  b.addEventListener('click', () => pick(key));
  dots.append(b);
}
function pick(key) {
  colorway = key;
  $('#cw-name').textContent = COLORWAYS[key].label;
  dots.querySelectorAll('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cw === key)));
  tryon?.setColorway(key);
}
pick(colorway);

/* ---------- stato mostrato in alto ---------- */
let hideTimer = 0;
function status(kind, progress = 0) {
  clearTimeout(hideTimer);
  statusEl.classList.toggle('is-busy', kind === 'loading');
  statusEl.classList.toggle('is-hidden', kind === 'tracking');
  ring.style.strokeDashoffset = String(1 - progress);
  if (kind === 'loading') statusText.textContent = 'Preparo la prova…';
  if (kind === 'noface') { statusText.textContent = 'Inquadra il viso'; chip.classList.remove('is-on'); }
  if (kind === 'calibrating') { statusText.textContent = 'Guarda dritto nella fotocamera'; chip.classList.remove('is-on'); }
  if (kind === 'tracking') chip.classList.add('is-on');
  if (kind === 'note') { statusText.textContent = progress; ring.style.strokeDashoffset = '0'; hideTimer = setTimeout(() => statusEl.classList.add('is-hidden'), 4000); }
}

/* ---------- motore (creato al primo uso) ---------- */
function engine() {
  enginePromise ||= createTryOn({
    canvas: $('#view'), model, colorway,
    onStatus: status,
    onCalibrated: ({ measured }) => {
      if (!measured) status('note', 'Misura media: guarda dritto per quella del tuo viso');
    },
  }).then((t) => {
    tryon = t;
    window.averauTryOn = t; // per il debug dalla console
    t.setColorway(colorway);
    return t.setModel(model).then(() => { showWidth(t.frameWidthMM); return t; });
  });
  return enginePromise;
}

function showStage() {
  errorEl.hidden = true;
  intro.hidden = true; stage.hidden = false; closeBtn.hidden = false;
  document.body.classList.replace('is-intro', 'is-live');
  chip.classList.remove('is-on');
  status('loading');
}
function showIntro(message) {
  tryon?.stop();
  stage.hidden = true; sheet.hidden = true; intro.hidden = false; closeBtn.hidden = true;
  document.body.classList.replace('is-live', 'is-intro');
  errorEl.hidden = !message;
  if (message) errorEl.textContent = message;
}

const MESSAGES = {
  NotAllowedError: 'Non ho il permesso di usare la fotocamera. Puoi consentirlo dalle impostazioni del browser, oppure usare una foto.',
  NotFoundError: 'Non trovo una fotocamera su questo dispositivo. Puoi usare una foto.',
  NotReadableError: 'La fotocamera è occupata da un\'altra app. Chiudila e riprova, oppure usa una foto.',
  nocamera: 'Questo browser non permette di usare la fotocamera. Puoi usare una foto.',
  noface: 'Non trovo un viso nella foto. Prova con un primo piano frontale, ben illuminato.',
  badimage: 'Non riesco ad aprire questa immagine. Prova con una foto in JPG o PNG.',
};
const explain = (e) => MESSAGES[e?.code] || MESSAGES[e?.name] || 'La prova non è riuscita a partire su questo browser. Prova con Safari o Chrome aggiornati.';

$('#start').addEventListener('click', async () => {
  showStage();
  try {
    const t = await engine();
    await t.startCamera();
  } catch (e) {
    console.error(e);
    showIntro(explain(e));
  }
});

$('#photo').addEventListener('change', async (ev) => {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  showStage();
  try {
    const t = await engine();
    await t.usePhoto(file);
  } catch (e) {
    console.error(e);
    showIntro(explain(e));
  }
});

closeBtn.addEventListener('click', () => showIntro());

/* ---------- foto ricordo ---------- */
// logo color Dolomia da mettere in basso nella foto
const logo = new Image();
fetch('images/averau-logo.svg').then((r) => r.text()).then((svg) => {
  logo.src = URL.createObjectURL(new Blob([svg.replace(/currentColor/g, '#e9e4d9')], { type: 'image/svg+xml' }));
}).catch(() => {});

let shotUrl = '', shotFile = null;
$('#shutter').addEventListener('click', async () => {
  if (!tryon) return;
  const blob = await tryon.snapshot({ logo });
  if (!blob) return;
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = URL.createObjectURL(blob);
  shotFile = new File([blob], `averau-${model}-${colorway}.jpg`, { type: 'image/jpeg' });
  $('#shot').src = shotUrl;
  $('#save').href = shotUrl;
  $('#save').download = shotFile.name;
  $('#share').hidden = !(navigator.canShare && navigator.canShare({ files: [shotFile] }));
  sheet.hidden = false;
});
$('#share').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [shotFile], title: 'Averau', text: `Averau ${MODELS[model].label} ${COLORWAYS[colorway].label} — provali anche tu: https://averaubrand.com/prova` });
  } catch { /* annullato */ }
});
$('#again').addEventListener('click', () => { sheet.hidden = true; });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) sheet.hidden = true; });

// la fotocamera si spegne se si lascia la pagina (iOS la blocca comunque)
addEventListener('pagehide', () => tryon?.stop());
addEventListener('pageshow', (e) => { if (e.persisted && !stage.hidden) showIntro(); });
