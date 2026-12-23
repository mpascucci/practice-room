// Rhythm practice — plays one measure after the other, each with its accents placed at random: `total` beats, of which
// `active` are accented; the others ("up" beats) are normal or silent. Same Web Audio lookahead scheduler,
// Worker-driven timer and rAF-synced lights as the metronome.
// Two exercises (tabs) share the engine: Random accents (the above) and Precision (measures of one accented beat, every
// beat a target; the LED bar instead of the disks, see flashLed). `ex` is the shown one, `ui` its controls.

const MIN_BEATS = 1, MAX_BEATS = 24;
const MIN_BPM = 5, MAX_BPM = 300;
const PREC_MIN_BPM = 1, PREC_MAX_BPM = 120;   // Precision's tempo (its slider from 0, taken as 1)
const LOOKAHEAD = 0.12;      // seconds of audio scheduled ahead
const TICK_MS = 25;          // scheduler wake-up interval
const TAP_RESET_MS = 2000;   // a pause longer than this starts a new tap series
const TAP_MAX = 9;           // taps kept for the running average (8 intervals)
const STORAGE_KEY = 'rhythm:v1';
const OLD_STORAGE_KEY = 'drummer:v1';   // before the app was renamed: read if there is nothing under STORAGE_KEY yet

const $ = (id) => document.getElementById(id);
const beatsEl = $('beats');
const cellsEl = $('cells');
const nextBeatsEl = $('nextBeats');
const nextCellsEl = $('nextCells');
const totalInput = $('total');
const activeInput = $('active');
const upForm = $('upForm');
const tapBtn = $('tap');
const tapInfo = $('tapInfo');
const multSelect = $('tempoMult');

// The controls of each exercise (the same in both, Precision's ids prefixed "prec"); `ui` = the shown one's.
const controls = (p) => {
  const id = (name) => $(p ? p + name[0].toUpperCase() + name.slice(1) : name);
  return Object.fromEntries(['play', 'tempo', 'tempoRange', 'tempoEff', 'mic', 'micLevel', 'pad', 'tapMeter', 'tapBall', 'calibBtn',
    'modeClick', 'modeMute'].map((k) => [k, id(k)]));
};
const UI = { random: controls(''), precision: controls('prec') };
let ex = 'random';   // the shown exercise: 'random' | 'precision' (showTab)
let ui = UI.random;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- State ----------
const state = {
  bpm: 120,
  mult: 1,          // tempo multiplier 1–4; the effective tempo is bpm × mult
  total: 8,         // beats per measure
  active: 3,        // accented beats per measure (0..total)
  up: 'normal',     // the other beats: 'normal' | 'silent'
  mode: 'click',    // 'click' | 'mute' (light only)
  latency: { mic: null, pad: null },   // s, measured by the calibration (null: not yet), shared by both exercises
  prec: { bpm: 120, mode: 'click', light: true },   // Precision's own: tempo, sound type, the LED bar lit by the clicks
  poly: { bpm: 60, mode: 'click', n1: 3, n2: 2, mute1: false, mute2: false },   // Polyrhythms: tempo of the accents, the two numbers, each voice muted
  playing: false,
};
const effBpm = () => (ex === 'poly' ? state.poly.bpm : ex === 'precision' ? state.prec.bpm : state.bpm * state.mult);
const settings = () => (ex === 'poly' ? state.poly : ex === 'precision' ? state.prec : state);   // the shown exercise's bpm and mode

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
// While calibrating: measures of CALIB_BEATS beats, all accented (marked `calib`: never judged), always at CALIB_BPM
// (whatever the tempo and its multiplier).
const CALIB_BEATS = 4, CALIB_BPM = 90;
function calibMeasure() {
  const measure = Array(CALIB_BEATS).fill(true);
  measure.calib = measure.skip = true;
  return measure;
}
// A game starts with a lead-in: one measure of the current length (Precision: PREC_LEAD clicks), all accented, not
// judged (`skip`), shown with "Get Ready..." over the beats (Precision: "Ready..." over the LED row; see render).
const PREC_LEAD = 4;
function leadMeasure() {
  const measure = Array(ex === 'precision' ? PREC_LEAD : state.total).fill(true);
  measure.lead = measure.skip = true;
  return measure;
}
// Precision: one beat, accented (every beat a target)
const precMeasure = () => [true];
const nextMeasure = () => (calib ? calibMeasure() : ex === 'precision' ? precMeasure() : randomMeasure());

// ---------- Persistence ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY));
    if (!s) return;
    if (Number.isInteger(s.bpm)) state.bpm = clamp(s.bpm, MIN_BPM, MAX_BPM);
    if (Number.isInteger(s.mult)) state.mult = clamp(s.mult, 1, 4);
    if (Number.isInteger(s.total)) state.total = clamp(s.total, MIN_BEATS, MAX_BEATS);
    if (Number.isInteger(s.active)) state.active = s.active;
    if (['normal', 'silent'].includes(s.up)) state.up = s.up;
    if (['click', 'mute'].includes(s.mode)) state.mode = s.mode;
    const p = s.prec ?? {};
    if (Number.isInteger(p.bpm)) state.prec.bpm = clamp(p.bpm, PREC_MIN_BPM, PREC_MAX_BPM);
    if (['click', 'mute'].includes(p.mode)) state.prec.mode = p.mode;
    if (typeof p.light === 'boolean') state.prec.light = p.light;
    const q = s.poly ?? {};
    if (Number.isInteger(q.bpm)) state.poly.bpm = clamp(q.bpm, MIN_BPM, MAX_BPM);
    for (const k of ['n1', 'n2']) if (Number.isInteger(q[k])) state.poly[k] = clamp(q[k], 1, 9);
    for (const k of ['mute1', 'mute2']) if (typeof q[k] === 'boolean') state.poly[k] = q[k];
    for (const k of ['mic', 'pad']) {
      const v = s.latency?.[k];
      if (Number.isFinite(v) && Math.abs(v) <= CALIB_MAX) state.latency[k] = v;
    }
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
  if (current !== shown && ex === 'random') clearHits();   // a new measure on top: its rings start white
  shown = current;
  shownNext = next;
  $('precReady').hidden = !(ex === 'precision' && shown.lead);
  if (!shown.lead) $('precCount').textContent = '';   // the countdown restarts with each lead-in
  if (ex === 'precision') return;   // no disks: the LED bar (flashLed)
  $('readyLabel').hidden = !shown.lead;
  renderRow(beatsEl, cellsEl, shown, 'measureAria');
  renderRow(nextBeatsEl, nextCellsEl, shownNext, 'nextAria');
  if (litEl && !litEl.isConnected) litEl = null;
}

