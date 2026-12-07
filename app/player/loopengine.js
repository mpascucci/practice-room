// Gapless A-B loop player (Web Audio). The loop is rendered once (speed and pitch applied, WSOLA, see wsola.js) into
// an AudioBuffer that is then looped by the audio hardware clock: no seek, no polling, no gap at the wrap.
//
// A "unit" is { from, b, speed, pitch }: the part of the track that repeats (from = A, or the intro's start), its end,
// speed as a ratio (1 = 100%) and the pitch ratio. The engine keeps its own copy of the unit it plays, so moving A
// or B in the app doesn't change what is playing until the next seam (swapAtSeam) or a restart (start).
//
// Rendered buffers are cached by unit (a few of them), rendered in a Worker when possible.
const LoopEngine = (() => {
  const MARGIN = 1;              // seconds of track kept around a loop when it is sent to the renderer (stretch context)
  const FADE = 0.004;            // s, cross-fade between two sources (restart, jump)
  const CACHE_MAX = 4;
  const key = (u) => `${u.from}|${u.b}|${u.speed}|${u.pitch}|${u.clk || ''}`;   // clk: the metronome's clicks mixed into the loop (JSON, see clicktrack.js), or none

  let data = null;               // { chs: Float32Array[], sr } decoded track
  let ctx = null, master = null; // AudioContext and its volume node
  let volume = 1;
  let cur = null;                // the playing unit: { u, buf, len, src, gain, phase0, k, next }
  let carry = 0;                 // seams crossed by a swap, not yet reported
  const done = new Map();        // key -> AudioBuffer
  const busy = new Map();        // key -> Promise<boolean> (render running)
  const bad = new Set();         // keys whose render failed: not retried

  // ----- rendering -----
  let worker = null, workerOff = typeof Worker === 'undefined', reqId = 0;
  const waiting = new Map();     // id -> { resolve, job }
  function getWorker() {
    if (worker || workerOff) return worker;
    try {
      worker = new Worker('wsola-worker.js');
      worker.onmessage = (e) => { const w = waiting.get(e.data.id); if (w) { waiting.delete(e.data.id); w.resolve(e.data.out); } };
      worker.onerror = () => {   // can't run (file://, blocked): do the pending jobs here, and all later ones
        workerOff = true; worker = null;
        const jobs = [...waiting.values()]; waiting.clear();
        for (const w of jobs) w.resolve(safeRender(w.job));
      };
    } catch { workerOff = true; worker = null; }
    return worker;
  }
  const safeRender = (job) => { try { return Wsola.renderLoop(job.chs, job.sr, job.a, job.b, job.speed, job.pitch); } catch { return null; } };
  function renderPcm(u) {
    const { chs, sr } = data;
    const s0 = Math.max(0, Math.floor((u.from - MARGIN) * sr)), s1 = Math.min(chs[0].length, Math.ceil((u.b + MARGIN) * sr));
    const job = { chs: chs.map((x) => x.slice(s0, s1)), sr, a: u.from - s0 / sr, b: u.b - s0 / sr, speed: u.speed, pitch: u.pitch };
    const w = getWorker();
    if (!w) return new Promise((res) => setTimeout(() => res(safeRender(job)), 0));
    return new Promise((resolve) => {
      const id = ++reqId;
      waiting.set(id, { resolve, job });
      try { w.postMessage({ id, ...job }); }   // copied, not transferred: the job is kept for the main-thread fallback
      catch { waiting.delete(id); resolve(safeRender(job)); }
    });
  }
  function trim() {
    for (const k of done.keys()) {
      if (done.size <= CACHE_MAX) break;
      if (cur && (k === key(cur.u) || (cur.next && k === key(cur.next.u)))) continue;
      done.delete(k);
    }
  }

  // ----- public: data and rendering -----
  function setData(chs, sr) { clear(); data = chs && chs.length ? { chs, sr } : null; }
  function clear() { stop(); done.clear(); busy.clear(); bad.clear(); data = null; }
  const has = () => !!data;
  const ready = (u) => done.has(key(u));
  // Render u (once). Resolves true when its buffer is ready.
  function prepare(u) {
    if (!data || !(u.b - u.from > 0.05)) return Promise.resolve(false);
    const k = key(u);
    if (done.has(k)) return Promise.resolve(true);
    if (bad.has(k)) return Promise.resolve(false);
    if (busy.has(k)) return busy.get(k);
    const mine = data;
    const p = renderPcm(u).then(async (out) => {
      if (data !== mine) { busy.delete(k); return false; }   // the track changed meanwhile
      if (!out || !out[0] || !out[0].length) { busy.delete(k); bad.add(k); return false; }
      if (u.clk) {   // the metronome's clicks, rendered for one pass and added to every channel
        const ck = await ClickTrack.render(JSON.parse(u.clk), mine.sr, out[0].length);
        for (const ch of out) for (let i = 0; i < ck.length; i++) ch[i] += ck[i];
        if (data !== mine) { busy.delete(k); return false; }
      }
      busy.delete(k);
      const c = ensureCtx();
      const buf = c.createBuffer(out.length, out[0].length, mine.sr);
      out.forEach((x, i) => buf.copyToChannel(x, i));
      done.set(k, buf);
      trim();
      return true;
    }).catch(() => { busy.delete(k); bad.add(k); return false; });
    busy.set(k, p);
    return p;
  }

  // ----- public: context (create it inside a user gesture) -----
  function ensureCtx() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      try { ctx = new C(data ? { sampleRate: data.sr } : undefined); } catch { ctx = new C(); }   // the track's rate: no resampling of the rendered loop by us
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    return ctx;
  }
  async function unlock() {
    try { const c = ensureCtx(); if (c.state !== 'running') await c.resume(); return c.state === 'running'; } catch { return false; }
  }
  const running = () => !!ctx && ctx.state === 'running';
  function resume() { if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {}); }
  function setVolume(v) { volume = v; if (master) master.gain.value = v; }

  // ----- public: playing -----
  function makeSource(buf, when, offset, fadeIn) {
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buf; src.loop = true;
    if (fadeIn) { gain.gain.setValueAtTime(0, when); gain.gain.linearRampToValueAtTime(1, when + FADE); }
    src.connect(gain).connect(master);
    src.start(when, offset);
    return { src, gain };
  }
  function kill(s, when) {   // fade out and stop
    if (!s) return;
    try {
      s.gain.gain.cancelScheduledValues(when);
      s.gain.gain.setValueAtTime(s.gain.gain.value, when);
      s.gain.gain.linearRampToValueAtTime(0, when + FADE);
      s.src.stop(when + FADE + 0.005);
    } catch {}
    s.src.onended = () => { try { s.src.disconnect(); s.gain.disconnect(); } catch {} };
  }
  // Play unit u (rendered) from track position pos (clamped into the unit). Replaces what plays, cross-faded.
  function start(u, pos) {
    const buf = done.get(key(u));
    if (!buf || !running()) return false;
    const now = ctx.currentTime, len = buf.duration;
    const off = Math.min(len - 0.001, Math.max(0, (pos - u.from) / u.speed));
    const old = cur;
    if (old) { kill(old, now); if (old.next) kill(old.next, now); }
    const s = makeSource(buf, now, off, !!old);
    cur = { u: { ...u }, buf, len, src: s.src, gain: s.gain, phase0: now - off, t0: now, k: 0, next: null };
    carry = 0;
    return true;
  }
  // A new unit (other A / B) that starts exactly at the next seam; the current one plays until then.
  function swapAtSeam(u) {
    const buf = done.get(key(u));
    if (!cur || !buf || !running()) return false;
    if (cur.next) { if (key(cur.next.u) === key(u)) return true; kill(cur.next, ctx.currentTime); cur.next = null; }
    if (key(cur.u) === key(u)) return true;
    tidy();
    const now = ctx.currentTime;
    let n = Math.floor((now - cur.phase0) / cur.len) + 1;
    if (cur.phase0 + n * cur.len - now < 0.03) n++;   // too close to schedule safely: the one after
    const at = cur.phase0 + n * cur.len;
    const s = makeSource(buf, at, 0, false);
    try { cur.src.stop(at); } catch {}
    cur.next = { u: { ...u }, buf, len: buf.duration, src: s.src, gain: s.gain, phase0: at, t0: at, k: 0, seamIndex: n };
    return true;
  }
  // The scheduled swap happened (its time has come): the new unit is the playing one.
  const latency = () => Math.min(0.5, ctx.outputLatency || ctx.baseLatency || 0);
  function tidy() {
    if (!cur || !cur.next || ctx.currentTime - latency() < cur.next.phase0) return;   // promoted when it is heard, not when it starts
    const nx = cur.next;
    carry += nx.seamIndex - cur.k;
    nx.k = Math.floor((ctx.currentTime - nx.phase0) / nx.len);
    cur = nx; cur.next = null;
  }
  // Move to track position pos inside the playing unit (same buffer).
  function jump(pos) {
    if (!cur) return false;
    return start(cur.u, pos);
  }
  // Track position now (null when nothing plays). Output latency is taken off so the playhead matches what is heard.
  function pos() {
    if (!cur) return null;
    tidy();
    const t = Math.max(cur.t0, ctx.currentTime - latency()) - cur.phase0;   // not before the source's own start
    const bt = ((t % cur.len) + cur.len) % cur.len;
    return cur.u.from + bt * cur.u.speed;
  }
  // Number of times the loop wrapped since the last call (a swap seam counts).
  function seamsCrossed() {
    if (!cur) return 0;
    tidy();
    const k = Math.floor((ctx.currentTime - cur.phase0) / cur.len), n = Math.max(0, k - cur.k) + carry;
    cur.k = Math.max(cur.k, k);
    carry = 0;
    return n;
  }
  function stop() {
    if (!cur) return null;
    const p = pos();
    const now = ctx.currentTime;
    kill(cur, now); if (cur.next) kill(cur.next, now);
    cur = null; carry = 0;
    return p;
  }
  const unit = () => { if (cur) tidy(); return cur ? { ...cur.u } : null; };          // the playing unit
  const pendingUnit = () => { if (cur) tidy(); return cur && cur.next ? { ...cur.next.u } : null; };
  const playing = () => !!cur;

  return { setData, clear, has, ready, prepare, unlock, running, resume, setVolume, start, swapAtSeam, jump, pos, seamsCrossed, stop, unit, pendingUnit, playing };
})();
