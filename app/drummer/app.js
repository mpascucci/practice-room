// Drummer — plays one measure after the other, each with its accents placed at random: `total` beats, of which
// `active` are accented; the others ("up" beats) are normal or silent. Same Web Audio lookahead scheduler,
// Worker-driven timer and rAF-synced lights as the metronome.

const MIN_BEATS = 1, MAX_BEATS = 24;
const MIN_BPM = 20, MAX_BPM = 300;
const LOOKAHEAD = 0.12;      // seconds of audio scheduled ahead
const TICK_MS = 25;          // scheduler wake-up interval
const TAP_RESET_MS = 2000;   // a pause longer than this starts a new tap series
const TAP_MAX = 9;           // taps kept for the running average (8 intervals)
const STORAGE_KEY = 'drummer:v1';

const $ = (id) => document.getElementById(id);
const beatsEl = $('beats');
const cellsEl = $('cells');
const nextBeatsEl = $('nextBeats');
const nextCellsEl = $('nextCells');
const playBtn = $('play');
const totalInput = $('total');
const activeInput = $('active');
const upForm = $('upForm');
const tempoInput = $('tempo');
const tempoRange = $('tempoRange');
const tapBtn = $('tap');
const tapInfo = $('tapInfo');
const multSelect = $('tempoMult');
const tempoEff = $('tempoEff');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- State ----------
const state = {
  bpm: 120,
  mult: 1,          // tempo multiplier 1–4; the effective tempo is bpm × mult
  total: 8,         // beats per measure
  active: 3,        // accented beats per measure (0..total)
  up: 'normal',     // the other beats: 'normal' | 'silent'
  mode: 'click',    // 'click' | 'mute' (light only)
  playing: false,
};
const effBpm = () => state.bpm * state.mult;

// A measure: `total` booleans, `active` of them true (accented), at random places (partial Fisher–Yates shuffle).
function randomMeasure() {
  const places = Array.from({ length: state.total }, (_, i) => i);
  const measure = Array(state.total).fill(false);
  for (let k = 0; k < state.active; k++) {
    const j = k + Math.floor(Math.random() * (places.length - k));
    [places[k], places[j]] = [places[j], places[k]];
    measure[places[k]] = true;
  }
  return measure;
}
const kindOf = (accented) => (accented ? 'accent' : state.up);

// ---------- Persistence ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!s) return;
    if (Number.isInteger(s.bpm)) state.bpm = clamp(s.bpm, MIN_BPM, MAX_BPM);
    if (Number.isInteger(s.mult)) state.mult = clamp(s.mult, 1, 4);
    if (Number.isInteger(s.total)) state.total = clamp(s.total, MIN_BEATS, MAX_BEATS);
    if (Number.isInteger(s.active)) state.active = s.active;
    if (['normal', 'silent'].includes(s.up)) state.up = s.up;
    if (['click', 'mute'].includes(s.mode)) state.mode = s.mode;
  } catch { /* storage unavailable — use defaults */ }
  state.active = clamp(state.active, 0, state.total);
}
function save() {
  const { playing, ...settings } = state;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch {}
  report();
}

// ---------- Rendering ----------
let shown = [];       // the measure on screen: the one being played
let shownNext = [];   // the upcoming one, below it
let litEl = null;

function renderRow(row, cells, measure, ariaKey) {
  const n = measure.length;
  row.style.setProperty('--n', n);
  while (cells.children.length > n) cells.lastElementChild.remove();
  while (cells.children.length < n) cells.append(Object.assign(document.createElement('i'), { className: 'disk' }));
  [...cells.children].forEach((el, i) => {
    el.dataset.state = kindOf(measure[i]);
    el.textContent = n > 1 && n <= 16 ? i + 1 : '';
  });
  row.setAttribute('aria-label', t(ariaKey, { n, list: measure.flatMap((a, i) => (a ? [i + 1] : [])).join(' ') || '–' }));
}

