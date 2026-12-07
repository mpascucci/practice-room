// WSOLA time-stretch + pitch shift (no dependencies). Pure functions, usable on the page, in a Worker, or in Node.
//
// renderLoop(channels, sr, a, b, speed, pitch) -> Float32Array[]
//   channels: decoded audio (one Float32Array per channel); a, b: loop ends in seconds;
//   speed: playback speed (1 = same); pitch: frequency ratio (1 = same, 2^(n/12) for n semitones).
//   Returns exactly round((b-a)*sr/speed) samples per channel, ready to loop: the end is cross-faded into the
//   start with the audio that follows B, so wrapping from the last sample to the first is continuous.
//
// Method: the signal is stretched by tau = speed/pitch with WSOLA (Hann windows, 50% overlap, each window shifted
// within +-search ms to where it best continues the previous one, found on a mono mix and applied to every
// channel so the stereo image stays intact), then resampled by `pitch` (cubic) to get the final speed and pitch.
(function (root) {
  const WIN_MS = 25, SEARCH_MS = 12, XFADE_MS = 4, DEC = 4;

  function hann(n) {   // periodic: overlap-add at 50% sums to exactly 1
    const w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    return w;
  }

  // WSOLA of `chs` (equal-length channels) by tempo tau (>1 = shorter). Returns channels of length ~ n / tau.
  function stretch(chs, sr, tau) {
    const n = chs[0].length, nch = chs.length;
    const W = 2 * Math.round(sr * WIN_MS / 2000), Hs = W / 2, S = Math.round(sr * SEARCH_MS / 1000);
    const Ha = Hs * tau, win = hann(W);
    const outLen = Math.max(W, Math.round(n / tau));
    const out = chs.map(() => new Float32Array(outLen + 2 * W));
    // analysis signal: mono mix, and a decimated copy for the coarse search
    const mono = new Float32Array(n);
    for (let c = 0; c < nch; c++) { const x = chs[c]; for (let i = 0; i < n; i++) mono[i] += x[i] / nch; }
    const dn = Math.floor(n / DEC), dm = new Float32Array(dn);
    for (let i = 0; i < dn; i++) { let s = 0; for (let k = 0; k < DEC; k++) s += mono[i * DEC + k]; dm[i] = s / DEC; }
    const at = (x, i) => (i >= 0 && i < x.length ? x[i] : 0);

    // normalised cross-correlation of x[c..c+len) with the target t (index into the same array)
    const corr = (x, c, t, len, step) => {
      let xy = 0, xx = 1e-9, yy = 1e-9;
      for (let i = 0; i < len; i += step) { const a = at(x, c + i), b = at(x, t + i); xy += a * b; xx += a * a; yy += b * b; }
      return xy / Math.sqrt(xx * yy);
    };

    let prev = 0;   // input position of the previous window
    const frames = Math.ceil(outLen / Hs) + 1;
    for (let k = 0; k < frames; k++) {
      let pos;
      if (k === 0) pos = 0;
      else {
        const nominal = Math.round(k * Ha), target = prev + Hs;   // target: where the previous window naturally continues
        // coarse search on the decimated signal
        const lo = Math.max(-nominal, -S), hi = S;
        let best = 0, bestC = -2;
        const dT = Math.round(target / DEC), dLen = Math.round(Hs / DEC);
        for (let d = Math.ceil(lo / DEC); d <= Math.floor(hi / DEC); d++) {
          const c = corr(dm, Math.round(nominal / DEC) + d, dT, dLen, 1);
          if (c > bestC) { bestC = c; best = d * DEC; }
        }
        // fine search around the coarse optimum, on the full-rate mono
        let bestF = best, bestFC = -2;
        for (let d = best - DEC; d <= best + DEC; d++) {
          if (nominal + d < 0 || d < -S || d > S) continue;
          const c = corr(mono, nominal + d, target, Hs, 2);
          if (c > bestFC) { bestFC = c; bestF = d; }
        }
        pos = nominal + bestF;
      }
      const o = k * Hs;
      for (let c = 0; c < nch; c++) {
        const x = chs[c], y = out[c];
        for (let i = 0; i < W; i++) { const p = pos + i; if (p >= 0 && p < n) y[o + i] += x[p] * win[i]; }
      }
      prev = pos;
    }
    return out.map((y) => y.subarray(0, outLen));
  }

  // cubic (Catmull-Rom) resampling: reads the input `ratio` samples per output sample
  function resample(x, ratio, outLen) {
    const y = new Float32Array(outLen), n = x.length;
    for (let i = 0; i < outLen; i++) {
      const p = i * ratio, j = Math.floor(p), f = p - j;
      const a = j > 0 ? x[j - 1] : 0, b = j < n ? x[j] : 0, c = j + 1 < n ? x[j + 1] : 0, d = j + 2 < n ? x[j + 2] : 0;
      y[i] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
    return y;
  }

  // r = len samples of y from s, with the head cross-faded with what follows the end (y[s+len...]): the loop's end then
  // runs into its start without a jump
  function seamed(y, s, len, xf) {
    const r = new Float32Array(len);
    for (let i = 0; i < len; i++) r[i] = y[s + i] || 0;
    for (let i = 0; i < Math.min(xf, len); i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * (i + 0.5) / xf);
      r[i] = r[i] * g + (y[s + len + i] || 0) * (1 - g);
    }
    return r;
  }

  function renderLoop(channels, sr, a, b, speed, pitch) {
    const len = Math.round((b - a) * sr / speed), n = channels[0].length;
    const ia = Math.round(a * sr), ib = Math.round(b * sr);
    const xf = Math.round(sr * XFADE_MS / 1000);
    if (Math.abs(speed - 1) < 1e-6 && Math.abs(pitch - 1) < 1e-6) return channels.map((x) => seamed(x, ia, ib - ia, xf));   // no processing, only the seam
    // context: before A and after B, enough for the WSOLA search range + one window and for the cross-fade tail
    const ctx = Math.round(sr * (WIN_MS + 2 * SEARCH_MS) / 1000) + 2 * xf;
    const c0 = Math.max(0, ia - ctx * Math.ceil(Math.max(1, speed / pitch) + 1)), c1 = Math.min(n, ib + ctx * Math.ceil(Math.max(1, speed / pitch) + 1) + Math.round(xf * speed));
    const tau = speed / pitch;
    const st = stretch(channels.map((x) => x.subarray(c0, c1)), sr, tau);
    const out = st.map((x) => resample(x, pitch, Math.floor(x.length / pitch) - 2));
    const s = Math.round((ia - c0) / speed);   // a in output samples (stretch+resample maps input t to t/speed)
    return out.map((y) => seamed(y, s, len, xf));
  }

  const api = { renderLoop, stretch, resample };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Wsola = api;
})(typeof self !== 'undefined' ? self : this);
