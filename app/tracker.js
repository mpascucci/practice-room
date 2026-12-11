// Practice tracker side panel (design placeholder: the tracker itself is not built yet).
// Wide windows: a rail beside the panes that expands into a column; open / closed is remembered.
// Small ones: a drawer over the app, pulled from a grip on the right edge (or tapped), always closed at load.
// The panes are iframes, whose touches never reach this page: the swipe has to start on the grip.
(function () {
  const KEY = 'home:tracker';
  const WIDE = matchMedia('(min-width: 900px) and (min-height: 500px)');   // as in style.css
  const root = document.getElementById('tracker');
  const openBtn = document.getElementById('trackerOpen');
  const closeBtn = document.getElementById('trackerClose');
  const panel = document.getElementById('trackerPanel');
  const scrim = document.getElementById('trackerScrim');
  const behind = () => document.querySelectorAll('.bar, .panes, .copyright');
  let open = false;

  function set(value, focus = false) {
    open = value;
    root.classList.toggle('open', open);
    openBtn.setAttribute('aria-expanded', open);
    scrim.classList.toggle('shown', open && !WIDE.matches);
    for (const e of behind()) e.inert = open && !WIDE.matches;   // the drawer is modal
    if (WIDE.matches) { try { localStorage.setItem(KEY, open ? '1' : ''); } catch {} }
    if (focus) (open ? closeBtn : openBtn).focus();
  }

  openBtn.addEventListener('click', () => set(true, true));
  closeBtn.addEventListener('click', () => set(false, true));
  scrim.addEventListener('click', () => set(false, true));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !WIDE.matches) set(false, true); });

  // ---------- Swipe (small windows): the drawer follows the finger from the grip, or back from itself ----------
  const FLICK = 0.4;   // px per ms: a quick swipe settles in its direction, however short
  let drag = null, dragged = false;
  function start(e) {
    dragged = false;
    if (WIDE.matches || !e.isPrimary || e.button !== 0 || e.target.closest('#trackerClose')) return;
    drag = { id: e.pointerId, el: e.currentTarget, x: e.clientX, y: e.clientY, at: e.timeStamp, base: open ? 0 : panel.offsetWidth, shift: null };
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (drag.shift === null) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - drag.y)) return;   // not (yet) a horizontal swipe
      drag.el.setPointerCapture(drag.id);
      root.classList.add('dragging');
    }
    drag.shift = Math.min(panel.offsetWidth, Math.max(0, drag.base + dx));
    panel.style.transform = `translateX(${drag.shift}px)`;
  }
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { shift, x, at } = drag;
    drag = null;
    if (shift === null) return;
    dragged = true;   // the click that may follow is the swipe's, not a tap
    root.classList.remove('dragging');
    panel.style.transform = '';
    const speed = (e.clientX - x) / Math.max(1, e.timeStamp - at);
    set(e.type === 'pointercancel' ? open : Math.abs(speed) > FLICK ? speed < 0 : shift < panel.offsetWidth / 2);
  }
  for (const el of [openBtn, panel]) {
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  root.addEventListener('click', (e) => { if (dragged) { dragged = false; e.stopPropagation(); } }, true);

  function layout() {
    let saved = false;
    if (WIDE.matches) { try { saved = localStorage.getItem(KEY) === '1'; } catch {} }
    set(saved);
  }
  WIDE.addEventListener('change', layout);
  layout();
})();
