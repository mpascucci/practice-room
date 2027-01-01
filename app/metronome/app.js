// Metronome — Web Audio lookahead scheduler, Worker-driven timer, rAF-synced visuals.

const STATES = ['silent', 'normal', 'accent'];
const SILENT_PERCS = ['', 'low', 'high'];   // what a silent beat plays in Instrument mode: nothing, or a percussion sound
const readFlags = (o) => ({ normal: o?.normal === true, accent: o?.accent === true });
const MIN_BEATS = 1, MAX_BEATS = 24;
const MIN_MEASURES = 1, MAX_MEASURES = 8;
const MIN_PART_ANIM = 0.25;  // s — parts shorter than this are not lit one by one: the whole beat is lit instead
const MAX_PARTS = 6;         // a beat can be divided into 2..MAX_PARTS parts (see Beat parts)
const MIN_BPM = 5, MAX_BPM = 300;
const LOOKAHEAD = 0.12;      // seconds of audio scheduled ahead
const TICK_MS = 25;          // scheduler wake-up interval
const TAP_RESET_MS = 2000;   // a pause longer than this starts a new tap series
const TAP_MAX = 9;           // taps kept for the running average (8 intervals)
const STORAGE_KEY = 'metronome:v2';
const TIMBRES = ['string', 'brass'];
const MIN_DENOM = 1, MAX_DENOM = 16;
// Note lengths, in beats: 1/16 … 1/2, 1, then half steps up to MAX_LEN beats.
const MAX_LEN = 4;
const LENGTHS = [
  ...Array.from({ length: MAX_DENOM - MIN_DENOM }, (_, i) => 1 / (MAX_DENOM - i)),
  ...Array.from({ length: (MAX_LEN - 1) * 2 + 1 }, (_, i) => 1 + i / 2),
];
const lenIndex = (len) => LENGTHS.reduce((best, v, i) => (Math.abs(v - len) < Math.abs(LENGTHS[best] - len) ? i : best), 0);
const snapLen = (len) => LENGTHS[lenIndex(len)];
// Saved settings and presets store `noteLen` (beats); older ones store `denom` (length = 1/denom).
const readLen = (o) => (Number.isFinite(o?.noteLen) && o.noteLen > 0 ? snapLen(o.noteLen)
  : Number.isInteger(o?.denom) ? 1 / clamp(o.denom, MIN_DENOM, MAX_DENOM) : null);
const lenLabel = (len) => (len < 1 ? `1/${Math.round(1 / len)}`
  : `${Math.floor(len)}${len % 1 ? '½' : ''}`);
const LETTERS = ['C', 'C♯\uFE0E', 'D', 'D♯\uFE0E', 'E', 'F', 'F♯\uFE0E', 'G', 'G♯\uFE0E', 'A', 'B♭\uFE0E', 'B'];
const SOLFEGE = ['DO', 'DO♯\uFE0E', 'RE', 'RE♯\uFE0E', 'MI', 'FA', 'FA♯\uFE0E', 'SOL', 'SOL♯\uFE0E', 'LA', 'SI♭\uFE0E', 'SI'];
// Note-name notation, app-wide (set in the drone's tuner, else the language's default): see I18N.notation in ../i18n.js.
const NOTATION_KEY = I18N.NOTATION_KEY;
const readNotation = () => I18N.notation();   // the chosen one, else the language's default (../i18n.js)
const noteName = (i) => { const v = readNotation(); return v === 'solfege' ? SOLFEGE[i] : v === 'letters' ? LETTERS[i] : `${SOLFEGE[i]} - ${LETTERS[i]}`; };
const MIN_OCT = 1, MAX_OCT = 6;
const MIN_MIDI = 12 * (MIN_OCT + 1), MAX_MIDI = 12 * (MAX_OCT + 1) + 11;
const freqOfMidi = (m) => 440 * Math.pow(2, (m - 69) / 12);
// Brass spectrum (same harmonic amplitudes as the drone's "Brass" preset).
const BRASS = [0.8, 1, 0.9, 0.75, 0.6, 0.5, 0.4, 0.3, 0.22, 0.16, 0.12, 0.09, 0.07];
const ATTACK = 0.003;        // s — near-instant, precise onset
const MIN_NOTE = 0.04;       // s — shortest sounding length
// Plucked note = body + tail. The body fills the selected length and decays by PLUCK_BODY_DB, so almost
// all the energy (99 % at 20 dB) is inside it; the tail then decays a further PLUCK_TAIL_DB, more slowly,
// over PLUCK_TAIL_RATIO × the length (at most PLUCK_MAX_TAIL), so the note is heard vanishing.
const PLUCK_BODY_DB = 20;
const PLUCK_TAIL_DB = 20;
const PLUCK_TAIL_RATIO = 1;
const PLUCK_MAX_TAIL = 0.5;  // s
const PLUCK_FADE = 0.03;     // s — final fade-out at the end of the tail

const $ = (id) => document.getElementById(id);
const measuresEl = $('measures');
const stageEl = $('stage');
const playBtn = $('play');
const beatInput = $('beatCount');
const measureInput = $('measureCount');
const tempoInput = $('tempo');
const tempoRange = $('tempoRange');
const tapBtn = $('tap');
const tapInfo = $('tapInfo');
const multSelect = $('tempoMult');
const tempoEff = $('tempoEff');
const miniTempo = $('miniTempo');
const denomInput = $('denom');

const defaultMeasure = (n) => Array.from({ length: n }, (_, i) => (i === 0 ? 'accent' : 'normal'));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// The groups of a measure as its accents make them now: each accent starts one.
const groupStarts = (beats) => beats.map((s) => s === 'accent');
const regroup = () => { if (state.groups) state.groups = state.measures.map(groupStarts); };   // for a new pattern
// Saved groups checked against their measures; null (grouping off) when there are none.
const readGroups = (groups, measures) => (Array.isArray(groups)
  ? measures.map((beats, m) => beats.map((_, i) => groups[m]?.[i] === true)) : null);
const effBpm = () => state.bpm * state.mult;
// Effective tempo in the label; highlighted (blue) only when the multiplier is not 1.
function showEff() {
  tempoEff.textContent = effBpm();
  miniTempo.textContent = effBpm() + ' BPM';
  miniTempo.classList.toggle('multiplied', state.mult !== 1);
  tempoEff.classList.toggle('multiplied', state.mult !== 1);
  multSelect.classList.toggle('multiplied', state.mult !== 1);
}

// ---------- State ----------
// The Structure text until the user writes their own: a 12-bar blues in F minor.
const DEFAULT_TUNE = `# Blues in F minor
- [A]
| Fm7 | % | % | % |
| Bbm7 | % | Fm7 | % |
| Db7 | C7 | Fm7 | C7 |`;
// measures: array of measures, each an array of beat states; all share the same beat count.
const state = {
  bpm: 120,
  mult: 1,          // tempo multiplier 1–4; the effective tempo is bpm × mult
  measures: [defaultMeasure(4)],
  lens: [4],        // active beats per measure (1..N); beats past it are "erased" but keep their state
  groups: null,     // beats drawn in groups (no space inside one): per measure, true where a group starts; null: off
  playing: false,
  normalMidi: 50,   // D3
  accentMidi: 38,   // D2
  mode: 'click',      // 'click' (plain sine tick) | 'instrument' (see settings dialog) | 'percussion' (WAV samples, see `perc`)
  timbre: 'brass',  // 'brass' = labelled "sustain" in the UI (sustained) | 'string' = labelled "pluck" (plucked); the stored values keep their old names
  noteLen: 1 / 3,   // note length, in beats (one of LENGTHS)
  perc: { accent: 'bass-snare:low', normal: 'bass-snare:high' },   // percussion hit of each beat, 'set:low|high': a folder in sounds/ (see PERC_SETS) and one of its two files
  percLink: true,   // Percussion dialog: picking an instrument for one beat picks it for the other too
  tune: DEFAULT_TUNE,   // tune structure, music grid markdown (Structure dialog): shown above the beats; with Instrument its chords replace the notes
  structOn: false,   // the |A7| toggle: the structure is used (grid shown, even empty; chords; loop); off, it is ignored
  structPlay: { normal: 'chord', accent: 'bass' },   // Instrument with a structure: what each beat plays ('none' | 'bass' | 'chord' | 'click' | 'perc')
  addPerc: { normal: false, accent: false },   // Instrument: these beats play the percussion too, with or without a structure
  noNote: { normal: false, accent: false },   // Instrument without a structure: these beats play no note ("none")
  silentPerc: '',   // Instrument: one of SILENT_PERCS
  // Structure dialog: the chords move `by` semitones up (dir 1) or down (-1). `cycles`: again every `every` passes of the
  // grid; else the whole grid is read transposed, and sounds transposed too unless `sound` is false.
  transpose: { on: false, cycles: false, sound: true, by: 5, dir: 1, every: 1 },
  intro: { on: false, measures: 1 },   // Structure dialog: click measures before the first play of the structure
  subs: {},         // beats divided into parts: 'm:i' → the states of its 2..MAX_PARTS parts (a beat without an entry is whole; see Beat parts)
  seq: { text: '2 2 3', total: '8', accents: '1 3 7', down: 'accent', up: 'normal', grouped: false },   // beat sequence dialog: its controls, as last confirmed
};
const MODES = ['click', 'instrument', 'percussion', 'mute'];   // 'mute': no sound, light only
const PERC_SETS = ['machine', 'bass-snare', 'darabuka', 'tapan', 'pier', 'cowbell', 'claves'];
const PERC_FILES = { pier: { low: 'pier_PAN.flac', high: 'pier_TA.flac' } };   // sets not using low.flac / high.flac
// A saved `perc`, checked: {accent, normal}, each 'set:hit'. A set name alone (older saves and presets: one name for
// both beats) is its low hit on the accent beat, its high one on the normal beat. null: invalid.
const PERC_HITS = { accent: 'low', normal: 'high' };   // the hit of each beat when one set plays both (Linked)
function readPerc(v) {
  const perc = {};
  for (const [beat, def] of Object.entries(PERC_HITS)) {
    const [set, hit = def] = String((typeof v === 'string' ? v : v?.[beat]) ?? '').split(':');
    if (!PERC_SETS.includes(set) || !['low', 'high'].includes(hit)) return null;
    perc[beat] = `${set}:${hit}`;
  }
  return perc;
}
const percSet = (v) => v.split(':')[0];
const linkedPerc = (set) => ({ accent: `${set}:low`, normal: `${set}:high` });
const isLinkedPerc = ({ accent, normal }) => accent === `${percSet(accent)}:low` && normal === `${percSet(accent)}:high`;
const beatCount = () => state.measures[0].length;   // grid width N (longest possible measure)
const lenOf = (m) => state.lens[m] ?? beatCount();   // active beats of measure m
// ---------- Beat parts ----------
// A beat can be divided radially into 2..MAX_PARTS equal parts, each with its own state (silent / normal / accent): they sound
// one after the other within the beat. The beat's own state is ignored meanwhile. Not available with grouped beats.
const subKey = (m, i) => `${m}:${i}`;
const subOf = (m, i) => state.subs[subKey(m, i)] ?? null;
const hasSubs = () => Object.keys(state.subs).length > 0;
// Saved parts checked against the measures (a key past them, or a bad entry, is dropped); always an object.
function readSubs(subs, measures) {
  const out = {};
  if (!subs || typeof subs !== 'object') return out;
  for (const [k, v] of Object.entries(subs)) {
    if (!/^\d+:\d+$/.test(k) || !Array.isArray(v) || v.length < 2 || v.length > MAX_PARTS) continue;
    const [m, i] = k.split(':').map(Number);
    if (m < measures.length && i < measures[0].length) out[k] = v.map((x) => (STATES.includes(x) ? x : 'silent'));
  }
  return out;
}
const copySubs = () => Object.fromEntries(Object.entries(state.subs).map(([k, v]) => [k, [...v]]));
// The state a beat shows elsewhere (mini display): that of its loudest part, or its own.
function beatState(m, i) {
  const sub = subOf(m, i);
  return sub ? (sub.includes('accent') ? 'accent' : sub.includes('normal') ? 'normal' : 'silent') : state.measures[m][i];
}

const isCustom = () => state.measures.some((_, m) => lenOf(m) < beatCount());
const normLens = (lens, count, n) => Array.from({ length: count }, (_, i) =>
  (Number.isInteger(lens?.[i]) ? clamp(lens[i], 1, n) : n));
// "3 × 7 beats" or, with erased beats, "2 custom bars"
const barsLabel = (n, count, custom) => (custom ? t('customBars', { n: count })
  : t('beatsN', { n, x: count > 1 ? `${n} × ${count}` : n }));
load();
state.tuneBars = Tune.parseTune(state.tune);
let tuneDoc = Grid.parse(state.tune);   // the same text as a grid to draw (grid.js)

let ctx = null;          // AudioContext (created on first user gesture)
let out = null;          // output gain: every sound goes through it (volume set by the home page)
let shellVol = 1;
let worker = null;       // timer worker (not throttled in background tabs like setInterval)
let nextTime = 0;        // audio time of the next beat to schedule
let nextMeasure = 0;     // measure index of the next beat to schedule
let nextBeat = 0;
let barCounter = 0;      // measures played since start: picks the bar of the tune (playBars())
let loopRestart = false; // a new loop: barCounter back to 0 at the next bar line
let introDue = false;    // an intro is wanted at the next bar line (if on, and there is a structure)
let introLeft = 0;       // intro measures still to play, the one being scheduled included
let introStart = 0, introEnd = 0;   // ctx times of the intro's first beat and of the first beat after it (0 = no intro)
let trShift = 0;         // semitones (0-11) the structure is transposed by now
let trCycles = 0;        // passes of the whole grid since the last transposition
let measureShift = 0;    // semitones the grid is shown transposed by in the measure being scheduled, chosen with measureBar
let measureSound = 0;   // semitones its chords sound transposed by
let measureBar;          // the tune's bar of the measure being scheduled, chosen on its first beat (undefined: to choose)        // beat index of the next beat to schedule
let queue = [];          // scheduled beats awaiting display: {m, i, t}
let litEl = null;
let rafId = 0;
let wakeLock = null;

// ---------- Persistence ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!s || !Number.isInteger(s.bpm) || !Array.isArray(s.measures) || !s.measures.length) return;
    const n = clamp(s.measures[0].length || 4, MIN_BEATS, MAX_BEATS);
    state.bpm = clamp(s.bpm, MIN_BPM, MAX_BPM);
    if (Number.isInteger(s.mult)) state.mult = clamp(s.mult, 1, 4);
    state.measures = s.measures.slice(0, MAX_MEASURES).map((m) =>
      Array.from({ length: n }, (_, i) => (STATES.includes(m?.[i]) ? m[i] : 'normal')));
    state.lens = normLens(s.lens, state.measures.length, n);
    // `true` (written by whoever replaces the beats from outside): group them by their accents.
    state.groups = s.groups === true ? state.measures.map(groupStarts)
      : readGroups(s.groups, state.measures);
    state.subs = readSubs(s.subs, state.measures);
    if (hasSubs()) state.groups = null;   // parts and groups exclude each other: the parts win
    if (Number.isInteger(s.normalMidi)) state.normalMidi = clamp(s.normalMidi, MIN_MIDI, MAX_MIDI);
    if (Number.isInteger(s.accentMidi)) state.accentMidi = clamp(s.accentMidi, MIN_MIDI, MAX_MIDI);
    if (MODES.includes(s.mode)) state.mode = s.mode;
    if (s.mode === 'drum') state.mode = 'percussion';   // legacy name
    if (s.perc === 'darabouka') s.perc = 'darabuka';   // old spelling in saved settings
    state.perc = readPerc(s.perc) ?? state.perc;
    state.percLink = s.percLink !== false;
    if (TIMBRES.includes(s.timbre)) state.timbre = s.timbre;
    state.noteLen = readLen(s) ?? state.noteLen;
    if (typeof s.tune === 'string') state.tune = s.tune;
    state.structOn = s.structOn === true;   // off unless the user turned it on, also for saves older than the toggle
    for (const k of ['normal', 'accent']) if (['none', 'bass', 'chord', 'click', 'perc'].includes(s.structPlay?.[k])) state.structPlay[k] = s.structPlay[k];
    state.addPerc = readFlags(s.addPerc);
    state.noNote = readFlags(s.noNote);
    if (SILENT_PERCS.includes(s.silentPerc)) state.silentPerc = s.silentPerc;
    const tr = s.transpose;
    if (tr) {
      state.transpose.on = tr.on === true;
      // saves older than `cycles` transposed in cycles only
      state.transpose.cycles = typeof tr.cycles === 'boolean' ? tr.cycles : tr.on === true;
      state.transpose.sound = tr.sound !== false;
      if (Number.isInteger(tr.by)) state.transpose.by = clamp(tr.by, 1, 11);
      if (tr.dir === -1 || tr.dir === 1) state.transpose.dir = tr.dir;
      if (Number.isInteger(tr.every)) state.transpose.every = clamp(tr.every, 1, 99);
    }
    state.intro.on = s.intro?.on === true;
    if (Number.isInteger(s.intro?.measures)) state.intro.measures = clamp(s.intro.measures, 1, 99);
    for (const k of ['text', 'total', 'accents']) if (typeof s.seq?.[k] === 'string') state.seq[k] = s.seq[k];
    for (const k of ['down', 'up']) if (STATES.includes(s.seq?.[k])) state.seq[k] = s.seq[k];
    if (typeof s.seq?.grouped === 'boolean') state.seq.grouped = s.seq.grouped;
  } catch { /* storage unavailable — use defaults */ }
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ bpm: state.bpm, mult: state.mult, measures: state.measures, lens: state.lens, groups: state.groups, subs: state.subs, normalMidi: state.normalMidi, accentMidi: state.accentMidi, noteLen: state.noteLen, timbre: state.timbre, mode: state.mode, perc: state.perc, percLink: state.percLink, tune: state.tune, structOn: state.structOn, structPlay: state.structPlay, addPerc: state.addPerc, noNote: state.noNote, silentPerc: state.silentPerc, transpose: state.transpose, intro: state.intro, seq: state.seq })); } catch {}
  report();
}

