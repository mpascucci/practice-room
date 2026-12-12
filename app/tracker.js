// Practice tracker side panel. The tracker itself is learn2learn/ (self-contained, so that it can move to a repo of its own): here the panel, and
// telling it what is being practised.
// It slides in from the right. Wide windows: a rail that widens into a column, pushing the app; open / closed is remembered.
// Small ones: a drawer over the app (the footer stays), opened by the footer's "track" item,
// always closed at load.
(function () {
  const KEY = 'home:tracker';
  const WIDE = matchMedia('(min-width: 900px) and (min-height: 500px)');   // as in style.css
  const root = document.getElementById('tracker');
  const openBtn = document.getElementById('trackerOpen');   // the rail (wide windows)
  const trackBtn = document.getElementById('trackBtn');   // in the footer
  const closeBtn = document.getElementById('trackerClose');
  const scrim = document.getElementById('trackerScrim');
  const behind = () => document.querySelectorAll('.bar, .panes');
  const footer = document.querySelector('.copyright');
  // The drawer ends where the footer starts, whatever its height (language, wrapping, safe area).
  new ResizeObserver(() => document.documentElement.style.setProperty('--foot', `${footer.offsetHeight}px`)).observe(footer);
  let open = false;

  function set(value, focus = false, remember = true) {
    open = value;
    root.classList.toggle('open', open);
    openBtn.setAttribute('aria-expanded', open);
    trackBtn.setAttribute('aria-pressed', open);   // lit while the panel shows
    scrim.classList.toggle('shown', open && !WIDE.matches);
    for (const e of behind()) e.inert = open && !WIDE.matches;   // the drawer is modal
    if (WIDE.matches && remember) { try { localStorage.setItem(KEY, open ? '1' : ''); } catch {} }
    if (focus) (open ? closeBtn : WIDE.matches ? openBtn : trackBtn).focus({ preventScroll: true });   // the panel is still sliding
  }

  // For the guided tour (tour.js): shows or hides the panel without changing what is remembered.
  window.Tracker = { get open() { return open; }, show: (value) => set(value, false, false) };

  openBtn.addEventListener('click', () => set(true, true));
  closeBtn.addEventListener('click', () => set(false, true));
  trackBtn.addEventListener('click', () => set(!open, !open));   // closing: the focus stays on it
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !WIDE.matches && !document.querySelector('dialog[open]')) set(false, true); });

  // The guided tour points at the app: the drawer makes way for it.
  document.getElementById('helpBtn').addEventListener('click', () => { if (!WIDE.matches) set(false); });

  function layout() {
    let saved = false;
    if (WIDE.matches) { try { saved = localStorage.getItem(KEY) === '1'; } catch {} }
    set(saved);
  }
  // ---------- What is being practised, told to learn2learn once a second ----------
  if (window.Learn2learn) {
    const pane = (app) => document.querySelector(`iframe[data-app="${app}"]`);
    const PLAYED = ['metronome', 'drone', 'player', 'rhythm'];   // practised from play to stop (their status messages)
    const playing = {};
    function tick() {
      const ids = PLAYED.filter((app) => playing[app]);
      // The exercises without a transport count only while on screen.
      const seen = (app) => document.visibilityState === 'visible' && pane(app).classList.contains('active');
      if (seen('ear')) {
        let ear = null;   // a round under way, or the dynamics microphone listening (ear/app.js)
        try { ear = pane('ear').contentWindow.practising?.(); } catch {}
        if (ear?.ear) ids.push('ear');
        if (ear?.dynamics) ids.push('dynamics');
      }
      if (seen('patterns')) ids.push('patterns');
      Learn2learn.setActive(ids);
    }
    addEventListener('message', (e) => {
      const d = e.data;
      if (d?.type !== 'status' || !PLAYED.includes(d.app) || e.source !== pane(d.app).contentWindow) return;
      playing[d.app] = d.playing;
      tick();
    });
    document.addEventListener('visibilitychange', tick);
    setInterval(tick, 1000);

    const COLORS = { metronome: '--metronome', drone: '--drone', player: '--player' };
    Learn2learn.mount(document.querySelector('.tracker-body'), {
      label: (id) => t(id === 'dynamics' ? 'l2lDynamics' : id),
      text: (key, params) => t({ empty: 'l2lEmpty', today: 'l2lToday', notToday: 'l2lNotToday', life: 'l2lLife', doneToday: 'l2lDoneToday', newTitle: 'l2lNewTitle', name: 'l2lName', add: 'l2lOk', cancel: 'l2lCancel', refill: 'l2lRefill', howLong: 'l2lHowLong', hourMore: 'l2lHourMore', settings: 'l2lSettings', fillLabel: 'l2lFill', fillLabelOne: 'l2lFillOne', save: 'l2lSave', total: 'l2lTotal', max: 'l2lMax', rename: 'l2lRename', done: 'l2lDone', delete: 'l2lDelete', confirm: 'l2lConfirm', start: 'l2lStart', stop: 'l2lStop' }[key], params),
      locale: () => I18N.lang,
      color: (id) => `var(${COLORS[id] ?? '--rhythm'})`,
      background: (id) => `var(--bg-${id in COLORS ? id : 'exercise'})`,
      icon: (id) => {   // the one of its tab (dynamics is a part of ear training)
        const svg = document.querySelector(`.slot[data-app="${id === 'dynamics' ? 'ear' : id}"] .ico`)?.cloneNode(true);
        svg?.classList.remove('ico');
        return svg ?? null;
      },
    });
    document.getElementById('trackerAdd').addEventListener('click', Learn2learn.askNew);
    document.getElementById('trackerSettings').addEventListener('click', Learn2learn.askSettings);
  }

  WIDE.addEventListener('change', layout);
  layout();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('ready')));   // no slide at load
})();
