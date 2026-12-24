// Practice audio player: local file, speed without pitch change, A-B loop.
// Uses a plain <audio> element: playbackRate + preservesPitch does the time-stretching.

const KEY = 'player:v1';
const SPEED_MIN = 25, SPEED_MAX = 150;
const TRANSPOSE_MIN = -12, TRANSPOSE_MAX = 12;   // semitones
const SEEK_STEP = 5;     // seconds, arrow keys
const $ = (id) => document.getElementById(id);

const el = {
  app: $('app'), file: $('file'), name: $('trackName'), seek: $('seek'), cur: $('cur'), dur: $('dur'),
  rewind: $('rewind'), pause: $('pause'), play: $('play'), addMarker: $('addMarker'), markerStrip: $('markerStrip'), markerDialog: $('markerDialog'), markerName: $('markerName'), markerCancel: $('markerCancel'), markerTitle: $('markerTitle'), markerOk: $('markerOk'), markerRemove: $('markerRemove'),
  speed: $('speed'), speedOut: $('speedOut'), speedDown: $('speedDown'), speedUp: $('speedUp'), speedReset: $('speedReset'), speedTick: $('speedTick'),
  transpose: $('transpose'), transposeOut: $('transposeOut'), transposeInt: $('transposeInt'), transposeDown: $('transposeDown'), transposeUp: $('transposeUp'), transposeReset: $('transposeReset'), transposeFine: $('transposeFine'),
  loopOn: $('loopOn'), setA: $('setA'), setB: $('setB'), clearLoop: $('clearLoop'),
  playCount: $('playCount'), metroLink: $('metroLink'), metroBpm: $('metroBpm'), wave: $('wave'), armLoop: $('armLoop'), loopPause: $('loopPause'), loopPauseOut: $('loopPauseOut'), zoomReset: $('zoomReset'), progressView: $('progressView'), progress: $('progress'), progressHandle: $('progressHandle'), progressStart: $('progressStart'), progressWave: $('progressWave'), progressMarks: $('progressMarks'),
  rec: $('rec'), recLabel: $('recLabel'), recMsg: $('recMsg'), takeDownload: $('takeDownload'),
  dlDialog: $('dlDialog'), dlOk: $('dlOk'), dlShare: $('dlShare'), dlCancel: $('dlCancel'), dlAudioHint: $('dlAudioHint'), dlPrfNoShare: $('dlPrfNoShare'),
  meter: $('meter'), meterFill: $('meterFill'), meterPeak: $('meterPeak'),
  confirmDialog: $('confirmDialog'), confirmOk: $('confirmOk'), confirmCancel: $('confirmCancel'),
  infoBtn: $('infoBtn'), infoDialog: $('infoDialog'), infoClose: $('infoClose'),
  recDialog: $('recDialog'), recTime: $('recTime'), recStop: $('recStop'),
  normalize: $('normalize'), normDialog: $('normDialog'), normForm: $('normForm'), normCanvas: $('normCanvas'), normLimit: $('normLimit'), normInfo: $('normInfo'), normCancel: $('normCancel'), normOk: $('normOk'),
};

const state = { speed: 100, transpose: 0, transposeFine: false, loop: true, loopPause: 0, introOn: false, introMode: 'rewind', introRewind: 2, speedUpPct: 5, speedUpEvery: 1, speedUpFrom: 50, speedUpTo: 100, loopZoom: true };   // loop = the A-B loop toggle; remembered even when no A-B is set. introOn: the Intro toggle; introMode: the chosen intro. speedUpFrom null: the current speed
let trackName = '';
let url = null;
let loaded = false;
let playing = false;
let loopA = null, loopB = null;
let eng = false;   // the gapless loop engine (loopengine.js) is playing; the <audio> is paused. See "Gapless loop engine".
let engTimer = 0, engSwapKey = '';
const FB_W = 18, FB_H = 18;   // the fixed first beat's triangle on the waveform (px): top side width, height
const LOOP_Y = 0.75;   // height of the A-B line and of the loop handles on the waveform, as a fraction from the top (1/4 from the bottom)
let startMark = null;   // seconds: where the next play starts (set by clicking the waveform)
let timer = 0;
let loadToken = 0;
let wakeLock = null;
let peaks = null;        // Float32Array of per-bucket peak amplitudes (0..1), null until decoded
let colors = null, normColors = null;   // cached canvas colours: main waveform / normalize graph (different themed scopes)
let curFile = null;      // the File currently loaded (decoded again by Normalize)
let rawPeak = 0;         // highest absolute sample of the loaded file (0..1), 0 until decoded

const audio = new Audio();
audio.preload = 'auto';
audio.preservesPitch = true;
audio.webkitPreservesPitch = true;
audio.mozPreservesPitch = true;

// ---------- Persistence ----------
function clampInt(v, lo, hi) { return Math.min(hi, Math.max(lo, Math.round(v))); }
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s.loop === 'boolean') state.loop = s.loop;
    if (s && typeof s.loopZoom === 'boolean') state.loopZoom = s.loopZoom;
    if (s && Number.isFinite(s.loopPause)) state.loopPause = Math.min(10, Math.max(0, Math.round(s.loopPause)));
    if (s && Number.isFinite(s.speed)) state.speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(s.speed)));
    if (s && Number.isFinite(s.transpose)) state.transpose = Math.min(TRANSPOSE_MAX, Math.max(TRANSPOSE_MIN, Math.round(s.transpose * 2) / 2));
    if (s && typeof s.transposeFine === 'boolean') state.transposeFine = s.transposeFine;
    if (s && INTRO_MODES.includes(s.introMode)) state.introMode = s.introMode;
    if (s && typeof s.introOn === 'boolean') state.introOn = s.introOn;
    else if (s && INTRO_MODES.includes(s.introMode)) state.introOn = true;   // saved before the toggle: a chosen intro was on
    if (s && Number.isFinite(s.introRewind)) state.introRewind = Math.min(10, Math.max(1, s.introRewind));
    if (s && Number.isFinite(s.speedUpPct)) state.speedUpPct = clampInt(s.speedUpPct, 1, 50);
    if (s && Number.isFinite(s.speedUpEvery)) state.speedUpEvery = clampInt(s.speedUpEvery, 1, 20);
    if (s && Number.isFinite(s.speedUpFrom)) state.speedUpFrom = clampInt(s.speedUpFrom, SPEED_MIN, SPEED_MAX);
    else if (s && s.speedUpFrom === null) state.speedUpFrom = null;   // From left empty: the current speed
    if (s && Number.isFinite(s.speedUpTo)) state.speedUpTo = clampInt(s.speedUpTo, SPEED_MIN, SPEED_MAX);
  } catch {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
}

// ---------- Per-file memory ----------
// Markers, the A-B loop and the start mark are remembered for every file that is opened, keyed by a fingerprint of the
// file (size + hash of its first and last 64 KB, so a renamed or copied file is recognised). Small: kept in localStorage,
// for the MAX_FILES most recently used files (older ones are dropped silently, so the stored data cannot grow forever).
// The audio itself is kept for the current track only (one IndexedDB slot, replaced by the next file or take), so it is
// restored when the app is reopened.
const FILES_KEY = 'player:files:v1';
const MAX_FILES = 100;
const CHUNK = 65536;
let trackKey = null;        // fingerprint of the loaded track (null until computed)
let trackSynced = false;    // the saved state has been applied (or there was none): only then are changes written back
let lastSnap = '';

function readFiles() {
  try {
    const f = JSON.parse(localStorage.getItem(FILES_KEY));
    return f && typeof f === 'object' && !Array.isArray(f) ? f : {};
  } catch { return {}; }
}
function writeFiles(f) {
  const keys = Object.keys(f);
  if (keys.length > MAX_FILES) for (const k of keys.sort((a, b) => (f[a].used || 0) - (f[b].used || 0)).slice(0, keys.length - MAX_FILES)) delete f[k];
  try { localStorage.setItem(FILES_KEY, JSON.stringify(f)); } catch {}
}

function fnv(bytes) {
  let h = 2166136261;
  for (const b of bytes) { h ^= b; h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
async function fingerprint(file) {
  const head = new Uint8Array(await file.slice(0, CHUNK).arrayBuffer());
  const tail = file.size > CHUNK ? new Uint8Array(await file.slice(Math.max(CHUNK, file.size - CHUNK)).arrayBuffer()) : head;
  return `${file.size}-${fnv(head)}-${fnv(tail)}`;
}

function trackSnapshot() {
  const num = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
  const grid = beatGrid && { t0: num(beatGrid.t0), step: Math.round(beatGrid.step * 1e6) / 1e6, ...(beatGrid.fixed && { fixed: true }) };   // tap-tempo beat grid: offset and beat, track seconds; fixed: t0 is the fixed first beat
  return { markers: markers.map((m) => ({ t: num(m.t), name: m.name })), seq: markerSeq, a: num(loopA), b: num(loopB), start: startMark > 0 ? num(startMark) : null, grid, metro: metroTune() };
}
// The metronome settings of the tune (tempo, multiplier, measures and their lengths; not its sound), saved with the
// track and given back to the metronome when the same track is loaded again. Read from / written to the metronome's
// own saved settings (same origin): the metronome reloads them on the storage event.
const METRO_KEY = 'metronome:v2';
function metroTune() {
  try {
    const s = JSON.parse(localStorage.getItem(METRO_KEY));
    if (!Number.isFinite(s?.bpm) || !Array.isArray(s.measures) || !s.measures.length) return null;
    return { bpm: s.bpm, mult: s.mult ?? 1, measures: s.measures, lens: s.lens, groups: Array.isArray(s.groups) ? s.groups : null };   // groups: the beat grouping, null when off
  } catch { return null; }
}
function setMetroTune(m) {
  if (!Number.isFinite(m?.bpm) || !Array.isArray(m.measures) || !m.measures.length) return;
  try {
    const s = JSON.parse(localStorage.getItem(METRO_KEY)) || {};
    // Grouped beats (metronome): other beats are grouped again by their accents (`true`).
    // A saved tune with its own `groups` (array or null) brings them; one saved before (no key) keeps the old rule.
    const own = Array.isArray(m.groups) && m.groups.every(Array.isArray) ? m.groups : m.groups === null ? null : undefined;
    const groups = own !== undefined ? own : s.groups && JSON.stringify(s.measures) !== JSON.stringify(m.measures) ? true : s.groups;
    localStorage.setItem(METRO_KEY, JSON.stringify({ ...s, bpm: m.bpm, mult: m.mult ?? 1, measures: m.measures, lens: m.lens, groups }));
  } catch { return; }
  metroCfg = null;   // no storage event in this page for its own write
  trackBeat = 0;
  renderMetroBpm();
}
// Called every second, when the page is hidden and before the track is replaced: writes only if something changed.
function persistTrack() {
  if (!trackKey || !trackSynced) return;
  const s = trackSnapshot();
  const json = JSON.stringify(s);
  if (json === lastSnap) return;
  lastSnap = json;
  const files = readFiles();
  if (!s.markers.length && s.a == null && s.start == null && !s.grid) delete files[trackKey];
  else files[trackKey] = { ...s, name: trackName, used: Date.now() };
  writeFiles(files);
}
// Once both the fingerprint and the duration are known: restore what was saved for this file.
function syncTrack() {
  if (!trackKey || !loaded || trackSynced) return;
  trackSynced = true;
  const files = readFiles(), r = files[trackKey];
  if (r && !markers.length && loopA == null) {
    const ok = (t) => Number.isFinite(t) && t >= 0 && t <= audio.duration;
    markers = (Array.isArray(r.markers) ? r.markers : [])
      .filter((m) => m && ok(m.t) && typeof m.name === 'string')
      .map((m) => ({ t: m.t, name: m.name.slice(0, 24) }))
      .sort((a, b) => a.t - b.t);
    markerSeq = Number.isInteger(r.seq) && r.seq >= 1 ? r.seq : markers.length + 1;
    markerKey = '';
    if (ok(r.a) && ok(r.b) && r.b > r.a) { loopA = r.a; loopB = r.b; }
    if (ok(r.start) && r.start > 0) seekTo(r.start, true);
    if (Number.isFinite(r.grid?.t0) && Number.isFinite(r.grid?.step) && r.grid.step >= 0.05 && r.grid.step <= 5) beatGrid = { t0: r.grid.t0, step: r.grid.step, fixed: r.grid.fixed === true };
    if (r.metro) setMetroTune(r.metro);
    r.used = Date.now();   // opening a file counts as using it
    writeFiles(files);
    renderLoop();
    drawWave();
  }
  lastSnap = JSON.stringify(trackSnapshot());
}
setInterval(persistTrack, 1000);
addEventListener('pagehide', persistTrack);
document.addEventListener('visibilitychange', () => { if (document.hidden) persistTrack(); });

// The current audio, one slot in IndexedDB (a Blob is stored on disk by the browser, not in memory).
const MAX_KEEP_BYTES = 50 * 1024 * 1024;   // bigger files are not stored (their markers and loops still are)
const IDB_NAME = 'practice-room-player', IDB_STORE = 'audio', IDB_SLOT = 'current';
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(IDB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(IDB_STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(IDB_STORE, mode);
      const req = fn(tx.objectStore(IDB_STORE));
      tx.oncomplete = () => { db.close(); resolve(req.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
// Replaces the stored audio with this file; a file over the limit just empties the slot, so the next launch does not
// reopen an older file instead. Quota errors or private mode: silently not kept.
// `saving` counts writes in progress: the shell does not auto-update (reload) during one, so a take is never lost.
let saving = 0;
const keepAudio = (file, isTake) => {
  saving++;
  report();
  return idb('readwrite', (st) => (file.size > MAX_KEEP_BYTES
    ? st.delete(IDB_SLOT)
    : st.put({ blob: file, name: file.name, type: file.type, isTake }, IDB_SLOT)))
    .catch(() => {})
    .finally(() => { saving--; report(); });
};
const recallAudio = () => idb('readonly', (st) => st.get(IDB_SLOT)).catch(() => null);

// ---------- Helpers ----------
function fmt(t) {
  if (!Number.isFinite(t)) return '0:00';
  t = Math.max(0, Math.floor(t));
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
function fill(input, v, min, max) { input.style.setProperty('--p', (v - min) / (max - min)); }
const hasLoop = () => loopA != null && loopB != null;

// ---------- Waveform ----------
const PEAK_BUCKETS = 20000;   // fine enough to stay readable when zoomed in

// Animated bars over the waveform box while the file is being decoded.
function setWaveLoading(on) {
  el.wave.parentElement.classList.toggle('loading', on);
  el.wave.parentElement.toggleAttribute('aria-busy', on);
}

// Decode the file once (offline context, no audio output) and keep a coarse peak envelope.
async function computePeaks(file, token) {
  setWaveLoading(true);
  try {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const buf = await new Ctx(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
    if (token !== loadToken) return;
    engineData(buf);   // the decoded track is kept for the gapless loop player
    const out = new Float32Array(PEAK_BUCKETS);
    const size = buf.length / PEAK_BUCKETS;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < PEAK_BUCKETS; i++) {
        let m = out[i];
        const end = Math.min(d.length, Math.floor((i + 1) * size));
        for (let j = Math.floor(i * size); j < end; j++) { const v = Math.abs(d[j]); if (v > m) m = v; }
        out[i] = m;
      }
    }
    let max = 0;
    for (const v of out) if (v > max) max = v;
    if (max > 0) for (let i = 0; i < PEAK_BUCKETS; i++) out[i] /= max;   // normalise so quiet files are readable
    peaks = out;
    rawPeak = max;
    renderEnabled();
    drawWave();
  } catch {
    // undecodable here (or out of memory): keep the flat line; playback may still work
  } finally {
    if (token === loadToken) setWaveLoading(false);   // else a newer load owns the animation
  }
}

// Zoom: the visible window is [viewStart, viewStart + viewSpan] as fractions of the duration.
let viewStart = 0, viewSpan = 1;
let interacting = false;
const MIN_VIEW_SECONDS = 0.25;

function clampView() {
  const d = audio.duration || 0;
  const minSpan = d ? Math.min(1, MIN_VIEW_SECONDS / d) : 1;
  viewSpan = Math.min(1, Math.max(minSpan, viewSpan));
  viewStart = Math.min(1 - viewSpan, Math.max(0, viewStart));
}
function resetView() {
  viewStart = 0; viewSpan = 1;
  el.zoomReset.hidden = true;
  drawWave();
}
function afterZoom() {
  clampView();
  el.zoomReset.hidden = viewSpan >= 0.999;
  el.zoomReset.textContent = `×${(1 / viewSpan).toFixed(1)}`;
  drawWave();
}
// After stop / end of track: if the start mark is no longer visible, scroll the zoomed view so it is at the left edge (zoom level
// kept). If it is still visible the view stays as it is and only the playhead goes back.
function viewToMark() {
  const d = audio.duration || 0;
  if (!d || startMark == null || viewSpan >= 0.999) return;
  const f = startMark / d;
  if (f >= viewStart && f <= viewStart + viewSpan) return;   // mark still visible: keep the view
  viewStart = f;
  afterZoom();
}

// First play of an A-B loop: put the start mark at A and zoom so that the played part (A-B, from the intro start
// when an intro rewinds before A) fills the window (with a little margin), since the window then stays still. Later
// plays of the same loop and intro leave the mark and the view alone. A start mark set by hand (seekTo with mark)
// after the loop was last changed skips both (mark and view stay): markLoop is the loop it was set with.
// Auto zoom off, and always on small displays (they have no button for it): the start mark still goes to A, the view stays.
const largeScreen = matchMedia('(min-width: 601px) and (min-height: 500px)');
let preparedLoop = '';
let markLoop = '';
const loopKey = () => `${loopA}-${loopB}`;
function prepareLoop() {
  const d = audio.duration || 0;
  if (!d || !hasLoop() || !state.loop) { preparedLoop = ''; return; }
  // Metronome intro: the view also shows the count-in beats, drawn before A over the length of the measures.
  const ci = introActive() && state.introMode === 'metronome' ? countInSpan() : null;
  const from = ci ? Math.max(0, Math.min(loopA, ci.end - ci.len)) : introFrom();
  const key = `${loopA}-${loopB}-${from}`;
  if (key === preparedLoop) return;
  preparedLoop = key;
  if (markLoop === loopKey()) return;   // start mark set by hand since the loop changed: keep it, and the zoom too
  startMark = loopA;
  if (!state.loopZoom || !largeScreen.matches) { drawWave(); return; }
  zoomTo(from, loopB);
}
// Fit [a, b] (seconds) in the view, with a little margin.
function zoomTo(a, b) {
  const d = audio.duration || 0, pad = (b - a) * 0.05;
  if (!d) return;
  viewStart = (a - pad) / d;
  viewSpan = (b - a + 2 * pad) / d;
  afterZoom();
}

// Smooth playback position: audio.currentTime can advance in coarse, uneven steps, so while playing the position is a clock of our own: set
// from audio.currentTime when the audio really starts to move, then advanced by real time x playbackRate, never pulled back by the
// (stale, stepped) currentTime readings. It is re-synced only when the audio itself jumps (seek, loop wrap, a difference over 0.5 s) or
// stalls (waiting). Stopped (or before the audio has really started to move) it is audio.currentTime itself.
let ppCT = -1, ppEst = 0, ppNow = 0, ppRunning = false, ppSync = false;   // ppRunning: audio.currentTime has really started to advance since play began
let framePos = null;   // the position sampled once per animation frame, so the follow logic and the drawing agree to the pixel
function playPos() {
  if (framePos != null) return framePos;
  if (eng) return LoopEngine.pos() ?? audio.currentTime;   // the loop engine's clock is exact: no smoothing needed
  const ct = audio.currentTime, now = performance.now();
  if (!playing || audio.paused || loopWaitTimer) { ppCT = ct; ppEst = ct; ppNow = now; ppRunning = false; return ct; }
  if (ppRunning) ppEst += Math.min(0.1, (now - ppNow) / 1000) * audio.playbackRate;
  ppNow = now;
  if (ppSync) { ppSync = false; ppEst = ct; ppCT = ct; }
  if (ct !== ppCT) {
    ppCT = ct;
    if (!ppRunning) { ppRunning = true; ppEst = ct; }
    else if (Math.abs(ct - ppEst) > 0.5) ppEst = ct;
  }
  if (!ppRunning) return ct;   // the audio pipeline is still starting up: don't run ahead of it
  let t = ppEst;
  if (hasLoop() && state.loop) t = Math.min(t, loopB);
  return Math.min(t, audio.duration || t);
}
audio.addEventListener('seeking', () => { ppSync = true; });                                 // a seek (click, arrow keys, loop wrap): take the new position
audio.addEventListener('waiting', () => { ppRunning = false; });                             // buffering: stand still until the audio moves again

// While playing, the zoomed waveform scrolls at playback speed under a playhead that stays fixed in the middle of the window. p = playhead
// position in the window (0..1): left of the middle (e.g. a play started at the left edge) the window stays still and the playhead
// moves alone until it reaches the middle; at the middle or right of it (after a seek, a zoom, a pan, a loop wrap) the window recentres
// on it at once. Near the ends of the track clampView() keeps the window inside the track, so the playhead leaves the middle and
// runs to the edge at the end. Exception: while the A-B loop is on, the window stays still unless the playhead leaves it.
function followPlayhead(dt = 0) {
  const d = audio.duration || 0;
  if (!d || viewSpan >= 0.999 || interacting || !playing) return;
  const f = playPos() / d;
  const p = (f - viewStart) / viewSpan;
  // While an A-B loop plays the window stays still (no scrolling, no jump at the wrap); it only moves if the playhead leaves it.
  if (hasLoop() && state.loop) { if (p >= 0 && p <= 1) return; }
  if (p < 0 || p >= 0.5) { viewStart = f - viewSpan / 2; clampView(); }   // else: left of the middle, only the playhead moves
}

// Frame loop while playing: smooth scrolling needs more than the 25 Hz tick.
let raf = 0, rafT = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - rafT) / 1000);
  rafT = now;
  framePos = null;
  framePos = playPos();   // kept until the next frame (or stopFrames), so draws in between agree with the window
  followPlayhead(dt);
  drawWave();
}
// Start the animation only once the audio really runs (currentTime has moved), so a slow audio start-up is not shown as a hesitation.
function startFramesWhenRunning() {
  if (eng) { startFrames(); return; }   // the loop engine starts at once
  const t0 = audio.currentTime, since = performance.now();
  const check = () => {
    if (!playing) return;
    if (Math.abs(audio.currentTime - t0) > 0.02 || performance.now() - since > 800) startFrames();   // 800 ms: never wait forever
    else requestAnimationFrame(check);
  };
  check();
}
function startFrames() { if (!raf) { rafT = performance.now(); raf = requestAnimationFrame(frame); } }
function stopFrames() { cancelAnimationFrame(raf); raf = 0; framePos = null; }

// Markers: added at the playback start position. Magenta dashed lines in the waveform, numbered labels above it (outside the waveform). Click a label to go
// to the marker, double-click to remove it. They belong to the loaded track and are not saved.
let markers = [];      // [{t: seconds, name}], sorted by t
let markerSeq = 1;     // the next default name: an increasing integer, per loaded track
let markerKey = '';    // what the labels were last laid out for
let markerDrag = null; // {index, t} while a marker is being dragged with the mouse (preview, applied on release)
let markerEditing = null;   // index of the marker being renamed / removed, or null when adding a new one
const shownMarkers = () => markers.map((m, i) => (markerDrag && markerDrag.index === i ? markerDrag.t : m.t));
const clearMarkers = () => { markers = []; markerSeq = 1; beatGrid = null; };   // the tap-tempo beat grid belongs to the track too
const TICK_H1 = 16 * 1.3, TICK_H = 8 * 1.3, TICK_W = 3 * 0.7;   // metronome ticks (px): height on the first beat of a measure, on the other beats; width
const BEAT_COLORS = { silent: '#8a8a8a', normal: '#6aa8ff', accent: '#ffb020' };   // the metronome's lit disk colours
let beatGrid = null;
let gridDragN = null;   // index of the beat tick being dragged (drawn as a dashed line across the waveform), or null   // {t0, step} in track seconds, set by the metronome button's tap tempo; drawn as ticks on the waveform axis

// The bookmark button / M key places a marker named with an increasing integer. Clicking its label opens a dialog to rename or remove it.
function addMarker() {
  if (!loaded) return;
  // Stopped: the marker goes at the start position (the yellow line). Playing: at the current position (the start
  // mark doesn't move during playback, so using it would put every marker on the same spot).
  const t = playing ? curTime() : (startMark ?? audio.currentTime);
  if (markers.some((m) => Math.abs(m.t - t) < 0.1)) return;   // already marked here
  markers.push({ t, name: String(markerSeq) });
  markerSeq++;
  markers.sort((x, y) => x.t - y.t);
  markerKey = '';
  drawWave();
}
// Clicking a label opens the same dialog for that marker: rename it, or remove it.
function editMarker(i) {
  markerEditing = i;
  el.markerTitle.textContent = t('marker');
  el.markerOk.textContent = t('save');
  el.markerRemove.hidden = false;
  el.markerName.value = markers[i].name;
  el.markerDialog.showModal();
  el.markerOk.focus();   // not the text field: on touch devices that would pop the keyboard up straight away
}
function confirmMarker() {
  if (markerEditing != null) {
    markers[markerEditing].name = el.markerName.value.trim() || markers[markerEditing].name;   // empty keeps the old name
    markerEditing = null;
    markerKey = '';
  }
  el.markerDialog.close();
  drawWave();
}
function removeMarker(i) {
  markers.splice(i, 1);
  markerKey = '';
  drawWave();
}
// A marker is moved by dragging its label (mouse or touch). While dragging, the labels are not rebuilt (that would drop
// the pointer); the dragged label and the dashed line follow live, and the move is applied on release.
let lastLabelDrag = 0;   // time of the last label drag end, to ignore the click that follows it
function renderMarkerLabels(w) {
  if (markerDrag) return;
  const d = audio.duration || 0;
  const key = [w, d, markers.map((m) => `${m.t}:${m.name}`).join('|')].join('/');
  if (key === markerKey) { placeMarkerLabels(d); return; }   // only the view moved: reposition the existing labels
  markerKey = key;
  el.markerStrip.replaceChildren();
  labelEls = [];
  trashFor = null;
  markers.forEach((m, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'marker-label';
    b.textContent = m.name;
    b.title = t('markerLabelTitle', { name: m.name, time: fmt(m.t) });
    b.setAttribute('aria-label', t('markerLabelAria', { name: m.name, time: fmt(m.t) }));
    let x0 = 0, moved = false;
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !markerDrag) showTrash(i); });
    b.addEventListener('pointerleave', hideTrashSoon);
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      hideTrash();
      b.setPointerCapture(e.pointerId);
      x0 = e.clientX;
      moved = false;
    });
    b.addEventListener('pointermove', (e) => {
      if (!b.hasPointerCapture(e.pointerId)) return;
      if (!moved && Math.abs(e.clientX - x0) > 4) { moved = true; b.classList.add('dragging'); }
      if (!moved) return;
      const t = timeAtX(e.clientX);
      markerDrag = { index: i, t };
      b.style.left = `${((t / audio.duration - viewStart) / viewSpan) * 100}%`;
      drawWave();
    });
    const end = (e) => {
      if (!b.hasPointerCapture(e.pointerId)) return;
      b.releasePointerCapture(e.pointerId);
      b.classList.remove('dragging');
      if (!moved) return;   // a plain click: leave the label in place so the click / double-click still reaches it
      if (e.type === 'pointerup' && markerDrag) {
        markers[i].t = markerDrag.t;
        markers.sort((p, q) => p.t - q.t);
      }
      lastLabelDrag = performance.now();
      markerDrag = null;
      markerKey = '';     // lay the labels out again (the order may have changed)
      moved = false;
      drawWave();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    b.addEventListener('click', () => { if (performance.now() - lastLabelDrag > 300) editMarker(i); });
    el.markerStrip.append(b);
    labelEls.push(b);
  });
  el.markerStrip.append(markerTrash());
  placeMarkerLabels(d);
}
let labelEls = [];   // the marker label buttons, same order as markers