// The judged hits stay as the ring colour of their disk (data-hit) until the top row shows another measure.
function clearHits() {
  for (const el of cellsEl.children) delete el.dataset.hit;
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
  UI.random.tempoEff.textContent = state.bpm * state.mult;
  UI.precision.tempoEff.textContent = state.prec.bpm;
  UI.random.tempoEff.classList.toggle('multiplied', state.mult !== 1);
  $('miniTempo').textContent = `${state.bpm * state.mult} BPM`;   // the collapsed controls' tempo (see setDrawer)
  $('miniTempo').classList.toggle('multiplied', state.mult !== 1);
  multSelect.classList.toggle('multiplied', state.mult !== 1);
}

function syncInputs() {
  totalInput.value = state.total;
  $('totalVal').textContent = state.total;   // the values in the labels (small devices, see style.css)
  $('activeVal').textContent = state.active;
  activeInput.max = state.total;
  activeInput.value = state.active;
  upForm.elements.up.value = state.up;
  multSelect.value = state.mult;
  for (const [u, s] of [[UI.random, state], [UI.precision, state.prec]]) {
    u.tempo.value = u.tempoRange.value = s.bpm;
    u.modeClick.setAttribute('aria-pressed', s.mode === 'click');
    u.modeMute.setAttribute('aria-pressed', s.mode === 'mute');
  }
  showEff();
  precLight.setAttribute('aria-checked', state.prec.light);
  $('polyN1').value = state.poly.n1;
  $('polyN2').value = state.poly.n2;
  $('polyTempo').value = $('polyTempoRange').value = state.poly.bpm;
  for (const n of [1, 2]) $(`polyMute${n}`).setAttribute('aria-pressed', state.poly[`mute${n}`]);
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
let queue = [];          // scheduled beats awaiting display: {measure, next, i, t, accent, hit}
let beats = [];          // the same beats, kept about 1 s after they sound to judge the hits against them
let rafId = 0;
let wakeLock = null;

function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = shellVol;
    out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  if (!worker) {
    const src = `let id=null;onmessage=e=>{if(e.data==='start'){clearInterval(id);id=setInterval(()=>postMessage(0),${TICK_MS});}else{clearInterval(id);id=null;}};`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = scheduler;
  }
}

// The metronome's click: short sine tick.
function click(time, accent, level = 1) {
  if (settings().mode === 'mute') return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(accent ? 1760 : 1100, time);
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(level * (accent ? 0.9 : 0.6), time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + (accent ? 0.08 : 0.05));
  osc.connect(gain).connect(out);
  osc.start(time);
  osc.stop(time + 0.1);
}

function scheduler() {
  if (!state.playing) return;
  if (ex === 'poly') { polySchedule(); return; }
  const horizon = ctx.currentTime + LOOKAHEAD;
  while (nextTime < horizon) {
    // Past the end: on to the upcoming measure, and a new random one after it.
    if (nextBeat >= measure.length) { measure = upcoming; upcoming = nextMeasure(); nextBeat = 0; }
    const kind = kindOf(measure[nextBeat]);
    if (kind !== 'silent') click(nextTime, kind === 'accent');
    const beat = { measure, next: upcoming, i: nextBeat, t: nextTime, accent: measure[nextBeat], hit: null };
    queue.push(beat);
    beats.push(beat);
    // a calibration measure counts from its first beat (not one already under way when the calibration started)
    if (measure.calib && calib && (nextBeat === 0 || calib.beats.at(-1)?.measure === measure)) calib.beats.push(beat);
    nextTime += 60 / (measure.calib ? CALIB_BPM : effBpm());
    nextBeat++;
  }
  while (beats.length && beats[0].t < ctx.currentTime - 1) beats.shift();
}

// Audio time when a beat is heard (as the lights: output latency compensated, the microphone's own delay is not).
const outLatency = () => ctx.outputLatency || ctx.baseLatency || 0;

function draw() {
  // Compensate for output latency so the light matches what's heard.
  const now = ctx.currentTime - outLatency();
  let due = null;
  while (queue.length && queue[0].t <= now) due = queue.shift();
  if (due) {
    if (due.measure !== shown) render(due.measure, due.next);   // the next measure is shown when it is heard, not when scheduled
    if (ex === 'precision') flashLed(due);
    else {
      setLit(cellsEl.children[due.i]);
      if (due.hit) cellsEl.children[due.i].dataset.hit = due.hit;   // judged before it lit (an early hit)
    }
  }
  if (calib) evalCalib();
  else if (mic || padUsed) judgeMissed();
  rafId = requestAnimationFrame(draw);
}

// ---------- Transport ----------
function start() {
  ensureAudio();
  state.playing = true;
  if (ex === 'poly') { polyStart(); return; }
  // The measures on screen play first, in order.
  measure = shown;
  upcoming = shownNext;
  nextBeat = 0;
  queue = [];
  beats = [];
  padUsed = false;
  clearHits();
  nextTime = ctx.currentTime + 0.06;
  scheduler();
  worker.postMessage('start');
  rafId = requestAnimationFrame(draw);
  ui.play.setAttribute('aria-pressed', 'true');
  ui.play.setAttribute('aria-label', t('stop'));
  UI.precision.play.hidden = ex !== 'precision';   // Precision: Stop, shown only while a round plays
  requestWakeLock();
  report();
  checkBlocked();
}

// Playback stops (the game, if any, goes on: see stop).
function halt() {
  state.playing = false;
  worker?.postMessage('stop');
  cancelAnimationFrame(rafId);
  queue = [];
  beats = [];
  setLit(null);
  ledOff();
  polyLight(-1);
  $('polyPlay').setAttribute('aria-pressed', 'false');
  $('polyPlay').setAttribute('aria-label', t('play'));
  ui.play.setAttribute('aria-pressed', 'false');
  ui.play.setAttribute('aria-label', t('play'));
  UI.precision.play.hidden = true;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  report();
}