// ---------- Rendering ----------
function diskLabel(m, i) {
  const sub = subOf(m, i);
  return t('diskAria', { m: m + 1, i: i + 1, state: sub ? t('partsAria', { n: sub.length, list: sub.map((x) => t(x)).join(', ') }) : t(state.measures[m][i]) });
}

// Groups on the display: the fixed ones, else those grouping would make now.
function groupCount() {
  const starts = state.groups ?? state.measures.map(groupStarts);
  return starts.reduce((sum, g) => sum + 1 + g.slice(1, beatCount()).filter(Boolean).length, 0);
}
const groupBtn = $('groupToggle');
function syncGroupToggle() {
  const show = groupCount() > 1;
  groupBtn.hidden = !show;
  groupBtn.setAttribute('aria-checked', !!state.groups);
  groupBtn.disabled = hasSubs();   // not with divided beats
  groupBtn.title = hasSubs() ? t('groupNoParts') : '';
}
function toggleGroups() {
  if (hasSubs()) return;
  state.groups = state.groups ? null : state.measures.map(groupStarts);   // fixed until toggled again
  renderBeats();
  save();
}

function renderBeats() {
  const n = beatCount();
  const mCount = state.measures.length;
  stageEl.style.setProperty('--n', n);
  stageEl.style.setProperty('--m', mCount);
  stageEl.toggleAttribute('data-single', n === 1);   // one beat: drawn bigger
  // One beat: no silent state (a silent lone beat would play nothing).
  if (n === 1) state.measures.forEach((m) => { if (m[0] === 'silent') m[0] = 'normal'; });
  // Only one group on the whole display (one measure, nothing split): that is not grouping, so it goes off.
  if (mCount === 1 && state.groups && !state.groups[0]?.slice(1, n).includes(true)) state.groups = null;
  stageEl.toggleAttribute('data-grouped', !!state.groups);   // square disks
  syncGroupToggle();
  // No length handle with one beat (nothing to erase) or one measure (unless it is already erased, so it can still be restored).
  stageEl.toggleAttribute('data-nohandle', n === 1 || (mCount === 1 && !isCustom()));

  // Reuse existing rows/disks, add/remove the difference.
  while (measuresEl.children.length > mCount) measuresEl.lastElementChild.remove();
  while (measuresEl.children.length < mCount) {
    const row = document.createElement('div');
    row.className = 'beats';
    row.setAttribute('role', 'group');
    row.innerHTML = '<div class="cells"><i class="strike" aria-hidden="true"></i>'
      + '<button type="button" class="handle"><svg viewBox="0 0 12 24" aria-hidden="true"><path d="M0 2h2.6v20H0zM12 2L2.6 12 12 22z"/></svg></button></div>';
    measuresEl.append(row);
  }
  [...measuresEl.children].forEach((row, m) => {
    row.setAttribute('aria-label', t('measureAria', { m: m + 1 }));
    const cells = row.firstElementChild;
    const strike = cells.querySelector('.strike');
    let disks = [...cells.querySelectorAll('.disk')];
    while (disks.length > n) disks.pop().remove();
    while (disks.length < n) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'disk';
      strike.before(b);
      disks.push(b);
    }
    disks.forEach((el, i) => {
      el.dataset.measure = m;
      el.dataset.index = i;
      el.dataset.state = subOf(m, i) ? 'parts' : state.measures[m][i];
      el.textContent = n > 1 && n <= 16 ? i + 1 : '';
      el.setAttribute('aria-label', diskLabel(m, i));
      paintDisk(el);
    });
    paintRow(m);
  });
  if (litEl && !litEl.isConnected) litEl = null;
  placeGroupRing();   // grouping or lengths may have changed while playing
  renderMiniBeats();
}

// Tiny beat display, floating at the bottom left of the full-screen grid: one row of dots per measure, the states' colours,
// erased beats dimmed, the beat being played lit (setLit). A click collapses it to one disk that flashes on every beat in
// that beat's colour; another click opens it again. Dragging moves it around the grid view (both in memory only).
const miniBeats = $('miniBeats'), miniRows = $('miniRows'), miniOne = $('miniOne');
// Moving it: miniPos is where the user put it, as distances from the bottom left corner (so that collapsing keeps that
// corner); what is applied is clamped into the view, again whenever its size or the view's changes.
const MINI_DRAG_PX = 6;   // less than this is still a click
let miniPos = null, miniDrag = null, miniMoved = false;
function placeMiniBeats() {
  const view = $('gridView');
  if (!miniPos || view.hidden) return;
  const clamp = (v, max) => Math.min(Math.max(v, 0), Math.max(max, 0));
  miniBeats.style.left = `${clamp(miniPos.left, view.clientWidth - miniBeats.offsetWidth)}px`;
  miniBeats.style.bottom = `${clamp(miniPos.bottom, view.clientHeight - miniBeats.offsetHeight)}px`;
}
const miniResize = new ResizeObserver(placeMiniBeats);
miniResize.observe(miniBeats);
miniResize.observe($('gridView'));
miniBeats.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.isPrimary) return;
  miniMoved = false;
  miniDrag = { x: e.clientX, y: e.clientY, left: miniBeats.offsetLeft, bottom: $('gridView').clientHeight - miniBeats.offsetTop - miniBeats.offsetHeight };
  miniBeats.setPointerCapture(e.pointerId);
});
miniBeats.addEventListener('pointermove', (e) => {
  if (!miniDrag || !e.isPrimary) return;
  const dx = e.clientX - miniDrag.x, dy = e.clientY - miniDrag.y;
  if (!miniMoved && Math.hypot(dx, dy) < MINI_DRAG_PX) return;
  miniMoved = true;
  miniBeats.classList.add('dragging');
  miniPos = { left: miniDrag.left + dx, bottom: miniDrag.bottom - dy };
  placeMiniBeats();
});
for (const ev of ['pointerup', 'pointercancel']) miniBeats.addEventListener(ev, () => {
  if (miniMoved) miniPos = { left: parseFloat(miniBeats.style.left), bottom: parseFloat(miniBeats.style.bottom) };   // where it is, not past the edge
  miniDrag = null;
  miniBeats.classList.remove('dragging');
});
miniBeats.addEventListener('click', (e) => {
  if (miniMoved && e.detail) return;   // the end of a drag (detail 0: the keyboard)
  const collapsed = miniBeats.classList.toggle('collapsed');
  miniBeats.setAttribute('aria-expanded', !collapsed);
});
function renderMiniBeats() {
  if ($('gridView').hidden) return;
  miniRows.textContent = '';
  miniRows.toggleAttribute('data-grouped', !!state.groups);
  state.measures.forEach((beats, m) => {
    const row = miniRows.appendChild(document.createElement('span'));
    row.className = 'mini-row';
    beats.forEach((st, i) => {
      const d = row.appendChild(document.createElement('i'));
      d.dataset.state = beatState(m, i);
      if (i >= lenOf(m)) d.dataset.erased = '';
      if (isJoined(m, i)) d.dataset.joined = '';
      if (endsGroup(m, i)) d.dataset.end = '';
    });
  });
  if (litEl) setMiniLit(litEl.dataset.measure, litEl.dataset.index);
}
let miniLit = null;
function setMiniLit(m, i) {
  miniLit?.classList.remove('lit');
  miniLit = m == null ? null : miniRows.children[m]?.children[i] ?? null;
  miniLit?.classList.add('lit');
  // the single disk (collapsed): a flash in the beat's colour, restarted on every beat
  miniOne.classList.remove('flash');
  if (!miniLit) return;
  miniOne.dataset.state = miniLit.dataset.state;
  void miniOne.offsetWidth;
  miniOne.classList.add('flash');
}

// Grouped beats: a beat touches the one before it unless it starts a group.
const isJoined = (m, i) => !!state.groups && i > 0 && !state.groups[m]?.[i];

const endsGroup = (m, i) => i === beatCount() - 1 || !isJoined(m, i + 1);

// Marks the erased beats of a measure (those past its length) and the grouped ones, and positions the strike-through.
function paintRow(m) {
  const cells = measuresEl.children[m]?.firstElementChild;
  if (!cells) return;
  const len = lenOf(m), n = beatCount();
  cells.style.setProperty('--len', len);
  cells.toggleAttribute('data-custom', len < n);
  cells.querySelectorAll('.disk').forEach((el, i) => {
    const erased = i >= len;
    el.toggleAttribute('data-erased', erased);
    el.disabled = erased;
    el.toggleAttribute('data-joined', isJoined(m, i));
    el.toggleAttribute('data-end', endsGroup(m, i));
  });
  // Spaces left among the active beats and in the whole row: they place the handle and the strike (style.css).
  const gaps = (count) => state.measures[m].slice(1, count).filter((_, i) => !isJoined(m, i + 1)).length;
  cells.style.setProperty('--gl', gaps(len));
  cells.style.setProperty('--gt', gaps(n));
  const h = cells.querySelector('.handle');
  h.setAttribute('aria-label', t('handleAria', { m: m + 1, len, n }));
}

function setLen(m, len) {
  len = clamp(Math.round(len), 1, beatCount());
  if (!Number.isFinite(len) || len === lenOf(m)) return;
  state.lens[m] = len;
  paintRow(m);
  placeGroupRing();
  save();
}

function diskAt(m, i) {
  return measuresEl.children[m]?.firstElementChild.children[i] ?? null;
}

// Grouped beats, playing: one white outline around the whole group of the lit beat (its erased beats left out).
const groupRing = document.createElement('i');
groupRing.className = 'group-ring';
groupRing.setAttribute('aria-hidden', 'true');
function placeGroupRing() {
  if (!state.groups || !litEl) { groupRing.remove(); return; }
  const m = +litEl.dataset.measure, i = +litEl.dataset.index;
  let first = i, last = i;
  while (isJoined(m, first)) first--;
  while (!endsGroup(m, last) && last + 1 < lenOf(m)) last++;
  const before = state.groups[m].slice(1, first + 1).filter(Boolean).length;   // spaces left of the group
  groupRing.style.setProperty('--first', first);
  groupRing.style.setProperty('--before', before);
  groupRing.style.setProperty('--size', last - first + 1);
  if (groupRing.parentElement !== litEl.parentElement) litEl.parentElement.append(groupRing);   // last: disks keep their indices
}

// A divided beat: its parts as a pie (an SVG under the number, so the cuts are smooth), each wedge in its state's colour,
// the part being played in the lit colour (litPart: its index, or 'all' for the whole beat).
let litPart = null;
function paintDisk(el) {
  const sub = subOf(+el.dataset.measure, +el.dataset.index);
  let svg = el.querySelector('.parts');
  if (!sub) { svg?.remove(); return; }
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'parts');
    svg.setAttribute('aria-hidden', 'true');
    el.prepend(svg);
  }
  const lit = el === litEl ? litPart : null, n = sub.length;
  svg.textContent = '';
  sub.forEach((st, k) => {
    const w = document.createElementNS(SVG_NS, 'path');
    w.setAttribute('d', wedgePath(k, n, 50));
    w.setAttribute('class', lit === 'all' || k === lit ? `${st} lit` : st);
    svg.append(w);
  });
  for (let k = 0; k < n; k++) {   // the cuts
    const a = ((k - 0.5) / n) * 2 * Math.PI - Math.PI / 2;
    const c = document.createElementNS(SVG_NS, 'path');
    c.setAttribute('d', `M50 50L${(50 + 50 * Math.cos(a)).toFixed(2)} ${(50 + 50 * Math.sin(a)).toFixed(2)}`);
    c.setAttribute('class', 'cut');
    svg.append(c);
  }
}

let offTimer = 0;
function setLit(el, part = null) {
  clearTimeout(offTimer);
  const prev = litEl;
  if (el && el === litEl) {
    // Same disk again (single beat, single measure): retrigger the flash.
    el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit');
  } else {
    litEl?.classList.remove('lit');
    litEl = el;
    el?.classList.add('lit');
  }
  litPart = part;
  if (prev?.isConnected && prev !== el) paintDisk(prev);
  if (el) paintDisk(el);
  placeGroupRing();
  setMiniLit(el?.dataset.measure, el?.dataset.index);
  // A lone beat is the only disk, so it would stay lit with no visible change: switch it off for the second half of the beat.
  if (el && !subOf(0, 0) && state.measures.length === 1 && lenOf(0) === 1) {
    offTimer = setTimeout(() => { el.classList.remove('lit'); setMiniLit(null); }, 30000 / effBpm());
  }
}

function syncInputs() {
  beatInput.value = beatCount();
  measureInput.value = state.measures.length;
  tempoInput.value = state.bpm;
  tempoRange.value = state.bpm;
  multSelect.value = state.mult;
  showEff();
  denomInput.value = lenLabel(state.noteLen);
}

// ---------- Audio ----------
function ensureAudio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    out = ctx.createGain();
    out.gain.value = shellVol;
    out.connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  if (state.mode === 'percussion' || instPerc()) loadPercs();
  if (!worker) {
    const src = `let id=null;onmessage=e=>{if(e.data==='start'){clearInterval(id);id=setInterval(()=>postMessage(0),${TICK_MS});}else{clearInterval(id);id=null;}};`;
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    worker.onmessage = scheduler;
  }
}

// Plain click: short sine tick.
function sineClick(time, accent) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(accent ? 1760 : 1100, time);
  const peak = accent ? 0.9 : 0.6;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + (accent ? 0.08 : 0.05));
  osc.connect(gain).connect(out);
  osc.start(time);
  osc.stop(time + 0.1);
}

// Percussion mode: each set is a folder sounds/<set>/ with low.flac and high.flac;
// each of the two beats plays one of these hits (`state.perc`). To change a set's sounds, replace its two files (and bump VERSION in sw.js).
const percBuffers = {};   // set -> {low, high}
const percLoading = {};   // set -> Promise
// Instrument, a beat also (or, with a structure, only) playing the percussion: its samples are needed too.
const instPerc = () => state.mode === 'instrument' && (!!state.silentPerc || Object.values(state.addPerc).includes(true) || (state.structOn && Object.values(state.structPlay).includes('perc')));
function loadPerc(set) {
  percLoading[set] ??= Promise.all(['low', 'high'].map(async (kind) => {
    try {
      const res = await fetch(`sounds/${set}/${PERC_FILES[set]?.[kind] ?? kind + '.flac'}`);
      (percBuffers[set] ??= {})[kind] = await ctx.decodeAudioData(await res.arrayBuffer());
    } catch { /* missing or undecodable: that drum stays silent */ }
  }));
  return percLoading[set];
}
const loadPercs = () => Promise.all(Object.values(state.perc).map((v) => loadPerc(percSet(v))));   // the sets in use
function percHit(time, accent) {
  const [set, hit] = state.perc[accent ? 'accent' : 'normal'].split(':');
  const buf = percBuffers[set]?.[hit];
  if (!buf) return;
  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buf;
  gain.gain.value = accent ? 1 : 0.85;
  src.connect(gain).connect(out);
  src.start(time);
}

let brassWave = null;
// notes: midi notes to play in instrument mode instead of the normal / accent note (from the tune).
function click(time, accent, dur = (60 / effBpm()) * state.noteLen, notes = null) {
  if (state.mode === 'mute') return;
  if (state.mode === 'click') return sineClick(time, accent);
  if (state.mode === 'percussion') return percHit(time, accent);
  if (!brassWave) {
    const re = new Float32Array(BRASS.length + 1), im = new Float32Array(BRASS.length + 1);
    BRASS.forEach((v, k) => { im[k + 1] = v; });
    brassWave = ctx.createPeriodicWave(re, im);
  }
  dur = Math.max(MIN_NOTE, dur);
  const midis = notes?.length ? notes : [accent ? state.accentMidi : state.normalMidi];
  const peak = (accent ? 0.5 : 0.35) / Math.sqrt(midis.length);   // spectrum sums to ~6.3, so scale down
  for (const midi of midis) instrumentNote(time, dur, midi, peak);
}

function instrumentNote(time, dur, midi, peak) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.setPeriodicWave(brassWave);
  osc.frequency.setValueAtTime(freqOfMidi(midi), time);
  const end = time + dur;
  gain.gain.setValueAtTime(0.0001, time);
  if (state.timbre === 'brass') {
    // Sustained note: short attack, flat body, quick release; the filter opens during the
    // attack so the upper harmonics bloom just after the onset.
    const att = Math.min(0.012, dur * 0.3);
    const rel = Math.min(0.035, dur * 0.4);
    gain.gain.linearRampToValueAtTime(peak, time + att);
    gain.gain.setValueAtTime(peak, end - rel);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    const f = freqOfMidi(midi);
    lp.frequency.setValueAtTime(f * 2, time);
    lp.frequency.exponentialRampToValueAtTime(Math.min(f * 14, 18000), time + att * 2.5);
    osc.connect(lp).connect(gain);
  } else {
    // Plucked: instant attack, exponential body over `dur`, then a slower exponential tail (see PLUCK_*).
    const db = (x) => 10 ** (-x / 20);
    const tail = Math.min(dur * PLUCK_TAIL_RATIO, PLUCK_MAX_TAIL);
    const ring = dur + tail;
    gain.gain.linearRampToValueAtTime(peak, time + ATTACK);
    gain.gain.exponentialRampToValueAtTime(peak * db(PLUCK_BODY_DB), end);
    gain.gain.exponentialRampToValueAtTime(peak * db(PLUCK_BODY_DB + PLUCK_TAIL_DB), time + ring);
    gain.gain.linearRampToValueAtTime(0, time + ring + PLUCK_FADE);
    osc.connect(gain);
    gain.connect(out);
    osc.start(time);
    osc.stop(time + ring + PLUCK_FADE + 0.01);
    return;
  }
  gain.connect(out);
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