// Hovering a label (mouse) shows a row with round edit and trash buttons just above it. One shared row.
let trashEl = null, trashFor = null, trashTimer = 0;
function markerTrash() {
  if (trashEl) return trashEl;
  trashEl = document.createElement('div');   // the tools row: edit and trash side by side
  trashEl.className = 'marker-tools';
  trashEl.hidden = true;
  const tool = (cls, key, path, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `marker-tool ${cls}`;
    b.dataset.i18nAttr = `title:${key} aria-label:${key}`;   // translated by i18n.js, now and on a language switch
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
    b.addEventListener('click', () => { const i = trashFor; hideTrash(); if (i != null) fn(i); });
    return b;
  };
  trashEl.append(
    tool('edit', 'editMarker', '<path d="M4 20h4L19 9l-4-4L4 16z"/>', editMarker),
    tool('trash', 'deleteMarker', '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>', removeMarker),
  );
  I18N.apply(trashEl);
  trashEl.addEventListener('pointerenter', () => clearTimeout(trashTimer));
  trashEl.addEventListener('pointerleave', hideTrashSoon);
  return trashEl;
}
function showTrash(i) {
  clearTimeout(trashTimer);
  trashFor = i;
  markerTrash().hidden = false;
  placeTrash();
}
function hideTrash() { clearTimeout(trashTimer); trashFor = null; if (trashEl) trashEl.hidden = true; }
function hideTrashSoon() { clearTimeout(trashTimer); trashTimer = setTimeout(hideTrash, 200); }   // time to move from the label to the button
function placeTrash() {
  if (trashFor == null || !labelEls[trashFor]) return;
  const b = labelEls[trashFor];
  trashEl.style.left = b.style.left;
  trashEl.style.display = b.style.display === 'none' ? 'none' : '';
}
function placeMarkerLabels(d) {
  labelEls.forEach((b, i) => {
    const f = d ? (markers[i].t / d - viewStart) / viewSpan : -1;
    b.style.display = f < -0.01 || f > 1.01 ? 'none' : '';   // outside the zoomed view
    // small displays: the label stays inside the waveform's width (its line stays where the marker is)
    const half = largeScreen.matches ? 0 : b.offsetWidth / 2;
    b.style.left = half ? `clamp(${half}px, ${f * 100}%, calc(100% - ${half}px))` : `${f * 100}%`;
  });
  placeTrash();
}

function drawWave() {
  const cv = el.wave;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  if (!colors) {
    const cs = getComputedStyle(cv);   // the canvas: in light theme it sits in a dark-display scope (style.css)
    colors = { accent: cs.getPropertyValue('--accent').trim(), dim: cs.getPropertyValue('--accent-dim').trim(), text: cs.getPropertyValue('--text').trim(), mark: cs.getPropertyValue('--mark').trim() || '#f2c744', start: cs.getPropertyValue('--start').trim() || '#5aa9ff' };
    colors.ahead = `color-mix(in srgb, ${colors.accent} 50%, ${colors.dim})`;   // the wave after the position: between the two
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const d = audio.duration || 0;
  const pos = playPos();
  const frac = d ? pos / d : 0;
  const mid = h / 2;
  const xOf = (t) => (t / d - viewStart) / viewSpan * w;   // seconds -> pixel in the current view

  // loop region (the live drag selection while dragging, else the A-B loop)
  const [la, lb] = dragRange ?? [loopA, loopB];
  const live = !!dragRange || state.loop;   // gray when the loop is off
  if (la != null && d) {
    const xa = Math.max(0, xOf(la)), xb = Math.min(w, xOf(lb ?? la));
    g.fillStyle = live ? 'color-mix(in srgb, ' + colors.accent + ' 16%, transparent)' : 'rgba(143, 160, 155, 0.18)';
    if (xb > xa) g.fillRect(xa, 0, xb - xa, h);
  }

  // Intro area, light blue under the waveform; a handle at its start (drawn further down)
  const intro = d ? introRegion() : null;
  if (intro) {
    const xa = Math.max(0, xOf(intro[0])), xb = Math.min(w, xOf(intro[1]));
    g.save();
    g.globalAlpha = 0.18;
    g.fillStyle = colors.start;
    if (xb > xa) g.fillRect(xa, 0, xb - xa, h);
    g.restore();
  }

  // waveform: bright before the playhead, dim after
  if (peaks) {
    // fixed bar grid over the whole track, so scrolling only translates the bars (no shimmer)
    const bw = 2, gap = 1, nTot = w / (bw + gap) / viewSpan;
    // during a Metronome intro count-in, the measures drawn before A (see the count-in ticks below)
    const ci = countInShown() && d ? countInSpan() : null, ciFrom = ci ? ci.end - ci.len : null;
    for (let i = Math.floor(viewStart * nTot), iEnd = Math.ceil((viewStart + viewSpan) * nTot); i < iEnd; i++) {
      const x = (i - viewStart * nTot) * (bw + gap);
      const f0 = i / nTot, f1 = (i + 1) / nTot;
      const a = Math.floor(f0 * PEAK_BUCKETS), b = Math.max(a + 1, Math.floor(f1 * PEAK_BUCKETS));
      let p = 0;
      for (let k = a; k < b && k < PEAK_BUCKETS; k++) if (peaks[k] > p) p = peaks[k];
      const bh = Math.max(2, p * (h - 12));
      g.fillStyle = (f0 + f1) / 2 <= frac ? colors.accent : colors.ahead;
      g.globalAlpha = ci && (f0 + f1) / 2 * d >= ciFrom && (f0 + f1) / 2 * d < ci.end ? 0.3 : 1;   // faint under the count-in measures
      g.fillRect(x, mid - bh / 2, bw, bh);
    }
    g.globalAlpha = 1;
  } else {
    g.fillStyle = colors.dim;
    g.fillRect(0, mid - 1, w, 2);
  }

  // metronome beats (tap-tempo grid): small ticks rising from the bottom edge, taller on the first beat of each measure
  if (beatGrid && metroLink && d) {   // only while the metronome button is on (the grid itself stays saved)
    // Colours of the metronome's lit beat disks (metronome/style.css: --silent-lit, --normal-lit, --accent-lit).
    // The pass of the measures starts (beat 1) on tick 0, the first beat after the last tap.
    // Zoomed out (beats under 4 px apart): only the first beat of each measure; further out, one every 4 (16, ...) passes of the measures (tickEvery).
    const { t0, step } = beatGrid, pxPerBeat = step / d / viewSpan * w;
    const { lens, states } = metroSettings(), total = states.length, firsts = new Set();
    for (let i = 0, k = 0; i < lens.length; k += lens[i++]) firsts.add(k);
    const every = tickEvery(pxPerBeat, total, lens.length), allBeats = every === 1;
    const ciSkip = countInShown() ? countInSpan() : null;
    {
      const stride = every || 1;   // 0: measure starts only (all beats looked at); else one tick every `stride` beats
      for (let n = Math.ceil((viewStart * d - t0) / step / stride) * stride, nEnd = Math.floor(((viewStart + viewSpan) * d - t0) / step); n <= nEnd; n += stride) {
        const t = t0 + n * step;
        if (t < 0 || t > d) continue;
        if (ciSkip && t < ciSkip.end - 1e-6 && t > ciSkip.end - ciSkip.len - step / 2) continue;   // the count-in draws these (with the beat being played)
        const i = gridBeat(n), first = firsts.has(i);   // beat 1 on tick 0 (the first beat after the last tap)
        if (!first && !allBeats) continue;
        g.fillStyle = BEAT_COLORS[states[i]];
        const th = first ? TICK_H1 : TICK_H;
        g.fillRect(Math.round(xOf(t)) - TICK_W / 2, h - th, TICK_W, th);
      }
    }
    if (gridDragN != null) {   // the tick being dragged: a dashed line up to the top edge, in its beat colour
      const x = Math.round(xOf(t0 + gridDragN * step)) + 0.25;
      g.save();
      g.setLineDash([4, 4]);
      g.strokeStyle = BEAT_COLORS[states[gridBeat(gridDragN)]];
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x, 0);
      g.stroke();
      g.restore();
    }
  }

  // Metronome intro count-in: its beats as ticks rising from the bottom edge, one pass of the measures ending on A, or
  // with a fixed first beat on the grid's beat 1 closest to A (countInSpan). Drawn like the beat grid ticks; the beat
  // being played rises to the full height of the waveform.
  if (countInShown() && d) {
    const { beat, lens, states } = metroSettings(), { end, step: stepT } = countInSpan(), firsts = new Set();
    for (let i = 0, k = 0; i < lens.length; k += lens[i++]) firsts.add(k);
    const cur = Math.floor((performance.timeOrigin + performance.now() - countInStart) / 1000 / beat);
    for (let k = 0; k < states.length; k++) {
      const t = end - (states.length - k) * stepT;
      if (t < 0) continue;
      const x = Math.round(xOf(t));
      if (x < -2 || x > w + 2) continue;
      const th = k === cur ? h : firsts.has(k) ? TICK_H1 : TICK_H;
      g.fillStyle = BEAT_COLORS[states[k]];
      g.fillRect(k === cur ? x - TICK_W : x - TICK_W / 2, h - th, k === cur ? 2 * TICK_W : TICK_W, th);   // the beat being played: twice as thick, same centre
    }
  }

  // markers: continuous magenta lines
  if (markers.length && d) {
    g.save();
    g.strokeStyle = '#e040fb';
    g.lineWidth = 1.5;
    for (const t of shownMarkers()) {
      const x = xOf(t);
      if (x < 0 || x > w) continue;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.restore();
  }

  // fixed first beat, above the bookmarks (only the loop marks and the playhead are drawn over it): a dashed line across
  // the whole waveform in its tick colour (shown even with the metronome toggle off) and a "1" triangle pointing down
  const fbX = beatGrid?.fixed && d ? Math.round(xOf(beatGrid.t0)) + 0.25 : null;
  if (fbX != null && fbX >= -FB_W && fbX <= w + FB_W) {
    const x = fbX, color = BEAT_COLORS[metroSettings().states[0]];
    g.save();
    g.setLineDash([5, 4]);
    g.strokeStyle = color;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x - FB_W / 2, 0);
    g.lineTo(x + FB_W / 2, 0);
    g.lineTo(x, FB_H);
    g.closePath();
    g.fill();
    g.fillStyle = '#10141a';
    g.font = '700 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'top';
    g.fillText('1', x, 2);
    g.restore();
  }

  if (cutPreview && d) {
    const xa = Math.max(0, xOf(cutPreview[0])), xb = Math.min(w, xOf(cutPreview[1]));
    g.fillStyle = 'rgba(220, 50, 50, 0.4)';
    if (xb > xa) g.fillRect(xa, 0, xb - xa, h);
  }

  // Loop marks, above the bookmarks and the fixed first beat (the shaded loop region stays under the waveform).
  // Handles: rounded segments 4 px thick (4x the A-B line), in the colour of the A / B bars (the horizontal one at the
  // A-B line's height ly, LOOP_Y; the vertical ones at mid height):
  // a horizontal one in the middle of the A-B line (up to 24 px, half the loop width when it is narrow) and a vertical
  // one along each bar (24 px).
  const handleLen = la != null && lb != null && d ? Math.min(24, (xOf(lb) - xOf(la)) / 2) : 24;
  const ly = h * LOOP_Y;
  const drawHandle = (x, len, vertical = false) => {
    if (x < -len || x > w + len) return;
    g.save();
    g.strokeStyle = live ? colors.text : '#6f7c78';
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.beginPath();
    if (vertical) { g.moveTo(x, mid - len / 2); g.lineTo(x, mid + len / 2); }   // bar handles: at mid height
    else { g.moveTo(x - len / 2, ly); g.lineTo(x + len / 2, ly); }
    g.stroke();
    g.restore();
  };

  // A-B line: a dashed horizontal line at 1/4 of the waveform's height from the bottom (LOOP_Y), from A to B, same colour as the bars (both limits set).
  // The dashes start on A (not on the view's edge), so they move with the loop instead of crawling while panning.
  if (la != null && lb != null && d) {
    const xa = Math.max(-8, xOf(la)), xb = Math.min(w, xOf(lb));
    g.fillStyle = live ? colors.text : '#6f7c78';
    if (xb > xa) {
      g.save();
      g.strokeStyle = g.fillStyle;
      g.lineWidth = 1;
      g.setLineDash([4, 4]);
      g.lineDashOffset = xa - xOf(la);   // dash phase as if drawn from A
      g.beginPath();
      g.moveTo(xa, ly);
      g.lineTo(xb, ly);
      g.stroke();
      g.restore();
    }
    // handle in the middle of the A-B line (shorter than the loop when it is narrow)
    const xm = (xOf(la) + xOf(lb)) / 2;
    if (handleLen > 3) drawHandle(xm, handleLen);
  }

  // A / B bars (only when inside the view), each with a vertical handle at mid height
  g.font = '700 11px system-ui, sans-serif';
  g.textBaseline = 'top';
  for (const [t, label, left] of [[la, 'A', true], [lb, 'B', false]]) {
    if (t == null || !d) continue;
    const x = xOf(t);
    if (x < -1 || x > w + 1) continue;
    const cx = Math.min(w - 1, Math.max(1, x));
    g.fillStyle = live ? colors.text : '#6f7c78';
    g.fillRect(cx - 1, 0, 2, h);
    g.fillText(label, left ? cx + 4 : cx - 4 - g.measureText(label).width, 3);
    drawHandle(cx, 24, true);
  }

  // the loop "Loop between markers" would set: the marks of an A-B loop (region, line, bars with their handles), see-through
  if (loopPreview && d) {
    const [xa, xb] = loopPreview.map(xOf);
    g.save();
    g.globalAlpha = 0.16;
    g.fillStyle = colors.accent;
    g.fillRect(xa, 0, xb - xa, h);
    g.globalAlpha = 0.5;
    g.strokeStyle = g.fillStyle = colors.text;
    g.setLineDash([4, 4]);
    g.beginPath();
    g.moveTo(xa, ly);
    g.lineTo(xb, ly);
    g.stroke();
    g.restore();
    g.save();
    g.globalAlpha = 0.5;
    for (const [x, label, left] of [[xa, 'A', true], [xb, 'B', false]]) {
      if (x < -1 || x > w + 1) continue;
      const cx = Math.min(w - 1, Math.max(1, x));
      g.fillStyle = colors.text;
      g.fillRect(cx - 1, 0, 2, h);
      g.fillText(label, left ? cx + 4 : cx - 4 - g.measureText(label).width, 3);
      drawHandle(cx, 24, true);
    }
    const mid2 = (xa + xb) / 2, len = Math.min(24, (xb - xa) / 2);
    if (len > 3) drawHandle(mid2, len);
    g.restore();
  }

  // the intro's handle, at its start: a tiny blue segment at mid height, dragged to set its length
  if (intro) {
    const x = xOf(intro[0]);
    if (x >= 0 && x <= w) {
      const cx = Math.min(w - 2, Math.max(2, x));
      g.save();
      g.strokeStyle = colors.start;
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx, mid - INTRO_HANDLE / 2);
      g.lineTo(cx, mid + INTRO_HANDLE / 2);
      g.stroke();
      g.restore();
    }
  }

  // playhead (yellow) and start mark (where the next play begins, blue), drawn last, on top of everything; the start
  // mark over the playhead. The start mark is a 2 px line with a small serif (8 x 2 px) at the top and the bottom, like a capital I.
  if (d) {
    const x = xOf(pos);
    if (x >= 0 && x <= w) {
      g.fillStyle = colors.mark;
      g.fillRect(Math.min(w - 1, x), 0, 1, h);
    }
  }
  if (startMark != null && d) {
    const x = xOf(startMark);
    if (x >= 0 && x <= w) {
      const sx = Math.min(w - 2, Math.max(0, x - 1));
      g.fillStyle = colors.start;
      g.fillRect(sx, 0, 2, h);
      g.fillRect(sx - 3, 0, 8, 2);
      g.fillRect(sx - 3, h - 2, 8, 2);
    }
  }

  renderMarkerLabels(w);
  renderProgress();
}
// Full-track progress bar: visible window (zoom) + playback position
function renderProgress() {
  const d = audio.duration;
  el.progressView.style.left = (viewStart * 100) + '%';
  el.progressView.style.width = (viewSpan * 100) + '%';
  const pct = d > 0 && isFinite(d) ? Math.min(100, (playing ? playPos() : (startMark ?? audio.currentTime)) / d * 100) : 0;
  el.progressHandle.style.left = pct + '%';
  // start mark in blue, like on the waveform, over the position handle
  el.progressStart.hidden = !(d > 0 && isFinite(d) && startMark != null);
  if (!el.progressStart.hidden) el.progressStart.style.left = Math.min(100, startMark / d * 100) + '%';
  drawProgressWave();
  renderProgressMarks();
}
// Mini-map of the whole waveform (large displays only: the canvas is hidden by CSS otherwise). Redrawn only when the peaks or the size change.
let pwKey = '';
function drawProgressWave() {
  const cv = el.progressWave, w = cv.clientWidth, h = cv.clientHeight;
  const key = `${w}x${h}:${peaks ? PEAK_BUCKETS : 0}:${peaks ? peaks[0] + peaks[PEAK_BUCKETS >> 1] : 0}`;
  if (key === pwKey) return;
  pwKey = key;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  if (!peaks) return;
  g.fillStyle = getComputedStyle(cv).getPropertyValue('--accent-dim').trim();
  const bw = 2, gap = 1, n = Math.floor(w / (bw + gap));
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i / n * PEAK_BUCKETS), b = Math.max(a + 1, Math.floor((i + 1) / n * PEAK_BUCKETS));
    let p = 0;
    for (let k = a; k < b && k < PEAK_BUCKETS; k++) if (peaks[k] > p) p = peaks[k];
    const bh = Math.max(1, p * (h - 6));
    g.fillRect(i * (bw + gap), (h - bh) / 2, bw, bh);
  }
}
// Loop ends and markers on the bar (dots, or vertical lines on large displays); rebuilt only when something changed
let pmKey = '';
function renderProgressMarks() {
  const d = audio.duration;
  const ok = d > 0 && isFinite(d);
  const items = [];
  if (ok) {
    shownMarkers().forEach((t) => items.push(['', t]));
    if (hasLoop()) { const c = state.loop ? 'loop' : 'loop off'; items.push([c, loopA], [c, loopB]); }
  }
  const key = items.map((i) => i.join('@')).join('|') + '/' + d;
  if (key === pmKey) return;
  pmKey = key;
  const els = items.map(([c, t]) => {
    const e = document.createElement('i');
    e.className = ('pm ' + c).trim();
    e.style.left = (t / d * 100) + '%';
    return e;
  });
  // the A-B line between the loop ends (shown on large displays only, by CSS; no handle, not draggable)
  if (ok && hasLoop()) {
    const e = document.createElement('i');
    e.className = 'pm-line' + (state.loop ? '' : ' off');
    e.style.left = (loopA / d * 100) + '%';
    e.style.width = ((loopB - loopA) / d * 100) + '%';
    els.unshift(e);   // under the loop end lines
  }
  el.progressMarks.replaceChildren(...els);
}
// Click or drag on the progress bar to move the position (zoom is kept, the window is centred on it)
let progressDrag = false;
const progressSeek = (e) => {
  const r = el.progress.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  viewStart = f - viewSpan / 2;   // keep the zoom, centre the window on the new position
  clampView();
  seekTo(f * (audio.duration || 0));
};
el.progress.addEventListener('pointerdown', (e) => {
  if (!loaded) return;
  if (playing) stop();   // any use of the bar stops playback
  progressDrag = true;
  el.progress.setPointerCapture(e.pointerId);
  progressSeek(e);
});
el.progress.addEventListener('pointermove', (e) => { if (progressDrag) progressSeek(e); });
const progressEnd = () => { progressDrag = false; };
el.progress.addEventListener('pointerup', progressEnd);
el.progress.addEventListener('pointercancel', progressEnd);
window.addEventListener('resize', drawWave);
new ResizeObserver(drawWave).observe(el.wave.parentElement);   // the waveform height follows the available space