// Stop: playback and the game end (see endGame).
function stop() {
  halt();
  endGame();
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
  if (state.playing) replaceUpcoming(nextMeasure());
  else render(nextMeasure(), nextMeasure());
  save();
}
// Playing: a new measure after the one being scheduled.
function replaceUpcoming(m) {
  const old = upcoming;
  upcoming = m;
  for (const q of queue) if (q.next === old) q.next = upcoming;
  // Already scheduling the measure after the one on screen (lookahead): the one shown below stays.
  render(shown, measure === shown ? upcoming : shownNext);
}
const setTotal = (n) => setCounts(n, state.active);
const setActive = (n) => setCounts(state.total, n);

function setTempo(bpm) {
  const prec = ex === 'precision';
  bpm = clamp(Math.round(bpm), prec ? PREC_MIN_BPM : MIN_BPM, prec ? PREC_MAX_BPM : MAX_BPM);
  if (!Number.isFinite(bpm)) return;
  settings().bpm = bpm;
  (ex === 'poly' ? $('polyTempoRange') : ui.tempoRange).value = bpm;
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

for (const u of Object.values(UI)) {
  for (const [el, mode] of [[u.modeClick, 'click'], [u.modeMute, 'mute']]) {
    el.addEventListener('click', () => { settings().mode = mode; syncInputs(); save(); });
  }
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
for (const u of Object.values(UI)) u.play.addEventListener('click', toggle);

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
for (const u of Object.values(UI)) {
  bindNumber(u.tempo, setTempo);
  u.tempoRange.addEventListener('input', () => {
    setTempo(u.tempoRange.valueAsNumber);
    u.tempo.value = settings().bpm;
  });
}

// Stepper buttons, with press-and-hold auto-repeat.
const stepActions = {
  tempo: (d) => setTempo(settings().bpm + d),        // −/+ beside the number: fine
  tempoBig: (d) => setTempo(settings().bpm + 5 * d),  // −5/+5 at the ends of the slider
  total: (d) => setTotal(state.total + d),
  active: (d) => setActive(state.active + d),
  polyN1: (d) => setPoly('n1', state.poly.n1 + d),
  polyN2: (d) => setPoly('n2', state.poly.n2 + d),
  polyTempo: (d) => setTempo(state.poly.bpm + d),
  polyTempoBig: (d) => setTempo(state.poly.bpm + 5 * d),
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

// Keyboard: Space = a tap on the pad (even with a button or radio focused), Enter = play/stop, T = tap tempo,
// ←/→ = tempo ∓1 (Shift: ∓5), ↑/↓ = beats (Precision: no tap tempo or beats).
document.addEventListener('keydown', (e) => {
  if (calibDialog.open) return;   // its own keys (Escape, Enter, Space on its buttons)
  if (ex === 'poly' && e.key === ' ' && !(e.target instanceof HTMLInputElement && e.target.type !== 'range')) {
    e.preventDefault();   // no tap pad here: Space = play / stop
    if (!e.repeat) toggle();
    return;
  }
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'radio') return;
  if (e.key === ' ' && !(e.target instanceof HTMLSelectElement)) {
    e.preventDefault();   // no click of a focused button, no pick of a radio
    if (!e.repeat) padHit(e);
    return;
  }
  if (e.target instanceof HTMLInputElement && e.key !== ' ' && e.key.toLowerCase() !== 't') return;
  if (e.target instanceof HTMLSelectElement) return;
  if (e.target.type === 'radio' && e.key.toLowerCase() !== 't') return;   // Space and arrows pick the up beats
  const big = e.shiftKey ? 5 : 1;
  switch (e.key) {
    case 'Enter':
      if (e.target instanceof HTMLButtonElement) return; // buttons handle their own Enter
      e.preventDefault(); toggle(); break;
    case 't': case 'T':
      if (!e.repeat && ex === 'random') tap(); break;
    case 'ArrowRight': e.preventDefault(); setTempo(settings().bpm + big); syncInputs(); break;
    case 'ArrowLeft':  e.preventDefault(); setTempo(settings().bpm - big); syncInputs(); break;
    case 'ArrowUp':    if (ex === 'random') { e.preventDefault(); setTotal(state.total + 1); syncInputs(); } break;
    case 'ArrowDown':  if (ex === 'random') { e.preventDefault(); setTotal(state.total - 1); syncInputs(); } break;
  }
});

// ---------- Embedding (home page) ----------
// Inside the home page: accept play/stop commands and report status to the parent.
const EMBEDDED = window.parent !== window;
if (EMBEDDED) document.documentElement.classList.add('embedded');

function report() {
  if (!EMBEDDED) return;
  const info = ex !== 'random' ? `${effBpm()} BPM` : `${effBpm()} BPM · ${state.active}/${state.total}`;
  parent.postMessage({ type: 'status', app: 'rhythm', playing: state.playing, info }, '*');
}

// If the browser refused to start audio (autoplay policy), tell the home page.
function checkBlocked() {
  setTimeout(() => {
    if (EMBEDDED && state.playing && ctx?.state !== 'running') parent.postMessage({ type: 'blocked', app: 'rhythm' }, '*');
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

// ---------- Microphone ----------
// The input goes to an analyser only (never to the speakers). Raw signal: no echo cancellation, noise suppression or
// automatic gain, which would bend the level. Same as ../ear/app.js, without the pitch detection.
// micBtn / micLevel / micFill: the shown exercise's (ui)
let mic = null;   // { stream, src, analyser, buf, raf } while on
const MIC_FLOOR_DB = -60;   // the empty bar
const micBarLevel = (rms) => Math.min(1, Math.max(0, 1 - 20 * Math.log10(rms || 1e-6) / MIC_FLOOR_DB));   // 0..1 of the bar
async function setMic(on) {
  if (!on) {
    if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach((t) => t.stop()); mic.src.disconnect(); mic = null; }
    ui.micLevel.classList.remove('on');
    ui.micLevel.firstElementChild.style.setProperty('--lvl', '0%');
    ui.mic.setAttribute('aria-pressed', 'false');
    // calibrating the microphone, or no input left in the game (the pad not used): the game ends
    if (calib ? calib.by === 'mic' : game && !padUsed) stop();
    return;
  }
  if (mic) return;
  const micBtn = ui.mic, micLevel = ui.micLevel, micFill = micLevel.firstElementChild;
  micBtn.setAttribute('aria-pressed', 'true');
  ensureAudio();   // still in the click (user gesture), before the permission prompt: the calibration plays at once
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    micBtn.setAttribute('aria-pressed', 'false');   // refused or no microphone: back to off
    return;
  }
  if (micBtn.getAttribute('aria-pressed') !== 'true') { stream.getTracks().forEach((t) => t.stop()); return; }   // turned off while asking
  ensureAudio();
  const src = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);
  mic = { stream, src, analyser, buf: new Float32Array(analyser.fftSize), raf: 0, done: -Infinity, env: 0, lastHit: -Infinity };
  micLevel.classList.add('on');
  if (!game) startGame('mic');   // the game starts with the microphone
  else if (state.latency.mic === null && !calib) askCalib('mic');   // added to a game of the pad: calibrated first
  let shown = 0;   // falls back slowly, rises at once
  const draw = () => {
    if (!mic) return;
    analyser.getFloatTimeDomainData(mic.buf);
    // the loudest window of the hit detection (HIT_WIN samples), so the bar can be read against the gate mark
    let peak = 0;
    for (let k = 0; k + HIT_WIN <= mic.buf.length; k += HIT_WIN) {
      let sum = 0;
      for (let j = k; j < k + HIT_WIN; j++) sum += mic.buf[j] * mic.buf[j];
      peak = Math.max(peak, sum / HIT_WIN);
    }
    const level = micBarLevel(Math.sqrt(peak));
    shown = Math.max(level, shown - 0.02);
    micFill.style.setProperty('--lvl', (shown * 100).toFixed(1) + '%');
    micLevel.classList.toggle('low', shown < gateLevel);   // red: too soft to be a hit
    detectHits();
    mic.raf = requestAnimationFrame(draw);
  };
  draw();
}
for (const u of Object.values(UI)) u.mic.addEventListener('click', () => setMic(u.mic.getAttribute('aria-pressed') !== 'true'));

// ---------- Hits ----------
// A hit is a sudden rise of the input: a short window (HIT_WIN samples, ~3 ms) louder than HIT_GATE and HIT_RISE
// times the decaying envelope of the windows before it, at least `refractory` after the previous hit. The analyser
// buffer ends at ctx.currentTime; `mic.done` is the last window already looked at (the buffers of two frames overlap).
const HIT_TOL = 0.05;   // s: right within ±HIT_TOL of an accented beat, early/late within ±2 HIT_TOL
const HIT_GATE = 0.03, HIT_RISE = 2, HIT_WIN = 128, HIT_ENV_DECAY = 0.97;
// The threshold: HIT_GATE at every start of the page (never saved), changed by dragging its marker on the level bar of
// either exercise (or the arrow keys on it, focused). gateLevel: the same on the bar (0..1), its mark and the bar red
// under it.
let hitGate = HIT_GATE, gateLevel = micBarLevel(HIT_GATE);
const GATE_MIN = 0.05, GATE_MAX = 0.95;   // the marker's range on the bar
function setGate(level) {
  gateLevel = clamp(level, GATE_MIN, GATE_MAX);
  hitGate = 10 ** ((gateLevel - 1) * -MIC_FLOOR_DB / 20);   // micBarLevel inverted
  for (const u of Object.values(UI)) {
    u.micLevel.style.setProperty('--gate', (gateLevel * 100).toFixed(1) + '%');
    const g = u.micLevel.querySelector('.gate');
    g.setAttribute('aria-valuenow', Math.round(gateLevel * 100));
    g.setAttribute('aria-valuetext', Math.round(20 * Math.log10(hitGate)) + ' dB');
  }
}
setGate(gateLevel);
for (const u of Object.values(UI)) {
  const bar = u.micLevel, g = bar.querySelector('.gate');
  const toLevel = (e) => { const r = bar.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  // anywhere in the bar's grab zone (style.css: a band around it): the marker jumps under the pointer and follows it;
  // never a tap on the pad (the app's handler, which also skips .mic-level)
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    bar.setPointerCapture(e.pointerId);
    setGate(toLevel(e));
    const move = (ev) => setGate(toLevel(ev));
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  g.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -0.02, ArrowDown: -0.02, ArrowRight: 0.02, ArrowUp: 0.02 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();   // not the page's keys (tempo, beats)
    setGate(gateLevel + step * (e.shiftKey ? 5 : 1));
  });
}
const MISS_SLACK = 0.05;   // s: an accented beat is missed this long after its late limit (a hit is detected a bit after it is played)
function detectHits() {
  const buf = mic.buf, sr = ctx.sampleRate;
  const from = ctx.currentTime - buf.length / sr;
  const refractory = Math.min(0.08, 0.6 * 60 / (calib ? CALIB_BPM : effBpm()));
  for (let k = 0; k + HIT_WIN <= buf.length; k += HIT_WIN) {
    const tw = from + k / sr;
    if (tw <= mic.done) continue;
    let sum = 0;
    for (let j = k; j < k + HIT_WIN; j++) sum += buf[j] * buf[j];
    const rms = Math.sqrt(sum / HIT_WIN);
    if (rms > hitGate && rms > HIT_RISE * mic.env && tw - mic.lastHit > refractory) {
      mic.lastHit = tw;
      if (state.playing) hit(tw, 'mic');
    }
    mic.env = Math.max(rms, mic.env * HIT_ENV_DECAY);
    mic.done = tw;
  }
}

// A hit goes to the nearest accented beat still unjudged within ±2 HIT_TOL, otherwise to the nearest beat, which
// it makes wrong (a hit on an up beat, a second hit, or one far from every beat).
function onHit(time) {
  const lat = outLatency();
  let best = null, bestD = Infinity, near = null, nearD = Infinity;
  for (const b of beats) {
    if (b.measure.skip) continue;
    const d = Math.abs(time - (b.t + lat));
    if (d < nearD) { near = b; nearD = d; }
    if (b.accent && !b.hit && d <= 2 * HIT_TOL && d < bestD) { best = b; bestD = d; }
  }
  if (best) {
    const d = time - (best.t + lat);
    showTap(d);
    if (ex === 'precision') hitLed(best, Math.abs(d) <= HIT_TOL ? 'right' : 'almost');
    judge(best, Math.abs(d) <= HIT_TOL ? 'right' : d < 0 ? 'early' : 'late', d);
  } else if (near) {
    const d = time - (near.t + lat);
    showTap(d);
    if (ex === 'precision') hitLed(near, 'wrong');
    judge(near, 'wrong', d);
  }
}

// Score since Play, as the rings: early and late are both "almost".
const scoreEls = { right: $('scoreRight'), almost: $('scoreAlmost'), wrong: $('scoreWrong') };
let score = { right: 0, almost: 0, wrong: 0 };
function count(result, n) {   // Random accents only (Precision: the tap meter)
  const k = result === 'early' || result === 'late' ? 'almost' : result;
  score[k] += n;
  scoreEls[k].textContent = score[k];
}
function resetScore() {
  score = { right: 0, almost: 0, wrong: 0 };
  for (const k in scoreEls) scoreEls[k].textContent = 0;
}

// The tap meter: the half width is METER_SPAN (s, per exercise); its zones are set from the thresholds (right: ±HIT_TOL,
// early/late: ±2 HIT_TOL, then red to the edge). The ball is at the hit's time from its beat. Random accents: farther
// than 2 HIT_TOL, in the middle of the red. Precision: the red reaches ±200 ms and the ball follows the hit in it, at
// the edge beyond.
const METER_SPAN = { random: 2.5 * HIT_TOL, precision: 0.2 };
for (const [k, u] of Object.entries(UI)) {
  u.tapMeter.style.setProperty('--right', (100 * HIT_TOL / METER_SPAN[k]) + '%');
  u.tapMeter.style.setProperty('--late', (100 * 2 * HIT_TOL / METER_SPAN[k]) + '%');
}
function showTap(d) {
  const tapBall = ui.tapBall, span = METER_SPAN[ex];
  tapBall.hidden = false;
  const late = 2 * HIT_TOL / span;
  const x = ex === 'precision' ? clamp(d / span, -1, 1)
    : Math.abs(d) <= 2 * HIT_TOL ? d / span : Math.sign(d) * (1 + late) / 2;
  tapBall.style.setProperty('--x', x.toFixed(3));
}

// An accented beat with no hit by its late limit is missed: wrong.
// Also waits for the latency of the inputs in use: a hit arrives that much after it is played (then taken off its time),
// so judging before would make a hit right on the beat a second, wrong one.
function judgeMissed() {
  const wait = Math.max(0, mic ? state.latency.mic ?? 0 : 0, padUsed ? state.latency.pad ?? 0 : 0);
  const limit = ctx.currentTime - outLatency() - 2 * HIT_TOL - MISS_SLACK - wait;
  for (const b of beats) {
    if (!b.accent || b.hit || b.measure.skip || b.t > limit) continue;
    b.missed = true;
    judge(b, 'wrong');
    ui.tapBall.hidden = true;   // a missed beat: no hit to show (the next hit shows it again)
    if (ex === 'precision') { hitLed(b, 'wrong'); precMissed.textContent = ++missed; }   // a missed beat: red, as a wrong hit
  }
}

// ---------- Tap pad ----------
// The same game without the microphone: each tap on the pad is a hit. Missed accents are judged once the pad has
// been tapped since Play (otherwise listening without playing would turn every accent red).
let padUsed = false, padFlashTimer = 0;
const scoreEl = $('score');

// Game layout: from the start of a game (or of a calibration) to Stop, on small devices only the play row stays of the
// controls (style.css: .app.in-game), the beats taking the freed height.
function setGameLayout(on) {
  document.querySelector('.app').classList.toggle('in-game', on);
  syncDrawer();   // a game needs the pad in the transport row (open); afterwards the drawer goes back to what it was
}
// A game: from the microphone turned on, or the pad tapped, to Stop. In this order: playback stops, the game layout,
// the input's calibration if it has no latency yet (then the lead-in: see endCalib), the lead-in measure ("Get
// Ready..."), then random measures. The tap meter and the score (from 0) are shown from its start.
let game = false;
function startGame(input) {
  if (state.playing) halt();
  calib = null;   // a calibration of the Calibrate button under way: dropped (the input's own one follows if needed)
  calibLabel.hidden = true;
  game = true;
  setGameLayout(true);
  document.querySelector('.app').classList.toggle('mic-game', input === 'mic');   // the microphone's button is the big one
  ui.tapBall.hidden = true;
  ui.tapMeter.hidden = false;
  if (ex === 'random') { resetScore(); scoreEl.hidden = false; } else resetImprecision();
  if (state.latency[input] === null) { askCalib(input); return; }
  render(leadMeasure(), nextMeasure());
  start();
  padUsed = input === 'pad';   // after start(), which resets it
}
// At Stop: the home layout back, the tap meter hidden, the score kept (with its counts). Stopped while calibrating,
// nothing of the game is left (the score hidden as well). The microphone is turned off: turning it on starts a game.
function endGame() {
  const aborted = !!calib;
  calib = null;
  calibLabel.hidden = true;
  game = false;
  setGameLayout(false);
  document.querySelector('.app').classList.remove('mic-game');
  if (ex === 'random') ui.tapMeter.hidden = true;   // Precision: always shown
  if (aborted && ex === 'random') scoreEl.hidden = true;
  if (mic || ui.mic.getAttribute('aria-pressed') === 'true') setMic(false);   // also while asking for permission
  if ([shown, shownNext].some((m) => m.lead || m.calib)) render(nextMeasure(), nextMeasure());   // no "Get Ready..." left
}
// Audio time of an event, from its timestamp: getOutputTimestamp() pairs the context time being heard with the
// performance clock. Same frame as a mic hit: heard time + output latency (see onHit).
function eventTime(e) {
  const ts = ctx.getOutputTimestamp?.();
  if (ts?.contextTime > 0) return ts.contextTime + (e.timeStamp - ts.performanceTime) / 1000 + outLatency();
  return ctx.currentTime - (performance.now() - e.timeStamp) / 1000;
}
function padHit(e) {
  const padBtn = ui.pad;
  padBtn.classList.add('hit');
  clearTimeout(padFlashTimer);
  padFlashTimer = setTimeout(() => padBtn.classList.remove('hit'), 90);
  if (!game && !calib) { startGame('pad'); return; }   // this tap starts the game (not judged)
  if (!state.playing) return;
  if (state.latency.pad === null && !calib) { askCalib('pad'); return; }   // in a game of the microphone, never calibrated
  if (!calib) padUsed = true;
  hit(eventTime(e), 'pad');
}
// pointerdown (not click) so the timestamp is taken at the moment of the tap.
for (const u of Object.values(UI)) {
  u.pad.addEventListener('pointerdown', (e) => { e.preventDefault(); padHit(e); });
  u.pad.addEventListener('keydown', (e) => {   // Space: the page's own handler (a tap from anywhere)
    if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); padHit(e); }
  });
}
// In a game (or calibrating) while playing, on any device: a tap anywhere in the app is a tap on the pad (which lights
// up, padHit), except on the controls (buttons, fields, the control and transport rows; the pad has its own handler).
document.querySelector('.app').addEventListener('pointerdown', (e) => {
  if (!state.playing || !(game || calib)) return;
  if (e.target.closest('button, input, select, label, a, .controls, .transport, .mic-level')) return;
  e.preventDefault();
  padHit(e);
});

