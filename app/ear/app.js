// Ear training. Tonal grades: hear the tonic and then a note of the mode, and press that note.
// Intervals: hear two notes, one after the other or together (Harmonic), and press the interval between them.
// Chords: hear a chord, arpeggiated or together, and press its type.
// Maqam: hear the first tetrachord of a maqam, note by note from the chosen root, and press its name.
const tabs = [...document.querySelectorAll('[role="tab"]')];
let exercise = 'grades';   // the shown tab: 'grades', 'intervals', 'intervals2' (the Chords tab) or 'maqam'
const scores = { grades: [0, 0], intervals: [0, 0], intervals2: [0, 0], maqam: [0, 0] };   // [right, asked] of each tab
const times = { grades: [0, 0], intervals: [0, 0], intervals2: [0, 0], maqam: [0, 0] };    // [seconds in all, right answers] of each tab
const showScore = () => {
  document.getElementById('scoreValue').textContent = scores[exercise].join(' / ');
  const [sum, n] = times[exercise];
  document.getElementById('avgTimeValue').textContent = n ? (sum / n).toFixed(1) + ' s' : '–';
};
function showTab(tab) {
  if (tab.getAttribute('aria-selected') !== 'true') { resetQuestion(); setDrone(false); }
  for (const other of tabs) {
    other.setAttribute('aria-selected', other === tab);
    other.tabIndex = other === tab ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).classList.toggle('off', other !== tab);
  }
  document.getElementById('scaleRow').hidden = tab.id !== 'tab-grades';
  droneBtn.hidden = droneCutBtn.hidden = tab.id !== 'tab-grades';
  micBtn.hidden = tab.id !== 'tab-grades';   // the microphone answers Tonal grades only
  if (micBtn.hidden) setMic(false);
  document.getElementById('rootRow').hidden = tab.id !== 'tab-maqam';
  document.getElementById('harmonicRow').hidden = !tab.id.startsWith('tab-intervals');
  document.getElementById('harmonicRow').toggleAttribute('data-chords', tab.id === 'tab-intervals2');   // Melodic / Harmonic read Arpeggio / Chord there
  exercise = tab.id.slice(4);
  // The hint above the LED: what to listen for and what to press (data-i18n, so a language switch updates it).
  const hint = document.getElementById('exerciseHint');
  hint.dataset.i18n = { grades: 'hintGrades', intervals: 'hintIntervals', intervals2: 'hintChords', maqam: 'hintMaqam' }[exercise];
  hint.textContent = t(hint.dataset.i18n);
  if (exercise in harmonicOf) {   // the Play style of this tab
    harmonic = harmonicOf[exercise];
    document.querySelector(`#playing input[value="${harmonic ? 'harmonic' : 'melodic'}"]`).checked = true;
  }
  showScore();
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

// ---------- Tonal grades: tonic, base scale, mode ----------
const SOLFEGE = ['DO', 'DO♯\uFE0E', 'RE', 'RE♯\uFE0E', 'MI', 'FA', 'FA♯\uFE0E', 'SOL', 'SOL♯\uFE0E', 'LA', 'SI♭\uFE0E', 'SI'];
const LETTERS = ['C', 'C♯\uFE0E', 'D', 'D♯\uFE0E', 'E', 'F', 'F♯\uFE0E', 'G', 'G♯\uFE0E', 'A', 'B♭\uFE0E', 'B'];
// Note-name notation, app-wide (set in the drone's tuner): 'both', 'solfege' or 'letters'. See drone/app.js.
const NOTATION_KEY = 'practice-room:notation';
const readNotation = () => { try { const v = localStorage.getItem(NOTATION_KEY); return ['solfege', 'letters'].includes(v) ? v : 'both'; } catch { return 'both'; } };
const noteName = (i) => ({ solfege: SOLFEGE[i], letters: LETTERS[i], both: `${SOLFEGE[i]} - ${LETTERS[i]}` })[readNotation()];

// The modes of each base scale, by starting grade (translation keys).
const MODES = {
  major: ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'],
  harmonicMinor: ['harmonicMinor', 'locrian6', 'ionian5', 'dorian4', 'phrygianDominant', 'lydian2', 'superlocrian'],
};