// ---------- Rendering ----------
function renderSpeed() {
  el.speed.value = state.speed;
  fill(el.speed, state.speed, SPEED_MIN, SPEED_MAX);
  el.speedOut.textContent = `${state.speed}%`;
  el.speed.closest('.panel').classList.toggle('changed', state.speed !== 100);
  audio.defaultPlaybackRate = audio.playbackRate = state.speed / 100;
}
// ---------- Transpose (pitch shift) ----------
// The <audio> element keeps doing the speed (preservesPitch). To shift the pitch it is routed through an
// AudioWorklet (pitchshift.js). The graph is built lazily, the first time a non-zero transpose is needed, and only
// once the AudioContext is really running: createMediaElementSource() is irreversible, so on a suspended context
// (no user gesture yet) the audio would stay silent. The element's own volume still applies before the worklet.
let pitchNode = null, pitchBuilding = null, pitchFailed = false;
function applyPitch() {
  if (pitchNode) pitchNode.parameters.get('pitch').value = 2 ** (state.transpose / 12);
}
function ensurePitch() {
  if (pitchNode || pitchFailed) return Promise.resolve(!!pitchNode);
  if (!pitchBuilding) pitchBuilding = (async () => {
    let ctx;
    try {
      ctx = new AudioContext();
      await ctx.resume();
      if (ctx.state !== 'running') { ctx.close(); return false; }   // no gesture yet: try again on the next one
      await ctx.audioWorklet.addModule('pitchshift.js');
      const node = new AudioWorkletNode(ctx, 'pitch-shifter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
      ctx.createMediaElementSource(audio).connect(node).connect(ctx.destination);
      pitchNode = node;
      applyPitch();
      return true;
    } catch (err) {
      console.warn('Transpose unavailable:', err);
      pitchFailed = true;
      try { ctx && ctx.close(); } catch {}
      for (const b of [el.transpose, el.transposeDown, el.transposeUp, el.transposeReset, el.transposeFine]) { b.disabled = true; b.title = t('transposeUnsupported'); }
      return false;
    } finally { pitchBuilding = null; }
  })();
  return pitchBuilding;
}
document.addEventListener('visibilitychange', () => { if (pitchNode && !document.hidden && pitchNode.context.state === 'suspended' && playing) pitchNode.context.resume(); });

const INTERVALS = ['', 'II m', 'II', 'III m', 'III', 'IV', 'Vb', 'V', 'VI m', 'VI', 'VII m', 'VII', 'VIII'];   // by number of semitones, roman numerals (serif font, see .interval in style.css); no-break space before "m"
function renderTranspose() {
  el.transpose.step = state.transposeFine ? 0.5 : 1;
  el.transposeFine.setAttribute('aria-pressed', String(state.transposeFine));
  el.transpose.value = state.transpose;
  el.transpose.closest('.panel').classList.toggle('changed', state.transpose !== 0);
  fill(el.transpose, state.transpose, TRANSPOSE_MIN, TRANSPOSE_MAX);
  const sign = state.transpose > 0 ? '+' : state.transpose < 0 ? '−' : '';
  el.transposeOut.textContent = `${sign}${Math.abs(state.transpose)}`;
  // the unit is added in CSS: the word, or the short form in the compact box
  el.transposeOut.dataset.unit = t('semitones', { n: Math.abs(state.transpose) });
  el.transposeOut.dataset.short = t('stShort');
  const abs = Math.abs(state.transpose);   // a quarter tone (half a semitone) is shown as a trailing ¼; the direction is given by the sign of the semitones
  el.transposeInt.textContent = '';
  if (!state.transpose) return;
  // "II m" in the compact box, "interval: II m" on large screens: CSS hides .int-label in the compact box
  const span = (cls, text) => Object.assign(document.createElement('span'), { className: cls, textContent: text });
  el.transposeInt.append(span('int-label', `${t('intervalLabel')} `), `${INTERVALS[Math.floor(abs)]}${abs % 1 ? '¼' : ''}`);
}
function renderLoop() {
  drawWave();
  engineSync();
  // a switch: aria-checked is the state; the title names the action of a click
  const label = t(state.loop ? 'stopLoop' : 'startLoop');
  el.loopOn.dataset.on = state.loop;
  el.loopOn.setAttribute('aria-checked', state.loop);
  el.loopOn.title = `${label} (L)`;
  el.clearLoop.disabled = loopA == null && loopB == null;
  for (const b of zoomButtons) b.disabled = !loaded;
  zoomLoop.disabled = !loaded || !hasLoop();
  renderEdit();
  // without both A and B there is no loop: its switch and settings do nothing
  for (const b of [el.loopOn, $('loopSpeedUp'), $('loopZoom'), el.loopPause]) b.disabled = !hasLoop();
}
function renderTime() {
  const d = audio.duration || 0;
  const ct = curTime();
  el.cur.textContent = fmt(ct);
  el.dur.textContent = fmt(d);
  {
    el.seek.value = d ? Math.round(ct / d * 1000) : 0;
    fill(el.seek, el.seek.value, 0, 1000);
  }
  if (!raf) { followPlayhead(); drawWave(); }   // while playing, the frame loop does this
}
function renderPlay() {
  el.play.setAttribute('aria-pressed', playing);
  el.pause.disabled = !playing || recording;
  el.play.setAttribute('aria-label', t(playing ? 'pause' : 'play'));
  el.metroLink.classList.toggle('live', playing);   // its clicks are taps while playing: tap icon (style.css)
  renderLead();
  mediaState();   // the <audio> is paused while the loop engine plays
}
function renderEnabled() {
  for (const b of [el.play, el.rewind, el.addMarker, el.setA, el.setB, el.seek, el.armLoop]) b.disabled = !loaded;
  if (!loaded) setArm(false);
  el.normalize.hidden = !loaded;
  el.takeDownload.hidden = !curFile;
  el.normalize.disabled = !(loaded && peaks && rawPeak > 0);
  renderLoop();
}

// ---------- Playback ----------
// Loop pause: when the loop reaches B the audio is paused for state.loopPause seconds (real time, not scaled by
// the speed) with the playhead already back on A, then plays on from A. `playing` stays true during the wait.
// loopWaitTimer is also set while the audio waits for a metronome count-in (see Intro).
let loopWaitTimer = 0;
function loopWaitCancel() { clearTimeout(loopWaitTimer); loopWaitTimer = 0; clearTimeout(handTimer); handTimer = 0; countInShowUntil = 0; silenceUntil = 0; countInCancel(); countdownStop(); }

// Loop pause countdown: the stop button shows the whole seconds left (N … 1) instead of its square.
let countdownTimer = 0;
function countdown(sec) {
  const end = performance.now() + sec * 1000;
  el.play.style.setProperty('--n', sec);   // one radial sweep per second (CSS)
  el.play.classList.remove('counting'); void el.play.offsetWidth;   // restart the sweep animation
  const show = () => {
    const left = end - performance.now(), n = Math.ceil(left / 1000 - 0.01);
    if (n <= 0) { countdownStop(); return; }
    el.playCount.textContent = n;
    el.play.classList.add('counting');
    countdownTimer = setTimeout(show, left - (n - 1) * 1000);
  };
  show();
}
function countdownStop() { clearTimeout(countdownTimer); countdownTimer = 0; el.play.classList.remove('counting'); }
function resume() {
  const afterCountIn = countIn;
  loopWaitTimer = 0;
  countIn = 0;
  if (!playing) return;
  if (afterCountIn === 1 && metroLink && beatGrid?.fixed) {   // no answer from the metronome: start it on the grid now (else countInEnd did, on time)
    metroOwned = false;
    metroOnGrid('restart', audio.currentTime, performance.timeOrigin + performance.now() + RESTART_LEAD_MS);
    loopWaitTimer = setTimeout(resume, RESTART_LEAD_MS);
    return;
  }
  audio.play().catch(() => stop());
}

// At B: back to the start of the next pass (A, or before A with a rewind intro), then the loop pause, then the
// metronome count-in if that is the intro. A linked metronome (no Metronome intro) restarts from beat 1 together
// with the audio (restartTogether).
function loopWrap() {
  const metro = introActive() && state.introMode === 'metronome';
  const linked = !metro && metroLink && !tapMuted && EMBEDDED;   // not during a tap series
  // Speed-up: the new speed applies from this pass on, before the intro position and the restart are computed. The
  // restart below already puts the metronome back on the beat, so the delayed resync of a speed change is not needed.
  if (speedUpStep() && (metro || linked)) { clearTimeout(speedSyncTimer); speedSyncTimer = 0; }
  introPass = true;
  if (engineHandoff()) return;   // the loop was rendered: the gapless loop engine plays it from here on
  audio.currentTime = introFrom();
  const silent = introSilence() > 0;
  if (state.loopPause <= 0 && !metro && !linked && !silent) return;
  audio.pause();
  const then = () => (metro ? beginCountIn() : silent ? beginSilence() : linked ? restartTogether() : resume());
  if (state.loopPause > 0) {
    // The metronome is silent during the pause too: quietly ended if the intro started it (no "interrupted"),
    // stopped if linked; the count-in, or the link when the audio resumes, starts it again from beat 1.
    if (metroOwned) { toShell('cancel'); metroOwned = false; }
    else if (metroLink) toShell('stop');
    countdown(state.loopPause);
    loopWaitTimer = setTimeout(() => {
      loopWaitTimer = 0;
      countdownStop();
      then();
    }, state.loopPause * 1000);
  }
  else then();
}

// ---------- Gapless loop engine ----------
// Seeking the <audio> at B (even when it is paused before) costs a gap while the browser refills its pipeline. So when
// an A-B loop is on, the loop (from the intro's start to B) is rendered once with speed and pitch applied (WSOLA,
// wsola.js) and looped by Web Audio (loopengine.js): no seek, no gap. The <audio> stays paused meanwhile; curTime() and
// playPos() read the engine's clock. The engine is entered when Play starts inside the loop, or at the first wrap
// otherwise (it can't be before: the render must be ready). Settings:
//   - moving A or B (or the intro): the old loop keeps playing, the new one starts at the next wrap;
//   - speed or transpose: the loop restarts from its start with the new render (the speed-up ramp, which changes the
//     speed by itself, is prepared in advance and swapped at the wrap);
//   - not handled by the engine (the <audio> plays as before): loop pause, Metronome intro, linked metronome, tracks
//     too big to be kept decoded, and any case where the render is not ready.
const MAX_ENGINE_BYTES = 256 * 1024 * 1024;   // decoded size kept for the engine (float32 samples)
function engineKey(u) { return `${u.from}|${u.b}|${u.speed}|${u.pitch}|${u.clk || ''}`; }
function engineData(buf) {
  const chs = [];
  if (buf.length * buf.numberOfChannels * 4 <= MAX_ENGINE_BYTES) for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  LoopEngine.setData(chs, buf.sampleRate);
  engineSync();
}
function engOK() {
  return LoopEngine.has() && loaded && hasLoop() && state.loop && state.loopPause <= 0 && !introSilence()
    && !(introActive() && state.introMode === 'metronome') && !(metroLink && EMBEDDED && introActive());   // a linked metronome is rendered into the loop (clickCfg), but not together with an intro
}
function unitNow(speed = state.speed) {
  const from = introFrom(speed / 100);
  return { from, b: loopB, speed: speed / 100, pitch: 2 ** (state.transpose / 12), clk: clickCfg(from, speed / 100) };
}
// The linked metronome, for the loop engine: its clicks are rendered into the loop (clicktrack.js), beat 1 (or the
// grid's beat) at the start of every pass, so the metronome app plays nothing meanwhile. null: no link. The beats are
// those of the beat grid if there is one (its first tick at or after the start of the pass), else beat 1 on the start.
function clickCfg(from, rate) {
  if (!(metroLink && EMBEDDED)) return null;
  const { beat, states } = metroSettings();
  let real = beat, first = 0, idx0 = 0;
  if (beatGrid) {
    const n = Math.ceil((from - beatGrid.t0) / beatGrid.step - 1e-6);
    real = beatGrid.step / rate;
    first = (beatGrid.t0 + n * beatGrid.step - from) / rate;
    idx0 = gridBeat(n);
  }
  const r = (x) => Math.round(x * 1e5) / 1e5;
  return JSON.stringify({ ...metroSound(), beat: r(real), first: r(first), idx0, states });
}
function curTime() { return eng ? (LoopEngine.pos() ?? audio.currentTime) : audio.currentTime; }
// The speed the next wrap will set (speed-up ramp), or null.
function speedUpPeek() {
  if (!speedUpOn || !speedUpRamp) return null;
  if ((speedUpPasses + 1) % state.speedUpEvery || state.speed >= state.speedUpTo) return null;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(Math.min(state.speedUpTo, state.speed + state.speedUpPct))));
}
function mediaState() { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'; }

// Something that decides the loop changed (A, B, intro, speed, transpose, loop on/off, a track decoded): after a short
// pause (sliders), render the new loop and, if the engine plays, switch to it.
function engineSync() {
  if (!LoopEngine.has()) return;
  if (eng && !engOK()) { clearTimeout(engTimer); engTimer = 0; engineLeave(); return; }   // at once: still inside the user's gesture (audio.play() on iOS)
  clearTimeout(engTimer);
  engTimer = setTimeout(engineSyncNow, 150);
}
function engineSyncNow() {
  engTimer = 0;
  if (!engOK()) { if (eng) engineLeave(); return; }
  const u = unitNow();
  if (!eng && !speedUpRamp && speedUpOn) LoopEngine.prepare(unitNow(speedUpStart()));   // the ramp's first speed, for the next Play
  LoopEngine.prepare(u).then((ok) => {
    if (!eng || !engOK()) return;
    if (!ok) { engineLeave(); return; }   // can't render it: the <audio> plays on with the new settings
    const want = unitNow();
    if (engineKey(want) !== engineKey(u)) return;   // changed again meanwhile: another sync follows
    const cu = LoopEngine.unit(), pu = LoopEngine.pendingUnit();
    if (engineKey(cu) === engineKey(u) || (pu && engineKey(pu) === engineKey(u))) return;
    if (cu.speed !== u.speed || cu.pitch !== u.pitch) LoopEngine.start(u, u.from);   // restart the loop
    else LoopEngine.swapAtSeam(u);                                                   // other A / B: at the next wrap
  });
}
// While the <audio> plays: keep the render of the loop (and of the speed-up's next step) ready for the first wrap.
function engineWarm() {
  if (!engOK()) return;
  LoopEngine.prepare(unitNow());
  const nx = speedUpPeek();
  if (nx != null) LoopEngine.prepare(unitNow(nx));
}
// While the engine plays (each tick): leave it when the setup no longer suits it, count wraps for the speed-up ramp,
// and have the ramp's next speed swapped in at the coming wrap.
function engineTick() {
  if (!engOK()) { engineLeave(); return; }
  for (let n = LoopEngine.seamsCrossed(); n > 0; n--) { speedUpStep(); engSwapKey = ''; introPass = true; }
  // A change that was missed (a seek dropped a pending swap, a refused restart): reconcile.
  if (!engTimer) {
    const cu = LoopEngine.unit(), pu = LoopEngine.pendingUnit(), want = engineKey(unitNow());
    if (cu && engineKey(cu) !== want && !(pu && engineKey(pu) === want)) engineSync();
  }
  const nx = speedUpPeek();
  if (nx == null || engSwapKey === String(nx)) return;
  engSwapKey = String(nx);
  const u = unitNow(nx);
  LoopEngine.prepare(u).then((ok) => { if (ok && eng && speedUpPeek() === nx) LoopEngine.swapAtSeam(u); });
}
// Play: start the engine at track position pos, if it applies and the loop is rendered (waits a little for a render
// that is running). The context is unlocked here, inside the user's gesture, for the later hand-off as well.
async function engineBegin(pos) {
  if (!LoopEngine.has()) return false;
  const unlocked = await LoopEngine.unlock();   // always, so the engine can take over later even if a setting now excludes it
  if (!engOK()) return false;
  const u = unitNow();
  if (!unlocked || !(pos >= u.from && pos < u.b)) return false;   // outside the loop: the <audio> plays to B, the engine takes over there
  if (!LoopEngine.ready(u)) await Promise.race([LoopEngine.prepare(u), new Promise((r) => setTimeout(r, 300))]);
  if (!LoopEngine.ready(u) || !engOK()) return false;
  LoopEngine.setVolume(audio.volume);
  if (!LoopEngine.start(u, pos)) return false;
  eng = true;
  engSwapKey = '';
  if (metroLink) toShell('stop');   // its clicks are in the loop now: the metronome app stays silent
  return true;
}
// At B, on the <audio>: if the loop is rendered, the engine takes over from the start of the next pass.
function engineHandoff() {
  if (eng || !engOK() || !LoopEngine.running()) return false;
  const u = unitNow();
  if (!LoopEngine.ready(u)) { LoopEngine.prepare(u); return false; }
  LoopEngine.setVolume(audio.volume);
  if (!LoopEngine.start(u, u.from)) return false;
  eng = true;
  engSwapKey = '';
  if (metroLink) toShell('stop');   // the first pass played with the metronome app; from here its clicks are in the loop
  audio.pause();
  mediaState();
  return true;
}
// Stop (or pause) the engine; its position goes to the <audio> unless Stop is about to put it on the start mark.
function engineStop(toMark = false) {
  if (!eng) return;
  const p = LoopEngine.stop();
  eng = false;
  if (p != null && !(toMark && startMark != null)) audio.currentTime = p;
}
// The engine no longer suits (loop off, pause set, seek outside the loop...): the <audio> goes on from t (default: where the engine was).
function engineLeave(t) {
  if (!eng) return;
  const p = LoopEngine.stop();
  eng = false;
  audio.currentTime = t ?? p ?? audio.currentTime;
  ppSync = true; ppRunning = false;
  if (playing) (state.transpose !== 0 ? ensurePitch() : Promise.resolve()).then(() => { if (playing && !eng) return audio.play(); }).then(() => {
    if (!(playing && !eng && metroLink)) return;   // the loop's clicks are gone: the metronome app plays again, on the grid
    if (beatGrid) metroOnGrid('play', playPos(), performance.timeOrigin + performance.now());
    else { toShell('play'); metroT0 = playPos(); }
  }).catch(() => stop());
}
function engineSeek(t) {
  const u = LoopEngine.unit();
  if (u && t >= u.from && t < u.b) LoopEngine.jump(t);
  else engineLeave(t);
}
document.addEventListener('visibilitychange', () => { if (eng && !document.hidden) LoopEngine.resume(); });

// The audio waits RESTART_LEAD_MS (paused, already on the new position, so its seek is done) and the metronome is
// told to restart from beat 1 at that same moment (epoch ms, see countInEnd), so both start together.
const RESTART_LEAD_MS = 120;
function restartTogether() {
  const at = performance.timeOrigin + performance.now() + RESTART_LEAD_MS;
  if (beatGrid) metroOnGrid('restart', audio.currentTime, at);   // on the tap-tempo grid
  else { toShell('restart', { at }); metroT0 = audio.currentTime; }
  loopWaitTimer = setTimeout(resume, RESTART_LEAD_MS);
}

// Beat grid (tap tempo) and the metronome: gridBeat(n) is the beat of the measures (index in one pass) that grid tick
// n shows (beat 1 on tick 0, the first beat after the last tap, as drawn); metroOnGrid() starts the metronome on
// the first tick at or after track position pos, which the audio reaches at epoch ms e, with that tick's beat.
function gridBeat(n) {
  const total = metroSettings().states.length;
  return ((n % total) + total) % total;
}
function metroOnGrid(action, pos, e, grid = beatGrid) {
  const { t0, step } = grid, n = Math.ceil((pos - t0) / step - 1e-6);
  toShell(action, { at: e + (t0 + n * step - pos) / (audio.playbackRate || 1) * 1000, beat: gridBeat(n) });
}

function tick() {
  if (eng) engineTick();
  else {
    if (hasLoop() && state.loop && !loopWaitTimer && audio.currentTime >= loopB) loopWrap();
    if (!eng) engineWarm();
  }
  sendLoopEnd();
  renderTime();
  renderLead();
}
// Linked metronome while looping: tell it when this pass reaches B (epoch ms), so it leaves out the last beat before
// B. Sent again only when the estimate moves by more than 10 ms (new pass, seek, speed change).
let sentLoopEnd = 0;
function sendLoopEnd() {
  if (playing && (loopWaitTimer || audio.paused)) return;   // waiting at A: keep the cut until the metronome restarts (which clears it)
  let at = 0;
  if (metroLink && playing && hasLoop() && state.loop) {
    const pos = playPos();
    if (pos < loopB) at = performance.timeOrigin + performance.now() + (loopB - pos) / (audio.playbackRate || 1) * 1000;
  }
  if (at ? Math.abs(at - sentLoopEnd) > 10 : sentLoopEnd) { sentLoopEnd = at; toShell('loopEnd', { at }); }
}

// ---------- Intro ----------
// With the A-B loop on, played before every pass (also the first one, on Play when the start mark is on A) and
// leading into A. With the loop off (or no A-B), played on every Play and leading into the position it starts from
// (the start mark; after Pause, the paused position).
// rewind = start introRewind seconds of track before that point; rewindMetronome = start before it by the length of the
// metronome's measures (real time x speed, so it lasts exactly those measures); metronome = wait there while the
// metronome app plays its measures once (asked through the shell; the player stays shown, with the count-in beats
// drawn on the waveform just before it). Below, "the anchor" is that point (introAnchor). While an intro plays,
// the play button turns hollow red and the intro button yellow (.leading).
const INTRO_MODES = ['rewind', 'metronome', 'rewindMetronome'];   // (an old saved 'off' is ignored: the toggle is off by default)
const introActive = () => state.introOn;
const looping = () => hasLoop() && state.loop;
// introAt: with the loop off, the anchor of the current play (kept if the start mark is then moved), else null.
// introLead: that play is still in its rewind, before introAt (ended by reaching it, or by a seek).
// introPass: looping, the current pass began with the intro (not one started by hand just before A).
let introAt = null, introLead = false, introPass = false;
const introAnchor = () => (looping() ? loopA : introAt ?? startMark ?? audio.currentTime);
function introPlaying() {
  if (!playing) return false;
  if (countInShown() || silenceUntil) return true;
  if (loopWaitTimer || !introActive() || state.introMode === 'metronome') return false;
  const pos = curTime();
  if (looping()) return introPass && pos < loopA && pos >= introFrom() - 0.05;
  if (introLead && pos >= introAt - 0.01) introLead = false;
  return introLead;
}
// Real seconds until the intro ends: the count-in's last beat, or the playhead reaching the anchor.
function introLeft() {
  if (silenceUntil) return (silenceUntil - performance.now()) / 1000;
  if (!countInShown()) return (introAnchor() - playPos()) / (audio.playbackRate || 1);
  const end = countIn === 1 ? countInStart + metronomeMeasuresSec() * 1000 : countInShowUntil;   // 1: estimated
  return (end - performance.timeOrigin - performance.now()) / 1000;
}
function renderLead() {
  const on = introPlaying();
  if (on) $('leadLeft').textContent = Math.max(0, introLeft()).toFixed(1);   // s.0
  const btn = $('loopIntro');
  if (btn.classList.contains('leading') && !on) btn.classList.add('flashed');   // it fades on the first intro of a Play only
  el.play.classList.toggle('leading', on);
  btn.classList.toggle('leading', on);
}
// Real duration of one pass of the metronome's measures, from its saved settings (same origin).
// The metronome's saved settings (same origin): beat length in s and active beats per measure. Cached, refreshed
// by the storage event when the metronome saves (tempo, tap, measures).
let metroCfg = null;
function metroSettings() {
  if (metroCfg) return metroCfg;
  let bpm = 120, mult = 1, lens = [4], states = ['accent', 'normal', 'normal', 'normal'];
  try {
    const s = JSON.parse(localStorage.getItem('metronome:v2'));
    if (Number.isFinite(s?.bpm) && s.bpm > 0) bpm = s.bpm;
    if (Number.isFinite(s?.mult) && s.mult > 0) mult = s.mult;
    if (Array.isArray(s?.measures) && s.measures.length) {
      const n = s.measures[0]?.length || 4;
      lens = s.measures.map((_, i) => (Number.isInteger(s.lens?.[i]) ? Math.min(n, Math.max(1, s.lens[i])) : n));
      states = s.measures.flatMap((m, i) => Array.from({ length: lens[i] }, (_, k) => (['silent', 'normal', 'accent'].includes(m?.[k]) ? m[k] : 'normal')));
    }
  } catch {}
  // states: every beat of one pass of the measures (silent / normal / accent), in order
  return (metroCfg = { beat: 60 / (bpm * mult), lens, states });
}
// The metronome's sound settings (same origin), cached like metroCfg.
let metroSnd = null;
function metroSound() {
  if (metroSnd) return metroSnd;
  const snd = { mode: 'click', normalMidi: 50, accentMidi: 38, noteLen: 1 / 3, timbre: 'brass', perc: 'bass-snare' };
  try {
    const s = JSON.parse(localStorage.getItem('metronome:v2'));
    const mode = s?.mode === 'drum' ? 'percussion' : s?.mode;
    if (['click', 'instrument', 'percussion', 'mute'].includes(mode)) snd.mode = mode;
    for (const k of ['normalMidi', 'accentMidi']) if (Number.isFinite(s?.[k])) snd[k] = s[k];
    if (Number.isFinite(s?.noteLen) && s.noteLen > 0) snd.noteLen = s.noteLen;
    if (['string', 'brass'].includes(s?.timbre)) snd.timbre = s.timbre;
    const perc = s?.perc === 'darabouka' ? 'darabuka' : s?.perc;
    if (['machine', 'bass-snare', 'darabuka', 'tapan', 'pier'].includes(perc)) snd.perc = perc;
  } catch {}
  return (metroSnd = snd);
}
window.addEventListener('storage', (e) => {
  if (e.key !== 'metronome:v2' && e.key !== null) return;
  metroCfg = null;
  metroSnd = null;
  engineSync();   // its tempo, measures or sound changed: the clicks in the loop are rendered again
  if (Math.abs(60 / metroSettings().beat - sentBpm) > 2.01) trackBeat = 0;   // tempo changed elsewhere, not by a speed change (2: its rounding to whole bpm, x4 multiplier)
  drawWave();
  renderMetroBpm();
});
// The metronome tempo (bpm x multiplier) above the icon of the metronome link button.
function renderMetroBpm() { el.metroBpm.textContent = Math.round(60 / metroSettings().beat); }
// Playback speed and the metronome: a speed change scales the metronome tempo by the same factor, so a beat keeps
// the same length in track seconds (beat grid, count-in ticks, Rewind-by-metronome length). The reference is that
// length: the beat grid's step if any, else trackBeat, taken from the metronome tempo when the speed first changes
// (so repeated changes, e.g. dragging the slider, don't add up the metronome's rounding to whole bpm); it is
// forgotten when the metronome tempo is changed elsewhere. Once the speed settles, a linked metronome that is
// playing restarts in time with the track: on the beat grid, or else on the beats counted from metroT0, the track
// position where it last started on beat 1 (play start, loop pass start, A after a count-in), so the beats keep
// their place in the track.
let trackBeat = 0, sentBpm = 0, speedSyncTimer = 0, metroT0 = 0;
function speedTempo(oldRate, rate) {
  if (!EMBEDDED || !(oldRate > 0) || oldRate === rate) return;
  if (!trackBeat) trackBeat = metroSettings().beat * oldRate;
  sentBpm = 60 * rate / (beatGrid ? beatGrid.step : trackBeat);
  toShell('tempo', { bpm: sentBpm, keepMult: true });
  metroCfg = { ...metroSettings(), beat: 60 / sentBpm };   // until the metronome saves (storage event)
  renderMetroBpm();
  drawWave();
  clearTimeout(speedSyncTimer);
  speedSyncTimer = setTimeout(speedResync, 200);
}
function speedResync() {
  speedSyncTimer = 0;
  if (!metroLink || !playing || tapMuted || countIn || loopWaitTimer || audio.paused) return;
  const at = performance.timeOrigin + performance.now() + RESTART_LEAD_MS;
  metroOnGrid('restart', playPos() + RESTART_LEAD_MS / 1000 * audio.playbackRate, at, beatGrid ?? { t0: metroT0, step: 60 / sentBpm * audio.playbackRate });
}
function metronomeMeasuresSec() {
  const { beat, lens } = metroSettings();
  return lens.reduce((a, b) => a + b, 0) * beat;
}
// Metronome intro: where the count-in's pass of the measures ends on the track (beat 1 that follows it), its beat and
// whole length, in track seconds. Without a fixed first beat: on the anchor (A below), at the metronome tempo (x speed). With one: on the
// grid's beat 1 of a pass of the measures closest to A, on the grid's beats; the audio then starts from A so as to be
// there when the metronome is (countInEnd): during the count-in if that beat 1 is after A, after it if before.
function countInSpan() {
  const total = metroSettings().states.length;
  if (beatGrid?.fixed) {
    const { t0, step } = beatGrid, len = total * step;
    return { end: t0 + Math.round((introAnchor() - t0) / len) * len, step, len };
  }
  const step = metroSettings().beat * (audio.playbackRate || 1);
  return { end: introAnchor(), step, len: total * step };
}
// The count-in ticks show while it plays, until its end even if the audio has started before (countInShowUntil, epoch ms).
let countInShowUntil = 0;
const countInShown = () => countIn || performance.timeOrigin + performance.now() < countInShowUntil;
// Where playback (a pass of the loop) starts.
function introFrom(rate = audio.playbackRate) {
  const a = introAnchor();
  if (!introActive()) return a;
  if (state.introMode === 'rewind') return Math.max(0, a - state.introRewind);
  if (state.introMode === 'rewindMetronome') return Math.max(0, a - metronomeMeasuresSec() * rate);
  return a;
}
// The intro on the track, for drawWave(): [start, end] in seconds (Metronome intro: the count-in measures). Null with
// the intro off, with nothing before the anchor to show, or while the anchor still follows the playhead.
function introRegion() {
  if (!introActive() || !(looping() || introAt != null || startMark != null || !playing)) return null;
  const ci = state.introMode === 'metronome' ? countInSpan() : null;
  const from = ci ? Math.max(0, ci.end - ci.len) : introFrom(), to = ci ? ci.end : introAnchor();
  return from < to - 0.01 ? [from, to] : null;
}
// A Rewind intro on an anchor at 0:00 has no track to rewind into: the same time is waited in silence instead (audio
// paused on 0:00, so not through the loop engine). Real seconds, 0 when not needed. silenceUntil: its end while waiting
// (performance.now() ms), else 0.
let silenceUntil = 0;
const introSilence = () => (introActive() && state.introMode === 'rewind' && introAnchor() < 0.05 ? state.introRewind / (audio.playbackRate || 1) : 0);
// The wait, then the audio; a linked metronome is quiet meanwhile and starts with it.
function beginSilence() {
  const linked = metroLink && !tapMuted && EMBEDDED, ms = introSilence() * 1000;
  if (linked) toShell('stop');
  silenceUntil = performance.now() + ms;
  loopWaitTimer = setTimeout(() => {
    silenceUntil = 0;
    if (linked && metroLink) restartTogether(); else resume();
  }, ms);
}
// Count-in: 0 = none, 1 = asked (fallback timer running), 2 = the metronome answered (timer until its last beat ends).
// With the metronome link on, the metronome is not stopped after the count-in (keep): it plays on until the player
// stops (metroOwned). With the link off it plays the count-in only and stops when the track starts.
// countInStart: epoch ms of the count-in's first beat (estimated when asked, exact once the metronome answers);
// drawWave() shows the count-in beats on the waveform just before A (see drawCountIn).
let countIn = 0, metroOwned = false, countInStart = 0;
const toShell = (action, extra) => {
  if (eng && metroLink && (action === 'play' || action === 'restart' || action === 'loopEnd')) return;   // its clicks are rendered into the loop (clickCfg)
  if (EMBEDDED) parent.postMessage({ type: 'intro', app: 'player', action, ...extra }, '*'); };
function beginCountIn() {
  countIn = 1;
  countInStart = performance.timeOrigin + performance.now();
  metroOwned = true;
  toShell('countin', { keep: metroLink && !beatGrid?.fixed });   // fixed first beat: it restarts on the grid after (resume)
  const anchor = introAnchor();
  metroT0 = anchor;   // kept on after the count-in: beat 1 again on A
  // Linked: the metronome plays on from the count-in, so the beat grid becomes the count-in's: beat 1 on A, at the
  // metronome tempo (its ticks before A are then exactly the count-in ticks, drawn only once, see drawWave).
  if (metroLink && audio.duration && !beatGrid?.fixed) beatGrid = { t0: anchor, step: metroSettings().beat * (audio.playbackRate || 1) };
  loopWaitTimer = setTimeout(resume, EMBEDDED ? 1000 : 0);   // standalone page, or no answer: just play
}
function countInEnd(at) {   // at: epoch ms (performance.timeOrigin based, comparable across frames)
  if (countIn !== 1) return;
  countIn = 2;
  countInStart = at - metronomeMeasuresSec() * 1000;
  clearTimeout(loopWaitTimer);
  const nowE = performance.timeOrigin + performance.now(), ci = countInSpan();
  countInShowUntil = at;
  // The audio is at the count-in's end position (A, or the grid's beat 1 closest to A) when the count-in ends.
  const audioAt = at + (introAnchor() - ci.end) / (audio.playbackRate || 1) * 1000;
  if (metroLink && beatGrid?.fixed) {
    // Fixed first beat: the metronome goes on on the grid, not from the count-in. Told a little before the count-in
    // ends (lead: under the last count-in beat, so it is not cut), to start at its end on the grid's beat 1 there.
    const lead = Math.min(RESTART_LEAD_MS, metroSettings().beat * 500);
    handTimer = setTimeout(() => {
      handTimer = 0;
      metroOwned = false;   // from now on it runs for the link
      metroOnGrid('restart', ci.end, at);
    }, Math.max(0, at - nowE - lead));
  }
  loopWaitTimer = setTimeout(resume, Math.max(0, audioAt - nowE));
}
let handTimer = 0;   // the count-in hands the metronome over to the grid (countInEnd)
function countInCancel() {   // the player stops: stop the metronome it started for the intro (and the linked one)
  if (countIn || metroOwned) toShell('cancel');
  if (metroLink) toShell('stop');   // also after a cancel: the metronome may already run for the link (handed over from the count-in, see countInEnd)
  countIn = 0;
  metroOwned = false;
}

// Metronome link (transport button left of rewind; only inside the app shell): when on, the player's start / stop
// also start / stop the metronome. Not saved. Stopped, a click toggles it.
// While the player plays, clicks are taps: the metronome is silenced at the first one, and each tap shows the button
// on and fades it back to off over LINK_TAP_MS (.tapping, restarted by every tap). From the third tap (TAP_MIN) the
// average of the last intervals sets the metronome tempo (like its own Tap: multiplier reset to 1); every tap (the
// first one too) swings the needle of the icon to the other side. LINK_TAP_MS after the last tap: a single click
// toggles the link (off -> on and the metronome starts at its current tempo; on -> off, the metronome stays off);
// two clicks change nothing (the link and the metronome go back to how they were); TAP_MIN taps or more turn it on
// and start the metronome at the new tempo, in time with the taps: its first beat falls k beats after the last tap,
// k the smallest whole number of beats longer than LINK_TAP_MS.
const LINK_TAP_MS = 1000, LINK_TAP_MAX = 9, TAP_MIN = 3;   // 9 taps = 8 intervals, as in the metronome; a tempo needs 3 taps
let metroLink = false, linkTaps = [], tapCount = 0, linkTapTimer = 0, tapMuted = false, tapBpm = 0, linkBefore = false;
const EMBEDDED_PAGE = window.parent !== window;
el.metroLink.hidden = !EMBEDDED_PAGE;
function setLink(on) {
  // Switched on with the Metronome intro: a new grid from the metronome, beat 1 on the anchor (where the count-in
  // leads to), replacing any other.
  if (on && !metroLink && introActive() && state.introMode === 'metronome' && loaded && audio.duration && !beatGrid?.fixed) beatGrid = { t0: introAnchor(), step: metroSettings().beat * (audio.playbackRate || 1) };
  metroLink = on;
  if (on) ensureGrid();
  el.metroLink.setAttribute('aria-pressed', on);
  drawWave();   // the beat ticks follow it
}
// No beat grid yet when the link is on (switched on, or a track played with it on): make one from the metronome's
// current tempo (bpm x multiplier) and measures, beat 1 on the playback start position (the start mark). Saved
// with the track like a tapped one; taps replace it.
function ensureGrid() {
  const d = audio.duration || 0;
  if (beatGrid || !loaded || !d) return;
  beatGrid = { t0: startMark ?? audio.currentTime, step: metroSettings().beat * (audio.playbackRate || 1) };
}
function endTaps() {
  clearTimeout(linkTapTimer);
  el.metroLink.classList.remove('swing', 'tapping');
  if (tapMuted) {
    const tapped = tapCount >= TAP_MIN;
    setLink(tapped || (tapCount === 1 ? !linkBefore : linkBefore));   // 1 click: toggle; 2: as before
    if (metroLink && playing && !tapped) {   // start it now, at its current tempo, on the grid if any
      if (beatGrid) metroOnGrid('play', playPos(), performance.timeOrigin + performance.now());
      else { toShell('play'); metroT0 = playPos(); }
    }
    else if (metroLink && playing) {
      const beatMs = 60000 / tapBpm, k = Math.floor(LINK_TAP_MS / beatMs) + 1;
      const at = performance.timeOrigin + linkTaps.at(-1) + k * beatMs;   // epoch ms, see countInEnd
      // Beat grid on the waveform: tick 0 (beat 1) is the first beat after the last tap, then one beat (in track
      // seconds, so at the current speed) apart, over the whole track. The metronome starts k beats after the last
      // tap, so on tick k - 1, with that tick's beat.
      const r = audio.playbackRate || 1, nowE = performance.timeOrigin + performance.now();
      if (beatGrid?.fixed) {   // fixed first beat: the taps give the tempo only
        beatGrid.step = beatMs / 1000 * r;
        metroOnGrid('play', playPos(), nowE);
      } else {
        beatGrid = { t0: playPos() + (performance.timeOrigin + linkTaps.at(-1) + beatMs - nowE) / 1000 * r, step: beatMs / 1000 * r };
        toShell('play', { at, beat: gridBeat(k - 1) });
      }
      drawWave();
    }
  }
  linkTaps = [];
  tapCount = 0;
  tapMuted = false;
}
el.metroLink.addEventListener('click', () => {
  const now = performance.now();
  if (!playing) { endTaps(); setLink(!metroLink); return; }
  if (!tapMuted) {   // first tap of a series: silence the metronome
    linkBefore = metroLink;
    if (metroOwned) { toShell('cancel'); metroOwned = false; }   // quietly (no "interrupted"); from now on it runs for the link
    else toShell('stop');
    tapMuted = true;
  }
  tapCount++;
  linkTaps.push(now);
  if (linkTaps.length > LINK_TAP_MAX) linkTaps.shift();
  if (linkTaps.length >= TAP_MIN) {
    tapBpm = Math.min(300, Math.max(20, Math.round(60000 / ((linkTaps.at(-1) - linkTaps[0]) / (linkTaps.length - 1)))));   // as the metronome rounds and clamps it
    toShell('tempo', { bpm: tapBpm });
  }
  el.metroLink.classList.toggle('swing');   // every tap, the first one too, swings the needle
  el.metroLink.classList.remove('tapping'); void el.metroLink.offsetWidth; el.metroLink.classList.add('tapping');   // restart the fade
  clearTimeout(linkTapTimer);
  linkTapTimer = setTimeout(endTaps, LINK_TAP_MS);
});

let starting = false;
async function start() {
  if (!loaded || playing || starting) return;
  starting = true;
  try { await startNow(); } finally { starting = false; }
}
async function startNow() {
  speedUpBegin();   // first, so the intro and the metronome use the ramp's start speed
  prepareLoop();
  // Looping, starting on A with an intro: begin the first pass like the others (before A, or after a count-in).
  // Loop off: every Play has the intro. The start mark stays where it is.
  const loop = looping();
  if (!loop && introActive()) startMark ??= audio.currentTime;
  introAt = loop ? null : startMark;
  const intro = introActive() && (!loop || (startMark != null && Math.abs(startMark - loopA) < 0.01));
  const countFirst = intro && state.introMode === 'metronome';
  const from = intro ? introFrom() : startMark;
  introLead = !loop && intro && from < introAt - 0.01;
  introPass = loop && intro;
  const silent = intro && introSilence() > 0;
  $('loopIntro').classList.remove('flashed');
  if (metroLink) ensureGrid();   // before the engine renders the loop: its clicks follow the grid
  const viaEngine = await engineBegin(from ?? audio.currentTime);   // the gapless loop engine plays it (the <audio> stays paused)
  // Only seek when needed: assigning currentTime, even to the same value, flushes the media pipeline and delays the start.
  if (viaEngine) { if (from == null) startMark = audio.currentTime; }
  else if (from != null) { if (Math.abs(audio.currentTime - from) > 0.01) audio.currentTime = from; }
  else startMark = audio.currentTime;
  try {
    if (!viaEngine) {
      if (state.transpose !== 0) await ensurePitch();
      if (!countFirst && !silent) await audio.play();
    }
  } catch (err) {
    engineStop();
    speedUpEnd();   // did not start: no ramp
    if (err.name === 'NotAllowedError') blocked();
    return;
  }
  ppCT = audio.currentTime; ppRunning = false;   // wait for the audio to really move before extrapolating
  playing = true;
  timer = setInterval(tick, 40);
  if (metroLink) ensureGrid();
  if (countFirst) beginCountIn();
  else if (silent) beginSilence();
  else if (metroLink) {   // linked: on the beat grid if any (the audio is playing from playPos() now)
    if (beatGrid) metroOnGrid('play', playPos(), performance.timeOrigin + performance.now());
    else { toShell('play'); metroT0 = playPos(); }
  }
  if (countFirst || silent) startFrames();   // the count-in beats are animated while the audio waits
  else startFramesWhenRunning();
  acquireWake();
  renderPlay();
  report();
}

// pause = true: stay where the audio is and make that position the new start, instead of going back to the old one.
function stop(pause = false) {
  if (recording) { stopRec(); return; }
  if (!playing) return;
  // Paused in the rewind of a loop-off intro: the start mark stays, or each Pause / Play would creep backwards.
  const inLead = introLead && curTime() < introAt;
  loopWaitCancel();
  engineStop(!pause);   // the engine's position goes to the <audio>, which then stops / pauses like always
  if (!pause) speedUpEnd();   // Stop (not Pause): the speed goes back to what it was before the ramp
  audio.pause();
  if (pause && inLead) audio.currentTime = startMark = introAt;
  else if (pause) startMark = audio.currentTime;
  else if (startMark != null) audio.currentTime = startMark;   // back to where playback started
  if (!pause && !(hasLoop() && state.loop)) viewToMark();   // pause, and loop mode: the view stays as it is
  playing = false;
  introAt = null; introLead = false;
  clearInterval(timer);
  stopFrames();
  releaseWake();
  renderPlay();
  renderTime();
  report();
}

const toggle = () => (recording ? stopRec() : playing ? stop() : start());

// The start mark is where play begins and where it returns on stop / end of track. Waveform clicks set
// it; while stopped, any other seek (skip buttons, arrows) moves it too.
function seekTo(t, mark = false) {
  if (!loaded) return;
  t = Math.min(Math.max(0, t), audio.duration || 0);
  if (eng) engineSeek(t); else audio.currentTime = t;
  introLead = introPass = false;
  if (mark || !playing) startMark = t;
  if (mark) markLoop = loopKey();   // chosen with this loop: the next first play of it keeps the mark (prepareLoop)
  renderTime();
}

function releaseWake() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
async function acquireWake() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (playing && document.visibilityState === 'visible' && !wakeLock) acquireWake();
});

