const APPS = ['metronome', 'rhythm', 'drone', 'ear', 'player', 'patterns'];
// Hidden apps share a tab with a visible one (metronome / rhythm, drone / ear training, player / patterns): a double click / tap on it,
// when active, turns it into the other.
const TWINS = { metronome: 'rhythm', rhythm: 'metronome', drone: 'ear', ear: 'drone', player: 'patterns', patterns: 'player' };
const EXERCISES = ['rhythm', 'ear', 'patterns'];   // the hidden twins
const DBL_MS = 400;
const TAB_KEY = 'home:tab';
const VOL_KEY = 'home:vol';
const slot = (app) => document.querySelector(`.slot[data-app="${app}"]`);
const pane = (app) => document.querySelector(`iframe[data-app="${app}"]`);
const appName = (app) => t(app);   // the app ids are also the translation keys

// ---------- Tabs ----------
function select(app, focus = false) {
  // Selecting one twin puts its tab in the place of the other's, which stops: it has no button left in the bar.
  const twin = TWINS[app];
  if (twin && !slot(twin).hidden) pane(twin).contentWindow?.postMessage({ type: 'cmd', action: 'stop' }, '*');
  if (twin) { slot(app).hidden = false; slot(twin).hidden = true; }
  for (const a of APPS) {
    const on = a === app;
    // Tell the app we are leaving (e.g. the drone's tuner stops listening to the microphone).
    if (!on && pane(a).classList.contains('active')) pane(a).contentWindow?.postMessage({ type: 'cmd', action: 'leave' }, '*');
    slot(a).classList.toggle('active', on);
    const tab = slot(a).querySelector('.tab');
    tab.setAttribute('aria-selected', on);
    tab.tabIndex = on ? 0 : -1;
    pane(a).classList.toggle('active', on);
    pane(a).tabIndex = on ? 0 : -1;
    pane(a).inert = !on;   // hidden panes take no taps or focus (iPad Safari, see .panes iframe in style.css)
    if (on && focus) tab.focus();
  }
  // a link to act on (#preset=…, #open=…, #import=…, #playlists, #tracker) stays until its own code has read and dropped it
  if (!/^#(preset=|open=|import=|playlists$|tracker$)/.test(location.hash)) history.replaceState(null, '', `#${app}`);
  if (!EXERCISES.includes(app)) { try { localStorage.setItem(TAB_KEY, app); } catch {} }   // the app never reopens on a hidden app
}

let lastTwinClick = { app: null, at: 0 };   // the last click on a tab that has a twin
for (const app of APPS) {
  const s = slot(app);
  s.querySelector('.tab').addEventListener('click', () => {
    // A double click on a tab with a twin switches to the twin, whether or not the tab was already selected (the
    // first click selects it). Counted here rather than by `dblclick`, which some touch browsers don't send for a
    // double tap.
    const now = performance.now();
    const twice = TWINS[app] && lastTwinClick.app === app && now - lastTwinClick.at < DBL_MS;
    lastTwinClick = TWINS[app] && !twice ? { app, at: now } : { app: null, at: 0 };
    select(twice ? TWINS[app] : app, twice);
  });
  s.querySelector('.twin')?.addEventListener('click', (e) => select(e.currentTarget.dataset.twin, true));
  s.querySelector('.play').addEventListener('click', () => {
    pane(app).contentWindow.postMessage({ type: 'cmd', action: 'toggle' }, '*');
  });
}

// Arrow keys move between tabs (WAI-ARIA tabs pattern).
document.querySelector('.bar').addEventListener('keydown', (e) => {
  if (!e.target.classList.contains('tab') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const shown = APPS.filter((a) => !slot(a).hidden), i = shown.indexOf(e.target.closest('.slot').dataset.app);
  select(shown[(i + (e.key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length], true);
  e.preventDefault();
});


// ---------- Per-app volume ----------
// Each app has an independent output level (0-100, perceptual: gain = (v/100)^2), kept here and sent
// to the app as {type:'cmd', action:'volume', value: gain}.
const vols = { metronome: 100, drone: 100, player: 100, rhythm: 100, ear: 100, patterns: 100 };
try {
  const saved = JSON.parse(localStorage.getItem(VOL_KEY));
  for (const a of APPS) if (saved && Number.isFinite(saved[a])) vols[a] = Math.min(100, Math.max(0, Math.round(saved[a])));
} catch {}
vols.ear = vols.rhythm = vols.patterns = 100;   // the exercise twins have no volume button (see style.css): always full, whatever was saved

const volGain = (app) => (vols[app] / 100) ** 2;
const sendVol = (app) => pane(app).contentWindow?.postMessage({ type: 'cmd', action: 'volume', value: volGain(app) }, '*');
const pop = document.getElementById('volpop');
const popRange = document.getElementById('volrange');
const popOut = document.getElementById('volout');
let popApp = null;

function renderVol(app) {
  const b = slot(app).querySelector('.vol');
  slot(app).classList.toggle('muted', vols[app] === 0);
  b.title = t('volTitle', { app: appName(app), n: vols[app] });
  b.setAttribute('aria-label', t('volApp', { app: appName(app) }));
}

function closePop() {
  if (!popApp) return;
  slot(popApp).querySelector('.vol').setAttribute('aria-expanded', 'false');
  pop.hidden = true;
  popApp = null;
}

function openPop(app) {
  closePop();
  popApp = app;
  const btn = slot(app).querySelector('.vol');
  btn.setAttribute('aria-expanded', 'true');
  document.getElementById('volname').textContent = appName(app);
  popRange.value = vols[app];
  popOut.textContent = `${vols[app]}%`;
  pop.style.setProperty('--c', getComputedStyle(slot(app)).getPropertyValue('--c'));
  pop.hidden = false;
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
  if (matchMedia('(orientation: landscape) and (max-height: 499px)').matches) {   // the bar is a column on the left: open beside the button
    pop.style.left = `${r.right + 10}px`;
    pop.style.top = `${Math.min(Math.max(8, r.top + r.height / 2 - pop.offsetHeight / 2), innerHeight - pop.offsetHeight - 8)}px`;
  } else {
    pop.style.top = `${r.bottom + 10}px`;
    pop.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8)}px`;
  }
  popRange.focus();
}

for (const app of APPS) {
  renderVol(app);
  slot(app).querySelector('.vol').addEventListener('click', (e) => {
    e.stopPropagation();
    popApp === app ? closePop() : openPop(app);
  });
}
popRange.addEventListener('input', () => {
  vols[popApp] = +popRange.value;
  popOut.textContent = `${vols[popApp]}%`;
  renderVol(popApp);
  sendVol(popApp);
  try { localStorage.setItem(VOL_KEY, JSON.stringify(vols)); } catch {}
});
document.addEventListener('pointerdown', (e) => { if (popApp && !pop.contains(e.target) && !e.target.closest('.vol')) closePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popApp) { const b = slot(popApp).querySelector('.vol'); closePop(); b.focus(); } });
window.addEventListener('blur', closePop);     // focus moved into an app iframe
window.addEventListener('resize', closePop);

// ---------- Screen off (Android) ----------
// Some Android phones suspend a page that sounds through Web Audio alone (metronome, drone, the player's loop engine)
// soon after the screen goes off; an <audio> element is treated as media playback and keeps going. So while such a
// sound plays, the shell loops a silent track. Its lock screen controls pause every app that plays and start the same
// ones again.
const KEEP_AWAKE = /Android/.test(navigator.userAgent) && 'mediaSession' in navigator;
let silence = null;      // the silent <audio>, while something needs it or the lock screen has paused it
let pausedApps = null;   // the apps the lock screen paused, for its Play
let playerWeb = false;   // the player sounds through Web Audio (its loop engine)
let playerLink = false;  // its metronome link: the player starts the metronome itself, in time
const needsSilence = () => APPS.some((a) => playing[a] && (a !== 'player' || playerWeb));
const command = (app, action) => pane(app).contentWindow?.postMessage({ type: 'cmd', action }, '*');

// 10 s of silence (8 bit mono WAV): Chrome shows media controls only for audio over 5 s.
function silentWav() {
  const rate = 8000, n = rate * 10;
  const bytes = new Uint8Array(44 + n).fill(128, 44);
  const view = new DataView(bytes.buffer);
  const text = (at, s) => [...s].forEach((c, i) => { bytes[at + i] = c.charCodeAt(0); });
  text(0, 'RIFF'); view.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate, true);
  view.setUint16(32, 1, true); view.setUint16(34, 8, true); text(36, 'data'); view.setUint32(40, n, true);
  return URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
}
let silentUrl = null;

function startSilence() {
  if (!silence) {
    const el = silence = new Audio(silentUrl ??= silentWav());
    el.loop = true;
    // Paused by the system (headphones unplugged, a call), not by us: the apps pause too.
    el.addEventListener('pause', () => { if (el === silence && el.paused && !pausedApps) pauseAll(); });
    navigator.mediaSession.setActionHandler('play', resumeAll);
    navigator.mediaSession.setActionHandler('pause', pauseAll);
  }
  silence.play().catch(() => {});
  navigator.mediaSession.playbackState = 'playing';
}

// The notification's title: the apps playing now.
function nameSilence() {
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'One Practice Room', artist: APPS.filter((a) => playing[a]).map(appName).join(' · ') });
}

function stopSilence() {
  if (!silence) return;
  const el = silence;
  silence = null;   // first: its `pause` event is ours
  el.pause();
  el.removeAttribute('src');
  el.load();   // drops the notification
  navigator.mediaSession.setActionHandler('play', null);
  navigator.mediaSession.setActionHandler('pause', null);
  navigator.mediaSession.metadata = null;
  navigator.mediaSession.playbackState = 'none';
}

function pauseAll() {
  const on = APPS.filter((a) => playing[a]);
  if (!on.length) return;
  pausedApps = on;
  silence?.pause();
  navigator.mediaSession.playbackState = 'paused';
  for (const a of on) command(a, a === 'player' ? 'pause' : 'stop');
}

function resumeAll() {
  if (!pausedApps) return;
  // Not ear training: its toggle can mean the microphone. Not a linked metronome: the player starts it.
  const linked = playerLink && pausedApps.includes('player');
  const again = pausedApps.filter((a) => a !== 'ear' && !(a === 'metronome' && linked));
  pausedApps = null;
  if (!again.length) return stopSilence();
  silence?.play().catch(() => {});
  navigator.mediaSession.playbackState = 'playing';
  for (const a of again) command(a, ['rhythm', 'patterns'].includes(a) ? 'toggle' : 'play');
}

// On each status message. `started`: this app has just begun to play or to need the silent track (stops arriving one
// by one after pauseAll must not restart it).
function keepAwake(started) {
  if (!KEEP_AWAKE) return;
  if (started) pausedApps = null;
  if (pausedApps) return;
  if (!needsSilence()) stopSilence();
  else {
    if (started) startSilence();
    if (silence) nameSilence();
  }
}

// ---------- Status from the apps ----------
const warnTimers = {};
const backToPlayer = () => { if (pane('metronome').classList.contains('active')) select('player'); };   // unless the user went elsewhere
const busy = {};   // app -> playing or recording (from its status messages); blocks the auto update
const playing = {};
const renderPlay = (app) => slot(app).querySelector('.play')
  .setAttribute('aria-label', t(playing[app] ? 'stopApp' : 'playApp', { app: appName(app) }));
window.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || !APPS.includes(d.app) || e.source !== pane(d.app).contentWindow) return;
  const s = slot(d.app);
  const info = s.querySelector('[data-info]');
  if (d.type === 'status') {
    busy[d.app] = d.busy ?? d.playing;
    const started = d.playing && (!playing[d.app] || (d.app === 'player' && d.webAudio && !playerWeb));
    if (d.app === 'player') { playerWeb = !!d.webAudio; playerLink = !!d.link; }
    s.classList.toggle('playing', d.playing);
    const btn = s.querySelector('.play');
    btn.setAttribute('aria-pressed', d.playing);
    playing[d.app] = d.playing;
    renderPlay(d.app);
    keepAwake(started);
    if (!warnTimers[d.app]) info.textContent = d.info;
    info.dataset.last = d.info;
  } else if (d.type === 'intro' && d.app === 'player') {
    // Player's Metronome intro: the metronome plays its measures (the player stays shown and draws the count-in
    // beats on its waveform); also the player's metronome link button (play / stop, no tab switch).
    const metro = (cmd) => pane('metronome').contentWindow?.postMessage({ type: 'cmd', ...cmd }, '*');
    if (d.action === 'countin') metro({ action: 'countin', keep: d.keep === true });
    else if (d.action === 'cancel') metro({ action: 'countinCancel' });
    else if (['play', 'stop', 'restart', 'loopEnd'].includes(d.action)) metro({ action: d.action, at: d.at, beat: d.beat });   // metronome link button (play: optional start time)
    else if (d.action === 'tempo' && Number.isFinite(d.bpm)) metro({ action: 'tempo', bpm: d.bpm });   // its tap tempo
  } else if (d.type === 'countin' && d.app === 'metronome' && d.action === 'interrupted') {
    // The user stopped the metronome during a count-in: stop the player as well and show it.
    pane('player').contentWindow?.postMessage({ type: 'cmd', action: 'stop' }, '*');
    backToPlayer();
  } else if (d.type === 'countin' && d.app === 'metronome' && Number.isFinite(d.at)) {
    pane('player').contentWindow?.postMessage({ type: 'cmd', action: 'countinEnd', at: d.at }, '*');
  } else if (d.type === 'blocked') {
    // Browser refused audio in the frame: ask for one tap inside the app.
    select(d.app);
    info.textContent = t('audioBlocked');
    info.classList.add('warn');
    clearTimeout(warnTimers[d.app]);
    warnTimers[d.app] = setTimeout(() => {
      warnTimers[d.app] = 0;
      info.classList.remove('warn');
      info.textContent = info.dataset.last || '';
    }, 5000);
  }
});

// Apps report on load; ping too in case they loaded before this listener.
for (const app of APPS) {
  pane(app).addEventListener('load', () => {
    pane(app).contentWindow.postMessage({ type: 'cmd', action: 'ping' }, '*');
    sendVol(app);
    sendLang(app);
    sendTheme(app);
  });
}

// The coffee's steam waits for the page and every pane to have loaded (CSS adds a short pause).
window.addEventListener('load', () => document.querySelector('.cup').classList.add('go'));

// ---------- Theme ----------
// Light / dark toggle in the footer (theme.js applies it). The button names the theme it switches to.
// The apps follow through the `storage` event, and through a message in case storage is unavailable.
const themeBtn = document.getElementById('themeBtn');
const sendTheme = (app) => pane(app).contentWindow?.postMessage({ type: 'cmd', action: 'theme', value: THEME.get() }, '*');
function renderTheme() {
  const to = THEME.get() === 'light' ? 'Dark' : 'Light';
  document.getElementById('themeLabel').textContent = t(`theme${to}`);
  themeBtn.title = t(`themeTo${to}`);
  themeBtn.setAttribute('aria-label', themeBtn.title);
}
themeBtn.addEventListener('click', () => {
  THEME.set(THEME.get() === 'light' ? 'dark' : 'light', true);
  for (const app of APPS) sendTheme(app);
});
window.addEventListener('themechange', renderTheme);

// ---------- Language ----------
// The footer picker shows the current language (chosen, or detected from the browser) and saves an explicit
// choice. The apps follow through the `storage` event, and through a message in case storage is unavailable.
const langSel = document.getElementById('langSel');
const sendLang = (app) => pane(app).contentWindow?.postMessage({ type: 'cmd', action: 'lang', value: I18N.lang }, '*');
function renderLang() {
  langSel.value = I18N.lang;
  document.getElementById('langCode').textContent = I18N.lang.toUpperCase();
  for (const app of APPS) { renderVol(app); renderPlay(app); }
  renderTheme();
  closePop();
}
langSel.addEventListener('change', () => { I18N.set(langSel.value, true); for (const app of APPS) sendLang(app); });
I18N.onChange(renderLang);
renderLang();

// ---------- Init ----------
let initial = location.hash.slice(1);
if (!APPS.includes(initial)) { try { initial = localStorage.getItem(TAB_KEY); } catch {} }
select(APPS.includes(initial) ? initial : 'metronome');
// A link made by an exported metronome preset (#preset=…): the metronome opens and adds it; the fragment is dropped.
// #open=… (Music Grid library's "Open in One Practice Room") loads it at once instead, without asking or adding it.
// Sent when the metronome has loaded (at once if it already has).
let pendingPreset = null, pendingAction = '', metroLoaded = false;
pane('metronome').addEventListener('load', () => { metroLoaded = true; if (pendingPreset) { sendPreset(); } });
function sendPreset() { pane('metronome').contentWindow?.postMessage({ type: 'cmd', action: pendingAction, payload: pendingPreset }, '*'); pendingPreset = null; }
function fromPresetLink() {
  const m = /^#(preset|open)=(j[\w-]+)$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  pendingAction = m[1] === 'open' ? 'openPreset' : 'importPreset';
  pendingPreset = m[2];
  select('metronome');
  if (metroLoaded) sendPreset();
  return true;
}
// The URL typed or followed while the page is already open.
window.addEventListener('hashchange', () => { if (fromPresetLink()) return; const a = location.hash.slice(1); if (APPS.includes(a)) select(a); });
fromPresetLink();   // the page was opened by such a link

// ---------- Credits dialog ----------
// Shows CREDITS.md (cached by the service worker, so it works offline). A tiny Markdown subset is rendered
// with DOM nodes (never innerHTML): #/## headings, paragraphs, "- " lists, **bold**, `code` and [links](https://...).
const creditsDialog = document.getElementById('creditsDialog');
const creditsBody = document.getElementById('creditsBody');
let creditsLoaded = false;

function mdInline(text, parent) {
  for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/)) {
    let m;
    if (!part) continue;
    if ((m = part.match(/^\*\*([^*]+)\*\*$/))) parent.append(Object.assign(document.createElement('strong'), { textContent: m[1] }));
    else if ((m = part.match(/^`([^`]+)`$/))) parent.append(Object.assign(document.createElement('code'), { textContent: m[1] }));
    else if ((m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)) && /^https?:\/\//.test(m[2])) {
      const a = Object.assign(document.createElement('a'), { textContent: m[1], href: m[2], target: '_blank', rel: 'noopener' });
      parent.append(a);
    } else parent.append(part);
  }
}