// ---------- Calibration ----------
// Measures the delay of an input (the microphone's, or the tap's with the player's own reaction). One step for both:
// measures of CALIB_BEATS accents play (starting playback if stopped), and each hit is collected with its input.
// The first CALIB_SKIP measures are not counted; then a measure counts for an input if every beat has a hit of that
// input within half a beat (its nearest). It ends when two consecutive measures of the same input have a standard
// deviation within HIT_TOL (the early/late limit): their mean is stored as that input's latency (state.latency,
// saved), taken off its hits from then on, and random measures come back.
// Started by the Calibrate button, and at the start of a game (see startGame) when its input has no stored latency yet.
// Stop while calibrating ends it (and the game).
const CALIB_SKIP = 2;
const CALIB_MAX = 1;   // s: a stored latency beyond ±this is ignored
const calibLabel = $('calibLabel');
let calib = null;   // { by, hits: [{t, input}], beats, count, prev: {mic, pad} } while calibrating (always playing)

// In the game layout, with the tap meter (the hits against the nearest beat).
// The input a calibration is for (its dialog and hint): the Calibrate button's, the microphone if on, otherwise the tap.
const calibInput = (by) => (by === 'button' ? (mic ? 'mic' : 'pad') : by);
function startCalib(by) {
  const was = calib;
  calib = { by, hits: [], beats: [], count: 0, prev: null };
  setGameLayout(true);
  calibLabel.dataset.input = calibInput(by);
  calibLabel.hidden = ex !== 'random';   // Precision: the LED bar in CALIB_BEATS groups (flashLed)
  ui.tapMeter.hidden = false;
  if (!state.playing) { render(calibMeasure(), calibMeasure()); start(); }
  else if (!was) replaceUpcoming(calibMeasure());
}
// Done: in a game, the lead-in then the game (the score from 0); otherwise the home layout back, random measures.
function endCalib() {
  calib = null;
  calibLabel.hidden = true;
  if (game) {
    replaceUpcoming(leadMeasure());
    if (ex === 'random') resetScore(); else resetImprecision();
    ui.tapBall.hidden = true;
    return;
  }
  setGameLayout(false);
  if (ex === 'random') ui.tapMeter.hidden = true;   // Precision: always shown
  replaceUpcoming(nextMeasure());
}
function finishCalib(input, offset) {
  state.latency[input] = Math.round(offset * 1000) / 1000;
  save();
  if (input === 'pad') padUsed = true;
  endCalib();
}

