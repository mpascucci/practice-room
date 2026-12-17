// Ear training. Tonal grades: hear the tonic and then a note of the mode, and press that note.
// Intervals: hear two notes, one after the other or together (Harmonic), and press the interval between them.
// Chords: hear a chord, arpeggiated or together, and press its type.
// Modes: hear the first tetrachord of a maqam (or a western mode on an octave), note by note from the chosen root, and press its name.
const tabs = [...document.querySelectorAll('[role="tab"]')];
let exercise = 'grades';   // the shown tab: 'grades', 'intervals', 'intervals2' (the Chords tab), 'maqam' (Modes) or 'dynamics' (dynamics.js)
const scores = { grades: [0, 0], intervals: [0, 0], intervals2: [0, 0], maqam: [0, 0], dynamics: [0, 0] };   // [right, asked] of each tab
const times = { grades: [0, 0], intervals: [0, 0], intervals2: [0, 0], maqam: [0, 0], dynamics: [0, 0] };    // [seconds in all, right answers] of each tab
const showScore = () => {
  const [right, asked] = scores[exercise];
  document.getElementById('scoreRight').textContent = right;
  document.getElementById('scoreWrong').textContent = asked - right;   // missed at least once, or given up
  const [sum, n] = times[exercise];
  document.getElementById('avgTimeValue').textContent = n ? (sum / n).toFixed(1) + ' s' : '–';
};
// The hint above the LED: what to listen for and what to press (data-i18n, so a language switch updates it). Tonal
// grades with Notes > 1: repeat the sequence.
function renderHint() {
  const hint = document.getElementById('exerciseHint');
  if (exercise === 'dynamics') return;   // no hint there (hidden)
  // Modes: asked only when shown (isMaqam() is defined further down; renderHint() runs before, on load).
  hint.dataset.i18n = exercise === 'maqam' ? (isMaqam() ? 'hintMaqam' : 'hintMode') : {
    grades: +notesSel.value > 1 ? 'hintSequence' : 'hintGrades', intervals: 'hintIntervals',
    intervals2: { ext1: 'hintChordsExt', ext2: 'hintChordsExt2' }[difficultySel.value] ?? 'hintChords',
  }[exercise];
  hint.textContent = t(hint.dataset.i18n);
}
function showTab(tab) {
  if (tab.getAttribute('aria-selected') !== 'true') {
    resetQuestion();
    setDrone(false);
    if (prefsReady) setSelecting(false);   // (before that, Select is not set up yet)
  }
  for (const other of tabs) {
    other.setAttribute('aria-selected', other === tab);
    other.tabIndex = other === tab ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).classList.toggle('off', other !== tab);
  }
  document.getElementById('scaleRow').hidden = tab.id !== 'tab-grades';
  document.getElementById('gradeShow').hidden = tab.id !== 'tab-grades';   // left of Play
  document.getElementById('selectBtn').hidden = !['tab-intervals', 'tab-intervals2', 'tab-maqam'].includes(tab.id);   // left of Play
  droneBtn.hidden = tab.id !== 'tab-grades' && tab.id !== 'tab-maqam';   // Drone: Tonal grades and Modes
  droneCutBtn.hidden = tab.id !== 'tab-grades';   // its cut: with the microphone, Tonal grades only
  micBtn.hidden = tab.id !== 'tab-grades';   // the microphone answers Tonal grades only
  bassBtn.hidden = giveUpBtn.hidden = tab.id !== 'tab-intervals2';
  dirBtn.hidden = tab.id !== 'tab-maqam';   // the direction: Modes only
  if (micBtn.hidden) setMic(false);
  // Dynamics (dynamics.js): Calibrate and its own microphone, no Play or Replay (nothing to play); its microphone off
  // elsewhere. The stage shows only its bar (style.css, data-exercise).
  const dynTab = tab.id === 'tab-dynamics';
  for (const id of ['dynMeter', 'calibBtn', 'dynMic']) document.getElementById(id).hidden = !dynTab;
  for (const el of document.querySelectorAll('.transport .play')) el.hidden = dynTab;
  if (!dynTab) Dyn.setMic(false);
  document.getElementById('rootRow').hidden = tab.id !== 'tab-maqam';
  document.getElementById('harmonicRow').hidden = !tab.id.startsWith('tab-intervals');
  document.getElementById('harmonicRow').toggleAttribute('data-chords', tab.id === 'tab-intervals2');   // Melodic / Harmonic read Arpeggio / Chord there
  exercise = tab.id.slice(4);
  document.querySelector('.app').dataset.exercise = exercise;
  renderFifthBtn();   // Fifth: Modes, maqams only
  tabSel.value = tab.id;   // the list that replaces the tabs on small screens
  renderHint();
  renderSeqDots();
  if (exercise in harmonicOf) {   // the Play style of this tab
    harmonic = harmonicOf[exercise];
    document.querySelector(`#playing input[value="${harmonic ? 'harmonic' : 'melodic'}"]`).checked = true;
  }
  showScore();
  openSettings(false);
  summarizeSettings();
  if (prefsReady) savePrefs();   // the last tab shown
}
const tabSel = document.getElementById('tabSel');
tabSel.addEventListener('change', () => showTab(document.getElementById(tabSel.value)));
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

// ---------- Tonal grades: tonic, base scale, mode, notes ----------
// The row, the scales and the note names are shared with Patterns: see ../scales/scales.js (its listeners run first).
// The central tonic (MIDI), always below E♭4: C4..D4, or E♭3..B3.
const tonicMidi = () => { const m = 60 + +tonicSel.value; return m >= 63 ? m - 12 : m; };
const rootSel = document.getElementById('root');   // maqam tab
const renderRoots = () => fillSelect(rootSel, SOLFEGE.map((_, i) => [i, noteName(i)]));
const showGrades = () => document.querySelector('#gradeShow input:checked').value === 'grades';   // Display: Notes / Grades
const gradeButtons = [...document.querySelectorAll('.answers.grades .btn')];
// One button per note, plus the tonic again (for symmetry): 8, 4 per row; a pentatonic 6 and a diminished 9, 3 per
// row (.three); the chromatic its 12 notes, 4 per row, without the tonic again (the 4 last buttons are only for the
// diminished and the chromatic).
function renderGrades() {
  const notes = modeNotes(+tonicSel.value, scaleSel.value, modeSel.selectedIndex), n = notes.length;
  const shown = n === 12 ? 12 : n + 1;
  const grades = showGrades();
  gradeButtons.forEach((b, i) => { b.textContent = grades ? (i % n) + 1 : notes[i % n]; b.hidden = i >= shown; });
  gradeButtons[0].parentElement.classList.toggle('three', n === 5 || n === 8);
}
// Any change of these settings stops the game, as Stop does (the question cleared; the score stays until the next Play).
scaleSel.addEventListener('change', () => { renderGrades(); stopGame(); });
tonicSel.addEventListener('change', () => { renderGrades(); stopGame(); });
modeSel.addEventListener('change', () => { renderGrades(); stopGame(); });
document.getElementById('gradeShow').addEventListener('change', renderGrades);
notesSel.addEventListener('change', () => { renderHint(); stopGame(); renderSeqDots(); });
window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) { renderRoots(); renderGrades(); } });
I18N.onChange(() => { renderRoots(); renderGrades(); });
renderRoots();
renderGrades();

// ---------- Settings line (short screens, see style.css) ----------
// The values of the settings shown for the exercise, in one line; tapping it shows the settings under it, tapping it
// again or anywhere else (or Esc) hides them.
const settingsEl = document.getElementById('settings'), settingsSum = document.getElementById('settingsSum');
function summarizeSettings() {
  const row = [...settingsEl.children].find((r) => !r.hidden);
  const parts = [];
  for (const f of row?.querySelectorAll('.field') ?? []) {
    if (getComputedStyle(f).display === 'none') continue;   // Difficulty, outside Chords
    const sel = f.querySelector('select');
    if (sel?.disabled) continue;   // Mode, for the chromatic
    if (sel === notesSel) { parts.push(t('notesN', { n: +sel.value })); continue; }   // "3 notes", not a bare "3"
    if (sel) { parts.push(sel.selectedOptions[0]?.textContent.trim()); continue; }
    const label = f.querySelector('input:checked')?.closest('label');
    const shown = label && [...label.querySelectorAll('span')].find((s) => getComputedStyle(s).display !== 'none');
    if (label) parts.push((shown ?? label).textContent.trim());
  }
  document.getElementById('settingsText').textContent = parts.filter(Boolean).join(', ');
}
function openSettings(open) {
  settingsEl.toggleAttribute('data-open', open);
  settingsSum.setAttribute('aria-expanded', open);
}
settingsSum.addEventListener('click', () => openSettings(!settingsEl.hasAttribute('data-open')));
settingsEl.addEventListener('change', summarizeSettings);   // after the controls' own handlers (bubbling)
document.addEventListener('pointerdown', (e) => {
  if (settingsEl.hasAttribute('data-open') && !settingsEl.contains(e.target) && !settingsSum.contains(e.target)) openSettings(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settingsEl.hasAttribute('data-open')) { openSettings(false); settingsSum.focus(); }
});
I18N.onChange(summarizeSettings);

