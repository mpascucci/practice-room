// Patterns: an exercise, the Player's twin in the home page's bar (a double click on the Player tab). Same structure as
// the ear training (../ear/app.js): exercise tabs, a stage (what the tab shows), the transport (Play / Stop,
// Replay) and the answers of the shown tab.
// Giacomo: the ear training's scale row (shared, ../scales/scales.js), then a start note and a generator. The sequence
// is built and shown at every change of the controls: from the start note, each number of the generator adds a note
// that many scale steps away (semitones in the chromatic), the generator repeated from the last note while within
// Octaves of the start note (that many octaves excluded: 2 from C4, up to B5). Play plays it.
const tabs = [...document.querySelectorAll('[role="tab"]')];
let exercise = 'giacomo';   // the shown tab: 'giacomo' (Generator) or 'dynamics' (Dynamics: the microphone level)
function showTab(tab) {
  if (tab.getAttribute('aria-selected') !== 'true') stopPlaying();
  for (const other of tabs) {
    other.setAttribute('aria-selected', other === tab);
    other.tabIndex = other === tab ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).classList.toggle('off', other !== tab);
  }
  for (const id of ['scaleRow', 'genRow', 'tempoRow', 'dirBtn', 'patternNotes']) document.getElementById(id).hidden = tab.id !== 'tab-giacomo';
  for (const id of ['dynMeter', 'mic', 'calibBtn']) document.getElementById(id).hidden = tab.id !== 'tab-dynamics';
  for (const el of document.querySelectorAll('.transport .play')) el.hidden = tab.id === 'tab-dynamics';   // Play, Replay: nothing to play there
  if (tab.id !== 'tab-dynamics') setMic(false);
  exercise = tab.id.slice(4);
  openSettings(false);
  summarizeSettings();
  if (prefsReady) savePrefs();   // the last tab shown
}
let prefsReady = false;   // set once the saved preferences are restored, so that showing the first tab saves nothing
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => showTab(tab));
  tab.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const to = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    showTab(to);
    to.focus();
  });
});

// ---------- Giacomo: tonic, base scale, mode ----------
// The row, the scales and the note names are shared with the ear training: see ../scales/scales.js (its listeners run
// first). Notes is hidden here (style.css): the generator and Octaves set the length of the sequence.

