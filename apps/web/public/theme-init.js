// Runs before first paint. Mirrors resolveTheme() in src/store/ui.ts; keep the storage key in sync.
(function () {
  var pref = 'light';
  try {
    var saved = JSON.parse(localStorage.getItem('tonnage.ui') || 'null');
    if (saved && saved.state && saved.state.theme) pref = saved.state.theme;
  } catch {
    // Storage unavailable (private mode, blocked): keep the light default.
  }
  var dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
