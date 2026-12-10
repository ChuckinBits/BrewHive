// Light or dark for brewhive.app's own pages. Follows the system setting until someone uses the
// switch at the top. The choice is kept apart from the app's own theme setting; until one is made,
// a theme chosen in the app (on this browser) is used here too.
(function () {
  var KEY = 'brewhive-site-theme';
  var root = document.documentElement;
  var system = window.matchMedia('(prefers-color-scheme: dark)');

  function saved() {
    try {
      var t = localStorage.getItem(KEY);
      if (t === null) t = localStorage.getItem('brewhive-theme');
      return t === 'light' || t === 'dark' ? t : null;
    } catch (e) {
      return null;
    }
  }
  function current() {
    return root.getAttribute('data-theme') || (system.matches ? 'dark' : 'light');
  }
  function show() {
    var btn = document.querySelector('.theme-toggle');
    if (!btn) return;
    var dark = current() === 'dark';
    btn.classList.toggle('is-dark', dark);
    btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.title = dark ? 'Light theme' : 'Dark theme';
  }
  function apply(theme) {
    if (theme) root.setAttribute('data-theme', theme);
    else root.removeAttribute('data-theme');
    show();
  }

  apply(saved());
  if (system.addEventListener) system.addEventListener('change', show);

  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.querySelector('.theme-toggle');
    if (!btn) return;
    btn.hidden = false;
    show();
    btn.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      // Matching the system again means following it again.
      var follow = next === (system.matches ? 'dark' : 'light');
      try {
        localStorage.setItem(KEY, follow ? 'system' : next);
      } catch (e) {
        // Storage is unavailable: the switch still works until the page closes.
      }
      apply(follow ? null : next);
    });
  });
})();