// Every calibration is asked first (#calibDialog: what it measures and how), in the version of its input: the
// microphone or the tap; for the Calibrate button, the microphone's if it is on, otherwise the tap's. Start: it starts.
// Cancel (or Escape, or a click on the backdrop): nothing changes, except a game that was waiting for it (not playing
// yet), which ends.
const calibDialog = $('calibDialog');
let calibBy = null;   // the input of the calibration asked
function askCalib(by) {
  calibBy = by;
  const input = calibInput(by);
  calibDialog.dataset.input = input;
  calibDialog.setAttribute('aria-labelledby', `calibTitle-${input}`);
  calibDialog.returnValue = '';
  calibDialog.showModal();
}
calibDialog.addEventListener('close', () => {
  if (calibDialog.returnValue === 'start') startCalib(calibBy);
  else if (game && !state.playing) endGame();
});
calibDialog.addEventListener('click', (e) => { if (e.target === calibDialog) calibDialog.close(); });

for (const u of Object.values(UI)) u.calibBtn.addEventListener('click', () => askCalib('button'));

// Each frame while calibrating: the calibration measures fully heard (and half a beat after) are evaluated.
function evalCalib() {
  const lat = outLatency(), half = 30 / CALIB_BPM, now = ctx.currentTime;
  while (calib.beats.length) {
    const m = calib.beats[0].measure;
    const mb = calib.beats.filter((b) => b.measure === m);
    const end = mb.at(-1).t + lat;
    if (mb.length < m.length || end + half + MISS_SLACK > now) return;
    calib.beats = calib.beats.filter((b) => b.measure !== m);
    if (++calib.count <= CALIB_SKIP) continue;
    const cur = {};
    for (const input of ['mic', 'pad']) {
      const offsets = mb.map((b) => {
        let best = null;
        for (const h of calib.hits) {
          if (h.input !== input) continue;
          const d = h.t - (b.t + lat);
          if (Math.abs(d) <= half && (best === null || Math.abs(d) < Math.abs(best))) best = d;
        }
        return best;
      });
      cur[input] = offsets.includes(null) ? null : offsets;
      if (cur[input] && calib.prev?.[input]) {
        const all = calib.prev[input].concat(cur[input]);
        const mean = all.reduce((a, x) => a + x, 0) / all.length;
        const std = Math.sqrt(all.reduce((a, x) => a + (x - mean) ** 2, 0) / all.length);
        if (std <= HIT_TOL) { finishCalib(input, mean); return; }
      }
    }
    calib.hits = calib.hits.filter((h) => h.t >= end + half);
    calib.prev = cur;
  }
}