// The midi notes of a structure's slot, transposed by `shift` semitones: the bass stays in its G♯1-G2 range (32-43),
// the other tones stay in their octave (from F3, extensions from F4).
function transposeNotes(slot, play, shift) {
  if (play === 'bass') return slot.root.map((m) => 32 + (m - 32 + shift) % 12);
  return slot.rest.map((m) => { const low = m < 65 ? 53 : 65; return low + (m - low + shift) % 12; });
}

// The chord names of a drawn grid, transposed (the written name is kept on the element, restored at 0).
const TR_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const TR_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const transposeName = (name, shift) => (shift ? name.replace(/(^|\/)([A-G])([♭♯]?)/g, (m, sep, l, acc) =>
  sep + TR_NAMES[(TR_PC[l] + (acc === '♯' ? 1 : acc === '♭' ? 11 : 0) + shift) % 12]) : name);
// The interval of the transposition as semitones up (0-11), and the one the whole grid is shown by (not in cycles).
const trInterval = () => (state.transpose.by * state.transpose.dir + 12) % 12;
const inCycles = () => state.transpose.on && state.transpose.cycles;
const gridShift = () => (state.transpose.on && !state.transpose.cycles ? trInterval() : 0);
// The structure's text with its chords `shift` semitones up, spelled with b and #. Only chords change: not the titles,
// section names, comments, {texts} or lines of plain text.
const TEXT_NAMES = TR_NAMES.map((n) => n.replace('♭', 'b').replace('♯', '#'));
const isChordToken = (s) => !!Tune.parseChord(s.replace(/♭/g, 'b').replace(/♯/g, '#'));
function transposeText(text, shift) {
  if (!shift) return text;
  const move = (chord) => chord.replace(/(^|\/)([A-G])([#b♯♭]?)/g, (m, sep, l, acc) =>
    sep + TEXT_NAMES[(TR_PC[l] + (/[#♯]/.test(acc) ? 1 : acc ? 11 : 0) + shift) % 12]);
  return text.split('\n').map((line) => {
    if (/^\s*(#|-\s|-\s*\[|<|%vspace|Author:|Copyright:|Tempo:)/i.test(line)) return line;
    // odd parts are kept as they are: comments, {texts}, (remarks), spaces and bar lines
    const parts = line.split(/(\/\/.*$|\{[^}]*\}|(?<![^\s|[\]:])\([^)]*\)|[\s|[\]:]+)/);
    const tokens = parts.filter((p, i) => i % 2 === 0 && p);
    const chords = /[|[\]]|:/.test(line) || tokens.every((p) => /^(%|!|\.|\/|-|-\d+-|=+)$/.test(p) || isChordToken(p));
    return chords ? parts.map((p, i) => (i % 2 === 0 && p && isChordToken(p) ? move(p) : p)).join('') : line;
  }).join('\n');
}
// The text shown: while the whole grid is transposed (not in cycles), transposed (in blue) and not editable.
function syncTuneText() {
  const area = $('soundSeqText'), shift = gridShift();   // 0: off, or in cycles
  const text = transposeText(state.tune, shift);
  area.readOnly = shift !== 0;
  if (area.value !== text) area.value = text;
}
function transposeGrid(box, shift) {
  for (const el of box.querySelectorAll('.mg-chord:not(.mg-same, .mg-beat, .mg-break)')) {
    const src = (el.dataset.src ??= el.textContent);
    const text = transposeName(src, shift);
    if (el.textContent === text) continue;
    if ('chord' in el.dataset) Grid.setChord(el, text); else el.textContent = text;
  }
}

function scheduler() {
  const horizon = ctx.currentTime + LOOKAHEAD;
  while (nextTime < horizon) {
    if (countInEnd && nextTime >= countInEnd - 1e-6) break;   // count-in: one pass of the measures only
    // Counts may have changed since the last tick.
    if (nextMeasure >= state.measures.length) nextMeasure = 0;
    if (introLeft) nextMeasure = 0;   // the intro repeats the first measure
    if (nextBeat >= lenOf(nextMeasure)) nextBeat = 0;

    if (nextBeat === 0 || measureBar === undefined) {   // a bar line: the tune's bar for this measure (a new loop starts here)
      if (loopRestart) { barCounter = 0; trShift = 0; trCycles = 0; loopRestart = false; }
      if (!inCycles()) { trShift = 0; trCycles = 0; }
      measureShift = inCycles() ? trShift : gridShift();
      // the grid transposed for reading only: it sounds as written
      measureSound = !inCycles() && !state.transpose.sound ? 0 : measureShift;
      const bars = playBars();
      measureBar = bars.length ? bars[barCounter % bars.length] : null;
      if (!bars.length || !state.intro.on) introLeft = introEnd = 0;
      else if (introDue) { introLeft = state.intro.measures; nextMeasure = 0; introStart = nextTime; }
      introDue = false;
    }
    const intro = introLeft > 0;
    if (nextBeat >= lenOf(nextMeasure)) nextBeat = 0;
    const s = state.measures[nextMeasure][nextBeat];
    // recomputed at each beat of the intro: the tempo may change meanwhile
    if (intro) introEnd = nextTime + (introLeft * lenOf(nextMeasure) - nextBeat) * 60 / effBpm();
    // The player's loop ends at loopEnd: the last beat before it (and any after) is not played, so it does not
    // crowd the beat 1 that restarts with the loop (30 ms tolerance: a loop of whole beats puts it exactly one beat before B).
    const cut = loopEnd && nextTime >= loopEnd - 60 / effBpm() - 0.03;
    if (!cut) {
      const tuneBar = measureBar;   // shown whatever the sound
      const beatLen = 60 / effBpm();
      const sub = subOf(nextMeasure, nextBeat);   // a divided beat: its parts play one after the other
      const parts = sub ?? [s];
      const partLen = beatLen / parts.length;
      const whole = partLen < MIN_PART_ANIM;   // too quick to follow: light the whole beat, once
      const instr = !intro && !!tuneBar && state.mode === 'instrument';   // the chords replace the notes
      const slot = instr ? Tune.slotAt(tuneBar, nextBeat, lenOf(nextMeasure)) : null;
      parts.forEach((ps, k) => {
        const time = nextTime + k * partLen;
        let notes = null, hit = null, muted = ps === 'silent';
        let addPerc = !intro && !muted && state.mode === 'instrument' && state.addPerc[ps === 'accent' ? 'accent' : 'normal'];
        let noNote = !instr && state.mode === 'instrument' && state.noNote[ps === 'accent' ? 'accent' : 'normal'];
        if (!muted && instr) {
          const play = state.structPlay[ps === 'accent' ? 'accent' : 'normal'];   // Sound settings: bass / chord / click / percussion
          if (!slot) muted = true;
          else if (play === 'none') noNote = true;
          else if (play === 'click' || play === 'perc') hit = play;
          else notes = transposeNotes(slot, play, measureSound);
          if (!slot || play === 'perc') addPerc = false;   // no chord: silent; the percussion already: not twice
        }
        // the click, or the percussion set chosen in the Percussion dialog (accent = its low sound, normal = its high one)
        if (intro) {   // the plain click, whatever the sound; a silent beat (all its parts) clicks as a normal one
          const counted = !muted || (k === 0 && beatState(nextMeasure, nextBeat) === 'silent');
          if (counted && state.mode !== 'mute') sineClick(time, ps === 'accent');
        }
        else if (!muted && !noNote) hit === 'click' ? sineClick(time, ps === 'accent') : hit === 'perc' ? percHit(time, ps === 'accent')
          : click(time, ps === 'accent', sub ? Math.min(beatLen * state.noteLen, partLen) : undefined, notes);
        if (addPerc) percHit(time, ps === 'accent');
        // a silent beat's percussion (not where the structure has no chord); percHit's "accent" is the low sound
        if (!intro && ps === 'silent' && state.mode === 'instrument' && state.silentPerc && !(instr && !slot)) percHit(time, state.silentPerc === 'low');
        if (!whole || k === 0) queue.push({ m: nextMeasure, i: nextBeat, p: sub ? (whole ? 'all' : k) : null, t: time, bar: tuneBar, shift: measureShift, intro });
      });
    }

    nextTime += 60 / effBpm();
    if (++nextBeat >= lenOf(nextMeasure)) {
      nextBeat = 0;
      if (intro) { introLeft--; continue; }   // not a bar of the structure; the measures start over after it
      nextMeasure = (nextMeasure + 1) % state.measures.length;
      barCounter++;
      const gridLen = playBars().length;   // the grid restarts when all its bars (or the selected ones) have been played
      if (gridLen && barCounter % gridLen === 0 && inCycles() && ++trCycles >= state.transpose.every) {
        trShift = (trShift + trInterval()) % 12;
        trCycles = 0;
      }
    }
  }
}

// The structure being played: the section of the bar being played drawn as a grid (Grid.renderPart), its pass
// ("A 1/2") at the left, the written bar being played highlighted (found by its key, the same in tune.js and grid.js).
const tuneLine = $('tuneLine');
let tuneGroup = null, tuneCur = null;
// Scrolls box so that el is in view (only box: scrollIntoView would also scroll the home page around the iframe).
function keepInView(box, el) {
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.top < b.top) box.scrollTop += r.top - b.top;
  else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
}
let tuneKey = null;   // the key of the bar highlighted (null: none)
let tuneShift = 0;    // semitones the grids are shown transposed by
function showTune(bar, highlight = true, shift = 0) {
  tuneShift = shift;
  tuneKey = bar && highlight ? bar.key : null;
  markGridView();
  if (!bar) {
    if (state.structOn) {   // the toggle on, no bars: the empty white sheet (a click on it opens the Structure dialog)
      if (tuneGroup !== 'empty') {
        tuneGroup = 'empty'; tuneCur = null;
        tuneLine.innerHTML = '<svg class="tune-empty-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.83 2.83 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>';
        tuneLine.classList.add('empty');
        tuneLine.hidden = false;
      }
    } else if (tuneGroup || !tuneLine.hidden) { tuneGroup = null; tuneCur = null; tuneLine.hidden = true; tuneLine.textContent = ''; tuneLine.classList.remove('empty'); }   // also after reloadSaved, which forgets tuneGroup
    return;
  }
  if (bar.group !== tuneGroup) {
    tuneGroup = bar.group;
    tuneCur = null;
    tuneLine.classList.remove('empty');
    const part = tuneDoc.partOf.get(bar.key);
    tuneLine.textContent = '';
    if (part != null) tuneLine.append(Grid.renderPart(tuneDoc, part, tuneGroup.label.slice(tuneGroup.name.length).trim()));
    tuneLine.hidden = part == null;
  }
  tuneLine.append(enlargeHint);   // kept over a redrawn grid
  transposeGrid(tuneLine, shift);
  const cur = highlight ? tuneLine.querySelector(`[data-key="${bar.key}"]`) : null;
  if (!cur) tuneLine.scrollTop = 0;
  if (cur === tuneCur) return;
  tuneCur?.classList.remove('on');
  tuneCur = cur;
  if (!cur) return;
  cur.classList.add('on');
  keepInView(tuneLine, cur);   // when the rows do not all fit
}

// A small label at the bottom of the grid says it can be enlarged; it fades out while the metronome plays
// (.tune-line.playing, set by start() / stop()). Not on the empty sheet (a click there opens the Structure dialog).
const enlargeHint = Object.assign(document.createElement('span'), { className: 'enlarge-hint', textContent: t('enlargeHint') });
enlargeHint.dataset.i18n = 'enlargeHint';   // i18n.js retranslates it on a language change

// Full-screen grid: a click (or Enter / Space) on the grid above the beats shows the whole tune on a white page over the
// metronome, the bar being played highlighted and kept in view; bottom right: (i), edit, back, full screen and play.
// Back or Esc goes back (a click on the page does nothing). The metronome underneath is inert meanwhile.
const gridView = $('gridView'), gridViewPage = $('gridViewPage'), gridPlay = $('gridPlay');
let gridViewCur = null;
function renderGridView() {
  if (gridView.hidden) return;
  gridViewPage.textContent = '';
  gridViewPage.append(Grid.render(tuneDoc));
  gridViewCur = null;
  picking = null;
  gridConfirm.hidden = true;
  applySel();
  markGridView();
}

// Bar selection: a double click (or double tap, or a long press) on a bar selects it (blue) and waits for a click on another bar; then every
// bar between the two (in reading order) is selected and a small ✓ button appears at the corner of the last one: it
// confirms the range, which stays highlighted (.sel), back to normal. Before confirming, another click moves the end of
// the range, a double click starts again; a click off the bars or Esc cancels (the confirmed range comes back). A single
// click alone selects nothing. The range is kept by its bars' keys, in memory only.
const gridConfirm = $('gridConfirm'), gridClear = $('gridClear');
let gridSel = null;   // confirmed range: [first key, last key]; it is looped (playBars)

// The bars to play: with a selection, its bars as written (reading order, repeats and endings ignored: the bars seen),
// looped; else the whole tune as played (Tune.parseTune). A written bar takes the slots of its first pass.
let loopCache = null;
function playBars() {
  if (!state.structOn) return [];   // the |A7| toggle off: no structure
  if (!gridSel) return state.tuneBars;
  if (loopCache && loopCache.sel === gridSel && loopCache.all === state.tuneBars) return loopCache.bars;
  const keys = tuneDoc.items.filter((x) => x.type === 'row').flatMap((r) => r.bars.map((b) => b.key));
  let i = keys.indexOf(gridSel[0]), j = keys.indexOf(gridSel[1]), bars = [];
  if (i >= 0 && j >= 0) {
    if (i > j) [i, j] = [j, i];
    bars = keys.slice(i, j + 1).flatMap((k) => {
      const at = state.tuneBars.findIndex((b) => b.key === k);
      return at < 0 ? [] : state.tuneBars.slice(at, at + state.tuneBars[at].rest);   // a pause: all its measures
    });
  }
  loopCache = { sel: gridSel, all: state.tuneBars, bars: bars.length ? bars : state.tuneBars };
  return loopCache.bars;
}
function setLoop(sel) {
  gridSel = sel;
  loopRestart = state.playing;
  applySel();
  idleTune();
}
// the ✓ / × buttons: at the top right corner of a bar, inside the scrolling page (so they scroll with it)
function placeAt(btn, block) {
  const p = gridViewPage.getBoundingClientRect(), r = block.querySelector('.mg-bar').getBoundingClientRect(), size = 34;
  btn.style.left = Math.min(r.right - p.left + gridViewPage.scrollLeft - size / 2, gridViewPage.clientWidth - size - 4) + 'px';
  btn.style.top = (r.top - p.top + gridViewPage.scrollTop - size / 2) + 'px';
  gridViewPage.append(btn);
  btn.hidden = false;
}
let picking = null;   // { first: block, last: block | null }
const gridBlocks = () => [...gridViewPage.querySelectorAll('.mg-block[data-key]')];
function markRange(cls, a, b) {
  const all = gridBlocks();
  let i = all.indexOf(a), j = all.indexOf(b);
  if (i > j) [i, j] = [j, i];
  all.forEach((e, k) => e.classList.toggle(cls, i >= 0 && k >= i && k <= j));
}
function applySel() {
  gridClear.hidden = true;
  if (gridView.hidden) return;
  const all = gridBlocks();
  const find = (k) => all.find((e) => e.dataset.key === k);
  const a = gridSel && find(gridSel[0]), b = gridSel && find(gridSel[1]);
  if (!a || !b) gridSel = null;
  markRange('sel', a, b);
}
gridClear.addEventListener('click', (e) => { e.stopPropagation(); setLoop(null); });
function endPick() {
  picking = null;
  gridConfirm.hidden = true;
  for (const e of gridBlocks()) e.classList.remove('pick');
  applySel();
}
function startPick(bar) {   // a double click or a long press: this bar alone, the confirmed range hidden meanwhile
  for (const x of gridBlocks()) x.classList.remove('pick', 'sel');
  picking = { first: bar, last: null };
  bar.classList.add('pick');
  gridConfirm.hidden = true;
  gridClear.hidden = true;
}
// Long press on a bar (LONG_PRESS_MS without moving more than 10 px) = double click; the click that may follow the
// release is ignored (longPressed).
const LONG_PRESS_MS = 500;
let pressTimer = 0, pressAt = null, longPressed = false;
gridViewPage.addEventListener('pointerdown', (e) => {
  const bar = e.target.closest('.mg-block[data-key]');
  clearTimeout(pressTimer);
  longPressed = false;
  if (!bar || e.button > 0) return;
  pressAt = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => { longPressed = true; lastTap = null; startPick(bar); }, LONG_PRESS_MS);
});
gridViewPage.addEventListener('pointermove', (e) => {
  if (pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 10) clearTimeout(pressTimer);   // a scroll
});
for (const ev of ['pointerup', 'pointercancel']) gridViewPage.addEventListener(ev, () => { clearTimeout(pressTimer); pressAt = null; });
let lastTap = null;   // the last click on a bar, to tell a double click / double tap (dblclick is unreliable on touch)
gridViewPage.addEventListener('click', (e) => {
  if (longPressed) { longPressed = false; return; }   // the release of a long press
  const bar = e.target.closest('.mg-block[data-key]');
  const dbl = !!bar && lastTap?.bar === bar && e.timeStamp - lastTap.t < 400;
  lastTap = dbl ? null : { bar, t: e.timeStamp };
  gridClear.hidden = true;
  if (!bar) { if (picking) endPick(); return; }
  if (dbl) { startPick(bar); return; }
  if (!picking) {   // a single click selects nothing; on the loop, it shows the × that removes it, at that bar
    if (bar.classList.contains('sel')) placeAt(gridClear, bar);
    return;
  }
  picking.last = bar;   // the end of the range (a later click moves it)
  markRange('pick', picking.first, bar);
  placeAt(gridConfirm, bar);   // ✓ at the corner of the last bar clicked
});
gridConfirm.addEventListener('click', (e) => {
  e.stopPropagation();
  const sel = [picking.first.dataset.key, picking.last.dataset.key];
  picking = null;
  for (const x of gridBlocks()) x.classList.remove('pick');
  gridConfirm.hidden = true;
  setLoop(sel);
});
function markGridView() {
  transposeGrid(gridViewPage, tuneShift);
  if (gridView.hidden) return;
  const cur = tuneKey ? gridViewPage.querySelector(`[data-key="${tuneKey}"]`) : null;
  if (cur === gridViewCur) return;
  gridViewCur?.classList.remove('on');
  gridViewCur = cur;
  if (cur) { cur.classList.add('on'); keepInView(gridViewPage, cur); }
}
function openGridView(open) {
  gridView.hidden = !open;
  document.querySelector('main.app').inert = open;
  if (open) { gridViewPage.scrollTop = 0; renderMiniBeats(); renderGridView(); gridPlay.focus(); }
  else { if (picking) endPick(); exitFullScreen(); tuneLine.focus(); }
}
// Full screen (the browser's, of the grid view): the full-screen button becomes a normal-view one. Hidden where the
// browser does not allow it (iPhone; the home page's iframe needs allow="fullscreen"). Esc, the system's gestures or
// Back leave it too (fullscreenchange).
const gridFsBtn = $('gridFullScreen'), gridNormalBtn = $('gridNormal');
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
gridFsBtn.hidden = !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
function exitFullScreen() {
  if (!fsElement()) return;
  (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
}
function syncFullScreen() {
  const on = fsElement() === gridView;
  gridNormalBtn.hidden = !on;
  gridFsBtn.hidden = on || !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  showGridBar();   // out of full screen it stays; in it, it hides 2 s later
}
// In full screen the button bar slides out right 2 s after the last interaction (pointer or key in the view); a small
// tab on the right edge (#gridBarOpen) slides it back in. Collapsed, the bar is inert; taps on the grid keep working
// (bar selection) without bringing it back.
const gridBar = $('gridBar'), gridBarOpen = $('gridBarOpen');
const BAR_HIDE_MS = 2000;
let barTimer = 0;
function collapseGridBar(collapsed) {
  gridBar.classList.toggle('collapsed', collapsed);
  gridBar.inert = collapsed;
  gridBarOpen.classList.toggle('shown', collapsed);
  gridBarOpen.tabIndex = collapsed ? 0 : -1;
}
function showGridBar() {
  clearTimeout(barTimer);
  collapseGridBar(false);
  if (fsElement() === gridView) barTimer = setTimeout(() => collapseGridBar(true), BAR_HIDE_MS);
}
for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel']) {
  gridView.addEventListener(ev, () => { if (!gridBar.classList.contains('collapsed')) showGridBar(); }, { passive: true });
}
gridBarOpen.addEventListener('click', () => { showGridBar(); gridPlay.focus(); });
document.addEventListener('fullscreenchange', syncFullScreen);
document.addEventListener('webkitfullscreenchange', syncFullScreen);
gridFsBtn.addEventListener('click', () => {
  const req = gridView.requestFullscreen || gridView.webkitRequestFullscreen;
  req?.call(gridView)?.catch?.(() => {});
});
gridNormalBtn.addEventListener('click', exitFullScreen);
// The grid above the beats: opens the full-screen grid; empty, the Structure dialog (to write one).
const openTuneLine = () => (tuneLine.classList.contains('empty') ? openStructDialog() : openGridView(true));
tuneLine.addEventListener('click', openTuneLine);
tuneLine.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  e.stopPropagation();   // Space opens it here, it does not start the metronome
  openTuneLine();
});
gridPlay.addEventListener('click', () => toggle());
// (i): the grid view's help (keys and gestures); a click on its backdrop closes it
const gridHelpDialog = $('gridHelpDialog');
$('gridInfo').addEventListener('click', () => gridHelpDialog.showModal());
gridHelpDialog.addEventListener('click', (e) => { if (e.target === gridHelpDialog) gridHelpDialog.close(); });
$('gridBack').addEventListener('click', () => openGridView(false));
document.addEventListener('keydown', (e) => {   // on the document: a click on the page leaves the focus on the body
  if (e.key !== 'Escape' || gridView.hidden || document.querySelector('dialog[open]') || fsElement()) return;   // a dialog takes its own Esc; in full screen, Esc only leaves it (the browser's)
  if (picking) endPick();   // Esc first cancels a selection being made
  else openGridView(false);
});

// Stopped: the first section of the structure (if any) is shown, no bar highlighted.
function idleTune() {
  if (state.playing) return;
  const bars = playBars();
  showTune(bars.length ? bars[0] : null, false, gridShift());
}

function draw() {
  // Compensate for output latency so the light matches what's heard.
  const now = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  let due = null;
  while (queue.length && queue[0].t <= now) due = queue.shift();
  if (due) { setLit(diskAt(due.m, due.i), due.p); showTune(due.bar, !due.intro, due.shift); }   // intro: no bar highlighted yet
  renderLead(now);
  rafId = requestAnimationFrame(draw);
}

// The play buttons while the intro plays: "intro" and the seconds left.
function renderLead(now) {
  // the beat disks turn gray for the intro's own beats: its clicks are not the sounds chosen for them
  $('measures').classList.toggle('intro-playing', now < introEnd && now >= introStart - 0.05);
  const on = now < introEnd && introStart - now < 0.5;   // turned on while playing: not before its bar line
  for (const b of [playBtn, gridPlay]) {
    b.classList.toggle('leading', on);
    if (on) b.querySelector('.lead-left').textContent = Math.max(0, introEnd - Math.max(now, introStart)).toFixed(1);   // s.0
  }
}

// ---------- Transport ----------
// Count-in (asked by the player's Metronome intro, through the shell): play the measures once from beat 1, then stop.
// countInEnd is the ctx time where that pass ends; the reply gives it as epoch ms, comparable across frames.
// keep: don't stop after the pass, play on until the player stops it (countinCancel). countInOwned: running for
// the player's intro, so a stop by the user here is reported ("interrupted") and stops the player too.
let countInEnd = 0, countInTimer = 0, countInWanted = false, countInOwned = false, startAtEpoch = 0, startAtBeat = 0;   // startAtBeat: index in one pass of the measures
let loopEnd = 0;   // ctx time where the player's linked loop pass reaches B (0 = none); cleared by start / stop
// Ends a count-in without the "interrupted" notice (normal end, or cancelled by the player).
function endCountIn() { if (!countInOwned) return; countInOwned = false; countInEnd = 0; stop(); }
function countIn(keep) {
  if (state.playing) { countInOwned = false; countInEnd = 0; stop(); }   // restart from beat 1, quietly
  countInWanted = true;
  start();
  const at = performance.timeOrigin + performance.now() + (countInEnd - ctx.currentTime) * 1000;
  countInOwned = true;
  if (keep) countInEnd = 0;   // no cap on the scheduler
  else countInTimer = setTimeout(endCountIn, (countInEnd - ctx.currentTime) * 1000);
  if (EMBEDDED) parent.postMessage({ type: 'countin', app: 'metronome', at }, '*');
}

// Handle bar while playing: the session's elapsed time at the right of the bars, the time of day at the left.
const playTimer = $('playTimer');
let timerId = 0;
const minBars = $('minBars');
const minBarEls = [...minBars.querySelectorAll('i')];
const clockTimer = $('clockTimer');   // current time of day, at the left of the bars
const CLOCK_KEY = 'metronome:clock24:v1';   // '1' = 24 h, '0' = 12 h; unset: the device's habit
let clock24 = (() => {
  try { const v = localStorage.getItem(CLOCK_KEY); if (v === '1' || v === '0') return v === '1'; } catch {}
  return !new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hour12;
})();
const showClock = () => { clockTimer.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: !clock24 }); };
clockTimer.title = '12 h / 24 h';
clockTimer.addEventListener('click', (e) => {
  e.stopPropagation();   // it sits in the handle bar: don't collapse the controls
  clock24 = !clock24;
  try { localStorage.setItem(CLOCK_KEY, clock24 ? '1' : '0'); } catch {}
  showClock();
});
function startTimer() {
  const t0 = performance.now();
  let shown = -1;
  const tick = () => {
    const s = Math.floor((performance.now() - t0) / 1000);
    if (s === shown) return;
    shown = s;
    playTimer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;   // elapsed this session
    showClock();
    const m = Math.floor(s / 60) % minBarEls.length;   // all ten full: start over
    minBarEls.forEach((el, i) => { el.classList.toggle('on', i < m); el.classList.toggle('now', i === m); });
  };
  clearInterval(timerId);
  tick();
  timerId = setInterval(tick, 250);
}
function stopTimer() {
  clearInterval(timerId);
  playTimer.textContent = '0:00';   // idle: empty meter, timer at zero (the clock keeps running)
  minBarEls.forEach((el) => el.classList.remove('on', 'now'));
}
showClock();
setInterval(showClock, 1000);

function start() {
  ensureAudio();
  startTimer();
  state.playing = true;
  tuneLine.classList.add('playing');   // the enlarge label fades out
  nextMeasure = 0;
  nextBeat = 0;
  barCounter = 0;
  trShift = 0;
  trCycles = 0;
  measureBar = undefined;
  loopRestart = false;
  // none for the player's count-in or beat grid: there the metronome must stay in step with the audio
  introDue = !countInWanted && !startAtEpoch;
  introLeft = 0;
  introEnd = 0;
  queue = [];
  nextTime = ctx.currentTime + 0.06;
  if (startAtEpoch) {   // first beat at a given time and on a given beat (the player's beat grid), epoch ms comparable
    // across frames; too close or already past (message delay): the next beat of that grid, so it stays in time
    let t = ctx.currentTime + (startAtEpoch - (performance.timeOrigin + performance.now())) / 1000, b = startAtBeat;
    while (t < ctx.currentTime + 0.03) { t += 60 / effBpm(); b++; }
    nextTime = t;
    const total = state.measures.reduce((s, _, m) => s + lenOf(m), 0);
    b %= total;
    while (b >= lenOf(nextMeasure)) b -= lenOf(nextMeasure++);
    nextBeat = b;
    startAtEpoch = 0;
    startAtBeat = 0;
  }
  countInEnd = countInWanted ? nextTime + state.measures.reduce((s, _, m) => s + lenOf(m), 0) * 60 / effBpm() : 0;
  countInWanted = false;
  loopEnd = 0;
  scheduler();
  worker.postMessage('start');
  rafId = requestAnimationFrame(draw);
  for (const b of [playBtn, gridPlay]) { b.setAttribute('aria-pressed', 'true'); b.setAttribute('aria-label', t('stop')); }
  requestWakeLock();
  report();
  checkBlocked();
}

function stop() {
  state.playing = false;
  stopTimer();
  tuneLine.classList.remove('playing');
  loopEnd = 0;
  // Stopped by the user during a count-in: the shell stops the player too and goes back to its tab.
  if (countInOwned && EMBEDDED) parent.postMessage({ type: 'countin', app: 'metronome', action: 'interrupted' }, '*');
  countInOwned = false;
  countInEnd = 0;
  clearTimeout(countInTimer);
  worker?.postMessage('stop');
  cancelAnimationFrame(rafId);
  queue = [];
  introEnd = 0;
  renderLead(0);
  setLit(null);
  idleTune();
  for (const b of [playBtn, gridPlay]) { b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', t('play')); }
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
function setBeatCount(n) {
  n = clamp(Math.round(n), MIN_BEATS, MAX_BEATS);
  if (!Number.isFinite(n)) return;
  state.measures.forEach((m, k) => {
    const old = m.length;
    if (n > old) {
      // New beats copy the last one (they are erased too if the measure's tail is erased), except an accent, which is
      // not repeated: they are added as normal.
      m.push(...Array(n - old).fill(m.at(-1) === 'accent' ? 'normal' : m.at(-1)));
      if (lenOf(k) >= old) state.lens[k] = n;
      const last = subOf(k, old - 1);   // the new beats are divided like the last one
      if (last) for (let i = old; i < n; i++) state.subs[subKey(k, i)] = [...last];
    } else {
      m.length = n;
      state.lens[k] = Math.min(lenOf(k), n);
    }
  });
  state.groups = state.groups?.map((g) => Array.from({ length: n }, (_, i) => !!g[i])) ?? null;   // new beats join the last group
  state.subs = readSubs(state.subs, state.measures);   // the parts of the beats removed go
  renderBeats();
  save();
}

function setMeasureCount(count) {
  count = clamp(Math.round(count), MIN_MEASURES, MAX_MEASURES);
  if (!Number.isFinite(count)) return;
  // New measures copy the pattern of the last one, at full length (its erased beats are ignored).
  while (state.measures.length < count) {
    state.measures.push([...state.measures.at(-1)]);
    state.lens.push(beatCount());
    state.groups?.push([...state.groups.at(-1)]);
    const from = state.measures.length - 2;   // the new measure's beats are divided like the last measure's
    for (let i = 0; i < beatCount(); i++) { const sub = subOf(from, i); if (sub) state.subs[subKey(from + 1, i)] = [...sub]; }
  }
  state.measures.length = count;
  state.lens.length = count;
  if (state.groups) state.groups.length = count;
  state.subs = readSubs(state.subs, state.measures);   // the parts of the measures removed go
  renderBeats();
  save();
}

function setTempo(bpm) {
  bpm = clamp(Math.round(bpm), MIN_BPM, MAX_BPM);
  if (!Number.isFinite(bpm)) return;
  state.bpm = bpm;
  tempoRange.value = bpm;
  showEff();
  save();
}

function setMult(m) {
  m = clamp(Math.round(m), 1, 4);
  if (!Number.isFinite(m)) return;
  state.mult = m;
  multSelect.value = m;
  showEff();
  save();
}
multSelect.addEventListener('change', () => setMult(Number(multSelect.value)));

function stepLen(dir) {
  state.noteLen = LENGTHS[clamp(lenIndex(state.noteLen) + dir, 0, LENGTHS.length - 1)];
  save();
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
    const avgMs = (taps.at(-1) - taps[0]) / (taps.length - 1);
    setMult(1);
    setTempo(60000 / avgMs);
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

// Long press on a disk (LONG_PRESS_MS without moving more than 10 px) opens its parts (see Beat parts); the click that follows
// the release is ignored (diskPressed). Not on erased disks, nor with grouped beats.
let diskTimer = 0, diskAt0 = null, diskPressed = false;
measuresEl.addEventListener('pointerdown', (e) => {
  const disk = e.target.closest('.disk');
  clearTimeout(diskTimer);
  diskPressed = false;
  if (!disk || disk.disabled || state.groups || e.button > 0) return;
  diskAt0 = { x: e.clientX, y: e.clientY };
  diskTimer = setTimeout(() => { diskPressed = true; openSub(+disk.dataset.measure, +disk.dataset.index); }, LONG_PRESS_MS);
});
measuresEl.addEventListener('pointermove', (e) => {
  if (diskAt0 && Math.hypot(e.clientX - diskAt0.x, e.clientY - diskAt0.y) > 10) clearTimeout(diskTimer);
});
for (const ev of ['pointerup', 'pointercancel']) measuresEl.addEventListener(ev, () => { clearTimeout(diskTimer); diskAt0 = null; });

measuresEl.addEventListener('click', (e) => {
  const disk = e.target.closest('.disk');
  if (!disk) return;
  if (diskPressed) { diskPressed = false; return; }   // the release of a long press
  const m = +disk.dataset.measure, i = +disk.dataset.index;
  if (subOf(m, i)) { openSub(m, i); return; }   // a divided beat: its parts
  const row = state.measures[m];
  const states = beatCount() === 1 ? ['normal', 'accent'] : STATES;   // one beat: never silent
  row[i] = states[(states.indexOf(row[i]) + 1) % states.length];
  disk.dataset.state = row[i];
  disk.setAttribute('aria-label', diskLabel(m, i));
  syncGroupToggle();   // accents make the groups when not grouped
  save();
});

// A double click / double tap on the background of the beat display (the panel or the space around it) groups the beats, or spaces them again
// (timed by hand: dblclick is unreliable on touch).
const GROUP_TAP_MS = 400;
let lastPanelTap = -Infinity;
stageEl.addEventListener('click', (e) => {
  if (e.target.closest('.disk, .handle')) { lastPanelTap = -Infinity; return; }
  if (e.timeStamp - lastPanelTap > GROUP_TAP_MS) { lastPanelTap = e.timeStamp; return; }
  lastPanelTap = -Infinity;
  toggleGroups();
});
$('groupToggle').addEventListener('click', toggleGroups);

// ---------- Beat parts dialog ----------
// The beat as a pie of 1..MAX_PARTS parts; a click on a part cycles its state (silent, normal, accent), as on a beat.
// Closing the dialog keeps what is shown; with one part the beat is whole again.
const subDialog = $('subDialog'), subPie = $('subPie'), subCount = $('subCount');
let subBeat = null;   // {m, i, parts: [states]} being edited
const SVG_NS = 'http://www.w3.org/2000/svg';
// Part k of n as a pie slice (SVG path of a 100 × 100 box); part 0 is centred on 12 o'clock, the others follow clockwise.
function wedgePath(k, n, rad = 48) {
  const a0 = ((k - 0.5) / n) * 2 * Math.PI - Math.PI / 2, a1 = ((k + 0.5) / n) * 2 * Math.PI - Math.PI / 2;   // part 1 is centred on 12 o'clock
  const pt = (a) => `${(50 + rad * Math.cos(a)).toFixed(2)} ${(50 + rad * Math.sin(a)).toFixed(2)}`;
  return n === 1 ? `M50 ${50 - rad}a${rad} ${rad} 0 1 1 0 ${2 * rad}a${rad} ${rad} 0 1 1 0-${2 * rad}z` : `M50 50L${pt(a0)}A${rad} ${rad} 0 ${1 / n > 0.5 ? 1 : 0} 1 ${pt(a1)}z`;
}
function renderSub() {
  const { parts } = subBeat, n = parts.length;
  subCount.value = n;
  const NS = SVG_NS;
  subPie.textContent = '';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  parts.forEach((st, k) => {
    const w = document.createElementNS(NS, 'path');
    w.setAttribute('d', wedgePath(k, n));
    w.setAttribute('class', `wedge ${st}`);
    w.setAttribute('tabindex', '0');
    w.setAttribute('role', 'button');
    w.setAttribute('aria-label', `${k + 1}/${n}: ${t(st)}`);
    w.dataset.part = k;
    svg.append(w);
  });
  // "1" in the first part (centred on 12 o'clock, the others follow clockwise)
  const mid = -Math.PI / 2, r = n === 1 ? 0 : 28;
  const one = document.createElementNS(NS, 'text');
  one.setAttribute('x', (50 + r * Math.cos(mid)).toFixed(2));
  one.setAttribute('y', (50 + r * Math.sin(mid)).toFixed(2));
  one.setAttribute('class', 'wedge-one');
  one.textContent = '1';
  svg.append(one);
  subPie.append(svg);
}
function openSub(m, i) {
  if (state.groups || subDialog.open) return;
  const sub = subOf(m, i);
  subBeat = { m, i, parts: sub ? [...sub] : [state.measures[m][i]] };
  renderSub();
  subDialog.showModal();
}
function setSubCount(n) {
  n = clamp(Math.round(n), 1, MAX_PARTS);
  const { parts } = subBeat;
  if (n === parts.length) return;
  // From a whole beat the first part keeps its sound (a silent beat becomes normal); new parts are silent.
  if (parts.length === 1 && parts[0] === 'silent') parts[0] = 'normal';
  subBeat.parts = n === 1 ? [parts.find((x) => x !== 'silent') ?? 'silent'] : Array.from({ length: n }, (_, k) => parts[k] ?? 'silent');
  renderSub();
}
function cycleWedge(w) {
  const k = +w.dataset.part, parts = subBeat.parts;
  parts[k] = STATES[(STATES.indexOf(parts[k]) + 1) % STATES.length];
  renderSub();
  subPie.querySelector(`[data-part="${k}"]`)?.focus();
}
subPie.addEventListener('click', (e) => { const w = e.target.closest('.wedge'); if (w) cycleWedge(w); });
subPie.addEventListener('keydown', (e) => {
  const w = e.target.closest?.('.wedge');
  if (w && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cycleWedge(w); }
});
subDialog.addEventListener('click', (e) => { if (e.target === subDialog) subDialog.close(); });
subDialog.addEventListener('close', () => {
  if (!subBeat) return;
  const { m, i, parts } = subBeat;
  subBeat = null;
  const key = subKey(m, i);
  if (parts.length === 1) {   // whole again: the first sounding part's state
    delete state.subs[key];
    state.measures[m][i] = parts[0] === 'silent' && beatCount() === 1 ? 'normal' : parts[0];
  } else {
    state.subs[key] = parts;
    state.groups = null;
  }
  renderBeats();
  syncInputs();
  save();
});

// ---------- Measure length handle ----------
// Drag the arrow at the end of a row left to erase its last beats (right to restore them);
// a click/tap (or Enter) explains the feature.
const barHelpDialog = $('barHelpDialog');
barHelpDialog.addEventListener('click', (e) => { if (e.target === barHelpDialog) barHelpDialog.close(); });
measuresEl.addEventListener('pointerdown', (e) => {
  const h = e.target.closest('.handle');
  if (!h) return;
  e.preventDefault();
  const row = h.closest('.beats');
  const m = [...measuresEl.children].indexOf(row);
  const startX = e.clientX;
  const tipOffset = h.getBoundingClientRect().left - e.clientX;   // keeps the arrow under the finger
  let moved = false;
  h.setPointerCapture(e.pointerId);
  const onMove = (ev) => {
    if (!moved && Math.abs(ev.clientX - startX) < 4) return;
    moved = true;
    const tipX = ev.clientX + tipOffset;
    let len = 0;   // beats whose centre is left of the arrow tip
    for (const d of row.querySelectorAll('.disk')) {
      const r = d.getBoundingClientRect();
      if (r.left + r.width / 2 < tipX) len++;
    }
    setLen(m, Math.max(1, len));
  };
  const onEnd = (ev) => {
    h.removeEventListener('pointermove', onMove);
    h.removeEventListener('pointerup', onEnd);
    h.removeEventListener('pointercancel', onEnd);
    if (!moved && ev.type === 'pointerup') barHelpDialog.showModal();
  };
  h.addEventListener('pointermove', onMove);
  h.addEventListener('pointerup', onEnd);
  h.addEventListener('pointercancel', onEnd);
});
measuresEl.addEventListener('click', (e) => {
  if (e.detail === 0 && e.target.closest('.handle')) barHelpDialog.showModal();   // keyboard activation
});
measuresEl.addEventListener('keydown', (e) => {
  const h = e.target.closest?.('.handle');
  if (!h || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  e.stopPropagation();   // not the global tempo shortcut
  const m = [...measuresEl.children].indexOf(h.closest('.beats'));
  setLen(m, lenOf(m) + (e.key === 'ArrowRight' ? 1 : -1));
  measuresEl.children[m]?.querySelector('.handle')?.focus();
});
$('barHelpClose').addEventListener('click', () => barHelpDialog.close());

// Number inputs: apply while typing if valid; normalize on commit.
function bindNumber(input, min, max, setter) {
  input.addEventListener('input', () => {
    const v = input.valueAsNumber;
    if (Number.isInteger(v) && v >= min && v <= max) setter(v);
  });
  input.addEventListener('change', () => {
    if (Number.isFinite(input.valueAsNumber)) setter(input.valueAsNumber);
    syncInputs();
  });
}
bindNumber(beatInput, MIN_BEATS, MAX_BEATS, setBeatCount);
bindNumber(measureInput, MIN_MEASURES, MAX_MEASURES, setMeasureCount);
bindNumber(tempoInput, MIN_BPM, MAX_BPM, setTempo);

tempoRange.addEventListener('input', () => {
  setTempo(tempoRange.valueAsNumber);
  tempoInput.value = state.bpm;
});

// Stepper buttons, with press-and-hold auto-repeat.
const stepActions = {
  tempo: (d) => setTempo(state.bpm + d),        // −/+ beside the number: fine
  tempoBig: (d) => setTempo(state.bpm + 5 * d),  // −5/+5 at the ends of the slider
  beatCount: (d) => setBeatCount(beatCount() + d),
  measureCount: (d) => setMeasureCount(state.measures.length + d),
  denom: (d) => stepLen(d),
  subdiv: (d) => setSubCount(subBeat.parts.length + d),   // the beat parts dialog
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

// Keyboard: Space = play/stop, T = tap, ←/→ = tempo ∓1 (Shift: ∓5), ↑/↓ = tempo ±5.
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;   // a dialog handles its own keys
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.target instanceof HTMLInputElement && e.key !== ' ' && e.key.toLowerCase() !== 't') return;
  const big = e.shiftKey ? 5 : 1;
  switch (e.key) {
    case ' ':
      if (e.target instanceof HTMLButtonElement) return; // buttons handle their own Space
      e.preventDefault(); toggle(); break;
    case 't': case 'T':
      if (!e.repeat) tap(); break;
    case 'ArrowRight': e.preventDefault(); setTempo(state.bpm + big); syncInputs(); break;
    case 'ArrowLeft':  e.preventDefault(); setTempo(state.bpm - big); syncInputs(); break;
    case 'ArrowUp':    e.preventDefault(); setTempo(state.bpm + 5); syncInputs(); break;
    case 'ArrowDown':  e.preventDefault(); setTempo(state.bpm - 5); syncInputs(); break;
  }
});

// ---------- Embedding (home page) ----------
// Inside the home page: accept play/stop commands and report status to the parent.
const EMBEDDED = window.parent !== window;
if (EMBEDDED) document.documentElement.classList.add('embedded');

function report() {
  if (!EMBEDDED) return;
  parent.postMessage({ type: 'status', app: 'metronome', playing: state.playing, info: `${effBpm()} BPM · ${barsLabel(beatCount(), state.measures.length, isCustom())}` }, '*');
}

// If the browser refused to start audio (autoplay policy), tell the home page.
function checkBlocked() {
  setTimeout(() => {
    if (EMBEDDED && state.playing && ctx?.state !== 'running') parent.postMessage({ type: 'blocked', app: 'metronome' }, '*');
  }, 400);
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  const a = e.data.action;
  if (a === 'toggle') toggle();
  else if (a === 'play' && !state.playing) { if (Number.isFinite(e.data.at)) { startAtEpoch = e.data.at; startAtBeat = Number.isInteger(e.data.beat) && e.data.beat >= 0 ? e.data.beat : 0; } start(); }
  else if (a === 'loopEnd' && state.playing) loopEnd = Number.isFinite(e.data.at) ? ctx.currentTime + (e.data.at - (performance.timeOrigin + performance.now())) / 1000 : 0;   // epoch ms, 0 / missing = none
  else if (a === 'restart') {   // the player's loop wraps: beat 1 again, at e.data.at, together with the audio
    if (state.playing) { countInOwned = false; countInEnd = 0; stop(); }   // quietly
    if (Number.isFinite(e.data.at)) { startAtEpoch = e.data.at; startAtBeat = Number.isInteger(e.data.beat) && e.data.beat >= 0 ? e.data.beat : 0; }
    start();
  }
  else if (a === 'stop' && state.playing) stop();
  else if (a === 'ping') report();
  else if (a === 'snapshot') {   // Playlists: the settings, for a song (the preset format, with the structure whenever |A7| is on, even empty)
    parent.postMessage({ type: 'snapshot', app: 'metronome', id: e.data.id, data: { ...currentPreset('', state.structOn), transpose: state.transpose, intro: state.intro } }, '*');
  }
  else if (a === 'exportPreset') {   // Playlists: the current settings as a preset file (named by the song), downloaded from the shell
    const name = (typeof e.data.name === 'string' ? e.data.name : '').trim().slice(0, MAX_LABEL) || nextPresetName();
    const file = presetFile(currentPreset(name, state.structOn));
    parent.postMessage({ type: 'exportPreset', app: 'metronome', id: e.data.id, blob: file, name: file.name }, '*');
  }
  else if ((a === 'importPreset' || a === 'openPreset') && typeof e.data.payload === 'string') {   // a preset in a link (#preset=, #open=)
    let p = null;
    try {
      const b = atob(e.data.payload.slice(1).replace(/-/g, '+').replace(/_/g, '/'));
      p = e.data.payload[0] === 'j' ? normPreset(JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))))) : null;
    } catch {}
    if (p && a === 'openPreset') applyPreset(p);   // a piece opened from Music Grid library: loaded, not added to the list
    else if (p) askImportPreset(p);   // anyone can send a link: asks first
    else { renderPresets(); if (!presetsDialog.open) presetsDialog.showModal(); addImportedPreset(null); }
  }
  else if (a === 'apply') parent.postMessage({ type: 'applied', app: 'metronome', id: e.data.id, status: applySong(e.data.data) ? 'ok' : 'error' }, '*');
  else if (a === 'countin') countIn(e.data.keep === true);
  else if (a === 'countinCancel') endCountIn();
  else if (a === 'tempo' && Number.isFinite(e.data.bpm)) {   // tap tempo on the player's metronome button (multiplier reset to 1),
    if (e.data.keepMult) setTempo(e.data.bpm / state.mult);   // or the player's speed change (bpm = effective tempo, multiplier kept)
    else { setMult(1); setTempo(e.data.bpm); }
    syncInputs();
  }
  else if (a === 'volume' && Number.isFinite(e.data.value)) {
    shellVol = Math.min(1, Math.max(0, e.data.value));
    if (out) out.gain.setTargetAtTime(shellVol, ctx.currentTime, 0.02);
  }
});

