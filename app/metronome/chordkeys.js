// Structure dialog: typing helpers for the text (#soundSeqText, loaded after app.js).
// - everywhere with a mouse: #tokenRow, a few symbol buttons above the text;
// - on phones: #chordKeys, a chord chart keyboard in place of the system one (inputmode="none"); its ABC key brings
//   the system keyboard back, with #tokenRow above the text.
(() => {
  const area = $('soundSeqText'), dialog = $('structDialog'), keys = $('chordKeys'), tokenRow = $('tokenRow');
  const phone = matchMedia('(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)');
  let letters = false;   // ABC: the system keyboard was asked for

  // execCommand keeps undo working; setRangeText where it is refused
  function edit(command, text, from, to) {
    if (document.execCommand(command, false, text)) return;
    area.setRangeText(text ?? '', from, to, 'end');
    area.dispatchEvent(new Event('input'));
  }
  function type(token) {
    area.focus();
    let { selectionStart: from, selectionEnd: to, value } = area;
    // a repeat's ":" must touch its bar line ("|:", ":|"): take back the space the bar line added
    if (token === ':' && from === to && /\| $/.test(value.slice(0, from))) {
      area.setSelectionRange(--from, ++to);   // the space is replaced
      token = ': ';
    }
    const pair = token === '{}';   // around the selection, else the cursor goes inside
    let text = pair ? `{${value.slice(from, to)}}` : token;
    if (/^(\|\|?|\|:|:\|)$/.test(token)) {   // bar lines stand apart from the chords
      if (from && !/\s/.test(value[from - 1]) && !/(^|[^|[]):$/.test(value.slice(0, from))) text = ' ' + text;
      if (value[to] !== ' ') text += ' ';
    }
    edit('insertText', text, from, to);
    if (pair) area.setSelectionRange(from + 1, from + text.length - 1);
  }
  function erase() {
    area.focus();
    const { selectionStart: from, selectionEnd: to } = area;
    if (from !== to) edit('delete', undefined, from, to);
    else if (from) edit('delete', undefined, from - 1, from);
  }

  // Above the keys: the line of the text holding the cursor, drawn as in the grid
  const preview = $('rowPreview');
  let drawn = null;
  function draw() {
    if (preview.hidden) { drawn = null; return; }
    const { value, selectionStart: at } = area;
    const start = value.slice(0, at).lastIndexOf('\n') + 1;
    const line = value.slice(start).split('\n', 1)[0];
    if (line === drawn) return;
    drawn = line;
    preview.style.fontSize = '';
    preview.replaceChildren(Grid.render(Grid.parse(line)));
    // a long line: smaller, down to 8px (bar lines do not shrink: a few steps), then it scrolls sideways
    for (let size = 13; size >= 8 && preview.scrollWidth > preview.clientWidth; size--) preview.style.fontSize = `${size}px`;
  }
  area.addEventListener('input', draw);
  document.addEventListener('selectionchange', draw);
  area.addEventListener('selectionchange', draw);

  function show(open) {
    keys.hidden = preview.hidden = !open;
    dialog.classList.toggle('keys-open', open);
    // the row of symbols is for the mouse, and above the system keyboard on phones
    tokenRow.hidden = phone.matches && !letters;
    $('tokenKeys').hidden = !(phone.matches && letters);
    draw();
  }
  function sync() {
    area.inputMode = phone.matches && !letters ? 'none' : 'text';
    show(!keys.hidden && phone.matches && !letters);
  }
  // blur + focus, inside the tap: the system keyboard follows the new inputmode
  function swap(toLetters) {
    letters = toLetters;
    area.inputMode = letters ? 'text' : 'none';
    const { selectionStart, selectionEnd } = area;
    area.blur();
    area.focus();
    area.setSelectionRange(selectionStart, selectionEnd);
    show(!letters);
  }

  for (const box of [keys, tokenRow]) box.addEventListener('mousedown', (e) => e.preventDefault());   // the text keeps the focus
  for (const box of [keys, tokenRow]) box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.token) type(b.dataset.token);
    else if (b.dataset.act === 'newline') type('\n');
    else if (b.dataset.act === 'abc') swap(true);
    else if (b.dataset.act === 'chords') swap(false);
    else if (b.dataset.act === 'close') { show(false); area.blur(); }
    else if (b.dataset.act === 'erase' && e.detail === 0) erase();   // keyboard / switch access; touch: below
  });

  // Delete repeats while held
  const del = keys.querySelector('[data-act="erase"]');
  let timer;
  const release = () => clearTimeout(timer);
  del.addEventListener('pointerdown', () => {
    const again = (wait) => { erase(); timer = setTimeout(again, wait, 60); };
    release();
    again(400);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) del.addEventListener(ev, release);
  del.addEventListener('contextmenu', (e) => e.preventDefault());

  const open = () => { if (phone.matches && !letters && keys.hidden) { show(true); requestAnimationFrame(reveal); } };
  // the dialog has just changed size: bring the cursor's line back into view
  function reveal() {
    const { selectionStart, selectionEnd } = area;
    area.blur();
    area.focus();
    area.setSelectionRange(selectionStart, selectionEnd);
  }
  area.addEventListener('focus', open);
  area.addEventListener('click', open);   // focused already (after the close key)
  dialog.addEventListener('close', () => { letters = false; release(); show(false); sync(); });
  // Esc / Android Back first closes the keyboard, then the dialog
  dialog.addEventListener('cancel', (e) => { if (!keys.hidden) { e.preventDefault(); show(false); area.blur(); } });
  phone.addEventListener('change', sync);
  sync();
  show(false);
})();