audio.addEventListener('ended', () => {
  loopWaitCancel();
  speedUpEnd();   // the end of the track stops playback like Stop
  if (startMark != null) audio.currentTime = startMark;
  viewToMark();
  playing = false;
  introAt = null; introLead = false;
  clearInterval(timer);
  stopFrames();
  releaseWake();
  renderPlay();
  renderTime();
  report();
});
audio.addEventListener('seeked', renderTime);
audio.addEventListener('error', () => {
  if (!url) return;
  loaded = false;
  playing = false;
  clearInterval(timer);
  el.name.classList.remove('loaded', 'placeholder');
  el.name.textContent = t('cantPlay', { name: trackName });
  renderPlay();
  renderEnabled();
  report();
});

// ---------- Recording a take (microphone) ----------
// Record while the track plays (if any). The finished recording replaces the loaded track, so it gets
// the waveform, speed and A-B loop like any file; it can also be downloaded.
const REC_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
let recording = false, recorder = null, recStream = null, recChunks = [], recStartedAt = 0, recTimer = 0;

function recMessage(text, warn = false) {
  el.recMsg.textContent = text;
  el.recMsg.classList.toggle('warn', warn);
}

// Explain a failed getUserMedia. A blocked permission can't be re-prompted by the page: the user
// has to change the site setting, so say how.
async function micErrorText(err) {
  if (err.name === 'NotFoundError') return t('micNotFound');
  if (err.name === 'NotReadableError') return t('micInUse');
  if (err.name !== 'NotAllowedError' && err.name !== 'SecurityError') return t('micError', { name: err.name });
  if (!window.isSecureContext) return t('micInsecure');
  let state = '';
  try { state = (await navigator.permissions.query({ name: 'microphone' })).state; } catch {}   // not supported everywhere (Safari)
  if (state === 'prompt') return t('micNotGranted');
  const ua = navigator.userAgent;
  const where = /iPhone|iPad/.test(ua) ? 'micWhereIos'
    : /Firefox/.test(ua) ? 'micWhereFirefox'
    : /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua) ? 'micWhereSafari'
    : 'micWhereOther';
  return t('micBlocked', { where: t(where) });
}
const HINT = el.recMsg.textContent;