// ---------- Beat sequence dialog ----------
// Two ways to enter one measure, one per tab; both give "down" and "up" beats, whose sounds are chosen below the tabs.
// "Groups": "2 2 3" → 7 beats, a down beat at the start of each group: d u d u d u u.
// "Accents": total beats and the numbers of the down beats: 8 beats, "1 3 7" → d u d u u u d u.
const seqDialog = $('seqDialog');
const seqInput = $('seqInput');
const seqError = $('seqError');
const seqResult = $('seqResult');
const seqWarn = $('seqWarn');
const seqOk = $('seqOk');
const accTotal = $('accTotal');
const accList = $('accList');
const accWarn = $('accWarn');
const SEQ_INVALID = /[^1-9,.;+\-/\s]/g;   // anything not a digit 1–9 or a separator
let seqErrorTimer = 0;

const parseSeq = (text) => text.split(/[,.;+\-/\s]+/).filter(Boolean).map(Number);

const seqForm = $('seqForm');
const seqKind = (name) => seqForm.elements[name].value;

function showSeqError() {
  seqError.hidden = false;
  seqInput.classList.add('invalid');
  clearTimeout(seqErrorTimer);
  seqErrorTimer = setTimeout(() => { seqError.hidden = true; seqInput.classList.remove('invalid'); }, 2000);
}