// ---------- Giacomo: start note, octave, generator ----------
const startSel = document.getElementById('startNote');   // a note of the scale (its index from the tonic)
const octaveSel = document.getElementById('startOctave');
const genInput = document.getElementById('generator');
// Semitones above the tonic of scale step k of the selected mode (any integer: 0 the tonic, scaleSize() the tonic an
// octave up, -1 the note under the tonic).
function stepSemis(k) {
  const steps = STEPS[scaleSel.value], n = steps.length, start = modeStart(scaleSel.value, modeSel.selectedIndex);
  const d = ((k % n) + n) % n;
  return 12 * Math.floor(k / n) + (steps[(start + d) % n] - steps[start] + 12) % 12;
}
const scaleNames = () => modeNotes(+tonicSel.value, scaleSel.value, modeSel.selectedIndex);
// The notes of the scale, keeping the chosen position (the first note if the new scale has fewer).
function renderStart() {
  fillSelect(startSel, scaleNames().map((name, i) => [i, name]));
  if (startSel.selectedIndex < 0) startSel.selectedIndex = 0;
}
for (const sel of [tonicSel, scaleSel, modeSel]) sel.addEventListener('change', renderStart);
window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) renderStart(); });
// A language switch may change the notation (its default, ../i18n.js): the start notes, then the sequence (after the
// scale row's own handler, scales.js).
I18N.onChange(() => { renderStart(); regenerate(); });
renderStart();
// The generator: whole numbers (+ or -) separated by spaces; null if it is not that (empty: no step, only the start note).
function parseGenerator() {
  const text = genInput.value.replace(/\u2212/g, '-').trim();   // a typographic minus too
  if (!text) return [];
  if (!/^[+-]?\d+(\s+[+-]?\d+)*$/.test(text)) return null;
  return text.split(/\s+/).map(Number);
}
const showValidity = (ok) => { genInput.classList.toggle('invalid', !ok); genInput.setAttribute('aria-invalid', String(!ok)); };
genInput.addEventListener('input', savePrefs);
// The octave number of a note: that of its letter (B♯3 sounds as C4, C♭4 as B3), from its accidentals (written twice
// in the "DO - C" notation).
function octaveOf(midi, name) {
  const acc = ((name.match(/♯/g)?.length ?? 0) - (name.match(/♭/g)?.length ?? 0)) / (name.includes(' - ') ? 2 : 1);
  return Math.floor((midi - acc) / 12) - 1;
}
// The sequence: [{ midi, name, octave }] (name: without the octave), from the start note (its octave: the octave of its letter, C4 = MIDI 60), each step of
// the generator added to the previous note, the generator starting again from the last note when it is over, up to the
// last note less than the Octaves select's octaves from the start note, above or below (2 from C4: up to B5, down to
// C♯2; C6 and C2 are out). A generator that adds up to 0 never gets there: it
// is played once. null if the generator is not valid.
const octavesSel = document.getElementById('octaves');   // the range, 1–4 octaves (3 by default)
const MAX_NOTES = 200;    // a safety net (the range stops every generator that moves)
function buildSequence() {
  const gen = parseGenerator();
  showValidity(gen !== null);
  if (!gen) return null;
  const names = scaleNames(), n = names.length, d = startSel.selectedIndex;
  let startMidi = 12 * (+octaveSel.value + 1) + (+tonicSel.value + stepSemis(d)) % 12;
  startMidi += 12 * (+octaveSel.value - octaveOf(startMidi, names[d]));   // the octave of its letter: B♯3 = C4, C♭4 = B3
  const note = (k) => {   // k: scale steps from the start note
    const midi = startMidi + stepSemis(d + k) - stepSemis(d);
    const name = names[(((d + k) % n) + n) % n];
    return { midi, name, octave: octaveOf(midi, name) };
  };
  const seq = [note(0)];
  if (!gen.length) return seq;
  const once = gen.reduce((a, b) => a + b, 0) === 0;
  for (let k = 0, i = 0; seq.length < MAX_NOTES && !(once && i === gen.length); i++) {
    const next = note(k + gen[i % gen.length]);
    if (Math.abs(next.midi - seq[0].midi) >= 12 * +octavesSel.value) break;
    k += gen[i % gen.length];
    seq.push(next);
  }
  return seq;
}
// The sequence shown in the stage (always as built, whatever the direction), one span per note (lit while it sounds), one line per octave, its number first
// ("4: C D E"): a new line the first time a note is in an octave further from the start note's (above or below), never
// back to a line; a note of another octave than its line's (going back a little) keeps its number, in subscript, and
// is blue (.other-oct, style.css): "5: C B₄ D".
// A line is a <b class="oct"> and a <div class="notes"> of spans, the two columns of the #patternNotes grid (style.css):
// the notes wrap within their column, aligned, the numbers in the first.
const patternEl = document.getElementById('patternNotes');
const patternSpans = () => [...patternEl.querySelectorAll('span')];
function showSequence(seq) {
  const cells = [];
  let lineOct = null, notes = null;
  for (const { name, octave } of seq ?? []) {
    if (lineOct === null || Math.abs(octave - seq[0].octave) > Math.abs(lineOct - seq[0].octave)) {
      lineOct = octave;
      notes = Object.assign(document.createElement('div'), { className: 'notes' });
      cells.push(Object.assign(document.createElement('b'), { className: 'oct', textContent: octave + ':' }), notes);
    }
    const span = Object.assign(document.createElement('span'), { textContent: name });
    if (octave !== lineOct) {
      span.className = 'other-oct';
      span.append(Object.assign(document.createElement('sub'), { textContent: octave }));
    }
    notes.append(span);
  }
  patternEl.replaceChildren(...cells);
}