// ---------- Sound ----------
const NOTE_S = 1.8, GAP_S = 0.15;
const SECOND_AFTER_S = 0.95;   // intervals, one after the other: the second note starts while the first still rings
const NEXT_AFTER_S = 0.8;      // grades and intervals: pause before the next question, after a right answer
let ctx = null, out = null, shellVol = 1, voices = [];
let listenFrom = 0;   // audio time when the last note played here has died away: the microphone is judged only after it
let noteFrom = 0;     // audio time when the last note played here starts (see freezeTune)
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain();
    out.gain.value = shellVol;
    out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume();
  return ctx;
}
// The tonic's button (the first one) is highlighted while the tonic sounds.
let tonicTimer = 0, scaleTimers = [];   // timers that light the buttons of the sounding notes
const lightTonic = (on) => gradeButtons[0].classList.toggle('sounding', on);
function silence() {
  clearTimeout(tonicTimer);
  lightTonic(false);
  scaleTimers.forEach(clearTimeout);
  scaleTimers = [];
  gradeButtons.forEach((b) => b.classList.remove('sounding'));
  for (const v of voices) { try { v.stop(); } catch {} }
  voices = [];
}
function playNote(midi, at, level = 0.4, dur = NOTE_S) {
  const osc = ctx.createOscillator(), env = ctx.createGain();
  osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06])));
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + dur);
  Object.assign(osc, { from: at, to: at + MUTE_S });   // the microphone is muted for its first MUTE_S (micMuted)
  voices.push(osc);
  listenFrom = Math.max(listenFrom, at + dur);
  noteFrom = Math.max(noteFrom, at);
}
// The microphone is muted (taken as silence: no level, no pitch) for the first MUTE_S of a note played here, so that it
// does not hear the speakers' attack. A silenced note no longer counts (silence() empties `voices`).
const MUTE_S = 0.25;
const micMuted = () => voices.some((v) => v.from <= ctx.currentTime && ctx.currentTime < v.to);

// ---------- Drone: the tonic (Modes: the root note), one octave below, and the octave under it, held while the button is on (Tonal grades and Modes) ----------
const droneBtn = document.getElementById('drone');
let drone = null;   // { oscs, env } while sounding
function startDrone() {
  audio();
  const env = ctx.createGain();
  const wave = ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06]));
  // the drone's note at 80 % of the level of the octave below it
  const oscs = [[1, 0.8], [0.5, 1]].map(([f, level]) => {
    const osc = ctx.createOscillator(), gain = new GainNode(ctx, { gain: level });
    osc.setPeriodicWave(wave);
    osc.frequency.value = droneHz() * f;
    osc.connect(gain).connect(env);
    osc.start();
    return osc;
  });
  env.gain.setValueAtTime(0, ctx.currentTime);
  env.gain.linearRampToValueAtTime(0.075, ctx.currentTime + 0.1);   // -6 dB from the first level (0.15), the lower octave
  env.connect(out);
  drone = { oscs, env };
}
function stopDrone() {
  if (!drone) return;
  drone.env.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  for (const osc of drone.oscs) osc.stop(ctx.currentTime + 0.2);
  drone = null;
}
function setDrone(on) {
  stopDrone();
  if (on) startDrone();
  droneBtn.setAttribute('aria-pressed', String(on));
  droneCutBtn.disabled = !on;   // the cut only with the drone on; off with it
  if (!on) droneCutBtn.setAttribute('aria-pressed', 'false');
  routeMic();   // the cut follows the drone (on / off, new tonic)
}

// Drone cut (filter button right of Drone, enabled with the drone): the microphone input goes through a steep
// high-pass before the analyser: a Butterworth of order 2 × DRONE_CUT_STAGES (2nd-order stages with the Butterworth Qs,
// 12 dB/octave each: 72 dB/octave in all, flat above the cut-off), cutting the drone's fundamental (about 60 dB) so that the pitch detection hears the voice or instrument, not the drone from the speakers. The cut-off
// is a minor 7th above the drone, just under the central tonic: the notes of the drone's octave are cut as well, so
// answer from the central tonic up (any octave counts). The drone's upper harmonics (from the central tonic) pass.
const droneCutBtn = document.getElementById('droneCut');
const DRONE_CUT_STAGES = 6, DRONE_CUT_SEMITONES = 10;
// Q of stage k of a Butterworth high-pass of order 2n: 1 / (2 cos((2k + 1) π / 4n))
const DRONE_CUT_Q = Array.from({ length: DRONE_CUT_STAGES }, (_, k) => 1 / (2 * Math.cos((2 * k + 1) * Math.PI / (4 * DRONE_CUT_STAGES))));
const droneHz = () => 440 * 2 ** (((exercise === 'maqam' ? 60 + +rootSel.value : tonicMidi()) - 12 - 69) / 12);   // Modes: under its root (C4..B4)
function routeMic() {
  if (!mic) return;
  mic.src.disconnect();
  for (const f of mic.cut) f.disconnect();
  if (droneCutBtn.getAttribute('aria-pressed') === 'true' && drone) {
    const hz = droneHz() * 2 ** (DRONE_CUT_SEMITONES / 12);
    let node = mic.src;
    for (const f of mic.cut) { f.frequency.value = hz; node = node.connect(f); }
    node.connect(mic.analyser);
  } else mic.src.connect(mic.analyser);
}
droneCutBtn.addEventListener('click', () => {
  droneCutBtn.setAttribute('aria-pressed', String(droneCutBtn.getAttribute('aria-pressed') !== 'true'));
  routeMic();
});
droneBtn.addEventListener('click', () => setDrone(!drone));

// ---------- Microphone: on / off, with its level under the score ----------
// The input goes to an analyser only (never to the speakers). Raw signal: no echo cancellation, noise suppression or
// automatic gain, which would bend the level (and later the pitch).
const micBtn = document.getElementById('mic');
const micLevel = document.getElementById('micLevel'), micFill = micLevel.firstElementChild;
let mic = null;   // { stream, src, analyser, cut, buf, raf } while on
const MIC_FLOOR_DB = -60;   // the empty bar
const micBarLevel = (rms) => Math.min(1, Math.max(0, 1 - 20 * Math.log10(rms || 1e-6) / MIC_FLOOR_DB));   // 0..1 of the bar
async function setMic(on) {
  if (!on) {
    if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach((t) => t.stop()); mic.src.disconnect(); mic.cut.forEach((f) => f.disconnect()); mic = null; }
    micLevel.classList.remove('on');
    micFill.style.setProperty('--lvl', '0%');
    tuneMeter.classList.remove('on');
    tuneBall.hidden = true;
    micBtn.setAttribute('aria-pressed', 'false');
    return;
  }
  if (mic) return;
  micBtn.setAttribute('aria-pressed', 'true');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch {
    micBtn.setAttribute('aria-pressed', 'false');   // refused or no microphone: back to off
    return;
  }
  if (micBtn.getAttribute('aria-pressed') !== 'true') { stream.getTracks().forEach((t) => t.stop()); return; }   // turned off while asking
  audio();
  const src = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  // the drone cut's filters (see routeMic): connected between the source and the analyser while it is on
  const cut = DRONE_CUT_Q.map((q) => new BiquadFilterNode(ctx, { type: 'highpass', Q: 20 * Math.log10(q) }));   // Web Audio: Q in dB for high-pass
  mic = { stream, src, analyser, cut, buf: new Float32Array(analyser.fftSize), raf: 0 };
  routeMic();
  micLevel.classList.add('on');
  tuneMeter.classList.add('on');
  let shown = 0;   // falls back slowly, rises at once
  const draw = () => {
    if (!mic) return;
    analyser.getFloatTimeDomainData(mic.buf);
    let sum = 0;
    const muted = micMuted();
    if (!muted) for (const v of mic.buf) sum += v * v;
    const rms = Math.sqrt(sum / mic.buf.length);
    shown = Math.max(micBarLevel(rms), shown - 0.02);
    micFill.style.setProperty('--lvl', (shown * 100).toFixed(1) + '%');
    micLevel.classList.toggle('low', shown < GATE_LEVEL);   // red: too soft to be heard as a note
    const f = rms >= MIC_RMS_GATE ? yinPitch(mic.buf, ctx.sampleRate) : 0;
    micHear(f);
    showTune(f, muted);
    mic.raf = requestAnimationFrame(draw);
  };
  draw();
}
micBtn.addEventListener('click', () => setMic(micBtn.getAttribute('aria-pressed') !== 'true'));

// Pitch of the microphone input: YIN, as in the drone's tuner (see drone/app.js). Returns Hz or 0.
const MIC_MIN_HZ = 50, MIC_MAX_HZ = 2000, MIC_RMS_GATE = 0.01, MIC_YIN_THRESHOLD = 0.12;
// Under MIC_RMS_GATE no pitch is looked for (silence): its place on the level bar is marked, and the bar is red under it.
const GATE_LEVEL = micBarLevel(MIC_RMS_GATE);
micLevel.style.setProperty('--gate', (GATE_LEVEL * 100).toFixed(1) + '%');
function yinPitch(buf, sampleRate) {
  const half = buf.length >> 1;
  const minTau = Math.max(2, Math.floor(sampleRate / MIC_MAX_HZ));
  const maxTau = Math.min(half - 1, Math.floor(sampleRate / MIC_MIN_HZ));
  const d = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < half; i++) { const x = buf[i] - buf[i + tau]; sum += x * x; }
    d[tau] = sum;
  }
  let run = 0;
  for (let tau = 1; tau <= maxTau; tau++) { run += d[tau]; d[tau] = run ? (d[tau] * tau) / run : 1; }
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (d[t] < MIC_YIN_THRESHOLD) {
      while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
      tau = t; break;
    }
  }
  if (tau < 0) return 0;
  let better = tau;
  if (tau > 1 && tau < maxTau) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const den = a - 2 * b + c;
    if (den) better = tau + (a - c) / (2 * den);
  }
  return sampleRate / better;
}

// Answering by voice or instrument (Tonal grades, mic on): once the note to guess has died away, a note held steady
// (within MIC_CENTS of the same semitone, A = 440 Hz) for MIC_HOLD_MS is the answer, in any octave from 2 to 5
// (C2 to B5, MIDI 36..83). It counts as if its button was pressed: the button lights green or red, the note is played
// back; a note outside the scale is just wrong. Dropouts of the detector shorter than MIC_GAP_MS do not break a note.
// The same held note is judged once: the next answer needs silence or another note first.
const MIC_HOLD_MS = 200, MIC_CENTS = 20, MIC_GAP_MS = 80, MIC_LOW = 36, MIC_HIGH = 83;

