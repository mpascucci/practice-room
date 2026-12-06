// Patterns: an exercise, the Player's twin in the home page's bar (a double click on the Player tab). Empty for now.

// ---------- Embedding (home page) ----------
// The home page's commands (see ../app.js): nothing to play or stop yet. Language and theme follow by themselves
// (../i18n.js, ../theme.js).
window.addEventListener('message', (e) => {
  if (e.source !== window.parent || e.data?.type !== 'cmd') return;
});