// ---------- Giacomo: direction ----------
// A 3-way toggle left of Play (#dirBtn, its icon the current direction): the order the shown sequence is played in (it
// is always shown as built). Up, as built; Down, backwards (from the last note to the start note); Up-down, up then
// back down (the top note not repeated). A change stops the playback.
const DIRS = ['up', 'down', 'updown'], DIR_KEYS = { up: 'dirUp', down: 'dirDown', updown: 'dirUpDown' };
const dirBtn = document.getElementById('dirBtn');
let direction = 'up';
function setDirection(d) {
  direction = DIRS.includes(d) ? d : 'up';
  dirBtn.dataset.dir = direction;
  dirBtn.dataset.i18nAttr = `aria-label:${DIR_KEYS[direction]} title:${DIR_KEYS[direction]}`;
  dirBtn.setAttribute('aria-label', dirBtn.title = t(DIR_KEYS[direction]));
}
setDirection('up');   // its label in the page's language (a saved direction is restored by loadPrefs)
// The order of play for the direction: indexes into the sequence (and its shown notes).
function playOrder(n) {
  const up = Array.from({ length: n }, (_, i) => i), down = [...up].reverse();
  return { up, down, updown: [...up, ...down.slice(1)] }[direction];
}

// ---------- Giacomo: tempo ----------
// One note per beat, MIN_BPM–MAX_BPM in steps of BPM_STEP: the slider, its value written in the label. A change counts
// from the next Play.
const MIN_BPM = 30, MAX_BPM = 240, BPM_STEP = 5;
const bpmRange = document.getElementById('bpmRange'), bpmValue = document.getElementById('bpmValue');
let bpm = 180;   // as the slider's value in index.html
function setBpm(v) {
  bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(v / BPM_STEP) * BPM_STEP));
  bpmRange.value = bpmValue.textContent = bpm;
  if (prefsReady) savePrefs();
}
bpmRange.addEventListener('input', () => setBpm(bpmRange.valueAsNumber));

// ---------- Sound (the ear training's timbre) ----------
// One note per beat of the tempo, each ringing SEQ_NOTE_S (the ear training's sequences), shorter at fast tempos
// (NOTE_BEATS beats at most).
const SEQ_NOTE_S = 1.2, NOTE_BEATS = 1.85;
const stepS = () => 60 / bpm;
let ctx = null, out = null, voices = [], lightTimers = [];
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain();
    out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
function playNote(midi, at, level = 0.4, dur = Math.min(SEQ_NOTE_S, NOTE_BEATS * stepS())) {
  const osc = ctx.createOscillator(), env = ctx.createGain();
  osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06])));
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + dur);
  voices.push(osc);
}
function silence() {
  for (const v of voices) { try { v.stop(); } catch {} }
  voices = [];
  lightTimers.forEach(clearTimeout);
  lightTimers = [];
  for (const el of patternSpans()) el.classList.remove('sounding');
}
// Plays the shown sequence from now in the order given (indexes into it), each note lit while it is the last one
// started; `done` once the last one has had its step.
function playSequence(seq, order, done) {
  audio();
  silence();
  const from = ctx.currentTime + 0.05, spans = patternSpans(), step = stepS();
  order.forEach((k, i) => {
    playNote(seq[k].midi, from + i * step);
    lightTimers.push(setTimeout(() => {
      spans.forEach((el, j) => el.classList.toggle('sounding', j === k));
      if (i === order.length - 1) lightTimers.push(setTimeout(() => { spans[k].classList.remove('sounding'); done(); }, step * 1000));
    }, (from - ctx.currentTime + i * step) * 1000));
  });
}