function updateSeq() {
  const beats = parseSeq(seqInput.value);
  const sum = beats.reduce((a, b) => a + b, 0);
  seqResult.textContent = beats.length ? `${beats.join(' + ')} = ${sum}` : '';
  const tooMany = sum > MAX_BEATS;
  seqWarn.hidden = !tooMany;
  seqWarn.textContent = tooMany ? t('tooManyBeats', { max: MAX_BEATS, over: sum - MAX_BEATS }) : '';
  updateSeqOk();
}

// The measure entered on the shown tab, as true (down beat) / false (up beat); null if it is not valid.
function enteredBeats() {
  if (seqTab === seqTabs[0]) {
    const groups = parseSeq(seqInput.value);
    const sum = groups.reduce((a, b) => a + b, 0);
    if (!groups.length || sum > MAX_BEATS) return null;
    const beats = Array(sum).fill(false);
    let at = 0;
    for (const n of groups) { beats[at] = true; at += n; }
    return beats;
  }
  const total = Number(accTotal.value), downs = parseSeq(accList.value);
  if (!(total >= MIN_BEATS && total <= MAX_BEATS) || downs.some((n) => n < 1 || n > total)) return null;
  return Array.from({ length: total }, (_, i) => downs.includes(i + 1));
}
// OK and the preview follow what is entered.
function updateSeqOk() {
  const beats = enteredBeats();
  seqOk.disabled = !beats;
  const grouped = $('seqGrouped').checked;   // drawn as the beats will be: each down beat starts a block
  $('seqPreview').toggleAttribute('data-grouped', grouped);
  $('seqPreview').replaceChildren(...(beats ?? []).map((down, i) => {
    const dot = document.createElement('i');
    dot.className = `dot ${seqKind(down ? 'down' : 'up')}`;
    if (grouped && i > 0 && !down) dot.dataset.joined = '';
    if (grouped && (i === beats.length - 1 || beats[i + 1])) dot.dataset.end = '';
    return dot;
  }));
}

function updateAcc() {
  const total = Number(accTotal.value);
  const badTotal = !(total >= MIN_BEATS && total <= MAX_BEATS);
  const badList = !badTotal && parseSeq(accList.value).some((n) => n < 1 || n > total);
  accWarn.hidden = !badTotal && !badList;
  accWarn.textContent = badTotal ? t('totalRange', { min: MIN_BEATS, max: MAX_BEATS }) : badList ? t('accentRange', { n: total }) : '';
  updateSeqOk();
}
// Digits only in the total; digits and separators in the list.
for (const [input, invalid] of [[accTotal, /\D/g], [accList, /[^0-9,.;+\-/\s]/g]]) {
  input.addEventListener('input', () => {
    const clean = input.value.replace(invalid, '');
    if (clean !== input.value) input.value = clean;
    updateAcc();
  });
}

// Tabs: "Groups" and "Accents". The dialog always opens on "Groups".
const seqTabs = [$('seqTab'), $('accentsTab')];
let seqTab = seqTabs[0];
function showSeqTab(tab) {
  seqTab = tab;
  for (const b of seqTabs) {
    const on = b === tab;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    $(b.getAttribute('aria-controls')).classList.toggle('off', !on);
  }
  for (const el of seqForm.querySelectorAll('.hint-seq')) el.hidden = tab !== seqTabs[0];
  for (const el of seqForm.querySelectorAll('.hint-acc')) el.hidden = tab === seqTabs[0];
  updateSeqOk();
}
for (const b of seqTabs) {
  b.addEventListener('click', () => showSeqTab(b));
  b.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const other = seqTabs.find((x) => x !== b);
    showSeqTab(other);
    other.focus();
  });
}

