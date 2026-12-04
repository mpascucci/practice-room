// Ear training. Tonal grades: hear the tonic and then a note of the mode, and press that note.
// Intervals: hear two notes, one after the other or together (Harmonic), and press the interval between them.
// Maqam: hear the first tetrachord of a maqam, note by note from the chosen root, and press its name.
const tabs = [...document.querySelectorAll('[role="tab"]')];
let exercise = 'grades';   // the shown tab: 'grades', 'intervals' or 'maqam'
const scores = { grades: [0, 0], intervals: [0, 0], maqam: [0, 0] };   // [right, asked] of each tab
const showScore = () => { document.getElementById('scoreValue').textContent = scores[exercise].join(' / '); };
function showTab(tab) {
  if (tab.getAttribute('aria-selected') !== 'true') { resetQuestion(); setDrone(false); }
  for (const other of tabs) {
    other.setAttribute('aria-selected', other === tab);
    other.tabIndex = other === tab ? 0 : -1;
    document.getElementById(other.getAttribute('aria-controls')).classList.toggle('off', other !== tab);
  }
  document.getElementById('scaleRow').hidden = tab.id !== 'tab-grades';
  document.getElementById('rootRow').hidden = tab.id !== 'tab-maqam';
  document.getElementById('harmonic').hidden = tab.id !== 'tab-intervals';
  exercise = tab.id.slice(4);
  showScore();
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

// ---------- Tonal grades: tonic, base scale, mode ----------
const SOLFEGE = ['DO', 'DO♯', 'RE', 'RE♯', 'MI', 'FA', 'FA♯', 'SOL', 'SOL♯', 'LA', 'SI♭', 'SI'];
const LETTERS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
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
    const acc = (shift > 0 ? '♯' : '♭').repeat(Math.abs(shift));
    return { solfege: sol + acc, letters: letter + acc, both: `${sol}${acc} - ${letter}${acc}` }[readNotation()];
  });
}

const tonicSel = document.getElementById('tonic');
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

// ---------- Sound ----------
const NOTE_S = 1.8, GAP_S = 0.15;
const SECOND_AFTER_S = 0.95;   // intervals, one after the other: the second note starts while the first still rings
const NEXT_AFTER_S = 0.8;      // intervals: pause before the next question, after a right answer
let ctx = null, out = null, shellVol = 1, voices = [];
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
let tonicTimer = 0;
const lightTonic = (on) => gradeButtons[0].classList.toggle('sounding', on);
function silence() {
  clearTimeout(tonicTimer);
  lightTonic(false);
  for (const v of voices) { try { v.stop(); } catch {} }
  voices = [];
}
function playNote(midi, at) {
  const osc = ctx.createOscillator(), env = ctx.createGain();
  osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06])));
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(0.4, at + 0.02);
  env.gain.exponentialRampToValueAtTime(0.0001, at + NOTE_S);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + NOTE_S);
  voices.push(osc);
}

// ---------- Drone: the tonic (the maqam's root on its tab), one octave below, held while the button is on ----------
const droneBtn = document.getElementById('drone');
let drone = null;   // { osc, env } while sounding
function startDrone() {
  audio();
  const osc = ctx.createOscillator(), env = ctx.createGain();
  osc.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06])));
  osc.frequency.value = 440 * 2 ** ((48 + +(exercise === 'maqam' ? rootSel : tonicSel).value - 69) / 12);
  env.gain.setValueAtTime(0, ctx.currentTime);
  env.gain.linearRampToValueAtTime(0.075, ctx.currentTime + 0.1);   // -6 dB from the first level (0.15)
  osc.connect(env).connect(out);
  osc.start();
  drone = { osc, env };
}
function stopDrone() {
  if (!drone) return;
  drone.env.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
  drone.osc.stop(ctx.currentTime + 0.2);
  drone = null;
}
function setDrone(on) {
  stopDrone();
  if (on) startDrone();
  droneBtn.setAttribute('aria-pressed', String(on));
}
droneBtn.addEventListener('click', () => setDrone(!drone));
tonicSel.addEventListener('change', () => { if (drone) setDrone(true); });   // follow the new tonic