// ---------- Dynamics: the microphone level ----------
// A vertical LED bar (DYN_SEGMENTS segments, dyn.min..dyn.max of the microphone's RMS level, dBFS) with the dynamic
// markings as its scale, each at its level (dyn.marks: by default DYNAMICS, only approximate, the microphone and its
// distance being unknown; after a calibration, pp and ff as measured and the others evenly between; pp and ff at
// DYN_EDGE from the bar's ends). The level rises at once and falls back by DYN_FALL_DB per second; the peak is
// held for DYN_HOLD_MS, then falls the same way. The microphone: its button (#mic, Dynamics only), opened raw (no echo
// cancellation, noise suppression or gain control, as in the ear training); off when leaving the tab or the page.
const DYN_SEGMENTS = 30, DYN_FALL_DB = 24, DYN_HOLD_MS = 1200, DYN_EDGE = 0.05;   // pp and ff at 5 % and 95 % of the bar
const MARKS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
const DYN_DEFAULT = { pp: -60, ff: -20 };   // the markings 8 dB apart
let dyn = null;   // { pp, ff, min, max, marks: [dB per marking] }
const dynFrac = (db) => Math.min(1, Math.max(0, (db - dyn.min) / (dyn.max - dyn.min)));
const dynLeds = document.getElementById('dynLeds'), micBtn = document.getElementById('mic'), dynMsg = document.getElementById('dynMsg');
const leds = Array.from({ length: DYN_SEGMENTS }, (_, i) => {
  const led = document.createElement('i');
  led.style.setProperty('--f', (i + 0.5) / DYN_SEGMENTS);
  return led;
});
dynLeds.append(...leds);
const dynScale = document.getElementById('dynScale');
// The scale from pp and ff (dB): the markings evenly between, pp at DYN_EDGE of the bar's height and ff at 1 - DYN_EDGE.
function setDynamics(pp, ff) {
  const step = (ff - pp) / (MARKS.length - 1), edge = DYN_EDGE * (ff - pp) / (1 - 2 * DYN_EDGE);
  dyn = { pp, ff, min: pp - edge, max: ff + edge, marks: MARKS.map((_, i) => pp + i * step) };
  dynScale.replaceChildren(...MARKS.map((mark, i) => {
    const span = Object.assign(document.createElement('span'), { textContent: mark });
    span.style.setProperty('--y', `${dynFrac(dyn.marks[i]) * 100}%`);
    return span;
  }));
}
setDynamics(DYN_DEFAULT.pp, DYN_DEFAULT.ff);