// Block invalid characters as they are typed…
seqInput.addEventListener('beforeinput', (e) => {
  if (e.data && SEQ_INVALID.test(e.data)) { e.preventDefault(); showSeqError(); }
  SEQ_INVALID.lastIndex = 0;
});
// …and strip them from anything that gets through (paste, drop, autocorrect).
seqInput.addEventListener('input', () => {
  const v = seqInput.value;
  const clean = v.replace(SEQ_INVALID, '');
  if (clean !== v) {
    const pos = seqInput.selectionStart - (v.length - clean.length);
    seqInput.value = clean;
    seqInput.setSelectionRange(Math.max(0, pos), Math.max(0, pos));
    showSeqError();
  }
  updateSeq();
});

$('editSeq').addEventListener('click', () => {
  seqInput.value = state.seq.text;
  seqForm.elements.down.value = state.seq.down;
  seqForm.elements.up.value = state.seq.up;
  $('seqGrouped').checked = state.seq.grouped;
  seqError.hidden = true;
  seqInput.classList.remove('invalid');
  accTotal.value = state.seq.total;
  accList.value = state.seq.accents;
  showSeqTab(seqTabs[0]);
  updateAcc();
  updateSeq();
  seqDialog.showModal();
  $('seqOk').focus();   // not the text field: on touch devices that would pop the keyboard up straight away
});
seqForm.addEventListener('change', updateSeqOk);   // the down / up sounds recolour the preview
$('seqCancel').addEventListener('click', () => seqDialog.close());
// Click on the backdrop = cancel.
seqDialog.addEventListener('click', (e) => { if (e.target === seqDialog) seqDialog.close(); });

seqForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const beats = enteredBeats();
  if (!beats) return;
  state.measures = [beats.map((down) => seqKind(down ? 'down' : 'up'))];
  state.lens = [beats.length];
  state.subs = {};   // new beats: whole
  state.groups = $('seqGrouped').checked ? [beats.map(Boolean)] : null;   // the groups as typed, whatever the beats' states
  state.seq = { text: seqInput.value, total: accTotal.value, accents: accList.value, down: seqKind('down'), up: seqKind('up'), grouped: $('seqGrouped').checked };
  renderBeats();
  syncInputs();
  save();
  seqDialog.close();
});

// ---------- Sound settings dialog ----------
const settingsDialog = $('settingsDialog');
const settingsForm = $('settingsForm');
settingsForm.addEventListener('change', (e) => {
  if (e.target.name !== 'timbre') return;
  state.timbre = e.target.value;
  save();
  ensureAudio();
  if (!state.playing) click(ctx.currentTime + 0.02, false);
});
// Structure dialog (the |A7| button left of the sounds): the tune text, Save / Load / Preview, the syntax help (i).
const structDialog = $('structDialog');
// A "Tempo: 120" line of the structure sets the tempo (multiplier 1) when |A7| is turned on, and when the dialog closes
// with the line changed; not at every play, so the tempo can still be changed to practise.
function applyTuneTempo() {
  if (!state.structOn || !tuneDoc.tempo) return;
  setMult(1);
  setTempo(tuneDoc.tempo);
  syncInputs();
}
let tempoAtOpen = 0;   // the structure's tempo when its dialog was opened
structDialog.addEventListener('close', () => { if (tuneDoc.tempo !== tempoAtOpen) applyTuneTempo(); });
// The online editor opens with the text being edited (in the #fragment: not sent to the server).
const editorLink = structDialog.querySelector('.editor-link');
const editorUrl = editorLink.href;
for (const type of ['click', 'auxclick', 'contextmenu']) editorLink.addEventListener(type, () => {
  editorLink.href = `${editorUrl}#text=${encodeURIComponent(state.tune)}`;
});
function openStructDialog() {
  tempoAtOpen = tuneDoc.tempo;
  syncTuneText();
  structDialog.showModal();
}
// |A7| is a toggle: off → on uses the structure, selects the Instrument sound (it plays the chords) and opens its dialog; on → off ignores it (no grid, no chords, no loop).
// Turned on or off while playing, the structure starts / stops at the next bar line, from its first bar.
const structBtn = $('structBtn');
const syncStructBtn = () => structBtn.setAttribute('aria-pressed', state.structOn);
structBtn.addEventListener('click', () => {
  state.structOn = !state.structOn;
  syncStructBtn();
  if (state.structOn) { state.mode = 'instrument'; syncMode(); }
  save();
  loopRestart = state.playing;
  introDue = state.structOn && state.playing;   // turned on while playing: its first play
  idleTune();
  applyTuneTempo();
  if (state.structOn) openStructDialog();
});
syncStructBtn();
$('gridEdit').addEventListener('click', openStructDialog);   // the same, from the full-screen grid (redrawn as the text changes)
structDialog.addEventListener('click', (e) => { if (e.target === structDialog) structDialog.close(); });
// Transpose controls (Structure dialog): the switch, the interval, and "apply every N repeats" (else the whole grid is
// transposed). A change while playing takes effect at the next bar line; off goes back to the written key.
const trOn = $('trOn'), trBy = $('trBy'), trDir = $('trDir'), trSound = $('trSound'), trCycle = $('trCycle'), trEvery = $('trEvery');
function syncTranspose() {
  const { on, cycles, sound, by, dir, every } = state.transpose;
  trOn.checked = on;
  trBy.disabled = trDir.disabled = trCycle.disabled = !on;
  trEvery.disabled = !on || !cycles;
  trSound.disabled = !on || cycles;   // ticked: the sound stays original; in cycles it always moves
  trSound.checked = !cycles && !sound;
  trCycle.checked = cycles;
  trBy.value = by;
  trBy.setAttribute('aria-label', t('trInterval'));
  trDir.title = t(dir > 0 ? 'trUp' : 'trDown');
  // the arrow, and on large displays its word too (.tr-dir-text)
  trDir.replaceChildren(dir > 0 ? '↑' : '↓', Object.assign(document.createElement('span'), { className: 'tr-dir-text', textContent: trDir.title }));
  trDir.setAttribute('aria-label', trDir.title);
  if (document.activeElement !== trEvery) trEvery.value = every;
  $('trCycles').textContent = t('trCycles', { n: every });
  syncTuneText();
}
function setTranspose(change) {
  Object.assign(state.transpose, change);
  syncTranspose();
  save();
  if (!state.playing) { idleTune(); renderGridView(); }   // playing: redrawn at the next bar line
}
trOn.addEventListener('change', () => setTranspose({ on: trOn.checked }));
trCycle.addEventListener('change', () => setTranspose({ cycles: trCycle.checked }));
trSound.addEventListener('change', () => setTranspose({ sound: !trSound.checked }));
trBy.addEventListener('change', () => setTranspose({ by: +trBy.value }));
trDir.addEventListener('click', () => setTranspose({ dir: -state.transpose.dir }));
trEvery.addEventListener('input', () => {
  const v = trEvery.valueAsNumber;
  if (Number.isInteger(v) && v >= 1 && v <= 99) setTranspose({ every: v });
});
trEvery.addEventListener('change', () => { trEvery.value = state.transpose.every; });
syncTranspose();
// Intro controls (Structure dialog), below the transpose ones.
const introOn = $('introOn'), introCount = $('introCount');
function syncIntro() {
  introOn.checked = state.intro.on;
  introCount.disabled = !state.intro.on;
  if (document.activeElement !== introCount) introCount.value = state.intro.measures;
}
introOn.addEventListener('change', () => { state.intro.on = introOn.checked; syncIntro(); save(); });
introCount.addEventListener('input', () => {
  const v = introCount.valueAsNumber;
  if (Number.isInteger(v) && v >= 1 && v <= 99) { state.intro.measures = v; save(); }
});
introCount.addEventListener('change', () => { introCount.value = state.intro.measures; });
syncIntro();

// Save / Load (Structure dialog, bottom left): the same .html file as a preset (the structure drawn, the other info, the data in a
// hidden tag; Load requires the app's generator tag); an old .md / .txt text file still loads.
const saveTuneDialog = $('saveTuneDialog');
const saveTuneName = $('saveTuneName');
$('tuneSave').addEventListener('click', () => {
  saveTuneName.value = saveTuneName.value || 'tune';
  syncTuneShare();
  saveTuneDialog.showModal();
  saveTuneName.select();
});
$('saveTuneCancel').addEventListener('click', () => saveTuneDialog.close());
saveTuneDialog.addEventListener('click', (e) => { if (e.target === saveTuneDialog) saveTuneDialog.close(); });
// As text: a .md download. As a formatted document: the preview's print path (printGrid), the name as the page title
// (browsers use it as the PDF file name).
const tuneBase = () => saveTuneName.value.trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\.(md|txt|html?)$/i, '') || 'tune';
// Share (left of Save): the text through the device's share sheet, as a .md file where the browser shares that type,
// else as plain text (every share target takes text). Hidden without the Web Share API. A formatted document is printed,
// not a file, so Share is disabled for it.
const tuneShare = $('tuneShare'), saveTuneForm = $('saveTuneForm');
tuneShare.hidden = !navigator.share;
function syncTuneShare() {
  tuneShare.disabled = saveTuneForm.elements.saveAs.value === 'doc';
}
for (const r of saveTuneForm.elements.saveAs) r.addEventListener('change', syncTuneShare);
tuneShare.addEventListener('click', async () => {
  const base = tuneBase(), text = state.tune;
  const file = structFile(base);
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: file.name });
    else await navigator.share({ title: base, text });
    saveTuneDialog.close();
  } catch { /* cancelled: the dialog stays */ }
});
$('saveTuneForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const base = tuneBase();
  if (e.target.elements.saveAs.value === 'doc') { saveTuneDialog.close(); printGrid(base); return; }
  const file = structFile(base);
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  saveTuneDialog.close();
});
// The structure as a preset file: the current settings and the structure text, whether or not |A7| is on.
const structFile = (base) => new File([presetHtml(currentPreset(base.slice(0, MAX_LABEL), true))], `${base}.html`, { type: 'text/html' });
$('tuneLoad').addEventListener('click', () => $('tuneFile').click());
// Community (Structure dialog, left of Done): search the piece wiki's public pieces, or share the current structure
// there. WIKI_URL (Music Grid library) ends with a slash; if empty, the buttons stay hidden.
const WIKI_URL = 'https://makeitaflair.altervista.org/';
const wikiDialog = $('wikiDialog'), wikiList = $('wikiList'), wikiStatus = $('wikiStatus'), wikiQuery = $('wikiQuery');
$('community').hidden = !WIKI_URL;
let wikiLoaded = '';   // the last structure taken from the wiki: replaced without asking, as the default one
let wikiAsked = 0;     // only the latest search is shown
async function wikiFind() {
  const asked = ++wikiAsked;
  wikiList.replaceChildren();
  wikiStatus.textContent = t('wikiSearching');
  let pieces;
  try {
    const res = await fetch(`${WIKI_URL}api.php?q=${encodeURIComponent(wikiQuery.value.trim())}`, { credentials: 'omit' });
    if (!res.ok) throw new Error(res.status);
    pieces = (await res.json()).pieces.filter((p) => typeof p.title === 'string' && typeof p.grid === 'string');
  } catch {
    if (asked === wikiAsked) wikiStatus.textContent = t('wikiError');
    return;
  }
  if (asked !== wikiAsked) return;
  wikiStatus.textContent = pieces.length ? '' : t('wikiNone');
  for (const p of pieces) {
    const b = Object.assign(document.createElement('button'), { type: 'button' });
    b.append(Object.assign(document.createElement('strong'), { textContent: p.title }),
      Object.assign(document.createElement('span'), { textContent: [p.artist, p.tonality, p.stars > 0 ? `★ ${p.stars}` : ''].filter(Boolean).join(' · ') }));
    b.addEventListener('click', () => {
      if (![DEFAULT_TUNE, wikiLoaded, ''].includes(state.tune) && !confirm(t('wikiReplace'))) return;
      wikiLoaded = p.grid.slice(0, 20000);
      setTune(wikiLoaded);
      syncTuneText();
      saveTuneName.value = p.title;
      wikiDialog.close();
    });
    wikiList.appendChild(document.createElement('li')).append(b);
  }
}
$('wikiSearchBtn').addEventListener('click', () => { wikiDialog.showModal(); wikiQuery.select(); wikiFind(); });
$('wikiForm').addEventListener('submit', (e) => { e.preventDefault(); wikiFind(); });
$('wikiClose').addEventListener('click', () => wikiDialog.close());
wikiDialog.addEventListener('click', (e) => { if (e.target === wikiDialog) wikiDialog.close(); });
// Share: the wiki opens in a new tab with the structure and its settings after "#" (the fragment is not sent to the
// server), asks to log in and fills its new-piece editor; nothing is published until it is saved there.
$('wikiShareBtn').addEventListener('click', () => {
  const bytes = new TextEncoder().encode(JSON.stringify(currentPreset(tuneDoc.title.trim().slice(0, MAX_LABEL), true)));
  let b = '';
  for (let i = 0; i < bytes.length; i += 8192) b += String.fromCharCode(...bytes.subarray(i, i + 8192));
  window.open(`${WIKI_URL}share.php#data=${btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`, '_blank', 'noopener');
});

// Copy (after Preview): the text to the clipboard; the icon turns into a ✓ for a moment. Fallback for browsers without
// the Clipboard API (or a refused permission): select the text and execCommand('copy').
const tuneCopy = $('tuneCopy');
tuneCopy.addEventListener('click', async () => {
  let ok = false;
  try { await navigator.clipboard.writeText(state.tune); ok = true; } catch {
    soundSeqText.value = state.tune;   // the written text, also while transposed
    soundSeqText.select();
    try { ok = document.execCommand('copy'); } catch {}
    soundSeqText.setSelectionRange(0, 0);
    syncTuneText();
  }
  if (!ok) return;
  tuneCopy.classList.add('copied');
  clearTimeout(tuneCopy.timer);
  tuneCopy.timer = setTimeout(() => tuneCopy.classList.remove('copied'), 1200);
  // toast "Grid copied to clipboard", 2 s
  const toast = $('copyToast');
  toast.classList.add('shown');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toast.classList.remove('shown'), 2000);
});
$('tuneFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let text;
  try { text = await file.text(); } catch { return; }
  if (/<\/?html|<!doctype/i.test(text.slice(0, 500))) {   // an exported file: its structure
    const raw = readPresetFile(text);
    if (typeof raw?.tune !== 'string') return;
    text = raw.tune.slice(0, 20000);
  }
  setTune(text);
  syncTuneText();
  saveTuneName.value = file.name.replace(/\.[^.]*$/, '');
});