function render(current = shown, next = shownNext) {
  shown = current;
  shownNext = next;
  renderRow(beatsEl, cellsEl, shown, 'measureAria');
  renderRow(nextBeatsEl, nextCellsEl, shownNext, 'nextAria');
  if (litEl && !litEl.isConnected) litEl = null;
}

let offTimer = 0;
function setLit(el) {
  clearTimeout(offTimer);
  if (el && el === litEl) {   // same disk again (single beat): retrigger the flash
    el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit');
  } else {
    litEl?.classList.remove('lit');
    litEl = el;
    el?.classList.add('lit');
  }
  // A lone beat would stay lit with no visible change: switch it off for the second half of the beat.
  if (el && shown.length === 1) offTimer = setTimeout(() => el.classList.remove('lit'), 30000 / effBpm());
}

function showEff() {
  tempoEff.textContent = effBpm();
  tempoEff.classList.toggle('multiplied', state.mult !== 1);
  multSelect.classList.toggle('multiplied', state.mult !== 1);
}

function syncInputs() {
  totalInput.value = state.total;
  activeInput.max = state.total;
  activeInput.value = state.active;
  upForm.elements.up.value = state.up;
  tempoInput.value = state.bpm;
  tempoRange.value = state.bpm;
  multSelect.value = state.mult;
  showEff();
  $('modeClick').setAttribute('aria-pressed', state.mode === 'click');
  $('modeMute').setAttribute('aria-pressed', state.mode === 'mute');
}

// ---------- Audio ----------
let ctx = null;          // AudioContext (created on first user gesture)
let out = null;          // output gain (volume set by the home page)
let shellVol = 1;
let worker = null;       // timer worker (not throttled in background tabs like setInterval)
let nextTime = 0;        // audio time of the next beat to schedule
let nextBeat = 0;        // its index in `measure`
let measure = [];        // the measure being scheduled
let upcoming = [];       // the one after it
let queue = [];          // scheduled beats awaiting display: {measure, next, i, t}
let rafId = 0;
let wakeLock = null;

function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = shellVol;
    out.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  if (!worker) {
    const src = `let id=null;onmessage=e=>{if(e.data==='start'){clearInterval(id);id=setInterval(()=>postMessage(0),${TICK_MS});}else{clearInterval(id);id=null;}};`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = scheduler;
  }
}

// The metronome's click: short sine tick.
function click(time, accent) {
  if (state.mode === 'mute') return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(accent ? 1760 : 1100, time);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.6, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + (accent ? 0.08 : 0.05));
  osc.connect(gain).connect(out);
  osc.start(time);
  osc.stop(time + 0.1);
}

function scheduler() {
  if (!state.playing) return;
  const horizon = ctx.currentTime + LOOKAHEAD;
  while (nextTime < horizon) {
    // Past the end: on to the upcoming measure, and a new random one after it.
    if (nextBeat >= measure.length) { measure = upcoming; upcoming = randomMeasure(); nextBeat = 0; }
    const kind = kindOf(measure[nextBeat]);
    if (kind !== 'silent') click(nextTime, kind === 'accent');
    queue.push({ measure, next: upcoming, i: nextBeat, t: nextTime });
    nextTime += 60 / effBpm();
    nextBeat++;
  }
}

function draw() {
  // Compensate for output latency so the light matches what's heard.
  const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  let due = null;
  while (queue.length && queue[0].t <= now) due = queue.shift();
  if (due) {
    if (due.measure !== shown) render(due.measure, due.next);   // the next measure is shown when it is heard, not when scheduled
    setLit(cellsEl.children[due.i]);
  }
  rafId = requestAnimationFrame(draw);
}

// ---------- Transport ----------
function start() {
  ensureAudio();
  state.playing = true;
  // The measures on screen play first, in order.
  measure = shown;
  upcoming = shownNext;
  nextBeat = 0;
  queue = [];
  nextTime = ctx.currentTime + 0.06;
  scheduler();
  worker.postMessage('start');
  rafId = requestAnimationFrame(draw);
  playBtn.setAttribute('aria-pressed', 'true');
  playBtn.setAttribute('aria-label', t('stop'));
  requestWakeLock();
  report();
  checkBlocked();
}