// A hit of the microphone or the pad: collected while calibrating, otherwise judged with the input's latency taken off.
function hit(time, input) {
  if (calib) {   // shown against the nearest beat, no latency taken off yet
    calib.hits.push({ t: time, input });
    const lat = outLatency();
    let d = Infinity;
    for (const b of beats) if (Math.abs(time - (b.t + lat)) < Math.abs(d)) d = time - (b.t + lat);
    if (Number.isFinite(d)) showTap(d);
    return;
  }
  onHit(time - (state.latency[input] ?? 0));
}

// The result is kept on the beat (shown when it lights, if judged before) and on its disk if on the top row.
// d: the hit's time from its beat (s); none for a missed beat (Precision's imprecision).
function judge(beat, result, d) {
  if (ex === 'random') {   // Precision: no score, no disks; its imprecision instead
    if (beat.hit) count(beat.hit, -1);   // judged again (a second hit): counted once, as its last result
    count(result, 1);
  } else if (d !== undefined && !beat.missed) countImprecision(beat, Math.abs(d));   // a late hit on a beat already missed: not counted
  beat.hit = result;
  if (ex === 'random' && beat.measure === shown) cellsEl.children[beat.i].dataset.hit = result;
}

// ---------- Precision: average imprecision ----------
// The mean absolute distance of the hits of the round from their clicks (ms), under the LED row (#precImp), coloured as
// the tap meter's zones: green within HIT_TOL, yellow within 2 HIT_TOL, red beyond (data-zone). Missed beats have no
// distance and do not count; a beat hit again (a second hit) counts with its last hit. From the start of the round
// (after its calibration, if any), kept after Stop; – before the first hit.
const precImp = $('precImp');
let imprecision = { sum: 0, n: 0 }, missed = 0;   // missed: the beats with no hit, counted by judgeMissed
const precMissed = $('precMissed');
function showImprecision() {
  const avg = imprecision.n ? imprecision.sum / imprecision.n : null;
  precImp.textContent = avg === null ? '–' : Math.round(avg * 1000) + ' ms';
  if (avg === null) delete precImp.dataset.zone;
  else precImp.dataset.zone = avg <= HIT_TOL ? 'right' : avg <= 2 * HIT_TOL ? 'almost' : 'wrong';
}
function resetImprecision() {
  imprecision = { sum: 0, n: 0 };
  missed = 0;
  precMissed.textContent = 0;
  showImprecision();
}
function countImprecision(beat, dist) {
  if (beat.dist !== undefined) { imprecision.sum -= beat.dist; imprecision.n--; }
  beat.dist = dist;
  imprecision.sum += dist;
  imprecision.n++;
  showImprecision();
}