// Live input level: AnalyserNode on the mic stream, drawn as a bar (dB scale) with a peak hold.
let meterCtx = null, meterRaf = 0, peakHold = 0, peakAt = 0;
const METER_FLOOR_DB = -60;

function meterStart(stream) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    meterCtx = new Ctx();
    meterCtx.resume?.();
    const an = meterCtx.createAnalyser();
    an.fftSize = 1024;
    meterCtx.createMediaStreamSource(stream).connect(an);   // not connected to the output: no feedback
    const buf = new Float32Array(an.fftSize);
    peakHold = 0;
    const frame = (now) => {
      an.getFloatTimeDomainData(buf);
      let peak = 0, sum = 0;
      for (const v of buf) { const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; }
      const rms = Math.sqrt(sum / buf.length);
      const lvl = (x) => Math.min(1, Math.max(0, (20 * Math.log10(x || 1e-6) - METER_FLOOR_DB) / -METER_FLOOR_DB));
      const level = lvl(rms * 1.4);          // RMS, nudged up so normal playing sits mid-bar
      const pk = lvl(peak);
      if (pk >= peakHold || now - peakAt > 1200) { peakHold = pk; peakAt = now; }
      el.meterFill.style.width = `${level * 100}%`;
      el.meterFill.classList.toggle('hot', pk > 0.85);
      el.meterFill.classList.toggle('clip', peak >= 0.99);
      el.meterPeak.style.left = `calc(${peakHold * 100}% - 2px)`;
      el.meter.setAttribute('aria-valuenow', Math.round(level * 100));
      meterRaf = requestAnimationFrame(frame);
    };
    meterRaf = requestAnimationFrame(frame);
  } catch {
    // no meter, recording still works
  }
}

function meterStop() {
  cancelAnimationFrame(meterRaf);
  meterCtx?.close().catch(() => {});
  meterCtx = null;
  el.meterFill.style.width = '0';
  el.meterFill.classList.remove('hot', 'clip');
  el.meterPeak.style.left = '0';
}

// Recording starts from a clean slate: drop the loaded track (stopped, waveform and markers cleared).
const PLACEHOLDER = el.name.textContent;
function unloadTrack() {
  persistTrack();
  trackKey = null; trackSynced = false; lastSnap = '';
  if (playing) stop();
  if (url) URL.revokeObjectURL(url);
  url = null;
  audio.removeAttribute('src');
  audio.load();
  loaded = false;
  loadToken++;            // ignore a waveform still being decoded
  setWaveLoading(false);
  peaks = null;
  LoopEngine.clear();
  loopA = loopB = null;
  clearMarkers();
  startMark = null;
  undoStack = [];
  trackName = '';
  takeUnsaved = false;
  viewStart = 0; viewSpan = 1;
  el.zoomReset.hidden = true;
  curFile = null;
  el.name.classList.remove('loaded');
  el.name.classList.add('placeholder');
  el.name.textContent = PLACEHOLDER;
  renderEnabled();
  renderTime();
  report();
}

async function startRec() {
  if (recording || !canRecord) return;
  if (!(await okToReplace())) return;
  try {
    // Raw input: echo cancellation / noise suppression would mangle music.
    recStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (err) {
    recMessage(await micErrorText(err), true);
    return;
  }
  unloadTrack();   // the previous track is wiped, not played along
  const type = REC_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
  recorder = new MediaRecorder(recStream, type ? { mimeType: type } : undefined);
  recChunks = [];
  recorder.addEventListener('dataavailable', (e) => { if (e.data.size) recChunks.push(e.data); });
  recorder.addEventListener('stop', finishRec);
  recorder.start();
  meterStart(recStream);
  recStartedAt = performance.now();
  recording = true;
  recTimer = setInterval(renderRec, 250);
  recMessage(HINT);
  renderRec();
  el.recDialog.showModal();
  el.recStop.focus();
  report();
}

function stopRec() {
  if (!recording) return;
  recording = false;
  clearInterval(recTimer);
  recorder.stop();
  meterStop();
  if (el.recDialog.open) el.recDialog.close();
  stop();
  renderRec();
  report();
}

function finishRec() {
  recStream.getTracks().forEach((t) => t.stop());
  recStream = null;
  const mime = recorder.mimeType || 'audio/webm';
  const blob = new Blob(recChunks, { type: mime });
  recChunks = [];
  if (!blob.size) return;
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  // Replace the loaded track with the recording.
  openFile(new File([blob], `${t('take')} ${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.${ext}`, { type: mime }), true);
}

function renderRec() {
  el.rec.setAttribute('aria-pressed', recording);
  el.rec.setAttribute('aria-label', t(recording ? 'stopRecording' : 'recordTake'));
  const time = fmt((performance.now() - recStartedAt) / 1000);
  el.recLabel.textContent = recording ? time : t('rec');
  el.recTime.textContent = recording ? time : '0:00';
}

el.rec.addEventListener('click', () => (recording ? stopRec() : startRec()));
el.recStop.addEventListener('click', stopRec);
el.recDialog.addEventListener('close', stopRec);   // Esc also ends the recording (it is kept)
if (!canRecord) { el.rec.disabled = true; recMessage(t('recUnsupported')); }

// ---------- Unsaved recording guard ----------
// A recording only lives in memory: ask before something replaces it (until it has been downloaded).
let takeUnsaved = false;

function okToReplace() {
  if (!takeUnsaved) return Promise.resolve(true);
  return confirmBox('confirmReplace', 'replace');
}
// The confirm dialog: its question and OK button are set from i18n keys (re-translated on a language switch while open).
// Resolves true on OK, false on Cancel / Esc.
function confirmBox(textKey, okKey) {
  return new Promise((resolve) => {
    const d = el.confirmDialog;
    $('confirmText').dataset.i18n = textKey;
    el.confirmOk.dataset.i18n = okKey;
    I18N.apply(d);
    const done = (v) => { d.close(); resolve(v); };
    el.confirmOk.onclick = () => done(true);
    el.confirmCancel.onclick = () => done(false);
    d.oncancel = () => resolve(false);   // Esc
    d.showModal();
    el.confirmCancel.focus();
  });
}

// ---------- Files ----------
function openFile(file, isTake = false, restored = false) {
  if (!file) return;
  el.name.classList.remove('placeholder');
  // Video containers are accepted too: <audio> plays their audio track (most systems report .mp4 as video/mp4).
  // A file that passes but can't be decoded is caught by the audio 'error' listener (cantPlay).
  if (!(/^(audio\/|video\/(mp4|quicktime|webm)$)/.test(file.type)
        || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm|mp4|m4v|mov)$/i.test(file.name))) {
    el.name.classList.remove('loaded');
    el.name.textContent = t('notAudio', { name: file.name });
    return;
  }
  persistTrack();   // the track being replaced
  trackKey = null; trackSynced = false; lastSnap = '';
  if (playing) stop();
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(file);
  trackName = file.name.replace(/\.[^.]+$/, '');
  loopA = loopB = null;
  clearMarkers();
  startMark = null;
  undoStack = [];
  loaded = false;
  peaks = null;
  LoopEngine.clear();
  rawPeak = 0;
  curFile = file;
  renderEnabled();
  viewStart = 0; viewSpan = 1;
  el.zoomReset.hidden = true;
  computePeaks(file, ++loadToken);
  const token = loadToken;
  if (!restored) keepAudio(file, isTake);   // replaces the previous file / take in the one storage slot
  fingerprint(file).then((k) => { if (token === loadToken) { trackKey = k; syncTrack(); report(); } }).catch(() => {});
  el.name.classList.add('loaded');
  el.name.textContent = trackName;
  takeUnsaved = isTake;
  audio.src = url;
  renderSpeed();   // a new src resets the rate unless defaultPlaybackRate is set; set both anyway
  renderLoop();
  renderTime();
  report();
}

function ready() {
  loaded = true;
  if (startMark == null) startMark = 0;
  renderEnabled();
  renderTime();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: trackName, artist: 'One Practice Room' });
  }
  report();
  syncTrack();
}
audio.addEventListener('loadedmetadata', () => {
  if (isFinite(audio.duration)) return ready();
  // MediaRecorder webm has no duration header (Chrome): seeking far past the end makes the browser compute it.
  audio.currentTime = 1e101;
});
audio.addEventListener('durationchange', () => {
  if (!loaded && isFinite(audio.duration) && audio.readyState >= 1) {
    audio.currentTime = 0;
    ready();
  }
});

async function openChecked(file) {
  if (!file || !(await okToReplace())) return;
  if (/\.1pr$/i.test(file.name)) openPrf(file);
  else openFile(file);
}
el.file.addEventListener('change', () => { openChecked(el.file.files[0]); el.file.value = ''; });

// ---------- Download / .1pr ----------
// The Download button (shown whenever a track is loaded) asks for the format: the audio alone, or a One Practice Room file
// (.1pr) to share the track with its practice data. .1pr layout: "PRF1" · header length (uint32 LE) · UTF-8 JSON header
// { v, name, type, track: trackSnapshot() } · the audio bytes. Opening a .1pr writes its data into the per-file memory
// under the audio's fingerprint, then opens the audio: syncTrack restores (and validates) it like for any known file.
const PRF_MAGIC = 'PRF1';
const PRF_KEYS = ['markers', 'seq', 'a', 'b', 'start', 'grid', 'metro'];
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function packPrf(file) {
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, name: file.name, type: file.type, track: trackSnapshot() }));
  const head = new Uint8Array(8);
  head.set(new TextEncoder().encode(PRF_MAGIC));
  new DataView(head.buffer).setUint32(4, json.length, true);
  return new Blob([head, json, file], { type: 'application/octet-stream' });
}
async function unpackPrf(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    if (head.length < 8 || new TextDecoder().decode(head.subarray(0, 4)) !== PRF_MAGIC) return null;
    const len = new DataView(head.buffer).getUint32(4, true);
    if (8 + len > file.size) return null;
    const h = JSON.parse(await file.slice(8, 8 + len).text());
    if (!h || typeof h.name !== 'string') return null;
    const audio = new File([file.slice(8 + len)], h.name, { type: typeof h.type === 'string' ? h.type : '' });
    const track = {};
    if (h.track && typeof h.track === 'object') for (const k of PRF_KEYS) if (k in h.track) track[k] = h.track[k];
    return { audio, track };
  } catch { return null; }
}
async function openPrf(file) {
  const p = await unpackPrf(file);
  if (!p) {
    el.name.classList.remove('placeholder', 'loaded');
    el.name.textContent = t('badPrf', { name: file.name });
    return;
  }
  try {
    const k = await fingerprint(p.audio);
    persistTrack();   // the current track first: it could be this same audio, and must not overwrite the imported data
    const files = readFiles();
    files[k] = { ...p.track, name: p.audio.name.replace(/\.[^.]+$/, ''), used: Date.now() };
    writeFiles(files);
  } catch {}
  openFile(p.audio);
}
function openDownloadDialog() {
  if (!curFile) return;
  el.dlDialog.querySelector('input[name="dlFormat"][value="audio"]').checked = true;
  el.dlAudioHint.textContent = curFile.name;
  shareable = { audio: canShareFile(curFile.name, curFile.type), prf: canShareFile('track.1pr', 'application/octet-stream') };
  el.dlShare.hidden = !shareable.audio && !shareable.prf;
  syncShare();
  el.dlDialog.showModal();
  el.dlOk.focus();
}
el.takeDownload.addEventListener('click', openDownloadDialog);
// Share (left of Download): the device's share sheet with the chosen format. Browsers only share some file types (audio,
// video, images, PDF, text: Chrome checks the extension), so each format is checked on an empty file of its name and type.
// Neither shareable: Share is hidden. Only the audio (usual for .1pr): Share is disabled while .1pr is selected, and a hint
// says to download it and send it as an attachment.
let shareable = { audio: false, prf: false };
function canShareFile(name, type) {
  try { return !!navigator.canShare?.({ files: [new File([], name, { type: type || 'application/octet-stream' })] }); } catch { return false; }
}
function syncShare() {
  const prf = el.dlDialog.querySelector('input[name="dlFormat"]:checked')?.value === 'prf';
  el.dlShare.disabled = !shareable[prf ? 'prf' : 'audio'];
  el.dlPrfNoShare.hidden = !(prf && !shareable.prf && shareable.audio);
}
for (const r of el.dlDialog.querySelectorAll('input[name="dlFormat"]')) r.addEventListener('change', syncShare);
el.dlShare.addEventListener('click', async () => {
  if (!curFile) return;
  const prf = el.dlDialog.querySelector('input[name="dlFormat"]:checked')?.value === 'prf';
  const file = prf
    ? new File([packPrf(curFile)], `${trackName || 'track'}.1pr`, { type: 'application/octet-stream' })
    : new File([curFile], curFile.name, { type: curFile.type || 'application/octet-stream' });
  if (!navigator.canShare?.({ files: [file] })) return;
  el.dlDialog.close();
  try {
    await navigator.share({ files: [file], title: file.name });
    takeUnsaved = false;   // both formats contain the audio
  } catch { /* cancelled */ }
});
el.dlOk.addEventListener('click', () => {
  const prf = el.dlDialog.querySelector('input[name="dlFormat"]:checked')?.value === 'prf';
  el.dlDialog.close();
  if (!curFile) return;
  if (prf) saveBlob(packPrf(curFile), `${trackName || 'track'}.1pr`);
  else saveBlob(curFile, curFile.name);
  takeUnsaved = false;   // both formats contain the audio
});
el.dlCancel.addEventListener('click', () => el.dlDialog.close());
el.dlDialog.addEventListener('click', (e) => { if (e.target === el.dlDialog) el.dlDialog.close(); });   // backdrop click
for (const ev of ['dragenter', 'dragover']) {
  window.addEventListener(ev, (e) => { e.preventDefault(); el.app.classList.add('drag'); });
}
for (const ev of ['dragleave', 'drop']) {
  window.addEventListener(ev, (e) => { e.preventDefault(); el.app.classList.remove('drag'); });
}
window.addEventListener('drop', (e) => openChecked(e.dataTransfer?.files?.[0]));

// ---------- Normalize ----------
// The dialog draws the whole track on the same scale as the main waveform (its peak fills the height) with two linked lines
// that mark a threshold; the slider moves them. OK scales the audio so the threshold reaches the ceiling (NORM_CEIL_DB) and
// reloads it as a WAV (markers, loop and start mark stay), so the result can be downloaded like a take. Peaks above the
// threshold (the grayed-out part) are clipped. With the lines at the peak nothing is clipped.
const NORM_CEIL_DB = -1;      // level the threshold is brought to: just under full scale
const NORM_RANGE_DB = 24;     // how far below the peak the lines can go
const NORM_CEIL = 10 ** (NORM_CEIL_DB / 20);
const normGain = () => NORM_CEIL / 10 ** (+el.normLimit.value / 20);
const dbText = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;

function drawNorm() {
  const cv = el.normCanvas;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h || !peaks) return;
  const dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  if (!normColors) {
    const cs = getComputedStyle(cv);   // the canvas: in light theme it sits in a dark-display scope (style.css)
    normColors = { accent: cs.getPropertyValue('--accent').trim(), dim: cs.getPropertyValue('--accent-dim').trim(), text: cs.getPropertyValue('--text').trim() };
  }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const mid = h / 2;
  // Same scale as the main waveform: the file's peak fills the height (h - 12). The lines sit at limit / peak on that
  // scale, so they are only visible inside the display while the limit is below the peak; above it they stay on the edge.
  const half = (h - 12) / 2;
  const lim = Math.min(half, 10 ** (+el.normLimit.value / 20) / rawPeak * half);   // threshold, pixels from the centre
  for (let x = 0; x < w; x++) {
    const a = Math.floor(x / w * PEAK_BUCKETS), b = Math.max(a + 1, Math.floor((x + 1) / w * PEAK_BUCKETS));
    let p = 0;
    for (let k = a; k < b && k < PEAK_BUCKETS; k++) if (peaks[k] > p) p = peaks[k];
    const bh = Math.max(1, p * half), inner = Math.min(bh, lim);
    g.fillStyle = normColors.accent;
    g.fillRect(x, mid - inner, 1, inner * 2);
    if (bh > lim) {   // outside the safe region: clipped
      g.fillStyle = '#5b6663';
      g.fillRect(x, mid - bh, 1, bh - lim);
      g.fillRect(x, mid + lim, 1, bh - lim);
    }
  }
  g.fillStyle = 'rgba(143, 160, 155, 0.35)';
  g.fillRect(0, mid, w, 1);
  g.strokeStyle = normColors.text;
  g.lineWidth = 1.5;
  g.setLineDash([6, 4]);
  g.beginPath();
  g.moveTo(0, mid - lim); g.lineTo(w, mid - lim);
  g.moveTo(0, mid + lim); g.lineTo(w, mid + lim);
  g.stroke();
  g.setLineDash([]);
}
function renderNorm() {
  const db = +el.normLimit.value, peakDb = 20 * Math.log10(rawPeak), gainDb = NORM_CEIL_DB - db;
  const clipped = db < peakDb - 0.05;
  el.normInfo.textContent = `${t('normLimit', { from: dbText(db), to: dbText(NORM_CEIL_DB), gain: dbText(gainDb) })}${clipped ? ` · ${t('normClipped')}` : ''}`;
  el.normInfo.classList.toggle('warn', clipped);
  fill(el.normLimit, db, +el.normLimit.min, +el.normLimit.max);
  drawNorm();
}
function openNormalize() {
  if (!loaded || !peaks || !(rawPeak > 0)) return;
  if (playing) stop();
  const peakDb = Math.ceil(20 * Math.log10(rawPeak) * 10) / 10;   // rounded up to the slider step, so the max is never below the peak
  el.normLimit.min = peakDb - NORM_RANGE_DB;
  el.normLimit.max = peakDb;
  el.normLimit.value = peakDb;   // estimate: the lines at the peak, so nothing is clipped
  el.normOk.disabled = false;
  el.normDialog.showModal();
  renderNorm();
  el.normOk.focus();
}