// Notes of the selected mode, from the tonic. Each degree takes the next letter, with the accidentals it needs
// (F major has B♭, not A♯).
const STEPS = { major: [0, 2, 4, 5, 7, 9, 11], harmonicMinor: [0, 2, 3, 5, 7, 8, 11] };   // semitones of the base scales
const NATURALS = [[0, 'DO', 'C'], [2, 'RE', 'D'], [4, 'MI', 'E'], [5, 'FA', 'F'], [7, 'SOL', 'G'], [9, 'LA', 'A'], [11, 'SI', 'B']];
function modeNotes(tonic, scale, mode) {
  const steps = STEPS[scale];
  const first = NATURALS.findIndex((n) => n[2] === LETTERS[tonic][0]);
  return steps.map((_, i) => {
    const pc = tonic + steps[(mode + i) % 7] - steps[mode];
    const [natural, sol, letter] = NATURALS[(first + i) % 7];
    const shift = ((pc - natural + 18) % 12) - 6;
    const acc = (shift > 0 ? '♯\uFE0E' : '♭\uFE0E').repeat(Math.abs(shift));
    return { solfege: sol + acc, letters: letter + acc, both: `${sol}${acc} - ${letter}${acc}` }[readNotation()];
  });
}

const tonicSel = document.getElementById('tonic');
// The central tonic (MIDI), always below E♭4: C4..D4, or E♭3..B3.
const tonicMidi = () => { const m = 60 + +tonicSel.value; return m >= 63 ? m - 12 : m; };
const scaleSel = document.getElementById('scale');
const modeSel = document.getElementById('mode');
const rootSel = document.getElementById('root');   // maqam tab
// (Re)fills a list, keeping the selected position.
function fillSelect(sel, items) {
  const at = Math.max(0, sel.selectedIndex);
  sel.replaceChildren(...items.map(([value, text]) => new Option(text, value)));
  sel.selectedIndex = at;
}
function renderTonics() {
  for (const sel of [tonicSel, rootSel]) fillSelect(sel, SOLFEGE.map((_, i) => [i, noteName(i)]));
}
const renderModes = () => fillSelect(modeSel, MODES[scaleSel.value].map((key, i) => [i, t(key)]));
const gradeButtons = [...document.querySelectorAll('.answers.grades .btn')];
function renderGrades() {
  const notes = modeNotes(+tonicSel.value, scaleSel.value, modeSel.selectedIndex);
  gradeButtons.forEach((b, i) => { b.textContent = notes[i % 7]; });   // the eighth button repeats the tonic, for symmetry
}
function renderScaleRow() {
  renderTonics();
  fillSelect(scaleSel, Object.keys(MODES).map((key) => [key, t(key)]));
  renderModes();
  renderGrades();
}
scaleSel.addEventListener('change', () => { modeSel.selectedIndex = 0; renderModes(); renderGrades(); resetQuestion(); });
tonicSel.addEventListener('change', () => { renderGrades(); resetQuestion(); });
modeSel.addEventListener('change', () => { renderGrades(); resetQuestion(); });
window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) { renderTonics(); renderGrades(); } });
I18N.onChange(renderScaleRow);
renderScaleRow();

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

// ---------- Drone: the tonic, one octave below, and the octave under it, held while the button is on (Tonal grades only) ----------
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
const droneHz = () => 440 * 2 ** ((tonicMidi() - 12 - 69) / 12);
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
tonicSel.addEventListener('change', () => { if (drone) setDrone(true); });   // follow the new tonic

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
  const degree = [0, 1, 2, 3, 4, 5, 6].find((dg) => midiOf(dg) % 12 === pc);
  if (degree === undefined) { missed = true; setLed('wrong'); return; }   // not in the scale: no button to light
  flash(gradeButtons[degree], guess(degree, true));
}

