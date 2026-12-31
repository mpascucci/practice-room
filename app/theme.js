// One Practice Room colour theme, shared by the home page and the apps; also: no long press menus (at the end).
// Loaded synchronously in <head> (not `defer`), before the stylesheet, so the page never flashes the wrong theme.
//
// 'practice-room:theme' in localStorage: 'light' | 'dark', written when the user clicks the footer button of the
// home page, and 'light' at a new user's first visit. Without it (users from before that default, who never
// clicked the button): the system setting (prefers-color-scheme), followed live.
// Sets <html data-theme="light|dark">: the stylesheets only key on that attribute. Fires a `themechange` event
// on window after each change (canvases that cache CSS colours redraw on it).
(() => {
  const KEY = 'practice-room:theme';
  const root = document.documentElement;
  const sys = matchMedia('(prefers-color-scheme: light)');
  const valid = (v) => (v === 'light' || v === 'dark' ? v : null);
  const stored = () => { try { return valid(localStorage.getItem(KEY)); } catch { return null; } };
  let pinned = stored();   // also the fallback when storage is unavailable (set by the home page's message)

  // New user (nothing saved by the app yet): light. The home page's <head> runs this before anything is saved.
  const USED_KEYS = ['home:tab', 'home:tourSeen', 'metronome:v2'];
  if (!pinned) {
    try {
      if (USED_KEYS.every((k) => localStorage.getItem(k) === null)) {
        localStorage.setItem(KEY, 'light');
        pinned = 'light';
        window.newUser = true;   // tour.js
      }
    } catch {}
  }

  const resolve = () => pinned || (sys.matches ? 'light' : 'dark');

  // Browser / OS chrome colour: the shell's bar, or the app's background.
  function syncMeta() {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    const cs = getComputedStyle(root);
    const c = (cs.getPropertyValue('--bar') || cs.getPropertyValue('--bg')).trim();
    if (c) meta.content = c;
  }

  function apply() {
    const v = resolve();
    if (root.dataset.theme === v) return;
    root.dataset.theme = v;
    if (document.readyState !== 'loading') syncMeta();
    window.dispatchEvent(new Event('themechange'));
  }

  // Explicit choice by the user (home page button), or from the home page's message.
  function set(v, persist = false) {
    if (!(v = valid(v))) return;
    pinned = v;
    if (persist) { try { localStorage.setItem(KEY, v); } catch {} }
    apply();
  }

  sys.addEventListener('change', apply);   // no effect once a theme is pinned
  window.addEventListener('storage', (e) => { if (e.key === KEY) { pinned = stored(); apply(); } });
  window.addEventListener('message', (e) => {
    if (window.parent !== window && e.source === window.parent && e.data?.type === 'cmd' && e.data.action === 'theme') set(e.data.value);
  });
  document.addEventListener('DOMContentLoaded', syncMeta);

  window.THEME = { get: resolve, set };
  apply();
})();

// No long press menus, on every page (this file is loaded by all of them): no text selection, no iOS callout (copy /
// look up / link preview), and the context menu of a touch long press is cancelled (a mouse right-click keeps it).
// Text fields keep their selection and menu. A page can give a long press its own meaning (the metronome's grid view).
(() => {
  const css = document.createElement('style');
  css.textContent = 'html { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }'
    + ' input, textarea, select, [contenteditable] { -webkit-touch-callout: default; -webkit-user-select: text; user-select: text; }';
  document.head.append(css);
  const field = (el) => el instanceof Element && el.closest('input, textarea, select, [contenteditable]');
  let touch = false;   // the last pointer was a finger or a pen
  document.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse'; }, { capture: true, passive: true });
  document.addEventListener('contextmenu', (e) => { if (touch && !field(e.target)) e.preventDefault(); }, { capture: true });
})();
