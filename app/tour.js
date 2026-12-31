// Guided tour engine. The tours themselves (steps, targets) are in tours.js; their texts in strings.js (tour… keys).
// A modal, full-screen, transparent <dialog> (#tourDialog) holds a "hole" (a box around the target whose huge
// box-shadow dims the rest of the page) and a bubble with the text, a counter and the buttons. Being modal, the page
// behind takes no clicks or focus; Esc skips the current tour. Targets inside an app are looked up in its iframe
// (same origin) and offset by the iframe's position.
// Nothing is forced: the tours run only from the footer's Help link, which asks which one: the app overview (`shell`),
// the practice modes (`practice`) or the open tab (named like the app). The first
// launch (old users too, once) shows only the `intro` mini-tour, which points at Help; a later one, once, `trackerNews`
// (the practice tracker), not to new users. Seen tours: localStorage
// 'home:tourSeen' (JSON array of tour ids), written when a tour ends in any way.
// Dev: ?tour forgets the seen tours at load.
(() => {
  const TOUR_KEY = 'home:tourSeen';
  const PAD = 6;        // px around the target
  const GAP = 12;       // px between the hole and the bubble (the arrow sits in it)
  const MARGIN = 8;     // px kept between the bubble and the window edges

  const dlg = document.getElementById('tourDialog');
  const hole = dlg.querySelector('.tour-hole');
  const bubble = dlg.querySelector('.tour-bubble');
  const text = dlg.querySelector('.tour-text');
  const count = dlg.querySelector('.tour-count');
  const skipBtn = dlg.querySelector('.tour-skip');
  const nextBtn = dlg.querySelector('.tour-next');
  const choices = dlg.querySelector('.tour-choices');
  const [appBtn, practiceBtn, tabBtn] = choices.querySelectorAll('button');

  let seen = new Set();
  try { seen = new Set(JSON.parse(localStorage.getItem(TOUR_KEY)) || []); } catch {}
  if (new URLSearchParams(location.search).has('tour')) seen.clear();
  const markSeen = (...ids) => {
    for (const id of ids) seen.add(id);
    try { localStorage.setItem(TOUR_KEY, JSON.stringify([...seen])); } catch {}
  };
  const activeApp = () => APPS.find((a) => pane(a).classList.contains('active'));

  // ---------- Targets ----------
  const docOf = (step) => (step.app ? pane(step.app).contentDocument : document);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (el.checkVisibility?.({ visibilityProperty: true }) ?? true);
  };
  function target(step) {
    const doc = docOf(step);
    if (!doc) return null;
    for (const sel of [step.sel].flat()) for (const el of doc.querySelectorAll(sel)) if (visible(el)) return el;
    return null;
  }
  // Wait for the app's page (usually loaded long before).
  function ready(app) {
    const f = pane(app), doc = f.contentDocument;
    if (doc && doc.readyState === 'complete' && doc.URL !== 'about:blank') return Promise.resolve();
    return new Promise((res) => f.addEventListener('load', res, { once: true }));
  }
  // Scroll the target into its scrolling box, inside its own page only (scrollIntoView would also scroll the shell).
  function reveal(el) {
    const doc = el.ownerDocument, win = doc.defaultView;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const root = p === doc.scrollingElement;
      if (!root && !/auto|scroll/.test(win.getComputedStyle(p).overflowY)) continue;
      if (p.scrollHeight <= p.clientHeight) continue;
      const box = root ? { top: 0, bottom: win.innerHeight } : p.getBoundingClientRect(), r = el.getBoundingClientRect();
      if (r.top < box.top + PAD) p.scrollTop -= box.top + PAD - r.top;
      else if (r.bottom > box.bottom - PAD) p.scrollTop += Math.min(r.bottom - box.bottom + PAD, r.top - box.top - PAD);
      return;
    }
  }
  // The target's box in the shell's coordinates, clipped to its iframe and to the window.
  function rectOf(step, el) {
    let { left, top, right, bottom } = el.getBoundingClientRect();
    const end = step.to && docOf(step).querySelector(step.to);
    if (end && visible(end)) {
      const r = end.getBoundingClientRect();
      left = Math.min(left, r.left); top = Math.min(top, r.top); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    if (step.app) {
      const f = pane(step.app).getBoundingClientRect();
      left += f.left; right += f.left; top += f.top; bottom += f.top;
      left = Math.max(left, f.left); top = Math.max(top, f.top); right = Math.min(right, f.right); bottom = Math.min(bottom, f.bottom);
    }
    return {
      left: Math.max(left - PAD, 0), top: Math.max(top - PAD, 0),
      right: Math.min(right + PAD, innerWidth), bottom: Math.min(bottom + PAD, innerHeight),
    };
  }

  // ---------- Layout ----------
  let current = null;   // { step, el } shown
  function layout() {
    if (!current) return;
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    const r = rectOf(current.step, current.el);
    Object.assign(hole.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
    const below = innerHeight - r.bottom - GAP - MARGIN, above = r.top - GAP - MARGIN;
    const place = current.step.place || (below >= bh || below >= above ? 'below' : 'above');
    let top = place === 'below' ? r.bottom + GAP : r.top - GAP - bh;
    const free = place === 'below' ? below : above;
    top = Math.min(Math.max(top, MARGIN), innerHeight - bh - MARGIN);   // a very tall target: the bubble overlaps it
    const cx = (r.left + r.right) / 2;
    const left = Math.min(Math.max(cx - bw / 2, MARGIN), innerWidth - bw - MARGIN);
    Object.assign(bubble.style, { left: `${left}px`, top: `${top}px` });
    bubble.dataset.arrow = free >= bh ? (place === 'below' ? 'up' : 'down') : 'none';
    bubble.style.setProperty('--ax', `${Math.min(Math.max(cx - left, 18), bw - 18)}px`);
  }
  addEventListener('resize', layout);
  document.addEventListener('scroll', layout, true);

  // ---------- Running ----------
  let running = false;
  let answer = null;   // resolves the bubble shown with the button pressed: 'next' | 'skip'
  const wait = () => new Promise((res) => { answer = res; });
  skipBtn.addEventListener('click', () => answer?.('skip'));
  nextBtn.addEventListener('click', () => answer?.('next'));
  for (const b of [appBtn, practiceBtn, tabBtn]) b.addEventListener('click', () => answer?.(b.dataset.choice));
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); answer?.('skip'); });   // Esc

  let render = () => {};   // re-renders the bubble's texts (language switch)
  I18N.onChange(() => { render(); layout(); });

  function showBubble(draw, focus = nextBtn) {
    render = draw;
    draw();
    if (!dlg.open) dlg.showModal();
    layout();
    focus.focus();
  }

  // Help: a bubble on the Help link asks which tour: app overview, practice modes or the open tab. null = cancelled.
  async function ask() {
    const app = activeApp(), step = { sel: '#helpBtn', place: 'above' }, el = target(step);
    if (!el) return null;
    current = { step, el };
    showBubble(() => {
      text.textContent = t('tourWhich');
      choices.hidden = false;
      appBtn.textContent = t('tourOverview');
      practiceBtn.textContent = t('tourPractice');
      tabBtn.textContent = t('tourThisTab', { app: t(app) });
      tabBtn.hidden = !TOURS[app];   // an app without a tour yet
      count.textContent = '';
      skipBtn.hidden = false;
      skipBtn.textContent = t('tourCancel');
      nextBtn.hidden = true;
    }, appBtn);
    const choice = await wait();
    return { app: 'shell', practice: 'practice', tab: app }[choice] ?? null;
  }

  async function play(id) {
    const list = TOURS[id] || [];
    for (const app of new Set(list.map((s) => s.app).filter(Boolean))) {
      await ready(app);
      pane(app).contentDocument.addEventListener('scroll', layout, true);   // a scrolled app page moves the target
    }
    // steps in the practice tracker count although it is closed: it is opened when their turn comes
    const inPanel = (s) => (s.tracker === 'playlists' ? window.Playlist : window.Learn2learn);
    const steps = list.filter((s) => (s.tracker ? inPanel(s) : target(s)));
    const wasOpen = window.Tracker?.open, wasView = window.Tracker?.view;
    const panel = async (open, view) => {
      if (!window.Tracker || (Tracker.open === open && Tracker.view === view)) return;
      const slides = Tracker.open !== open;
      Tracker.show(open, view);
      if (slides) await new Promise((res) => setTimeout(res, 300));
    };
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (step.tracker) await panel(true, step.tracker === 'playlists' ? 'playlists' : 'tracker');
      else await panel(wasOpen, wasView);
      const el = target(step);
      if (!el) continue;   // gone since the tour started
      reveal(el);
      current = { step, el };
      showBubble(() => {
        text.textContent = t(step.text);
        choices.hidden = true;
        nextBtn.hidden = false;
        const one = steps.length === 1;   // a single bubble (the intro): no counter, no Skip
        count.textContent = one ? '' : t('tourCount', { n: i + 1, total: steps.length });
        skipBtn.hidden = one;
        skipBtn.textContent = t('tourSkip');
        nextBtn.textContent = t(one ? step.button ?? 'tourGotIt' : i === steps.length - 1 ? 'tourDone' : 'tourNext');
      });
      if (await wait() === 'skip') break;
    }
    current = null;
    await panel(wasOpen, wasView);
    markSeen(id);
    if (id === 'shell') markSeen('trackerNews');   // it showed the tracker
  }

  // Runs the tours in `ids` one after the other (those already seen are left out unless `force`).
  // With `ask`, the tours come from the Help question.
  async function run(ids, { force = false, ask: asking = false } = {}) {
    if (running) return;
    running = true;
    try {
      if (asking) ids = [await ask()];
      for (const id of ids) if (id && TOURS[id] && (force || !seen.has(id))) await play(id);
    } finally {
      current = null;
      answer = null;
      render = () => {};
      if (dlg.open) dlg.close();
      running = false;
    }
  }

  // ---------- Triggers ----------
  // A new user (theme.js) finds the tracker there: no news of it at the next launch.
  if (window.newUser) markSeen('trackerNews');
  // The footer's Help link: asks which tour.
  document.getElementById('helpBtn').addEventListener('click', () => run(null, { force: true, ask: true }));
  // First launch: only the mini-tour pointing at Help. A later one, once: the news of the practice tracker. The
  // changelog waits for a later load than either (app.js).
  const first = !seen.has('intro') ? 'intro' : !seen.has('trackerNews') ? 'trackerNews' : null;
  window.tourFirstRun = !!first;
  if (first) run([first]);
})();