// Calibration (#calibBtn opens #calDialog, in steps: its elements are shown when their data-steps lists the step): intro (what will happen; OK turns the microphone
// on), ff (the player's loudest note), pp (the softest), done (the result: the scale
// set from them and saved; or why not, with Repeat: pp and ff less than CAL_MIN_DB apart, or no microphone). ff and
// pp: a CAL_MS countdown (3 2 1, nothing measured), then PLAY! for CAL_MS, the levels measured meanwhile. Each
// level is the median of the louder half of the levels heard (so a late start or a breath does not count). Cancel,
// Esc or closing the dialog, and the microphone off, stop it.
const CAL_MS = 3000, CAL_MIN_DB = 10;
const calibBtn = document.getElementById('calibBtn'), calDialog = document.getElementById('calDialog');
const calCount = document.getElementById('calCount'), calResult = document.getElementById('calResult');
let cal = null;   // { step: 'ff' | 'pp', from, levels, ff } while measuring
function calStep(step, failed = false) {
  for (const el of calDialog.querySelectorAll('[data-steps]')) {
    const steps = el.dataset.steps.split(' ');
    el.hidden = !steps.includes(step) && !(failed && steps.includes('failed'));
  }
  calDialog.classList.toggle('failed', failed);
}
function calShowCount(now) {
  const left = cal.from + CAL_MS - now, go = left <= 0;   // the countdown, then PLAY!
  calCount.textContent = go ? t('calGo') : Math.max(1, Math.ceil(left / 1000));
  calCount.classList.toggle('go', go);
}
function calEnd(text, failed) {
  cal = null;
  calResult.textContent = text;
  calStep('done', failed);
}
const louderMedian = (levels) => { const l = [...levels].sort((a, b) => b - a).slice(0, Math.max(1, levels.length >> 1)); return l[l.length >> 1]; };
// Each level heard while measuring (from the meter's loop).
function calFeed(db, now) {
  if (cal.from === null) cal.from = now;   // the first level heard starts the step's countdown
  const elapsed = now - cal.from;
  if (elapsed < 2 * CAL_MS) { if (elapsed >= CAL_MS) cal.levels.push(db); calShowCount(now); return; }   // only during PLAY!
  const level = louderMedian(cal.levels);
  if (cal.step === 'ff') { cal = { step: 'pp', from: now, levels: [], ff: level }; calStep('pp'); calShowCount(now); return; }   // its countdown from now
  if (cal.ff - level < CAL_MIN_DB) { calEnd(t('calTooClose'), true); return; }
  setDynamics(level, cal.ff);
  savePrefs();
  calEnd(t('calDone'), false);
}
// From the intro (OK) or a failed result (Repeat): the microphone on, then the loudest note.
async function calStart() {
  await setMic(true);
  if (!calDialog.open) return;   // closed meanwhile
  if (!mic) { calEnd(t('micError'), true); return; }
  cal = { step: 'ff', from: null, levels: [] };
  calCount.textContent = Math.ceil(CAL_MS / 1000);
  calCount.classList.remove('go');
  calStep('ff');
}
calibBtn.addEventListener('click', () => { calStep('intro'); calibBtn.setAttribute('aria-pressed', 'true'); calDialog.showModal(); });
document.getElementById('calOk').addEventListener('click', calStart);
document.getElementById('calRepeat').addEventListener('click', calStart);
// Cancel, Close: at once; Esc: when the dialog has closed
function calClose() {
  cal = null;
  calibBtn.setAttribute('aria-pressed', 'false');
  if (calDialog.open) calDialog.close();
}
document.getElementById('calCancel').addEventListener('click', calClose);
document.getElementById('calClose').addEventListener('click', calClose);
calDialog.addEventListener('close', calClose);
// Lights the bar: the segments up to `level` (0..1), and the one of `peak`.
function showLevel(level, peak) {
  const lit = Math.round(level * DYN_SEGMENTS), top = Math.round(peak * DYN_SEGMENTS) - 1;
  leds.forEach((led, i) => { led.classList.toggle('on', i < lit); led.classList.toggle('peak', i === top && i >= lit); });
  dynLeds.setAttribute('aria-valuenow', Math.round(level * 100));
}
let mic = null;   // { stream, src, analyser, buf, raf } while on
async function setMic(on) {
  if (!on) {
    if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach((t) => t.stop()); mic.src.disconnect(); mic = null; }
    if (calDialog.open && cal) calEnd(t('micError'), true);   // the microphone gone while measuring
    micBtn.setAttribute('aria-pressed', 'false');
    showLevel(0, 0);
    return;
  }
  if (mic) return;
  micBtn.setAttribute('aria-pressed', 'true');
  dynMsg.hidden = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    micBtn.setAttribute('aria-pressed', 'false');   // refused or no microphone: back to off, said under the bar
    dynMsg.hidden = false;
    return;
  }
  if (micBtn.getAttribute('aria-pressed') !== 'true') { stream.getTracks().forEach((t) => t.stop()); return; }   // turned off while asking
  audio();
  const src = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  src.connect(analyser);   // not to the output
  mic = { stream, src, analyser, buf: new Float32Array(analyser.fftSize), raf: 0 };
  let shown = -100, peak = -100, peakAt = 0, last = performance.now();
  const draw = (now) => {
    if (!mic) return;
    const dt = (now - last) / 1000;
    last = now;
    analyser.getFloatTimeDomainData(mic.buf);
    let sum = 0;
    for (const v of mic.buf) sum += v * v;
    const db = 10 * Math.log10(sum / mic.buf.length + 1e-12);
    if (cal) calFeed(db, now);
    shown = Math.max(db, shown - DYN_FALL_DB * dt);
    if (shown >= peak) { peak = shown; peakAt = now; }
    else if (now - peakAt > DYN_HOLD_MS) peak = Math.max(shown, peak - DYN_FALL_DB * dt);
    showLevel(dynFrac(shown), dynFrac(peak));
    mic.raf = requestAnimationFrame(draw);
  };
  mic.raf = requestAnimationFrame(draw);
}
micBtn.addEventListener('click', () => setMic(micBtn.getAttribute('aria-pressed') !== 'true'));
document.addEventListener('visibilitychange', () => { if (document.hidden) setMic(false); });   // the microphone only while seen