// ---------- Touch screens: display-only numbers ----------
// No virtual keyboard: the −/+ buttons, slider and Tap button set the values.
if (matchMedia('(pointer: coarse)').matches) {
  for (const input of [totalInput, activeInput, UI.random.tempo, UI.precision.tempo]) {
    input.readOnly = true;
    input.tabIndex = -1;
    input.classList.add('display-only');
  }
}

// ---------- Language ----------
// Static text is switched by i18n.js; re-render what is built here.
I18N.onChange(() => {
  render();
  for (const u of Object.values(UI)) u.play.setAttribute('aria-label', t(state.playing && u === ui ? 'stop' : 'play'));
  $('polyPlay').setAttribute('aria-label', t(state.playing && ex === 'poly' ? 'stop' : 'play'));
  if (tapInfo.textContent) tapInfo.textContent = t('tapAgain');
});

// ---------- Exercise tabs ----------
// Random accents and Precision. Switching tab stops playback and the game (with the controls of the tab left), then
// the engine takes the other tab's controls and measures.
const tabs = [...document.querySelectorAll('[role="tab"]')];
function showTab(tab) {
  if (tab.getAttribute('aria-selected') === 'true') return;
  if (state.playing || game || mic) stop();
  for (const other of tabs) {
    other.setAttribute('aria-selected', other === tab);
    other.tabIndex = other === tab ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).hidden = other !== tab;
  }
  ex = tab.id.slice('tab-'.length);
  if (ex !== 'poly') {   // Polyrhythms has its own controls and rings
    ui = UI[ex];
    render(nextMeasure(), nextMeasure());
  }
  report();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => showTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const to = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    showTab(to);
    to.focus();
  });
});

// ---------- Precision: LED bar and light switch ----------
// The bar (#precLed) takes the disks' place, as groups of segments (ledLayout: segments a group, each group as wide as
// its segments). In a round, two portions (LED_ROUND): 80% flashing blue on every click heard (flashLed, from draw, for
// LED_FLASH_MS), then 20% lit by each beat's result for LED_RESULT_MS (hitLed), when it is known: on the hit, or once the
// beat is missed. Both only with the light on (the red rocker switch #precLight, saved as prec.light); off, the bar
// stays dark (the tap meter still shows the hits). While calibrating: CALIB_BEATS groups, the beat's one lit until the
// next beat (as the disks).
const LED_ROUND = [20, 5], LED_CALIB = Array(CALIB_BEATS).fill(6);
const LED_FLASH_MS = 100, LED_RESULT_MS = 500;
const precLed = $('precLed');
let ledShape = '', ledTimer = 0, ledHitTimer = 0;
function ledLayout(counts) {
  if (ledShape === String(counts)) return;
  precLed.replaceChildren(...counts.map((n) => {
    const group = document.createElement('i');
    group.style.flexGrow = n;
    group.append(...Array.from({ length: n }, () => document.createElement('b')));
    return group;
  }));
  ledShape = String(counts);
}
const ledClear = (attr) => { for (const group of precLed.children) delete group.dataset[attr]; };
function ledOff() {
  clearTimeout(ledTimer);
  clearTimeout(ledHitTimer);
  ledClear('lit');
  ledClear('hit');
}
// A judged hit of a round (onHit, not while calibrating), or a missed beat (judgeMissed, 'wrong'): the result portion
// in the colour of the tap meter's zone where the hit is (right: green, almost: yellow, wrong or missed: red). Once a
// beat (a late hit after its miss, a second hit: nothing more).
function hitLed(beat, zone) {
  if (beat.flashed || !state.prec.light) return;
  beat.flashed = true;
  clearTimeout(ledHitTimer);
  ledLayout(LED_ROUND);
  ledClear('hit');
  precLed.children[1].dataset.hit = zone;
  ledHitTimer = setTimeout(() => ledClear('hit'), LED_RESULT_MS);
}
// A beat heard: its group while calibrating (amber), otherwise the click portion (blue), light on.
function flashLed(beat) {
  if (beat.measure.lead) $('precCount').textContent = `(${PREC_LEAD - beat.i})`;   // "Ready... (4)", (3), (2), (1)
  clearTimeout(ledTimer);
  ledClear('lit');
  if (beat.measure.calib) { ledLayout(LED_CALIB); precLed.children[beat.i].dataset.lit = ''; return; }
  ledLayout(LED_ROUND);
  if (!state.prec.light) return;
  precLed.children[0].dataset.lit = 'click';
  ledTimer = setTimeout(() => ledClear('lit'), LED_FLASH_MS);
}
ledLayout(LED_ROUND);
const precLight = $('precLight');
precLight.addEventListener('click', () => {
  state.prec.light = !state.prec.light;
  precLight.setAttribute('aria-checked', state.prec.light);
  if (!state.prec.light && !calib) ledOff();
  save();
});