function renderMarkdown(md, root, titleId = null) {
  root.replaceChildren();
  let list = null, para = null;
  const flush = () => { list = para = null; };
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      flush();
      const h = document.createElement(m[1].length === 1 ? 'h2' : 'h3');
      mdInline(m[2], h);
      if (titleId && !root.querySelector(`[id="${titleId}"]`)) h.id = titleId;   // the dialog's title
      root.append(h);
    } else if ((m = line.match(/^[-*]\s+(.*)$/))) {
      para = null;
      if (!list) root.append((list = document.createElement('ul')));
      const li = document.createElement('li');
      mdInline(m[1], li);
      list.append(li);
    } else {
      list = null;
      if (!para) root.append((para = document.createElement('p')));
      else para.append(' ');
      mdInline(line.trim(), para);
    }
  }
}

async function openCredits() {
  creditsDialog.showModal();
  if (creditsLoaded) return;
  try {
    const res = await fetch('CREDITS.md');
    if (!res.ok) throw new Error(res.status);
    renderMarkdown(await res.text(), creditsBody, 'creditsTitle');
    creditsLoaded = true;
  } catch {
    creditsBody.replaceChildren();
    const p = document.createElement('p');
    p.append('Could not load the credits. See ');
    mdInline('[CREDITS.md on GitHub](https://github.com/mpascucci/practice-room/blob/main/app/CREDITS.md)', p);
    p.append('.');
    creditsBody.append(p);
  }
}
document.getElementById('creditsBtn').addEventListener('click', openCredits);
document.getElementById('creditsClose').addEventListener('click', () => creditsDialog.close());
creditsDialog.addEventListener('click', (e) => { if (e.target === creditsDialog) creditsDialog.close(); });   // backdrop