function stop() {
  state.playing = false;
  worker?.postMessage('stop');
  cancelAnimationFrame(rafId);
  queue = [];
  setLit(null);
  playBtn.setAttribute('aria-pressed', 'false');
  playBtn.setAttribute('aria-label', t('play'));
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  report();
}

const toggle = () => (state.playing ? stop() : start());

// Keep the screen on while playing (Screen Wake Lock API).
async function requestWakeLock() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.playing) requestWakeLock();
});

// ---------- Setters ----------
// Stopped, a change of the beat counts draws both measures anew; playing, only the upcoming one: the measure being
// played goes on.
function setCounts(total, active) {
  total = clamp(Math.round(total), MIN_BEATS, MAX_BEATS);
  active = clamp(Math.round(active), 0, total);
  if (!Number.isFinite(total) || !Number.isFinite(active)) return;
  if (total === state.total && active === state.active) return;
  state.total = total;
  state.active = active;
  activeInput.max = total;
  if (state.playing) {
    const old = upcoming;
    upcoming = randomMeasure();
    for (const q of queue) if (q.next === old) q.next = upcoming;
    // Already scheduling the measure after the one on screen (lookahead): the one shown below stays.
    render(shown, measure === shown ? upcoming : shownNext);
  } else render(randomMeasure(), randomMeasure());
  save();
}
const setTotal = (n) => setCounts(n, state.active);
const setActive = (n) => setCounts(state.total, n);

function setTempo(bpm) {
  bpm = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
  if (!Number.isFinite(bpm)) return;
  state.bpm = bpm;
  tempoRange.value = bpm;
  showEff();
  save();
}

function setMult(m) {
  state.mult = clamp(Math.round(m), 1, 4);
  multSelect.value = state.mult;
  showEff();
  save();
}
multSelect.addEventListener('change', () => setMult(Number(multSelect.value)));

upForm.addEventListener('change', () => {
  state.up = upForm.elements.up.value;
  render();
  save();
});

for (const [id, mode] of [['modeClick', 'click'], ['modeMute', 'mute']]) {
  $(id).addEventListener('click', () => { state.mode = mode; syncInputs(); save(); });
}

// ---------- Tap tempo ----------
let taps = [];
let tapResetTimer = 0;
let tapFlashTimer = 0;

function tap() {
  const now = performance.now();
  if (taps.length && now - taps.at(-1) > TAP_RESET_MS) taps = [];
  taps.push(now);
  if (taps.length > TAP_MAX) taps.shift();

  if (taps.length >= 2) {
    setMult(1);
    setTempo(60000 / ((taps.at(-1) - taps[0]) / (taps.length - 1)));
    syncInputs();
  }
  tapInfo.textContent = t('tapAgain');

  tapBtn.classList.add('hit');
  clearTimeout(tapFlashTimer);
  tapFlashTimer = setTimeout(() => tapBtn.classList.remove('hit'), 90);

  clearTimeout(tapResetTimer);
  tapResetTimer = setTimeout(() => { taps = []; tapInfo.textContent = ''; }, TAP_RESET_MS);
}

// pointerdown (not click) so the timestamp is taken at the moment of the tap.
tapBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(); });
tapBtn.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); tap(); }
});

// ---------- Events ----------
playBtn.addEventListener('click', toggle);

// Number inputs: apply while typing if valid; normalize on commit.
function bindNumber(input, setter) {
  input.addEventListener('input', () => {
    const v = input.valueAsNumber;
    if (Number.isInteger(v) && v >= +input.min && v <= +input.max) setter(v);
  });
  input.addEventListener('change', () => {
    if (Number.isFinite(input.valueAsNumber)) setter(input.valueAsNumber);
    syncInputs();
  });
}
bindNumber(totalInput, setTotal);
bindNumber(activeInput, setActive);
bindNumber(tempoInput, setTempo);

