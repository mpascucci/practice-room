// Practice tracker side panel. The tracker itself is learn2learn/ (self-contained, so that it can move to a repo of its own): here the panel, and
// telling it what is being practised.
// It slides in from the right. Wide windows: a rail that widens into a column, pushing the app; open / closed is remembered.
// Small ones: a drawer over the app (the footer stays), opened by the footer's "track" item,
// always closed at load.
// Two views, like a tab and its exercise twin: the tracker, and Playlists (playlist/). A double click on the way in
// (rail or footer item) opens the other view; the twin button in the head switches. A load starts on the view it was left on.
(function () {
  const KEY = 'home:tracker';
  let fromLink = null;   // a link to act on (#import=…, #playlists, #tracker), set by the Playlists block
  const WIDE = matchMedia('(min-width: 900px) and (min-height: 500px)');   // as in style.css
  const root = document.getElementById('tracker');
  const openBtn = document.getElementById('trackerOpen');   // the rail (wide windows)
  const trackBtn = document.getElementById('trackBtn');   // in the footer
  const playlistBtn = document.getElementById('playlistBtn');   // in the footer too: opens it on Playlists
  const closeBtn = document.getElementById('trackerClose');
  const scrim = document.getElementById('trackerScrim');
  const behind = () => document.querySelectorAll('.bar, .panes');
  const footer = document.querySelector('.copyright');
  // The drawer ends where the footer starts, whatever its height (language, wrapping, safe area).
  new ResizeObserver(() => document.documentElement.style.setProperty('--foot', `${footer.offsetHeight}px`)).observe(footer);
  let open = false;
  let view = 'tracker';
  const twinBtn = document.getElementById('trackerTwin');
  const bodies = { tracker: root.querySelector('.tracker-body:not(.playlist-body)'), playlists: root.querySelector('.playlist-body') };
  const other = () => (view === 'tracker' ? 'playlists' : 'tracker');

  const VIEW_KEY = 'home:tracker-view';   // the view the user left it on: kept for the next load
  function setView(v, remember = true) {
    view = v;
    if (remember) { try { localStorage.setItem(VIEW_KEY, v); } catch {} }
    root.dataset.view = v;
    for (const [k, el] of Object.entries(bodies)) el.hidden = k !== v;
    root.setAttribute('aria-labelledby', v === 'tracker' ? 'trackerTitle' : 'playlistTitle');
    labelTwin();
    if (v === 'playlists') { window.Playlist?.render(); window.Playlist?.remind(); }   // its calendars fit the width it has now
    else window.Playlist?.stopPreview();
    syncFoot();
  }
  // The footer's two items, each lit while the panel shows its view (a click there closes it).
  function syncFoot() {
    trackBtn.setAttribute('aria-pressed', String(open && view === 'tracker'));
    playlistBtn.setAttribute('aria-pressed', String(open && view === 'playlists'));
  }
  function labelTwin() {   // named after the view it opens
    const name = t(other() === 'tracker' ? 'tracker' : 'playlists');
    twinBtn.setAttribute('aria-label', name);
    twinBtn.title = name;
  }

  function set(value, focus = false, remember = true) {
    open = value;
    if (!open) window.Playlist?.stopPreview();   // a song's preview is heard only while it can be seen
    root.classList.toggle('open', open);
    openBtn.setAttribute('aria-expanded', open);
    syncFoot();
    scrim.classList.toggle('shown', open && !WIDE.matches);
    for (const e of behind()) e.inert = open && !WIDE.matches;   // the drawer is modal
    if (WIDE.matches && remember) { try { localStorage.setItem(KEY, open ? '1' : ''); } catch {} }
    if (focus) (open ? closeBtn : WIDE.matches ? openBtn : trackBtn).focus({ preventScroll: true });   // the panel is still sliding
  }

  // For the guided tour (tour.js): shows or hides the panel without changing what is remembered.
  // `view`: 'tracker' or 'playlists'.
  window.Tracker = {
    get open() { return open; },
    get view() { return view; },
    show: (value, v) => { if (v !== view) setView(v, false); set(value, false, false); },
  };

  // A double click on the way in opens the other view, as on the tabs: counted by hand (DBL_MS, app.js), since some
  // touch browsers send no `dblclick` for a double tap. The first click acts at once (no waiting for a second one).
  let first = null;   // { at, x, y } of a first click on the way in
  function wayIn(e, action) {
    const now = performance.now();
    if (first && now - first.at < DBL_MS) { first = null; setView(other()); set(true, true); return; }
    first = { at: now, x: e.clientX, y: e.clientY };
    action();
  }
  openBtn.addEventListener('click', (e) => wayIn(e, () => set(true, true)));
  // A footer item: closes the panel showing its view, else shows that view (closing: the focus stays on it).
  const footItem = (v) => () => { if (open && view === v) set(false); else { setView(v); set(true, true); } };
  trackBtn.addEventListener('click', (e) => wayIn(e, footItem('tracker')));
  playlistBtn.addEventListener('click', footItem('playlists'));
  // On wide windows the panel slides over the rail at the first click: the second one lands in the panel, near the
  // first. Taken here before it presses anything there.
  root.addEventListener('click', (e) => {
    if (!first || e.target.closest('#trackerOpen') || performance.now() - first.at >= DBL_MS) return;
    if (Math.hypot(e.clientX - first.x, e.clientY - first.y) > 24) return;
    e.preventDefault();
    e.stopPropagation();
    first = null;
    setView(other());
    set(true, true);
  }, true);
  closeBtn.addEventListener('click', () => set(false, true));
  twinBtn.addEventListener('click', () => setView(other()));
  // the icon beside the title switches too (the keyboard has the twin button)
  for (const icon of root.querySelectorAll('.tracker-title > svg')) icon.addEventListener('click', () => setView(other()));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open && !WIDE.matches && !document.querySelector('dialog[open]')) set(false, true); });

  // The guided tour points at the app: the drawer makes way for it.
  document.getElementById('helpBtn').addEventListener('click', () => { if (!WIDE.matches) set(false); });

  function layout() {
    let saved = false;
    if (WIDE.matches) { try { saved = localStorage.getItem(KEY) === '1'; } catch {} }
    set(saved);
  }
  // ---------- Width (wide windows): drag the left border, arrows on it, double click = default ----------
  // Before learn2learn draws: its calendars show as many weeks as fit.
  const W_KEY = 'home:trackerWidth', W_DEFAULT = 320, W_MIN = W_DEFAULT, W_STEP = 16;   // not narrower than the default (a width saved before is raised to it)
  const grip = document.getElementById('trackerResize');
  const wMax = () => Math.max(W_MIN, Math.min(720, Math.round(innerWidth / 2)));   // the app keeps at least half
  let width = W_DEFAULT;
  function setWidth(w, remember = false) {
    width = Math.round(Math.min(wMax(), Math.max(W_MIN, w)));
    root.style.setProperty('--tracker-w', `${width}px`);
    grip.setAttribute('aria-valuemin', W_MIN);
    grip.setAttribute('aria-valuemax', wMax());
    grip.setAttribute('aria-valuenow', width);
    if (remember) { try { localStorage.setItem(W_KEY, String(width)); } catch {} }
  }
  try { setWidth(Number(localStorage.getItem(W_KEY)) || W_DEFAULT); } catch { setWidth(W_DEFAULT); }
  addEventListener('resize', () => setWidth(width));
  // The handle on that border collapses the panel, unless it was dragged: then it resized it, as the border does.
  const handle = document.getElementById('trackerHandle');
  let dragged = false;
  handle.addEventListener('click', () => { if (!dragged) set(false, true); dragged = false; });
  for (const el of [grip, handle]) el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragged = false;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX, w0 = width;   // wherever the strip was grabbed
    root.classList.add('resizing');
    document.documentElement.classList.add('resizing-tracker');
    const move = (ev) => {
      if (Math.abs(ev.clientX - x0) > 3) dragged = true;
      if (dragged) setWidth(w0 + x0 - ev.clientX);
    };
    const end = () => {
      el.removeEventListener('pointermove', move);
      root.classList.remove('resizing');
      document.documentElement.classList.remove('resizing-tracker');
      setWidth(width, true);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end, { once: true });
    el.addEventListener('pointercancel', end, { once: true });
  });
  grip.addEventListener('dblclick', () => setWidth(W_DEFAULT, true));
  grip.addEventListener('keydown', (e) => {   // the border is on the left: left arrow = wider
    const to = { ArrowLeft: width + W_STEP, ArrowRight: width - W_STEP, Home: W_MIN, End: wMax() }[e.key];
    if (to == null) return;
    e.preventDefault();
    setWidth(to, true);
  });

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
    Learn2learn.mount(bodies.tracker, {
      hideTasks: true,   // the areas of tasks are the playlists: they have their own view
      label: (id) => t(id === 'dynamics' ? 'l2lDynamics' : id),
      text: (key, params) => t({ empty: 'l2lEmpty', today: 'l2lToday', notToday: 'l2lNotToday', life: 'l2lLife', doneToday: 'l2lDoneToday', newTitle: 'l2lNewTitle', name: 'l2lName', add: 'l2lOk', cancel: 'l2lCancel', refill: 'l2lRefill', howLong: 'l2lHowLong', hourMore: 'l2lHourMore', settings: 'l2lSettings', fillLabel: 'l2lFill', fillLabelOne: 'l2lFillOne', save: 'l2lSave', total: 'l2lTotal', max: 'l2lMax', rename: 'l2lRename', done: 'l2lDone', delete: 'l2lDelete', confirm: 'l2lConfirm', start: 'l2lStart', stop: 'l2lStop', restart: 'l2lRestart', confirmRestart: 'l2lConfirmRestart', task: 'l2lTask', taskHint: 'l2lTaskHint', timed: 'l2lTimed', timedHint: 'l2lTimedHint', type: 'l2lType', bestNow: 'l2lBestNow' }[key], params),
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

  // ---------- Songs (playlist/): copies of the apps' settings, and loading them back ----------
  // Asked to the base app's frame with a command, answered by a message of type `reply` with the same id.
  let reqId = 0;
  function request(app, msg, reply, ms = 1500) {
    const frame = document.querySelector(`iframe[data-app="${app}"]`)?.contentWindow;
    if (!frame) return Promise.reject(new Error('no frame'));
    const id = ++reqId;
    return new Promise((resolve, reject) => {
      const done = (e) => {
        if (e.source !== frame || e.data?.type !== reply || e.data.app !== app || e.data.id !== id) return;
        cleanup();
        resolve(e.data);
      };
      const timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); }, ms);
      const cleanup = () => { clearTimeout(timer); removeEventListener('message', done); };
      addEventListener('message', done);
      frame.postMessage({ type: 'cmd', ...msg, id }, '*');
    });
  }
  // the settings, with the tab's latest status line as a summary
  const capture = (app) => request(app, { action: 'snapshot' }, 'snapshot').then((d) => ({
    data: d.data, info: document.querySelector(`.slot[data-app="${app}"] [data-info]`)?.dataset.last || '', at: Date.now(),
  }));
  // a copy back into its app: 'ok', 'needFile', 'other' or 'error' (a picked file takes longer: it is read and hashed)
  const apply = (app, data, file = null, noAudio = false) => request(app, { action: 'apply', data, file, noAudio }, 'applied', file ? 20000 : 3000).then((d) => d.status);
  // files' markers, loop and grid into the player's memory (an imported playlist's)
  const setTracks = (tracks) => request('player', { action: 'setTracks', tracks }, 'setTracks', 5000);
  // The .1pr of the player's open track (audio + practice data), if it is the song's file: downloaded from here, where
  // the click was. Resolves with its name, or '' when the player has another track open.
  const savePrf = (key, name) => request('player', { action: 'prf', key, name }, 'prf', 10000).then((d) => {
    if (!d.blob) return '';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(d.blob), download: d.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return d.name;
  });
  // The player's open recording, saved as 'audio' or 'prf' (downloaded from here, where the click was): resolves with the
  // file's name (with its extension), or '' when the player has no track.
  const saveTake = (format) => request('player', { action: 'takeSave', format }, 'takeSave', 10000).then((d) => {
    if (!d.blob) return '';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(d.blob), download: d.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return d.name;
  });
  // The player's Download dialog (audio or .1pr) for its open track, shown on the player. Resolves false with no track open.
  const exportPlayer = () => request('player', { action: 'exportDialog' }, 'exportDialog').then((d) => d.ok === true);
  // The metronome's current settings as a preset file named after the song, downloaded from here, where the click was.
  const exportMetronome = (name) => request('metronome', { action: 'exportPreset', name }, 'exportPreset', 5000).then((d) => {
    if (!d.blob) return '';
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(d.blob), download: d.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return d.name;
  });
  // A file for a song's player: its .1pr or any audio the player accepts (the player checks it is the song's, by fingerprint).
  // Called in the click (a file picker needs it); null if cancelled. iPhone / iPad Safari know file types, not extensions,
  // and would grey out every file the list does not name: there, any file (as the player's own picker).
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const PICK_ACCEPT = IOS ? '' : 'audio/*,video/mp4,video/quicktime,.1pr,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm,.mp4,.m4v,.mov';
  function pickFile() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: PICK_ACCEPT });
    return new Promise((resolve) => {
      input.addEventListener('change', () => resolve(input.files[0] || null), { once: true });
      input.addEventListener('cancel', () => resolve(null), { once: true });
      input.click();
    });
  }
  // The fingerprint of a picked file (the player computes it), '' if it is not audio: what a song's file is known by.
  const fileKey = (file) => request('player', { action: 'fileKey', file }, 'fileKey', 20000).then((d) => d.key || '');
  // Any audio file (or .1pr) for a song's player copy, which keeps only its name: the same picker.
  const pickAny = pickFile;
  // the fingerprint of the player's open track (its status messages), to know at once if a song's file is open
  // (a song whose audio it has can be previewed: Playlists is told when it changes)
  let playerKey = null;
  addEventListener('message', (e) => {
    const frame = document.querySelector('iframe[data-app="player"]')?.contentWindow;
    if (e.source !== frame || e.data?.type !== 'status' || e.data.app !== 'player') return;
    const key = e.data.key ?? null;
    if (key === playerKey) return;
    playerKey = key;
    window.Playlist?.playerChanged();
  });
  // Persistent storage: without it the browser may delete this site's data when the device runs low on space. Asked once,
  // after the first data saved in the tracker or Playlists: our own text first (the browser's prompt, if any, cannot be
  // worded), then navigator.storage.persist(). Either answer is final: it is not asked again.
  const PERSIST_KEY = 'home:persist-asked';
  let persistBusy = false;
  async function askPersist() {
    if (persistBusy || !navigator.storage?.persist || document.querySelector('dialog[open]')) return;
    try { if (localStorage.getItem(PERSIST_KEY) || await navigator.storage.persisted()) return; } catch { return; }
    persistBusy = true;
    const dialog = document.createElement('dialog'), form = document.createElement('form'), foot = document.createElement('div');
    const title = document.createElement('p'), body = document.createElement('p');
    const later = document.createElement('button'), allow = document.createElement('button');
    dialog.className = 'pl-dialog';
    form.method = 'dialog';
    title.className = 'pl-title';
    body.className = 'pl-text';
    foot.className = 'pl-foot';
    later.className = 'pl-btn';
    allow.className = 'pl-btn pl-primary';
    title.textContent = t('persistTitle');
    body.textContent = t('persistText');
    later.type = 'button';
    later.textContent = t('playlistsLater');
    allow.type = 'submit';
    allow.textContent = t('persistAllow');
    later.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => { e.preventDefault(); dialog.close(); try { await navigator.storage.persist(); } catch {} });
    dialog.addEventListener('close', () => {
      try { localStorage.setItem(PERSIST_KEY, '1'); } catch {}
      dialog.remove();
      persistBusy = false;
    });
    foot.append(later, allow);
    form.append(title, body, foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    allow.focus();
  }
  let persistTimer = 0;
  let touched = false;   // saves made while loading (a repaired list…) are not the user's: only after a press in the panel
  root.addEventListener('pointerdown', () => { touched = true; }, true);
  root.addEventListener('keydown', () => { touched = true; }, true);
  const dataSaved = () => { if (touched && !persistTimer) persistTimer = setTimeout(askPersist, 1500); };   // not in the middle of the action
  bodies.tracker.addEventListener('click', dataSaved, { once: true });   // using the tracker: its data is saved as it goes

  // The audio of the player's open track, if its fingerprint is `key` (a song's preview); else null.
  const playerAudio = (key) => request('player', { action: 'audio', key }, 'audio', 5000).then((d) => d.blob ?? null);
  const appIcon = (app) => {   // the one of its tab
    const svg = document.querySelector(`.slot[data-app="${app}"] .ico`)?.cloneNode(true);
    svg?.classList.remove('ico');
    return svg ?? null;
  };

  if (window.Playlist) {
    const KEYS = { empty: 'playlistsEmpty', noMatch: 'playlistsNoMatch', search: 'playlistsSearch', newTitle: 'playlistsNew', name: 'playlistsName', add: 'l2lOk', cancel: 'l2lCancel',
      songs: 'playlistsSongs', songAdd: 'playlistsSongAdd', songNew: 'playlistsSongNew', songTitle: 'playlistsSongTitle', songEmpty: 'playlistsSongEmpty',
      copied: 'playlistsCopied', copyFailed: 'playlistsCopyFailed', copy_metronome: 'playlistsCopyMetronome', copy_drone: 'playlistsCopyDrone', copy_player: 'playlistsCopyPlayer', structure: 'playlistsStructure',
      metronome: 'metronome', drone: 'drone', player: 'player', life: 'l2lLife',
      playlists: 'playlists', rename: 'l2lRename', delete: 'l2lDelete', save: 'l2lSave', newPlaylist: 'playlistsAdd', confirmDelete: 'playlistsConfirmDelete', confirmSong: 'l2lConfirm', replace: 'playlistsReplace', replaceAsk: 'playlistsReplaceAsk', daysDone: 'playlistsDaysDone',
      play: 'playlistsPlay', stop: 'playlistsStop', export: 'playlistsExport', exportShort: 'playlistsExportShort', copy: 'playlistsCopy', exportTempo: 'playlistsExportTempo', exportMarkers: 'playlistsExportMarkers', exportLinks: 'playlistsExportLinks', markersLabel: 'playlistsMarkers', exported: 'playlistsExported', imported: 'playlistsImported', backupHint: 'playlistsBackupHint', reorder: 'playlistsReorder', moveSong: 'playlistsMoveSong', copySong: 'playlistsCopySong', movedTo: 'playlistsMovedTo', copiedTo: 'playlistsCopiedTo', importAsk: 'playlistsImportAsk', importOk: 'playlistsImportOk', importFailed: 'playlistsImportFailed', marksTitle: 'playlistsMarksTitle', marksHint: 'playlistsMarksHint', marksOtherFile: 'playlistsMarksOtherFile', keepMine: 'playlistsKeepMine', useImported: 'playlistsUseImported', keepBoth: 'playlistsKeepBoth', addedAs: 'playlistsAddedAs', allMine: 'playlistsAllMine', allImported: 'playlistsAllImported', noMarkers: 'playlistsNoMarkers', marksCount: 'playlistsMarksCount',
      exportAudio: 'playlistsExportAudio', exportFormat: 'playlistsExportFormat', exportHtml: 'playlistsExportHtml', exportZip: 'playlistsExportZip', exportPage: 'playlistsExportPage', zipping: 'playlistsZipping', exportFailed: 'playlistsExportFailed', exportFailedSong: 'playlistsExportFailedSong', exportMissing: 'playlistsExportMissing', importing: 'playlistsImporting', importLeft: 'playlistsImportLeft',
      tick: 'playlistsTick', bestNow: 'l2lBestNow', history: 'playlistsHistory', songShort: 'playlistsSongShort', barHint: 'playlistsBarHint', color: 'playlistsColor', colorN: 'playlistsColorN',
      load: 'playlistsLoad', loadTitle: 'playlistsLoadTitle', loadMetronome: 'playlistsLoadMetronome', loadPlayer: 'playlistsLoadPlayer', loadBoth: 'playlistsLoadBoth', loaded: 'playlistsLoaded', loadFailed: 'playlistsLoadFailed',
      openFile: 'playlistsOpenFile', linkAdd: 'playlistsLinkAdd', linkChange: 'playlistsLinkChange', linkTag: 'playlistsLinkTag', linkOpen: 'playlistsLinkOpen', linkRemove: 'playlistsLinkRemove', fileRemove: 'playlistsFileRemove', scoreTag: 'playlistsScoreTag', scoreOpen: 'playlistsScoreOpen', scoreOpenFailed: 'playlistsScoreOpenFailed', scoreLoad: 'playlistsScoreLoad', scoreChange: 'playlistsScoreChange', scoreRemove: 'playlistsScoreRemove', scoreFailed: 'playlistsScoreFailed', linkNotSet: 'playlistsLinkNotSet', linkTitle: 'playlistsLinkTitle', linkHint: 'playlistsLinkHint', linkOk: 'playlistsLinkOk', paste: 'playlistsPaste', pasteFailed: 'playlistsPasteFailed', linkLoading: 'playlistsLinkLoading', download: 'playlistsDownload', downloadFrom: 'playlistsDownloadFrom', linkBad: 'playlistsLinkBad', linkInsecure: 'playlistsLinkInsecure', linkBlocked: 'playlistsLinkBlocked', linkOffline: 'playlistsLinkOffline', linkStatus: 'playlistsLinkStatus', linkPage: 'playlistsLinkPage', linkBig: 'playlistsLinkBig', linkNotAudio: 'playlistsLinkNotAudio', otherFile: 'playlistsOtherFile',
      prf: 'playlistsPrf', prfHint: 'playlistsPrfHint', prfGone: 'playlistsPrfGone', prfTitle: 'playlistsPrfTitle', prfName: 'playlistsPrfName', noAudio: 'playlistsNoAudio', later: 'playlistsLater', takeTitle: 'playlistsTakeTitle', takeHint: 'playlistsTakeHint', takeAudio: 'playlistsTakeAudio', noFile: 'playlistsNoFile', notSet: 'playlistsNotSet', playClip: 'playlistsPlayClip', editFile: 'playlistsEditFile',
      game: 'playlistsGame', gameNeeds: 'playlistsGameNeeds', gameExit: 'playlistsGameExit', gameRight: 'playlistsGameRight', gameWrong: 'playlistsGameWrong', gameWas: 'playlistsGameWas', gamePlay: 'playlistsGamePlay', gameStop: 'playlistsGameStop', newShort: 'playlistsNewShort', manageShort: 'playlistsManageShort', gameAvg: 'playlistsGameAvg', gameScore: 'playlistsGameScore', gameBest: 'playlistsGameBest', gameRandom: 'playlistsGameRandom', gameRandomShort: 'playlistsGameRandomShort', gameTitle: 'playlistsGameTitle', gameStart: 'playlistsGameStart', gameReady: 'playlistsGameReady', gameGuess: 'playlistsGameGuess', gameReplay: 'playlistsGameReplay', stored: 'playlistsStored', storedClear: 'playlistsStoredClear', storedClearAsk: 'playlistsStoredClearAsk', tooBig: 'playlistsTooBig', needFileTitle: 'playlistsNeedFileTitle', needFileText: 'playlistsNeedFileText', dontShow: 'playlistsDontShow', close: 'playlistsClose' };
    Playlist.mount(bodies.playlists, {
      tasks: window.Learn2learn?.tasks,   // a playlist is an area of tasks of the tracker, its songs tasks
      text: (key, params) => t(KEYS[key], params), icon: appIcon, color: (app) => `var(--${app})`,
      capture, apply, setTracks, savePrf, saveTake, exportPlayer, exportMetronome, pickFile, pickAny, fileKey, dataSaved, playerKey: () => playerKey, playerAudio,
      // after a Load: on that app; the drawer of small windows closes (it covers the app), the column of wide ones stays
      leave: (app) => {
        if (WIDE.matches) window.Playlist.stopPreview(); else set(false, false, false);   // closing stops the preview too
        if (typeof select === 'function') select(app);
      },
      // where a score is shown: the app's main area; the drawer of small windows closes (it covers it)
      viewerBox: () => { if (!WIDE.matches) set(false, false, false); return document.querySelector('.panes'); },
      showPlaylists: () => { setView('playlists'); set(true, false, false); },   // after an import: the panel shows the playlists
    });
    // A link made by an exported playlist (#import=…): it asks to import and, once imported, the panel opens on the playlists; the fragment is dropped.
    // #playlists (or #tracker) alone opens the panel on that view.
    const link = () => {
      const m = /^#import=([zj][\w-]+)$/.exec(location.hash), v = /^#(playlists|tracker)$/.exec(location.hash);
      if (!m && !v) return;
      history.replaceState(null, '', location.pathname + location.search);
      setView(m ? 'playlists' : v[1]);   // the panel opens first (behind the dialog), and shows the new playlist once imported
      set(true, false, false);
      if (m) Playlist.importLink(m[1]);
    };
    fromLink = link;   // run at load once the panel is set up (below): setView('tracker') and layout() would undo it
    addEventListener('hashchange', link);
    document.getElementById('playlistAdd').addEventListener('click', Playlist.askNew);
    document.getElementById('playlistImport').addEventListener('click', Playlist.importFile);
    document.getElementById('playlistManage').addEventListener('click', Playlist.manage);
  }
  I18N.onChange(() => { labelTwin(); window.Playlist?.render(); });
  // Playlists until the user has chosen a view (no Playlists, no such view).
  let saved = window.Playlist ? 'playlists' : 'tracker';
  try { if (localStorage.getItem(VIEW_KEY) === 'tracker') saved = 'tracker'; } catch {}
  setView(saved, false);

  WIDE.addEventListener('change', layout);
  layout();
  fromLink?.();   // after the first view and layout, which would otherwise close the panel again
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('ready')));   // no slide at load
})();