// ---------- Tonal grades: the exercise ----------
// Its notes decay 30 % slower than the other exercises' notes.
const GRADE_NOTE_S = NOTE_S * 1.3;
const gradeNote = (midi, at) => playNote(midi, at, 0.4, GRADE_NOTE_S);
const led = document.getElementById('led');
let target = null;      // note to guess, in scale steps from the central tonic (-7..7), null: no question yet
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
// drone's note (an octave below it) to an octave above it.
const SPAN = 7;   // steps on each side of the central tonic
const degreeOf = (k) => ((k % 7) + 7) % 7;
function midiOf(k) {
  const steps = STEPS[scaleSel.value], mode = modeSel.selectedIndex;
  return tonicMidi() + 12 * Math.floor(k / 7) + (steps[(mode + degreeOf(k)) % 7] - steps[mode] + 12) % 12;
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
  const from = target ?? 0;
  const away = 1 / (1 + Math.abs(from));
  const dirs = [1, -1].filter((d) => Math.abs(from + d) <= SPAN);
  const dir = dirs[pick(dirs.map((d) => (d * from < 0 ? 1 : away)))];
  const room = SPAN - dir * from;   // steps left in that direction
  const lengths = Array.from({ length: Math.min(room, 7) }, (_, i) => i + 1);
  target = from + dir * lengths[pick(lengths.map((n) => 1 / n))];
  missed = false;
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
    for (let k = 0; k <= 7; k++) {
      const t = at + k * SCALE_STEP_S, b = gradeButtons[k];
      playNote(midiOf(k), t, 0.4, GRADE_NOTE_S * 0.7);   // the scale decays 30 % faster than the other notes
      scaleTimers.push(setTimeout(() => b.classList.add('sounding'), (t - ctx.currentTime) * 1000));
      scaleTimers.push(setTimeout(() => b.classList.remove('sounding'), (t + SCALE_STEP_S - ctx.currentTime) * 1000));
    }
    setReady(at + 7 * SCALE_STEP_S + SCALE_PAUSE_S);
    gradeNote(midiOf(target), readyAt);
    return;
  }
  setReady(at + (NOTE_S + GAP_S) / 2);   // the note to guess ~1 s after the tonic, while it still rings
  gradeNote(midiOf(0), at);
  lightTonic(true);
  tonicTimer = setTimeout(() => lightTonic(false), (readyAt - ctx.currentTime) * 1000);
  gradeNote(midiOf(target), readyAt);
}
// Play: a first question, or the current one heard again. `scale`: in Tonal grades, the scale before it (Play).
function play(scale = false) {
  if (exercise === 'intervals2') return playChord();
  if (exercise === 'intervals') return playInterval();
  if (exercise === 'maqam') return playMaqam();
  if (target === null) newTarget();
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
  const k = [-14, -7, 0, 7, 14].map((o) => o + degree)
    .reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
  if (target === null) { gradeNote(midiOf(k), at); return; }   // no question: the buttons just sound their note
  if (degree !== degreeOf(target)) {
    missed = true;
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
function scoreRight(wasMissed) {
  if (askedAt !== null) {
    const tm = times[exercise];
    timerFrozen = Math.max(0, ctx.currentTime - askedAt);   // the timer shows it until the next question's note starts
    tm[0] += timerFrozen; tm[1]++;
  }
  askedAt = null;
  setLed('right');
  const score = scores[exercise];
  if (!wasMissed) score[0]++;
  score[1]++;
  showScore();
}

// ---------- Intervals: the exercise ----------
// Two chromatic notes within the same two octaves as the grades, up to an octave apart, upwards or downwards; every
// interval (1 to 12 semitones) is equally likely.
let harmonic = false;   // the Play style toggle of the shown tab: notes one after the other, or together
const harmonicOf = { intervals: false, intervals2: true };   // each tab's own choice; Chords starts on Chord
let pair = null;   // { first (midi), size (semitones), dir (1 up, -1 down), missed }, null: no question yet
const randomInt = (n) => Math.floor(Math.random() * n);
function newPair() {
  const size = 1 + randomInt(12), dir = Math.random() < 0.5 ? 1 : -1;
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
  if (!pair) newPair();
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
    pair.missed = true;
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
document.querySelectorAll('#panel-intervals .answers .btn').forEach((b, i) => b.addEventListener('click', () => flash(b, guessInterval(i + 1))));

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
];
const ARP_S = 0.3;   // Arpeggio: from one note to the next
const CHORD_NOTE_S = NOTE_S * 2;   // chord notes ring twice as long as the other exercises' notes
const BASS_LOW = 36, VOICE_LOW = 48, VOICE_HIGH = 71, TOP_HIGH = 83;   // C2 (bass octave), C3..B4 (the voicing), B5 (its top note)
// chord: { pc (root, 0 = C), index (in CHORDS), inv (inversion), oct (octave choice), missed }, null: no question yet
let chord = null;
// Difficulty: the chords a question can use, and the layout of their buttons: rows of groups of CHORDS indices.
// Simple is one row, Medium adds a second row with its chords, Hard has them all by family.
const CHORD_LABELS = ['m7', 'm9', 'm11', 'm7♭\uFE0E5', '7', '9', '♯\uFE0E11', '♭\uFE0E9', '♭\uFE0E13', '7sus4', 'Δ', 'mΔ', 'Δ♭\uFE0E5', 'dim7', 'alt'];
const SIMPLE_ROW = [[0, 3], [4], [10]];                // m7 m7♭5 | 7 | Δ
const LAYOUTS = {
  simple: [SIMPLE_ROW],
  medium: [SIMPLE_ROW, [[13, 6], [5, 14]]],           // + dim7 ♯11 | 9 alt
  hard: [[[0, 1, 2, 3]], [[4, 5, 6, 7, 8, 9]], [[10, 11, 12], [13, 14]]],
};
const difficultySel = document.getElementById('difficulty');
const chordPool = () => LAYOUTS[difficultySel.value].flat(2);
function newChord() {
  const pool = chordPool(), index = pool[randomInt(pool.length)];
  chord = { pc: randomInt(12), index, inv: randomInt(CHORDS[index].length), oct: Math.random(), missed: false };
}
// The notes (MIDI) of chord `index` on the question's root, in its inversion: the bass, then the chord's notes from
// its inv-th note, each the nearest above the previous one. Of the octaves where they fit (see below), the question's
// `oct` (0..1) picks one; if none does, the notes too high are folded down.
function voicing(index) {
  const tones = CHORDS[index].map((n) => (chord.pc + n) % 12);
  const k = chord.inv % tones.length;
  const order = [...tones.slice(k), ...tones.slice(0, k)];
  const rel = [order[0]];
  for (const pc of order.slice(1)) { const prev = rel[rel.length - 1]; rel.push(prev + ((pc - prev % 12 + 12) % 12 || 12)); }
  // The C of each octave from which the voicing fits (rel[0] is 0..11, VOICE_LOW a C): all notes up to VOICE_HIGH but
  // the top one, up to TOP_HIGH.
  const fits = (base) => base + rel[rel.length - 1] <= TOP_HIGH && (rel.length < 2 || base + rel[rel.length - 2] <= VOICE_HIGH);
  const starts = [];
  for (let base = VOICE_LOW; fits(base); base += 12) starts.push(base);
  if (starts.length) return [BASS_LOW + chord.pc, ...rel.map((n) => starts[Math.floor(chord.oct * starts.length)] + n)];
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
  return [BASS_LOW + chord.pc, ...up.sort((x, y) => x - y)];
}
// Chord `index` from time `at`, as voiced above. Returns when its last note starts. Together, the notes are softer,
// so that the chord is about as loud as one note of the arpeggio.
function playChordAt(index, at, notes = voicing(index)) {
  const level = harmonic ? Math.min(0.4, 0.9 / notes.length) : 0.4;
  if (harmonic) { notes.forEach((n) => playNote(n, at, level, CHORD_NOTE_S)); return at; }
  // Arpeggio: the bass sounds with the first note above it and rings twice as long, under the whole arpeggio.
  const [bass, ...upper] = notes;
  playNote(bass, at, level, CHORD_NOTE_S * 2);
  upper.forEach((n, i) => playNote(n, at + i * ARP_S, level, CHORD_NOTE_S));
  return at + (upper.length - 1) * ARP_S;
}
const askChord = (at) => setReady(playChordAt(chord.index, at));
function playChord() {
  audio();
  silence();
  if (!chord) newChord();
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
    chord.missed = true;
    setLed('wrong');
    playChordAt(index, at);   // the pressed chord, on the same root and in the same way, to compare
    return 'wrong';
  }
  scoreRight(chord.missed);
  newChord();
  askChord(at + NEXT_AFTER_S);
  return 'right';
}
// The answer buttons of the level, each with its chord (data-chord, index in CHORDS).
const chordAnswers = document.getElementById('chordAnswers');
function onChordButton(b) {
  const i = +b.dataset.chord;
  if (!chord) { previewChord(i); flash(b); }
  else flash(b, guessChord(i));
}
function applyDifficulty() {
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
        b.textContent = CHORD_LABELS[i];
        b.addEventListener('click', () => onChordButton(b));
        kind.append(b);
      }
      row.append(kind);
    }
    return row;
  }));
}
difficultySel.addEventListener('change', () => { if (exercise === 'intervals2') resetQuestion(); applyDifficulty(); });   // the current chord may be out of the new set
applyDifficulty();