// ---------- Polyrhythms ----------
// Two rings of n1 × n2 LEDs aligned radially, played on one step clock: the outer ring has a normal beat every n1
// steps, the inner one an accent every n2 steps. The tempo is the accents'. The first step is at the top, clockwise.
const polyRings = $('polyRings');
let polyStep = 0;      // the next step to schedule
let polyQueue = [];    // scheduled steps awaiting display
let polyLeds = [];     // per ring, its LEDs
function polyDraw() {
  const { n1, n2 } = state.poly, n = n1 * n2;
  const svg = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const at = (r, a) => `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
  polyRings.replaceChildren();
  polyLeds = [[82, 96, n1, 'normal'], [60, 74, n2, 'accent']].map(([r0, r1, every, kind]) => {
    polyRings.append(svg('circle', { class: 'housing', r: (r0 + r1) / 2, 'stroke-width': r1 - r0 + 6 }));
    return Array.from({ length: n }, (_, i) => {
      const gap = Math.min(0.025, Math.PI / n / 4);
      const a = (i - 0.5) * 2 * Math.PI / n + gap, b = (i + 0.5) * 2 * Math.PI / n - gap;
      const large = b - a > Math.PI ? 1 : 0;
      // a single LED (1 × 1) is the whole ring
      const led = n === 1 ? svg('circle', { r: (r0 + r1) / 2, fill: 'none', 'stroke-width': r1 - r0, class: 'whole' })
        : svg('path', { d: `M${at(r1, a)}A${r1} ${r1} 0 ${large} 1 ${at(r1, b)}L${at(r0, b)}A${r0} ${r0} 0 ${large} 0 ${at(r0, a)}Z` });
      led.classList.add(i % every ? 'silent' : kind);
      polyRings.append(led);
      return led;
    });
  });
}
// Lights the step's LED in both rings (-1: none).
function polyLight(step) {
  for (const ring of polyLeds) ring.forEach((led, i) => led.classList.toggle('lit', i === step));
}
function polySchedule() {
  const { n1, n2, bpm, mute1, mute2 } = state.poly;
  const horizon = ctx.currentTime + LOOKAHEAD;
  while (nextTime < horizon) {
    const normal = !mute1 && polyStep % n1 === 0, accent = !mute2 && polyStep % n2 === 0;
    const level = normal && accent ? 0.65 : 1;   // together: quieter each, not to clip
    if (normal) click(nextTime, false, level);
    if (accent) click(nextTime, true, level);
    polyQueue.push({ step: polyStep, t: nextTime });
    nextTime += 60 / bpm / n2;   // n2 steps from an accent to the next
    polyStep = (polyStep + 1) % (n1 * n2);
  }
}
function polyAnimate() {
  const now = ctx.currentTime - outLatency();
  let due = null;
  while (polyQueue.length && polyQueue[0].t <= now) due = polyQueue.shift();
  if (due) polyLight(due.step);
  rafId = requestAnimationFrame(polyAnimate);
}
function polyStart() {
  polyStep = 0;
  polyQueue = [];
  nextTime = ctx.currentTime + 0.06;
  polySchedule();
  worker.postMessage('start');
  rafId = requestAnimationFrame(polyAnimate);
  $('polyPlay').setAttribute('aria-pressed', 'true');
  $('polyPlay').setAttribute('aria-label', t('stop'));
  requestWakeLock();
  report();
  checkBlocked();
}
// A new n1 or n2: new rings; while playing, again from the first step.
function setPoly(key, value) {
  value = clamp(Math.round(value), 1, 9);
  if (value === state.poly[key]) return;
  state.poly[key] = value;
  $(key === 'n1' ? 'polyN1' : 'polyN2').value = value;
  polyDraw();
  if (state.playing && ex === 'poly') {
    polyStep = 0;
    polyQueue = [];
  }
  save();
}
$('polyPlay').addEventListener('click', toggle);
for (const n of [1, 2]) $(`polyMute${n}`).addEventListener('click', () => { state.poly[`mute${n}`] = !state.poly[`mute${n}`]; syncInputs(); save(); });
bindNumber($('polyN1'), (v) => setPoly('n1', v));
bindNumber($('polyN2'), (v) => setPoly('n2', v));
bindNumber($('polyTempo'), setTempo);
$('polyTempoRange').addEventListener('input', () => {
  setTempo($('polyTempoRange').valueAsNumber);
  $('polyTempo').value = state.poly.bpm;
});

// ---------- Collapsible controls (Random accents; as the metronome's) ----------
// Collapsed, the tempo slider (with its -5 / +5) and Play move to the mini bar (same nodes, so their
// listeners go along). Phones in landscape collapse it automatically, without saving; a game opens it (the pad is
// in the hidden transport row); the state goes back afterwards.
const drawer = $('drawer'), drawerToggle = $('drawerToggle'), miniBar = $('miniBar');
const DRAWER_KEY = 'rhythm:drawer:v1';
const LANDSCAPE = matchMedia('(orientation: landscape) and (max-height: 499px)');   // as in the home shell
let drawerPref = true;   // the user's choice, kept while landscape or a game overrides it
try { drawerPref = localStorage.getItem(DRAWER_KEY) !== '0'; } catch {}
function setDrawer(open, user) {
  if (user && !LANDSCAPE.matches) { drawerPref = open; try { localStorage.setItem(DRAWER_KEY, open ? '1' : '0'); } catch {} }
  if (drawer.classList.contains('collapsed') === !open) return;
  const play = UI.random.play, slider = document.querySelector('#panel-random .tempo-slider');
  drawer.classList.toggle('collapsed', !open);
  drawer.inert = !open;
  if (open) {
    UI.random.mic.after(play);
    document.querySelector('#panel-random .field.tempo').append(slider);
  } else {
    $('miniSlider').append(slider);
    miniBar.append(play);   // the tap pad stays in the hidden drawer
  }
  miniBar.hidden = open;
  drawerToggle.setAttribute('aria-expanded', String(open));
}
function syncDrawer() {
  const inGame = document.querySelector('.app').classList.contains('in-game');
  setDrawer(inGame ? true : LANDSCAPE.matches ? false : drawerPref);
}
drawerToggle.addEventListener('click', () => { if (!document.querySelector('.app').classList.contains('in-game')) setDrawer(drawer.classList.contains('collapsed'), true); });
LANDSCAPE.addEventListener('change', syncDrawer);

// ---------- Init ----------
load();
render(randomMeasure(), randomMeasure());
syncInputs();
polyDraw();
report();
syncDrawer();