// Intonation bar (mic on, above the level bar, as the tap meter of ../rhythm): the heard pitch against the note to
// guess, in cents, the octave ignored (wrapped to ±600). Its half width is TUNE_SPAN; zones: green within ±TUNE_GOOD,
// yellow up to ±MIC_CENTS (still taken as that note), red beyond. Further than TUNE_SPAN (another note): the ball stops
// at the end of the red. No pitch for TUNE_HIDE_MS, or no question: no ball.
const TUNE_GOOD = 10, TUNE_SPAN = 50, TUNE_HIDE_MS = 250;
const tuneMeter = document.getElementById('tuneMeter'), tuneBall = document.getElementById('tuneBall');
tuneMeter.style.setProperty('--right', (100 * TUNE_GOOD / TUNE_SPAN) + '%');
tuneMeter.style.setProperty('--late', (100 * MIC_CENTS / TUNE_SPAN) + '%');
let tuneLast = 0;   // when a pitch was last shown
// After a guess the ball stays where it was (the intonation of the answer) until the note it sets off starts: the next
// note to guess after a right one, the pressed note after a wrong press (a wrong answer sung: none, it goes on). From
// then the microphone is muted at the start of the note (micMuted): no ball.
let tuneFrozenUntil = 0;   // audio time
const freezeTune = () => { tuneFrozenUntil = noteFrom; };
function showTune(f, muted) {
  if (ctx.currentTime < tuneFrozenUntil) { tuneLast = performance.now(); return; }
  if (muted) { tuneBall.hidden = true; return; }
  const now = performance.now();
  if (!f || exercise !== 'grades' || target === null) {
    if (now - tuneLast > TUNE_HIDE_MS) tuneBall.hidden = true;
    return;
  }
  tuneLast = now;
  let d = (1200 * Math.log2(f / 440) + 6900 - 100 * midiOf(target)) % 1200;
  if (d > 600) d -= 1200; else if (d <= -600) d += 1200;
  tuneBall.hidden = false;
  tuneBall.style.setProperty('--x', (Math.max(-1, Math.min(1, d / TUNE_SPAN)) * 0.94).toFixed(3));   // 0.94: the ball inside the bar
}
let heard = null, heardSince = 0, heardLast = 0, judged = null;   // the steady note (MIDI), since when, last frame; the last one judged
function micHear(f) {
  const now = performance.now();
  let midi = null;
  if (f) {
    const cents = 6900 + 1200 * Math.log2(f / 440);
    midi = Math.round(cents / 100);
    if (Math.abs(cents - midi * 100) > MIC_CENTS) midi = -1;   // between two notes: not steady
  } else if (heard !== null && now - heardLast < MIC_GAP_MS) return;   // a short dropout: keep the note
  if (midi !== heard || midi === -1) { heard = midi; heardSince = now; }
  heardLast = now;
  if (midi === null) { judged = null; return; }
  if (midi === -1 || exercise !== 'grades' || target === null || ctx.currentTime < listenFrom) return;
  if (midi === judged || now - heardSince < MIC_HOLD_MS || midi < MIC_LOW || midi > MIC_HIGH) return;
  judged = midi;
  const pc = midi % 12;
  const degree = Array.from({ length: scaleSize() }, (_, dg) => dg).find((dg) => midiOf(dg) % 12 === pc);
  if (degree === undefined) {   // not in the scale: no button to light
    if (seqMode()) guess(-1, true); else { countMiss(missed); missed = true; setLed('wrong'); }
    return;
  }
  flash(gradeButtons[degree], guess(degree, true));
}