tempoRange.addEventListener('input', () => {
  setTempo(tempoRange.valueAsNumber);
  tempoInput.value = state.bpm;
});

// Stepper buttons, with press-and-hold auto-repeat.
const stepActions = {
  tempo: (d) => setTempo(state.bpm + d),
  total: (d) => setTotal(state.total + d),
  active: (d) => setActive(state.active + d),
};
document.querySelectorAll('[data-step]').forEach((btn) => {
  let holdTimer = 0;
  const step = () => { stepActions[btn.dataset.step](+btn.dataset.dir); syncInputs(); };
  const release = () => clearTimeout(holdTimer);
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    step();
    const repeat = (delay) => { holdTimer = setTimeout(() => { step(); repeat(Math.max(40, delay * 0.85)); }, delay); };
    repeat(400);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, release));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); step(); } });
});

// Keyboard: Space = play/stop, T = tap, ←/→ = tempo ∓1 (Shift: ∓10), ↑/↓ = beats.
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'radio') return;
  if (e.target instanceof HTMLInputElement && e.key !== ' ' && e.key.toLowerCase() !== 't') return;
  if (e.target instanceof HTMLSelectElement) return;
  if (e.target.type === 'radio' && e.key.toLowerCase() !== 't') return;   // Space and arrows pick the up beats
  const big = e.shiftKey ? 10 : 1;
  switch (e.key) {
    case ' ':
      if (e.target instanceof HTMLButtonElement) return; // buttons handle their own Space
      e.preventDefault(); toggle(); break;
    case 't': case 'T':
      if (!e.repeat) tap(); break;
    case 'ArrowRight': e.preventDefault(); setTempo(state.bpm + big); syncInputs(); break;
    case 'ArrowLeft':  e.preventDefault(); setTempo(state.bpm - big); syncInputs(); break;
    case 'ArrowUp':    e.preventDefault(); setTotal(state.total + 1); syncInputs(); break;
    case 'ArrowDown':  e.preventDefault(); setTotal(state.total - 1); syncInputs(); break;
  }
});

// ---------- Embedding (home page) ----------
// Inside the home page: accept play/stop commands and report status to the parent.
const EMBEDDED = window.parent !== window;
if (EMBEDDED) document.documentElement.classList.add('embedded');

function report() {
  if (!EMBEDDED) return;
  parent.postMessage({ type: 'status', app: 'drummer', playing: state.playing, info: `${effBpm()} BPM · ${state.active}/${state.total}` }, '*');
}

// If the browser refused to start audio (autoplay policy), tell the home page.
function checkBlocked() {
  setTimeout(() => {
    if (EMBEDDED && state.playing && ctx?.state !== 'running') parent.postMessage({ type: 'blocked', app: 'drummer' }, '*');
  }, 400);
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  const a = e.data.action;
  if (a === 'toggle') toggle();
  else if (a === 'stop' && state.playing) stop();
  else if (a === 'ping') report();
  else if (a === 'volume' && Number.isFinite(e.data.value)) {
    shellVol = clamp(e.data.value, 0, 1);
    if (out) out.gain.setTargetAtTime(shellVol, ctx.currentTime, 0.02);
  }
});

// ---------- Touch screens: display-only numbers ----------
// No virtual keyboard: the −/+ buttons, slider and Tap button set the values.
if (matchMedia('(pointer: coarse)').matches) {
  for (const input of [totalInput, activeInput, tempoInput]) {
    input.readOnly = true;
    input.tabIndex = -1;
    input.classList.add('display-only');
  }
}

// ---------- Language ----------
// Static text is switched by i18n.js; re-render what is built here.
I18N.onChange(() => {
  render();
  playBtn.setAttribute('aria-label', t(state.playing ? 'stop' : 'play'));
  if (tapInfo.textContent) tapInfo.textContent = t('tapAgain');
});

// ---------- Init ----------
load();
render(randomMeasure(), randomMeasure());
syncInputs();
report();