// ---------- Settings line (short screens, see ../ear/style.css) ----------
// The values of the settings shown for the exercise, in one line; tapping it shows the settings under it, tapping it
// again or anywhere else (or Esc) hides them. Giacomo's second row has its own line (#genSum, #genSettings), the same
// way; while either is open the written sequence is hidden (style.css).
const settingsEl = document.getElementById('settings'), settingsSum = document.getElementById('settingsSum');
const genSettingsEl = document.getElementById('genSettings'), genSum = document.getElementById('genSum');
const PANELS = [[settingsEl, settingsSum], [genSettingsEl, genSum]];
function summarizeSettings() {
  const row = [...settingsEl.children].find((r) => !r.hidden);
  const parts = [];
  for (const f of row?.querySelectorAll('.field') ?? []) {
    const sel = f.querySelector('select');
    if (sel?.disabled) continue;   // Mode, for the chromatic
    if (sel && sel !== notesSel) parts.push(sel.selectedOptions[0]?.textContent.trim());
  }
  document.getElementById('settingsText').textContent = parts.filter(Boolean).join(', ');
  // the second row: "MI - E4, 2 -1, 2 octaves" (no generator: –), outlined red while the generator is not valid
  const gen = genInput.value.trim();
  document.getElementById('genText').textContent = [
    startSel.selectedOptions[0]?.textContent.trim() + octaveSel.value, gen || '–', t('octavesN', { n: +octavesSel.value }),
  ].join(', ');
  genSum.classList.toggle('invalid', parseGenerator() === null);
}
// Opens or closes one panel (a wrapper and its line); with no wrapper, closes both.
function openSettings(open, el) {
  for (const [panel, sum] of PANELS) {
    if (el && panel !== el) continue;
    panel.toggleAttribute('data-open', open);
    sum.setAttribute('aria-expanded', open);
  }
}
for (const [panel, sum] of PANELS) {
  sum.addEventListener('click', () => openSettings(!panel.hasAttribute('data-open'), panel));
  panel.addEventListener('change', summarizeSettings);   // after the controls' own handlers (bubbling)
}
genInput.addEventListener('input', summarizeSettings);
// The (i) next to the generator's label: its syntax, in a dialog (a tap outside closes it).
const genInfoDialog = document.getElementById('genInfoDialog');
document.getElementById('genInfoBtn').addEventListener('click', () => genInfoDialog.showModal());
genInfoDialog.addEventListener('click', (e) => { if (e.target === genInfoDialog) genInfoDialog.close(); });
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest?.('dialog')) return;   // the generator's (i) dialog: the row stays open under it
  for (const [panel, sum] of PANELS)
    if (panel.hasAttribute('data-open') && !panel.contains(e.target) && !sum.contains(e.target)) openSettings(false, panel);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const [panel, sum] of PANELS) if (panel.hasAttribute('data-open')) { openSettings(false, panel); sum.focus(); }
});
I18N.onChange(summarizeSettings);

// ---------- The sequence: built at every change, played by Play ----------
// The sequence of the current controls (null: the generator is not valid, outlined in red, nothing shown). Any change
// (a select of the rows, the generator, the notation) builds and shows it again, and stops the playback. The change
// listeners on the selects themselves (scales.js, renderStart) run first: this one is on their row (bubbling).
let sequence = null;
function regenerate() {
  stopPlaying();
  sequence = buildSequence();
  showSequence(sequence);
}
dirBtn.addEventListener('click', () => {
  setDirection(DIRS[(DIRS.indexOf(direction) + 1) % DIRS.length]);
  stopPlaying();
  savePrefs();
});
for (const [panel] of PANELS) panel.addEventListener('change', regenerate);
genInput.addEventListener('input', regenerate);
window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) { regenerate(); summarizeSettings(); } });   // after renderStart