// ---------- Tonal grades: the exercise ----------
// Its notes decay 30 % slower than the other exercises' notes.
const GRADE_NOTE_S = NOTE_S * 1.3;
const gradeNote = (midi, at) => playNote(midi, at, 0.4, GRADE_NOTE_S);
const led = document.getElementById('led');
let target = null;      // note to guess, in scale steps from the central tonic (± scaleSize(): -7..7, pentatonic -5..5…), null: no question yet
let readyAt = 0;        // audio time from which answers count (the new note has started)
// Answer time: from the first start of the question's second note (the note to guess, the interval's second note, the
// maqam's last note; Replay does not restart it) to the right answer.
let askedAt = null;
// The timer under the score: the current question's time since askedAt; after a right answer, that answer's time
// (timerFrozen) until the next question's note starts; 0.00 with no question.
const timerEl = document.getElementById('timer');
let timerFrozen = null;
function tickTimer() {
  let v = 0;
  if (ctx && askedAt !== null && ctx.currentTime >= askedAt) { v = ctx.currentTime - askedAt; timerFrozen = null; }
  else if (timerFrozen !== null) v = timerFrozen;
  const text = v.toFixed(2);
  if (timerEl.textContent !== text) timerEl.textContent = text;
  requestAnimationFrame(tickTimer);
}
requestAnimationFrame(tickTimer);
function setReady(at) { readyAt = at; if (askedAt === null) askedAt = at; }
let missed = false;     // a wrong guess on this question
// Notes are counted in scale steps from the central tonic (below E♭4, see tonicMidi). They span two octaves, from the
// drone's note (an octave below it) to an octave above it: an octave of steps (scaleSize) on each side.
const degreeOf = (k) => { const n = scaleSize(); return ((k % n) + n) % n; };
function midiOf(k) {
  const steps = STEPS[scaleSel.value], n = steps.length, start = modeStart(scaleSel.value, modeSel.selectedIndex);
  return tonicMidi() + 12 * Math.floor(k / n) + (steps[(start + degreeOf(k)) % n] - steps[start] + 12) % 12;
}
let ledTimer = 0;
const LIT_MS = 700;   // how long the green or red light stays before dimming off
function setLed(state) {
  clearTimeout(ledTimer);
  if (state) ledTimer = setTimeout(() => setLed(null), LIT_MS);
  if (state) { led.dataset.state = state; led.setAttribute('aria-label', t(state)); }
  else { delete led.dataset.state; led.removeAttribute('aria-label'); }
}
// An index picked at random, in proportion to the weights.
function pick(weights) {
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  const i = weights.findIndex((w) => (r -= w) < 0);
  return i < 0 ? weights.length - 1 : i;
}
// The next note, from the current one (the central tonic for a first question):
// - direction: going back towards the central tonic weighs 1, going further from it 1 / (1 + distance); at the centre,
//   up and down are even. At the ends of the range only the way back is left.
// - interval: its weight is 1 / length in steps (a second 1, a third 1/2, … an octave 1/7). No unison.
function newTarget() {
  const span = scaleSize();   // steps on each side of the central tonic
  const from = target ?? 0;
  const away = 1 / (1 + Math.abs(from));
  const dirs = [1, -1].filter((d) => Math.abs(from + d) <= span);
  const dir = dirs[pick(dirs.map((d) => (d * from < 0 ? 1 : away)))];
  const room = span - dir * from;   // steps left in that direction
  const lengths = Array.from({ length: Math.min(room, span) }, (_, i) => i + 1);
  target = from + dir * lengths[pick(lengths.map((n) => 1 / n))];
  missed = false;
}
// Sequences (Notes > 1): each round plays that many notes, chained like single questions (newTarget from the previous
// one); then the user answers them in order, with the buttons (each one sounds its note) or the microphone. Every
// answer flashes blue and moves on to the next note (`target` = the note expected next); once all are answered, the
// round is judged: right, green light and a new sequence; wrong, red light and the same sequence again.
const seqMode = () => +notesSel.value > 1;
let seq = [], seqPos = 0, seqWrong = false;   // the notes (scale steps), the next one to answer, a wrong answer so far
let seqMarks = [];                            // per note: 'right' / 'wrong' once answered (the LED's disks)
// The LED, a horizontal bar of segments (style.css): in a sequence (.seq), one group of segments per note, each lit
// as its note is answered; else one group, lit by the row's state. Shown so in Tonal grades with Notes > 1, even before a game.
const LED_SEGMENTS = 24;   // the LED bar: its segments in all (one group per note of a sequence)
function renderSeqDots() {
  const seqOn = exercise === 'grades' && +notesSel.value > 1, n = seqOn ? +notesSel.value : 1;
  led.classList.toggle('seq', seqOn);
  led.style.setProperty('--n', n);
  // each <i> holds its segments (<b>): LED_SEGMENTS shared out, at least 2 a note
  if (led.dataset.n !== String(n)) {
    const segs = Math.max(2, Math.round(LED_SEGMENTS / n));
    led.replaceChildren(...Array.from({ length: n }, () => {
      const group = document.createElement('i');
      group.append(...Array.from({ length: segs }, () => document.createElement('b')));
      return group;
    }));
    led.dataset.n = n;
  }
  [...led.children].forEach((d, i) => { if (seqOn && seqMarks[i]) d.dataset.state = seqMarks[i]; else delete d.dataset.state; });
}
const clearMarks = () => { seqMarks = []; renderSeqDots(); };
const SEQ_STEP_S = 0.65, SEQ_NOTE_S = 1.2;    // from one note of a sequence to the next; how long each one rings
const SEQ_AGAIN_S = 1;                        // after the last answer: pause before the next or the same sequence
function newSequence() {
  if (seq.length) target = seq[seq.length - 1];   // the new sequence goes on from the last one
  seq = Array.from({ length: +notesSel.value }, () => { newTarget(); return target; });
  restartSequence();
  missed = false;
}
function restartSequence() { seqPos = 0; seqWrong = false; target = seq[0]; }
// The sequence from `at` (with the tonic first if `tonic`); answers count from its last note.
function playSequence(at, tonic = false) {
  let from = at;
  if (tonic) {
    gradeNote(midiOf(0), at);
    lightTonic(true);
    from = at + (NOTE_S + GAP_S) / 2;
    tonicTimer = setTimeout(() => lightTonic(false), (from - ctx.currentTime) * 1000);
  }
  scaleTimers.push(setTimeout(clearMarks, Math.max(0, at - ctx.currentTime) * 1000));   // the last round's marks stay until then
  seq.forEach((k, i) => playNote(midiOf(k), from + i * SEQ_STEP_S, 0.4, SEQ_NOTE_S));
  setReady(from + (seq.length - 1) * SEQ_STEP_S);
}
// One answer of a sequence (`degree` -1: a sung note outside the scale). Returns the button's flash state.
function seqAnswer(degree, k, at, fromMic) {
  if (!fromMic) gradeNote(midiOf(k), at);   // the pressed note sounds (not a sung one: you just sang it)
  const right = degree === degreeOf(seq[seqPos]);
  if (!right) { countMiss(missed); missed = seqWrong = true; }   // the round is wrong: counted at once
  seqMarks[seqPos] = right ? 'right' : 'wrong';
  renderSeqDots();
  freezeTune();
  if (++seqPos < seq.length) { target = seq[seqPos]; return 'given'; }
  const again = at + SEQ_AGAIN_S;
  if (seqWrong) {
    missed = true;   // counted at its first wrong note
    setLed('wrong');
    restartSequence();
  } else {
    scoreRight(missed);
    newSequence();
  }
  playSequence(again);
  return 'given';
}
// The tonic, then the note to guess.
// With `scale`, the mode's scale first, upwards from the tonic to its octave (Play), then a pause.
// Each note of the scale lights its button while it sounds; after the scale the note to guess follows directly,
// without the tonic.
const SCALE_STEP_S = 0.35, SCALE_PAUSE_S = 0.8;
function ask(scale = false) {
  audio();
  silence();
  const at = ctx.currentTime + 0.05;
  if (scale) {
    for (let k = 0, n = scaleSize(); k <= n; k++) {
      const t = at + k * SCALE_STEP_S, b = gradeButtons[k];
      playNote(midiOf(k), t, 0.4, GRADE_NOTE_S * 0.7);   // the scale decays 30 % faster than the other notes
      scaleTimers.push(setTimeout(() => b.classList.add('sounding'), (t - ctx.currentTime) * 1000));
      scaleTimers.push(setTimeout(() => b.classList.remove('sounding'), (t + SCALE_STEP_S - ctx.currentTime) * 1000));
    }
    const after = at + scaleSize() * SCALE_STEP_S + SCALE_PAUSE_S;
    if (seqMode()) { playSequence(after); return; }
    setReady(after);
    gradeNote(midiOf(target), readyAt);
    return;
  }
  if (seqMode()) { playSequence(at, true); return; }
  setReady(at + (NOTE_S + GAP_S) / 2);   // the note to guess ~1 s after the tonic, while it still rings
  gradeNote(midiOf(0), at);
  lightTonic(true);
  tonicTimer = setTimeout(() => lightTonic(false), (readyAt - ctx.currentTime) * 1000);
  gradeNote(midiOf(target), readyAt);
}
// Play: a first question, or the current one heard again. `scale`: in Tonal grades, the scale before it (Play).
function play(scale = false) {
  if (exercise === 'dynamics') return;   // nothing to play
  if (exercise === 'intervals2') return playChord();
  if (exercise === 'intervals') return playInterval();
  if (exercise === 'maqam') return playMaqam();
  if (target === null) { if (seqMode()) newSequence(); else newTarget(); }
  else if (seqMode()) restartSequence();   // heard again: answer it from its first note
  setLed(null);
  ask(scale);
}
// Returns 'right' or 'wrong', or nothing when the press is no answer (no question, or it is still starting).
// `fromMic`: the answer was sung or played into the microphone, so a wrong one is not played back.
function guess(degree, fromMic = false) {
  audio();
  if (ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  // The pressed degree sounds in the octave nearest to the note to guess (the central one with no question), even
  // just outside the exercise's two octaves.
  const near = target ?? 0;
  const k = [-2, -1, 0, 1, 2].map((o) => o * scaleSize() + degree)
    .reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
  if (target === null) { gradeNote(midiOf(k), at); return; }   // no question: the buttons just sound their note
  if (seqMode()) return seqAnswer(degree, k, at, fromMic);
  if (degree !== degreeOf(target)) {
    countMiss(missed); missed = true;
    setLed('wrong');
    if (!fromMic) gradeNote(midiOf(k), at);   // a wrong answer sounds, to compare (not one from the mic: you just played it)
    freezeTune();
    return 'wrong';
  }
  // Right: the answer is not played, the next note follows (as in the intervals).
  scoreRight(missed);
  newTarget();
  setReady(at + NEXT_AFTER_S);
  gradeNote(midiOf(target), readyAt);
  freezeTune();
  return 'right';
}
// A right answer: green light, and the question counts (as right only if guessed at the first press).
// A question counts as asked and wrong at its first miss (a wrong answer, or a wrong note in a sequence's round), not
// when it is at last answered right: the red cross goes up at once. `wasMissed`: already counted.
function countMiss(wasMissed) {
  if (wasMissed) return;
  scores[exercise][1]++;
  showScore();
}
// A right answer: counted as right if never missed (a missed one was counted by countMiss).
function scoreRight(wasMissed) {
  if (askedAt !== null) {
    const tm = times[exercise];
    timerFrozen = Math.max(0, ctx.currentTime - askedAt);   // the timer shows it until the next question's note starts
    tm[0] += timerFrozen; tm[1]++;
  }
  askedAt = null;
  setLed('right');
  const score = scores[exercise];
  if (!wasMissed) { score[0]++; score[1]++; }
  showScore();
}

// ---------- Intervals: the exercise ----------
// Two chromatic notes within the same two octaves as the grades, up to an octave apart, upwards or downwards; every
// interval (1 to 12 semitones) is equally likely.
let harmonic = false;   // the Play style toggle of the shown tab: notes one after the other, or together
const harmonicOf = { intervals: false, intervals2: true };   // each tab's own choice; Chords starts on Chord
let pair = null;   // { first (midi), size (semitones), dir (1 up, -1 down), missed }, null: no question yet
const randomInt = (n) => Math.floor(Math.random() * n);
// Select (Intervals, Chords, Modes): the answers pressed while it is on are outlined in blue; a run (from Play) asks only
// those, or all of them if none is selected. A button that can be selected has data-pick: the interval in semitones, the
// chord's index in CHORDS, or the Base scale and the mode's index in it. Each exercise keeps its own selection.
const picked = { intervals: new Set(), intervals2: new Set(), maqam: new Set() };
let runSizes = [], runChords = [], runModes = [];   // the selection when the run started
const selectBtn = document.getElementById('selectBtn');
const selecting = () => selectBtn.getAttribute('aria-pressed') === 'true';
const answersOf = (ex) => document.querySelector(`#panel-${ex} .answers`);
// The outlines, after a press or when the buttons are rebuilt (difficulty, Base scale, language).
function renderSelection() {
  for (const [ex, set] of Object.entries(picked)) {
    const buttons = [...answersOf(ex).querySelectorAll('[data-pick]')];
    for (const b of buttons) b.classList.toggle('sel', set.has(b.dataset.pick));
    answersOf(ex).classList.toggle('has-sel', buttons.some((b) => set.has(b.dataset.pick)));   // the others turn gray (style.css)
  }
}
function setSelecting(on) {
  selectBtn.setAttribute('aria-pressed', on);
  for (const ex of Object.keys(picked)) answersOf(ex).classList.toggle('selecting', on);   // the buttons glow (style.css)
}
function togglePick(ex, b) {
  const key = b.dataset.pick;
  picked[ex][picked[ex].has(key) ? 'delete' : 'add'](key);
  renderSelection();
}
selectBtn.addEventListener('click', () => { setSelecting(!selecting()); if (selecting()) clearPick(); });
function newPair() {
  const size = runSizes.length ? runSizes[randomInt(runSizes.length)] : 1 + randomInt(12), dir = Math.random() < 0.5 ? 1 : -1;
  const low = 48 + +tonicSel.value + randomInt(24 - size + 1);
  pair = { first: dir > 0 ? low : low + size, size, dir, missed: false };
}
// The two notes from time `at`: together, or one after the other. Answers count once the second one has started.
function askPair(at) {
  const second = harmonic ? at : at + SECOND_AFTER_S;
  playNote(pair.first, at);
  playNote(pair.first + pair.dir * pair.size, second);
  setReady(second);
}
function playInterval() {
  audio();
  silence();
  if (!pair) { runSizes = [...picked.intervals].map(Number); newPair(); }
  setLed(null);
  askPair(ctx.currentTime + 0.05);
}
// Returns 'right' or 'wrong', or nothing when the press does not count (no question yet, or it is still starting).
function guessInterval(size) {
  audio();
  if (!pair || ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  if (size !== pair.size) {
    countMiss(pair.missed); pair.missed = true;
    setLed('wrong');
    // The pressed interval, from the same first note and in the same way as the question, to compare.
    playNote(pair.first, at);
    playNote(pair.first + pair.dir * size, harmonic ? at : at + SECOND_AFTER_S);
    return 'wrong';
  }
  // Right: the answer is not played, the next question follows.
  scoreRight(pair.missed);
  newPair();
  askPair(at + NEXT_AFTER_S);
  return 'right';
}
document.getElementById('playing').addEventListener('change', (e) => { harmonic = harmonicOf[exercise] = e.target.value === 'harmonic'; });
// A pressed answer lights up at once and fades back (.flash, a CSS animation restarted on every press):
// green if right, red if wrong (data-state), amber if the press did not count.
function flash(b, state) {
  b.classList.remove('flash');
  void b.offsetWidth;   // reflow, so that re-adding the class restarts the animation
  if (state) b.dataset.state = state; else delete b.dataset.state;
  b.classList.add('flash');
}
// Done: the class goes, otherwise the animation would play again whenever its tab is shown (display: none and back
// restarts CSS animations).
document.addEventListener('animationend', (e) => { if (e.animationName === 'answer-flash') e.target.classList.remove('flash'); });
document.querySelectorAll('#panel-intervals .answers .btn').forEach((b, i) => {
  b.dataset.pick = i + 1;
  b.addEventListener('click', () => {
    if (selecting()) { togglePick('intervals', b); return; }   // Select: the press (un)selects, it does not answer
    flash(b, guessInterval(i + 1));
  });
});

// ---------- Chords (tab-intervals2): the exercise ----------
// One of the chords of the buttons, at random, on a random root: the root in octave 2 (C2..B2) as the bass, and above
// it the chord's notes in a random inversion, within octaves 3 and 4 (C3..B4) but for the top note, which may go up to
// B5. Its notes are played one after the other upwards (Arpeggio, the Melodic option of the Play style) or together
// (Harmonic).
// Semitones from the root, in button order:
const CHORDS = [
  [0, 3, 7, 10],          // m7
  [0, 3, 7, 10, 14],      // m9
  [0, 3, 7, 10, 14, 17],  // m11
  [0, 3, 6, 10],          // m7♭5
  [0, 4, 7, 10],          // 7
  [0, 4, 7, 10, 14],      // 9
  [0, 4, 7, 10, 18],      // 7♯11
  [0, 4, 7, 10, 13],      // 7♭9
  [0, 4, 10, 20],         // 7♭13 (no fifth, which would clash with the ♭13)
  [0, 5, 7, 10],          // 7sus4
  [0, 4, 7, 11],          // Δ = maj7
  [0, 3, 7, 11],          // mΔ = m(maj7)
  [0, 4, 6, 11],          // Δ♭5 = maj7♭5
  [0, 3, 6, 9],           // dim7
  [0, 4, 10, 15, 20],     // alt = 7alt (♯9, ♭13)
  [0, 4, 8, 11],          // Δ♯5 = maj7♯5, the III of harmonic minor (Tetrachords only)
  [0, 3, 6],              // dim (triads: Triads only)
  [0, 3, 7],              // m
  [0, 4, 7],              // M
  [0, 4, 8],              // aug
];
const ARP_S = 0.3;   // Arpeggio: from one note to the next
const CHORD_NOTE_S = NOTE_S * 2;   // chord notes ring twice as long as the other exercises' notes
const BASS_LOW = 36, VOICE_LOW = 48, VOICE_HIGH = 71, TOP_HIGH = 83;   // C2 (bass octave), C3..B4 (the voicing), B5 (its top note)
// chord: { pc (root, 0 = C), index (in CHORDS), inv (inversion), oct (octave choice), missed }, null: no question yet
let chord = null;
// Difficulty: the chords a question can use, and the layout of their buttons: rows of groups of CHORDS indices.
// Simple is one row, Medium adds a second row with its chords, Hard has them all by family. Tetrachords: the seventh
// chords of the major scale (Δ, m7, 7, m7♭5) and of the harmonic minor (mΔ, m7♭5, Δ♯5, m7, 7, Δ, dim7).
const CHORD_LABELS = ['m7', 'm9', 'm11', 'm7♭\uFE0E5', '7', '9', '♯\uFE0E11', '♭\uFE0E9', '♭\uFE0E13', '7sus4', 'Δ', 'mΔ', 'Δ♭\uFE0E5', 'dim7', 'alt', 'Δ♯\uFE0E5', 'dim', 'm', 'M', 'aug'];
const SIMPLE_ROW = [[0, 3], [4], [10]];                // m7 m7♭5 | 7 | Δ
const LAYOUTS = {
  simple: [SIMPLE_ROW],
  medium: [SIMPLE_ROW, [[13, 6], [5, 14]]],           // + dim7 ♯11 | 9 alt
  hard: [[[0, 1, 2, 3]], [[4, 5, 6, 7, 8, 9]], [[10, 11, 12], [13, 14]]],
  triads: [[[16, 17], [18, 19]]],                    // dim m | M aug: the triads of major and harmonic minor
  tetrachords: [[[13, 3], [0, 11]], [[4, 10], [15]]],   // dim7 m7♭5 | m7 mΔ, then 7 Δ | Δ♯5
  ext1: [[[0, 11], [4, 10]]],                         // m7 mΔ | 7 Δ, each with one extension (EXTENSIONS)
  ext2: [[[0, 11], [4, 10]]],                         // the same, with two
};
// Extensions (1) and (2): one or two extension notes on the chord, in semitones above the root, with their button labels.
// The answer takes two steps: the chord, then the extensions (in any order).
const EXTENSIONS = [[14, '9'], [13, '♭\uFE0E9'], [17, '11'], [18, '♯\uFE0E11'], [21, '13'], [20, '♭\uFE0E13']];
// Only the common extended chords of the major and harmonic minor scales (their usual tensions, by CHORDS index):
// major: IΔ 9 13, ii m7 9 11, iii m7 11, IVΔ 9 ♯11 13, V7 9 13, vi m7 9 11; harmonic minor: i mΔ 9 11, iv m7 9 13,
// V7 ♭9 ♭13, VIΔ ♯11 13.
const CHORD_EXTS = { 0: [14, 17, 21], 11: [14, 17], 4: [14, 13, 21, 20], 10: [14, 18, 21] };   // m7, mΔ, 7, Δ
// Extensions (2): the common pairs, from the same chords of the same scales (ii m7 9 11 13, vi m7 9 11, iv m7 9 13;
// i mΔ 9 11; V7 9 13 in major, ♭9 ♭13 in harmonic minor; IΔ 9 13, IVΔ 9 ♯11 13, VIΔ ♯11 13).
const CHORD_EXTS2 = {
  0: [[14, 17], [14, 21], [17, 21]],    // m7: m11, m13, m7 11 13
  11: [[14, 17]],                       // mΔ: mΔ9 11
  4: [[14, 21], [13, 20]],              // 7: 13 (9), 7♭9♭13
  10: [[14, 21], [14, 18], [18, 21]],   // Δ: Δ13 (9), Δ9♯11, Δ13♯11
};
const extCount = () => ({ ext1: 1, ext2: 2 })[difficultySel.value] ?? 0;
const withExt = () => extCount() > 0;
const difficultySel = document.getElementById('difficulty');
const chordPool = () => LAYOUTS[difficultySel.value].flat(2);
// Root (#rootBtn, toggle left of Play, Chords only; on by default, saved as `bass`): the root in the bass octave under
// the chord, or not. A change counts from the next time a chord is played.
const bassBtn = document.getElementById('rootBtn');
let bassOn = true;
const noBass = () => !bassOn;
const renderBass = () => bassBtn.setAttribute('aria-pressed', String(bassOn));
bassBtn.addEventListener('click', () => { bassOn = !bassOn; renderBass(); savePrefs(); });
function newChord() {
  const all = chordPool(), chosenOnes = all.filter((i) => runChords.includes(i));
  const pool = chosenOnes.length ? chosenOnes : all, index = pool[randomInt(pool.length)];
  chord = { pc: randomInt(12), index, inv: randomInt(CHORDS[index].length), oct: Math.random(), missed: false };
  if (withExt()) {
    const choices = extCount() === 2 ? CHORD_EXTS2[index] : CHORD_EXTS[index].map((n) => [n]);
    chord.exts = choices[randomInt(choices.length)];
  }
  clearPick();
}
// The notes (MIDI) of chord `index` on the question's root, in its inversion: the bass, then the chord's notes from
// its inv-th note, each the nearest above the previous one. Of the octaves where they fit (see below), the question's
// `oct` (0..1) picks one; if none does, the notes too high are folded down.
// Extensions (1) and (2): the extensions `exts` (the question's by default) come after the chord's notes; the inversion
// is always one of the chord's own notes, never an extension.
function voicing(index, exts = chord.exts) {
  const tones = [...CHORDS[index], ...(withExt() && exts ? exts : [])].map((n) => (chord.pc + n) % 12);
  const k = chord.inv % CHORDS[index].length;
  const order = [...tones.slice(k), ...tones.slice(0, k)];
  const rel = [order[0]];
  for (const pc of order.slice(1)) { const prev = rel[rel.length - 1]; rel.push(prev + ((pc - prev % 12 + 12) % 12 || 12)); }
  // The C of each octave from which the voicing fits (rel[0] is 0..11, VOICE_LOW a C): all notes up to VOICE_HIGH but
  // the top one, up to TOP_HIGH.
  const fits = (base) => base + rel[rel.length - 1] <= TOP_HIGH && (rel.length < 2 || base + rel[rel.length - 2] <= VOICE_HIGH);
  const starts = [];
  for (let base = VOICE_LOW; fits(base); base += 12) starts.push(base);
  const bass = noBass() ? [] : [BASS_LOW + chord.pc];
  if (starts.length) return [...bass, ...rel.map((n) => starts[Math.floor(chord.oct * starts.length)] + n)];
  // Too wide: the lowest note in octave 3; the top note stays if it is within TOP_HIGH, and the other notes above
  // VOICE_HIGH go an octave down. They land in the octave under VOICE_HIGH, still above the lowest note (which is under
  // it by more than an octave), so the inversion stays the same, in an open voicing.
  const top = VOICE_LOW + rel[rel.length - 1];
  const up = rel.map((n) => {
    let m = VOICE_LOW + n;
    if (m === top && m <= TOP_HIGH) return m;
    while (m > VOICE_HIGH) m -= 12;
    return m;
  });
  return [...bass, ...up.sort((x, y) => x - y)];
}
// Chord `index` from time `at`, as voiced above. Returns when its last note starts. Together, the notes are softer,
// so that the chord is about as loud as one note of the arpeggio.
function playChordAt(index, at, notes = voicing(index)) {   // `notes`: e.g. other extensions (pickAnswer)
  const level = harmonic ? Math.min(0.4, 0.9 / notes.length) : 0.4;
  if (harmonic) { notes.forEach((n) => playNote(n, at, level, CHORD_NOTE_S)); return at; }
  // Arpeggio: the bass sounds with the first note above it and rings twice as long, under the whole arpeggio (no bass:
  // all the notes one after the other).
  const [bass, ...upper] = noBass() ? [null, ...notes] : notes;
  if (bass !== null) playNote(bass, at, level, CHORD_NOTE_S * 2);
  upper.forEach((n, i) => playNote(n, at + i * ARP_S, level, CHORD_NOTE_S));
  return at + (upper.length - 1) * ARP_S;
}
const askChord = (at) => setReady(playChordAt(chord.index, at));
function playChord() {
  audio();
  silence();
  if (!chord) { runChords = [...picked.intervals2].map(Number); newChord(); }
  setLed(null);
  askChord(ctx.currentTime + 0.05);
}
// Returns 'right' or 'wrong', or nothing when the press does not count (no question yet, or it is still starting).
function guessChord(index) {
  audio();
  if (!chord || ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  if (index !== chord.index) {
    countMiss(chord.missed); chord.missed = true;
    setLed('wrong');
    playChordAt(index, at);   // the pressed chord, on the same root and in the same way, to compare
    return 'wrong';
  }
  scoreRight(chord.missed);
  newChord();
  askChord(at + NEXT_AFTER_S);
  return 'right';
}
// Extensions (1) and (2): the buttons are toggles, one chord (radio in its row) and as many extensions as asked (a
// further one replaces the oldest; radio with one). They stay pressed until the answer is complete, then it is judged
// as a whole: right, green and the next chord; wrong, red (missed), the chord answered sounds on the same root to
// compare, and the toggles are released. Presses with no question, or while it is still starting, do not count.
let chosen = { chord: null, exts: [] };
function renderPick() {
  for (const b of chordAnswers.querySelectorAll('.btn')) {
    const on = b.dataset.ext != null ? chosen.exts.includes(+b.dataset.ext) : chosen.chord === +b.dataset.chord;
    if (withExt()) b.setAttribute('aria-pressed', String(on)); else b.removeAttribute('aria-pressed');
  }
}
function clearPick() { chosen = { chord: null, exts: [] }; renderPick(); }
function pickAnswer(b) {
  audio();
  if (!chord || ctx.currentTime < readyAt) { flash(b); return; }
  if (b.dataset.ext != null) {
    const n = +b.dataset.ext;
    if (chosen.exts.includes(n)) chosen.exts = chosen.exts.filter((x) => x !== n);   // pressed again: released
    else { chosen.exts.push(n); if (chosen.exts.length > extCount()) chosen.exts.shift(); }
  } else {
    const i = +b.dataset.chord;
    chosen.chord = chosen.chord === i ? null : i;
  }
  renderPick();
  if (chosen.chord === null || chosen.exts.length < extCount()) return;
  silence();
  const at = ctx.currentTime + 0.02;
  const right = chosen.chord === chord.index && chosen.exts.length === chord.exts.length && chosen.exts.every((x) => chord.exts.includes(x));
  // All the toggled buttons light up together, green or red, released, and fade out together.
  const toggled = [...chordAnswers.querySelectorAll('.btn[aria-pressed="true"]')];
  const lightUp = (state) => { clearPick(); toggled.forEach((tb) => flash(tb, state)); };
  if (!right) {
    countMiss(chord.missed); chord.missed = true;
    setLed('wrong');
    playChordAt(chosen.chord, at, voicing(chosen.chord, chosen.exts));   // the answer, on the same root and inversion
    lightUp('wrong');
    return;
  }
  lightUp('right');
  scoreRight(chord.missed);
  newChord();
  askChord(at + NEXT_AFTER_S);
}
// The answer buttons of the level, each with its chord (data-chord, index in CHORDS); the Extension levels add a row of extensions
// (data-ext, semitones).
const chordAnswers = document.getElementById('chordAnswers');
function onChordButton(b) {
  if (selecting()) { togglePick('intervals2', b); return; }
  if (withExt()) { pickAnswer(b); return; }
  const i = +b.dataset.chord;
  if (!chord) { previewChord(i); flash(b); }
  else flash(b, guessChord(i));
}
// Give up (flag left of Replay, Chords only): the question counts as asked, not right; the buttons of its answer (the
// chord, and its extensions) light up for SOLUTION_MS, answers not counting meanwhile, then the next chord plays.
const giveUpBtn = document.getElementById('giveUp');
const SOLUTION_MS = 2000;
let solutionTimer = 0;
const clearSolution = () => {
  clearTimeout(solutionTimer);
  solutionTimer = 0;
  for (const b of chordAnswers.querySelectorAll('.solution')) b.classList.remove('solution');
};
giveUpBtn.addEventListener('click', () => {
  if (exercise !== 'intervals2' || !chord || solutionTimer) return;
  audio();
  countMiss(chord.missed);   // given up: wrong, unless already counted
  askedAt = null;
  timerFrozen = null;
  setLed(null);
  clearPick();
  readyAt = Infinity;   // no answer counts until the next chord
  for (const b of chordAnswers.querySelectorAll('.btn'))
    if (b.dataset.ext != null ? chord.exts?.includes(+b.dataset.ext) : +b.dataset.chord === chord.index) b.classList.add('solution');
  solutionTimer = setTimeout(() => {
    clearSolution();
    newChord();
    silence();
    askChord(ctx.currentTime + 0.05);
  }, SOLUTION_MS);
});
function applyDifficulty() {
  renderBass();
  renderHint();   // the Extension levels have their own
  chordAnswers.dataset.level = difficultySel.value;   // Hard keeps its groups fused (see style.css)
  chordAnswers.replaceChildren(...LAYOUTS[difficultySel.value].map((groups) => {
    const row = document.createElement('div');
    row.className = 'row';
    for (const group of groups) {
      const kind = document.createElement('div');
      kind.className = 'kind';
      kind.style.setProperty('--n', group.length);   // its share of the row, in the Hard layout
      for (const i of group) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.dataset.chord = i;
        b.dataset.pick = i;
        b.textContent = CHORD_LABELS[i];
        b.addEventListener('click', () => onChordButton(b));
        kind.append(b);
      }
      row.append(kind);
    }
    return row;
  }));
  if (!withExt()) { renderSelection(); return; }
  const row = document.createElement('div');
  row.className = 'row exts';
  for (const [n, label] of EXTENSIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.dataset.ext = n;
    b.textContent = label;
    b.addEventListener('click', () => { if (!selecting()) pickAnswer(b); });   // Select: the chords only
    row.append(b);
  }
  chordAnswers.append(row);
  renderPick();
  renderSelection();
}
difficultySel.addEventListener('change', () => { if (exercise === 'intervals2') resetQuestion(); applyDifficulty(); });   // the current chord may be out of the new set
applyDifficulty();

// ---------- Maqam: the exercise ----------
// The first tetrachord of each maqam, in cents above its root, in the order of the answer buttons; System: Arabic
// (quarter tones) or Turkish (Arel-Ezgi-Uzdilek, in commas of 1/53 octave: B = 4, S = 5, K = 8, T = 9, A = 12/13).
// Turkish, for the ear: a difference of 1 comma cannot be heard, so Rast's K step is played as 7 commas (the next
// step one more), 2 commas from Çârgâh at III; and Uşşak, going down, has its II a comma lower (7 commas, as the K
// step played lower descending), 2 commas from Bûselik. A third item, when there is one: the tetrachord going down,
// if not the same notes as going up.
// Nikriz is played by its first four notes, whose augmented 4th sets it apart.
// Grouped by similarity (one joined group of buttons each): by the 3rd, then by the 2nd, so the tetrachords that are
// easiest to mistake for each other sit side by side. Same groups in both systems where they match.
// Turkish: major 3rd; minor 3rd and perfect 4th (Bûselik, Uşşak, Kürdî); an altered 4th (Nikriz, Saba; Segâh, hidden).
const KOMA = 1200 / 53;
const turkish = (...steps) => steps.reduce((acc, c) => [...acc, acc[acc.length - 1] + c * KOMA], [0]);
const MAQAMS = {
  arabic: [
    [['Rast', [0, 200, 350, 500]], ['Sikah', [0, 150, 350, 550]]],                  // neutral 3rd
    [['Bayati', [0, 150, 300, 500]], ['Saba', [0, 150, 300, 400]]],                 // minor 3rd, neutral 2nd
    [['Nahawand', [0, 200, 300, 500]], ['Kurd', [0, 100, 300, 500]], ['Nikriz', [0, 200, 300, 600]]],   // minor 3rd
    [['Ajam', [0, 200, 400, 500]], ['Hijaz', [0, 100, 400, 500]]],                  // major 3rd
  ],
  turkish: [
    [['Rast', turkish(9, 7, 6)], ['Çârgâh', turkish(9, 9, 4)], ['Hicaz', turkish(5, 12, 5)]],   // T K S (K as 7), T T B, S A S: major 3rd
    [['Bûselik', turkish(9, 4, 9)], ['Uşşak', turkish(8, 5, 9), turkish(7, 6, 9)], ['Kürdî', turkish(4, 9, 9)]],   // T B T, K S T (down: II as 7), B T T: minor 3rd, perfect 4th
    // Segâh S T T (5 9 9), played 7 7 9: its II 2 commas higher (7 above the root, 3 above Kürdî's), else it would be
    // Kürdî a comma higher all along; III and IV as in theory. Nikriz T B A (S), Saba K S S: the altered 4th (a comma
    // over, augmented, diminished)
    // Segâh hidden for the moment (its intervals to be settled; to show it again, put the entry back first in the row):
    // ['Segâh', turkish(7, 7, 9)],
    [['Nikriz', turkish(9, 4, 13)], ['Saba', turkish(8, 5, 5)]],
  ],
};
// Base scale (Modes tab): the base scales of Tonal grades (MODES in ../scales/scales.js), then, after a line, the
// maqam systems (a "Maqam" group: Arabic, Turkish). Major by default. Rebuilt with the language, keeping the choice.
const modesScaleSel = document.getElementById('modesScale');
const MODES_NOT_OFFERED = ['diminished', 'chromatic'];   // base scales left out of Modes' list (chromatic: one mode, nothing to guess)
function renderModesScales() {
  const v = modesScaleSel.value || 'major';   // (a saved scale no longer offered: back to major, below)
  const maqams = document.createElement('optgroup');
  maqams.label = 'Maqam';
  maqams.append(...Object.keys(MAQAMS).map((key) => new Option(t(key), key)));
  modesScaleSel.replaceChildren(...Object.keys(MODES).filter((key) => !MODES_NOT_OFFERED.includes(key)).map((key) => new Option(t(key), key)), document.createElement('hr'), maqams);
  modesScaleSel.value = v;
  if (!modesScaleSel.value) modesScaleSel.value = 'major';
}
renderModesScales();
I18N.onChange(renderModesScales);
// A western base scale: its modes (the Mode list of Tonal grades, MODES), each played on a whole octave, in cents
// above the root (the steps of the base scale from the mode's starting grade, then the octave). A scale with one mode
// (chromatic, not offered in the list) would have one button, named after the scale. Split into rows of 4 at most (7 modes: 4 + 3), in MODES order.
function westernModes(scale) {
  const steps = STEPS[scale], n = steps.length, keys = MODES[scale];
  const modes = keys.map((key, mode) => {
    const start = modeStart(scale, mode);
    const up = steps.map((_, i) => ((steps[(start + i) % n] - steps[start] + 12) % 12) * 100);
    return [keys.length > 1 ? t(key) : t(scale), [...up, 1200]];
  });
  const rows = [];
  for (let i = 0; i < modes.length; i += 4) rows.push(modes.slice(i, i + 4));
  return rows;
}
const isMaqam = () => modesScaleSel.value in MAQAMS;   // Base scale: a maqam system, else a western base scale
// The answers of the Base scale, by group (one .kind each): [name, up, down?] (cents; down, when given, the notes of
// the way down).
const modeGroups = () => (isMaqam() ? MAQAMS[modesScaleSel.value] : westernModes(modesScaleSel.value));
// Fifth (#fifthBtn, Modes with a maqam system; on at every load, not saved): each tetrachord goes on to its 5th note,
// a perfect fifth above the root in every maqam of both lists (700 cents; Turkish 31 commas), up and down.
const fifthBtn = document.getElementById('fifthBtn');
let fifthOn = true;
const FIFTH = { arabic: 700, turkish: 31 * KOMA };
const withFifth = ([name, up, down]) => [name, [...up, FIFTH[modesScaleSel.value]], down && [...down, FIFTH[modesScaleSel.value]]];
const maqamList = () => (isMaqam() && fifthOn ? modeGroups().flat().map(withFifth) : modeGroups().flat());   // the maqams (or modes), in button order
let maqam = null;   // { index, missed }, null: no question yet
function newMaqam() {
  const pool = runModes.length ? runModes : maqamList().map((_, i) => i);
  let index;
  do { index = pool[randomInt(pool.length)]; } while (pool.length > 1 && index === maqam?.index);   // one mode only: the same again
  maqam = { index, missed: false, mel: newMelody(index) };
}
// A tetrachord (maqam) or a mode on an octave (western) from time `at`: up and back down, the top note twice
// (1 2 3 4 4 3 2 1); or only up, or only down (#dirBtn). Returns when the top note first starts (only down: the last note,
// every note heard by then). Speed: Slow at the pace of the intervals, its notes ringing 30 % longer than theirs; Normal 30 %
// quicker and its notes decaying 30 % sooner; Fast 32 % quicker than Normal (× 1.2 × 1.1), its notes decaying as much sooner; Very fast 1/3
// quicker than Fast, the same way.
const maqamSpeedSel = document.getElementById('maqamSpeed');
const FAST = 1.3 * 1.2 * 1.1, SPEEDS = { slow: 1, normal: 1.3, fast: FAST, veryFast: FAST * 4 / 3 };
function playTetrachord(index, at) {
  const root = 60 + +rootSel.value, [, up, down = up] = maqamList()[index];   // down: its own notes, if any
  const f = SPEEDS[maqamSpeedSel.value];
  const step = SECOND_AFTER_S / f, dur = NOTE_S * 1.3 / f;
  // The first top note is held twice as long: the way down starts one step later, and it rings twice as long (as long as
  // the others at Fast and Very fast).
  const held = f >= FAST ? dur : dur * 2;
  const top = up.length - 1, back = [...down].reverse();
  const notes = { up, down: back, updown: [...up, ...back] }[direction];
  // 'updown': the way down starts a step later, leaving the top note its time
  notes.forEach((cents, i) => playNote(root + cents / 100, at + (direction === 'updown' && i > top ? i + 1 : i) * step, 0.4,
    direction !== 'down' && i === top ? held : dur));
  return at + top * step;
}
// ---------- Direction (#dirBtn, Modes only; ascending at every load, not saved) ----------
// A 4-state button, its icon the current one: up the scale, down it, up and down, or Random.
// Random: instead of the scale in order, a random melody on its notes, chosen as Tonal grades chooses its next note
// (newTarget): from the current note, going back towards the root weighs 1, going further from it 1 / (1 + distance)
// (even at the root); then a leap of n steps weighs 1 / n, at most an octave. No repeated note. Two nudges, so that the
// melody can meet its rules: a note not heard yet weighs 3 times more, and so does the root once every note is heard.
// Rules: from the root to the root (any octave), every note at least once, MEL_MIN to MEL_MAX notes; a melody that
// does not meet them is drawn again (up to 500 times, then the scale is played in order: null).
// A melody is in steps from the root: a western mode spans an octave on each side (as Tonal grades), a maqam's
// tetrachord only its 4 notes (no octaves). The same steps fit every mode of the Base scale (same number of notes),
// so a wrong answer replays the melody in the pressed mode.
const DIRS = ['up', 'down', 'updown', 'random'], DIR_KEYS = { up: 'dirUp', down: 'dirDown', updown: 'dirUpDown', random: 'random' };
const dirBtn = document.getElementById('dirBtn');
let direction = 'up';
function renderDirection() {
  dirBtn.dataset.dir = direction;
  dirBtn.dataset.i18nAttr = `aria-label:${DIR_KEYS[direction]} title:${DIR_KEYS[direction]}`;
  dirBtn.setAttribute('aria-label', dirBtn.title = t(DIR_KEYS[direction]));
}
renderDirection();   // its label in the page's language
dirBtn.addEventListener('click', () => {
  direction = DIRS[(DIRS.indexOf(direction) + 1) % DIRS.length];
  renderDirection();
  if (exercise === 'maqam') resetQuestion(); else maqam = null;
});
const MEL_MIN = 8, MEL_MAX = 15;
const stepsOf = (index) => (isMaqam() ? maqamList()[index][1].length : maqamList()[index][1].length - 1);   // notes per octave (western: without the octave)
function randomMelody(n, octaves) {
  const lo = octaves ? -n : 0, hi = octaves ? n : n - 1, deg = (k) => ((k % n) + n) % n;
  for (let tries = 0; tries < 500; tries++) {
    const mel = [0], heard = new Set([0]);
    while (mel.length < MEL_MAX) {
      const from = mel[mel.length - 1], away = 1 / (1 + Math.abs(from));
      const dirs = [1, -1].filter((d) => from + d >= lo && from + d <= hi);
      const dirW = dirs.map((d) => (d * from < 0 ? 1 : away)), dirSum = dirW.reduce((a, b) => a + b, 0);
      const cands = [], weights = [];
      dirs.forEach((d, j) => {
        const lens = Array.from({ length: Math.min(d > 0 ? hi - from : from - lo, n) }, (_, i) => i + 1);
        const lenSum = lens.reduce((a, len) => a + 1 / len, 0);
        for (const len of lens) {
          const k = from + d * len;
          let w = (dirW[j] / dirSum) * (1 / len / lenSum);
          if (!heard.has(deg(k))) w *= 3;
          else if (heard.size === n && deg(k) === 0) w *= 3;
          cands.push(k); weights.push(w);
        }
      });
      const k = cands[pick(weights)];
      mel.push(k);
      heard.add(deg(k));
      if (heard.size === n && deg(k) === 0 && mel.length >= MEL_MIN) return mel;
    }
  }
  return null;
}
const newMelody = (index) => (direction === 'random' ? randomMelody(stepsOf(index), !isMaqam()) : null);
// A melody in the mode `index` from time `at`, at the pace of playTetrachord, its last note held. A maqam's note
// reached from above takes its way-down pitch. Returns when every note has been heard (answers count from there).
function playMelody(index, mel, at) {
  const root = 60 + +rootSel.value, [, up, down = up] = maqamList()[index], n = stepsOf(index);
  const f = SPEEDS[maqamSpeedSel.value];
  const step = SECOND_AFTER_S / f, dur = NOTE_S * 1.3 / f;
  const heard = new Set();
  let ready = at;
  mel.forEach((k, i) => {
    const d = ((k % n) + n) % n, cents = (i > 0 && mel[i - 1] > k ? down : up)[d] + 1200 * Math.floor(k / n);
    playNote(root + cents / 100, at + i * step, 0.4, i === mel.length - 1 ? dur * 2 : dur);
    if (heard.size < n) { heard.add(d); if (heard.size === n) ready = at + i * step; }
  });
  return ready;
}
// The mode `index`: its melody if one is given (Random), else the scale in the chosen direction.
const playMode = (index, at, mel) => (mel ? playMelody(index, mel, at) : playTetrachord(index, at));
// Answers count once the top note has started (during the way down too), or every note is heard (Random).
const askMaqam = (at) => { setReady(playMode(maqam.index, at, maqam.mel)); };
function playMaqam() {
  audio();
  silence();
  if (!maqam) {
    runModes = [...picked.maqam].filter((k) => k.startsWith(`${modesScaleSel.value}:`)).map((k) => +k.split(':')[1]);
    newMaqam();
  }
  setLed(null);
  askMaqam(ctx.currentTime + 0.05);
}
// Returns 'right' or 'wrong', or nothing when the press does not count (no question yet, or it is still starting).
// No game (Play not pressed): the pressed maqam is played, to listen to it, and nothing is judged.
function guessMaqam(index) {
  audio();
  if (!maqam) { silence(); playMode(index, ctx.currentTime + 0.05, newMelody(index)); return; }
  if (ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  if (index !== maqam.index) {
    countMiss(maqam.missed); maqam.missed = true;
    setLed('wrong');
    if (!maqam.mel) playTetrachord(index, at);   // the pressed maqam, to compare; Random: nothing
    return 'wrong';
  }
  scoreRight(maqam.missed);
  newMaqam();
  askMaqam(at + NEXT_AFTER_S);
  return 'right';
}
// The answer buttons of the Base scale (modeGroups()), one .kind per group; .western: the modes of a western scale,
// one row per group.
function buildMaqamButtons() {
  let i = 0;
  const answers = document.getElementById('maqamAnswers');
  answers.classList.toggle('western', !isMaqam());
  answers.classList.toggle('rows', !isMaqam() || modesScaleSel.value === 'turkish');   // one row per group (Arabic: groups side by side)
  answers.replaceChildren(...modeGroups().map((group) => {
    const kind = document.createElement('div');
    kind.className = 'kind';
    kind.style.setProperty('--n', group.length);
    kind.append(...group.map(([name]) => {
      const b = document.createElement('button'), index = i++;
      b.type = 'button';
      b.className = 'btn';
      b.textContent = name;
      b.dataset.pick = `${modesScaleSel.value}:${index}`;
      b.addEventListener('click', () => {
        if (selecting()) { togglePick('maqam', b); return; }
        flash(b, guessMaqam(index));
      });
      return b;
    }));
    return kind;
  }));
  renderSelection();
}
modesScaleSel.addEventListener('change', () => { if (exercise === 'maqam') resetQuestion(); else maqam = null; buildMaqamButtons(); renderHint(); renderFifthBtn(); });
function renderFifthBtn() {
  fifthBtn.hidden = exercise !== 'maqam' || !isMaqam();   // western modes: already a whole octave
  fifthBtn.setAttribute('aria-pressed', String(fifthOn));
}
fifthBtn.addEventListener('click', () => { fifthOn = !fifthOn; renderFifthBtn(); if (exercise === 'maqam') resetQuestion(); else maqam = null; });
buildMaqamButtons();
I18N.onChange(buildMaqamButtons);   // the names of the modes
rootSel.addEventListener('change', () => { resetQuestion(); if (drone) setDrone(true); });   // the drone follows the new root

function resetQuestion() {
  maqam = null;
  chord = null;
  clearPick();
  clearSolution();
  pair = null;
  silence();
  target = null;
  seq = [];
  clearMarks();
  readyAt = 0;
  askedAt = null;
  timerFrozen = null;
  setLed(null);
  syncPlay();   // Play, not Stop, once the question is gone
}
// Play starts a question, the shown tab's score from 0 / 0. While a question is on, it is a red Stop button (pressed)
// that ends the game (the question cleared, the score kept until the next Play) and turns back into Play. Replay
// repeats the current question.
const playBtn = document.querySelector('.transport > .play');
const questionOn = () => (exercise === 'grades' ? target !== null : exercise === 'intervals' ? !!pair : exercise === 'intervals2' ? !!chord : !!maqam);
// For the home page's practice tracker (../tracker.js): a round under way, or the dynamics microphone listening.
function practising() { return { ear: questionOn(), dynamics: Dyn.listening() }; }
function syncPlay() {
  const on = questionOn();
  playBtn.setAttribute('aria-pressed', String(on));
  playBtn.dataset.i18nAttr = on ? 'aria-label:stop title:stop' : 'aria-label:play';
  playBtn.setAttribute('aria-label', t(on ? 'stop' : 'play'));
  if (on) playBtn.title = t('stop'); else playBtn.removeAttribute('title');
}
// The shown tab's game stopped: no question; its score stays shown until the next Play (Stop, or a changed setting:
// tonic, base scale, mode, notes). The drone stops too.
function stopGame() {
  resetQuestion();
  syncPlay();
  setDrone(false);
}
// Play: a new game, the shown tab's score and timer from 0 (the drone left as it is). Stop: the game ends, the score
// stays, and the drone stops.
playBtn.addEventListener('click', () => {
  setSelecting(false);   // Play ends the selection (kept) and starts the exercise
  const on = questionOn();
  if (on) stopGame();
  else {
    resetQuestion();
    scores[exercise] = [0, 0];
    times[exercise] = [0, 0];
    showScore();
    play(true);   // Tonal grades: the scale first
  }
  syncPlay();
});
// Replay: the question again; in Tonal grades only the note to guess, without the tonic.
// A sequence: all its notes, to answer again from the first.
function replayNote() {
  audio();
  silence();
  setLed(null);
  if (seqMode()) { restartSequence(); playSequence(ctx.currentTime + 0.05); return; }
  setReady(ctx.currentTime + 0.05);
  gradeNote(midiOf(target), readyAt);
}
document.getElementById('replay').addEventListener('click', () => { if (exercise === 'grades' && target !== null) replayNote(); else play(); syncPlay(); });
gradeButtons.forEach((b, i) => b.addEventListener('click', () => flash(b, guess(i % scaleSize()))));

// ---------- Preferences ----------
// The settings of every tab and the last tab shown, kept in localStorage ('ear:v1') and restored on load: Tonal
// grades tonic, base scale, mode and notes; Intervals and Chords play style; Chords difficulty and bass; Modes root, base scale (with the maqam system) and speed.
// Not the scores, nor the microphone or the drone.
const PREFS_KEY = 'ear:v1';
const maqamSelects = { root: rootSel, modesScale: modesScaleSel, speed: maqamSpeedSel };
function savePrefs() {
  const prefs = {
    tab: tabs.find((tb) => tb.getAttribute('aria-selected') === 'true')?.id,
    gradeShow: showGrades() ? 'grades' : 'notes',
    tonic: tonicSel.value, scale: scaleSel.value, mode: modeSel.selectedIndex, notes: notesSel.value,
    harmonic: { ...harmonicOf },
    difficulty: difficultySel.value, bass: bassOn,
    dynamics: Dyn.saved(),   // Dynamics' calibration: [pp, ff], none for the default
    ...Object.fromEntries(Object.entries(maqamSelects).map(([k, sel]) => [k, sel.value])),
  };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
}
function loadPrefs() {
  let p;
  // Dynamics was a tab of Patterns (until v5.68): its calibration, if saved there and not here yet.
  try { const old = JSON.parse(localStorage.getItem('patterns:v1'))?.dynamics, ear = JSON.parse(localStorage.getItem(PREFS_KEY)); if (old && !ear?.dynamics) Dyn.restore(old); } catch {}
  try { p = JSON.parse(localStorage.getItem(PREFS_KEY)); } catch {}
  if (!p || typeof p !== 'object') return null;
  // A value is restored only if the select offers it (an old or edited entry is ignored).
  const pick = (sel, v) => { if (v != null && [...sel.options].some((o) => o.value === String(v))) sel.value = String(v); };
  if (p.gradeShow === 'grades') document.querySelector('#gradeShow input[value="grades"]').checked = true;
  pick(tonicSel, p.tonic);
  pick(scaleSel, p.scale);
  renderModes();
  if (Number.isInteger(p.mode) && p.mode >= 0 && p.mode < modeSel.options.length) modeSel.selectedIndex = p.mode;
  renderGrades();
  pick(notesSel, p.notes);
  if (p.harmonic && typeof p.harmonic === 'object')
    for (const k of Object.keys(harmonicOf)) if (typeof p.harmonic[k] === 'boolean') harmonicOf[k] = p.harmonic[k];
  pick(difficultySel, p.difficulty);
  if (typeof p.bass === 'boolean') bassOn = p.bass;
  Dyn.restore(p.dynamics);
  applyDifficulty();
  for (const [k, sel] of Object.entries(maqamSelects)) pick(sel, p[k]);
  if (p.modesScale == null) pick(modesScaleSel, p.system);   // saved before the Base scale: its System (arabic / turkish)
  buildMaqamButtons();
  return tabs.find((tb) => tb.id === p.tab);
}
const savedTab = loadPrefs();
showTab(tabs[0]);
if (savedTab && savedTab !== tabs[0]) showTab(savedTab);
prefsReady = true;
document.querySelector('.app').addEventListener('change', savePrefs);   // any select or the Play style

// ---------- Embedding (home page) ----------
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  const a = e.data.action;
  if (a === 'toggle' && exercise === 'dynamics') Dyn.toggleMic();   // the bar button: the microphone there
  else if (a === 'toggle') {
    setSelecting(false);
    play();
    syncPlay();
    // The browser may refuse to start audio from the home page's button: ask for a tap here.
    setTimeout(() => { if (ctx && ctx.state !== 'running') parent.postMessage({ type: 'blocked', app: 'ear' }, '*'); }, 400);
  } else if (a === 'stop' || a === 'leave') { silence(); setDrone(false); if (a === 'leave') { setMic(false); Dyn.setMic(false); } }
  else if (a === 'volume' && Number.isFinite(e.data.value)) {
    shellVol = Math.min(1, Math.max(0, e.data.value));
    if (out) out.gain.setTargetAtTime(shellVol, ctx.currentTime, 0.02);
  }
});
