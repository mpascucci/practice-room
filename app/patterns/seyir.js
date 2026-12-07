// Patterns, Seyir tab: the usual melodic path (seyir) of a Turkish maqam, drawn as a line chart: time from left to
// right, pitch from bottom to top (to scale, in commas), each note a dot with its perde name, joined by lines; the karar
// (the final, tonic) and the güçlü (the dominant) as horizontal guides. A Rast select (the pitch of the Rast perde: every
// perde follows from it, so the maqam's karar; G by default, as written) and a Maqam select on top, and a Drone toggle: the karar
// and the octave below, held. Its own scope (the page's scripts share one global scope): only `Seyir` is global.
// Loaded before app.js; it uses app.js's audio(), ctx and out (the page's sound) and savePrefs() only once the page runs.
//
// The data are plain text, read by the script at load (edit them freely): PERDE_TEXT, the perdes and their pitch;
// SEYIR_TEXT, one maqam per line. The paths are a simplified, common version of each seyir (Arel-Ezgi-Uzdilek theory).
// To add a maqam, add a line; a perde name not in PERDE_TEXT is reported in the console and the line skipped.
const Seyir = (() => {
  // One perde per line: its name, then its pitch in commas (1/53 octave) above Rast (written G).
  const PERDE_TEXT = `
    Yegâh -22
    Hüseynî aşîran -13
    Acem aşîran -9
    Irak -5
    Rast 0
    Dügâh 9
    Kürdî 13
    Dik kürdî 14
    Segâh 17
    Bûselik 18
    Çârgâh 22
    Nîm hicaz 26
    Hicaz 27
    Nevâ 31
    Hüseynî 40
    Acem 44
    Eviç 48
    Mâhur 49
    Gerdaniye 53
    Muhayyer 62
    Tîz bûselik 71
    Tîz çârgâh 75
  `;
  // One maqam per line: maqam | karar (the final) | güçlü (the dominant) | the seyir, perde names separated by commas.
  // Lines starting with # are comments.
  const SEYIR_TEXT = `
    # ascending: the Rast pentachord, Eviç going up, Acem coming down
    Rast | Rast | Nevâ | Rast, Dügâh, Segâh, Çârgâh, Nevâ, Hüseynî, Nevâ, Hüseynî, Eviç, Gerdaniye, Acem, Nevâ, Çârgâh, Segâh, Dügâh, Rast, Irak, Rast
    # ascending: the Uşşak tetrachord, the Bûselik pentachord on Nevâ
    Uşşak | Dügâh | Nevâ | Dügâh, Segâh, Çârgâh, Nevâ, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Acem, Hüseynî, Nevâ, Çârgâh, Segâh, Dügâh, Rast, Dügâh
    # ascending: the Bûselik pentachord, the Kürdî tetrachord on Hüseynî
    Bûselik | Dügâh | Hüseynî | Dügâh, Bûselik, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Acem, Hüseynî, Nevâ, Hüseynî, Nevâ, Çârgâh, Bûselik, Dügâh, Rast, Dügâh
    # from Nevâ down to the Kürdî tetrachord, up to Gerdaniye, down
    Kürdî | Dügâh | Nevâ | Nevâ, Çârgâh, Kürdî, Dügâh, Kürdî, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Acem, Hüseynî, Nevâ, Çârgâh, Kürdî, Dügâh
    # descending-ascending: around Nevâ, the Hicaz tetrachord, Rast on Nevâ
    Hicaz | Dügâh | Nevâ | Nevâ, Hüseynî, Nevâ, Nîm hicaz, Dik kürdî, Dügâh, Dik kürdî, Nîm hicaz, Nevâ, Hüseynî, Eviç, Gerdaniye, Acem, Hüseynî, Nevâ, Nîm hicaz, Dik kürdî, Dügâh
    # ascending: the Nikriz pentachord, the Rast tetrachord on Nevâ
    Nikriz | Rast | Nevâ | Rast, Dügâh, Kürdî, Nîm hicaz, Nevâ, Hüseynî, Eviç, Gerdaniye, Eviç, Hüseynî, Nevâ, Nîm hicaz, Kürdî, Dügâh, Rast
    # ascending: around Çârgâh and Hicaz, up to Gerdaniye, down
    Saba | Dügâh | Çârgâh | Dügâh, Segâh, Çârgâh, Hicaz, Çârgâh, Segâh, Çârgâh, Hicaz, Hüseynî, Acem, Gerdaniye, Acem, Hüseynî, Hicaz, Çârgâh, Segâh, Dügâh
    # ascending: the Segâh pentachord (Segâh, Çârgâh, Nevâ, Hüseynî, Eviç), back down to the karar through Dügâh
    Segâh | Segâh | Nevâ | Segâh, Çârgâh, Nevâ, Çârgâh, Nevâ, Hüseynî, Eviç, Hüseynî, Nevâ, Çârgâh, Segâh, Dügâh, Rast, Dügâh, Segâh
    # ascending: the Çârgâh pentachord and tetrachord
    Çârgâh | Çârgâh | Gerdaniye | Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Muhayyer, Gerdaniye, Acem, Hüseynî, Nevâ, Çârgâh, Bûselik, Çârgâh
  `;
  // One maqam per line: maqam | its scale, perde names separated by commas, from the karar up (at least to the güçlü's
  // pentachord and beyond). All of them are marked on the chart's vertical axis, with the perdes of the seyir.
  const SCALE_TEXT = `
    Rast | Rast, Dügâh, Segâh, Çârgâh, Nevâ, Hüseynî, Eviç, Gerdaniye
    Uşşak | Dügâh, Segâh, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Muhayyer
    Bûselik | Dügâh, Bûselik, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Muhayyer
    Kürdî | Dügâh, Kürdî, Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Muhayyer
    Hicaz | Dügâh, Dik kürdî, Nîm hicaz, Nevâ, Hüseynî, Eviç, Gerdaniye, Muhayyer
    Nikriz | Rast, Dügâh, Kürdî, Nîm hicaz, Nevâ, Hüseynî, Eviç, Gerdaniye
    Saba | Dügâh, Segâh, Çârgâh, Hicaz, Hüseynî, Acem, Gerdaniye, Muhayyer
    Segâh | Segâh, Çârgâh, Nevâ, Hüseynî, Eviç, Gerdaniye
    Çârgâh | Çârgâh, Nevâ, Hüseynî, Acem, Gerdaniye, Muhayyer
  `;
  const lines = (text) => text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const PERDE = Object.fromEntries(lines(PERDE_TEXT).map((l) => { const i = l.lastIndexOf(' '); return [l.slice(0, i).trim(), +l.slice(i + 1)]; }));
  const KOMA_CENTS = 1200 / 53;
  // [{ name, karar, guclu, path: [perde names] }]
  const SCALES = Object.fromEntries(lines(SCALE_TEXT).map((l) => {
    const [name, scale] = l.split('|').map((f) => f.trim());
    return [name, scale.split(',').map((p) => p.trim()).filter(Boolean)];
  }));
  const SEYIR = lines(SEYIR_TEXT).flatMap((l) => {
    const [name, karar, guclu, path] = l.split('|').map((f) => f.trim());
    const m = { name, karar, guclu, path: (path ?? '').split(',').map((p) => p.trim()).filter(Boolean), scale: SCALES[name] ?? [] };
    const unknown = [m.karar, m.guclu, ...m.path, ...m.scale].filter((p) => !(p in PERDE));
    if (!name || !m.path.length || unknown.length) { console.warn('Seyir: skipped', name, unknown); return []; }
    return [m];
  });

  const maqamSel = document.getElementById('seyirMaqam'), rootSel = document.getElementById('seyirRoot');
  const chart = document.getElementById('seyirChart'), droneBtn = document.getElementById('drone');
  const simpleBtn = document.getElementById('seyirSimple');
  let simple = true;   // Simplified: the main notes only (simplify()); on by default
  let played = 0;   // Microphone: the notes of the shown path played so far, in order (green)
  const MIC_HOLD_MS = 1000, MIC_GAP_MS = 150, MIC_STEADY_CENTS = 30, MIC_MATCH_CENTS = 40;
  let meter = null;   // the aim bar while drawn: { ball, hold, cy, half, levels, want (MIDI of the next note) }
  const TUNE_SPAN = 100, TUNE_LATE = 70, TUNE_HIDE_MS = 250;   // cents at the bar's ends, the yellow zone; the ball's hiding
  let allNotes = true;   // All notes (#seyirAll, with the microphone): await every note of the chart, else only karars and güçlüs
  let mic = null;   // Microphone: { stream, src, analyser, buf, raf, note: { midi, from, last, done } | null } while on
  maqamSel.replaceChildren(...SEYIR.map((m, i) => new Option(m.name, i)));
  const renderRoots = () => fillSelect(rootSel, SOLFEGE.map((_, i) => [i, noteName(i)]));   // ../scales/scales.js
  renderRoots();
  const maqam = () => SEYIR[+maqamSel.value];
  // The Rast select: the pitch of the Rast perde (C3..B3; G by default, as written); every perde follows from it, so the
  // karar of the maqam: Uşşak, on Dügâh, starts on A when Rast is G.
  const rastMidi = () => 48 + +rootSel.value;
  const kararMidi = () => rastMidi() + PERDE[maqam().karar] * KOMA_CENTS / 100;

  // The name of a pitch, in the Turkish notation (Arel-Ezgi): a natural note of the Pythagorean series (commas from C: C 0,
  // D 9, E 18, F 22, G 31, A 40, B 49) and an accidental by its distance in commas (1 koma, 4 bakiye, 5 küçük mücenneb,
  // 8 büyük mücenneb), drawn by accidental() below. Given the commas above the karar (Rast's are those of its pitch
  // class); returns { name (the natural note), acc: { n (commas), up } | null, extra (a text, for a distance with no sign) }.
  const NAT = [[0, 0], [9, 2], [18, 4], [22, 5], [31, 7], [40, 9], [49, 11], [53, 0]];   // [commas from C, pitch class]
  function pitchName(c) {
    const k = ((Math.round((rastMidi() % 12) * 53 / 12) + PERDE[maqam().karar] + c) % 53 + 53) % 53;
    for (const want of [0, 5, 4, 1, 8])
      for (const [n, pc] of NAT) if (Math.abs(k - n) === want) return { name: noteName(pc), acc: want ? { n: want, up: k > n } : null, extra: '' };
    const [n, pc] = NAT.reduce((p, q) => (Math.abs(q[0] - k) < Math.abs(p[0] - k) ? q : p));   // none: the nearest natural, in commas
    return { name: noteName(pc), acc: null, extra: ` ${k > n ? '+' : '−'}${Math.abs(k - n)}` };
  }
  // The accidental's sign, an SVG group about 10 x 14 px centred on (x, y): the sharp for a rise, the flat for a fall.
  // Koma: a sharp with one stroke, the reversed flat; bakiye: the plain sharp and flat; küçük mücenneb: two heavy slanted
  // bars, a small flat; büyük mücenneb: a sharp with three strokes, a flat crossed by a bar.
  function accidental({ n, up }, x, y, cls) {
    const g = el('g', { transform: `translate(${x} ${y})`, class: `acc ${cls}` });
    const path = (d, extra = {}) => g.append(el('path', { d, ...extra }));
    if (up) {
      // strokes (vertical) and the two slanted bars: koma, one stroke and short bars; bakiye, the plain sharp; küçük
      // mücenneb, two heavy bars crossed by one slanted stroke; büyük mücenneb, three strokes
      const half = n === 1 ? 3 : 4.5;
      for (const sx of { 1: [0], 4: [-1.6, 1.6], 5: [], 8: [-2.8, 0, 2.8] }[n]) path(`M${sx} -6.5V6.5`);
      if (n === 5) path('M-1.5 -6.5L1.5 6.5');
      path(`M${-half} -1.5L${half} -4M${-half} 4.5L${half} 2`, n === 5 ? { class: 'heavy' } : {});
    } else {
      // koma: the reversed flat (a "d": the stem on the right, a small bowl); bakiye: the plain flat; küçük mücenneb:
      // a smaller flat; büyük mücenneb: a flat crossed by a bar
      const f = el('g', { transform: `scale(${n === 1 ? -1 : 1} 1) scale(${n === 5 ? 0.8 : 1})` });
      f.append(el('path', { d: n === 1 ? 'M-2 -8V5M-2 5C4 2 4 -3.5 -2 -1' : 'M-2 -8V5M-2 5C6 1 5.5 -4.5 -2 -1' }));
      if (n === 8) f.append(el('path', { d: 'M-5.5 0.5L2 -2.5M-5.5 -2.5L2 -5.5' }));
      g.append(f);
    }
    return g;
  }

  // Simplified: the main notes of a path, by its shape: the first and the last, every karar and güçlü, and the turning
  // points (where the line changes direction: its peaks and valleys); the passing notes between them are left out, and
  // a note repeated in a row once.
  function simplify(path, karar, guclu) {
    const c = path.map((p) => PERDE[p]);
    const kept = path.filter((p, i) => i === 0 || i === path.length - 1 || p === karar || p === guclu
      || Math.sign(c[i] - c[i - 1]) !== Math.sign(c[i + 1] - c[i]));
    return kept.filter((p, i) => i === 0 || p !== kept[i - 1]);
  }

  const levelsOf = (m) => [...new Set([...m.path, ...m.scale])].sort((a, b) => PERDE[a] - PERDE[b]);   // the perdes of a path, low to high
  const shown = () => { const m = maqam(); return simple ? { ...m, path: simplify(m.path, m.karar, m.guclu) } : m; };   // the path drawn

  // ---------- The chart (SVG, in pixels: redrawn when its box changes size) ----------
  const NS = 'http://www.w3.org/2000/svg';
  const el = (name, attrs, text) => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  };
  function draw() {
    const w = chart.clientWidth, h = chart.clientHeight;
    if (!w || !h) return;
    const m = shown(), karar = PERDE[m.karar];
    const pts = m.path.map((p) => PERDE[p] - karar);   // commas above the karar
    const lv = levelsOf(m).map((p) => PERDE[p] - karar);   // the scale's notes too: the axis shows them all
    const lo = Math.min(...pts, ...lv), hi = Math.max(...pts, ...lv);
    const left = 78, right = mic ? 62 : 16, top = 22, bottom = 22;   // room for the pitch names (left), the dots' labels, the aim bar (right)
    const x = (i) => left + (pts.length > 1 ? i * (w - left - right) / (pts.length - 1) : 0);
    const y = (c) => top + (hi === lo ? 0.5 : (hi - c) / (hi - lo)) * (h - top - bottom);
    const svg = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': `${m.name}: ${m.path.join(', ')}` });
    // a guide per pitch of the path, its sounding name on the left; the karar's and the güçlü's marked
    for (const p of levelsOf(m)) {
      const c = PERDE[p] - karar, cls = p === m.karar ? 'karar' : p === m.guclu ? 'guclu' : 'grid';
      svg.append(el('line', { x1: left - 6, x2: w - right, y1: y(c), y2: y(c), class: `guide ${cls}` }));
      const pn = pitchName(c);   // the accidental's sign after the note, at the axis
      svg.append(el('text', { x: left - (pn.acc ? 21 : 10), y: y(c), class: `axis ${cls}`, 'text-anchor': 'end', 'dominant-baseline': 'middle' },
        pn.name + pn.extra));
      if (pn.acc) svg.append(accidental(pn.acc, left - 15, y(c), cls));
    }
    svg.append(el('polyline', { points: pts.map((c, i) => `${x(i)},${y(c)}`).join(' '), class: 'path' }));
    // played (microphone): each edge into a played note, from the second, drawn again in green
    for (let i = 1; i < Math.min(played, pts.length); i++)
      svg.append(el('line', { x1: x(i - 1), y1: y(pts[i - 1]), x2: x(i), y2: y(pts[i]), class: 'path played' }));
    pts.forEach((c, i) => {
      const p = m.path[i];
      svg.append(el('circle', { cx: x(i), cy: y(c), r: 4.5, class: `dot ${p === m.karar ? 'karar' : p === m.guclu ? 'guclu' : ''}` }));
      // its perde name above when the line arrives from below (or starts), else below
      const up = i === 0 ? pts[1] === undefined || pts[1] <= c : pts[i - 1] <= c;
      svg.append(el('text', { x: x(i), y: y(c) + (up ? -9 : 15), class: `name${i < played ? ' played' : ''}`, 'text-anchor': 'middle' }, p));
    });
    // Microphone: the intonation aim bar, vertical, right of the plot, its centre level with the next note to play: the heard pitch as a ball, sharp above, flat below (TUNE_SPAN cents at its ends), over
    // zones green (counts, MIC_MATCH_CENTS), yellow (TUNE_LATE), red beyond; the next awaited note is the next karar
    // or güçlü. None once the path is played.
    meter = null;
    const next = mic ? nextAwaited(m) : -1;
    if (next >= 0) {
      // the aim exactly level with the next note; the bar's ends cut at the chart's edges (clip) when it is near one
      const cx = w - 32, half = Math.min(70, (h - top - bottom) / 2), cy = y(pts[next]);
      const clip = el('clipPath', { id: 'seyirMeterClip' });
      clip.append(el('rect', { x: 0, y: 1, width: w, height: h - 2 }));
      const g = el('g', { 'clip-path': 'url(#seyirMeterClip)' });
      svg.append(clip, g);
      const zone = (cents, cls) => g.append(el('rect', { x: cx - 7, width: 14, y: cy - half * cents / TUNE_SPAN, height: 2 * half * cents / TUNE_SPAN, class: `zone ${cls}` }));
      zone(TUNE_SPAN, 'red'); zone(TUNE_LATE, 'yellow'); zone(MIC_MATCH_CENTS, 'green');
      g.append(el('rect', { x: cx - 7, width: 14, y: cy - half, height: 2 * half, rx: 7, class: 'track' }));
      svg.append(el('path', { d: `M${cx - 18} ${cy}h8M${cx + 10} ${cy}h8`, class: 'aim' }), el('circle', { cx, cy, r: 10, class: 'aim' }));
      const ball = el('circle', { cx, cy, r: 6, class: 'ball', visibility: 'hidden' });
      g.append(ball);
      // the hold bar: a thin bar as long as the aim bar, on its right, filled from the bottom as the heard note is held
      // (full at MIC_HOLD_MS, when it counts)
      g.append(el('rect', { x: cx + 22, width: 4, y: cy - half, height: 2 * half, rx: 2, class: 'hold-track' }));
      const hold = el('rect', { x: cx + 22, width: 4, y: cy + half, height: 0, rx: 2, class: 'hold' });
      g.append(hold);
      // the chart's pitches (one per guide), for a heard note out of the bar: the ball goes to the nearest one
      const levels = levelsOf(m).map((p) => ({ y: y(PERDE[p] - karar), midi: kararMidi() + (PERDE[p] - karar) * KOMA_CENTS / 100 }));
      meter = { ball, hold, cy, half, levels, want: kararMidi() + (PERDE[m.path[next]] - karar) * KOMA_CENTS / 100 };
    }
    chart.replaceChildren(svg);
  }
  let tuneLast = 0;
  // The ball for a heard pitch (MIDI, or 0: none), against the next note, octave left out (taken in the octave nearest
  // to it). Within the bar (TUNE_SPAN): on its scale. Further (another note is played): it leaves the bar, level with
  // the chart's pitch nearest to the heard one; at the bar's end if that is still the awaited note.
  function showTune(midi, now) {
    if (!meter) return;
    if (!midi) { if (now - tuneLast > TUNE_HIDE_MS) meter.ball.setAttribute('visibility', 'hidden'); return; }
    tuneLast = now;
    const d = (((((midi - meter.want) % 12) + 18) % 12) - 6) * 100;   // cents, -600..600
    let cy = meter.cy - Math.max(-1, Math.min(1, d / TUNE_SPAN)) * meter.half * 0.94;
    if (Math.abs(d) > TUNE_SPAN) {
      const heardMidi = meter.want + d / 100;
      const near = meter.levels.reduce((a, b) => (Math.abs(b.midi - heardMidi) < Math.abs(a.midi - heardMidi) ? b : a));
      if (Math.abs(near.midi - meter.want) > 0.01) cy = near.y;
    }
    meter.ball.setAttribute('cy', cy);
    meter.ball.setAttribute('visibility', 'visible');
  }
  new ResizeObserver(draw).observe(chart);

  // ---------- Drone: the karar (from the Rast select) and its octave below, both an octave lower, held while the button is on ----------
  let drone = null;   // { oscs, env } while sounding
  function setDrone(on) {
    if (drone) {
      drone.env.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      for (const osc of drone.oscs) osc.stop(ctx.currentTime + 0.2);
      drone = null;
    }
    if (on) {
      audio();
      const env = ctx.createGain(), hz = 440 * 2 ** ((kararMidi() - 69) / 12);
      const wave = ctx.createPeriodicWave(new Float32Array(6), new Float32Array([0, 1, 0.5, 0.25, 0.12, 0.06]));
      const oscs = [[0.5, 0.8], [0.25, 1]].map(([f, level]) => {   // the karar, an octave down, at 80 % of the level of the octave below it
        const osc = ctx.createOscillator(), gain = new GainNode(ctx, { gain: level });
        osc.setPeriodicWave(wave);
        osc.frequency.value = hz * f;
        osc.connect(gain).connect(env);
        osc.start();
        return osc;
      });
      env.gain.setValueAtTime(0, ctx.currentTime);
      env.gain.linearRampToValueAtTime(0.075, ctx.currentTime + 0.1);
      env.connect(out);
      drone = { oscs, env };
    }
    droneBtn.setAttribute('aria-pressed', String(on));
    cutBtn.disabled = !on;   // the cut only with the drone on; off with it
    if (!on) cutBtn.setAttribute('aria-pressed', 'false');
    routeMic();   // the cut follows the drone (on / off, new karar)
  }
  droneBtn.addEventListener('click', () => setDrone(!drone));

  // ---------- Microphone: play the path, note by note ----------
  // While on (#mic), the input's pitch (YIN, as the ear training's) is followed: a note held steady (within
  // MIC_STEADY_CENTS) for MIC_HOLD_MS counts once. Only the karars and güçlüs of the shown path are awaited
  // (nextAwaited()): if the note is the next of them (within MIC_MATCH_CENTS of its pitch for the Rast select, in any
  // octave), the path is played up to it: the names turn green, and from the second the edges between them; the passing
  // notes are not awaited. Another note does nothing: wait for the right one. Dropouts shorter than MIC_GAP_MS do not
  // break a note. A new maqam, root or Simplified, or the microphone turned on again, starts from the first note.
  // The drone is heard too: with it on, use headphones (else its note may count as the karar).
  // Drone cut (filter button right of Drone, enabled with the drone): as in the ear training (../ear/app.js), the
  // microphone input goes through a steep high-pass before the analyser (a Butterworth of order 2 × CUT_STAGES: 2nd-order
  // stages with the Butterworth Qs, 72 dB/octave in all), so that the pitch detection hears the voice or instrument, not the drone from
  // the speakers. The cut-off is a minor 7th above the drone's higher note (the karar, an octave down): the notes up to
  // the karar's octave below are cut as well: answer from the karar up (any octave counts).
  const cutBtn = document.getElementById('droneCut');
  const CUT_STAGES = 6, CUT_SEMITONES = 10;
  const CUT_Q = Array.from({ length: CUT_STAGES }, (_, k) => 1 / (2 * Math.cos((2 * k + 1) * Math.PI / (4 * CUT_STAGES))));   // Q of stage k
  function routeMic() {
    if (!mic) return;
    mic.src.disconnect();
    for (const f of mic.cut) f.disconnect();
    if (cutBtn.getAttribute('aria-pressed') === 'true' && drone) {
      const hz = 440 * 2 ** ((kararMidi() - 12 - 69 + CUT_SEMITONES) / 12);
      let node = mic.src;
      for (const f of mic.cut) { f.frequency.value = hz; node = node.connect(f); }
      node.connect(mic.analyser);
    } else mic.src.connect(mic.analyser);
  }
  cutBtn.addEventListener('click', () => {
    cutBtn.setAttribute('aria-pressed', String(cutBtn.getAttribute('aria-pressed') !== 'true'));
    routeMic();
  });
  const MIC_MIN_HZ = 50, MIC_MAX_HZ = 2000, MIC_RMS_GATE = 0.01, MIC_YIN_THRESHOLD = 0.12;
  const micBtn = document.getElementById('mic');
  function yinPitch(buf, sampleRate) {   // Hz, or 0: the ear training's (../ear/app.js)
    const half = buf.length >> 1;
    const minTau = Math.max(2, Math.floor(sampleRate / MIC_MAX_HZ)), maxTau = Math.min(half - 1, Math.floor(sampleRate / MIC_MIN_HZ));
    const d = new Float32Array(maxTau + 1);
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      for (let i = 0; i < half; i++) { const v = buf[i] - buf[i + tau]; sum += v * v; }
      d[tau] = sum;
    }
    let run = 0;
    for (let tau = 1; tau <= maxTau; tau++) { run += d[tau]; d[tau] = run ? (d[tau] * tau) / run : 1; }
    let tau = -1;
    for (let t = minTau; t <= maxTau; t++) if (d[t] < MIC_YIN_THRESHOLD) { while (t + 1 <= maxTau && d[t + 1] < d[t]) t++; tau = t; break; }
    if (tau < 0) return 0;
    let better = tau;
    if (tau > 1 && tau < maxTau) { const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a - 2 * b + c; if (den) better = tau + (a - c) / (2 * den); }
    return sampleRate / better;
  }
  // The next note awaited (index into the shown path, or -1: none left): All notes, the next one; else only the karars
  // and güçlüs of the path, the passing notes between them are not.
  function nextAwaited(m = shown()) {
    for (let i = played; i < m.path.length; i++) if (allNotes || m.path[i] === m.karar || m.path[i] === m.guclu) return i;
    return -1;
  }
  // A steady note heard (MIDI, fractional): if it is the next awaited note, the path is played up to it (without All
  // notes, the passing notes before it too); after the last awaited one, the rest of the path.
  function heard(midi) {
    const m = shown(), i = nextAwaited(m);
    if (i < 0) return;
    const want = kararMidi() + (PERDE[m.path[i]] - PERDE[m.karar]) * KOMA_CENTS / 100;
    const off = ((((midi - want) % 12) + 18) % 12) - 6;   // semitones, octave left out: -6..6
    if (Math.abs(off) * 100 > MIC_MATCH_CENTS) return;
    played = i + 1;
    if (nextAwaited(m) < 0) played = m.path.length;
    draw();
  }
  function listen(now) {
    if (!mic) return;
    mic.analyser.getFloatTimeDomainData(mic.buf);
    let sum = 0;
    for (const v of mic.buf) sum += v * v;
    const f = Math.sqrt(sum / mic.buf.length) >= MIC_RMS_GATE ? yinPitch(mic.buf, ctx.sampleRate) : 0;
    const n = mic.note;
    showTune(f ? 69 + 12 * Math.log2(f / 440) : 0, now);
    if (f) {
      const midi = 69 + 12 * Math.log2(f / 440);
      if (n && Math.abs(midi - n.midi) * 100 <= MIC_STEADY_CENTS) { n.last = now; n.midi += (midi - n.midi) * 0.2; }   // the same note: follow it gently
      else mic.note = { midi, from: now, last: now, done: false };
    } else if (n && now - n.last > MIC_GAP_MS) mic.note = null;
    if (mic.note && !mic.note.done && now - mic.note.from >= MIC_HOLD_MS) { mic.note.done = true; heard(mic.note.midi); }   // once per held note
    if (meter) {   // the hold bar: how long the expected note has been held, 0..MIC_HOLD_MS; empty for another note
      const n2 = mic.note, ok = n2 && Math.abs(((((n2.midi - meter.want) % 12) + 18) % 12) - 6) * 100 <= MIC_MATCH_CENTS;
      const fill = ok ? Math.min(1, (now - n2.from) / MIC_HOLD_MS) * 2 * meter.half : 0;
      meter.hold.setAttribute('y', meter.cy + meter.half - fill);
      meter.hold.setAttribute('height', fill);
    }
    mic.raf = requestAnimationFrame(listen);
  }
  const restart = () => { played = 0; draw(); };
  async function setMic(on) {
    if (!on) {
      if (mic) { cancelAnimationFrame(mic.raf); mic.stream.getTracks().forEach((tr) => tr.stop()); mic.src.disconnect(); mic.cut.forEach((f) => f.disconnect()); mic = null; draw(); }   // the aim bar goes
      micBtn.setAttribute('aria-pressed', 'false');
      allBtn.disabled = true;
      return;
    }
    if (mic) return;
    micBtn.setAttribute('aria-pressed', 'true');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch { micBtn.setAttribute('aria-pressed', 'false'); return; }   // refused or no microphone: back to off
    if (micBtn.getAttribute('aria-pressed') !== 'true') { stream.getTracks().forEach((tr) => tr.stop()); return; }   // turned off while asking
    audio();
    const src = ctx.createMediaStreamSource(stream), analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    const cut = CUT_Q.map((q) => new BiquadFilterNode(ctx, { type: 'highpass', Q: 20 * Math.log10(q) }));   // Web Audio: Q in dB for high-pass
    mic = { stream, src, analyser, cut, buf: new Float32Array(analyser.fftSize), raf: 0, note: null };   // the input goes to the analyser only, never to the output
    routeMic();
    allBtn.disabled = false;
    restart();
    mic.raf = requestAnimationFrame(listen);
  }
  micBtn.addEventListener('click', () => setMic(micBtn.getAttribute('aria-pressed') !== 'true'));
  // All notes: enabled while the microphone is on; a change keeps the notes played, the next awaited one follows
  const allBtn = document.getElementById('seyirAll');
  const renderAll = () => allBtn.setAttribute('aria-pressed', String(allNotes));
  allBtn.addEventListener('click', () => { allNotes = !allNotes; renderAll(); draw(); savePrefs(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) setMic(false); });   // the microphone only while seen

  simpleBtn.addEventListener('click', () => { simple = !simple; simpleBtn.setAttribute('aria-pressed', String(simple)); restart(); savePrefs(); });
  maqamSel.addEventListener('change', () => { restart(); if (drone) setDrone(true); });
  rootSel.addEventListener('change', () => { restart(); if (drone) setDrone(true); });   // the names and the drone follow
  I18N.onChange(() => { renderRoots(); draw(); });
  window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) { renderRoots(); draw(); } });
  rootSel.value = 7;   // Rast on G, as written

  return {
    draw,
    droneOff: () => setDrone(false),
    micOff: () => setMic(false),
    // Saved in patterns:v1 as `seyir`: { maqam (its name), rast (pitch class of Rast), simple }.
    saved: () => ({ maqam: maqam().name, rast: +rootSel.value, simple, allNotes }),
    restore(v) {
      if (!v || typeof v !== 'object') return;
      const i = SEYIR.findIndex((s) => s.name === v.maqam);
      if (i >= 0) maqamSel.value = i;
      if (Number.isInteger(v.rast) && v.rast >= 0 && v.rast < 12) rootSel.value = v.rast;   // (an older `root`, the karar's, is not used)
      if (typeof v.simple === 'boolean') { simple = v.simple; simpleBtn.setAttribute('aria-pressed', String(simple)); }
      if (typeof v.allNotes === 'boolean') { allNotes = v.allNotes; renderAll(); }
    },
  };
})();