// ---------- Changelog dialog ----------
// Shown at startup after an update, at every load until dismissed: CHANGELOG.md (English) and its translations
// CHANGELOG.<lang>.md (it, fr, es, de, pt, tr; all cached by the service worker) list the releases, newest first, each under
// the same "## " heading. The newest heading dismissed (closed with "Do not show again" checked) is kept in
// localStorage; while the file's top heading differs, the dialog shows the releases above the one dismissed. On a
// first visit nothing is shown, the newest heading is just recorded. To announce a release: add a "## " section at
// the top of CHANGELOG.md and of each translation (and bump VERSION in sw.js, as for every release). A missing
// translation falls back to English. Not shown at the load that shows the guided tour's intro (tour.js).
const CHANGELOG_KEY = 'home:changelogSeen';
const changelogDialog = document.getElementById('changelogDialog');
const changelogDismiss = document.getElementById('changelogDismiss');
async function showChangelog() {
  let md = null;
  for (const file of [I18N.lang === 'en' ? null : `CHANGELOG.${I18N.lang}.md`, 'CHANGELOG.md']) {
    if (!file) continue;
    try { const res = await fetch(file); if (res.ok) { md = await res.text(); break; } } catch {}
  }
  if (md === null) return;
  if (window.tourFirstRun && !new URLSearchParams(location.search).has('changelog')) return;   // the tour's intro replaces it at this load
  // Split into releases: [heading, text] in file order (newest first); text before the first heading is ignored.
  const releases = [];
  for (const part of md.split(/^## /m).slice(1)) {
    const nl = part.indexOf('\n');
    releases.push([(nl < 0 ? part : part.slice(0, nl)).trim(), part]);
  }
  if (!releases.length) return;
  // Preview (dev): ?changelog shows the newest release, ?changelog=v5.40 the releases since v5.40, every time,
  // without touching the stored heading.
  const preview = new URLSearchParams(location.search).get('changelog');
  let seen = preview;
  if (preview === null) {
    try { seen = localStorage.getItem(CHANGELOG_KEY); } catch {}
    if (seen === null) { try { localStorage.setItem(CHANGELOG_KEY, releases[0][0]); } catch {} }   // first visit
    if (seen === null || seen === releases[0][0]) return;   // first visit, or nothing new
    // Closed in any way (Close, backdrop, Esc): dismissed for good only with the box checked.
    changelogDialog.addEventListener('close', () => {
      if (changelogDismiss.checked) try { localStorage.setItem(CHANGELOG_KEY, releases[0][0]); } catch {}
    }, { once: true });
  }
  const i = releases.findIndex(([h]) => h === seen);
  const fresh = releases.slice(0, i <= 0 ? 1 : i);   // seen heading gone (renamed), or the newest (preview): the newest release only
  // One section per release: its heading as a rehearsal mark (see style.css), its notes beside it.
  document.getElementById('changelogBody').replaceChildren(...fresh.map(([heading, text]) => {
    const section = document.createElement('section'), mark = document.createElement('h3'), notes = document.createElement('div');
    section.className = 'release';
    mark.className = 'mark';
    mark.textContent = heading;
    notes.className = 'notes';
    const nl = text.indexOf('\n');
    renderMarkdown(nl < 0 ? '' : text.slice(nl + 1), notes);
    section.append(mark, notes);
    return section;
  }));
  changelogDialog.showModal();
}
document.getElementById('changelogClose').addEventListener('click', () => changelogDialog.close());
changelogDialog.addEventListener('click', (e) => { if (e.target === changelogDialog) changelogDialog.close(); });   // backdrop
showChangelog();

// ---------- Coffee dialog ----------
// The footer's coffee link says what it is for before leaving. It stays a link (middle / Cmd click go straight there).
const coffeeDialog = document.getElementById('coffeeDialog');
document.getElementById('coffeeLink').addEventListener('click', (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  coffeeDialog.showModal();
});
document.getElementById('coffeeClose').addEventListener('click', () => coffeeDialog.close());
document.getElementById('coffeeShare').addEventListener('click', () => {
  coffeeDialog.close();
  document.getElementById('shareDialog').showModal();
});
coffeeDialog.addEventListener('click', (e) => {   // backdrop, or leaving for the coffee page
  if (e.target === coffeeDialog || e.target.closest('a')) coffeeDialog.close();
});

// ---------- Share dialog ----------
// Static QR code (share-qr.svg, generated once for the public URL) plus the link.
const SHARE_URL = 'https://mpascucci.github.io/practice-room/';
const shareDialog = document.getElementById('shareDialog');
document.getElementById('shareBtn').addEventListener('click', () => shareDialog.showModal());
document.getElementById('shareClose').addEventListener('click', () => shareDialog.close());
shareDialog.addEventListener('click', (e) => { if (e.target === shareDialog) shareDialog.close(); });   // backdrop

const shareCopy = document.getElementById('shareCopy');
shareCopy.addEventListener('click', async () => {
  const url = SHARE_URL;
  try {
    await navigator.clipboard.writeText(url);
    const label = shareCopy.firstElementChild;
    label.textContent = t('copied');
    shareCopy.classList.add('done');
    setTimeout(() => { label.textContent = t('copyLink'); shareCopy.classList.remove('done'); }, 1500);
  } catch (e) {
    prompt(t('copyPrompt'), url);
  }
});

// System share sheet (phones, some desktop browsers); the button stays hidden when the API is missing.
const shareNative = document.getElementById('shareNative');
if (navigator.share) {
  shareNative.hidden = false;
  shareNative.addEventListener('click', async () => {
    try {
      await navigator.share({ title: 'One Practice Room', text: t('shareText'), url: SHARE_URL });
    } catch (e) { /* cancelled */ }
  });
}

// ---------- PWA: install button ----------
// Always visible (hidden only in the installed app). Uses the native prompt when the browser offered one,
// otherwise explains how to install manually, so a click is never a no-op.
let deferredInstall = null;
const installBtn = document.getElementById('installBtn');
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  installBtn.hidden = true;
  installBtn.previousElementSibling.hidden = true;
});
const installDialog = document.getElementById('installDialog');
document.getElementById('installClose').addEventListener('click', () => installDialog.close());
installDialog.addEventListener('click', (e) => { if (e.target === installDialog) installDialog.close(); });   // backdrop
installBtn.addEventListener('click', async () => {
  if (deferredInstall) {
    const ev = deferredInstall;
    deferredInstall = null;
    ev.prompt();
    await ev.userChoice;
    return;
  }
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) { installDialog.showModal(); return; }   // a dialog, not an alert: the steps show the iOS share icon
  alert(t(/Firefox/.test(ua) ? 'installFirefox'
    : /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua) ? 'installSafari'
    : 'installOther'));
});