const tuneHelpDialog = $('tuneHelpDialog');
tuneHelpDialog.addEventListener('click', (e) => { if (e.target === tuneHelpDialog) tuneHelpDialog.close(); });
$('tuneHelpClose').addEventListener('click', () => tuneHelpDialog.close());
// Large screens: each example drawn, in a column between the syntax and its meaning (style.css).
for (const dd of tuneHelpDialog.querySelectorAll('dd[data-ex]')) {
  const cell = document.createElement('dd');
  cell.className = 'ex';
  cell.append(Grid.render(Grid.parse(dd.dataset.ex)));
  dd.before(cell);
}
// A tap on an example (its syntax or its drawing) copies the syntax.
for (const code of tuneHelpDialog.querySelectorAll('.tune-help code')) { code.tabIndex = 0; code.setAttribute('role', 'button'); }
async function copySyntax(e) {
  const cell = e.target.closest('.tune-help dt, .tune-help .ex');
  const code = (cell?.matches('.ex') ? cell.previousElementSibling : cell)?.querySelector('code');
  if (!code) return;
  let ok = false;
  try { await navigator.clipboard.writeText(code.textContent); ok = true; } catch {
    const area = tuneHelpDialog.appendChild(Object.assign(document.createElement('textarea'), { value: code.textContent }));
    area.select();
    try { ok = document.execCommand('copy'); } catch {}
    area.remove();
  }
  if (!ok) return;
  const toast = $('syntaxToast');
  toast.classList.add('shown');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => toast.classList.remove('shown'), 2000);
}
tuneHelpDialog.addEventListener('click', copySyntax);
tuneHelpDialog.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('code')) { e.preventDefault(); e.stopPropagation(); copySyntax(e); }
});
for (const id of ['soundSeqInfo', 'editInfo']) $(id).addEventListener('click', () => tuneHelpDialog.showModal());
const soundSeqText = $('soundSeqText');
syncTuneText();   // restored from the last session
soundSeqText.addEventListener('input', () => setTune(soundSeqText.value));
function setTune(text) {
  state.tune = text;
  state.tuneBars = Tune.parseTune(state.tune);
  tuneDoc = Grid.parse(state.tune);
  gridSel = null;   // the bars' keys may have moved: no loop
  tuneGroup = null;   // redrawn at the next beat, or now when stopped
  idleTune();
  renderGridView();
  save();
}
// Preview (Structure tab): the whole tune drawn as a grid, printable (window.print prints only this page, also in the
// home page's iframe; the print CSS hides everything but the dialog).
const gridDialog = $('gridDialog');
function renderPreview() {
  const page = $('gridPage');
  page.textContent = '';
  page.append(Grid.render(tuneDoc));
  transposeGrid(page, gridShift());
  page.scrollTop = 0;
}
// Prints the sheet of #gridDialog, open or not (the print CSS shows only it); the title names the PDF file.
function printGrid(name) {
  renderPreview();
  const title = document.title;
  document.title = name || tuneDoc.title || title;
  window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
  window.print();
}
$('tunePreview').addEventListener('click', () => { renderPreview(); gridDialog.showModal(); });
$('gridPrint').addEventListener('click', () => printGrid());
gridDialog.addEventListener('click', (e) => { if (e.target === gridDialog) gridDialog.close(); });
const noteSels = {
  normal: [$('normalNote'), $('normalOct')],
  accent: [$('accentNote'), $('accentOct')],
};
const renderNoteNames = () => {
  for (const [noteSel] of Object.values(noteSels)) [...noteSel.options].forEach((o) => { o.text = o.value ? noteName(+o.value) : t('optNone'); });
};
for (const [noteSel, octSel] of Object.values(noteSels)) {
  noteSel.innerHTML = '<option value=""></option>' + LETTERS.map((_, i) => `<option value="${i}"></option>`).join('');
  octSel.innerHTML = Array.from({ length: MAX_OCT - MIN_OCT + 1 }, (_, i) =>
    `<option value="${MIN_OCT + i}">${MIN_OCT + i}</option>`).join('');
}
renderNoteNames();
window.addEventListener('storage', (e) => {
  if (e.key === NOTATION_KEY) renderNoteNames();
  // The player loaded a track with saved metronome settings (tempo, multiplier, measures): take them.
  if (e.key === STORAGE_KEY && e.newValue) reloadSaved();
});
// The saved settings changed outside this page (the player, a song of Playlists): take them all.
function reloadSaved() {
  load(); renderBeats(); syncInputs(); report(); syncStructBtn(); syncTranspose(); syncIntro();
  state.tuneBars = Tune.parseTune(state.tune); tuneDoc = Grid.parse(state.tune); tuneGroup = null; idleTune(); renderGridView();
}
// Playlists: a song's copy (the snapshot command's data: the preset format + transpose), written over the saved
// settings and reloaded, so load() validates it. Without a structure in the copy, |A7| goes off (the text is kept).
function applySong(d) {
  if (!d || !Number.isFinite(d.bpm) || !Array.isArray(d.measures) || !d.measures.length) return false;
  let cur = {};
  try { cur = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch {}
  const next = { ...cur, bpm: d.bpm, mult: d.mult, measures: d.measures, lens: d.lens, structOn: d.tune != null };
  for (const k of ['mode', 'perc', 'timbre', 'normalMidi', 'accentMidi', 'noteLen', 'addPerc', 'noNote', 'silentPerc']) if (d[k] !== undefined) next[k] = d[k];
  if (d.tune != null) Object.assign(next, { tune: d.tune, structPlay: d.structPlay });
  if (d.transpose && typeof d.transpose === 'object') next.transpose = d.transpose;
  if (d.intro && typeof d.intro === 'object') next.intro = d.intro;
  next.subs = d.subs ?? {};
  if (d.groups !== undefined) next.groups = d.groups;
  else if (cur.groups && JSON.stringify(cur.measures) !== JSON.stringify(d.measures)) next.groups = true;   // other beats: regroup
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { return false; }
  reloadSaved();
  if (!state.structOn) {   // a song without a structure: none shown, also while playing, nor in full screen
    measureBar = null;   // the scheduler keeps a measure's bar until its next bar line,
    for (const q of queue) q.bar = null;   // and the beats already scheduled carry it: neither redraws it
    if (!gridView.hidden) openGridView(false);
    showTune(null, false);
  }
  syncMode();
  if (ctx && (state.mode === 'percussion' || instPerc())) loadPercs();   // samples of a set not used yet
  return true;
}
function syncNoteSelects() {
  settingsForm.elements.timbre.value = state.timbre;
  for (const kind of ['normal', 'accent']) {
    const midi = state[kind + 'Midi'];
    noteSels[kind][0].value = state.noNote[kind] ? '' : midi % 12;
    noteSels[kind][1].disabled = state.noNote[kind];
    noteSels[kind][1].value = Math.floor(midi / 12) - 1;
  }
}
for (const kind of ['normal', 'accent']) {
  for (const sel of noteSels[kind]) {
    sel.addEventListener('change', () => {
      const [noteSel, octSel] = noteSels[kind], none = noteSel.value === '';
      state.noNote[kind] = octSel.disabled = none;
      if (!none) state[kind + 'Midi'] = 12 * (+octSel.value + 1) + +noteSel.value;
      save();
      // Audition the note (a user gesture, so audio may start).
      ensureAudio();
      if (!state.playing && !none) click(ctx.currentTime + 0.02, kind === 'accent');
    });
  }
}
const modeClick = $('modeClick'), modeInst = $('modeInst'), modePerc = $('modePerc'), modeMute = $('modeMute');
const percDialog = $('percDialog'), percForm = $('percForm');
let lastSound = 'click';   // the sound Mute goes back to when tapped again
function syncMode() {
  if (state.mode !== 'mute') lastSound = state.mode;
  modeClick.setAttribute('aria-pressed', state.mode === 'click');
  modeInst.setAttribute('aria-pressed', state.mode === 'instrument');
  modePerc.setAttribute('aria-pressed', state.mode === 'percussion');
  modeMute.setAttribute('aria-pressed', state.mode === 'mute');
  idleTune();
}
// Tapping Mute again unmutes, back to the previous sound.
modeMute.addEventListener('click', () => {
  state.mode = state.mode === 'mute' ? lastSound : 'mute';
  syncMode();
  save();
  if (ctx && state.mode === 'percussion') loadPercs();   // no-op if the set is already loaded
});
modeClick.addEventListener('click', () => { state.mode = 'click'; syncMode(); save(); });
// Once ever, on the click that first selects Instrument or Percussion: a bubble above the button says that a second
// click changes the sound. The next press or key, or a few seconds, closes it.
const SOUND_HINT_KEY = 'metronome:soundHint:v1';
let soundHinted = false;
try { soundHinted = localStorage.getItem(SOUND_HINT_KEY) === '1'; } catch {}
function soundHint(btn, again) {
  if (soundHinted) return;
  soundHinted = true;
  try { localStorage.setItem(SOUND_HINT_KEY, '1'); } catch {}
  if (again) return;   // already selected: this click opens the settings, nothing to explain
  const bubble = Object.assign(document.createElement('div'), { className: 'sound-hint', textContent: t('soundHint') });
  bubble.setAttribute('role', 'status');
  document.body.append(bubble);
  const r = btn.getBoundingClientRect(), mid = r.left + r.width / 2;
  const left = Math.max(8, Math.min(mid - bubble.offsetWidth / 2, document.documentElement.clientWidth - bubble.offsetWidth - 8));
  bubble.style.left = `${left}px`;
  bubble.style.top = `${r.top - bubble.offsetHeight - 10}px`;
  bubble.style.setProperty('--ax', `${mid - left}px`);
  const events = ['pointerdown', 'keydown', 'resize'];
  const close = () => {
    clearTimeout(timer);
    for (const e of events) removeEventListener(e, close, true);
    bubble.remove();
  };
  const timer = setTimeout(close, 6000);
  for (const e of events) addEventListener(e, close, true);
}
// Instrument and Percussion: the first click selects the sound; a click on the one already selected opens its settings.
modePerc.addEventListener('click', () => {
  const again = state.mode === 'percussion';
  state.mode = 'percussion';
  syncMode();
  save();
  ensureAudio();   // user gesture: creates the context and loads the samples
  soundHint(modePerc, again);
  if (!again) return;
  fillPercSelects();
  $('percLink').checked = state.percLink && isLinkedPerc(state.perc);   // two sounds (a preset): show both
  syncPercForm(state.perc);
  percDialog.showModal();
});
// The selectors of the two beats: every hit of every set, translated at each opening (the language may have changed).
// The two files of darabuka, cowbell and claves are named the other way round from how they sound: their labels are swapped.
function fillPercSelects() {
  const hits = PERC_SETS.flatMap((set) => ['low', 'high'].map((hit) => {
    const name = set === 'bass-snare' ? t(hit === 'low' ? 'percBass' : 'percSnare')
      : t((hit === 'low') !== ['darabuka', 'cowbell', 'claves'].includes(set) ? 'hitLow' : 'hitHigh', { name: set === 'tapan' ? 'Tapan / Davul' : set === 'machine' ? t('percMachine') : percName(set) });
    return [name, `${set}:${hit}`];
  }));
  for (const id of ['percAccent', 'percNormal']) $(id).replaceChildren(...hits.map(([name, v]) => new Option(name, v)));
}
function syncPercForm(perc) {
  percForm.elements.perc.value = percSet(perc.accent);
  $('percAccent').value = perc.accent;
  $('percNormal').value = perc.normal;
}
let percPick = null;   // the choice whose samples are loading
// Switch only once the samples are decoded, so a running metronome keeps its old sound instead of going silent.
// `beats`: the ones to audition.
function pickPerc(changes, beats) {
  const pick = percPick = { ...(percPick ?? state.perc), ...changes };
  syncPercForm(pick);
  ensureAudio();
  Promise.all(Object.values(pick).map((v) => loadPerc(percSet(v)))).then(() => {
    if (percPick !== pick) return;   // another sound was picked meanwhile
    percPick = null;
    state.perc = pick;
    save();
    if (state.playing) return;
    const at = ctx.currentTime + 0.02;
    beats.forEach((k, i) => click(at + i * 0.5, k === 'accent'));
  });
}
percForm.addEventListener('change', (e) => {
  const { name, value } = e.target;
  if (name === 'perc') pickPerc(linkedPerc(value), ['accent', 'normal']);
  else if (name === 'accent' || name === 'normal') pickPerc({ [name]: value }, [name]);
});
$('percLink').addEventListener('change', (e) => {
  state.percLink = e.target.checked;
  save();
  const perc = percPick ?? state.perc;
  // one list from now on: the accent beat's set plays both beats
  if (state.percLink && !isLinkedPerc(perc)) pickPerc(linkedPerc(percSet(perc.accent)), ['accent', 'normal']);
  else syncPercForm(perc);
});
percDialog.addEventListener('click', (e) => { if (e.target === percDialog) percDialog.close(); });
modeInst.addEventListener('click', () => {   // the first click selects it, a second one opens Sound settings (see Percussion)
  const again = state.mode === 'instrument';
  state.mode = 'instrument';
  syncMode();
  save();
  soundHint(modeInst, again);
  if (!again) return;
  syncNoteSelects();
  syncInputs();
  $('noteFields').classList.toggle('struct-on', state.structOn);   // |A7| on: per beat, bass / chord / click instead of a note
  $('normalPlay').value = state.structPlay.normal;
  $('accentPlay').value = state.structPlay.accent;
  syncAddPerc();
  $('silentPerc').value = state.silentPerc;
  settingsDialog.showModal();
});
// "add percussion" of the normal and accent beats: nothing to add when the beat already plays the percussion.
function syncAddPerc() {
  for (const k of ['normal', 'accent']) {
    const only = state.structOn && state.structPlay[k] === 'perc';
    $(k + 'AddPerc').checked = only || state.addPerc[k];
    $(k + 'AddPerc').disabled = only;
  }
}
for (const k of ['normal', 'accent']) $(k + 'AddPerc').addEventListener('change', (e) => {
  state.addPerc[k] = e.target.checked;
  save();
  if (e.target.checked) { ensureAudio(); loadPercs(); }
});
$('silentPerc').addEventListener('change', (e) => {
  state.silentPerc = e.target.value;
  save();
  if (state.silentPerc) { ensureAudio(); loadPercs(); }
});
settingsDialog.addEventListener('click', (e) => { if (e.target === settingsDialog) settingsDialog.close(); });
for (const k of ['normal', 'accent']) $(k + 'Play').addEventListener('change', (e) => {
  state.structPlay[k] = e.target.value;
  save();
  syncAddPerc();
  if (e.target.value === 'perc') { ensureAudio(); loadPercs(); }   // the samples, before the first beat needs them
});

syncMode();

// ---------- Presets ----------
// A preset stores the rhythm (tempo, multiplier, state of every beat of every measure) and the
// sound (mode, percussion set, instrument notes / length / timbre). Presets saved by an earlier
// version have no sound: loading them leaves the current sound unchanged.
const PRESETS_KEY = 'metronome:presets:v1';
const MAX_PRESETS = 50;
const MAX_LABEL = 20;
const STRUCT_PLAYS = ['none', 'bass', 'chord', 'click', 'perc'];   // what a beat plays of the structure (Sound settings, presets)
const presetsDialog = $('presetsDialog');
const presetName = $('presetName');
const presetList = $('presetList');
const presetEmpty = $('presetEmpty');
let presets = loadPresets();

// A saved or imported preset, checked and clamped; null when it isn't one.
function normPreset(p) {
  if (!p || typeof p.name !== 'string' || !Number.isInteger(p.bpm) || !Array.isArray(p.measures) || !p.measures.length) return null;
  const n = clamp(p.measures[0]?.length || 4, MIN_BEATS, MAX_BEATS);
  const q = {
    name: p.name.slice(0, MAX_LABEL),
    bpm: clamp(p.bpm, MIN_BPM, MAX_BPM),
    mult: Number.isInteger(p.mult) ? clamp(p.mult, 1, 4) : 1,
    measures: p.measures.slice(0, MAX_MEASURES).map((m) =>
      Array.from({ length: n }, (_, i) => (STATES.includes(m?.[i]) ? m[i] : 'normal'))),
  };
  q.lens = normLens(p.lens, q.measures.length, n);
  if (p.groups !== undefined) q.groups = readGroups(p.groups, q.measures);   // older presets have none
  q.subs = readSubs(p.subs, q.measures);   // older presets have none
  if (MODES.includes(p.mode) && readPerc(p.perc) && TIMBRES.includes(p.timbre)
      && [p.normalMidi, p.accentMidi].every(Number.isInteger) && readLen(p)) {
    Object.assign(q, {
      mode: p.mode, perc: readPerc(p.perc), timbre: p.timbre,
      normalMidi: clamp(p.normalMidi, MIN_MIDI, MAX_MIDI),
      accentMidi: clamp(p.accentMidi, MIN_MIDI, MAX_MIDI),
      noteLen: readLen(p),
      addPerc: readFlags(p.addPerc),
      noNote: readFlags(p.noNote),
      silentPerc: SILENT_PERCS.includes(p.silentPerc) ? p.silentPerc : '',
    });
  }
  if (typeof p.tune === 'string' && p.tune.trim()) {   // a structure (newer presets)
    q.tune = p.tune.slice(0, 20000);
    q.structPlay = { normal: 'chord', accent: 'bass' };
    for (const k of ['normal', 'accent']) if (STRUCT_PLAYS.includes(p.structPlay?.[k])) q.structPlay[k] = p.structPlay[k];
  }
  return q;
}
function loadPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(PRESETS_KEY));
    if (!Array.isArray(list)) return [];
    return list.flatMap((p) => { const q = normPreset(p); return q ? [q] : []; }).slice(0, MAX_PRESETS);
  } catch { return []; }
}
function storePresets() {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(presets)); } catch {}
}

// Name of the current sound, used as the default label prefix and in the list.
const PERC_NAMES = { 'bass-snare': 'Bass-Snare', darabuka: 'Darabuka', tapan: 'Tapan', pier: 'Pier', cowbell: 'Cowbell', claves: 'Claves' };   // machine: translated
const percName = (set) => PERC_NAMES[set] ?? t('sndMachine');
const soundName = (p) => (p.mode === 'percussion' ? [...new Set([p.perc.accent, p.perc.normal].map(percSet))].map(percName).join(' + ')
  : t(p.mode === 'instrument' ? (p.timbre === 'string' ? 'sndPluck' : 'sndSustain') : p.mode === 'mute' ? 'sndMute' : 'sndClick'));

// Default label: <Sound> 01, <Sound> 02, … the smallest number not used yet (e.g. Darabuka 01).
// Structure in presets: saved with the rest when |A7| is on and the text has bars (presetTune()). The name hint is then
// its title ("# ..."), else "Structure NN"; loading such a preset restores the text, turns |A7| on and restores the
// beats' bass / chord / click / percussion. A preset without one leaves the current structure as it is.
const presetTune = () => state.structOn && state.tuneBars.length > 0;
function nextPresetName() {
  const title = presetTune() ? tuneDoc.title.trim().slice(0, MAX_LABEL) : '';
  if (title) return title;
  const base = presetTune() ? t('tabSoundSeq') : soundName(state);
  const used = new Set(presets.map((p) => p.name.toLowerCase()));
  let k = 1;
  while (used.has(`${base} ${String(k).padStart(2, '0')}`.toLowerCase())) k++;
  return `${base} ${String(k).padStart(2, '0')}`;
}

// "120 BPM · 4 beats" / "90 × 2 BPM · 7 × 3 beats"
function presetSummary(p) {
  const tempo = p.mult === 1 ? `${p.bpm}` : `${p.bpm} × ${p.mult}`;
  const n = p.measures[0].length;
  const custom = p.lens.some((l) => l < n);
  // the structure: its title, else "Structure"; left out when the preset's name already says it ("Blues…", "Structure 01")
  const title = p.tune != null ? Grid.parse(p.tune).title.trim() || t('tabSoundSeq') : '';
  const tune = title && !p.name.toLowerCase().includes(title.slice(0, MAX_LABEL).toLowerCase()) ? ` · ${title}` : '';
  return `${tempo} BPM · ${barsLabel(n, p.measures.length, custom)}${tune}`;
}

