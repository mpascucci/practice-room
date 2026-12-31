// Renders the metronome's clicks for one pass of a loop, to be mixed into the loop's buffer (see loopengine.js): the
// clicks then loop with the audio, sample-exact, and the metronome app is not involved. The sounds are the metronome's
// own (same synthesis, same samples from ../metronome/sounds/): keep them in step with metronome/app.js (click(),
// sineClick(), percHit()).
//
// cfg: { mode, normalMidi, accentMidi, noteLen, timbre, perc,   the metronome's sound settings
//        beat,      real length of a beat in seconds (at the loop's speed)
//        first,     seconds from the start of the pass to its first beat
//        idx0,      index (in one pass of the measures) of that beat
//        states }   every beat of one pass of the measures: 'silent' | 'normal' | 'accent'
const ClickTrack = (() => {
  const BRASS = [0.8, 1, 0.9, 0.75, 0.6, 0.5, 0.4, 0.3, 0.22, 0.16, 0.12, 0.09, 0.07];
  const ATTACK = 0.003, MIN_NOTE = 0.04;
  const PLUCK_BODY_DB = 20, PLUCK_TAIL_DB = 20, PLUCK_TAIL_RATIO = 1, PLUCK_MAX_TAIL = 0.5, PLUCK_FADE = 0.03;
  const PERC_FILES = { pier: { low: 'pier_PAN.flac', high: 'pier_TA.flac' } };   // sets not using low.flac / high.flac
  const TAIL = 1.5;   // s rendered past the end of the pass: a click that rings over the end is folded back onto the start
  const freqOfMidi = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const raw = {};   // url -> Promise<ArrayBuffer | null>
  function fetchRaw(set, kind) {
    const url = `../metronome/sounds/${set}/${PERC_FILES[set]?.[kind] ?? kind + '.flac'}`;
    return (raw[url] ??= fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));
  }

  function sineClick(c, time, accent) {
    const osc = c.createOscillator(), gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 1760 : 1100, time);
    const peak = accent ? 0.9 : 0.6;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + (accent ? 0.08 : 0.05));
    osc.connect(gain).connect(c.destination);
    osc.start(time);
    osc.stop(time + 0.1);
  }
  function percHit(c, time, accent, bufs) {
    const buf = bufs[accent ? 'low' : 'high'];
    if (!buf) return;
    const src = c.createBufferSource(), gain = c.createGain();
    src.buffer = buf;
    gain.gain.value = accent ? 1 : 0.85;
    src.connect(gain).connect(c.destination);
    src.start(time);
  }
  let brassWave = null;
  function note(c, time, accent, cfg) {
    if (!brassWave) {
      const re = new Float32Array(BRASS.length + 1), im = new Float32Array(BRASS.length + 1);
      BRASS.forEach((v, k) => { im[k + 1] = v; });
      brassWave = { re, im };
    }
    const dur = Math.max(MIN_NOTE, cfg.beat * cfg.noteLen);
    const osc = c.createOscillator(), gain = c.createGain();
    osc.setPeriodicWave(c.createPeriodicWave(brassWave.re, brassWave.im));
    const f = freqOfMidi(accent ? cfg.accentMidi : cfg.normalMidi);
    osc.frequency.setValueAtTime(f, time);
    const peak = accent ? 0.5 : 0.35;
    const end = time + dur;
    gain.gain.setValueAtTime(0.0001, time);
    if (cfg.timbre === 'brass') {   // sustained: short attack, flat body, quick release, filter opening on the attack
      const att = Math.min(0.012, dur * 0.3), rel = Math.min(0.035, dur * 0.4);
      gain.gain.linearRampToValueAtTime(peak, time + att);
      gain.gain.setValueAtTime(peak, end - rel);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.7;
      lp.frequency.setValueAtTime(f * 2, time);
      lp.frequency.exponentialRampToValueAtTime(Math.min(f * 14, 18000), time + att * 2.5);
      osc.connect(lp).connect(gain);
      gain.connect(c.destination);
      osc.start(time);
      osc.stop(time + dur + 0.02);
    } else {   // plucked: instant attack, exponential body, slower tail
      const db = (x) => 10 ** (-x / 20);
      const tail = Math.min(dur * PLUCK_TAIL_RATIO, PLUCK_MAX_TAIL), ring = dur + tail;
      gain.gain.linearRampToValueAtTime(peak, time + ATTACK);
      gain.gain.exponentialRampToValueAtTime(peak * db(PLUCK_BODY_DB), end);
      gain.gain.exponentialRampToValueAtTime(peak * db(PLUCK_BODY_DB + PLUCK_TAIL_DB), time + ring);
      gain.gain.linearRampToValueAtTime(0, time + ring + PLUCK_FADE);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(time);
      osc.stop(time + ring + PLUCK_FADE + 0.01);
    }
  }

  // The clicks of one pass of `len` samples at sample rate sr (mono Float32Array, to be added to every channel).
  async function render(cfg, sr, len) {
    const total = len + Math.round(TAIL * sr);
    const off = new OfflineAudioContext(1, total, sr);
    const bufs = {};
    if (cfg.mode === 'percussion') {
      // 'low' / 'high' are percHit's names for the accent / normal beat; each plays its own 'set:hit'
      for (const [kind, sound] of [['low', cfg.perc.accent], ['high', cfg.perc.normal]]) {
        const ab = await fetchRaw(...sound.split(':'));
        if (ab) { try { bufs[kind] = await off.decodeAudioData(ab.slice(0)); } catch { /* that drum stays silent */ } }
      }
    }
    const end = len / sr, n = cfg.states.length;
    if (cfg.mode !== 'mute' && n && cfg.beat > 0.02) {
      for (let k = 0; ; k++) {
        const t = cfg.first + k * cfg.beat;
        if (t >= end - cfg.beat - 0.03) break;   // the last beat before B is left out (it would crowd the beat 1 of the next pass)
        const s = cfg.states[(cfg.idx0 + k) % n];
        if (s === 'silent') continue;
        const accent = s === 'accent';
        if (cfg.mode === 'click') sineClick(off, t, accent);
        else if (cfg.mode === 'percussion') percHit(off, t, accent, bufs);
        else note(off, t, accent, cfg);
      }
    }
    const y = (await off.startRendering()).getChannelData(0), out = new Float32Array(len);
    for (let i = 0; i < total; i++) out[i % len] += y[i];
    return out;
  }
  return { render };
})();