// ---------- "App updated" toast ----------
// Shown once after an update: the flag is set when a new service worker takes control (below) and read at the next load,
// which is often the automatic reload of a hidden page: the toast then waits for the app to be on screen.
const UPDATED_KEY = 'home:updated';
function updatedToast() {
  if (document.visibilityState !== 'visible') return;
  document.removeEventListener('visibilitychange', updatedToast);
  try {
    if (!localStorage.getItem(UPDATED_KEY)) return;
    localStorage.removeItem(UPDATED_KEY);
  } catch { return; }
  const toast = document.getElementById('updateToast');
  toast.textContent = t('appUpdated');   // filled only now, so screen readers announce it
  toast.classList.add('show');
  toast.addEventListener('animationend', () => { toast.classList.remove('show'); toast.textContent = ''; }, { once: true });
}
document.addEventListener('visibilitychange', updatedToast);
updatedToast();

// ---------- PWA: offline support ----------
// Service workers need http(s); skip when opened as a local file.
// Auto update: a new sw.js installs and takes over by itself (skipWaiting + clients.claim), but the
// open page keeps running the old code, and an installed app on a phone is usually resumed, not
// relaunched. So check for a new version whenever the app comes back to the screen (and every
// 30 min), and once one has taken over, reload — only while nothing plays or records, and only
// when the app is hidden or just coming back, so it never cuts off practice or jumps under a tap.
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const UPDATE_CHECK_MS = 30 * 60 * 1000;
  const hadController = !!navigator.serviceWorker.controller;   // false on first install: not an update
  let updateReady = false;
  const idle = () => !APPS.some((a) => busy[a]) && !pausedApps && !window.Playlist?.busy?.() && !window.Learn2learn?.timing();   // nor while the tracker times an activity
  const reloadIfReady = () => { if (updateReady && idle()) location.reload(); };

  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => reg.update().catch(() => {});   // offline: try again later
    setInterval(() => { if (document.visibilityState === 'visible') check(); }, UPDATE_CHECK_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') { reloadIfReady(); check(); }
    });
  }).catch((err) => console.warn('Service worker registration failed:', err));

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateReady) return;
    updateReady = true;
    try { localStorage.setItem(UPDATED_KEY, '1'); } catch {}
    if (document.visibilityState === 'hidden') reloadIfReady();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') reloadIfReady();
  });
}