// ---------- Maqam: the exercise ----------
// The first tetrachord of each maqam, in cents above its root, in the order of the answer buttons; System: Arabic
// (quarter tones) or Turkish (Arel-Ezgi-Uzdilek, in commas of 1/53 octave: B = 4, S = 5, K = 8, T = 9, A = 12/13).
// Nikriz is played by its first four notes, whose augmented 4th sets it apart.
// Grouped by similarity (one joined group of buttons each): by the 3rd, then by the 2nd, so the tetrachords that are
// easiest to mistake for each other sit side by side. Same groups in both systems where they match.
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
    [['Rast', turkish(9, 8, 5)], ['Çârgâh', turkish(9, 9, 4)], ['Hicaz', turkish(5, 12, 5)]],   // T K S, T T B, S A S: major 3rd
    [['Uşşak', turkish(8, 5, 9)], ['Saba', turkish(8, 5, 5)]],                         // K S T, K S S: minor 3rd, K 2nd
    [['Bûselik', turkish(9, 4, 9)], ['Kürdî', turkish(4, 9, 9)], ['Nikriz', turkish(9, 4, 13)]],   // T B T, B T T, T B A (S): minor 3rd
  ],
};
const maqamSystemSel = document.getElementById('maqamSystem');
const maqamList = () => MAQAMS[maqamSystemSel.value].flat();   // the maqams, in button order
let maqam = null;   // { index, missed }, null: no question yet
function newMaqam() {
  let index;
  do { index = randomInt(maqamList().length); } while (index === maqam?.index);
  maqam = { index, missed: false };
}
// A tetrachord from time `at`: up and back down, the 4th note twice (1 2 3 4 4 3 2 1). Returns when the 4th note
// first starts. Speed: Slow at the pace of the intervals, its notes ringing 30 % longer than theirs; Normal 30 %
// quicker and its notes decaying 30 % sooner; Fast 32 % quicker than Normal (× 1.2 × 1.1), its notes decaying as much sooner.
const maqamSpeedSel = document.getElementById('maqamSpeed');
function playTetrachord(index, at) {
  const root = 60 + +rootSel.value, up = maqamList()[index][1];
  const f = { slow: 1, normal: 1.3, fast: 1.3 * 1.2 * 1.1 }[maqamSpeedSel.value];
  const step = SECOND_AFTER_S / f, dur = NOTE_S * 1.3 / f;
  // The first 4th is held twice as long: the way down starts one step later, and it rings twice as long (as long as
  // the others at Fast).
  const held = maqamSpeedSel.value === 'fast' ? dur : dur * 2;
  [...up, ...[...up].reverse()].forEach((cents, i) => playNote(root + cents / 100, at + (i > 3 ? i + 1 : i) * step, 0.4, i === 3 ? held : dur));
  return at + 3 * step;
}
// Answers count once the 4th note has started (during the way down too).
const askMaqam = (at) => { setReady(playTetrachord(maqam.index, at)); };
function playMaqam() {
  audio();
  silence();
  if (!maqam) newMaqam();
  setLed(null);
  askMaqam(ctx.currentTime + 0.05);
}
// Returns 'right' or 'wrong', or nothing when the press does not count (no question yet, or it is still starting).
function guessMaqam(index) {
  audio();
  if (!maqam || ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  if (index !== maqam.index) {
    maqam.missed = true;
    setLed('wrong');
    playTetrachord(index, at);   // the pressed maqam, to compare
    return 'wrong';
  }
  scoreRight(maqam.missed);
  newMaqam();
  askMaqam(at + NEXT_AFTER_S);
  return 'right';
}
// The answer buttons of the system, in the order of MAQAMS, one .kind per group.
function buildMaqamButtons() {
  let i = 0;
  document.getElementById('maqamAnswers').replaceChildren(...MAQAMS[maqamSystemSel.value].map((group) => {
    const kind = document.createElement('div');
    kind.className = 'kind';
    kind.style.setProperty('--n', group.length);
    kind.append(...group.map(([name]) => {
      const b = document.createElement('button'), index = i++;
      b.type = 'button';
      b.className = 'btn';
      b.textContent = name;
      b.addEventListener('click', () => flash(b, guessMaqam(index)));
      return b;
    }));
    return kind;
  }));
}
maqamSystemSel.addEventListener('change', () => { if (exercise === 'maqam') resetQuestion(); else maqam = null; buildMaqamButtons(); });
buildMaqamButtons();
rootSel.addEventListener('change', resetQuestion);

function resetQuestion() {
  maqam = null;
  chord = null;
  pair = null;
  silence();
  target = null;
  readyAt = 0;
  askedAt = null;
  timerFrozen = null;
  setLed(null);
  syncPlay();   // Play, not trash, once the question is gone
}
// Play starts a question, the shown tab's score from 0 / 0. While a question is on, it is a red trash button (pressed)
// that clears the score and the question, and turns back into Play. Replay repeats the current question.
const playBtn = document.querySelector('.transport > .play');
const questionOn = () => (exercise === 'grades' ? target !== null : exercise === 'intervals' ? !!pair : exercise === 'intervals2' ? !!chord : !!maqam);
function syncPlay() {
  const on = questionOn();
  playBtn.setAttribute('aria-pressed', String(on));
  playBtn.dataset.i18nAttr = on ? 'aria-label:resetScore title:resetScore' : 'aria-label:play';
  playBtn.setAttribute('aria-label', t(on ? 'resetScore' : 'play'));
  if (on) playBtn.title = t('resetScore'); else playBtn.removeAttribute('title');
}
playBtn.addEventListener('click', () => {
  const on = questionOn();
  scores[exercise] = [0, 0];
  times[exercise] = [0, 0];
  showScore();
  resetQuestion();
  if (!on) play(true);   // Tonal grades: the scale first
  syncPlay();
});
// Replay: the question again; in Tonal grades only the note to guess, without the tonic.
function replayNote() {
  audio();
  silence();
  setLed(null);
  setReady(ctx.currentTime + 0.05);
  gradeNote(midiOf(target), readyAt);
}
document.getElementById('replay').addEventListener('click', () => { if (exercise === 'grades' && target !== null) replayNote(); else play(); syncPlay(); });
gradeButtons.forEach((b, i) => b.addEventListener('click', () => flash(b, guess(i % 7))));

// ---------- Preferences ----------
// The settings of every tab and the last tab shown, kept in localStorage ('ear:v1') and restored on load: Tonal
// grades tonic, base scale and mode; Intervals and Chords play style; Chords difficulty; Maqam root, speed and system.
// Not the scores, nor the microphone or the drone.
const PREFS_KEY = 'ear:v1';
const maqamSelects = { root: rootSel, speed: maqamSpeedSel, system: maqamSystemSel };
function savePrefs() {
  const prefs = {
    tab: tabs.find((tb) => tb.getAttribute('aria-selected') === 'true')?.id,
    tonic: tonicSel.value, scale: scaleSel.value, mode: modeSel.selectedIndex,
    harmonic: { ...harmonicOf },
    difficulty: difficultySel.value,
    ...Object.fromEntries(Object.entries(maqamSelects).map(([k, sel]) => [k, sel.value])),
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
  renderGrades();
  if (p.harmonic && typeof p.harmonic === 'object')
    for (const k of Object.keys(harmonicOf)) if (typeof p.harmonic[k] === 'boolean') harmonicOf[k] = p.harmonic[k];
  pick(difficultySel, p.difficulty);
  applyDifficulty();
  for (const [k, sel] of Object.entries(maqamSelects)) pick(sel, p[k]);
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
  if (a === 'toggle') {
    play();
    syncPlay();
    // The browser may refuse to start audio from the home page's button: ask for a tap here.
    setTimeout(() => { if (ctx && ctx.state !== 'running') parent.postMessage({ type: 'blocked', app: 'ear' }, '*'); }, 400);
  } else if (a === 'stop' || a === 'leave') { silence(); setDrone(false); if (a === 'leave') setMic(false); }
  else if (a === 'volume' && Number.isFinite(e.data.value)) {
    shellVol = Math.min(1, Math.max(0, e.data.value));
    if (out) out.gain.setTargetAtTime(shellVol, ctx.currentTime, 0.02);
  }
});
