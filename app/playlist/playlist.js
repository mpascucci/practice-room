// Playlists: the practice tracker's twin, in the same side panel (see tracker.js), with its own playlist.css.
// A playlist is an area of tasks of the tracker (learn2learn), its songs are tasks: a song is ticked when practised,
// which fills its memory bar (it then fades, as the tracker's), and the playlist's calendar shows, day by day, the share
// of its songs ticked. The tracker keeps those (`tasks`, Learn2learn.tasks); this file keeps what a song holds besides:
// the copies of the metronome and player settings, under KEY by the task's id.
// A playlist is a collapsible card (in its area's colour) with its songs as collapsible sub-cards and, at its bottom, a
// + that adds a song. Unfolded, a song shows two buttons that copy the current settings of the metronome or
// the player into it (asked to the host: `capture`), each with the summary line of what was copied. The player's file
// is kept by its file name only (with its extension; a recording not saved yet is saved first), never the audio. A search field filters by playlist and song.
//   Playlist.mount(el, { tasks, text(key, params), capture(app) -> Promise<{ data, info, at }>, icon(app) -> svg, color(app), … })
//   Playlist.render()                           again, after a language change
//   Playlist.askNew()                           asks a name and a colour and adds that playlist (after mount)
//   Playlist.manage()                           the playlists' dialog: colour, rename, delete, add (as learn2learn's Areas)
// A third row, Part, holds the song's score (a PDF or an image), picked and removed as the player's file; the file
// itself is kept on the device (IndexedDB), and always goes into a ZIP export.
// KEY: { [task id]: { metronome?, player?, score?: { name, key } } }, each copy { data, info, at } (the player's also prf, the name of
// the .1pr saved for it). Playlists saved before (OLD_KEY, with their songs) become areas and tasks once.
// Which cards are unfolded is not kept.
(function () {
  const KEY = 'playlist:songs:v1', OLD_KEY = 'playlist:v1', MAX_NAME = 80, APPS = ['metronome', 'player'];
  const CAL_KEY = 'playlist:calendar:v1';   // '1': the playlists' calendars show the last week only
  const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
  const MANAGE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="7" r="4.2" style="fill:var(--l2l-d1)"/><circle cx="17" cy="7" r="4.2" style="fill:var(--l2l-d3)"/><circle cx="7" cy="17" r="4.2" style="fill:var(--l2l-d4)"/><circle cx="17" cy="17" r="4.2" style="fill:var(--l2l-d6)"/></svg>';
  const IMPORT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14V4m0 10-4-4m4 4 4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="rotate(180 12 12)"/></svg>';
  const EXPORT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, MAX_NAME) : '');
  // A song's copies, validated (the data is the app's own, checked when it is applied).
  function copies(s) {
    const out = Number.isFinite(s?.n) ? { n: s.n } : {};   // n: its place in the playlist (the order songs were added)
    for (const app of APPS) {
      const c = s?.[app];
      if (!c || typeof c.data !== 'object' || !c.data) continue;
      out[app] = { data: c.data, info: typeof c.info === 'string' ? c.info.slice(0, 120) : '', at: Number(c.at) || 0 };
      if (typeof c.prf === 'string') out[app].prf = c.prf.slice(0, 200);   // the player's: the .1pr saved for it
    }
    if (typeof s?.score?.key === 'string' && s.score.key) out.score = { name: String(s.score.name || '').slice(0, 200), key: s.score.key.slice(0, 100) };
    // the song's link, on its own (kept even if it cannot be downloaded); v6.57.45 kept it in the player's copy
    const file = out.player?.data.file, link = s?.link || file?.url;
    if (file?.url) { const { url, ...rest } = file; out.player.data = { ...out.player.data, file: rest }; }
    if (link) { try { out.link = AudioUrl.address(link).slice(0, 2000); } catch {} }
    return out;
  }
  function loadExtras() {
    let data = {};
    try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
    return Object.fromEntries(Object.entries(data && typeof data === 'object' ? data : {}).map(([id, s]) => [id, copies(s)]));
  }
  // Only the copies are kept (a song object also carries what the tracker gives: title, level…).
  function save() {
    const out = {};
    for (const [id, s] of Object.entries(extras)) out[id] = copies(s);
    try { localStorage.setItem(KEY, JSON.stringify(out)); } catch {}
    host?.dataSaved?.();   // the host may ask for persistent storage, once
  }
  // The playlists of the first version (their own list) become areas of tasks, their songs tasks, once. The old list
  // stays under OLD_KEY + ':done'.
  function migrate() {
    let old = null;
    try { old = JSON.parse(localStorage.getItem(OLD_KEY)); } catch {}
    if (!Array.isArray(old)) return;
    for (const p of old) {
      if (!p || !clean(p.name)) continue;
      const area = tasks.addArea(clean(p.name), tasks.white);
      for (const s of Array.isArray(p.songs) ? p.songs : []) {
        if (!clean(s?.title)) continue;
        const id = tasks.addTask(clean(s.title), area);
        if (id) extras[id] = { ...copies(s), n: nextN() };
      }
    }
    save();
    try { localStorage.setItem(`${OLD_KEY}:done`, localStorage.getItem(OLD_KEY)); localStorage.removeItem(OLD_KEY); } catch {}
  }
  // The place of a new song: after all the others (songs added in the same millisecond keep their order).
  const STEP = 1024;   // a place is about 1.7e18: a float there cannot tell n from n + 1, so places are this far apart
  const nextN = () => Math.max(Date.now() * 1000, ...Object.values(extras).map((s) => (Number.isFinite(s.n) ? s.n + STEP : 0)));
  // The playlists, from the tracker: [{ id, name, color (1..10), songs }], each song
  // its copies' object with the tracker's id, title, level (0..1), today (ticked today); songs in the order added.
  function lists() {
    let fixed = false;
    const out = tasks.areas().filter((a) => a.type === 'tasks').map((a) => ({
      id: a.id, name: a.name, color: a.color ?? tasks.white,
      songs: tasks.list(a.id).filter((it) => it.title !== undefined)
        .map((it) => {
          const e = extras[it.id] ??= {};
          // a song without a place (older saves) takes the time it was made, once and for good: the tracker's own order is
          // by memory level, which a tick changes, and the cards must not move then
          if (!Number.isFinite(e.n)) { e.n = (it.made || 0) * 1000; fixed = true; }
          return Object.assign(e, { id: it.id, title: it.title, level: it.level, today: it.today, days: it.days, made: it.made });
        })
        .sort((x, y) => x.n - y.n || (x.made ?? 0) - (y.made ?? 0) || x.id.localeCompare(y.id)),
    }));
    // the same place twice (songs added within one millisecond: at this size 1 is lost in a float, so they came out equal and
    // the tracker's order, by memory level, decided): handed out again, in the order they are shown now, once and for good
    for (const p of out) for (let k = 1; k < p.songs.length; k++) {
      if (p.songs[k].n <= p.songs[k - 1].n) { p.songs[k].n = p.songs[k - 1].n + STEP; fixed = true; }
    }
    if (fixed) save();
    return out;
  }

  // search: case and accents ignored ("cafe" finds "Café")
  const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();

  let tasks = null, extras = {}, text = null, host = null, root = null, search = null, ul = null, empty = null, live = null, toast = null;
  const failed = new Map();   // song id -> app whose last copy failed (until the next render of a copy)
  const loads = new Map();    // song id -> { app: 'ok' | 'needFile' | 'other' | 'error' } of its last Load, until the next
  const open = new Set();   // ids of the unfolded playlists and songs

  // A card's title line: a button that folds / unfolds it, with a chevron and, on the right, a note (count).
  function head(cls, id, label, note, body) {
    const button = el('button', `pl-toggle ${cls}`);
    button.type = 'button';
    button.setAttribute('aria-expanded', String(!body.hidden));
    button.setAttribute('aria-controls', body.id = `pl-${id}`);
    button.innerHTML = CHEVRON;
    button.append(Object.assign(el('span', 'pl-label'), { textContent: label, title: label }));
    if (note) button.append(Object.assign(el('span', 'pl-note'), { textContent: note }));
    button.addEventListener('click', () => {   // from what is shown (a search may have unfolded it)
      const show = body.hidden;
      if (show) open.add(id); else open.delete(id);
      body.hidden = !show;
      button.setAttribute('aria-expanded', String(show));
    });
    return button;
  }

  const tiny = (cls, label, icon) => {
    const b = el('button', `pl-tiny ${cls}`);
    b.type = 'button';
    b.innerHTML = icon || '';
    b.append(Object.assign(el('span', ''), { textContent: label }));
    return b;
  };
  const OPEN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h6l2 2h10v10H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const GLOBE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.500 3.500 5.500 3.500 9s-1 6.500-3.500 9c-2.500-2.500-3.500-5.500-3.500-9s1-6.500 3.500-9z"/></g></svg>';
  const CROSS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const SCORE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v4h4M11 17v-6l4 1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.5" cy="17" r="1.6" fill="currentColor"/></svg>';
  const EYE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6.500 10-6.500S22 12 22 12s-3.500 6.500-10 6.500S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const URL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const LOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h11M11 7l5 5-5 5M20 4v16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const refocus = (song, sel) => root.querySelector(`.pl-song [aria-controls="pl-${song.id}"]`)?.closest('.pl-song')?.querySelector(sel)?.focus();
  const say = (msg) => { live.textContent = ''; live.textContent = msg; };
  const fileName = (song) => song.player?.prf || song.player?.data?.file?.name || '';
  // a copy's summary line; the player's names its saved .1pr in place of the audio's title
  function summary(song, app) {
    const c = song[app], info = c?.info || '', name = c?.data?.file?.name;
    const line = app === 'player' && c?.prf && name && info.startsWith(name) ? c.prf + info.slice(name.length) : info;
    return app === 'metronome' && c?.data?.tune != null ? [line, text('structure')].filter(Boolean).join(' · ') : line;   // a saved structure
  }

  // The player's copy: its .1pr (audio + practice data) is the user's to keep, since the song holds no audio.
  async function savePrf(song, title) {
    let name = '';
    try { name = await host.savePrf(song.player.data.file.key, title); } catch {}
    if (name) { song.player.prf = name; save(); say(name); }
    else failed.set(song.id, 'prf');
    render();
    refocus(song, '.pl-copy[data-app="player"]');
  }

  // After every copy of the player with a file: the dialog saving its .1pr, under a name to edit (the audio's title
  // by default). Save (the click a download needs) or Not now.
  function askPrf(song) {
    const dialog = el('dialog', 'pl-dialog'), form = el('form', ''), label = el('label', ''), input = el('input', '');
    const foot = el('div', 'pl-foot'), later = el('button', 'pl-btn'), ok = el('button', 'pl-btn pl-primary');
    form.method = 'dialog';
    Object.assign(input, { type: 'text', required: true, maxLength: MAX_NAME, autocomplete: 'off', spellcheck: false });
    input.value = song.player.data.file.name;
    input.setAttribute('aria-label', text('prfName'));
    label.append(Object.assign(el('span', 'pl-title'), { textContent: text('prfTitle', { name: song.player.data.file.name }) }),
      Object.assign(el('span', 'pl-text pl-block'), { textContent: text('prfHint') }), input);
    Object.assign(later, { type: 'button', textContent: text('later') });
    Object.assign(ok, { type: 'submit', textContent: text('prf') });
    later.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = input.value.trim();
      if (!title) { input.value = ''; input.reportValidity(); return; }
      dialog.close();
      savePrf(song, title);
    });
    dialog.addEventListener('close', () => { dialog.remove(); refocus(song, '.pl-copy[data-app="player"]'); });
    foot.append(later, ok);
    form.append(label, foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }

  // The player's recording is not saved yet: the dialog asking to save it first, as audio or as .1pr (the click a download
  // needs). Calls done(format), or nothing on Cancel.
  function askTake(song, done) {
    const dialog = el('dialog', 'pl-dialog'), form = el('form', ''), label = el('label', '');
    const foot = el('div', 'pl-foot'), cancel = el('button', 'pl-btn'), audio = el('button', 'pl-btn pl-primary'), prf = el('button', 'pl-btn pl-primary');
    form.method = 'dialog';
    label.append(Object.assign(el('span', 'pl-title'), { textContent: text('takeTitle') }), Object.assign(el('span', 'pl-text pl-block'), { textContent: text('takeHint') }));
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(audio, { type: 'button', textContent: text('takeAudio') });
    Object.assign(prf, { type: 'button', textContent: text('prf') });
    let chosen = false;
    const pick = (format) => { chosen = true; dialog.close(); done(format); };
    cancel.addEventListener('click', () => dialog.close());
    audio.addEventListener('click', () => pick('audio'));
    prf.addEventListener('click', () => pick('prf'));
    dialog.addEventListener('close', () => { dialog.remove(); if (!chosen) done(null); refocus(song, '.pl-copy[data-app="player"]'); });
    const choices = el('div', 'pl-choices');   // the two ways to save, together; Cancel apart at the left
    choices.append(audio, prf);
    foot.classList.add('pl-split-foot');
    foot.append(cancel, choices);
    form.append(label, foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    audio.focus();
  }

  // What a song keeps of its file: the name and its fingerprint.
  const fileRef = (name, key) => ({ name, ...(key && { key }) });
  // A link's audio (../audio-url.js; errors with a `code`). Downloads count: the app does not reload for an update meanwhile.
  let downloads = 0;
  async function fetchAudio(url, options) {
    downloads++;
    try { return await AudioUrl.download(AudioUrl.parse(url), options); } finally { downloads--; }
  }
  const LINK_ERRORS = { bad: 'linkBad', insecure: 'linkInsecure', blocked: 'linkBlocked', offline: 'linkOffline', status: 'linkStatus', page: 'linkPage', big: 'linkBig', audio: 'linkNotAudio' };
  const linkError = (err) => text(LINK_ERRORS[err?.code] || 'linkBlocked', { t: err?.status });
  const sizeSoFar = (bytes, total) => (total ? `${Math.min(99, Math.round((100 * bytes) / total))}%`
    : new Intl.NumberFormat(document.documentElement.lang || 'en', { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(bytes / 1048576));
  const linkHost = (url) => { try { return new URL(AudioUrl.parse(url)).hostname; } catch { return ''; } };   // '': no usable link

  // The song's link, kept at once ('' removes it).
  function setLink(song, link) {
    const s = extras[song.id] ??= {};
    if (link) s.link = song.link = link;
    else { delete s.link; delete song.link; }
    save();
    render();
  }

  // The song's file becomes this one (picked, or downloaded): by name and fingerprint, its audio kept at hand.
  // required: an unreadable file (no fingerprint) changes nothing and throws.
  async function setFile(song, file, required = false) {
    let key = '';
    try { key = await host.fileKey(file); } catch {}
    if (required && !key) throw Object.assign(new Error('audio'), { code: 'audio' });
    if (key) await keepAudio(key, file);   // at hand: loaded in the playlist
    const s = extras[song.id] ??= {};
    s.player = { data: { file: fileRef(file.name, key) }, info: file.name, at: Date.now() };
    failed.delete(song.id);
    loads.delete(song.id);
    save();
    render();
  }

  function removeFile(song) {
    if (playingId === song.id) stopPreview();
    const key = keyOf(song);
    delete extras[song.id]?.player;
    delete song.player;
    failed.delete(song.id);
    loads.delete(song.id);
    dropAudio(key);
    save();
    render();
  }

  // The song's score: a PDF or an image, kept whole on the device by its fingerprint. Unlike the audio it is never
  // evicted: nothing else may hold a copy of it.
  const SCORE_ACCEPT = 'application/pdf,image/*,.pdf';
  const isScore = (file) => file.type === 'application/pdf' || file.type.startsWith('image/') || /\.(pdf|png|jpe?g|gif|webp|svg|heic|heif|bmp|tiff?)$/i.test(file.name || '');
  function pickScore() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: SCORE_ACCEPT });
    return new Promise((resolve) => {
      input.addEventListener('change', () => resolve(input.files[0] || null), { once: true });
      input.addEventListener('cancel', () => resolve(null), { once: true });
      input.click();
    });
  }
  async function storeScore(key, file) {
    if (file.size > SONG_MAX) throw new Error('too big');
    // a copy of the bytes, as for the audio (see storeSong)
    const blob = new Blob([await file.arrayBuffer()], { type: file.type });
    await idb('readwrite', (st) => st.put({ blob, name: file.name || '', type: file.type || '', size: file.size }, key), 'scores');
    navigator.storage?.persist?.().catch?.(() => {});
  }
  const hasScore = (key) => idb('readonly', (st) => st.count(key), 'scores').then((n) => n > 0, () => false);
  // the stored score goes, unless a song still has it
  function dropScore(key) {
    if (!key || lists().some((p) => p.songs.some((x) => x.score?.key === key))) return;
    idb('readwrite', (st) => st.delete(key), 'scores').catch(() => {});
    if (view?.key === key) view.close();
    if (scoreUrls.has(key)) { URL.revokeObjectURL(scoreUrls.get(key)); scoreUrls.delete(key); }
  }
  // Opening a score: over the app's main area (`host.viewerBox()`), with the top bar and its play buttons still at hand.
  // Phones and tablets cannot show a whole PDF inside a page (iOS shows its first page only, Android may show none):
  // there it opens in the browser's own viewer, in a window of its own. The blob's type is set here, never taken from the
  // file (an imported one could call itself a web page, which would run as the app).
  const scoreUrls = new Map();   // key -> the object URL of a PDF, kept while the page lives (its viewer reads it again)
  const PHONE = /Android|iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inFrame = () => !PHONE && navigator.pdfViewerEnabled !== false;
  // On phones and tablets a PDF opens fitted to the width, its side panel closed: `view` and `navpanes` for Chrome's and Edge's viewers, `zoom`
  // for Firefox's. A viewer ignores what it does not know.
  const FIT_WIDTH = '#view=FitH&zoom=page-width&navpanes=0';
  let view = null;   // the score shown: { key, close() }
  async function openScore(song) {
    const { key, name } = song.score, pdf = /\.pdf$/i.test(name);
    // the window in the click, before the file is read: later it would be blocked as a popup
    const own = pdf && !inFrame(), win = own ? window.open('', '_blank') : null;
    if (win) win.opener = null;
    try {
      if (own && !win) throw new Error('blocked');
      const rec = await idb('readonly', (st) => st.get(key), 'scores');
      if (!rec?.blob) throw new Error('not found');
      if (!pdf) { showScore(key, name, rec.blob, false); return; }
      if (!scoreUrls.has(key)) scoreUrls.set(key, URL.createObjectURL(new Blob([await rec.blob.arrayBuffer()], { type: 'application/pdf' })));
      if (win) win.location.replace(scoreUrls.get(key) + (PHONE ? FIT_WIDTH : ''));
      else showScore(key, name, rec.blob, true);
    } catch {
      win?.close();
      notice(text('scoreOpenFailed'));
    }
  }
  // A PDF in a frame, or an image fitted to the area (a click shows it wider, to scroll through, and fits it again).
  // Closed by its button, Escape, or a tab of the top bar.
  function showScore(key, name, blob, pdf) {
    view?.close();
    const url = pdf ? scoreUrls.get(key) : URL.createObjectURL(blob);   // an image: in an <img>, where not even an SVG runs scripts
    const box = el('section', 'pl-score-view'), top = el('div', 'pl-score-top'), page = el('div', 'pl-score-page');
    const close = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('close') });
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) shut(); };
    const onTab = (e) => { if (e.target.closest?.('.bar .tab, .bar .twin')) shut(); };
    function shut() {
      removeEventListener('keydown', onKey);
      removeEventListener('click', onTab, true);
      box.remove();
      if (!pdf) URL.revokeObjectURL(url);
      view = null;
    }
    box.setAttribute('aria-label', name);
    top.append(Object.assign(el('span', 'pl-score-name'), { textContent: name, title: name }), close);
    if (pdf) page.append(Object.assign(el('iframe', ''), { src: url, title: name }));
    else {
      const img = Object.assign(el('img', ''), { src: url, alt: name });
      img.addEventListener('click', () => page.classList.toggle('pl-score-zoom'));
      img.addEventListener('error', () => { shut(); notice(text('scoreOpenFailed')); });   // a format this browser cannot show
      page.append(img);
    }
    box.append(top, page);
    close.addEventListener('click', shut);
    addEventListener('keydown', onKey);
    addEventListener('click', onTab, true);
    view = { key, close: shut };
    host.viewerBox().append(box);
    close.focus();
  }
  async function setScore(song, file) {
    let key = '';
    try {
      if (!isScore(file)) throw new Error('not a score');
      key = await host.fileKey(file);
      if (!key) throw new Error('unreadable');
      await storeScore(key, file);
    } catch { notice(text('scoreFailed')); return; }
    const old = song.score?.key, s = extras[song.id] ??= {};
    s.score = song.score = { name: file.name, key };
    if (old !== key) dropScore(old);
    save();
    say(file.name);
    render();
  }
  function removeScore(song) {
    const key = song.score?.key;
    delete extras[song.id]?.score;
    delete song.score;
    dropScore(key);
    save();
    render();
  }

  // The third row: "Part" and the folder pick the score, its name and the eye open it, the cross removes it.
  function scoreRow(song) {
    const li = el('li', 'pl-copy-row'), info = el('span', 'pl-info'), tag = el('button', 'pl-copy pl-score-tag');
    li.style.setProperty('--pl-app', '#b0507a');
    tag.type = 'button';
    tag.innerHTML = SCORE_ICON;
    tag.prepend(Object.assign(el('span', ''), { textContent: text('scoreTag') }));
    tag.dataset.held = String(!!song.score);
    tag.title = text(song.score ? 'scoreChange' : 'scoreLoad');
    tag.setAttribute('aria-label', `${tag.title}: ${song.title}`);
    const pick = async (from) => {   // in the click: a picker needs it
      const file = await pickScore();
      if (!file) return;
      await setScore(song, file);
      refocus(song, from);
    };
    // the Part chip, with a score already held: the warning first, then the picker (the folder button does not ask)
    const change = (from) => (song.score ? askReplace(song, text('scoreTag'), song.score.name, () => pick(from)) : pick(from));
    tag.addEventListener('click', () => change('.pl-score-tag'));
    // the file's name and, right of it, the eye: both open the score
    const opens = (node) => {
      node.type = 'button';
      node.title = text('scoreOpen');
      node.setAttribute('aria-label', `${node.title}: ${song.score.name}`);
      node.addEventListener('click', () => openScore(song));
      return node;
    };
    const line = song.score ? opens(el('button', 'pl-line pl-url pl-score-name-link')) : el('span', 'pl-line pl-unset');
    line.textContent = song.score ? song.score.name : text('notSet');
    info.append(line);
    if (song.score) info.append(opens(Object.assign(el('button', 'pl-icon pl-edit'), { innerHTML: EYE_ICON })));
    const edit = Object.assign(el('button', 'pl-icon pl-edit pl-score-edit'), { type: 'button', innerHTML: OPEN_ICON });
    edit.title = text(song.score ? 'scoreChange' : 'scoreLoad');
    edit.setAttribute('aria-label', `${edit.title}: ${song.title}`);
    edit.addEventListener('click', () => pick('.pl-score-edit'));
    info.append(edit);
    if (song.score) {
      const clear = Object.assign(el('button', 'pl-icon pl-edit'), { type: 'button', innerHTML: CROSS_ICON });
      clear.title = text('scoreRemove');
      clear.setAttribute('aria-label', `${clear.title}: ${song.title}`);
      clear.addEventListener('click', () => { removeScore(song); refocus(song, '.pl-score-edit'); });
      info.append(clear);
    }
    li.append(tag, info);
    return li;
  }

  // The link row's pencil: the song's link, typed or pasted, and kept. Left empty, it is removed.
  function askLink(song) {
    small('pl-link-dialog', (dialog, foot) => {
      const form = el('form', ''), row = el('div', 'pl-link-row'), input = el('input', ''), msg = el('p', 'pl-text pl-link-msg');
      const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
      const ok = Object.assign(el('button', 'pl-btn pl-primary'), { type: 'button', textContent: text('linkOk') });
      Object.assign(input, { type: 'url', inputMode: 'url', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, placeholder: 'https://…', value: song.link || '' });
      input.setAttribute('aria-label', text('linkTitle'));
      msg.setAttribute('aria-live', 'polite');
      msg.textContent = text('linkHint');
      const tell = (t, bad = false) => { msg.textContent = t; msg.classList.toggle('pl-error', bad); };
      input.addEventListener('input', () => tell(text('linkHint')));
      row.append(input);
      if (navigator.clipboard?.readText) {
        const paste = Object.assign(el('button', 'pl-btn pl-paste'), { type: 'button', textContent: text('paste') });
        paste.addEventListener('click', async () => {
          try { input.value = (await navigator.clipboard.readText()).trim(); tell(text('linkHint')); }
          catch { tell(text('pasteFailed'), true); }   // not allowed: the field takes it by hand
          input.focus();
        });
        row.append(paste);
      }
      const submit = () => {
        let link = '';
        if (input.value.trim()) {
          try { link = AudioUrl.address(input.value); } catch (err) { tell(linkError(err), true); return; }
        }
        if (link || song.link) setLink(song, link);
        dialog.close();
        refocus(song, '.pl-link-edit');
      };
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      ok.addEventListener('click', submit);
      cancel.addEventListener('click', () => dialog.close());
      form.noValidate = true;
      form.append(Object.assign(el('p', 'pl-title'), { textContent: text('linkTitle') }), row, msg);
      dialog.append(form);
      foot.append(cancel, ok);
      setTimeout(() => input.select());
    });
  }

  // The player's copy: only the name (with its extension) of the file it has open. A recording not saved yet is saved
  // first (asked), and its saved file's name is kept. Resolves with the copy, null if cancelled; throws without a file.
  async function copyPlayer(song) {
    const d = (await host.capture('player')).data || {};
    let name = d.fileName;
    const key = d.file?.key;   // its fingerprint: how the song's file is known again (the audio is kept apart, in the songs store)
    if (!name) throw Object.assign(new Error('no file'), { noFile: true });
    if (d.unsaved) {
      const format = await new Promise((resolve) => askTake(song, resolve));
      if (!format) return null;
      name = await host.saveTake(format);
      if (!name) throw Object.assign(new Error('no file'), { noFile: true });
    }
    if (key) host.playerAudio(key).then((a) => { if (a) { hold(key, a); render(); } }).catch(() => {});   // at hand for the preview
    return { data: { file: fileRef(name, key) }, info: name, at: Date.now() };
  }

  // Load: every copy back into its app. The player needs the song's file: open there, or picked (Open …).
  // The player first and the metronome last: a change of the player's speed moves the metronome's tempo with it, and
  // the song's own tempo must win (also after the file is picked later).
  const LOAD_ORDER = ['player', 'metronome'];

  // Explanations the user can turn off ("Do not show again"), kept under HINTS_KEY: { needFile: true }.
  const HINTS_KEY = 'playlist:hints';
  const hintOff = (k) => { try { return JSON.parse(localStorage.getItem(HINTS_KEY))?.[k] === true; } catch { return false; } };
  const setHintOff = (k) => { try { localStorage.setItem(HINTS_KEY, JSON.stringify({ ...(JSON.parse(localStorage.getItem(HINTS_KEY)) || {}), [k]: true })); } catch {} };

  // The player loads a song only with its audio open: instructions (textKey), then the file picker from their Open
  // button (in that click: a picker needs it), or Load without audio. Turned off, loadSong loads without audio.
  // Load without audio: the player's settings that need no file (speed, transpose), at once.
  function explainFile(song, textKey, done, without, from) {
    const dialog = el('dialog', 'pl-dialog'), form = el('form', ''), check = el('label', 'pl-check'), box = el('input', '');
    const foot = el('div', 'pl-foot'), close = el('button', 'pl-btn'), bare = el('button', 'pl-btn'), open = el('button', 'pl-btn pl-primary');
    form.method = 'dialog';
    box.type = 'checkbox';
    check.append(box, Object.assign(el('span', ''), { textContent: text('dontShow') }));
    form.append(Object.assign(el('p', 'pl-title'), { textContent: text('needFileTitle') }),
      Object.assign(el('p', 'pl-text'), { textContent: text(textKey, { name: fileName(song) }) }), check);
    Object.assign(close, { type: 'button', textContent: text('close') });
    Object.assign(open, { type: 'submit', textContent: text('openFile') });
    Object.assign(bare, { type: 'button', textContent: text('noAudio') });
    close.addEventListener('click', () => dialog.close());
    let picked = null, noAudio = false;
    bare.addEventListener('click', () => { noAudio = true; dialog.close(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      picked = host.pickFile();
      dialog.close();
    });
    dialog.addEventListener('close', async () => {
      if (box.checked) setHintOff('needFile');
      dialog.remove();
      refocus(song, from);
      if (noAudio) { without(); return; }
      const file = picked && await picked;
      if (file) done(file);
    });
    const choices = el('div', 'pl-choices');   // the two ways to go on, together; Close apart at the left
    choices.append(bare, open);
    foot.classList.add('pl-split-foot');
    foot.append(close, choices);
    form.append(foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    open.focus();
  }
  const pickThen = (done) => host.pickFile().then((file) => file && done(file));

  // The file picked (after a Load that needed it, or from the status line): the player and, if that Load included it, the metronome again.
  function reopen(song, file) {
    const prev = loads.get(song.id) || {};
    const only = ['player', 'metronome'].filter((a) => a in prev);
    if (!only.includes('player')) only.unshift('player');   // picked before any Load (from the status line): the player alone
    loadSong(song, { file, only, keep: true });
  }

  // only: the apps to load; keep: add to the outcome of the last Load; noAudio: the player without its file.
  // When the song's audio is not open in the player (needFile): the instructions, offering to pick it or to load
  // without audio; turned off ("Do not show again"), without audio, silently. Either way the player and, if this Load
  // includes it, the metronome are applied again (a change of the player's speed moves the metronome's tempo), and
  // "Load audio file" stays beside Load.
  async function loadSong(song, { file = null, only = LOAD_ORDER, from = '.pl-load', keep = false, noAudio = false } = {}) {
    const res = keep ? { ...loads.get(song.id) } : {};
    for (const app of only) {
      if (!song[app] || (app === 'player' && !keyOf(song))) continue;   // a player copy without a fingerprint only names the file
      let here = app === 'player' && !file && !noAudio && keyOf(song) !== host.playerKey?.() ? heard.get(keyOf(song)) : null;   // loaded in the playlist: no need to ask for the file
      if (!here && app === 'player' && !file && !noAudio && keyOf(song) !== host.playerKey?.() && stored.has(keyOf(song))) {   // or stored on the device
        try { here = await songGet(keyOf(song)); if (here) heard.set(keyOf(song), here); } catch {}
      }
      try { res[app] = await host.apply(app, song[app].data, app === 'player' ? file || here || null : null, app === 'player' && noAudio); } catch { res[app] = 'error'; }
    }
    loads.set(song.id, res);
    if (file && res.player === 'ok') await keepAudio(keyOf(song), file);   // the player found it is the song's audio
    if (Object.values(res).every((r) => r === 'ok' || r === 'noAudio')) say(text('loaded'));
    render();
    refocus(song, res.player === 'needFile' || res.player === 'other' ? '.pl-open' : from);
    if (file || noAudio || res.player !== 'needFile') return;
    const again = { only: only.filter((a) => a === 'player' || a === 'metronome'), from, keep: true };
    if (hintOff('needFile')) loadSong(song, { ...again, noAudio: true });
    else explainFile(song, 'needFileText', (f) => loadSong(song, { ...again, file: f }), () => loadSong(song, { ...again, noAudio: true }), from);
  }

  // A link as its root domain ("m.youtube.com/watch?v=…" → "youtube.com"; "bbc.co.uk" keeps its three parts); an IP
  // address stays whole. The whole link is in the tooltip.
  function rootDomain(link) {
    let name = '';
    try { name = new URL(link).hostname.replace(/\.$/, ''); } catch {}
    if (!name) return link;
    if (/^[\d.]+$|^\[/.test(name)) return name;
    const parts = name.split('.');
    const two = parts.at(-1).length === 2 && /^(ac|co|com|edu|gov|net|org)$/.test(parts.at(-2) ?? '');
    return parts.slice(two ? -3 : -2).join('.');
  }

  // The last row: the song's link (opens in a new tab), or "not set"; the pencil adds or changes it, a cross after it removes it.
  function linkRow(song) {
    const li = el('li', 'pl-copy-row'), info = el('span', 'pl-info'), link = song.link;
    const opens = (node) => Object.assign(node, { href: link, target: '_blank', rel: 'noopener noreferrer', title: link });
    // its coloured label, as the Save buttons (filled once there is a link), opening the link's dialog
    const tag = el('button', 'pl-copy pl-url-tag');
    tag.innerHTML = URL_ICON;
    tag.prepend(Object.assign(el('span', ''), { textContent: text('linkTag') }));
    tag.dataset.held = String(!!link);
    li.style.setProperty('--pl-app', '#8a5cd0');
    const edit = Object.assign(el('button', 'pl-icon pl-edit pl-link-edit'), { type: 'button', innerHTML: RENAME_ICON });
    edit.title = text(link ? 'linkChange' : 'linkAdd');
    edit.setAttribute('aria-label', `${edit.title}: ${song.title}`);
    const change = () => (link ? askReplace(song, text('linkTag'), link, () => askLink(song)) : askLink(song));
    edit.addEventListener('click', () => askLink(song));   // the pencil does not ask, the URL chip does
    Object.assign(tag, { type: 'button', title: edit.title }).setAttribute('aria-label', `${edit.title}: ${song.title}`);
    tag.addEventListener('click', change);
    if (link) {
      const a = Object.assign(opens(el('a', 'pl-line pl-url')), { textContent: rootDomain(link) });
      const remove = Object.assign(el('button', 'pl-icon pl-edit'), { type: 'button', innerHTML: CROSS_ICON });
      remove.title = text('linkRemove');
      remove.setAttribute('aria-label', `${remove.title}: ${song.title}`);
      remove.addEventListener('click', () => { setLink(song, ''); refocus(song, '.pl-link-edit'); });
      info.append(a, edit, remove);
    } else info.append(Object.assign(el('span', 'pl-line pl-unset'), { textContent: text('linkNotSet') }), edit);
    li.append(tag, info);
    return li;
  }

  // Before saved info of a song (`what`: its app or its score; `held`: what it holds now) is replaced: resolves true to go on.
  // `go`: run in the Replace click itself, for what a browser only allows from a click (a file picker).
  function askReplace(song, what, held, go) {
    return new Promise((resolve) => {
      let yes = false;
      const dialog = small('pl-confirm', (d, f) => {
        const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
        const ok = Object.assign(el('button', 'pl-btn pl-danger'), { type: 'button', textContent: text('replace') });
        cancel.addEventListener('click', () => d.close());
        ok.addEventListener('click', () => { yes = true; d.close(); go?.(); });
        f.append(cancel, ok);
        d.append(Object.assign(el('p', 'pl-text pl-question'), { textContent: `${text('replaceAsk', { t: song.title, what })}\n${held}` }));
        setTimeout(() => cancel.focus());
      });
      dialog.addEventListener('close', () => resolve(yes));
    });
  }

  // One line per app: its copy button, then the summary of what the song holds from it; then Load and its outcome.
  function songBody(song, body) {
    // as a task's card in learn2learn: delete and rename, and the days it was done
    const actions = el('div', 'pl-actions');
    const remove = Object.assign(el('button', 'pl-icon pl-delete'), { type: 'button', innerHTML: DELETE_ICON });
    remove.title = remove.ariaLabel = `${text('delete')}: ${song.title}`;
    remove.addEventListener('click', () => small('pl-confirm', (d, f) => {
      const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
      const ok = Object.assign(el('button', 'pl-btn pl-danger'), { type: 'button', textContent: text('delete') });
      cancel.addEventListener('click', () => d.close());
      ok.addEventListener('click', () => {
        if (playingId === song.id) stopPreview();
        const fileKey = keyOf(song), scoreKey = song.score?.key;
        tasks.remove(song.id);
        delete extras[song.id];   // its copies go with it
        dropAudio(fileKey);
        dropScore(scoreKey);
        save();
        d.close();
        render();
      });
      f.append(cancel, ok);
      d.append(Object.assign(el('p', 'pl-text pl-question'), { textContent: text('confirmSong', { t: song.title }) }));
      setTimeout(() => cancel.focus());
    }));
    const rename = Object.assign(el('button', 'pl-icon'), { type: 'button', innerHTML: RENAME_ICON });
    rename.title = rename.ariaLabel = `${text('rename')}: ${song.title}`;
    rename.addEventListener('click', () => askName(text('rename'), text('songTitle'), (title) => {
      tasks.rename(song.id, title);
      render();
      root.querySelector(`.pl-song [aria-controls="pl-${song.id}"]`)?.focus();
    }, false, song.title, text('save')));
    actions.append(remove, rename, Object.assign(el('span', 'pl-days'), { textContent: text('daysDone', { t: song.days ?? 0 }) }));
    body.append(actions);
    const rows = el('ul', 'pl-copies');
    for (const app of APPS) {
      const li = el('li', 'pl-copy-row'), b = el('button', 'pl-copy');
      li.style.setProperty('--pl-app', host.color(app));
      b.type = 'button';
      b.dataset.app = app;
      b.dataset.held = String(!!song[app]);
      const label = text(`copy_${app}`);
      b.title = label;
      b.setAttribute('aria-label', `${label}: ${song.title}`);
      const icon = host.icon(app);
      b.append(Object.assign(el('span', ''), { textContent: text('copy') }));   // "Save", then the app's icon (its name is in the tooltip)
      if (icon) b.append(icon);
      b.addEventListener('click', async () => {
        if (song[app] && !await askReplace(song, text(app), summary(song, app))) { refocus(song, `.pl-copy[data-app="${app}"]`); return; }
        b.disabled = true;
        const prev = song[app];
        try {
          if (app === 'player') song[app] = await copyPlayer(song);   // only the file's name; null: cancelled
          else song[app] = await host.capture(app);
          if (!song[app]) { song[app] = prev; b.disabled = false; refocus(song, `.pl-copy[data-app="${app}"]`); return; }
          failed.delete(song.id);
          loads.delete(song.id);
          save();
          say(`${text('copied')}: ${text(app)}`);
        } catch (err) {
          failed.set(song.id, err?.noFile ? 'noFile' : app);
        }
        render();
        refocus(song, `.pl-copy[data-app="${app}"]`);
      });
      // one line, cut with an ellipsis (the whole text in its tooltip)
      const info = el('span', 'pl-info'), line = el('span', 'pl-line');
      if (failed.get(song.id) === app) { info.classList.add('pl-error'); line.textContent = text('copyFailed', { app: text(app) }); }
      else if (app === 'player' && failed.get(song.id) === 'noFile') { info.classList.add('pl-error'); line.textContent = text('noFile'); }
      else if (!song[app]) { line.textContent = text('notSet'); line.classList.add('pl-unset'); }   // nothing saved yet
      else line.textContent = summary(song, app);
      if (line.textContent) line.title = line.textContent;
      info.append(line);
      if (app === 'player') {   // the file of the copy, changed by picking another one, or by a link to it
        const edit = Object.assign(el('button', 'pl-icon pl-edit'), { type: 'button', innerHTML: OPEN_ICON });
        edit.title = text('editFile');
        edit.setAttribute('aria-label', `${text('editFile')}: ${song.title}`);
        edit.addEventListener('click', async () => {   // in the click: a picker needs it
          const file = await host.pickAny();
          if (!file) return;
          await setFile(song, file);
          refocus(song, '.pl-edit');
        });
        info.append(edit);
        if (song.player) {   // the song forgets its file: the copy goes, and its stored audio unless another song has it
          const clear = Object.assign(el('button', 'pl-icon pl-edit'), { type: 'button', innerHTML: CROSS_ICON });
          clear.title = text('fileRemove');
          clear.setAttribute('aria-label', `${clear.title}: ${song.title}`);
          clear.addEventListener('click', () => {
            removeFile(song);
            refocus(song, '.pl-edit');
          });
          info.append(clear);
        }
      }
      if (app === 'player' && failed.get(song.id) === 'prf') info.append(Object.assign(el('span', 'pl-note-line pl-error'), { textContent: text('prfGone') }));
      li.append(b, info);
      rows.append(li);
    }
    rows.append(scoreRow(song), linkRow(song));
    body.append(Object.assign(el('p', 'pl-muted pl-hint'), { textContent: text('songEmpty') }), rows);   // how the buttons work
    // Load, and what happened. Its label says what it loads: the metronome's copy, the player's (only once its audio is at hand:
    // until then, the file is asked by "Load audio file"), or both; with neither, "Load", disabled.
    const key = keyOf(song), inPlayer = !!key && key === host.playerKey?.(), inList = !!key && (inPlayer || heard.has(key) || stored.has(key));
    const hasMetro = !!song.metronome, hasPlayer = inList;   // the player's only once its audio is at hand (open there, or held here)
    const foot = el('div', 'pl-load-row');
    const label = hasMetro && hasPlayer ? text('loadBoth') : hasMetro ? text('loadMetronome') : hasPlayer ? text('loadPlayer') : text('load');
    const lb = tiny('pl-load', label, LOAD_ICON);
    lb.title = hasMetro || hasPlayer ? label : text('loadTitle');
    lb.setAttribute('aria-label', `${lb.title}: ${song.title}`);
    if (!hasMetro && !hasPlayer) { lb.disabled = true; lb.dataset.empty = ''; }   // nothing saved to load yet
    lb.addEventListener('click', async () => {   // the bottom Load: what its label says; once loaded, the panel closes on the player (or the metronome, if that is all it loaded)
      lb.disabled = true;
      await loadSong(song, hasPlayer ? {} : { only: ['metronome'] });
      const done = Object.values(loads.get(song.id) || {});
      if (done.length && done.every((r) => r === 'ok')) host.leave?.(hasPlayer ? 'player' : 'metronome');
    });
    const res = loads.get(song.id);
    const out = el('span', 'pl-info');
    const bad = res ? APPS.filter((app) => res[app] === 'error') : [];
    const askFile = () => {   // the song's audio, picked: into the playlist and the player
      const ob = tiny('pl-open', text('openFile'), OPEN_ICON);
      ob.addEventListener('click', () => pickThen((file) => { ob.disabled = true; reopen(song, file); }));   // in the click: a picker needs it
      return ob;
    };
    const askDownload = (url, from) => {
      const db = tiny('pl-download', text('download'), GLOBE_ICON);
      db.title = text('downloadFrom', { t: from });
      const label = db.lastElementChild;
      db.addEventListener('click', async () => {
        db.disabled = true;
        try {
          const file = await fetchAudio(url, { onProgress: (b, total) => { label.textContent = text('linkLoading', { t: sizeSoFar(b, total) }); } });
          if (keyOf(song)) reopen(song, file);   // checks that it is the song's audio, and keeps it
          else await setFile(song, file, true);   // the song has no file yet: this one
        } catch (err) {
          db.disabled = false;
          label.textContent = text('download');
          db.parentElement?.querySelector('.pl-link-msg')?.remove();
          db.parentElement?.append(Object.assign(el('span', 'pl-error pl-link-msg'), { textContent: linkError(err) }));
          say(linkError(err));
        }
      });
      return db;
    };
    if (bad.length) out.append(Object.assign(el('span', 'pl-error'), { textContent: bad.map((app) => text('loadFailed', { app: text(app) })).join(' ') }));
    else if (res?.player === 'other') out.append(Object.assign(el('span', 'pl-error'), { textContent: text('otherFile', { name: song.player.data.file.name }) }), ' ', askFile());
    else {
      // Shown as soon as the card is open: without the audio at hand, the button to open it.
      if (res && Object.values(res).every((r) => r === 'ok' || r === 'noAudio') && !key) out.append(text('loaded'));
      if (!inList) {   // its audio is nowhere at hand
        const from = song.link ? linkHost(song.link) : '';
        if (from) out.append(askDownload(song.link, from), ' ');   // an imported link: fetched only on this click
        if (key) out.append(askFile());
      }
    }
    if (out.firstChild) foot.append(out);
    foot.append(lb);   // at the right end, after its outcome
    // Export, first in the Load row, at the left: with the song's audio at hand, the player's Download dialog (the track is loaded there first
    // when it is not open); with only a metronome copy, the metronome's current settings as a preset file; else disabled.
    const xb = tiny('pl-export-song', text('exportShort'), EXPORT);
    xb.setAttribute('aria-label', `${text('exportShort')}: ${song.title}`);
    if (!hasMetro && !hasPlayer) xb.disabled = true;
    xb.addEventListener('click', async () => {
      xb.disabled = true;
      try {
        if (hasPlayer) {
          if (!inPlayer) { await loadSong(song, { only: ['player'], from: '.pl-export-song' }); if (loads.get(song.id)?.player !== 'ok') return; }
          host.leave?.('player');
          await host.exportPlayer();
        } else {
          const name = await host.exportMetronome(song.title);
          if (name) say(text('exported', { t: name }));
        }
      } catch {} finally { xb.disabled = false; }
    });
    foot.prepend(xb);
    body.append(foot);
  }

  // ---------- Clips and songs, kept on the device (IndexedDB `playlist-clips`) ----------
  // Three stores, all by the file's fingerprint. `scores`: the songs' scores (see setScore). `songs`: the whole audio (a Blob, up to SONG_MAX; the least recently used go
  // when the total passes the budget). `clips`: its first CLIP_S seconds, as a small mono WAV (22.05 kHz, 16 bit: about 390 KB),
  // always made, so a song whose audio was dropped (too big, evicted, no room) still previews (its button is then only
  // outlined). Both are made when the audio comes to the playlist (`hold`); the ones no song uses any more go at mount.
  const CLIP_S = 9, CLIP_HZ = 22050;
  let working = 0;   // exports and imports under way
  const clips = new Set(), making = new Set();   // the fingerprints that have a clip; the ones being made
  const SONG_MAX = 50 * 1024 * 1024;             // a bigger audio is not stored (as the player's own slot)
  const SONG_BUDGET = 1024 * 1024 * 1024;        // the most the stored songs take in all (less, 40% of the quota, if that is smaller)
  const stored = new Map(), storing = new Set(); // fingerprint -> { size, used } of the stored songs; the ones being stored
  let dbp = null;
  const db = () => dbp ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('playlist-clips', 3);
    r.onupgradeneeded = () => { for (const n of ['clips', 'songs', 'scores']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; resolve(r.result); };
    r.onerror = () => reject(r.error);
  });
  const idb = async (mode, fn, name = 'clips') => {
    const store = (await db()).transaction(name, mode).objectStore(name);
    return new Promise((resolve, reject) => { const r = fn(store); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  };
  const clipGet = (key) => idb('readonly', (st) => st.get(key));
  // a stored song: { blob, size, used }; reading it counts as using it
  async function songGet(key) {
    const rec = await idb('readonly', (st) => st.get(key), 'songs');
    if (!rec?.blob) return null;
    // read whole before the record is written back: in WebKit writing it kills the blob just read (NotSupportedError on play)
    const blob = new Blob([await rec.blob.arrayBuffer()], { type: rec.blob.type || rec.type });
    rec.used = Date.now();
    stored.set(key, { size: rec.size, used: rec.used });
    idb('readwrite', (st) => st.put({ ...rec, blob }, key), 'songs').catch(() => {});
    return rec.name ? new File([blob], rec.name, { type: blob.type }) : blob;
  }
  const storedBytes = () => [...stored.values()].reduce((n, v) => n + v.size, 0);
  async function budget() {
    try { const { quota } = await navigator.storage.estimate(); if (quota) return Math.min(SONG_BUDGET, quota * 0.4); } catch {}
    return SONG_BUDGET;
  }
  async function evict(keep) {   // the least recently used songs go until the total fits (never the one just stored)
    const max = await budget();
    while (storedBytes() > max) {
      const old = [...stored].filter(([k]) => k !== keep).sort((a, b) => a[1].used - b[1].used)[0];
      if (!old) break;
      stored.delete(old[0]);
      await idb('readwrite', (st) => st.delete(old[0]), 'songs').catch(() => {});
    }
  }
  function notice(msg) {   // the toast (as the backup reminder), and said to screen readers
    say(msg);
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('show');
    void toast.offsetWidth;   // restarts the animation
    toast.classList.add('show');
  }
  // the size of a playlist's stored audio ("12 MB", in the page's language), '' when none of its songs is stored
  function sizeOf(p) {
    const bytes = [...new Set(p.songs.map(keyOf).filter(Boolean))].reduce((n, k) => n + (stored.get(k)?.size || 0), 0);
    return bytes ? fmtBytes(bytes) : '';
  }
  function fmtBytes(bytes) {
    const big = bytes >= 1024 ** 3, v = bytes / (big ? 1024 ** 3 : 1048576);
    try { return new Intl.NumberFormat(document.documentElement.lang || undefined, { style: 'unit', unit: big ? 'gigabyte' : 'megabyte', unitDisplay: 'narrow', maximumFractionDigits: v < 10 ? 1 : 0 }).format(v); }
    catch { return `${v.toFixed(v < 10 ? 1 : 0)} ${big ? 'GB' : 'MB'}`; }
  }
  async function storeSong(key, audio) {
    if (!key || !audio || storing.has(key) || !window.indexedDB) return;
    if (audio.size > SONG_MAX) { notice(text('tooBig')); return; }
    storing.add(key);
    try {
      if (stored.has(key)) {   // already there: only used again
        stored.get(key).used = Date.now();
      } else {
        // a copy of the bytes: WebKit stored the audio sliced out of an imported ZIP as the whole ZIP
        const blob = new Blob([await audio.arrayBuffer()], { type: audio.type });
        const rec = { blob, name: audio.name || '', type: audio.type || '', size: audio.size, used: Date.now() };
        await idb('readwrite', (st) => st.put(rec, key), 'songs');
        stored.set(key, { size: rec.size, used: rec.used });
        navigator.storage?.persist?.().catch?.(() => {});
        await evict(key);
        render();
      }
    } catch { notice(text('tooBig')); }   // no room (QuotaExceededError) or private mode: its clip remains
    storing.delete(key);
  }
  async function loadClips() {   // at mount: which clips and songs there are; the ones no song needs are deleted
    try {
      const used = new Set(lists().flatMap((p) => p.songs.map(keyOf)).filter(Boolean));
      const keys = await idb('readonly', (st) => st.getAllKeys());
      for (const k of keys) { if (used.has(k)) clips.add(k); else idb('readwrite', (st) => st.delete(k)).catch(() => {}); }
      const recs = await idb('readonly', (st) => st.getAll(), 'songs'), skeys = await idb('readonly', (st) => st.getAllKeys(), 'songs');
      // (a blob that is not of the size noted was stored whole with the file it was cut from, see storeSong: unplayable)
      skeys.forEach((k, i) => { if (used.has(k) && recs[i].blob?.size === recs[i].size) stored.set(k, { size: recs[i].size || 0, used: recs[i].used || 0 }); else idb('readwrite', (st) => st.delete(k), 'songs').catch(() => {}); });
      const scoresUsed = new Set(lists().flatMap((p) => p.songs.map((x) => x.score?.key)));
      for (const k of await idb('readonly', (st) => st.getAllKeys(), 'scores')) if (!scoresUsed.has(k)) idb('readwrite', (st) => st.delete(k), 'scores').catch(() => {});
      render();
    } catch {}
  }
  // the first seconds, decoded where only a head of the file is needed (a longer head if it came short, the whole file for a
  // format that needs its end, like some m4a), mixed down to mono at CLIP_HZ and written as a WAV with a short fade out
  async function clipOf(audio) {
    const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    let buf = null;
    for (const size of [768 * 1024, 4 * 1024 * 1024, Infinity]) {
      const whole = size >= audio.size;
      try {
        buf = await new Ctx(1, 1, CLIP_HZ).decodeAudioData(await audio.slice(0, size).arrayBuffer());
        if (buf.duration >= CLIP_S || whole) break;
      } catch { buf = null; if (whole) break; }
    }
    if (!buf) throw new Error('not decoded');
    const n = Math.min(buf.length, CLIP_S * CLIP_HZ), mono = new Float32Array(n), fade = Math.min(n, Math.round(0.08 * CLIP_HZ));
    for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels; }
    for (let i = 0; i < fade; i++) mono[n - 1 - i] *= i / fade;
    const out = new DataView(new ArrayBuffer(44 + n * 2));
    const str = (o, t) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, CLIP_HZ, true); out.setUint32(28, CLIP_HZ * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    str(36, 'data'); out.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) out.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, mono[i])) * 32767), true);
    return new Blob([out], { type: 'audio/wav' });
  }
  // a song or playlist deleted: the stored audio and clip go, unless a remaining song has the same file
  function dropAudio(key) {
    if (!key || lists().some((p) => p.songs.some((x) => keyOf(x) === key))) return;
    clips.delete(key); stored.delete(key); heard.delete(key);
    idb('readwrite', (st) => st.delete(key)).catch(() => {});
    idb('readwrite', (st) => st.delete(key), 'songs').catch(() => {});
  }
  async function makeClip(key, audio) {
    if (!key || !audio || clips.has(key) || making.has(key) || !window.indexedDB) return;
    making.add(key);
    try {
      const blob = await clipOf(audio);
      await idb('readwrite', (st) => st.put(blob, key));
      clips.add(key);
      render();
    } catch {}
    making.delete(key);
  }
  // A song's audio comes to the playlist: kept in memory for the session, stored on the device, and its clip made, once.
  function hold(key, audio) {
    if (!key || !audio) return;
    heard.set(key, audio);
    storeSong(key, audio);
    makeClip(key, audio);
  }

  // ---------- Preview: the start of a song, heard from its card, apart from the player ----------
  // The audio is the one at hand: kept by fingerprint when it was copied (the player's open file), picked for the song
  // (its .1pr or audio), the player's open track, or the one stored on the device (`songs`), else only its stored clip.
  // One plays at a time, from the start.
  const heard = new Map();   // fingerprint -> its audio (a File or Blob)
  const ear = new Audio();
  let playingId = null, earUrl = null, limit = null;   // limit: seconds after which it stops (the Title Game), null = to the end
  const keyOf = (song) => song.player?.data?.file?.key;
  const whole = (song) => !!keyOf(song) && (heard.has(keyOf(song)) || stored.has(keyOf(song)) || keyOf(song) === host.playerKey?.());   // the whole audio is at hand
  const canPreview = (song) => whole(song) || (!!keyOf(song) && clips.has(keyOf(song)));   // else only its clip
  function paintPlay(b, title) {
    const on = b.dataset.song === playingId;
    b.innerHTML = on ? '<span class="pl-count" aria-hidden="true"></span>' : PLAY;   // playing: the time left, in place of a stop icon (a click still stops)
    if (on) countdown();
    b.setAttribute('aria-pressed', String(on));
    b.title = b.ariaLabel = text(on ? 'stop' : b.dataset.clip === 'true' ? 'playClip' : 'play', { t: title });
  }
  // the time left of the preview in its button: seconds, and m:ss from a minute on
  function countdown() {
    const c = root.querySelector(`[data-song="${playingId}"] .pl-count`);   // a card's preview button, or the game's
    if (!c) return;
    const left = Number.isFinite(ear.duration) ? Math.max(0, Math.ceil(Math.min(ear.duration, limit ?? Infinity) - ear.currentTime)) : null;
    c.textContent = left === null ? '…' : left < 60 ? String(left) : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  ear.addEventListener('timeupdate', countdown);
  ear.addEventListener('timeupdate', () => { if (limit && ear.currentTime >= limit) stopPreview(); });
  ear.addEventListener('loadedmetadata', countdown);
  const paintAll = () => {
    root.querySelectorAll('.pl-play').forEach((b) => paintPlay(b, b.closest('.pl-song').querySelector('.pl-label').textContent));
    paintGamePlay();
  };
  function stopPreview() {
    ear.pause();
    if (earUrl) { URL.revokeObjectURL(earUrl); earUrl = null; }
    playingId = null;
    limit = null;
    if (root) paintAll();
  }
  ear.addEventListener('ended', stopPreview);
  // a song's audio, the best at hand: the whole song (held, stored, or the player's), else only its first seconds; null if none
  async function audioOf(song) {
    const key = keyOf(song);
    let audio = heard.get(key);
    if (!audio && stored.has(key)) { try { audio = await songGet(key); } catch {} }
    if (!audio) { try { audio = await host.playerAudio(key); } catch {} }
    if (audio) hold(key, audio);   // the whole song
    else { try { audio = await clipGet(key); } catch {} }   // only its first seconds
    if (!audio) clips.delete(key);   // not at hand any more
    return audio || null;
  }
  async function preview(song, button) {
    if (playingId === song.id) { stopPreview(); return; }
    stopPreview();
    const key = keyOf(song);
    const audio = await audioOf(song);
    if (!audio) { render(); return; }
    earUrl = URL.createObjectURL(audio);
    ear.src = earUrl;
    playingId = song.id;
    paintAll();
    try { await ear.play(); } catch { stopPreview(); }
    button.focus();
  }
  // ---------- Title Game: hear the first seconds of a song of the playlist, guess its title among three ----------
  // In memory only (like ear training's score): one game at a time, `game = { id: playlist id, right, wrong, round }`,
  // `round = { song, options: [3 songs], picked: song id | null }`. The playlist's card, while it is on, shows only the game
  // (`gameBody()`): Play and Exit, the tally, the three titles. Play starts a round (a song with audio at hand, never twice
  // in a row if there is another) and plays its first CLIP_S seconds with the preview's countdown (`limit`); played again
  // during a round it replays it; after the answer it starts the next. One try a round.
  const GAME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 9a2.5 2.5 0 1 1 3.500 2.3c-.7.4-1 .9-1 1.700M12 17v.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  // The random start toggle's icon: a clock with a 0 on top and its hand at zero; on, the hand has turned and RANDOM (all
  // caps, small) arcs over the 0 (css shows the label and turns the hand from aria-pressed).
  const clockIcon = (label) => `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><path id="pl-clock-arc" d="M6.600 17.400A9.500 9.500 0 0 1 25.400 17.400"/></defs>
<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="16" cy="19" r="7"/><path class="hand" d="M16 19V14.500"/></g>
<circle cx="16" cy="19" r="1.100" fill="currentColor"/>
<text class="zero" x="16" y="10.500" text-anchor="middle" font-size="6" font-weight="700" fill="currentColor">0</text>
<text class="ring" font-size="4.300" font-weight="700" letter-spacing="-0.150" text-anchor="middle" fill="currentColor"><textPath href="#pl-clock-arc" startOffset="50%">${label.toLocaleUpperCase().replace(/[<&]/g, '')}</textPath></text></svg>`;
  const RIGHT_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 16.5l6 6L25 10"/></svg>';
  const WRONG_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M9 9l14 14M23 9L9 23"/></svg>';
  let game = null;
  // Score: the share of right answers in the game on (right / answered, %). The record is the best score of any game of that
  // playlist, kept on the device (`playlist:game:best` = { playlist id: % }); only games of BEST_MIN answers or more count.
  // Option: start each round at a random place of the song (a whole audio longer than GAME_S; a clip always starts at 0), kept in
  // `playlist:game:random`; the place is drawn once per round, so a replay starts at the same place.
  const RANDOM_KEY = 'playlist:game:random';
  const randomStart = () => localStorage.getItem(RANDOM_KEY) === '1';
  const BEST_KEY = 'playlist:game:best', BEST_MIN = 5;
  const readBest = () => { try { const b = JSON.parse(localStorage.getItem(BEST_KEY)); return b && typeof b === 'object' ? b : {}; } catch { return {}; } };
  const scoreOf = () => { const n = game.right + game.wrong; return n ? Math.round(game.right / n * 100) : null; };
  function noteScore() {   // after each answer
    const sc = scoreOf(), best = readBest();
    if (game.right + game.wrong < BEST_MIN || sc <= (best[game.id] ?? -1)) return;
    best[game.id] = sc;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch {}
  }
  const GAME_S = 15;                             // the seconds of a song heard in a round (a clip has its own, CLIP_S)
  const NEXT_S = 3;                              // after a pick: the sound stops, this many seconds are counted in Play, then the next round plays by itself
  let nextTimer = null, nextLeft = 0;
  const cancelNext = () => { clearInterval(nextTimer); nextTimer = null; };
  // the round's timer (right of Play, with a bar under it): from the sound's start (each Play restarts it) to the pick, capped at the
  // seconds that play; after the pick, or a click on Guess! (the sound stops), that time stays
  let clock = null;
  const stopClock = () => { clearInterval(clock); clock = null; };
  const capOf = (r) => r.cap ?? GAME_S;
  const roundTime = (r) => Math.min(capOf(r), r.t0 != null ? (performance.now() - r.t0) / 1000 : 0);
  const elapsed = () => { const r = game?.round; return !r ? 0 : r.picked || r.held ? r.time : roundTime(r); };
  const clockText = () => `${elapsed().toFixed(1)} s`;
  const barLevel = (f) => (f >= 0.9 ? 'late' : f >= 0.7 ? 'warn' : '');   // the bar: yellow from 70%, red from 90% of the time
  function paintClock() {
    const t = root?.querySelector('.pl-game-timer'), bar = root?.querySelector('.pl-game-progress > span'), r = game?.round;
    if (t) t.textContent = clockText();
    if (bar) {
      const f = r ? Math.min(1, elapsed() / capOf(r)) : 0;
      bar.style.width = `${f * 100}%`;
      bar.dataset.level = barLevel(f);
    }
    if (r && !r.picked && !r.held && r.t0 != null && (performance.now() - r.t0) / 1000 >= capOf(r)) gameTimeout();
  }
  function startClock() {
    stopClock();
    clock = setInterval(paintClock, 100);
  }
  function startNext() {
    cancelNext();
    nextLeft = NEXT_S;
    paintGamePlay();
    nextTimer = setInterval(() => {
      if (!game) { cancelNext(); return; }
      if (--nextLeft > 0) { paintGamePlay(); return; }
      cancelNext();
      gamePlay();
    }, 1000);
  }
  const playable = (song) => !!keyOf(song) && canPreview(song);
  const gameReady = (p) => p.songs.length >= 3 && p.songs.some(playable);
  const mix = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const gamePlaylist = () => game && lists().find((p) => p.id === game.id);
  function startGame(p) {
    if (!gameReady(p)) return;
    stopPreview();
    game = { id: p.id, right: 0, wrong: 0, sum: 0, round: null };
    open.add(p.id);
    render();
    root.querySelector('.pl-game-play')?.focus();
  }
  function exitGame() {
    cancelNext();
    stopClock();
    stopPreview();
    const id = game?.id;
    game = null;
    render();
    root.querySelector(`.pl-game-btn[data-id="${id}"]`)?.focus();
  }
  function nextRound(p) {
    const pool = p.songs.filter(playable), prev = game.round?.song.id;
    const fresh = pool.filter((x) => x.id !== prev), from = fresh.length ? fresh : pool;
    const song = from[Math.floor(Math.random() * from.length)];
    game.round = { song, options: mix([song, ...mix(p.songs.filter((x) => x.id !== song.id)).slice(0, 2)]), picked: null };
  }
  async function gamePlay() {
    const waiting = nextTimer !== null;   // Play during the count: no more waiting
    cancelNext();
    if (playingId === 'game' && !waiting) {   // a click on Guess!: the sound and the round timer stop (Replay goes on from that time)
      const r = game?.round;
      if (r && !r.picked && r.t0 != null) { r.time = roundTime(r); r.held = true; stopClock(); }
      stopPreview();
      paintClock();
      return;
    }
    stopPreview();
    let p = gamePlaylist();
    if (!p) return;
    if (!game.round || game.round.picked) { nextRound(p); paintGame(); }
    const round = game.round, audio = await audioOf(round.song);
    if (game?.round !== round) return;   // exited, or another round, meanwhile
    if (!audio) {   // not at hand any more: the game goes on with another song, or ends if none is left
      p = gamePlaylist();
      if (!p || !gameReady(p)) game = null; else game.round = null;
      render();
      return;
    }
    earUrl = URL.createObjectURL(audio);
    ear.src = earUrl;
    let from = 0;
    if (randomStart()) {
      if (!Number.isFinite(ear.duration)) await new Promise((r) => { for (const ev of ['loadedmetadata', 'error']) ear.addEventListener(ev, r, { once: true }); });
      if (game?.round !== round) return;
      if (round.start == null) round.start = Number.isFinite(ear.duration) && ear.duration > GAME_S + 1 ? Math.random() * (ear.duration - GAME_S) : 0;
      from = round.start;
      ear.currentTime = from;
    }
    limit = from ? from + GAME_S : GAME_S;   // a song with only its clip stored plays the clip's seconds
    playingId = 'game';
    paintAll();
    try { await ear.play(); } catch { stopPreview(); return; }
    round.cap = Math.min(GAME_S, Number.isFinite(ear.duration) ? ear.duration - from : GAME_S);   // what plays: a clip's seconds, at most GAME_S
    round.t0 = performance.now();   // every Play (a replay too) restarts the timer
    round.held = false;
    startClock();
    if (!round.picked) root.querySelector('.pl-choice')?.focus();
  }
  function gamePick(song) {
    const round = game?.round;
    if (!round || round.picked) return;
    round.picked = song.id;
    round.time = round.held ? round.time : roundTime(round);
    stopClock();
    const ok = song.id === round.song.id;
    game[ok ? 'right' : 'wrong']++;
    if (ok) game.sum += round.time;
    noteScore();
    say(ok ? `${text('gameRight')}: ${song.title}` : `${text('gameWrong')}. ${text('gameWas', { t: round.song.title })}`);
    stopPreview();   // the song stops at the pick
    paintGame();
    startNext();
    root.querySelector('.pl-game-play')?.focus();
  }
  // Time is up: no answer. The right title is shown, it counts as a miss, and the next round is counted in (as after a pick).
  function gameTimeout() {
    const round = game?.round;
    if (!round || round.picked) return;
    round.picked = 'timeout';
    round.time = capOf(round);
    stopClock();
    game.wrong++;
    noteScore();
    say(`${text('gameWrong')}. ${text('gameWas', { t: round.song.title })}`);
    stopPreview();
    paintGame();
    startNext();
  }
  function paintGamePlay() {   // its label: Start, Replay (a round is open), Ready… 3 (the wait), Guess! 9 (the sound)
    const b = root?.querySelector('.pl-game-play');
    if (!b) return;
    const on = playingId === 'game', waiting = nextTimer !== null;
    const label = on ? text('gameGuess') : waiting ? text('gameReady') : game?.round && !game.round.picked ? text('gameReplay') : text('gameStart');
    b.replaceChildren(Object.assign(el('span', 'pl-game-label'), { textContent: label }));
    if (waiting) b.append(Object.assign(el('span', 'pl-count'), { textContent: String(nextLeft) }));   // only the wait is counted
    b.toggleAttribute('data-waiting', waiting);   // yellow while the next round is counted
    b.setAttribute('aria-pressed', String(on));
    b.title = b.ariaLabel = on ? text('gameStop') : text('gamePlay', { t: CLIP_S });
  }
  function paintGame() {   // the game's part of the card only (the rest of the list stays as it is)
    const old = root?.querySelector('.pl-game'), p = gamePlaylist();
    if (old && p) { old.replaceWith(gameBody(p)); paintGamePlay(); }
  }
  function gameBody(p) {
    const box = el('div', 'pl-game'), bar = el('div', 'pl-game-bar');
    const play = Object.assign(el('button', 'pl-game-play'), { type: 'button' });
    play.dataset.song = 'game';
    play.addEventListener('click', gamePlay);
    const exit = Object.assign(el('button', 'pl-btn pl-game-exit'), { type: 'button', textContent: text('gameExit') });
    exit.addEventListener('click', exitGame);
    const clockBox = el('div', 'pl-game-clock'), timer = Object.assign(el('span', 'pl-game-timer'), { textContent: clockText() });
    const progress = el('div', 'pl-game-progress'), fill = document.createElement('span');
    clockBox.setAttribute('aria-hidden', 'true');
    if (game.round) { const f = Math.min(1, elapsed() / capOf(game.round)); fill.style.width = `${f * 100}%`; fill.dataset.level = barLevel(f); }
    progress.append(fill);
    clockBox.append(timer, progress);
    bar.append(play, exit);
    const tally = el('p', 'pl-tally');
    for (const [cls, n, icon, label] of [['right', game.right, RIGHT_ICON, text('gameRight')], ['wrong', game.wrong, WRONG_ICON, text('gameWrong')]]) {
      const span = el('span', cls);
      span.title = label;
      span.innerHTML = icon;
      span.append(Object.assign(document.createElement('b'), { textContent: n }), Object.assign(el('span', 'pl-sr'), { textContent: label }));
      tally.append(span);
    }
    const avg = el('span', 'pl-avg');
    avg.append(Object.assign(el('span', ''), { textContent: text('gameAvg') }), ' ', Object.assign(document.createElement('b'), { textContent: game.right ? `${(game.sum / game.right).toFixed(1)} s` : '–' }));
    const score = el('p', 'pl-score'), sc = scoreOf(), rec = readBest()[game.id];
    for (const [cls, label, v] of [['now', text('gameScore'), sc], ['best', text('gameBest'), rec]]) {
      const span = el('span', cls);
      span.append(label, ' ', Object.assign(document.createElement('b'), { textContent: v == null ? '–' : `${v}%` }));
      score.append(span);
    }
    score.append(avg);   // the average time at the right of the score line
    const rnd = Object.assign(el('button', 'pl-tiny pl-game-random'), { type: 'button', innerHTML: clockIcon(text('gameRandomShort')) });   // a toggle, icon only
    rnd.title = text('gameRandom');
    rnd.setAttribute('aria-label', text('gameRandom'));
    rnd.setAttribute('aria-pressed', String(randomStart()));
    rnd.addEventListener('click', () => {
      try { localStorage.setItem(RANDOM_KEY, randomStart() ? '0' : '1'); } catch {}
      rnd.setAttribute('aria-pressed', String(randomStart()));
    });
    tally.prepend(clockBox);   // the round's timer, left of the counters
    bar.prepend(rnd);   // left of Play
    box.append(bar, tally, score);
    box.prepend(Object.assign(el('h3', 'pl-game-title'), { textContent: text('gameTitle') }));
    const round = game.round;
    if (round) {
      const list = el('div', 'pl-choices');
      list.setAttribute('role', 'group');
      for (const song of round.options) {
        const b = Object.assign(el('button', 'pl-choice'), { type: 'button' });
        b.append(Object.assign(el('span', ''), { textContent: song.title }));
        if (round.picked) {
          b.disabled = true;
          if (song.id === round.song.id) { b.dataset.state = 'right'; b.insertAdjacentHTML('beforeend', RIGHT_ICON); }
          else if (song.id === round.picked) { b.dataset.state = 'wrong'; b.insertAdjacentHTML('beforeend', WRONG_ICON); }
        }
        b.addEventListener('click', () => gamePick(song));
        list.append(b);
      }
      box.append(list);
    }
    queueMicrotask(paintGamePlay);   // the Play button is in the page by then
    return box;
  }

  // A song's audio is at hand: kept for its preview. A .1pr: its audio part (header "PRF1", its length, the JSON, the audio).
  async function keepAudio(key, file) {
    if (!key || !file) return;
    let audio = file;
    if (/\.1pr$/i.test(file.name || '')) {
      try {
        const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        if (new TextDecoder().decode(head.subarray(0, 4)) !== 'PRF1') return;
        const len = new DataView(head.buffer).getUint32(4, true);
        const h = JSON.parse(await file.slice(8, 8 + len).text());
        audio = new File([file.slice(8 + len)], typeof h?.name === 'string' && h.name ? h.name : 'audio', { type: typeof h?.type === 'string' ? h.type : '' });
      } catch { return; }
    }
    hold(key, audio);
  }

  // A playlist as a file (downloaded): a printable page with only its title and its songs, in the playlist's order, each with its
  // final tempo (its metronome copy's bpm × multiplier); inside it, as
  // JSON for a later import, the playlist (name, colour, songs in their order, each with its copies: the player's file by
  // reference, with its markers, loop, start mark and beat grid, and the name of its .1pr, never the audio; no history):
  // <script type="application/json" id="one-practice-room-playlist">{ app, kind, version, exported, name, color, songs }
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // What the page shows, asked before the download: its tempo and the song's markers; the heading and the
  // songs are always there. The last choices are kept under EXPORT_KEY. The hidden JSON and the link keep everything.
  const EXPORT_KEY = 'playlist:export';
  const exportChoice = () => { let c = null; try { c = JSON.parse(localStorage.getItem(EXPORT_KEY)); } catch {} return { tempo: c?.tempo !== false, markers: c?.markers !== false, links: c?.links !== false, audio: c?.audio === true, format: c?.format === 'zip' ? 'zip' : 'html' }; };
  // The dialog: the format (the page alone, or a ZIP, which can also hold the audio: including it forces the ZIP), then
  // what the page shows.
  function askExport(p) {
    const saved = exportChoice(), boxes = {};
    let format = saved.format;   // the one chosen by hand: back when the audio is unticked
    small('pl-confirm', (d, f) => {
      const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
      const ok = Object.assign(el('button', 'pl-btn pl-primary'), { type: 'button', textContent: text('exportShort') });
      const check = (name, label, on, type = 'checkbox') => {
        const line = el('label', 'pl-check'), box = el('input', '');
        Object.assign(box, { type, name, checked: on });
        line.append(box, Object.assign(el('span', ''), { textContent: label }));
        return [line, box];
      };
      const group = (title) => {
        const set = el('fieldset', 'pl-group');
        set.append(Object.assign(el('legend', ''), { textContent: title }));
        d.append(set);
        return set;
      };
      d.append(Object.assign(el('p', 'pl-title'), { textContent: text('export') }));

      const file = group(text('exportFormat')), radios = {};
      for (const [value, key] of [['html', 'exportHtml'], ['zip', 'exportZip']]) {
        const [line, box] = check('plFormat', text(key), false, 'radio');
        box.addEventListener('change', () => { format = value; });
        radios[value] = box;
        file.append(line);
      }
      // the audio (in a ZIP only), with its size
      const keys = [...new Set(p.songs.map(keyOf).filter(Boolean))], bytes = keys.reduce((n, k) => n + (stored.get(k)?.size || heard.get(k)?.size || 0), 0);
      const [line, audio] = check('plAudio', bytes ? `${text('exportAudio')} (${fmtBytes(bytes)})` : text('exportAudio'), saved.audio && !!keys.length);
      audio.disabled = !keys.length;
      file.append(line);
      const sync = () => {
        radios[audio.checked ? 'zip' : format].checked = true;
        radios.html.disabled = audio.checked;
      };
      audio.addEventListener('change', sync);
      sync();

      const page = group(text('exportPage'));
      for (const [k, key] of [['tempo', 'exportTempo'], ['markers', 'exportMarkers'], ['links', 'exportLinks']]) {
        const [line, box] = check(k, text(key), saved[k]);
        boxes[k] = box;
        page.append(line);
      }

      cancel.addEventListener('click', () => d.close());
      ok.addEventListener('click', () => {
        const choice = { tempo: boxes.tempo.checked, markers: boxes.markers.checked, links: boxes.links.checked, audio: audio.checked, format };
        try { localStorage.setItem(EXPORT_KEY, JSON.stringify(choice)); } catch {}
        d.close();
        exportList(p, { ...choice, format: choice.audio ? 'zip' : format });
      });
      f.append(cancel, ok);
      setTimeout(() => ok.focus());
    });
  }
  // ---------- A file's practice data (markers, loop, start mark, beat grid) ----------
  // The player keeps it in its own memory, by the audio's fingerprint (same origin), and a song's copy only names the
  // file. Copies made by older versions may still hold a `track`: used where the memory has nothing for the file.
  const PLAYER_FILES_KEY = 'player:files:v1';   // as FILES_KEY in player/app.js
  const sec = (t) => (Number.isFinite(t) && t >= 0 ? Math.round(t * 1000) / 1000 : null);
  // Validated (an imported one can be anything), as the player reads it; null when it holds nothing.
  function cleanTrack(r) {
    if (!r || typeof r !== 'object') return null;
    const markers = (Array.isArray(r.markers) ? r.markers : []).slice(0, 500)
      .filter((m) => m && sec(m.t) !== null && typeof m.name === 'string')
      .map((m) => ({ t: sec(m.t), name: m.name.trim().slice(0, 24) })).sort((x, y) => x.t - y.t);
    const a = sec(r.a), b = sec(r.b), loop = a !== null && b !== null && b > a, start = sec(r.start) || null, g = r.grid;
    const grid = g && Number.isFinite(g.t0) && Number.isFinite(g.step) && g.step >= 0.05 && g.step <= 5
      ? { t0: g.t0, step: g.step, ...(g.fixed === true && { fixed: true }) } : null;
    if (!markers.length && !loop && start === null && !grid) return null;
    return { markers, seq: Number.isInteger(r.seq) && r.seq >= 1 ? r.seq : markers.length + 1, a: loop ? a : null, b: loop ? b : null, start, grid };
  }
  // This device's data for the file `key`: the player's memory, else what `song` (of that file) still holds.
  function myTrack(key, song) {
    if (!key) return null;
    let entry;
    try { entry = JSON.parse(localStorage.getItem(PLAYER_FILES_KEY))?.[key]; } catch {}
    return cleanTrack(entry || (song && keyOf(song) === key ? song.player.data.track : null));
  }
  // The player does not answer (still loading): into its memory from here, keeping the most recent files as it does.
  function writeTracks(tracks) {
    let files = {};
    try { files = JSON.parse(localStorage.getItem(PLAYER_FILES_KEY)) || {}; } catch {}
    for (const { key, name, track } of tracks) files[key] = { ...files[key], ...track, name: files[key]?.name || name, used: Date.now() };
    for (const k of Object.keys(files).sort((x, y) => (files[y]?.used || 0) - (files[x]?.used || 0)).slice(100)) delete files[k];
    localStorage.setItem(PLAYER_FILES_KEY, JSON.stringify(files));
  }
  // a song's markers' names, in the order of the track
  const markerNames = (song) => (myTrack(keyOf(song), song)?.markers || []).map((m) => m.name).filter(Boolean);
  const sameMarkers = (x, y) => x.length === y.length && x.every((m, i) => m.name === y[i].name && Math.abs(m.t - y[i].t) < 0.01);
  // a player copy without the practice data: that goes into the player's memory
  const bare = (player) => { const { track, ...data } = player.data; return { ...player, data }; };
  const fileBase = (name) => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim() || 'playlist';
  function download(blob, name) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    say(text('exported', { t: name }));
  }
  async function exportList(p, choice = {}) {
    if (choice.format !== 'zip') { download(new Blob([await buildPage(p, choice)], { type: 'text/html' }), `${fileBase(p.name)}.html`); return; }
    working++;
    notice(text('zipping'));
    try { download(await buildZip(p, choice), `${fileBase(p.name)}_1PR-playlist.zip`); }
    catch (err) {
      console.error('ZIP export', err);
      const why = `${err?.name}: ${err?.message}`;
      notice(err?.missing ? text('exportMissing', { t: err.song }) : err?.song ? text('exportFailedSong', { t: err.song, why }) : `${text('exportFailed')} (${why})`);
    }
    working--;
  }
  // The ZIP: the same page, and beside it, if asked, the songs' audio, stored as it is (already compressed). `audio` in the page's
  // data says which file is which: [{ key (fingerprint), path, name, type }]. The audio stored on the device (IndexedDB),
  // else the original file (picked this session, or open in the player); neither: an error names the song (never its clip). The output is gathered in Blobs, so that the archive is never whole in JS memory.
  async function buildZip(p, choice) {
    const files = [], used = new Set(), scores = [];
    for (const [i, song] of p.songs.entries()) {   // the scores, always
      const key = song.score?.key;
      if (!key || scores.some((f) => f.key === key)) continue;
      const rec = await idb('readonly', (st) => st.get(key), 'scores').catch(() => null);
      if (!rec?.blob) throw Object.assign(new Error('score not found'), { song: song.title });
      const name = rec.name || song.score.name, ext = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] || '';
      scores.push({ key, blob: rec.blob, name, song: song.title, type: rec.type || '', path: `scores/${String(i + 1).padStart(2, '0')} ${fileBase(song.title)}${ext}` });
    }
    for (const [i, song] of (choice.audio ? p.songs : []).entries()) {
      const key = keyOf(song);
      if (!key || used.has(key)) continue;
      let blob = stored.has(key) ? await songGet(key).catch(() => null) : null;
      if (!blob) {   // not stored any more: the original file, which may have been moved or changed since
        blob = heard.get(key) || await host.playerAudio(key).catch(() => null);
        try { await blob.slice(0, 1).arrayBuffer(); }
        catch { throw Object.assign(new Error('audio not found'), { song: song.title, missing: true }); }
      }
      used.add(key);
      const name = blob.name || song.player.data.file.name || song.title, ext = /\.[a-z0-9]{1,5}$/i.exec(name)?.[0] || '';
      files.push({ key, blob, name, song: song.title, type: blob.type || '', path: `audio/${String(i + 1).padStart(2, '0')} ${fileBase(song.title)}${ext}` });
    }
    const refs = (list) => list.map(({ key, path, name, type }) => ({ key, path, name, type }));
    const page = await buildPage(p, choice, refs(files), refs(scores));
    const parts = [];
    let chunks = [], size = 0, failed = null;
    const flush = () => { if (chunks.length) parts.push(new Blob(chunks)); chunks = []; size = 0; };
    const zip = new fflate.Zip((err, chunk) => { if (err) { failed = err; return; } chunks.push(chunk); size += chunk.length; if (size > 8 * 1024 * 1024) flush(); });
    const add = async (path, blob) => {
      const entry = new fflate.ZipPassThrough(path);
      zip.add(entry);
      const reader = blob.stream().getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        entry.push(value);
      }
      entry.push(new Uint8Array(0), true);
    };
    await add(`${fileBase(p.name)}.html`, new Blob([page]));
    for (const f of [...files, ...scores]) await add(f.path, f.blob).catch((err) => { throw Object.assign(new Error(err?.message), { name: err?.name, song: f.song }); });   // the toast names the song
    zip.end();
    if (failed) throw failed;
    flush();
    return new Blob(parts, { type: 'application/zip' });
  }
  // The exported page's own player (ZIP with audio, once unzipped): one song at a time, the button showing the time left,
  // as the preview's; a click stops it. A button shows only if its file can be read.
  const PLAY_RING = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 8.5v7l5.5-3.500z" fill="currentColor"/></svg>';
  const PAGE_PLAYER = `
(function () {
  var ear = new Audio(), on = null, icon = '';
  function stop() {
    if (!on) return;
    ear.pause();
    on.innerHTML = icon;
    on.setAttribute('aria-pressed', 'false');
    on = null;
  }
  function count() {
    if (!on) return;
    var left = Math.ceil(ear.duration - ear.currentTime);
    on.textContent = !isFinite(left) ? '…' : left < 60 ? left : Math.floor(left / 60) + ':' + ('0' + left % 60).slice(-2);
  }
  function fail(b) { if (on === b) stop(); b.hidden = true; }
  ear.addEventListener('timeupdate', count);
  ear.addEventListener('loadedmetadata', count);
  ear.addEventListener('ended', stop);
  ear.addEventListener('error', function () { if (on) fail(on); });
  Array.prototype.forEach.call(document.querySelectorAll('.play'), function (b) {
    // shown only once its file is found (not when the page is opened without the audio folder, e.g. inside the ZIP)
    var probe = new Audio();
    probe.preload = 'metadata';
    probe.onloadedmetadata = function () { b.hidden = false; probe.onloadedmetadata = null; probe.removeAttribute('src'); probe.load(); };
    probe.src = b.getAttribute('data-src');
    b.addEventListener('click', function () {
      if (on === b) { stop(); return; }
      stop();
      on = b;
      icon = b.innerHTML;
      b.setAttribute('aria-pressed', 'true');
      ear.src = b.getAttribute('data-src');
      count();
      ear.play().catch(function (e) { if (e.name !== 'AbortError') fail(b); });
    });
  });
})();
`;
  // audio, scores: the files beside the page in a ZIP (none in the .html export, whose songs then name no score)
  async function buildPage(p, { tempo = true, markers = true, links = true } = {}, audio = null, scores = []) {
    const data = { app: 'One Practice Room', kind: 'playlist', version: 1, exported: new Date().toISOString(), name: p.name, color: p.color,
      songs: p.songs.map((s) => {
        const { n, ...c } = copies(s);
        if (c.score && !scores.some((f) => f.key === c.score.key)) delete c.score;
        if (c.player) {   // with this device's markers, loop and grid for the file, as they are now
          const track = myTrack(keyOf(s), s);
          c.player = bare(c.player);
          if (track) c.player.data.track = track;
        }
        return { title: s.title, ...c };
      }) };
    const link = `${APP_URL}#import=${await pack({ ...data, exported: undefined })}`;   // the app imports it when opened
    const lang = document.documentElement.lang || 'en';
    // each song's final tempo: its metronome copy's, multiplier included (none without a copy)
    const bpm = (s) => { const m = s.metronome?.data; return Number.isFinite(m?.bpm) ? Math.round(m.bpm * (Number.isFinite(m.mult) ? m.mult : 1)) : null; };
    const rows = p.songs.map((s) => ({ title: s.title, bpm: tempo ? bpm(s) : null, marks: markers ? markerNames(s) : [], url: links ? copies(s).link : '', audio: audio?.find((a) => a.key === keyOf(s))?.path }));   // in the playlist's own order
    const playable = rows.some((r) => r.audio);
    const html = `<!DOCTYPE html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.name)}</title>
<style>
  body { max-width: 40rem; margin: 2.5rem auto; padding: 0 1.25rem; font: 1.05rem/1.5 Georgia, 'Times New Roman', serif; color: #1b1e22; }
  h1 { margin: 0 0 1rem; font-size: 1.8rem; font-weight: 600; }
  ol { margin: 0; padding-left: 1.6rem; }
  li { padding: .15rem 0; }
  .bpm { margin-left: .4em; color: #5d646c; font-size: calc(1em - 2pt); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .marks { color: #5d646c; font: .8rem/1.3 system-ui, sans-serif; }
  .marks b { font-weight: 600; letter-spacing: .03em; text-transform: uppercase; }
  .import { margin: 2rem 0 0; padding: 16px; border: 1px solid #ccd; border-radius: 10px; color: #5d646c; font: .85rem/1.4 system-ui, sans-serif; }
  .import a { color: #2462c4; }
  .import p { margin: .5em 0; }
  .import p:first-child { margin-top: 0; }
  .import p:last-child { margin-bottom: 0; }
  .import .import-lead { text-align: center; }
  .import .import-go { margin: 1em 0; text-align: center; }
  .import .import-go ~ p { text-align: justify; }
  .import-go a { display: inline-block; padding: .6em 1.2em; border-radius: 999px; background: #dbe8fb; color: #1b4f99; font-weight: 600; text-decoration: none; }
  .import-go a:hover { background: #c8dbf8; }
  .open-link { margin-left: .4em; color: #2462c4; }
  .open-link svg { width: .9em; height: .9em; vertical-align: -.08em; }${playable ? `
  .play { display: inline; margin: 0 0 0 .4em; padding: 0; border: 0; background: none; color: #2462c4; font: inherit; cursor: pointer; }
  .play svg { width: 1.17em; height: 1.17em; vertical-align: -.22em; }
  .play[aria-pressed="true"] { padding: .15em .45em; border: 1.5px solid currentColor; border-radius: 999px; font: 600 .98rem/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; }
  .play[hidden] { display: none; }` : ''}
  @media print { body { margin: 0 auto; } .import, .open-link, .play { display: none; } }
</style>
</head>
<body>
<h1>${esc(p.name)}</h1>
<ol>
${rows.map((r) => `  <li>${esc(r.title)}${r.bpm ? `<span class="bpm">(${r.bpm} BPM)</span>` : ''}${r.audio ? `<button type="button" class="play" hidden aria-pressed="false" aria-label="Play ${esc(r.title)}" data-src="${esc(r.audio.split('/').map(encodeURIComponent).join('/'))}">${PLAY_RING}</button>` : ''}${r.url ? `<a class="open-link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="${esc(text('linkOpen'))}" aria-label="${esc(text('linkOpen'))}">${GLOBE_ICON}</a>` : ''}${r.marks.length ? `<div class="marks"><b>${esc(text('markersLabel'))}:</b> ${r.marks.map(esc).join(', ')}</div>` : ''}</li>`).join('\n')}
</ol>
<div class="import" lang="en">
  <p class="import-lead">This playlist can be imported in <a href="https://mpascucci.github.io/practice-room/#metronome">One Practice Room</a>, an app for music practice.</p>
  <p class="import-go"><a href="${esc(link)}">Open the app online and import the playlist</a></p>
  <p>Already have the app <b>installed</b>? Open it, go to Playlists, click Import and select the file you received.</p>${audio?.length ? `
  <p>This playlist was exported with audio files: directly import the playlist <b>ZIP</b> file to import the audios.</p>` : ''}
</div>
<script type="application/json" id="one-practice-room-playlist">${JSON.stringify({ ...data, ...(audio && { audio }), ...(scores.length && { scores }) }).replace(/</g, '\\u003c')}</script>${playable ? `\n<script>${PAGE_PLAYER}</script>` : ''}
</body>
</html>
`;
    return html;
  }

  // The playlist in a link (the page's fragment, never sent to a server): 'z' + deflate-raw, or 'j' + plain JSON where
  // the browser cannot compress, as base64url.
  const APP_URL = 'https://mpascucci.github.io/practice-room/app/';
  const toB64 = (bytes) => { let b = ''; for (let i = 0; i < bytes.length; i += 8192) b += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const fromB64 = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  async function pack(data) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    return typeof CompressionStream === 'function' ? `z${toB64(await pipe(bytes, new CompressionStream('deflate-raw')))}` : `j${toB64(bytes)}`;
  }
  async function unpack(t) {
    const bytes = fromB64(t.slice(1));
    return JSON.parse(new TextDecoder().decode(t[0] === 'z' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes));
  }

  // Import: a playlist from an exported file (its .html, the JSON in its script) or from its link. A playlist of that
  // name already there gets the songs it lacks; a song of the same title only gets what it lacks (copies, link). For each
  // file, the imported loop, start mark and beat grid only fill what is empty here; the imported markers are taken where
  // there are none here, and where they differ the user chooses (askMarkers). For a song of the same title with another
  // file, the user can keep both (the imported one is added as "title (2)") or use the imported one in place of mine.
  // Everything is decided before anything is written. Resolves false if cancelled.
  async function addPlaylist(d, incoming = new Set()) {   // incoming: the keys of the scores that come with it
    if (d?.kind !== 'playlist' || !clean(d.name) || !Array.isArray(d.songs)) throw new Error('not a playlist');
    const mine = () => lists().find((p) => p.name.toLowerCase() === clean(d.name).toLowerCase())?.songs || [];
    const before = new Map();
    for (const x of mine()) if (!before.has(x.title)) before.set(x.title, x);
    const songs = [], seen = new Set(), files = new Map(), conflicts = [];
    for (const raw of d.songs.slice(0, 1000)) {
      const title = clean(raw?.title);
      if (!title || seen.has(title)) continue;
      seen.add(title);
      const c = copies(raw), key = c.player && keyOf(c), theirs = cleanTrack(c.player?.data.track);
      // a score without its file is left out, unless it is already on this device
      if (c.score && !incoming.has(c.score.key) && !(await hasScore(c.score.key))) delete c.score;
      const item = { title, c };
      songs.push(item);
      let old = before.get(title);
      if (old && keyOf(old) && key && keyOf(old) !== key) {   // another recording under this title
        const twin = [...before.values()].find((x) => keyOf(x) === key && x.title === numbered(title, /\((\d+)\)$/.exec(x.title)?.[1]));
        if (twin) { item.title = twin.title; old = twin; }   // kept both at an earlier import
        else {
          let n = 2;
          while (before.has(numbered(title, n)) || d.songs.some((x) => clean(x?.title) === numbered(title, n))) n++;
          item.other = { names: [title], take: false, file: fileName(old), otherFile: c.player.data.file.name, newTitle: numbered(title, n),
            mine: myTrack(keyOf(old), old)?.markers || [], theirs: theirs?.markers || [] };
          conflicts.push(item.other);
          old = null;
        }
      }
      if (!key || !theirs) continue;
      const f = files.get(key);
      if (!f) files.set(key, { key, name: c.player.data.file.name, names: [item.title], songs: [item], here: myTrack(key, old), theirs });
      else { f.names.push(item.title); f.songs.push(item); if (!f.theirs.markers.length) f.theirs = theirs; }
    }
    for (const f of files.values()) {
      const have = f.here?.markers || [], got = f.theirs.markers;
      f.take = !have.length;
      if (have.length && got.length && !sameMarkers(have, got)) conflicts.push(Object.assign(f, { mine: have, theirs: got, conflict: true, track: f.theirs }));
    }
    if (conflicts.length && !(await askMarkers(conflicts))) return false;

    // the files' data into the player's memory, where it changes something
    const tracks = [];
    const fill = (here, track, take) => {
      const loop = here && here.a !== null ? here : track;
      const markers = take ? track.markers : here?.markers || [];
      return { markers, seq: (take ? track.seq : here?.seq) || markers.length + 1, a: loop.a, b: loop.b, start: here?.start ?? track.start, grid: here?.grid || track.grid };
    };
    for (const f of files.values()) {
      if (f.songs.every((s) => s.other && !s.other.take && !s.other.replace)) continue;   // none of its songs is added or replaced
      const next = fill(f.here, f.conflict ? f.track : f.theirs, f.take);
      if (JSON.stringify(cleanTrack(next)) !== JSON.stringify(f.here)) tracks.push({ key: f.key, name: f.name, track: next });
    }
    if (tracks.length) await host.setTracks(tracks).catch(() => writeTracks(tracks));

    const color = Number.isInteger(d.color) && d.color >= 1 && d.color <= 10 ? d.color : tasks.white;
    const id = tasks.addArea(clean(d.name), color);
    if (!id) throw new Error('no playlist');
    const have = new Map();
    for (const x of lists().find((p) => p.id === id)?.songs || []) if (!have.has(x.title)) have.set(x.title, x);
    for (const { title: t, c, other } of songs) {
      const title = other?.take ? other.newTitle : t, old = have.get(title);
      if (c.player) c.player = bare(c.player);
      if (!old) {
        const sid = tasks.addTask(title, id);
        if (sid) extras[sid] = { ...c, n: nextN() };
        continue;
      }
      if (other?.replace) {   // the imported file in place of mine
        if (c.metronome) old.metronome = c.metronome;
        if (c.link) old.link = c.link;
        if (c.score) old.score = c.score;
        old.player = c.player;
        continue;
      }
      if (c.metronome && !old.metronome) old.metronome = c.metronome;
      if (c.link && !old.link) old.link = c.link;
      if (c.score && !old.score) old.score = c.score;
      if (!c.player) continue;
      if (!old.player) old.player = c.player;
      else if (!other) {   // the same file: only the settings it lacks
        const { file, ...settings } = c.player.data;
        old.player.data = { ...settings, ...old.player.data, ...(!keyOf(old) && file?.key && { file }) };
      }
    }
    save();
    open.add(id);
    search.value = '';
    render();
    host.showPlaylists?.();   // the panel opens on them, wherever the import came from
    say(text('imported', { t: clean(d.name) }));
    return true;
  }
  // a title with a number, "title (2)", for a second song of that title
  const numbered = (title, n) => `${title.slice(0, MAX_NAME - 6)} (${n})`;
  // One dialog, mine chosen at first: for a file whose imported markers differ from this device's, mine or the imported
  // ones; for a title with another file, mine alone, both songs, or the imported one in place of mine. Each side shows how many markers it has. Sets each item's
  // `take`; resolves false on Cancel.
  function askMarkers(items) {
    return new Promise((resolve) => {
      let done = false;
      const dialog = small('pl-marks', (d, foot) => {
        const all = [[], []];
        d.append(Object.assign(el('p', 'pl-title'), { textContent: text('marksTitle') }), Object.assign(el('p', 'pl-text'), { textContent: text('marksHint') }));
        items.forEach((item, i) => {
          const set = el('fieldset', 'pl-marks-song');
          set.append(Object.assign(el('legend', ''), { textContent: item.names.join(', ') }));
          if (item.otherFile) set.append(Object.assign(el('p', 'pl-text'), { textContent: text('marksOtherFile') }));
          const opts = [[0, 'keepMine', item.mine, item.file]];
          if (item.otherFile) {   // another file under this title: mine, both songs, or the imported one in place of mine
            set.classList.add('pl-marks-three');
            opts.push([1, 'keepBoth', item.theirs, item.otherFile], [2, 'useImported', item.theirs, item.otherFile]);
          } else opts.push([1, 'useImported', item.theirs, item.otherFile]);
          for (const [n, key, marks, file] of opts) {
            const col = el('label', 'pl-marks-col'), head = el('span', 'pl-marks-head'), radio = el('input', '');
            Object.assign(radio, { type: 'radio', name: `pl-mk-${i}`, checked: n === 0 });
            radio.addEventListener('change', () => { item.take = n === 1; if (item.otherFile) item.replace = n === 2; });
            if (!item.otherFile) all[n].push(radio);
            head.append(radio, Object.assign(el('span', ''), { textContent: text(key) }));
            col.append(head);
            if (file) col.append(Object.assign(el('span', 'pl-marks-file'), { textContent: file }));
            if (n === 1 && item.newTitle) col.append(Object.assign(el('span', 'pl-marks-file'), { textContent: text('addedAs', { t: item.newTitle }) }));
            col.append(Object.assign(el('span', ''), { textContent: marks.length ? text('marksCount', { n: marks.length }) : text('noMarkers') }));
            set.append(col);
          }
          d.append(set);
        });
        if (all[0].length > 1) {   // for the markers' choices
          const row = el('div', 'pl-marks-all');
          for (const [n, key] of [[0, 'allMine'], [1, 'allImported']]) {
            const b = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text(key) });
            b.addEventListener('click', () => { for (const r of all[n]) r.click(); });
            row.append(b);
          }
          d.append(row);
        }
        const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
        const ok = Object.assign(el('button', 'pl-btn pl-primary'), { type: 'button', textContent: text('importOk') });
        cancel.addEventListener('click', () => d.close());
        ok.addEventListener('click', () => { done = true; d.close(); });
        foot.append(cancel, ok);
      });
      dialog.addEventListener('close', () => resolve(done));
    });
  }
  function importList() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.html,text/html,.zip,application/zip' });
    input.addEventListener('change', () => { if (input.files[0]) importPicked(input.files[0]); });
    input.click();   // in the user's click
  }
  const pageData = (html) => JSON.parse(new DOMParser().parseFromString(html, 'text/html').getElementById('one-practice-room-playlist').textContent);
  async function importPicked(file) {
    working++;
    try {
      const magic = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      if (String.fromCharCode(...magic) === 'PK\u0003\u0004') await importZip(file);
      else await addPlaylist(pageData(await file.text()));
    } catch { notice(text('importFailed')); }
    working--;
  }
  // The entries of a ZIP, by path, from its central directory: each is read only when asked, as a slice of the file
  // (fflate's readers want the whole archive in memory, or cannot find the end of the stored entries of a streamed one).
  // Stored entries cost no copy; deflated ones (a ZIP made again by the user) are inflated one at a time. No ZIP64.
  async function zipEntries(file) {
    const bytes = async (from, to) => new DataView(await file.slice(from, to).arrayBuffer());
    const tail = await bytes(Math.max(0, file.size - 65557), file.size);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('not a zip');
    const count = tail.getUint16(end + 10, true), length = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true);
    const dir = await bytes(start, start + length), entries = new Map();
    for (let i = 0, o = 0; i < count; i++) {
      const method = dir.getUint16(o + 10, true), size = dir.getUint32(o + 20, true), n = dir.getUint16(o + 28, true), at = dir.getUint32(o + 42, true);
      const path = new TextDecoder().decode(new Uint8Array(dir.buffer, o + 46, n));
      entries.set(path, async () => {
        const local = await bytes(at, at + 30), from = at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
        const data = file.slice(from, from + size);
        if (method === 0) return data;
        if (method !== 8) throw new Error('unknown compression');
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      });
      o += 46 + n + dir.getUint16(o + 30, true) + dir.getUint16(o + 32, true);
    }
    return entries;
  }
  // A ZIP: its page (found anywhere in it, e.g. zipped again with its folder) gives the playlist, then the audio is
  // stored for its songs, those already there included. Only what fits is stored (nothing stored before is dropped for
  // it); an audio whose fingerprint is not the one announced is left out.
  async function importZip(file) {
    const entries = await zipEntries(file);
    const pagePath = [...entries.keys()].find((n) => /\.html$/i.test(n) && !/(^|\/)(__MACOSX\/|\._)/.test(n));
    const d = pageData(await (await entries.get(pagePath)()).text()), root_ = pagePath.slice(0, pagePath.lastIndexOf('/') + 1);
    const entry = (path) => entries.get(root_ + path) || entries.get(String(path).normalize('NFD'));
    const scores = (Array.isArray(d.scores) ? d.scores : []).filter((a) => typeof a?.key === 'string' && entry(a.path));
    if (!(await addPlaylist(d, new Set(scores.map((a) => a.key))))) return;
    if (d.audio?.length) notice(text('importing'));
    let left = 0;
    const max = await budget();
    for (const a of Array.isArray(d.audio) ? d.audio : []) {
      const key = a?.key;
      if (!lists().some((p) => p.songs.some((x) => keyOf(x) === key))) continue;
      try {
        const read = entry(a.path);
        const audio = new File([await read()], String(a.name), { type: String(a.type) });
        if (await host.fileKey(audio) !== key) throw new Error('other audio');
        if (!stored.has(key)) {
          if (audio.size > SONG_MAX || storedBytes() + audio.size > max) heard.set(key, audio);   // for this session only
          else await storeSong(key, audio);
          if (!stored.has(key)) left++;
        }
        await makeClip(key, audio);
      } catch { left++; }
    }
    let lost = false;
    for (const a of scores) {
      if (!lists().some((p) => p.songs.some((x) => x.score?.key === a.key))) continue;
      try {
        if (await hasScore(a.key)) continue;
        const score = new File([await entry(a.path)()], String(a.name), { type: String(a.type) });
        if (!isScore(score) || await host.fileKey(score) !== a.key) throw new Error('other score');
        await storeScore(a.key, score);
      } catch {   // not stored: the songs do not name it
        lost = true;
        for (const p of lists()) for (const x of p.songs) if (x.score?.key === a.key) { delete extras[x.id].score; delete x.score; }
        save();
      }
    }
    render();
    if (left) notice(text('importLeft', { n: left }));
    if (lost) notice(text('scoreFailed'));
  }

  // The link of an exported file (#import=…): asks first, since anyone can send a link. Resolves false if it holds no playlist.
  async function importLink(payload) {
    let d;
    try { d = await unpack(payload); if (d?.kind !== 'playlist' || !clean(d.name) || !Array.isArray(d.songs)) throw new Error('not a playlist'); } catch { say(text('importFailed')); return false; }
    const dialog = el('dialog', 'pl-dialog'), form = el('form', ''), foot = el('div', 'pl-foot'), cancel = el('button', 'pl-btn'), ok = el('button', 'pl-btn pl-primary');
    form.method = 'dialog';
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(ok, { type: 'submit', textContent: text('importOk') });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => { e.preventDefault(); dialog.close(); addPlaylist(d).catch(() => say(text('importFailed'))); });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    form.append(Object.assign(el('p', 'pl-title'), { textContent: text('importAsk', { t: clean(d.name) }) }),
      Object.assign(el('p', 'pl-text'), { textContent: text('songs', { n: d.songs.length }) }), foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    ok.focus();
    return true;
  }

  // A colour of the tracker's (1..10): the light shade of cards, the deep one of calendar squares and bars (none for
  // white: the usual blue).
  const shade = (n) => `var(--l2l-c${n})`;
  const deep = (n) => (n === tasks.white ? 'var(--focus, #2462c4)' : `var(--l2l-d${n}, var(--focus, #2462c4))`);

  // Moving the songs: a grip at the left of the title line, centred with the title (also when the card is open), dragged
  // with the pointer (mouse or finger: pointer events, so touch screens too), within its playlist or to another; the arrow
  // keys move it too. On another playlist a mouse drop moves it, copies it with Ctrl (Cmd on Apple devices); a finger or
  // pen drop asks. The order is the songs' `n`: the existing values of the playlist (and a new one for a song that comes
  // in) are handed out again in the new order (a fraction between two does not fit: they are around 1.7e18). It is the
  // user's, never the memory bars'.
  const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></g></svg>';
  // Puts the song in the playlist `listId`, before or after the song `targetId` (null: at the end). In another playlist it
  // is moved (its id, so its settings and history go with it) or, with `copy`, a new song gets its settings, file, score and
  // link, with no history. -> the id of the song put there, or null.
  function moveSong(id, listId, targetId, after, copy = false) {
    const all = lists(), from = all.find((x) => x.songs.some((y) => y.id === id)), to = all.find((x) => x.id === listId);
    if (!from || !to || (targetId && !to.songs.some((y) => y.id === targetId))) return null;
    const same = from === to, song = from.songs.find((y) => y.id === id);
    let put = id;
    if (!same && copy) {
      put = tasks.addTask(song.title, listId);
      if (!put) return null;
      extras[put] = structuredClone(copies(extras[id]));
    } else if (!same) tasks.setArea(id, listId);
    const ns = to.songs.map((y) => y.n), ids = to.songs.map((y) => y.id).filter((i) => i !== id);
    if (!same) ns.push(nextN());
    ids.splice(targetId ? ids.indexOf(targetId) + (after ? 1 : 0) : ids.length, 0, put);
    ids.forEach((i, k) => { extras[i].n = ns[k]; });
    save();
    render();
    if (!same) notice(text(copy ? 'copiedTo' : 'movedTo', { t: to.name }));
    // the grip of the song put there; in a folded playlist, that playlist's title
    const grip = root.querySelector(`.pl-song[data-song="${put}"] .pl-grip`);
    (grip?.offsetParent ? grip : root.querySelector(`.pl-card[data-list="${listId}"] .pl-card-head`))?.focus({ preventScroll: true });
    return put;
  }
  // A finger or pen drop on another playlist: there is no key to hold, so it asks.
  function askDrop(song, to) {
    small('pl-confirm', (d, f) => {
      const button = (cls, key, copy) => {
        const b = Object.assign(el('button', cls), { type: 'button', textContent: text(key) });
        b.addEventListener('click', () => { d.close(); if (copy !== undefined) moveSong(song.id, to.list, to.song, to.after, copy); });
        return b;
      };
      const first = button('pl-btn', 'moveSong', false);
      f.append(button('pl-btn', 'cancel'), button('pl-btn', 'copySong', true), first);
      d.append(Object.assign(el('p', 'pl-text pl-question'), { textContent: `${song.title} → ${lists().find((p) => p.id === to.list)?.name ?? ''}` }));
      setTimeout(() => first.focus());
    });
  }
  function gripFor(li, song) {
    const grip = el('button', 'pl-grip');
    grip.type = 'button';
    grip.innerHTML = GRIP;
    grip.title = text('reorder');
    grip.setAttribute('aria-label', `${text('reorder')}: ${song.title}`);
    li.dataset.song = song.id;
    const clear = () => { for (const e of root.querySelectorAll('.pl-drop-before, .pl-drop-after, .pl-drop-into')) e.classList.remove('pl-drop-before', 'pl-drop-after', 'pl-drop-into'); };
    let drag = null;
    const within = (node, y) => { const r = node.getBoundingClientRect(); return y >= r.top && y <= r.bottom; };
    // where it would land: in the playlist under the pointer, above or below the middle of a song; a playlist that shows no
    // song (folded, empty, in the game) takes it at the end
    const target = (y) => {
      const card = [...root.querySelectorAll('.pl-card')].find((c) => within(c, y));
      if (!card) return null;
      const list = card.dataset.list, shown = [...card.querySelectorAll('.pl-song')].filter((x) => x !== li && x.offsetParent);
      if (!shown.length) return card === li.closest('.pl-card') ? null : { list, song: null, mark: card, cls: 'pl-drop-into' };
      const at = (x, after) => ({ list, song: x.dataset.song, after, mark: x, cls: after ? 'pl-drop-after' : 'pl-drop-before' });
      for (const x of shown) { const r = x.getBoundingClientRect(); if (y >= r.top && y <= r.bottom) return at(x, y > r.top + r.height / 2); }
      const next = shown.find((x) => x.getBoundingClientRect().top > y);   // between two, or above the first
      return next ? at(next, false) : at(shown[shown.length - 1], true);
    };
    const APPLE = /Mac|iP(hone|ad|od)/.test(navigator.platform);
    const copying = (e) => {   // the key held shows on the card being dragged
      if (!drag || drag.touch) return;
      drag.copy = APPLE ? e.metaKey : e.ctrlKey;
      li.classList.toggle('pl-copying', drag.copy && !!drag.to && drag.to.list !== li.closest('.pl-card').dataset.list);
    };
    let scroller = null;   // found at the press: the card is not in the page yet when it is made
    const frame = () => {   // near the edge of the list: it scrolls under the finger
      if (!drag) return;
      const r = scroller.getBoundingClientRect(), edge = 44;
      const d = drag.y < r.top + edge ? -(r.top + edge - drag.y) / 3 : drag.y > r.bottom - edge ? (drag.y - (r.bottom - edge)) / 3 : 0;
      if (d) { scroller.scrollTop += d; place(); }
      drag.raf = requestAnimationFrame(frame);
    };
    const place = () => {
      li.style.translate = `0 ${drag.y - drag.startY + scroller.scrollTop - drag.startScroll}px`;
      clear();
      drag.to = target(drag.y);
      drag.to?.mark.classList.add(drag.to.cls);
    };
    const end = (drop) => {
      if (!drag) return;
      cancelAnimationFrame(drag.raf);
      const { to, touch, copy } = drag;
      drag = null;
      removeEventListener('keydown', copying);
      removeEventListener('keyup', copying);
      li.classList.remove('pl-dragging', 'pl-copying');
      li.style.translate = '';
      clear();
      if (!drop || !to) return;
      if (touch && to.list !== li.closest('.pl-card').dataset.list) askDrop(song, to);
      else moveSong(song.id, to.list, to.song, to.after, copy);
    };
    grip.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      scroller = li.closest('.pl-scroll') || document.scrollingElement;
      drag = { y: e.clientY, startY: e.clientY, startScroll: scroller.scrollTop, to: null, raf: 0, touch: e.pointerType !== 'mouse', copy: false };
      addEventListener('keydown', copying);
      addEventListener('keyup', copying);
      li.classList.add('pl-dragging');
      drag.raf = requestAnimationFrame(frame);
    });
    grip.addEventListener('pointermove', (e) => { if (drag) { drag.y = e.clientY; place(); copying(e); } });
    grip.addEventListener('pointerup', (e) => { copying(e); end(true); });
    grip.addEventListener('pointercancel', () => end(false));
    grip.addEventListener('lostpointercapture', () => end(false));
    grip.addEventListener('keydown', (e) => {   // the keyboard: one place up or down, past an end into the next playlist
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const next = e.key === 'ArrowUp' ? li.previousElementSibling : li.nextElementSibling;
      const card = li.closest('.pl-card');
      if (next?.dataset.song) { moveSong(song.id, card.dataset.list, next.dataset.song, e.key === 'ArrowDown'); return; }
      const near = e.key === 'ArrowUp' ? card.previousElementSibling : card.nextElementSibling;
      const list = near?.dataset.list, p = lists().find((x) => x.id === list);
      if (!p) return;
      open.add(list);   // unfolded, so that the grip keeps the focus
      const first = e.key === 'ArrowDown' ? p.songs[0]?.id : null;
      moveSong(song.id, list, first ?? null, false);
    });
    return grip;
  }

  // A memory bar's colour, whatever the card's: full (above the best moment to practise), best (in it), late, gone (under
  // half of where it starts).
  const zone = (level) => { const [low, high] = tasks.best; return level > high ? 'full' : level >= low ? 'best' : level >= low / 2 ? 'late' : 'gone'; };

  // A song: its title line (folds it) with the tick beside it, then its memory bar, then what it holds.
  function songCard(song, color) {
    const li = el('li', 'pl-song'), top = el('div', 'pl-song-top'), body = el('div', 'pl-song-body');
    body.hidden = !open.has(song.id);
    songBody(song, body);
    const tick = el('button', 'pl-tick');
    tick.type = 'button';
    tick.innerHTML = TICK;
    tick.dataset.done = String(!!song.today);
    tick.setAttribute('aria-pressed', String(!!song.today));   // a toggle: done today, or not
    tick.title = tick.ariaLabel = text('tick', { t: song.title });
    tick.addEventListener('click', () => {   // done now: its bar is full again (and the day counts as done); again: undone
      if (song.today) tasks.untick(song.id);
      else { tasks.tick(song.id); say(text('tick', { t: song.title })); }
      render();
      root.querySelector(`.pl-song [aria-controls="pl-${song.id}"]`)?.closest('.pl-song')?.querySelector('.pl-tick')?.focus();
    });
    // the fold button holds only the chevron: the preview button sits between it and the title (a click on the title folds too)
    const fold = head('pl-song-head', song.id, song.title, '', body), title = fold.querySelector('.pl-label');
    fold.title = fold.ariaLabel = song.title;
    top.append(fold);
    // its audio at hand: a preview from here (seen also folded)
    if (canPreview(song)) {
      const play = el('button', 'pl-play');
      play.type = 'button';
      play.dataset.song = song.id;
      play.dataset.clip = String(!whole(song));   // only its first seconds at hand: the button is only outlined
      play.addEventListener('click', () => preview(song, play));
      top.append(play);
      paintPlay(play, song.title);
    }
    top.append(title, tick);
    // the free space of the line folds / unfolds too. A button is looked for in the path the click took, not from its target:
    // a handler may already have replaced the icon clicked (the preview's repaint, the tick's render), detaching it.
    top.addEventListener('click', (e) => {
      const path = e.composedPath();
      if (!path.slice(0, path.indexOf(top)).some((n) => n.tagName === 'BUTTON')) top.querySelector('.pl-toggle').click();
    });
    const pct = Math.round((song.level ?? 0) * 100);
    const bar = el('div', 'pl-bar'), fill = el('i', '');
    bar.setAttribute('role', 'meter');
    bar.setAttribute('aria-valuemin', 0);
    bar.setAttribute('aria-valuemax', 100);
    bar.setAttribute('aria-valuenow', pct);
    bar.setAttribute('aria-label', `${song.title}: ${text('life')}`);
    fill.style.width = `${pct}%`;
    bar.append(fill);
    const [low, high] = tasks.best, best = !song.today && (song.level ?? 0) >= low && song.level <= high;   // as the tracker's cards
    bar.toggleAttribute('data-best', best);
    bar.dataset.zone = zone(song.level ?? 0);
    if (best) {
      bar.setAttribute('aria-label', `${song.title}: ${text('life')}, ${text('bestNow')}`);
    }
    // the hint in a bubble, on hover (its box also widens the thin bar's hover area)
    const hover = el('span', 'pl-tip'), bubble = el('span', 'pl-bubble');
    bubble.id = `pl-tip-${song.id}`;
    bubble.setAttribute('role', 'tooltip');
    bubble.textContent = text('barHint', { t: pct });
    bar.setAttribute('aria-describedby', bubble.id);
    hover.append(bubble);
    bar.append(hover);
    top.insertBefore(bar, tick);   // after the title, before the tick
    li.append(top, body);
    top.prepend(gripFor(li, song));   // first in the title line: centred with the title, the card open or not
    return li;
  }

  // The calendars fold together, by the button over any of them: folded, the last seven days only (in a row).
  const calShort = () => { try { return localStorage.getItem(CAL_KEY) === '1'; } catch { return false; } };
  function setCalShort(on) {
    try { localStorage.setItem(CAL_KEY, on ? '1' : '0'); } catch {}
    root.classList.toggle('pl-cal-short', on);
    for (const b of root.querySelectorAll('.pl-cal-toggle')) b.setAttribute('aria-expanded', String(!on));
  }

  // The playlist's last weeks (as many as fit), a column per week, a row per weekday (Monday first), each day with a tick
  // as deep as the score of that day (see history()).
  const CELL = 11, GAP = 2, DAY_STARTS = 4;
  function calendar(p) {
    const box = el('div', 'pl-calendar');
    const width = (root.clientWidth || 300) - 2 * 16 - 2 * 10 - 2;   // the panel, less the paddings of the list and of the card
    const weeks = Math.max(1, Math.floor((width + GAP) / (CELL + GAP)) - 1);
    const today = new Date(Date.now() - DAY_STARTS * 36e5);
    const count = (weeks - 1) * 7 + ((today.getDay() + 6) % 7) + 1;
    const history = tasks.history(null, Math.max(count, 7), p.id), lang = document.documentElement.lang || 'en';
    const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }), weekday = new Intl.DateTimeFormat(lang, { weekday: 'narrow' }), month = new Intl.DateTimeFormat(lang, { month: 'short' });
    const grid = el('div', 'l2l-cal');
    grid.style.setProperty('--l2l-tone', deep(p.color));
    grid.append(el('span', ''));
    for (let i = 0; i < 7; i++) grid.append(Object.assign(el('span', 'l2l-weekday'), { textContent: i % 2 ? '' : weekday.format(new Date(2024, 0, 1 + i)) }));
    const cells = Array.from({ length: (history[0].date.getDay() + 6) % 7 }, () => el('span', ''));
    for (const { date, share } of history) {
      const cell = el('span', 'l2l-day');
      const pct = Math.round((share ?? 0) * 100);
      cell.style.setProperty('--l2l-strength', `${pct}%`);
      cell.title = `${day.format(date)}: ${pct}%`;
      cell.setAttribute('role', 'img');
      cell.setAttribute('aria-label', cell.title);
      cells.push(cell);
    }
    // a column: the month where one starts (the first column too, unless one starts just after), then its seven days;
    // labels at least three columns apart, so that they do not run into each other
    const lead = cells.length - history.length, cols = Math.ceil(cells.length / 7);
    const daysOf = (w) => history.filter((_, i) => Math.floor((i + lead) / 7) === w);
    const starts = (w) => daysOf(w).find((d) => d.date.getDate() === 1);
    let labelled = -9;
    for (let w = 0; w < cols; w++) {
      let first = starts(w) ?? (w === 0 && !starts(1) && !starts(2) ? daysOf(0)[0] : null);
      if (first && w - labelled < 3) first = null;
      if (first) labelled = w;
      grid.append(Object.assign(el('span', 'l2l-month'), { textContent: first ? month.format(first.date) : '' }), ...cells.slice(w * 7, w * 7 + 7));
    }
    const toggle = el('button', 'pl-toggle pl-cal-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(!calShort()));
    toggle.innerHTML = CHEVRON;
    toggle.append(text('history'));
    toggle.addEventListener('click', () => setCalShort(toggle.getAttribute('aria-expanded') === 'true'));
    // the folded view: the last seven days, each under its weekday
    const week = el('div', 'l2l-cal pl-week');
    week.style.setProperty('--l2l-tone', deep(p.color));
    for (const { date, share } of history.slice(-7)) {
      const pct = Math.round((share ?? 0) * 100), cell = el('span', 'l2l-day');
      cell.style.setProperty('--l2l-strength', `${pct}%`);
      cell.title = `${day.format(date)}: ${pct}%`;
      cell.setAttribute('role', 'img');
      cell.setAttribute('aria-label', cell.title);
      week.append(Object.assign(el('span', 'l2l-weekday'), { textContent: weekday.format(date) }), cell);
    }
    box.append(toggle, grid, week);
    return box;
  }

  // songs: the ones to show (all, or those matching the search, which then unfolds the card)
  function playlistCard(p, songs, unfold) {
    const li = el('li', 'pl-card'), body = el('div', 'pl-body');
    li.dataset.list = p.id;
    if (p.color !== tasks.white) { li.dataset.tinted = ''; li.style.setProperty('--pl-bg', shade(p.color)); }
    const playing = game?.id === p.id;   // the Title Game is on in this card: only the game is shown
    body.hidden = !(unfold || playing || open.has(p.id));
    const subs = el('ul', 'pl-songs');
    subs.append(...songs.map((song) => songCard(song, p.color)));
    const add = el('button', 'pl-add pl-add-song');
    add.type = 'button';
    add.innerHTML = PLUS;
    add.append(Object.assign(el('span', ''), { textContent: text('songShort') }));
    add.title = text('songAdd');
    add.setAttribute('aria-label', `${text('songAdd')}: ${p.name}`);
    add.addEventListener('click', () => askName(text('songNew'), text('songTitle'), (title) => {
      const id = tasks.addTask(title, p.id);
      if (id) { extras[id] = { n: nextN() }; save(); }
      open.add(p.id);
      search.value = '';   // so that the new one shows
      render();
    }));
    body.append(subs, add);
    // the + on its own row; below, the Title Game at the left and the export at the right
    const line = el('div', 'pl-add-row'), out = el('button', 'pl-export'), gb = el('button', 'pl-game-btn');
    gb.type = 'button';
    gb.dataset.id = p.id;
    gb.innerHTML = GAME_ICON;
    gb.append(Object.assign(el('span', ''), { textContent: text('game') }));
    const ready = gameReady(p);
    gb.title = ready ? text('game') : text('gameNeeds');
    gb.setAttribute('aria-label', `${text('game')}: ${p.name}`);
    if (!ready) gb.setAttribute('aria-disabled', 'true');   // not disabled: its tooltip says what is missing
    gb.addEventListener('click', () => startGame(p));
    out.type = 'button';
    out.innerHTML = EXPORT;
    out.append(Object.assign(el('span', ''), { textContent: text('exportShort') }));
    out.title = text('export');
    out.setAttribute('aria-label', `${text('export')}: ${p.name}`);
    out.addEventListener('click', () => askExport(p));
    subs.after(line);
    line.append(gb, add, out);
    if (playing) body.replaceChildren(gameBody(p));
    else if (!body.hidden) body.append(calendar(p));   // at the bottom of the card
    const toggle = head('pl-card-head', p.id, p.name, text('songs', { n: p.songs.length }), body);
    // folded: right of its name, the memory of its songs (their bars averaged), as learn2learn's folded cards
    const level = p.songs.length ? p.songs.reduce((sum, s) => sum + (s.level ?? 0), 0) / p.songs.length : 0;
    const pct = Math.round(level * 100), mem = el('span', 'pl-mem'), memFill = el('i', '');
    mem.setAttribute('role', 'meter');
    mem.setAttribute('aria-valuemin', 0);
    mem.setAttribute('aria-valuemax', 100);
    mem.setAttribute('aria-valuenow', pct);
    mem.setAttribute('aria-label', `${p.name}: ${text('life')}`);
    memFill.style.width = `${pct}%`;
    mem.dataset.zone = pct > 80 ? 'good' : pct > 60 ? 'fair' : pct >= 40 ? 'late' : 'gone';
    mem.append(memFill);
    toggle.querySelector('.pl-label').after(mem);
    toggle.addEventListener('click', () => { if (!playing && !body.hidden && !body.querySelector('.pl-calendar')) body.append(calendar(p)); });   // drawn when first unfolded
    li.append(toggle, body);
    return li;
  }

  function render() {
    if (game) {   // its playlist gone, or too small now: the game ends
      const gp = gamePlaylist();
      if (!gp || gp.songs.length < 3) { cancelNext(); stopClock(); if (playingId === 'game') stopPreview(); game = null; }
    }
    search.placeholder = text('search');
    const addList = root.querySelector('.pl-add-list');   // its label follows the language
    if (addList) { addList.lastElementChild.textContent = text('newShort'); addList.title = addList.ariaLabel = text('newTitle'); }
    const manageBtn = root.querySelector('.pl-manage-btn');
    if (manageBtn) manageBtn.lastElementChild.textContent = text('manageShort');
    const importBtn = root.querySelector('.pl-import-btn');
    if (importBtn) importBtn.lastElementChild.textContent = text('importOk');
    search.setAttribute('aria-label', text('search'));
    const q = fold(search.value.trim());
    const all = lists(), cards = [];
    for (const p of all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))) {
      if (!q || fold(p.name).includes(q)) cards.push(playlistCard(p, p.songs, false));
      else {
        const songs = p.songs.filter((s) => fold(s.title).includes(q));
        if (songs.length) cards.push(playlistCard(p, songs, true));
      }
    }
    ul.replaceChildren(...cards);
    empty.hidden = cards.length > 0;
    empty.textContent = all.length ? text('noMatch', { t: search.value.trim() }) : text('empty');
  }

  function build() {
    search = el('input', 'pl-search');
    Object.assign(search, { type: 'search', autocomplete: 'off', spellcheck: false });
    search.addEventListener('input', render);
    ul = el('ul', 'pl-list');
    empty = el('p', 'pl-empty');
    const scroll = el('div', 'pl-scroll');
    // a + under the last playlist: a new playlist (as the head's +)
    const addList = Object.assign(el('button', 'pl-add pl-add-list'), { type: 'button', innerHTML: PLUS });
    addList.append(Object.assign(el('span', ''), { textContent: text('newShort') }));
    addList.title = addList.ariaLabel = text('newTitle');   // the whole name for screen readers and the tooltip
    addList.addEventListener('click', () => askNew());
    // next to it, Manage: the playlists' dialog, with the head button's four coloured dots
    const manageBtn = Object.assign(el('button', 'pl-add pl-add-list pl-manage-btn'), { type: 'button', innerHTML: MANAGE_ICON });
    manageBtn.append(Object.assign(el('span', ''), { textContent: text('manageShort') }));
    manageBtn.addEventListener('click', () => manage());
    // and Import: an exported playlist file, as the head's import button
    const importBtn = Object.assign(el('button', 'pl-add pl-add-list pl-import-btn'), { type: 'button', innerHTML: IMPORT_ICON });
    importBtn.append(Object.assign(el('span', ''), { textContent: text('importOk') }));
    importBtn.addEventListener('click', () => importList());
    const actions = el('div', 'pl-list-actions');
    actions.append(addList, manageBtn, importBtn);
    scroll.append(empty, ul, actions);
    live = el('p', 'pl-live');   // "Copied: Metronome", for screen readers
    live.setAttribute('aria-live', 'polite');
    toast = el('p', 'pl-toast');   // the backup reminder, shown each time the view is
    toast.setAttribute('aria-hidden', 'true');
    root.replaceChildren(search, scroll, live, toast);
  }

  // The dialog asking a name (new playlist, new song); made at each use, so that it is in the current language. With
  // colours (a new playlist): the tracker's swatches, done(name, color).
  function askName(heading, placeholder, done, colors = false, value = '', confirm = null) {
    const dialog = el('dialog', 'pl-dialog'), form = el('form', ''), label = el('label', ''), input = el('input', '');
    const foot = el('div', 'pl-foot'), cancel = el('button', 'pl-btn'), ok = el('button', 'pl-btn pl-primary');
    form.method = 'dialog';
    Object.assign(input, { type: 'text', required: true, maxLength: MAX_NAME, autocomplete: 'off' });
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.value = value;
    label.append(Object.assign(el('span', 'pl-title'), { textContent: heading }), input);
    let color = tasks.white;
    const swatches = el('div', 'pl-colors');
    if (colors) {
      swatches.setAttribute('role', 'group');
      swatches.setAttribute('aria-label', text('color'));
      const all = tasks.swatches.map((n, i) => {
        const b = Object.assign(el('button', 'pl-color'), { type: 'button' });
        b.title = b.ariaLabel = text('colorN', { t: i + 1 });
        b.style.background = shade(n);
        b.setAttribute('aria-pressed', String(n === color));
        b.addEventListener('click', () => { color = n; all.forEach((o, k) => o.setAttribute('aria-pressed', String(tasks.swatches[k] === n))); });
        return b;
      });
      swatches.append(...all);
    }
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(ok, { type: 'submit', textContent: confirm ?? text('add') });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) { input.value = ''; input.reportValidity(); return; }
      done(name, color);
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    form.append(label, ...(colors ? [swatches] : []), foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }

  // ---------- The playlists' own dialog (as learn2learn's Areas): colour, rename, delete, add ----------
  const RENAME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DELETE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function small(dialogCls, build) {   // a small dialog over the list (colours, confirmation); build(dialog, foot)
    const dialog = el('dialog', `pl-dialog ${dialogCls}`), foot = el('div', 'pl-foot');
    dialog.addEventListener('close', () => dialog.remove());
    build(dialog, foot);
    dialog.append(foot);
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }
  function manage() {
    const dialog = el('dialog', 'pl-dialog pl-manage'), box = el('div', 'pl-rows'), foot = el('div', 'pl-foot');
    const changed = (focus) => { fill(); render(); if (focus) box.querySelector(focus)?.focus(); };
    function fill() {
      const all = lists().sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      box.replaceChildren(...all.map((p) => {
        const row = el('div', 'pl-row');
        const tint = Object.assign(el('button', 'pl-icon pl-tint'), { type: 'button' });
        tint.style.background = shade(p.color);
        tint.dataset.id = p.id;
        tint.title = tint.ariaLabel = `${text('color')}: ${p.name}`;
        tint.addEventListener('click', () => small('pl-pick', (d, f) => {
          const sw = el('div', 'pl-colors');
          sw.setAttribute('role', 'group');
          sw.setAttribute('aria-label', text('color'));
          sw.append(...tasks.swatches.map((n, i) => {
            const b = Object.assign(el('button', 'pl-color'), { type: 'button' });
            b.title = b.ariaLabel = text('colorN', { t: i + 1 });
            b.style.background = shade(n);
            b.setAttribute('aria-pressed', String(n === p.color));
            b.addEventListener('click', () => { tasks.setAreaColor(p.id, n); d.close(); changed(`.pl-tint[data-id="${p.id}"]`); });
            return b;
          }));
          const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
          cancel.addEventListener('click', () => d.close());
          f.append(cancel);
          d.append(Object.assign(el('p', 'pl-title'), { textContent: `${text('color')}: ${p.name}` }), sw);
        }));
        const edit = Object.assign(el('button', 'pl-icon'), { type: 'button', innerHTML: RENAME_ICON });
        edit.title = edit.ariaLabel = `${text('rename')}: ${p.name}`;
        edit.addEventListener('click', () => askName(text('rename'), text('name'), (name) => { tasks.renameArea(p.id, name); changed(); }, false, p.name, text('save')));
        const remove = Object.assign(el('button', 'pl-icon pl-delete'), { type: 'button', innerHTML: DELETE_ICON });
        remove.title = remove.ariaLabel = `${text('delete')}: ${p.name}`;
        remove.addEventListener('click', () => small('pl-confirm', (d, f) => {
          const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
          const ok = Object.assign(el('button', 'pl-btn pl-danger'), { type: 'button', textContent: text('delete') });
          cancel.addEventListener('click', () => d.close());
          ok.addEventListener('click', () => {
            if (p.songs.some((song) => song.id === playingId)) stopPreview();
            const fileKeys = p.songs.map(keyOf), scoreKeys = p.songs.map((song) => song.score?.key);
            for (const song of p.songs) delete extras[song.id];   // their copies go with them
            tasks.removeArea(p.id);
            fileKeys.forEach(dropAudio);   // their stored audio and scores too, unless another playlist has them
            scoreKeys.forEach(dropScore);
            save();
            d.close();
            changed('.pl-manage .pl-btn');
            spaceFill();
          });
          f.append(cancel, ok);
          d.append(Object.assign(el('p', 'pl-text pl-question'), { textContent: text('confirmDelete', { t: p.name }) }));
          setTimeout(() => cancel.focus());
        }));
        const name = el('span', 'pl-row-text');
        name.append(Object.assign(el('span', 'pl-row-name'), { textContent: p.name }), Object.assign(el('span', 'pl-row-count'), { textContent: [text('songs', { n: p.songs.length }), sizeOf(p)].filter(Boolean).join(', ') }));
        row.append(tint, name, edit, remove);
        return row;
      }));
      box.hidden = !all.length;
    }
    // the songs kept on this device: how many, how much, and a button to clear them (their clips stay)
    const space = el('div', 'pl-space'), spaceText = el('span', 'pl-space-text'), clear = Object.assign(el('button', 'pl-link'), { type: 'button', textContent: text('storedClear') });
    const meter = el('div', 'pl-meter'), fillBar = el('span', '');
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-valuemin', '0');
    meter.append(fillBar);
    const spaceFill = async () => {
      const mb = (storedBytes() / 1048576).toFixed(storedBytes() < 10485760 ? 1 : 0), max = await budget();
      spaceText.textContent = text('stored', { n: stored.size, t: mb });
      meter.setAttribute('aria-valuemax', String(Math.round(max)));
      meter.setAttribute('aria-valuenow', String(storedBytes()));
      meter.setAttribute('aria-label', spaceText.textContent);
      fillBar.style.width = `${Math.min(100, (storedBytes() / max) * 100)}%`;
      meter.dataset.full = String(storedBytes() > max * 0.9);
      clear.disabled = !stored.size;
    };
    clear.addEventListener('click', () => small('pl-confirm', (d, f) => {
      const cancel = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('cancel') });
      const ok = Object.assign(el('button', 'pl-btn pl-danger'), { type: 'button', textContent: text('storedClear') });
      cancel.addEventListener('click', () => d.close());
      ok.addEventListener('click', async () => {
        for (const k of [...stored.keys()]) await idb('readwrite', (st) => st.delete(k), 'songs').catch(() => {});
        stored.clear();
        d.close();
        spaceFill();
        render();
      });
      f.append(cancel, ok);
      d.append(Object.assign(el('p', 'pl-title'), { textContent: text('storedClear') }), Object.assign(el('p', ''), { textContent: text('storedClearAsk') }));
    }));
    spaceFill();
    const spaceHead = el('div', 'pl-space-head');
    spaceHead.append(spaceText, clear);
    space.append(spaceHead, meter);
    const add = Object.assign(el('button', 'pl-btn'), { type: 'button', textContent: text('newPlaylist') });
    const close = Object.assign(el('button', 'pl-btn pl-primary'), { type: 'button', textContent: text('close') });
    add.addEventListener('click', () => askNew(() => fill()));
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove());
    fill();
    foot.append(add, close);
    dialog.append(Object.assign(el('p', 'pl-title'), { textContent: text('playlists') }), box, space, foot);
    document.body.append(dialog);
    dialog.showModal();
    close.focus();
  }

  function askNew(then = null) {
    askName(text('newTitle'), text('name'), (name, color) => {
      const id = tasks.addArea(name, color);   // one of that name already there: that one
      if (id) open.add(id);   // unfolded: its + is the next step
      host.dataSaved?.();
      search.value = '';
      render();
      then?.();
    }, true);
  }

  // Changed in another window of the app (the tracker reloads its own data on the same event): show it.
  addEventListener('storage', (e) => {
    if (!root) return;
    if (e.key === KEY) extras = loadExtras();
    if (e.key === KEY || e.key?.startsWith('learn2learn:')) setTimeout(render);
  });

  // ---------- Unique ids (for the dev inspector's locators, and for tests) ----------
  // Every element of the panel with a pl- class gets an id built from its place: the song's or playlist's card id (the id of
  // its body, `pl-<id>`) or `pl` for the panel itself, then its classes, then its number among the same ones in that scope:
  // `pl-<song>-export-song`, `pl-<song>-pl-copy-2`. The ids are made again, in the same order, after each change, so they
  // stay the same from one render to the next; an element with an id of its own (the card bodies) keeps it.
  const GENERIC = new Set(['pl-tiny', 'pl-icon', 'pl-btn', 'pl-toggle']);
  const auto = new WeakSet();
  function tagIds(top, prefix) {
    const seen = new Map();
    for (const e of top.querySelectorAll('[class*="pl-"]')) {
      if (!(e instanceof HTMLElement) || (e.id && !auto.has(e))) continue;
      const name = [...e.classList].filter((c) => c.startsWith('pl-') && !GENERIC.has(c)).map((c) => c.slice(3)).join('-') || e.localName;
      let scope = prefix;
      const own = e.closest('.pl-song, .pl-card');
      if (own) scope = own.querySelector(':scope > .pl-song-body, :scope > .pl-body')?.id
        || own.querySelector('.pl-song-body, .pl-body')?.id || scope;
      const base = `${scope}-${e.matches('.pl-toggle') ? 'toggle' : name}`.replace(/\s+/g, '');
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      e.id = n > 1 ? `${base}-${n}` : base;
      auto.add(e);
    }
  }
  let dialogs = 0, tagging = false;
  function watchIds() {
    const again = () => {
      if (tagging) return;
      tagging = true;
      queueMicrotask(() => { tagging = false; if (root) tagIds(root, 'pl'); });
    };
    new MutationObserver(again).observe(root, { childList: true, subtree: true });
    again();
    new MutationObserver((list) => {   // dialogs are added to the body
      for (const m of list) for (const d of m.addedNodes) if (d.classList?.contains('pl-dialog')) { d.id ||= `pl-dialog-${++dialogs}`; auto.add(d); tagIds(d, d.id); }
    }).observe(document.body, { childList: true });
  }

  window.Playlist = {
    mount(elm, options) {
      if (!options.tasks) return;   // no tracker: no playlists
      root = elm; root.classList.add('pl-root'); host = options; text = options.text; tasks = options.tasks;
      root.classList.toggle('pl-cal-short', calShort());
      extras = loadExtras();
      migrate();
      build(); render();
      watchIds();
      loadClips();
    },
    render() { if (root) render(); },
    busy: () => downloads > 0 || working > 0,   // a link downloading, a ZIP being written or read: no reload for an update
    // the view was just shown: the backup reminder, a toast that fades out by itself
    remind() {
      if (!toast) return;
      toast.textContent = text('backupHint');
      toast.classList.remove('show');
      void toast.offsetWidth;   // restarts the animation
      toast.classList.add('show');
    },
    askNew() { if (root) askNew(); },
    importFile() { if (root) importList(); },
    importLink(payload) { return root ? importLink(payload) : Promise.resolve(false); },
    manage() { if (root) manage(); },
    // the player opened another track: the songs it is the audio of can be previewed (the focus stays where it was)
    playerChanged() {
      if (!root) return;
      const was = document.activeElement?.closest?.('.pl-play')?.dataset.song;
      render();
      if (was) root.querySelector(`.pl-play[data-song="${was}"]`)?.focus();
      // a song loaded in the player is also loaded in the playlist: its audio is taken from the player
      const key = host.playerKey?.();
      if (key && (!heard.has(key) || !clips.has(key)) && lists().some((p) => p.songs.some((x) => keyOf(x) === key))) {
        host.playerAudio(key).then((a) => { if (a) { hold(key, a); render(); } }).catch(() => {});
      }
    },
    stopPreview() { cancelNext(); stopPreview(); },
  };
})();