// Small row of disks showing the beat states of the first measure.
function presetDots(p) {
  const wrap = document.createElement('span');
  wrap.className = 'preset-dots';
  wrap.setAttribute('aria-hidden', 'true');
  const starts = p.groups?.[0];   // saved grouped: drawn as the beats are, in blocks
  wrap.toggleAttribute('data-grouped', !!starts);
  p.measures[0].slice(0, p.lens[0]).forEach((st, i, shown) => {
    const d = document.createElement('i');
    d.className = `dot ${st}`;
    if (starts && i > 0 && !starts[i]) d.dataset.joined = '';
    if (starts && (i === shown.length - 1 || starts[i + 1])) d.dataset.end = '';
    wrap.append(d);
  });
  return wrap;
}

function renderPresets() {
  closePresetMenu();
  presetEmpty.hidden = presets.length > 0;
  presetList.hidden = presets.length === 0;
  presetList.replaceChildren(...presets.map((p, i) => {
    const li = document.createElement('li');
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'preset-load';
    load.dataset.load = i;
    const name = document.createElement('span');
    name.className = 'preset-name';
    name.textContent = p.name;
    const info = document.createElement('small');
    info.textContent = presetSummary(p);
    const head = document.createElement('span');
    head.className = 'preset-head';
    head.append(name, info);
    load.append(head, presetDots(p));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'icon-btn preset-del';
    del.dataset.more = i;
    del.setAttribute('aria-haspopup', 'menu');
    del.setAttribute('aria-label', t('presetMore', { name: p.name }));
    del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
    li.append(load, del);
    return li;
  }));
  applyPresetFilter();
}

// The search field filters the list by name (rows are hidden, not removed: their indexes stay valid).
function applyPresetFilter() {
  const q = presetName.value.trim().toLowerCase();
  [...presetList.children].forEach((li, i) => { li.hidden = !!q && !presets[i].name.toLowerCase().includes(q); });
}
presetName.addEventListener('input', applyPresetFilter);

function currentPreset(name, withTune = presetTune()) {
  const p = {
    name, bpm: state.bpm, mult: state.mult, measures: state.measures.map((m) => [...m]), lens: [...state.lens],
    mode: state.mode, perc: { ...state.perc }, timbre: state.timbre,
    normalMidi: state.normalMidi, accentMidi: state.accentMidi, noteLen: state.noteLen, addPerc: { ...state.addPerc }, noNote: { ...state.noNote }, silentPerc: state.silentPerc,
    groups: readGroups(state.groups, state.measures),   // a copy; null: not grouped
    subs: copySubs(),   // the divided beats
  };
  if (withTune) Object.assign(p, { tune: state.tune, structPlay: { ...state.structPlay } });
  return p;
}
function savePreset(title) {
  const name = title.trim().slice(0, MAX_LABEL) || nextPresetName();
  const p = currentPreset(name);
  const at = presets.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
  if (at >= 0) presets[at] = p;                       // same label: overwrite
  else if (presets.length < MAX_PRESETS) presets.push(p);
  else { presetEmpty.textContent = t('tooManyPresets', { max: MAX_PRESETS }); presetEmpty.hidden = false; return; }
  storePresets();
  presetName.value = '';   // show the whole list, the new preset included
  renderPresets();
}

function applyPreset(p) {
  state.bpm = p.bpm;
  state.mult = p.mult;
  state.measures = p.measures.map((m) => [...m]);
  state.lens = [...p.lens];
  if (p.groups === undefined) regroup();   // an older preset: grouping stays on or off, by its accents
  else state.groups = readGroups(p.groups, state.measures);
  state.subs = readSubs(p.subs, state.measures);
  if (hasSubs()) state.groups = null;   // parts and groups exclude each other
  if (p.mode) {
    Object.assign(state, { mode: p.mode, perc: { ...p.perc }, timbre: p.timbre, normalMidi: p.normalMidi, accentMidi: p.accentMidi, noteLen: p.noteLen, addPerc: { ...p.addPerc }, noNote: { ...p.noNote }, silentPerc: p.silentPerc });
    syncMode();
    if (ctx && state.mode === 'percussion') loadPercs();   // samples of a set not used yet load now (silent until decoded)
  }
  if (p.tune != null) {   // its structure: |A7| on, from the first bar (at the next bar line if playing), no loop
    Object.assign(state, { tune: p.tune, structOn: true, structPlay: { ...p.structPlay } });
    state.tuneBars = Tune.parseTune(state.tune);
    tuneDoc = Grid.parse(state.tune);
    gridSel = null;
    syncTuneText();
    tuneGroup = null;
    loopRestart = state.playing;
    syncStructBtn();
    idleTune();
    renderGridView();
    if (ctx && instPerc()) loadPercs();
  }
  renderBeats();
  syncInputs();
  save();
}

$('presetsBtn').addEventListener('click', () => {
  presetEmpty.textContent = t('presetEmpty');
  presetName.value = '';
  renderPresets();
  presetsDialog.showModal();
  $('presetSave').focus();   // not the text field: no virtual keyboard on touch devices
});
// Load: a preset file exported from the "…" menu (the hidden #metronome-preset JSON of the .html, which must carry the generator tag).
$('presetLoad').addEventListener('click', () => $('presetFile').click());
$('presetFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let p = null;
  try { p = normPreset(readPresetFile(await file.text())); } catch {}
  addImportedPreset(p);
});
// A preset from a link, once confirmed: added to the list and loaded.
const presetImportDialog = $('presetImportDialog');
let presetToImport = null;
function askImportPreset(p) {
  presetToImport = p;
  $('presetImportLabel').textContent = t('presetImportAsk', { name: p.name });
  presetImportDialog.showModal();
  $('presetImportOk').focus();
}
$('presetImportCancel').addEventListener('click', () => presetImportDialog.close());
// Open only: loaded into the metronome, the list stays as it is.
$('presetImportOpen').addEventListener('click', () => { presetImportDialog.close(); applyPreset(presetToImport); });
$('presetImportForm').addEventListener('submit', (e) => {
  e.preventDefault();
  presetImportDialog.close();
  if (addImportedPreset(presetToImport)) applyPreset(presetToImport);   // in the list, and loaded: the metronome shows it
  else if (!presetsDialog.open) presetsDialog.showModal();   // the list is full: its message
});
// Adds an imported preset (a file, or a link: #preset= in the shell, see presetLink) to the list: the same label is overwritten.
function addImportedPreset(p) {
  if (!p) { presetEmpty.textContent = t('presetLoadError'); presetEmpty.hidden = false; return false; }
  const at = presets.findIndex((x) => x.name.toLowerCase() === p.name.toLowerCase());
  if (at >= 0) presets[at] = p;                       // same label: overwrite
  else if (presets.length < MAX_PRESETS) presets.push(p);
  else { presetEmpty.textContent = t('tooManyPresets', { max: MAX_PRESETS }); presetEmpty.hidden = false; return false; }
  storePresets();
  presetName.value = '';
  presetEmpty.textContent = t('presetEmpty');
  renderPresets();
  return true;
}

const presetTitleDialog = $('presetTitleDialog');
const presetTitle = $('presetTitle');
$('presetSave').addEventListener('click', () => {
  presetTitle.value = nextPresetName();
  presetTitleDialog.showModal();
  presetTitle.select();
});
$('presetTitleForm').addEventListener('submit', (e) => { e.preventDefault(); savePreset(presetTitle.value); presetTitleDialog.close(); });
$('presetTitleCancel').addEventListener('click', () => presetTitleDialog.close());
presetName.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });   // not the dialog's form: don't close it
// "…" menu of a preset: delete, share, download (the preset as an .html file).
const presetMenu = $('presetMenu');
let menuFor = -1, menuBtn = null;
// Reads an exported file: the hidden #metronome-preset JSON of an .html that carries the app's generator tag; null otherwise.
const GENERATOR = 'practice-room/metronome';
function readPresetFile(text) {
  try {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    if (doc.querySelector('meta[name="generator"]')?.content !== GENERATOR) return null;
    return JSON.parse(doc.getElementById('metronome-preset')?.textContent);
  } catch { return null; }
}
// The file of a preset: an HTML page (the title and the structure drawn, then the other info), with the data in one hidden
// <script> tag (inert JSON, the whole preset with its structure text: JSON.parse(document.getElementById('metronome-preset').textContent)).
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const jsonTag = (id, v) => `<script type="application/json" id="${id}">${JSON.stringify(v).replace(/</g, '\\u003c')}</script>`;
function mgCss() {   // the music grid's own rules (.mg…), taken from the loaded stylesheets
  const out = [];
  for (const sheet of document.styleSheets) {
    try { for (const r of sheet.cssRules) if (r.selectorText && /^\.mg/.test(r.selectorText)) out.push(r.cssText); } catch {}
  }
  return out.join('\n');
}
// The link in an exported file: it opens the app and adds the preset to the list (the shell passes #preset=… on to the metronome).
// 'j' + the preset's JSON as base64url (no compression: the file is made synchronously). The fragment is never sent to a server.
const APP_URL = 'https://mpascucci.github.io/practice-room/app/';
const presetLink = (p) => {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  let b = '';
  for (let i = 0; i < bytes.length; i += 8192) b += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `${APP_URL}#preset=j${btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
};
function presetHtml(p) {
  const tune = p.tune;
  const n = p.measures[0].length;
  const tempo = `${p.mult === 1 ? p.bpm : `${p.bpm} × ${p.mult}`} BPM`;
  const sound = p.mode ? (p.mode === 'instrument' ? t('instrument') : soundName(p)) : '';
  const lines = [tempo, barsLabel(n, p.measures.length, p.lens.some((l) => l < n)), sound].filter(Boolean);
  const disks = p.measures.map((m, i) => `<div class="disk-row">${m.slice(0, p.lens[i] ?? m.length).map((st) => `<i class="dot ${st}"></i>`).join('')}</div>`).join('');
  const doc = Grid.parse(tune ?? '');
  doc.title ||= p.name;   // the structure's own heading, else the preset's name drawn as one
  const structure = Grid.render(doc).outerHTML;
  return `<!doctype html>
<html lang="${escHtml(document.documentElement.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${GENERATOR}">   <!-- marks the file as one of this app's: Load requires it -->
<title>${escHtml(p.name)}</title>
<style>
body { margin: 0; padding: 24px 16px; background: #fff; color: #111; font: 16px/1.4 system-ui, sans-serif; }
main { max-width: 900px; margin: 0 auto; }
.disks { flex: 0 0 100%; display: flex; flex-direction: column; gap: 8px; margin-top: 6px; }
.disk-row { display: flex; flex-wrap: wrap; gap: 8px; }
.open-note { flex: 0 0 100%; margin: 6px 0 0; font-size: .85rem; color: #555; }
.dot { width: 20px; height: 20px; border-radius: 50%; background: #6aa8ff; }
.dot.silent { background: #8a8a8a; }
.dot.accent { background: #ffb020; }
.preset-info { margin-top: 24px; padding: 12px 16px; border: 1px solid #ccd; border-radius: 10px; display: flex; flex-wrap: wrap; gap: 4px 20px; }
${mgCss()}
.mg { --mg-blue: #1f3fd1; --mg-shadow: #0004; font-size: 15px; }
@media print { .preset-info { display: none; } }   /* on paper: the structure only */
</style>
</head>
<body>
<main>
<section class="structure">${structure}</section>
<div class="preset-info">${lines.map((l) => `<span>${escHtml(l)}</span>`).join('')}<div class="disks">${disks}</div><p class="open-note">Open this file with <a href="${presetLink(p)}">One Practice Room</a></p></div>
</main>
${jsonTag('metronome-preset', p)}
</body>
</html>
`;
}
const presetFile = (p) => new File([presetHtml(p)], `${p.name.replace(/[\\/:*?"<>|]+/g, '_') || 'preset'}.html`, { type: 'text/html' });
function closePresetMenu() {
  presetMenu.hidden = true;
  menuBtn?.setAttribute('aria-expanded', 'false');
  menuBtn = null;
}
function openPresetMenu(btn) {
  if (menuBtn === btn) { closePresetMenu(); return; }
  closePresetMenu();
  menuBtn = btn;
  menuFor = +btn.dataset.more;
  btn.setAttribute('aria-expanded', 'true');
  $('presetMenuShare').hidden = !navigator.share;
  presetMenu.hidden = false;
  const r = btn.getBoundingClientRect(), mh = presetMenu.offsetHeight, mw = presetMenu.offsetWidth;
  presetMenu.style.left = `${Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8))}px`;
  presetMenu.style.top = `${r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4}px`;
  presetMenu.querySelector('button:not([hidden])').focus();
}
presetMenu.addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const p = presets[menuFor];
  closePresetMenu();
  if (!p) return;
  if (act === 'delete') { presets.splice(menuFor, 1); storePresets(); renderPresets(); return; }
  const file = presetFile(p);
  if (act === 'share') {
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: p.name });
      else await navigator.share({ title: p.name, text: presetSummary(p) });
    } catch { /* cancelled */ }
    return;
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
// out of the menu: closes it (a click on its own button toggles it, see openPresetMenu); so does Esc, without closing the dialog
presetsDialog.addEventListener('pointerdown', (e) => { if (!presetMenu.hidden && !e.target.closest('#presetMenu, [data-more]')) closePresetMenu(); });
presetsDialog.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !presetMenu.hidden) { e.preventDefault(); closePresetMenu(); menuBtn?.focus(); } });
presetsDialog.addEventListener('close', closePresetMenu);
presetList.addEventListener('scroll', closePresetMenu);

presetList.addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]');
  if (more) { openPresetMenu(more); return; }
  const load = e.target.closest('[data-load]');
  if (load) { applyPreset(presets[+load.dataset.load]); presetsDialog.close(); }
});
presetsDialog.addEventListener('click', (e) => { if (e.target === presetsDialog) presetsDialog.close(); });

// ---------- Touch screens: display-only numbers ----------
// Tapping a number field (or near it) would open the virtual keyboard. On touch devices
// the −/+ buttons, slider and Tap button set the values, so the fields are display-only.
if (matchMedia('(pointer: coarse)').matches) {
  for (const input of [beatInput, measureInput, tempoInput]) {
    input.readOnly = true;
    input.tabIndex = -1;
    input.classList.add('display-only');
  }
}

// ---------- Language ----------
// Static text is switched by i18n.js; re-render what is built here.
I18N.onChange(() => {
  syncTranspose();
  renderNoteNames();   // with no notation chosen, the new language's default (../i18n.js)
  renderBeats();
  for (const b of [playBtn, gridPlay]) b.setAttribute('aria-label', t(state.playing ? 'stop' : 'play'));
  if (tapInfo.textContent) tapInfo.textContent = t('tapAgain');
  if (presetsDialog.open) {   // keeps the search being typed
    presetEmpty.textContent = t('presetEmpty');
    renderPresets();
  }
  updateSeq();
  report();
});

// ---------- Hidden: version ----------
// Triple-click on the background (not on a control) shows the app version below the controls; again to hide it.
const versionEl = document.getElementById('version');
versionEl.addEventListener('click', () => { versionEl.hidden = true; });
document.addEventListener('click', async (e) => {
  if (e.detail !== 3) return;
  if (e.target.closest('button, input, select, label, dialog, .panel, a')) return;
  if (!versionEl.hidden) { versionEl.hidden = true; return; }
  let v = '?';
  try {
    const reg = await navigator.serviceWorker.ready;
    v = await new Promise((resolve, reject) => {
      const ch = new MessageChannel();
      ch.port1.onmessage = (m) => resolve(m.data);
      reg.active.postMessage('version', [ch.port2]);
      setTimeout(reject, 1000);
    });
  } catch { /* no service worker (e.g. plain http): keep '?' */ }
  versionEl.textContent = `One Practice Room ${v} (click to hide)`;
  versionEl.hidden = false;
});

// ---------- Collapsible controls ----------
const drawer = $('drawer');
const drawerToggle = $('drawerToggle');
const miniBar = $('miniBar');
const DRAWER_KEY = 'metronome:drawer:v1';
const tempoSlider = document.querySelector('.tempo-slider'), tempoField = tempoSlider.parentElement;
const LANDSCAPE = matchMedia('(orientation: landscape) and (max-height: 499px)');   // phones in landscape: as in the home shell
let drawerPref = true;   // the user's choice, kept while the landscape rule overrides it
function setDrawer(open) {
  drawer.classList.toggle('collapsed', !open);
  drawer.inert = !open;
  // collapsed: Play and the tempo slider, with its -5 / +5, move to the mini bar (same nodes, so their listeners go along)
  if (open) {
    $('presetsBtn').after($('play'));
    tempoField.append(tempoSlider);   // back, last in its field
  } else {
    $('miniSlider').append(tempoSlider);
    miniBar.append($('play'));
  }
  miniBar.hidden = open;
  drawerToggle.setAttribute('aria-expanded', String(open));
  if (!LANDSCAPE.matches) { drawerPref = open; try { localStorage.setItem(DRAWER_KEY, open ? '1' : '0'); } catch {} }   // in landscape the state is not saved
}
drawerToggle.addEventListener('click', () => setDrawer(drawer.classList.contains('collapsed')));
try { drawerPref = localStorage.getItem(DRAWER_KEY) !== '0'; } catch {}
// landscape: collapsed automatically (little height; it can still be opened by hand until the orientation changes); back to the saved state afterwards
const syncDrawer = () => setDrawer(LANDSCAPE.matches ? false : drawerPref);
LANDSCAPE.addEventListener('change', syncDrawer);
if (LANDSCAPE.matches || !drawerPref) syncDrawer();

// ---------- Init ----------
renderBeats();
syncInputs();
report();