// ---------- Play / Stop, Replay ----------
// Play plays the sequence from its first note; while it sounds, Play is a red Stop (the shared play / stop square) that
// silences it, and it turns back into Play at its end. Replay plays it again from the first note. A generator that is
// not valid: the input is focused, nothing plays.
let playing = false;
const playBtn = document.querySelector('.transport > .play');
function syncPlay() {
  playBtn.setAttribute('aria-pressed', String(playing));
  playBtn.dataset.i18nAttr = playing ? 'aria-label:stop title:stop' : 'aria-label:play';
  playBtn.setAttribute('aria-label', t(playing ? 'stop' : 'play'));
  if (playing) playBtn.title = t('stop'); else playBtn.removeAttribute('title');
}
function stopPlaying() {
  silence();
  playing = false;
  syncPlay();
}
function playPattern() {
  if (exercise !== 'giacomo') return;   // Dynamics: nothing to play yet
  if (!sequence) { genInput.focus(); return; }
  playing = true;
  syncPlay();
  playSequence(sequence, playOrder(sequence.length), () => { playing = false; syncPlay(); });
}
playBtn.addEventListener('click', () => (playing ? stopPlaying() : playPattern()));
document.getElementById('replay').addEventListener('click', playPattern);

// ---------- Preferences ----------
// The last tab shown, Giacomo's settings (tonic, base scale, mode, start note, octave, generator, octaves, tempo, direction) and Dynamics' calibration, kept in localStorage ('patterns:v1') and
// restored on load.
const PREFS_KEY = 'patterns:v1';
function savePrefs() {
  const prefs = {
    tab: tabs.find((tb) => tb.getAttribute('aria-selected') === 'true')?.id,
    tonic: tonicSel.value, scale: scaleSel.value, mode: modeSel.selectedIndex,
    start: startSel.selectedIndex, octave: octaveSel.value, generator: genInput.value, octaves: octavesSel.value, bpm, direction,
    dynamics: dyn.pp === DYN_DEFAULT.pp && dyn.ff === DYN_DEFAULT.ff ? undefined : [dyn.pp, dyn.ff],   // Dynamics' calibration
  };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
}
function loadPrefs() {
  let p;
  try { p = JSON.parse(localStorage.getItem(PREFS_KEY)); } catch {}
  if (!p || typeof p !== 'object') return null;
  // A value is restored only if the select offers it (an old or edited entry is ignored).
  const pick = (sel, v) => { if (v != null && [...sel.options].some((o) => o.value === String(v))) sel.value = String(v); };
  pick(tonicSel, p.tonic);
  pick(scaleSel, p.scale);
  renderModes();
  if (Number.isInteger(p.mode) && p.mode >= 0 && p.mode < modeSel.options.length) modeSel.selectedIndex = p.mode;
  renderStart();
  if (Number.isInteger(p.start) && p.start >= 0 && p.start < startSel.options.length) startSel.selectedIndex = p.start;
  pick(octaveSel, p.octave);
  pick(octavesSel, p.octaves);
  if (Number.isFinite(p.bpm)) setBpm(p.bpm);
  setDirection(p.direction);
  if (Array.isArray(p.dynamics) && p.dynamics.every(Number.isFinite) && p.dynamics[1] - p.dynamics[0] >= CAL_MIN_DB) setDynamics(...p.dynamics);
  if (typeof p.generator === 'string') genInput.value = p.generator;   // checked by regenerate()
  return tabs.find((tb) => tb.id === p.tab);
}
const savedTab = loadPrefs();
showTab(tabs[0]);
if (savedTab && savedTab !== tabs[0]) showTab(savedTab);
prefsReady = true;
regenerate();
document.querySelector('.app').addEventListener('change', savePrefs);   // any select

// ---------- Embedding (home page) ----------
// The home page's commands (see ../app.js): leaving the tab stops the playback and turns the microphone off. Language and theme follow by themselves
// (../i18n.js, ../theme.js).
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  if (e.data.action === 'stop' || e.data.action === 'leave') stopPlaying();
  if (e.data.action === 'leave') setMic(false);
});
