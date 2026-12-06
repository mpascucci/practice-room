// The scale row, shared by the ear training (Tonal grades) and Patterns (Giacomo): Tonic, Base scale, Mode and Notes,
// with the scales, the modes and the note names. A page puts an empty <div class="scale-row" id="scaleRow"></div>
// where the row goes and loads, after ../i18n.js: ../scales/strings.js, ../scales/scales.js, then its own strings.js
// and app.js. The page's app.js adds its own listeners (they run after these) and saves the values.
// Globals for the pages: the notes and scales below, tonicSel / scaleSel / modeSel / notesSel, fillSelect,
// renderTonics, renderModes, renderScaleRow, scaleSize, modeNotes, noteName, NOTATION_KEY.

const SOLFEGE = ['DO', 'DO♯︎', 'RE', 'RE♯︎', 'MI', 'FA', 'FA♯︎', 'SOL', 'SOL♯︎', 'LA', 'SI♭︎', 'SI'];
const LETTERS = ['C', 'C♯︎', 'D', 'D♯︎', 'E', 'F', 'F♯︎', 'G', 'G♯︎', 'A', 'B♭︎', 'B'];
// Note-name notation, app-wide (set in the drone's tuner, else the language's default): see I18N.notation in ../i18n.js.
const NOTATION_KEY = I18N.NOTATION_KEY;
const readNotation = () => I18N.notation();
const noteName = (i) => ({ solfege: SOLFEGE[i], letters: LETTERS[i], both: `${SOLFEGE[i]} - ${LETTERS[i]}` })[readNotation()];

// The modes of each base scale, by starting grade (translation keys).
const MODES = {
  major: ['ionian', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'aeolian', 'locrian'],
  harmonicMinor: ['harmonicMinor', 'locrian6', 'ionian5', 'dorian4', 'phrygianDominant', 'lydian2', 'superlocrian'],
  pentatonic: ['pentaMajor', 'pentaMinor'],
  diminished: ['dimWH', 'dimHW'],
  chromatic: ['noMode'],   // one mode: the Mode select is disabled (shows "–")   // starting with a whole tone ("1 - 1/2") or a half tone ("1/2 - 1")
};
// The starting grade of each mode, when it is not its position in MODES: minor pentatonic = the major one from its 5th
// note (C D E G A -> A C D E G).
// Half-whole diminished = the whole-half one from its 2nd note.
const MODE_START = { pentatonic: [0, 4], diminished: [0, 1] };
const modeStart = (scale, mode) => MODE_START[scale]?.[mode] ?? mode;

// Notes of the selected mode, from the tonic. Each degree takes the next letter, with the accidentals it needs
// (F major has B♭, not A♯).
// A pentatonic skips letters: each note takes the letter of its interval from the tonic (a minor third, two letters up).
// So do the diminished (8 notes: one letter twice, C D E♭ F F♯ A♭ A B; C D♭ E♭ E F♯ G A B♭) and the chromatic
// (C D♭ D E♭ E F F♯ G A♭ A B♭ B).
const STEPS = { major: [0, 2, 4, 5, 7, 9, 11], harmonicMinor: [0, 2, 3, 5, 7, 8, 11], pentatonic: [0, 2, 4, 7, 9], diminished: [0, 2, 3, 5, 6, 8, 9, 11],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] };   // semitones of the base scales
const NATURALS = [[0, 'DO', 'C'], [2, 'RE', 'D'], [4, 'MI', 'E'], [5, 'FA', 'F'], [7, 'SOL', 'G'], [9, 'LA', 'A'], [11, 'SI', 'B']];
const LETTER_OF = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];   // letters up from the tonic, by semitones (pentatonic)
function modeNotes(tonic, scale, mode) {
  const steps = STEPS[scale], n = steps.length, start = modeStart(scale, mode);
  const first = NATURALS.findIndex((nat) => nat[2] === LETTERS[tonic][0]);
  return steps.map((_, i) => {
    const up = (steps[(start + i) % n] - steps[start] + 12) % 12;
    const pc = tonic + up;
    const [natural, sol, letter] = NATURALS[(first + (n === 7 ? i : LETTER_OF[up])) % 7];
    const shift = ((pc - natural + 18) % 12) - 6;
    const acc = (shift > 0 ? '♯︎' : '♭︎').repeat(Math.abs(shift));
    return { solfege: sol + acc, letters: letter + acc, both: `${sol}${acc} - ${letter}${acc}` }[readNotation()];
  });
}

// The row's markup (English; translated by I18N.apply, its words in ./strings.js). Notes: the length of the sequence
// to reproduce, 1–8.
const scaleRowEl = document.getElementById('scaleRow');
scaleRowEl.innerHTML = `
  <div class="field">
    <label for="tonic" data-i18n="tonic">Tonic</label>
    <select id="tonic"></select>
  </div>
  <div class="field">
    <label for="scale" data-i18n="baseScale">Base scale</label>
    <select id="scale"></select>
  </div>
  <div class="field mode-field">
    <label for="mode" data-i18n="mode">Mode</label>
    <select id="mode"></select>
  </div>
  <div class="field notes-field">
    <label for="notes" data-i18n="notes">Notes</label>
    <select id="notes">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}">${n}</option>`).join('')}</select>
  </div>`;
I18N.apply(scaleRowEl);

const tonicSel = document.getElementById('tonic');
const scaleSel = document.getElementById('scale');
const modeSel = document.getElementById('mode');
const notesSel = document.getElementById('notes');   // notes per question (1: one note)
const scaleSize = () => STEPS[scaleSel.value].length;   // notes per octave: 7, 5 (pentatonic), 8 (diminished) or 12 (chromatic)
// (Re)fills a list, keeping the selected position.
function fillSelect(sel, items) {
  const at = Math.max(0, sel.selectedIndex);
  sel.replaceChildren(...items.map(([value, text]) => new Option(text, value)));
  sel.selectedIndex = at;
}
const renderTonics = () => fillSelect(tonicSel, SOLFEGE.map((_, i) => [i, noteName(i)]));
// A base scale with one mode (chromatic) disables the Mode select.
function renderModes() {
  fillSelect(modeSel, MODES[scaleSel.value].map((key, i) => [i, t(key)]));
  modeSel.disabled = modeSel.options.length < 2;
}
function renderScaleRow() {
  renderTonics();
  fillSelect(scaleSel, Object.keys(MODES).map((key) => [key, t(key)]));
  renderModes();
}
// A new base scale starts on its first mode. These listeners are added before the page's, so they run first.
scaleSel.addEventListener('change', () => { modeSel.selectedIndex = 0; renderModes(); });
window.addEventListener('storage', (e) => { if (e.key === NOTATION_KEY) renderTonics(); });
I18N.onChange(renderScaleRow);
renderScaleRow();