function encodeWav(buf, gain, ceil) {
  const ch = buf.numberOfChannels, n = buf.length, bytes = n * ch * 2;
  const out = new DataView(new ArrayBuffer(44 + bytes));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true); out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, bytes, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-ceil, Math.min(ceil, data[c][i] * gain));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out], { type: 'audio/wav' });
}

// Swap the audio for another rendering of the same track: unlike openFile, markers, loop, start mark and per-track memory stay.
function replaceAudio(file, unsaved = true) {
  if (playing) stop();
  if (url) URL.revokeObjectURL(url);
  url = URL.createObjectURL(file);
  curFile = file;
  trackName = file.name.replace(/\.[^.]+$/, '');
  el.name.textContent = trackName;
  loaded = false;
  peaks = null;
  LoopEngine.clear();
  rawPeak = 0;
  renderEnabled();
  computePeaks(file, ++loadToken);
  keepAudio(file, unsaved);
  takeUnsaved = unsaved;
  audio.src = url;
  renderSpeed();
}

async function applyNormalize() {
  const gain = normGain(), file = curFile, token = loadToken;
  el.normOk.disabled = true;
  try {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const buf = await new Ctx(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
    if (token !== loadToken) return;   // another file was opened meanwhile
    const blob = encodeWav(buf, gain, NORM_CEIL);
    undoStack = [];   // Undo would take the normalization back too
    replaceAudio(new File([blob], `${trackName.replace(/-normalized$/, '')}-normalized.wav`, { type: 'audio/wav' }));
    el.normDialog.close();
  } catch {
    el.normInfo.textContent = t('normFailed');
    el.normInfo.classList.add('warn');
    el.normOk.disabled = false;
  }
}
// ---------- Delete a region ----------
// Waveform menu: the audio between a and b (track seconds; the A-B region, or markers / the start or end of the track) is
// removed and the rest reloaded as a WAV, like Normalize. Markers, loop, start mark and beat grid move with their audio;
// markers inside the region are removed, and so is the one at b if there is one at a (both would fall on the join). The new audio has another fingerprint: the per-file
// memory moves to it.
// Undo (toolbar, like Delete): what each delete replaced, for the loaded track; in memory only, so not after a reload.
let cutting = false;
const UNDO_MAX = 10;
let undoStack = [];
// a region can be deleted if it is long enough, and so is what would be left
const canCut = (a, b) => b - a >= MIN_LOOP && audio.duration - (b - a) >= MIN_LOOP;
function renderEdit() {
  $('cutSelection').disabled = !(loaded && peaks && !cutting && hasLoop() && canCut(loopA, loopB));
  $('undoCut').disabled = !(loaded && !cutting && undoStack.length);
}
// The per-file memory follows the audio: the entry of `from` is dropped, the current state is saved under `to`.
function moveMemory(from, to) {
  trackKey = to;
  trackSynced = true;
  lastSnap = '';
  persistTrack();
  if (from && from !== to) {
    const files = readFiles();
    delete files[from];
    writeFiles(files);
  }
  report();
}
// replaceAudio, then the playhead on the start mark and the whole track in view
function swapAudio(file, unsaved) {
  const mark = startMark ?? 0;
  replaceAudio(file, unsaved);
  // once loaded (the durationchange handler, which runs first, puts the playhead on 0)
  audio.addEventListener('loadedmetadata', () => { audio.currentTime = mark; }, { once: true });
  markerKey = '';
  preparedLoop = markLoop = '';
  resetView();
}
function undoCut() {
  if (cutting || !loaded || !undoStack.length) return;
  if (playing) stop();
  const u = undoStack.pop(), from = trackKey;
  ({ markers, markerSeq, loopA, loopB, startMark, beatGrid } = u);
  swapAudio(u.file, u.unsaved);
  moveMemory(from, u.key);
}
async function cutRegion(a, b) {
  const file = curFile, token = loadToken;
  if (cutting || !file) return;
  cutting = true;
  renderEdit();
  if (playing) stop();
  persistTrack();
  setWaveLoading(true);
  try {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const buf = await new Ctx(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
    const rate = buf.sampleRate, from = Math.round(a * rate), to = Math.min(buf.length, Math.round(b * rate));
    const length = buf.length - (to - from);
    const data = Array.from({ length: buf.numberOfChannels }, (_, c) => {
      const src = buf.getChannelData(c), out = new Float32Array(length);
      out.set(src.subarray(0, from));
      out.set(src.subarray(to), from);
      return out;
    });
    const blob = encodeWav({ numberOfChannels: data.length, length, sampleRate: rate, getChannelData: (c) => data[c] }, 1, 1);
    const cut = new File([blob], `${trackName.replace(/-cut$/, '')}-cut.wav`, { type: 'audio/wav' });
    const key = await fingerprint(cut);
    if (token !== loadToken) return;   // another file was opened meanwhile

    // what Undo puts back
    undoStack.push({ file, key: trackKey, unsaved: takeUnsaved, markers: markers.map((m) => ({ ...m })), markerSeq, loopA, loopB, startMark, beatGrid: beatGrid && { ...beatGrid } });
    if (undoStack.length > UNDO_MAX) undoStack.shift();

    const len = b - a, shift = (t) => (t <= a ? t : t >= b ? t - len : a);
    const twoMarkers = markers.some((m) => m.t === a);
    markers = markers.filter((m) => !(m.t > a && m.t < b) && !(twoMarkers && m.t === b)).map((m) => ({ ...m, t: shift(m.t) }));
    if (loopA != null) loopA = shift(loopA);
    if (loopB != null) loopB = shift(loopB);
    if (hasLoop() && loopB - loopA < MIN_LOOP) loopA = loopB = null;   // the loop was (almost) all in the region
    startMark = shift(startMark ?? 0);
    // the grid is evenly spaced, so it can follow one side only: the one its origin is on (cut at 0: what is left)
    if (beatGrid && (a <= 0 || beatGrid.t0 >= b)) beatGrid = { ...beatGrid, t0: beatGrid.t0 - len };

    const oldKey = trackKey;
    swapAudio(cut, true);
    moveMemory(oldKey, key);
  } catch {
    recMessage(t('cutFailed'), true);
  } finally {
    cutting = false;
    renderEdit();
    if (token === loadToken) setWaveLoading(false);   // else the new audio's decoding owns the animation
  }
}

el.normalize.addEventListener('click', openNormalize);
el.normLimit.addEventListener('input', renderNorm);
el.normCancel.addEventListener('click', () => el.normDialog.close());
el.normForm.addEventListener('submit', (e) => { e.preventDefault(); applyNormalize(); });
window.addEventListener('resize', () => { if (el.normDialog.open) drawNorm(); });

// ---------- Controls ----------
function setSpeed(v) {
  const oldRate = audio.playbackRate;
  state.speed = Math.min(SPEED_MAX, Math.max(SPEED_MIN, Math.round(v)));
  renderSpeed();
  speedTempo(oldRate, audio.playbackRate);
  save();
  report();
  engineSync();
}
function setTranspose(v) {
  const q = state.transposeFine ? 2 : 1;   // steps per semitone
  state.transpose = Math.min(TRANSPOSE_MAX, Math.max(TRANSPOSE_MIN, Math.round(v * q) / q));
  renderTranspose();
  save();
  applyPitch();
  if (state.transpose !== 0) ensurePitch().then(applyPitch);   // first use: build the graph (we are inside a user gesture)
  report();
  engineSync();
}
function renderLoopPause() {
  el.loopPause.value = state.loopPause;
  fill(el.loopPause, state.loopPause, 0, 10);
  el.loopPauseOut.textContent = `${state.loopPause} s`;
  engineSync();
}
// Intro button (transport), a toggle: off, a click opens the Intro dialog (behaviour: see Intro), whose Close turns the
// intro on with the chosen mode and Cancel leaves it off; on, a click turns it off without the dialog. Saved
// (state.introOn). In the dialog the radio picks the active section; the controls of the other sections are disabled.
const introDialog = $('introDialog'), introRewind = $('introRewind');
function renderIntro() {
  engineSync();
  const radio = introDialog.querySelector(`input[name="introMode"][value="${state.introMode}"]`);
  if (radio) radio.checked = true;
  introRewind.value = state.introRewind;
  introRewind.disabled = state.introMode !== 'rewind';
  fill(introRewind, state.introRewind, 1, 10);
  const shownSec = Math.round(state.introRewind * 10) / 10;   // a dragged length has more decimals
  $('introRewindOut').textContent = `${shownSec} s`;
  // the time is set at 100 % speed: the rewound span is track time, so at other speeds it lasts introRewind / speed
  const realSec = Math.round(state.introRewind * 100 / state.speed * 10) / 10;
  $('introRewindHint').textContent = t('introRewindHint', { n: shownSec })
    + ' ' + t('introRewindNote')
    + (state.speed !== 100 ? ' ' + t('introRewindAtSpeed', { p: state.speed, m: realSec }) : '');
  $('loopIntro').setAttribute('aria-pressed', state.introOn);
}
introDialog.addEventListener('change', (e) => {
  if (e.target.name === 'introMode') { state.introMode = e.target.value; renderIntro(); save(); }
});
introRewind.addEventListener('input', () => { state.introRewind = +introRewind.value; renderIntro(); save(); });
function setIntro(on) {
  state.introOn = on;
  save();
  renderIntro();
  if (!playing) prepareLoop();   // zoom to the new intro + loop right away
  drawWave();
}
let introBefore = null;   // the choices when the dialog was opened, restored by a cancel
$('loopIntro').addEventListener('click', () => {
  if (state.introOn) { setIntro(false); return; }
  introBefore = { introMode: state.introMode, introRewind: state.introRewind };
  introDialog.returnValue = '';
  renderIntro();
  introDialog.showModal();
});
$('introClose').addEventListener('click', () => introDialog.close('ok'));
$('introCancel').addEventListener('click', () => introDialog.close());
// Close turns the intro on; Cancel, Esc and the backdrop leave it off, with the choices as they were.
introDialog.addEventListener('close', () => {
  if (introDialog.returnValue === 'ok') { setIntro(true); return; }
  Object.assign(state, introBefore);
  setIntro(false);
});
introDialog.addEventListener('click', (e) => { if (e.target === introDialog) introDialog.close(); });   // backdrop click

// Speed-up button (loop row), a toggle: off, a click opens a dialog with the ramp (from F % to T %, + X % every N
// loops; F empty = the player's current speed), saved as user settings (state.speedUpFrom / To / Pct / Every, not per
// file), and closing it (any way) turns it on; on, a click turns it off. On / off is not saved (speedUpOn).
// Toggling it changes nothing by itself. With it on, Play starts a ramp (speedUpRamp, with the speed it had before): the
// speed is set to From (if entered), then every N passes of the A-B loop (at each wrap, loopWrap) it goes up by X %,
// until it reaches To, where it stays. Stop ends the ramp and puts the speed back; Pause / Play keeps the ramp going.
// Turning the toggle off during a ramp stops the increases (Stop still puts the speed back).
const speedUpDialog = $('speedUpDialog'), speedUpPct = $('speedUpPct'), speedUpEvery = $('speedUpEvery');
const speedUpFromIn = $('speedUpFromIn'), speedUpToIn = $('speedUpToIn');
const speedUpStart = () => state.speedUpFrom ?? state.speed;   // From, or the speed selector's value when not entered
let speedUpOn = false, speedUpPasses = 0;
let speedUpRamp = null;   // {before}: a ramp is running (from Play to Stop), before = the speed to restore
function setSpeedUp(on) {
  speedUpOn = on;
  $('loopSpeedUp').setAttribute('aria-pressed', on);
}
// Play: start a ramp, when the toggle is on and an A-B loop is active (not again after a Pause)
function speedUpBegin() {
  if (!speedUpOn || speedUpRamp || !(hasLoop() && state.loop)) return;
  speedUpRamp = { before: state.speed };
  speedUpPasses = 0;
  if (state.speedUpFrom != null && state.speedUpFrom !== state.speed) setSpeed(state.speedUpFrom);
}
// Stop: end the ramp and restore the speed it started from
function speedUpEnd() {
  if (!speedUpRamp) return;
  const { before } = speedUpRamp;
  speedUpRamp = null;
  if (before !== state.speed) setSpeed(before);
}
// One finished pass of the loop: every N of them, the speed goes up by X % (not beyond To). True when it changed.
function speedUpStep() {
  if (!speedUpOn || !speedUpRamp) return false;
  speedUpPasses++;
  if (speedUpPasses % state.speedUpEvery || state.speed >= state.speedUpTo) return false;
  setSpeed(Math.min(state.speedUpTo, state.speed + state.speedUpPct));
  return true;
}
function renderSpeedUp() {
  speedUpFromIn.value = state.speedUpFrom ?? '';
  speedUpFromIn.placeholder = state.speed;   // empty: the current speed is used, shown greyed
  speedUpToIn.value = state.speedUpTo;
  speedUpPct.value = state.speedUpPct;
  speedUpEvery.value = state.speedUpEvery;
  renderSpeedUpUnit();
}
// The staircase: every step of the ramp from the start to To (+ X each, the last one capped at To), each bar = N loops;
// over LADDER_MAX steps, an even sample of them is drawn (the labels stay exact).
const LADDER_MAX = 24, LADDER_BINS = 80;
function renderSpeedUpUnit() {   // the staircase
  const lo = speedUpStart(), hi = Math.max(lo, state.speedUpTo), speeds = [lo];
  while (speeds[speeds.length - 1] < hi) speeds.push(Math.min(hi, speeds[speeds.length - 1] + state.speedUpPct));
  const shown = speeds.length <= LADDER_MAX ? speeds
    : Array.from({ length: LADDER_MAX }, (_, k) => speeds[Math.round(k * (speeds.length - 1) / (LADDER_MAX - 1))]);
  // each step is split into one bin per loop (N = every n loops), up to LADDER_BINS bins in all
  const bins = Math.max(1, Math.min(state.speedUpEvery, Math.floor(LADDER_BINS / shown.length)));
  $('speedUpBars').replaceChildren(...shown.map((v) => {
    const step = document.createElement('span');
    step.style.height = (hi > lo ? 30 + (v - lo) / (hi - lo) * 70 : 100) + '%';
    step.append(...Array.from({ length: bins }, () => document.createElement('i')));
    return step;
  }));
  $('ladderFrom').textContent = `${lo} %`;
  $('ladderTo').textContent = t('speedUpAfter', { speed: `${hi} %`, n: (speeds.length - 1) * state.speedUpEvery });
}
for (const [input, key, lo, hi, optional] of [[speedUpFromIn, 'speedUpFrom', SPEED_MIN, SPEED_MAX, true], [speedUpToIn, 'speedUpTo', SPEED_MIN, SPEED_MAX],
  [speedUpPct, 'speedUpPct', 1, 50], [speedUpEvery, 'speedUpEvery', 1, 20]]) {
  input.addEventListener('input', () => {
    if (input.value === '' && optional) { state[key] = null; save(); }   // From cleared: the current speed
    else if (input.value !== '' && Number.isFinite(+input.value)) { state[key] = clampInt(+input.value, lo, hi); save(); }
    renderSpeedUpUnit();
  });
  input.addEventListener('change', renderSpeedUp);   // on blur / Enter: show the clamped value (an empty field goes back to the saved one)
}
// -/+ buttons: step the field between them by data-step (1, or 5 for the speeds, like the speed slider), within its
// min / max; an empty From steps from the current speed.
speedUpDialog.querySelectorAll('.speedup-step').forEach((b) => b.addEventListener('click', () => {
  const input = b.closest('.stepper').querySelector('input');
  const base = input.value === '' ? +(input.placeholder || input.min) : +input.value;
  input.value = clampInt(base + +b.dataset.step, +input.min, +input.max);
  input.dispatchEvent(new Event('input'));
}));
$('loopSpeedUp').addEventListener('click', () => {
  if (speedUpOn) { setSpeedUp(false); return; }
  renderSpeedUp();
  speedUpDialog.showModal();
});
$('speedUpClose').addEventListener('click', () => speedUpDialog.close());
speedUpDialog.addEventListener('close', () => { renderSpeedUp(); setSpeedUp(true); });   // Close, Esc or backdrop: on
speedUpDialog.addEventListener('click', (e) => { if (e.target === speedUpDialog) speedUpDialog.close(); });   // backdrop click
// Auto zoom toggle: turned on, it fits the view to the loop at once (when stopped)
const renderLoopZoom = () => $('loopZoom').setAttribute('aria-pressed', state.loopZoom);
$('loopZoom').addEventListener('click', () => {
  state.loopZoom = !state.loopZoom;
  save();
  renderLoopZoom();
  if (state.loopZoom) { preparedLoop = ''; if (!playing) prepareLoop(); }
});
el.loopPause.addEventListener('input', () => {
  state.loopPause = +el.loopPause.value;
  renderLoopPause();
  save();
});
// small screens: the speed slider moves in 5% steps (1% on wide screens)
const smallScreen = matchMedia('(max-width: 600px)');
const speedStep = () => {
  const small = smallScreen.matches;
  el.speed.step = small ? 5 : 1;
  // small screens: the 100% tick under the slider is a button that resets the speed (the reset button is hidden there)
  if (small) { el.speedTick.setAttribute('role', 'button'); el.speedTick.tabIndex = 0; el.speedTick.title = t('resetSpeed'); }
  else { el.speedTick.removeAttribute('role'); el.speedTick.removeAttribute('tabindex'); el.speedTick.removeAttribute('title'); el.speedTick.setAttribute('aria-hidden', 'true'); }
  if (small) el.speedTick.removeAttribute('aria-hidden');
  renderSpeed();
};
el.speedTick.addEventListener('click', () => { if (smallScreen.matches) setSpeed(100); });
el.speedTick.addEventListener('keydown', (e) => { if (smallScreen.matches && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSpeed(100); } });
smallScreen.addEventListener('change', speedStep);
el.speed.addEventListener('input', () => setSpeed(+el.speed.value));
el.speedDown.addEventListener('click', () => setSpeed(state.speed - 5));
el.speedUp.addEventListener('click', () => setSpeed(state.speed + 5));
el.speedReset.addEventListener('click', () => setSpeed(100));
el.transpose.addEventListener('input', () => setTranspose(+el.transpose.value));
// small screens: tap the compact transpose box to expand it (speed collapses to a tab), tap the speed tab to go back
for (const b of document.querySelectorAll('.tab-open')) b.addEventListener('click', () => { $('tune').dataset.open = b.dataset.tune; });
const transposeStep = () => state.transposeFine ? 0.5 : 1;
el.transposeDown.addEventListener('click', () => setTranspose(state.transpose - transposeStep()));
el.transposeUp.addEventListener('click', () => setTranspose(state.transpose + transposeStep()));
el.transposeFine.addEventListener('click', () => { state.transposeFine = !state.transposeFine; setTranspose(state.transpose); });   // back to semitones: rounds
el.transposeReset.addEventListener('click', () => setTranspose(0));

el.play.addEventListener('click', toggle);
el.pause.addEventListener('click', () => stop(true));
el.rewind.addEventListener('click', () => {
  seekTo(0, true);   // the start mark goes back to the beginning too
  if (viewSpan < 0.999) { viewStart = 0; afterZoom(); }
});

// Waveform gestures. One finger / mouse: tap or click sets the start mark, drag-and-drop sets the A-B loop. Two fingers: pinch to zoom the time
// axis (and pan with the midpoint). Mouse wheel (or Ctrl+wheel / trackpad pinch) zooms around the pointer, Shift+wheel pans, double-click resets. With a mouse, drag pans and Shift+drag selects the loop.
const box = el.wave.parentElement;
const ptrs = new Map();
let pinch = null, gestureHadPinch = false;
let sel = null;          // drag in progress: {x0, t0, active, mode, start}  mode: 'loop' (select a region), 'scrub' (touch: move the start mark) or 'pan' (mouse: translate the view)
let armLoop = false;     // touch devices: the Select button is on, so the next drag selects a loop region
// Changing the loop (dragging a limit bar, moving the loop, drawing a region) pauses playback when the drag starts; the
// loop plays again from its start (A, or the intro's start) when the pointer is released.
let dragPaused = false;
function pauseForDrag() {
  if (!playing || recording || dragPaused) return;
  dragPaused = true;
  stop(true);
}
let cutPreview = null;   // [a, b] seconds about to be deleted, painted red (menu item under the pointer, confirm dialog)
let loopPreview = null;  // [a, b] seconds: the loop a menu item would set, drawn faintly while it is pointed at
let dragRange = null;    // [lo, hi] seconds while dragging out a loop region (preview only, applied on release)
const MIN_LOOP = 0.2, DRAG_PX = 6, LIMIT_PX = 6, LINE_TOUCH_PX = 12, SNAP_PX = 10;

function timeAtX(clientX) {
  const r = box.getBoundingClientRect();
  const f = viewStart + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * viewSpan;
  return Math.min(1, Math.max(0, f)) * (audio.duration || 0);
}
// Loop limit bars (mouse only): hovering one shows a resize cursor, click-drag moves it. (Markers are not draggable here: they are moved by dragging their labels.) The new range is previewed in
// dragRange and applied on release, like a region drag, so the audio loop never jumps mid-drag.
function xOfTime(t) {
  const r = box.getBoundingClientRect();
  return r.left + ((t / audio.duration - viewStart) / viewSpan) * r.width;
}
function hitBar(clientX) {
  if (!loaded || !audio.duration) return null;
  let best = null, bestDist = LIMIT_PX + 1;
  const consider = (hit, t) => {
    const dist = Math.abs(clientX - xOfTime(t));
    if (dist < bestDist) { best = hit; bestDist = dist; }   // the nearest bar wins; on a tie the earlier candidate (loop bars) wins
  };
  if (loopA != null) consider({ type: 'limit', which: 'A' }, loopA);
  if (loopB != null) consider({ type: 'limit', which: 'B' }, loopB);
  return best;
}
// Touch: a loop limit bar is grabbed by its vertical handle (24 px at mid height), with a finger-sized margin around it.
const HANDLE_TOUCH_X = 16, HANDLE_TOUCH_Y = 24;   // px from the bar / from the centre
function hitBarHandle(clientX, clientY) {
  if (!loaded || !audio.duration) return null;
  const r = box.getBoundingClientRect();
  if (Math.abs(clientY - (r.top + r.height / 2)) > HANDLE_TOUCH_Y) return null;
  let best = null, bestDist = HANDLE_TOUCH_X + 1;   // the nearest bar wins, like hitBar
  for (const [which, t] of [['A', loopA], ['B', loopB]]) {
    if (t == null) continue;
    const dist = Math.abs(clientX - xOfTime(t));
    if (dist < bestDist) { best = { type: 'limit', which }; bestDist = dist; }
  }
  return best;
}
// The intro's handle, at its start: dragging it (mouse or touch) sets the length of a Rewind intro, continuously
// (the slider steps by 0.5 s) within the slider's limits; any other intro mode becomes Rewind. Applied while dragging, saved on release.
const INTRO_HANDLE = 12;   // px, its height
function hitIntroHandle(clientX, clientY, pointerType) {
  if (!loaded || !audio.duration) return false;
  const intro = introRegion();
  if (!intro) return false;
  const r = box.getBoundingClientRect(), touch = pointerType === 'touch';
  return Math.abs(clientY - (r.top + r.height / 2)) <= (touch ? HANDLE_TOUCH_Y : INTRO_HANDLE)
    && Math.abs(clientX - xOfTime(intro[0])) <= (touch ? HANDLE_TOUCH_X : LIMIT_PX);
}
function introDragTo(x) {
  const sec = introAnchor() - timeAtX(x);
  state.introMode = 'rewind';
  state.introRewind = Math.min(+introRewind.max, Math.max(+introRewind.min, sec));
  renderIntro();
  drawWave();
}
function introDragEnd() {
  save();
  if (!playing) prepareLoop();   // zoom to the new intro + loop, like setIntro()
}
// The A-B line (horizontal, 1/4 of the height from the bottom, between the bars): dragging it moves A and B together, keeping
// the loop length (mouse and touch; previewed in dragRange and applied on release, like a limit bar).
function hitLoopLine(clientX, clientY, tol) {
  if (!loaded || !audio.duration || loopA == null || loopB == null) return false;
  const r = box.getBoundingClientRect();
  return Math.abs(clientY - (r.top + r.height * LOOP_Y)) <= tol && clientX > xOfTime(loopA) && clientX < xOfTime(loopB);
}
// Beat ticks (tap-tempo grid, shown while the metronome link is on): the strip along the bottom edge of the waveform
// can be dragged left / right, with a mouse or a finger. Without a fixed first beat the drag moves the whole grid (its
// offset t0). With one, dragging its own tick still moves the grid, and dragging any other tick changes the tempo: the
// ticks stretch around the fixed first beat, which stays put, so the grabbed tick follows the pointer; on release the
// scale = distance of those two ticks after / before the drag divides the metronome bpm.
const GRID_PX = 20;
function hitGrid(clientY) {
  if (!beatGrid || !metroLink || !loaded) return false;
  const r = el.wave.getBoundingClientRect();
  return clientY >= r.bottom - GRID_PX && clientY <= r.bottom;
}
// Which beat ticks are drawn at a zoom (pxPerBeat = px between two beats): 1 = every beat; 0 = only the first beat of
// each measure; else one tick every that many beats (beat 1 of every 4th pass of the measures, or 16th, 64th... while
// they would be under 4 px apart), when even the measure starts are under 4 px apart.
function tickEvery(pxPerBeat, total, measures) {
  if (pxPerBeat >= 4) return 1;
  if (pxPerBeat * total / measures >= 4) return 0;
  let every = total * 4;
  while (pxPerBeat * every < 4) every *= 4;
  return every;
}
// The grabbed tick (gridDragN): the nearest drawn tick to the pointer (a beat, or only the measure starts when zoomed
// out, see drawWave).
function gridGrab(x) {
  const { t0, step } = beatGrid, n = Math.round((timeAtX(x) - t0) / step);
  const pxPerBeat = step / audio.duration / viewSpan * box.getBoundingClientRect().width;
  const { lens } = metroSettings(), total = lens.reduce((a, b) => a + b, 0), firsts = new Set();
  for (let i = 0, k = 0; i < lens.length; k += lens[i++]) firsts.add(k);
  const every = tickEvery(pxPerBeat, total, lens.length);
  if (every > 1) return Math.round(n / every) * every;   // only every few passes drawn
  if (every === 0) for (let d = 0; d <= total; d++) for (const g of [n - d, n + d]) if (firsts.has(gridBeat(g))) return g;
  return n;
}
// Grid moved or stretched (saved with the file by persistTrack): the metronome takes the new tempo, and a playing
// linked one jumps onto the grid.
function gridDragEnd(s) {
  if (beatGrid.step !== s.step0) toShell('tempo', { bpm: 60 / metroSettings().beat * s.step0 / beatGrid.step });   // metronome bpm / scale (scale = distance of the two ticks after / before)
  if (playing && metroLink && !loopWaitTimer && !tapMuted) metroOnGrid('restart', playPos(), performance.timeOrigin + performance.now());
}
// Fixed first beat: a double click / double tap (DBL_MS) on a beat tick makes it beat 1 of the tune: the grid
// is renumbered from it (t0 = that tick, beatGrid.fixed). Then it is always the reference: grid resets (metronome
// toggle on with the Metronome intro, count-in) keep it, taps change the tempo only, and a drag of another tick
// stretches the grid around it (a drag of its own tick moves the grid, and it with it). A double click / tap on it
// again clears it (the grid stays as it is). Shown with a "1" triangle pointing down from the waveform's top edge, in
// its tick colour (drawWave).
const DBL_MS = 400;
// Its triangle (top edge of the waveform): a double click / double tap on it clears the fixed first beat, after a
// confirm dialog.
function hitFirstBeatMark(clientX, clientY) {
  if (!beatGrid?.fixed || !loaded || !audio.duration) return false;
  const r = box.getBoundingClientRect();
  return clientY - r.top <= FB_H + 4 && Math.abs(clientX - xOfTime(beatGrid.t0)) <= FB_W / 2 + 4;
}
let lastFbTap = 0;   // touch: time of the last tap on the triangle, to catch the second one
async function askClearFirstBeat() {
  if (!(await confirmBox('confirmClearFirstBeat', 'remove'))) return;
  if (beatGrid?.fixed) toggleFirstBeat(0);   // n = 0 is the fixed beat itself: clears it (the grid stays)
}
let lastGridTap = null;   // {at, n}: the last plain click / tap on the ticks, to catch the second one
function toggleFirstBeat(n) {
  if (beatGrid.fixed && n === 0) beatGrid.fixed = false;
  else beatGrid = { t0: beatGrid.t0 + n * beatGrid.step, step: beatGrid.step, fixed: true };
  gridDragN = null;
  navigator.vibrate?.(15);
  if (playing && metroLink && !loopWaitTimer && !tapMuted) metroOnGrid('restart', playPos(), performance.timeOrigin + performance.now());   // beats renumbered
  drawWave();
}
function setLoopLimits(a, b) {
  const aMoved = loopA !== a;
  loopA = a;
  loopB = b;
  // The playback start becomes the new A: the start mark moves there, and so does a stopped playhead (otherwise a
  // white line would stay at the old start). While playing, the playhead keeps going.
  if (aMoved) {
    if (playing) startMark = a;
    else seekTo(a, true);
  }
  markLoop = '';   // the mark moved with A, not by hand: the next play still fits the view to the new loop
  renderLoop();
}
// The time at clientX, on a marker if one is within SNAP_PX (the nearest): for a dragged loop limit.
function snapToMarker(clientX) {
  let t = timeAtX(clientX), best = SNAP_PX + 1;
  for (const m of markers) {
    const dist = Math.abs(clientX - xOfTime(m.t));
    if (dist < best) { best = dist; t = m.t; }
  }
  return t;
}
function seekAtX(clientX) {
  if (!loaded || !audio.duration) return;
  // Magnetic markers, loop limits (A, B) and major beat ticks (first beat of each measure, while the beat grid is shown): a click within
  // SNAP_PX of one puts the start mark exactly on it (the nearest wins).
  let t = timeAtX(clientX), best = SNAP_PX + 1;
  const near = (tt) => {
    const dist = Math.abs(clientX - xOfTime(tt));
    if (dist < best) { best = dist; t = tt; }
  };
  for (const m of markers) near(m.t);
  for (const t of [loopA, loopB]) if (t != null) near(t);   // the loop limits are magnetic too
  if (beatGrid?.fixed) near(beatGrid.t0);   // the fixed first beat is magnetic too, with or without the metronome toggle
  if (beatGrid && metroLink) {
    const { t0, step } = beatGrid, { lens } = metroSettings(), firsts = new Set();
    for (let i = 0, k = 0; i < lens.length; k += lens[i++]) firsts.add(k);
    const tol = SNAP_PX / box.getBoundingClientRect().width * viewSpan * audio.duration, t1 = timeAtX(clientX);
    for (let n = Math.floor((t1 - tol - t0) / step), nEnd = Math.ceil((t1 + tol - t0) / step); n <= nEnd; n++) {
      const tt = t0 + n * step;
      if (firsts.has(gridBeat(n)) && tt >= 0 && tt <= audio.duration) near(tt);
    }
  }
  seekTo(t, true);
}
// Click-drag-drop on the waveform: the dragged region becomes the A-B loop (and the loop is switched on).
function setLoopRegion(lo, hi) {
  loopA = lo;
  loopB = hi;
  state.loop = true;
  save();
  seekTo(lo, true);   // play starts at A (and jumps there if already playing)
  markLoop = '';      // not a hand-set start: the next play fits the view to the new loop
  renderLoop();
}
// Touch devices only: the Select button arms the loop drag until the drop. Not armed, a one-finger drag scrubs the
// start mark as before. A mouse always drags out a loop region (no button needed).
function setArm(on) {
  armLoop = on;
  el.armLoop.setAttribute('aria-pressed', on);
  box.classList.toggle('armed', on);
}
function startPinch() {
  const [a, b] = [...ptrs.values()];
  const r = box.getBoundingClientRect();
  const midX = (a + b) / 2;
  pinch = { dist: Math.max(10, Math.abs(a - b)), span: viewSpan, anchor: viewStart + (midX - r.left) / r.width * viewSpan };
  gestureHadPinch = true;
  if (sel?.active && (sel.mode === 'grid' || sel.mode === 'gridTempo')) gridDragEnd(sel);   // the grid stays where it was dragged
  if (sel?.active && sel.mode === 'intro') introDragEnd();   // the intro stays as dragged
  gridDragN = null;
  box.classList.remove('dragging-limit');
  sel = dragRange = null;   // a second finger turns the gesture into a pinch
  drawWave();
}
function applyPinch() {
  const [a, b] = [...ptrs.values()];
  const r = box.getBoundingClientRect();
  const midX = (a + b) / 2;
  viewSpan = pinch.span * pinch.dist / Math.max(10, Math.abs(a - b));
  clampView();
  viewStart = pinch.anchor - (midX - r.left) / r.width * viewSpan;   // keep the touched time under the fingers
  afterZoom();
}

box.addEventListener('pointerdown', (e) => {
  if (!loaded || e.target.closest('.zoom-reset')) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;   // a right-click opens a menu and may never send pointerup
  box.setPointerCapture(e.pointerId);
  ptrs.set(e.pointerId, e.clientX);
  interacting = true;
  if (ptrs.size === 1) {
    gestureHadPinch = false;
    // Mouse: drag a loop limit bar if the pointer is on one; else drag = translate the view, Shift+drag = select a
    // loop region. Touch: drag = move the start mark, or select a loop region when the Select button is on.
    // The beat-tick strip at the bottom (grid shown): drag = move the beat grid, or with a fixed first beat change the
    // tempo (stretch the ticks around it; its own tick still moves the grid).
    const hit = e.pointerType !== 'touch' ? hitBar(e.clientX) : armLoop ? null : hitBarHandle(e.clientX, e.clientY);   // touch: by the bar's handle
    const intro = !hit && !armLoop && !hitGrid(e.clientY) && hitIntroHandle(e.clientX, e.clientY, e.pointerType);
    const line = !hit && !intro && !armLoop && hitLoopLine(e.clientX, e.clientY, e.pointerType === 'touch' ? LINE_TOUCH_PX : LIMIT_PX);
    const grid = !hit && !intro && !line && !armLoop && hitGrid(e.clientY);
    const mode = hit ? hit.type : intro ? 'intro' : line ? 'loopMove' : grid ? 'grid' : e.pointerType === 'touch' ? (armLoop ? 'loop' : 'scrub') : (e.shiftKey ? 'loop' : 'pan');
    sel = { x0: e.clientX, t0: timeAtX(e.clientX), active: false, mode, which: hit?.which, start: viewStart };
    if (grid) {
      gridDragN = gridGrab(e.clientX);
      Object.assign(sel, { n: gridDragN, g0: beatGrid.t0, step0: beatGrid.step, tg: beatGrid.t0 + gridDragN * beatGrid.step });
      if (beatGrid.fixed && gridDragN !== 0) sel.mode = 'gridTempo';
    }
    if (hit || intro || grid) box.classList.add('dragging-limit');
    if (line) box.classList.add('dragging-line');
  } else if (ptrs.size === 2) {
    startPinch();
  }
});
// Grid drag to pointer x: 'grid' moves the ticks, 'gridTempo' stretches them around the fixed first beat (k = new / old
// distance of the grabbed tick to it) so that the grabbed tick follows the pointer.
function gridDragTo(x) {
  const dt = (x - sel.x0) / box.getBoundingClientRect().width * viewSpan * audio.duration;
  if (sel.mode === 'grid') beatGrid.t0 = sel.g0 + dt;
  else {
    const k = Math.min(5 / sel.step0, Math.max(0.05 / sel.step0, (sel.tg + dt - sel.g0) / (sel.tg - sel.g0)));   // beat kept within 0.05..5 s
    beatGrid.step = sel.step0 * k;   // t0 is the fixed beat: it stays
  }
  drawWave();
}
box.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, e.clientX);
  if (pinch && ptrs.size >= 2) applyPinch();
  else if (sel && ptrs.size === 1 && !gestureHadPinch) {
    if (!sel.active && Math.abs(e.clientX - sel.x0) > (['limit', 'intro', 'loopMove', 'grid', 'gridTempo'].includes(sel.mode) && e.pointerType !== 'touch' ? 2 : DRAG_PX)) {
      sel.active = true;
      if (sel.mode === 'pan') box.classList.add('panning');
      if (['limit', 'loopMove', 'loop'].includes(sel.mode)) pauseForDrag();
      if (sel.mode === 'intro' && playing && !recording) {
        const anchor = introAnchor();   // taken before the pause, which would move it to the playhead with the loop off
        pauseForDrag();
        startMark = audio.currentTime = anchor;   // play on from there, with the new intro
      }
    }
    if (sel.active && sel.mode === 'intro') introDragTo(e.clientX);
    else if (sel.active && sel.mode === 'limit') {
      const t = snapToMarker(e.clientX), d = audio.duration;
      // The dragged bar can cross the other one: A and B then swap (the range is always [lo, hi], at least MIN_LOOP).
      const other = sel.which === 'A' ? loopB : (loopA ?? 0);
      let a, b;
      if (other == null) { a = Math.min(t, d); b = null; }   // A alone (no B yet): just move it
      else {
        a = Math.min(t, other); b = Math.max(t, other);
        if (b - a < MIN_LOOP) { if (t >= other) b = other + MIN_LOOP; else a = other - MIN_LOOP; }
      }
      a = Math.max(0, a);
      if (b != null) b = Math.min(d, b);
      dragRange = [a, b];
      drawWave();
    } else if (sel.active && sel.mode === 'loopMove') {
      const d = audio.duration, len = loopB - loopA;
      const dt = (e.clientX - sel.x0) / box.getBoundingClientRect().width * viewSpan * d;
      const a = Math.min(d - len, Math.max(0, loopA + dt));   // the whole loop stays inside the track
      dragRange = [a, a + len];
      drawWave();
    } else if (sel.active && (sel.mode === 'grid' || sel.mode === 'gridTempo')) {
      gridDragTo(e.clientX);
    } else if (sel.active && sel.mode === 'pan') {
      viewStart = sel.start - (e.clientX - sel.x0) / box.getBoundingClientRect().width * viewSpan;
      afterZoom();
    } else if (sel.active && sel.mode === 'scrub') seekAtX(e.clientX);   // not armed on touch: move the start mark
    else if (sel.active) {
      const t = timeAtX(e.clientX);
      dragRange = [Math.min(sel.t0, t), Math.max(sel.t0, t)];
      drawWave();
    }
  }
});
function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  const s = sel;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (ptrs.size > 0) return;   // other fingers still down
  const loopBefore = loopKey();
  if (s && (s.mode === 'limit' || s.mode === 'loopMove') && e.type === 'pointerup') {
    if (dragRange) setLoopLimits(dragRange[0], dragRange[1]);
    else if (s.mode === 'limit') { const t = s.which === 'A' ? loopA : loopB; if (t != null) seekTo(t, true); }   // a plain click on a limit bar: start mark exactly on it
    else if (!gestureHadPinch) seekAtX(e.clientX);   // a plain click / tap on the A-B line: like anywhere else on the wave
  } else if (s && s.mode === 'intro' && s.active) introDragEnd();
  else if (s && (s.mode === 'grid' || s.mode === 'gridTempo') && s.active) gridDragEnd(s);
  else if (s && (s.mode === 'grid' || s.mode === 'gridTempo') && e.type === 'pointerup' && !gestureHadPinch) {   // a click / tap on the ticks: start mark; the second of a double one on the same tick: first beat
    const now = performance.now();
    if (lastGridTap && now - lastGridTap.at < DBL_MS && lastGridTap.n === s.n) { lastGridTap = null; toggleFirstBeat(s.n); }
    else { lastGridTap = { at: now, n: s.n }; seekAtX(e.clientX); }
  } else if (s && e.type === 'pointerup' && !gestureHadPinch) {
    const t = timeAtX(e.clientX), lo = Math.min(s.t0, t), hi = Math.max(s.t0, t);
    if (s.mode === 'loop' && s.active) {
      if (hi - lo >= MIN_LOOP) setLoopRegion(lo, hi);   // drag: loop region
      else seekAtX(e.clientX);
      setArm(false);                                     // the drop releases the Select button
    } else if (!(s.mode === 'pan' && s.active)) {   // click / tap / scrub end: start mark (a pan drag only moves the view)
      seekAtX(e.clientX);
      if (e.pointerType === 'touch' && !s.active && hitFirstBeatMark(e.clientX, e.clientY)) {   // double tap on the first beat's triangle (mouse: dblclick)
        const now = performance.now();
        if (now - lastFbTap < DBL_MS) { lastFbTap = 0; askClearFirstBeat(); } else lastFbTap = now;
      }
    }
  }
  sel = dragRange = null;
  gridDragN = null;
  box.classList.remove('panning', 'dragging-limit', 'dragging-line');
  interacting = false;
  drawWave();
  if (dragPaused) {   // playback was paused for the drag: play on, from the start of the new loop if it changed (else from where it was)
    dragPaused = false;
    if (loopKey() !== loopBefore && hasLoop()) startMark = loopA;
    start();
  }
}
// While Shift is held over the waveform (mouse), the pointer becomes a vertical line selector: Shift+drag selects a loop.
const setShiftCursor = (on) => box.classList.toggle('shift-select', on);
window.addEventListener('keydown', (e) => { if (e.key === 'Shift') setShiftCursor(true); });
window.addEventListener('keyup', (e) => { if (e.key === 'Shift') setShiftCursor(false); });
window.addEventListener('blur', () => setShiftCursor(false));
box.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  const overGrid = !armLoop && hitGrid(e.clientY);
  setShiftCursor(e.shiftKey && !overGrid);
  const overBar = !!hitBar(e.clientX);
  const overIntro = !overBar && !overGrid && !armLoop && hitIntroHandle(e.clientX, e.clientY, e.pointerType);
  if (!sel) box.classList.toggle('over-limit', overBar || overIntro || overGrid);   // resize cursor over a loop limit bar, the intro handle or the beat ticks
  if (!sel) box.classList.toggle('over-line', !overBar && !overIntro && !armLoop && hitLoopLine(e.clientX, e.clientY, LIMIT_PX));   // move cursor over the A-B line
});
box.addEventListener('pointerleave', () => box.classList.remove('over-limit', 'over-line'));   // stays right even if the key event went elsewhere
// The Select button only makes sense with a touch screen.
el.armLoop.hidden = !matchMedia('(any-pointer: coarse)').matches;
el.armLoop.addEventListener('click', () => setArm(!armLoop));
box.addEventListener('pointerup', endPointer);
box.addEventListener('pointercancel', endPointer);
box.addEventListener('lostpointercapture', endPointer);   // safety net: never leave `interacting` stuck on
box.addEventListener('wheel', (e) => {
  if (!loaded) return;
  e.preventDefault();
  const r = box.getBoundingClientRect();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;   // lines / pages -> pixels
  const dx = e.deltaX * unit, dy = e.deltaY * unit;
  if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) {
    // horizontal wheel / Shift+wheel: pan the zoomed view
    viewStart += (dx || dy) / r.width * viewSpan;
    afterZoom();
    return;
  }
  // wheel (mouse) or Ctrl+wheel (trackpad pinch): zoom around the pointer
  const anchor = viewStart + (e.clientX - r.left) / r.width * viewSpan;
  viewSpan *= Math.exp(dy * (e.ctrlKey ? 0.01 : 0.002));
  clampView();
  viewStart = anchor - (e.clientX - r.left) / r.width * viewSpan;
  afterZoom();
}, { passive: false });
box.addEventListener('dblclick', (e) => {
  if (hitFirstBeatMark(e.clientX, e.clientY)) askClearFirstBeat();   // on the first beat's triangle: clear it (confirm)
  else if (!hitGrid(e.clientY)) resetView();   // on the ticks it sets the first beat (endPointer)
});
el.zoomReset.addEventListener('click', resetView);

