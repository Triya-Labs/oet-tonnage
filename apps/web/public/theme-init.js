// Runs before first paint. Mirrors resolveTheme() and resolveStyle() in src/store/ui.ts; keep the storage key in sync.
(function () {
  var pref = 'light';
  var style = 'drafting';
  try {
    var saved = JSON.parse(localStorage.getItem('tonnage.ui') || 'null');
    if (saved && saved.state && saved.state.theme) pref = saved.state.theme;
    // Same list as STYLES in src/store/ui.ts; anything else is the default.
    if (
      saved &&
      saved.state &&
      ['drafting', 'instrument', 'workshop', 'professional'].indexOf(saved.state.style) >= 0
    )
      style = saved.state.style;
  } catch {
    // Storage unavailable (private mode, blocked): keep the light and Drafting sheet defaults.
  }
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.style = style;
})();