// ---------- Tonal grades: the exercise ----------
const led = document.getElementById('led');
let target = null;      // note to guess, in scale steps from the central tonic (-7..7), null: no question yet
let readyAt = 0;        // audio time from which answers count (the new note has started)
let missed = false;     // a wrong guess on this question
// Notes are counted in scale steps from the central tonic (in the octave of middle C). They span two octaves, from the
// drone's note (an octave below it) to an octave above it.
const SPAN = 7;   // steps on each side of the central tonic
const degreeOf = (k) => ((k % 7) + 7) % 7;
function midiOf(k) {
  const steps = STEPS[scaleSel.value], mode = modeSel.selectedIndex;
  return 60 + +tonicSel.value + 12 * Math.floor(k / 7) + (steps[(mode + degreeOf(k)) % 7] - steps[mode] + 12) % 12;
}
let ledTimer = 0;
const GREEN_MS = 700;   // how long the green light stays before dimming off
function setLed(state) {
  clearTimeout(ledTimer);
  if (state === 'right') ledTimer = setTimeout(() => setLed(null), GREEN_MS);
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
function ask() {
  audio();
  silence();
  const at = ctx.currentTime + 0.05;
  readyAt = at + NOTE_S + GAP_S;
  playNote(midiOf(0), at);
  lightTonic(true);
  tonicTimer = setTimeout(() => lightTonic(false), (readyAt - ctx.currentTime) * 1000);
  playNote(midiOf(target), readyAt);
}
// Play: a first question, or the current one heard again.
function play() {
  if (exercise === 'intervals') return playInterval();
  if (exercise === 'maqam') return playMaqam();
  if (target === null) newTarget();
  setLed(null);
  ask();
}
function guess(degree) {
  audio();
  if (ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  // The pressed degree sounds in the octave nearest to the note to guess (the central one with no question).
  const near = target ?? 0;
  const k = [-14, -7, 0, 7, 14].map((o) => o + degree).filter((n) => Math.abs(n) <= SPAN)
    .reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
  playNote(midiOf(k), at);
  if (target === null) return;   // no question: the buttons just sound their note
  if (degree !== degreeOf(target)) {
    missed = true;
    setLed('wrong');
    return;
  }
  scoreRight(missed);
  // The new note follows the guessed one.
  newTarget();
  readyAt = at + NOTE_S + GAP_S * 3;
  playNote(midiOf(target), readyAt);
}
// A right answer: green light, and the question counts (as right only if guessed at the first press).
function scoreRight(wasMissed) {
  setLed('right');
  const score = scores[exercise];
  if (!wasMissed) score[0]++;
  score[1]++;
  showScore();
}

// ---------- Intervals: the exercise ----------
// Two chromatic notes within the same two octaves as the grades, up to an octave apart, upwards or downwards; every
// interval (1 to 12 semitones) is equally likely.
const harmonicBtn = document.getElementById('harmonic');
let harmonic = false;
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
  readyAt = second;
}
function playInterval() {
  audio();
  silence();
  if (!pair) newPair();
  setLed(null);
  askPair(ctx.currentTime + 0.05);
}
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
    return;
  }
  // Right: the answer is not played, the next question follows.
  scoreRight(pair.missed);
  newPair();
  askPair(at + NEXT_AFTER_S);
}
harmonicBtn.addEventListener('click', () => {
  harmonic = !harmonic;
  harmonicBtn.setAttribute('aria-pressed', String(harmonic));
});
document.querySelectorAll('.answers.intervals .btn').forEach((b, i) => b.addEventListener('click', () => guessInterval(i + 1)));

// ---------- Maqam: the exercise ----------
// The first tetrachord of each maqam, in cents above its root, in the order of the answer buttons.
const TETRACHORDS = [
  [0, 200, 350, 500],   // Rast
  [0, 150, 300, 500],   // Bayati
  [0, 150, 350, 550],   // Sikah
  [0, 100, 400, 500],   // Hijaz
  [0, 150, 300, 400],   // Saba
  [0, 200, 300, 500],   // Nahawand
  [0, 100, 300, 500],   // Kurd
  [0, 200, 400, 500],   // Ajam
];
let maqam = null;   // { index, missed }, null: no question yet
function newMaqam() {
  let index;
  do { index = randomInt(TETRACHORDS.length); } while (index === maqam?.index);
  maqam = { index, missed: false };
}
// A tetrachord from time `at`, at the pace of the intervals. Returns when its last note starts.
function playTetrachord(index, at) {
  const root = 60 + +rootSel.value;
  TETRACHORDS[index].forEach((cents, i) => playNote(root + cents / 100, at + i * SECOND_AFTER_S));
  return at + 3 * SECOND_AFTER_S;
}
// Answers count once the last note has started.
const askMaqam = (at) => { readyAt = playTetrachord(maqam.index, at); };
function playMaqam() {
  audio();
  silence();
  if (!maqam) newMaqam();
  setLed(null);
  askMaqam(ctx.currentTime + 0.05);
}
function guessMaqam(index) {
  audio();
  if (!maqam || ctx.currentTime < readyAt) return;
  silence();
  const at = ctx.currentTime + 0.02;
  if (index !== maqam.index) {
    maqam.missed = true;
    setLed('wrong');
    playTetrachord(index, at);   // the pressed maqam, to compare
    return;
  }
  scoreRight(maqam.missed);
  newMaqam();
  askMaqam(at + NEXT_AFTER_S);
}
document.querySelectorAll('.answers.maqams .btn').forEach((b, i) => b.addEventListener('click', () => guessMaqam(i)));
rootSel.addEventListener('change', () => {
  resetQuestion();
  if (drone) setDrone(true);   // follow the new root
});

function resetQuestion() {
  maqam = null;
  pair = null;
  silence();
  target = null;
  readyAt = 0;
  setLed(null);
}
document.querySelector('.play').addEventListener('click', play);
document.getElementById('replay').addEventListener('click', play);
gradeButtons.forEach((b, i) => b.addEventListener('click', () => guess(i % 7)));
showTab(tabs[0]);

// ---------- Embedding (home page) ----------
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  const a = e.data.action;
  if (a === 'toggle') {
    play();
    // The browser may refuse to start audio from the home page's button: ask for a tap here.
    setTimeout(() => { if (ctx && ctx.state !== 'running') parent.postMessage({ type: 'blocked', app: 'ear' }, '*'); }, 400);
  } else if (a === 'stop' || a === 'leave') { silence(); setDrone(false); }
  else if (a === 'volume' && Number.isFinite(e.data.value)) {
    shellVol = Math.min(1, Math.max(0, e.data.value));
    if (out) out.gain.setTargetAtTime(shellVol, ctx.currentTime, 0.02);
  }
});