// The markers around time t, or the start / end of the audio where there is none.
function markerRange(t) {
  const times = markers.map((m) => m.t);
  return [Math.max(0, ...times.filter((m) => m <= t)), Math.min(audio.duration, ...times.filter((m) => m > t))];
}

// Zoom bar above the waveform. "Playback start" = the start mark (the playhead if there is none).
const zoomButtons = document.querySelectorAll('.zoom-bar button:not(.edit-btn)'), zoomLoop = $('zoomLoop');
const zoomFrom = () => startMark ?? audio.currentTime;
$('zoomAll').addEventListener('click', resetView);
// Small displays have no zoom bar: its first three buttons (the same nodes) sit right of (i) instead.
const quickZoom = [$('zoomAll'), zoomLoop, $('zoomMarkers')];
const placeZoom = () => {
  if (largeScreen.matches) document.querySelector('.zoom-bar .zoom-ico').after(...quickZoom);
  else $('zoomQuick').append(...quickZoom);
};
largeScreen.addEventListener('change', placeZoom);
placeZoom();
// A-B and markers: the playback start moves to the beginning of the range, and the view includes the intro leading to
// it (not the one of a loop that starts elsewhere).
const zoomToRange = (a, b) => {
  seekTo(a, true);   // first: with the loop off, the intro is before the playback start
  const intro = Math.abs(introAnchor() - a) < 0.01 ? introRegion() : null;
  zoomTo(Math.min(a, intro?.[0] ?? a), b);
};
zoomLoop.addEventListener('click', () => zoomToRange(loopA, loopB));
$('zoomMarkers').addEventListener('click', () => zoomToRange(...markerRange(zoomFrom())));
for (const b of document.querySelectorAll('.zoom-bar [data-zoom]')) b.addEventListener('click', () => {
  const d = audio.duration || 0;
  if (!d) return;
  viewSpan = +b.dataset.zoom / d;
  viewStart = zoomFrom() / d - viewSpan / 2;   // the playback start in the middle (near the ends the view stops at them)
  afterZoom();
});

