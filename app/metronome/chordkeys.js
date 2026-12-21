// Structure dialog: typing helpers for the text (#soundSeqText, loaded after app.js).
// - large displays: a click on the text opens #editDialog: the text, the keyboard's symbols above it, its drawing beside;
// - on phones: #chordKeys, a chord chart keyboard in place of the system one (inputmode="none"); its ABC key brings
//   the system keyboard back, until the dialog is closed.
(() => {
  const area = $('soundSeqText'), dialog = $('structDialog'), keys = $('chordKeys');
  const phone = matchMedia('(pointer: coarse) and (max-width: 600px), (pointer: coarse) and (max-height: 500px)');
  let letters = false;   // ABC: the system keyboard was asked for

  // execCommand keeps undo working; setRangeText where it is refused
  function edit(command, text, from, to) {
    if (document.execCommand(command, false, text)) return;
    area.setRangeText(text ?? '', from, to, 'end');
    area.dispatchEvent(new Event('input'));
  }
  function type(token) {
    if (area.readOnly) return;   // the text is shown transposed
    area.focus();
    let { selectionStart: from, selectionEnd: to, value } = area;
    // a repeat's ":" must touch its bar line ("|:", ":|"): take back the space the bar line added
    if (token === ':' && from === to && /\| $/.test(value.slice(0, from))) {
      area.setSelectionRange(--from, ++to);   // the space is replaced
      token = ': ';
    }
    const pair = token === '{}' || token === '()';   // around the selection, else the cursor goes inside
    let text = pair ? token[0] + value.slice(from, to) + token[1] : token;
    if (/^(\|\|?|\|:|:\|)$/.test(token)) {   // bar lines stand apart from the chords
      if (from && !/\s/.test(value[from - 1]) && !/(^|[^|[]):$/.test(value.slice(0, from))) text = ' ' + text;
      if (value[to] !== ' ') text += ' ';
    }
    edit('insertText', text, from, to);
    if (pair) area.setSelectionRange(from + 1, from + text.length - 1);
    if (token === '-4-') area.setSelectionRange(from + 1, from + 2);   // the number of bars, to type over
  }
  function erase() {
    if (area.readOnly) return;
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
    draw();
  }
  function sync() {
    area.inputMode = phone.matches && !letters ? 'none' : 'text';
    show(!keys.hidden && phone.matches && !letters);
  }
  // blur + focus, inside the tap: the system keyboard follows the new inputmode
  function swap() {
    letters = true;
    area.inputMode = 'text';
    const { selectionStart, selectionEnd } = area;
    area.blur();
    area.focus();
    area.setSelectionRange(selectionStart, selectionEnd);
    show(false);
  }

  keys.addEventListener('mousedown', (e) => e.preventDefault());   // the text keeps the focus
  keys.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.token) type(b.dataset.token);
    else if (b.dataset.act === 'newline') type('\n');
    else if (b.dataset.act === 'abc') swap();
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

  const open = () => { if (!area.readOnly && phone.matches && !letters && keys.hidden) { show(true); requestAnimationFrame(reveal); } };
  // the dialog has just changed size: bring the cursor's line back into view
  function reveal() {
    const { selectionStart, selectionEnd } = area;
    area.blur();
    area.focus();
    area.setSelectionRange(selectionStart, selectionEnd);
  }
  // Large displays (no custom keyboard): the text is edited in #editDialog, the symbols above it and its drawing beside
  const editor = $('editDialog'), tools = $('editTools'), drawing = $('editPreview');
  const large = matchMedia('(min-width: 601px) and (min-height: 481px)');
  const home = area.parentNode, after = area.nextElementSibling;
  // the symbols only: digits and letters are typed on the keyboard
  for (const row of keys.querySelectorAll('.ck-row:not(.ck-bottom)')) {
    const copy = row.cloneNode(true);
    for (const b of copy.querySelectorAll('button')) if (/^([0-9]|[A-G]|m|maj|aug|sus)$/.test(b.dataset.token)) b.remove();
    if (copy.children.length) tools.append(copy);
  }
  // one key for the two parentheses
  const paren = tools.querySelector('[data-token="("]');
  paren.dataset.token = paren.textContent = '()';
  tools.querySelector('[data-token=")"]').remove();
  // the sheet's marks in three strips: bar lines, repeats (with their endings), the others (left in their row)
  const sheet = tools.querySelector('.ck-sheet');
  for (const tokens of [['|', '[', ']'], ['|:', ':|', '{1.} ', '{2.} ']]) {
    const strip = sheet.cloneNode(false);
    strip.append(...tokens.map((token) => sheet.querySelector(`[data-token="${token}"]`)));
    sheet.before(strip);
  }
  sheet.append(tools.querySelector('[data-token="/"]'), paren);   // with the other symbols, not the chords' signs
  // each of them says what it does, in a bubble on hover (.edit-tools [data-tip])
  const TIPS = { '%': 'tipPct', '-': 'tipMute', '.': 'tipHold', '!': 'tipFill', '-4-': 'tipPause', '{}': 'tipText', '/': 'tipSlash', '()': 'tipParen' };
  for (const b of sheet.children) {
    const key = TIPS[b.dataset.token];
    b.dataset.tip = t(key);
    b.setAttribute('aria-label', t(key));
    b.dataset.i18nAttr = `data-tip:${key} aria-label:${key}`;   // a language change
  }
  const drawAll = () => { if (editor.open) drawing.replaceChildren(Grid.render(Grid.parse(area.value))); };
  // moves the text, keeping its cursor
  function move(parent, before) {
    const { selectionStart, selectionEnd } = area;
    parent.insertBefore(area, before);
    area.focus();
    area.setSelectionRange(selectionStart, selectionEnd);
  }
  area.addEventListener('click', () => {
    if (editor.open || phone.matches || !large.matches || area.readOnly) return;
    editor.showModal();
    move($('editSource'), null);
    drawAll();
  });
  area.addEventListener('input', drawAll);
  tools.addEventListener('mousedown', (e) => e.preventDefault());   // the text keeps the focus
  tools.addEventListener('click', (e) => {
    const token = e.target.closest('button')?.dataset.token;
    if (token) type(token);
  });
  editor.addEventListener('close', () => { move(home, after); drawing.textContent = ''; });
  editor.addEventListener('click', (e) => { if (e.target === editor) editor.close(); });

  area.addEventListener('focus', open);
  area.addEventListener('click', open);   // focused already (after the close key)
  dialog.addEventListener('close', () => { letters = false; release(); show(false); sync(); });
  // Esc / Android Back first closes the keyboard, then the dialog
  dialog.addEventListener('cancel', (e) => { if (!keys.hidden) { e.preventDefault(); show(false); area.blur(); } });
  phone.addEventListener('change', sync);
  sync();
  show(false);
})();
