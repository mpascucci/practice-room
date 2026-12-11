// Ear training, Dynamics tab: the microphone level as an old LED bar, with the dynamic markings as its scale, and their
// calibration. Its own scope (the page's scripts share one global scope, and app.js has its own microphone): only
// `Dyn` is global. Loaded before app.js; it uses app.js's audio(), ctx and savePrefs() only once the page runs.
// A vertical LED bar (DYN_SEGMENTS segments, dyn.min..dyn.max of the microphone's RMS level, dBFS) with the dynamic
// markings as its scale, each at its level (dyn.marks: by default DYN_DEFAULT, only approximate, the microphone and its
// distance being unknown; after a calibration, pp and ff as measured and the others evenly between; pp and ff at
// DYN_EDGE from the bar's ends). The level rises at once and falls back by DYN_FALL_DB per second; the peak is
// held for DYN_HOLD_MS, then falls the same way. The microphone: its button (#dynMic, Dynamics only), opened raw (no
// echo cancellation, noise suppression or gain control, as Tonal grades'); off when leaving the tab or the page.
const Dyn = (() => {
  const DYN_SEGMENTS = 30, DYN_FALL_DB = 24, DYN_HOLD_MS = 1200, DYN_EDGE = 0.05;   // pp and ff at 5 % and 95 % of the bar
  const MARKS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];
  const DYN_DEFAULT = { pp: -60, ff: -20 };   // the markings 8 dB apart
  let dyn = null;   // { pp, ff, min, max, marks: [dB per marking] }
  const dynFrac = (db) => Math.min(1, Math.max(0, (db - dyn.min) / (dyn.max - dyn.min)));
  const dynLeds = document.getElementById('dynLeds'), micBtn = document.getElementById('dynMic'), dynMsg = document.getElementById('dynMsg');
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

  // Calibration (#calibBtn opens #calDialog, in steps: its elements are shown when their data-steps lists the step):
  // intro (what will happen; OK turns the microphone on), ff (the player's loudest note), pp (the softest), done (the
  // result: the scale set from them and saved; or why not, with Repeat: pp and ff less than CAL_MIN_DB apart, or no
  // microphone). ff and pp: a CAL_MS countdown (3 2 1, nothing measured), then PLAY! for CAL_MS, the levels measured
  // meanwhile. Each level is the median of the louder half of the levels heard (so a late start or a breath does not
  // count). Cancel, Esc or closing the dialog, and the microphone off, stop it.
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
      if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach((tr) => tr.stop()); mic.src.disconnect(); mic = null; }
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
    if (micBtn.getAttribute('aria-pressed') !== 'true') { stream.getTracks().forEach((tr) => tr.stop()); return; }   // turned off while asking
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

  return {
    setMic,
    listening: () => !!mic,
    toggleMic: () => setMic(micBtn.getAttribute('aria-pressed') !== 'true'),
    // Saved in ear:v1 as `dynamics`: [pp, ff], or nothing for the default.
    saved: () => (dyn.pp === DYN_DEFAULT.pp && dyn.ff === DYN_DEFAULT.ff ? undefined : [dyn.pp, dyn.ff]),
    restore(v) { if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[1] - v[0] >= CAL_MIN_DB) setDynamics(v[0], v[1]); },
  };
})();