// Right click (mouse): a menu at the pointer. "Loop between markers": A and B go to the markers around the clicked
// point, or to the start / end of the audio where there is none.
const waveMenu = $('waveMenu'), loopBetween = $('loopBetween'), deleteRegion = $('deleteRegion');
let menuRange = null;   // [a, b] seconds, from where the menu was opened
let cutRange = null;    // [a, b] seconds to delete: the A-B region if clicked inside it, else menuRange
box.addEventListener('contextmenu', (e) => {
  if (e.pointerType === 'touch') return;
  e.preventDefault();
  if (!loaded || !audio.duration) return;
  menuRange = markerRange(timeAtX(e.clientX));
  loopBetween.disabled = menuRange[1] - menuRange[0] < MIN_LOOP;
  // inside the A-B region (also with the loop off), Delete takes that region; elsewhere the one between the markers
  const at = timeAtX(e.clientX), inLoop = hasLoop() && at >= loopA && at <= loopB;
  cutRange = inLoop ? [loopA, loopB] : menuRange;
  deleteRegion.lastElementChild.dataset.i18n = inLoop ? 'deleteSelected' : 'deleteRegion';
  I18N.apply(waveMenu);
  // without markers or selection the region is the whole track: nothing would be left
  const len = cutRange[1] - cutRange[0];
  deleteRegion.disabled = !(inLoop || markers.length) || !peaks || cutting || len < MIN_LOOP || audio.duration - len < MIN_LOOP;
  waveMenu.showModal();
  waveMenu.style.left = `${Math.max(0, Math.min(e.clientX, innerWidth - waveMenu.offsetWidth - 4))}px`;
  waveMenu.style.top = `${Math.max(0, Math.min(e.clientY, innerHeight - waveMenu.offsetHeight - 4))}px`;
});
loopBetween.addEventListener('click', () => {
  waveMenu.close();
  pauseForDrag();   // as for a dragged loop: play on from the new A
  setLoopRegion(...menuRange);
  if (dragPaused) { dragPaused = false; start(); }
});
// Delete (the button and the menu) always asks first.
async function askCut(textKey, a, b) {
  showCut([a, b]);
  const ok = await confirmBox(textKey, 'remove');
  showCut(null);
  if (ok) cutRegion(a, b);
}
function showCut(range) { cutPreview = range; drawWave(); }
for (const ev of ['pointerenter', 'focus']) deleteRegion.addEventListener(ev, () => { if (!deleteRegion.disabled) showCut(cutRange); });
// Off the item, or the menu closed with the pointer still on it. Not once the confirm dialog took over (these come late).
const unpreview = () => { if (!el.confirmDialog.open) showCut(null); };
for (const ev of ['pointerleave', 'blur']) deleteRegion.addEventListener(ev, unpreview);
waveMenu.addEventListener('close', unpreview);
// "Loop between markers" pointed at: its loop is shown before it is set
function showLoop(range) { loopPreview = range; drawWave(); }
for (const ev of ['pointerenter', 'focus']) loopBetween.addEventListener(ev, () => { if (!loopBetween.disabled) showLoop(menuRange); });
for (const ev of ['pointerleave', 'blur']) loopBetween.addEventListener(ev, () => showLoop(null));
waveMenu.addEventListener('close', () => showLoop(null));
$('cutSelection').addEventListener('click', () => { if (hasLoop()) askCut('confirmDeleteSelected', loopA, loopB); });
$('undoCut').addEventListener('click', undoCut);
deleteRegion.addEventListener('click', () => {
  waveMenu.close();
  const range = cutRange, text = deleteRegion.lastElementChild.dataset.i18n === 'deleteSelected' ? 'confirmDeleteSelected' : 'confirmDeleteRegion';
  askCut(text, ...range);
});
waveMenu.addEventListener('keydown', (e) => {   // arrows move between the items, as in any menu
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...waveMenu.querySelectorAll('[role="menuitem"]:enabled')], i = items.indexOf(document.activeElement), down = e.key === 'ArrowDown';
  items.at(i < 0 ? (down ? 0 : -1) : (i + (down ? 1 : -1)) % items.length)?.focus();
});
waveMenu.addEventListener('click', (e) => { if (e.target === waveMenu) waveMenu.close(); });   // backdrop click
waveMenu.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.target === waveMenu) waveMenu.close(); });

el.seek.addEventListener('input', () => {
  if (!loaded) return;
  fill(el.seek, el.seek.value, 0, 1000);
  seekTo(+el.seek.value / 1000 * audio.duration);
});

function setA() {
  loopA = startMark ?? audio.currentTime;   // the playback start position (blue mark), not the playhead
  if (loopB != null && loopB <= loopA + 0.2) loopB = null;
  renderLoop();
}
function setB() {
  const t = startMark ?? audio.currentTime;
  if (loopA == null) loopA = 0;
  if (t <= loopA + 0.2) return;
  loopB = t;
  state.loop = true;   // setting B switches the loop on
  save();
  renderLoop();
}
el.setA.addEventListener('click', setA);
el.setB.addEventListener('click', setB);
el.addMarker.addEventListener('click', addMarker);
$('markerForm').addEventListener('submit', (e) => { e.preventDefault(); confirmMarker(); });   // Enter or the Add button
el.markerCancel.addEventListener('click', () => el.markerDialog.close());
el.markerRemove.addEventListener('click', () => {
  if (markerEditing != null) removeMarker(markerEditing);
  markerEditing = null;
  el.markerDialog.close();
});
el.clearLoop.addEventListener('click', () => { loopA = loopB = null; renderLoop(); });
const toggleLoop = () => { if (!hasLoop()) return; state.loop = !state.loop; prepareLoop(); save(); renderLoop(); };   // Start Loop: fit the view to A-B at once
el.loopOn.addEventListener('click', toggleLoop);

// Keyboard: Space play/pause, arrows seek, [ ] set A/B, L loop on/off, C metronome link button (tap tempo while playing).
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const openDialog = document.querySelector('dialog[open]');
  if (openDialog && openDialog !== el.recDialog) return;   // no shortcuts behind a help / confirm dialog
  const t = e.target;
  const onRange = t instanceof HTMLInputElement && t.type === 'range';
  if (e.key === ' ') { if (!e.repeat) toggle(); }   // Space only starts / stops, whatever has the focus (never presses a focused button)
  else if (e.key === 'ArrowLeft' && !onRange) seekTo(curTime() - SEEK_STEP);
  else if (e.key === 'ArrowRight' && !onRange) seekTo(curTime() + SEEK_STEP);
  else if ((e.key === 'r' || e.key === 'R') && canRecord) (recording ? stopRec() : startRec());
  else if ((e.key === 'm' || e.key === 'M') && loaded) addMarker();
  else if (e.key === '[' && loaded) setA();
  else if (e.key === ']' && loaded) setB();
  else if (e.key === 'l' || e.key === 'L') toggleLoop();
  else if ((e.key === 'c' || e.key === 'C') && !e.repeat && !el.metroLink.hidden) el.metroLink.click();   // metronome link / tap tempo
  else return;
  e.preventDefault();
});

// A focused button is pressed by Space on keyup (Firefox): cancel that too, Space is only start / stop.
window.addEventListener('keyup', (e) => {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey) return;
  const openDialog = document.querySelector('dialog[open]');
  if (openDialog && openDialog !== el.recDialog) return;
  e.preventDefault();
});
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', start);
  navigator.mediaSession.setActionHandler('pause', stop);
}

// ---------- Info dialog ----------
// Only show the gestures that apply to this device: mouse text if a fine pointer exists, touch text if a
// touch screen does (both on hybrids; both if the device can't tell).
function fillInfo() {
  const fine = matchMedia('(any-pointer: fine)').matches, coarse = matchMedia('(any-pointer: coarse)').matches;
  const both = fine === coarse;
  for (const dd of el.infoDialog.querySelectorAll('dd')) {
    const text = [(fine || both) && dd.dataset.mouse, (coarse || both) && dd.dataset.touch].filter(Boolean).join(' / ');
    // {select}: the icon of the Select button, inline in the text
    dd.replaceChildren(...text.split('{select}').flatMap((part, i) => {
      if (!i) return [part];
      const ico = el.armLoop.querySelector('svg').cloneNode(true);
      ico.classList.add('inline-ico');
      return [ico, part];
    }));
    dd.hidden = dd.previousElementSibling.hidden = !text;   // rows that don't apply to this device
  }
}
// The (i) button blinks blue until the help has been opened in its current version (remembered in this browser), and
// then the rows that are new or changed since the last opening are shown in blue (that time only). Each row (dt + dd,
// named by its label's i18n key) has a hash of its text: the label and both mouse / touch texts, in the current
// language (not the dd text fillInfo writes). Kept per language: { lang: { key: hash } }; a language with nothing
// stored yet, when another one has been seen, takes the current rows as seen (a language switch alone is not an edit).
const INFO_SEEN_KEY = 'player:infoSeen';
function infoRows() {   // { key: [dt, dd, hash] }
  const rows = {};
  for (const dt of el.infoDialog.querySelectorAll('dt')) {
    const dd = dt.nextElementSibling, s = `${dt.textContent}|${dd.dataset.mouse ?? ''}|${dd.dataset.touch ?? ''}`;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0;
    rows[dt.dataset.i18n || dt.textContent] = [dt, dd, (h >>> 0).toString(36)];
  }
  return rows;
}
function infoSeen() {
  try { const v = JSON.parse(localStorage.getItem(INFO_SEEN_KEY)); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
const infoLang = () => document.documentElement.lang || 'en';
function infoChanged() {   // keys of the rows new or changed since the help was last opened in this language
  const seen = infoSeen()[infoLang()];
  const old = seen && typeof seen === 'object' ? seen : {};   // an older format (one hash for all): every row counts as new
  return Object.entries(infoRows()).filter(([k, r]) => old[k] !== r[2]).map(([k]) => k);
}
function markInfoSeen() {
  const rows = Object.fromEntries(Object.entries(infoRows()).map(([k, r]) => [k, r[2]]));
  try { localStorage.setItem(INFO_SEEN_KEY, JSON.stringify({ ...infoSeen(), [infoLang()]: rows })); } catch {}
}
{
  const seen = infoSeen();
  if (!(infoLang() in seen) && Object.keys(seen).length) markInfoSeen();   // seen in another language: take this one as seen
  else if (infoChanged().length) el.infoBtn.classList.add('blink');
}
el.infoBtn.addEventListener('click', () => {
  fillInfo();
  const changed = new Set(infoChanged()), rows = infoRows();
  for (const [k, [dt, dd]] of Object.entries(rows)) for (const n of [dt, dd]) n.classList.toggle('new', changed.has(k));
  el.infoDialog.showModal();
  el.infoClose.focus();
  el.infoBtn.classList.remove('blink');
  markInfoSeen();
});
el.infoClose.addEventListener('click', () => el.infoDialog.close());
el.infoDialog.addEventListener('click', (e) => { if (e.target === el.infoDialog) el.infoDialog.close(); });   // backdrop click

// ---------- Embedding (home page) ----------
const EMBEDDED = window.parent !== window;
if (EMBEDDED) document.documentElement.classList.add('embedded');

function report() {
  if (!EMBEDDED) return;
  const info = loaded || trackName ? `${trackName}${state.speed !== 100 ? ` · ${state.speed}%` : ''}${state.transpose ? ` · ${state.transpose > 0 ? '+' : '−'}${Math.abs(state.transpose)} ${t('stShort')}` : ''}` : t('noFile');
  parent.postMessage({ type: 'status', app: 'player', key: trackKey, playing, busy: playing || recording || !!recStream || saving > 0, info: recording ? `● rec · ${info}` : info }, '*');
}
function blocked() {
  if (EMBEDDED) parent.postMessage({ type: 'blocked', app: 'player' }, '*');
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
  const a = e.data.action;
  if (a === 'toggle') toggle();
  else if (a === 'play') start();
  else if (a === 'stop') stop();
  else if (a === 'ping') report();
  else if (a === 'snapshot') {   // Playlists: the settings, for a song; the file by reference (its fingerprint), never the audio
    const file = trackKey ? { key: trackKey, name: trackName, duration: Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) / 1000 : null } : null;
    parent.postMessage({ type: 'snapshot', app: 'player', id: e.data.id, data: { file, speed: state.speed, transpose: state.transpose, track: trackKey ? trackSnapshot() : null, fileName: curFile ? curFile.name : '', unsaved: !!(curFile && takeUnsaved) } }, '*');
  }
  else if (a === 'setTracks' && Array.isArray(e.data.tracks)) {   // Playlists' import: files' markers, loop and grid
    setTracks(e.data.tracks);
    parent.postMessage({ type: 'setTracks', app: 'player', id: e.data.id }, '*');
  }
  else if (a === 'apply') applySong(e.data).then((status) => parent.postMessage({ type: 'applied', app: 'player', id: e.data.id, status }, '*'));
  else if (a === 'audio') {   // Playlists: the open track's audio, for a song's preview and storage in Playlists
    const ok = curFile && trackKey && trackKey === e.data.key;
    parent.postMessage({ type: 'audio', app: 'player', id: e.data.id, blob: ok ? curFile : null }, '*');
  }
  else if (a === 'prf') {   // Playlists: the .1pr of the open track (audio + practice data), for the song whose file it is
    const ok = curFile && trackKey && trackKey === e.data.key;
    const base = (typeof e.data.name === 'string' ? e.data.name : '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || trackName || 'track';   // the name the user chose
    parent.postMessage({ type: 'prf', app: 'player', id: e.data.id, blob: ok ? packPrf(curFile) : null, name: ok ? `${base}.1pr` : '' }, '*');
  }
  else if (a === 'exportDialog') { openDownloadDialog(); parent.postMessage({ type: 'exportDialog', app: 'player', id: e.data.id, ok: !!curFile }, '*'); }   // Playlists: the Download dialog (audio or .1pr) of the open track
  else if (a === 'fileKey') {   // Playlists: the fingerprint of a picked file (a .1pr: of its audio), to know it is the song's
    (async () => {
      let key = '';
      try { const audio = /\.1pr$/i.test(e.data.file?.name || '') ? (await unpackPrf(e.data.file))?.audio : e.data.file; if (audio) key = await fingerprint(audio); } catch {}
      parent.postMessage({ type: 'fileKey', app: 'player', id: e.data.id, key }, '*');
    })();
  }
  else if (a === 'takeSave') {   // Playlists: save the open (unsaved) recording as audio or .1pr, downloaded from the shell; its file name, with extension
    const ok = !!curFile, prf = e.data.format === 'prf';
    if (ok) takeUnsaved = false;   // both formats contain the audio
    parent.postMessage({ type: 'takeSave', app: 'player', id: e.data.id, blob: ok ? (prf ? packPrf(curFile) : curFile) : null, name: ok ? (prf ? `${trackName || 'track'}.1pr` : curFile.name) : '' }, '*');
  }
  else if (a === 'countinEnd' && Number.isFinite(e.data.at)) countInEnd(e.data.at);
  else if (a === 'volume' && Number.isFinite(e.data.value)) { audio.volume = Math.min(1, Math.max(0, e.data.value)); LoopEngine.setVolume(audio.volume); }   // audio.volume is ignored by iOS Safari
});

// ---------- Playlists: applying a song ----------
// Practice data of files (by fingerprint) into the per-file memory (validated by syncTrack when read), shown at once
// if it is the open track's.
function setTracks(tracks) {
  persistTrack();   // the current track first, so that it does not overwrite this afterwards
  const files = readFiles();
  for (const { key, name, track } of tracks) files[key] = { ...files[key], ...track, name: files[key]?.name || name, used: Date.now() };
  writeFiles(files);
  if (trackSynced && tracks.some((x) => x.key === trackKey)) reloadTrack();
}
// the open track: drop what it shows and restore what the memory holds
function reloadTrack() {
  markers = []; markerSeq = 1; markerKey = ''; loopA = loopB = null; startMark = null; beatGrid = null;
  trackSynced = false;
  syncTrack();
  renderLoop(); drawWave();
}
// A song's copy of the player (the snapshot command's data): speed, transpose and its file (known by fingerprint, never
// stored). A copy made by an older version may also hold the A-B loop, markers, start mark and beat grid: they are
// written into the per-file memory only if it has nothing for the file (what it has is newer), and restored by syncTrack.
// The file is the one open, or one the user picked for the song (`file`: its audio, or a .1pr holding it), checked by fingerprint; noAudio: only speed and transpose.
// Answers ok, noAudio, needFile (another track is open), other (the picked file holds other audio) or error.
async function applySong({ data, file, noAudio }) {
  try {
    const f = data?.file;
    const rest = () => {
      if (Number.isFinite(data.speed)) setSpeed(data.speed);
      if (Number.isFinite(data.transpose)) {
        if (!Number.isInteger(data.transpose) && !state.transposeFine) state.transposeFine = true;   // a quarter tone
        setTranspose(data.transpose);
      }
    };
    if (!f || typeof f.key !== 'string') { rest(); return 'ok'; }
    if (noAudio) { rest(); return 'noAudio'; }   // the song's file is not at hand: only what needs no audio
    const track = {};
    if (data.track && typeof data.track === 'object') for (const k of PRF_KEYS) if (k !== 'metro' && k in data.track) track[k] = data.track[k];   // the song's own metronome copy decides the tempo
    const hasTrack = Object.keys(track).length > 0;   // a song copy that only names the file keeps the file's own memory as it is
    const remember = (k) => {
      if (!hasTrack) return;
      persistTrack();   // the current track first, so that it does not overwrite this afterwards
      const files = readFiles();
      if (files[k]) return;
      files[k] = { ...track, name: typeof f.name === 'string' ? f.name : '', used: Date.now() };
      writeFiles(files);
    };
    if (file) {
      const audioFile = /\.1pr$/i.test(file.name) ? (await unpackPrf(file))?.audio : file;
      if (!audioFile || await fingerprint(audioFile) !== f.key) return 'other';
      remember(f.key);
      openFile(audioFile);
      rest();
      return 'ok';
    }
    if (!loaded || trackKey !== f.key) return 'needFile';
    if (!hasTrack) { rest(); return 'ok'; }
    remember(trackKey);
    reloadTrack();
    rest();
    return 'ok';
  } catch { return 'error'; }
}

// ---------- Language ----------
// Static text is switched by i18n.js; re-render what is built here.
I18N.onChange(() => {
  renderPlay();
  renderRec();
  renderLoop();
  renderTranspose();
  renderLoopPause();
  renderIntro();
  renderSpeedUp();
  speedStep();
  markerKey = '';   // relabel the markers
  drawWave();
  if (el.normDialog.open) renderNorm();
  if (!canRecord) recMessage(t('recUnsupported'));
  report();
});

// ---------- Theme ----------
// theme.js switched <html data-theme>: drop the cached canvas colours and redraw.
window.addEventListener('themechange', () => {
  colors = normColors = null;
  pwKey = '';
  drawWave();
  if (el.normDialog.open) renderNorm();
});

// ---------- Init ----------
load();
speedStep();
renderTranspose();
renderLoopPause();
renderLoopZoom();
renderIntro();
renderMetroBpm();
renderEnabled();
renderTime();
renderPlay();
report();
// Reopen the audio that was loaded last time (unless something was opened in the meantime).
recallAudio().then((r) => {
  if (r?.blob && !trackName && !recording) openFile(new File([r.blob], r.name || 'audio', { type: r.type || r.blob.type }), !!r.isTake, true);
}).catch(() => {});
