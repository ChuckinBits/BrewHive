// brewhive.app is the landing page; the app lives at ./app/. People who came for the app go
// straight there: old links to the app (brewhive.app/#/batches/…), the app installed before it
// moved, and anyone who already uses BrewHive in this browser. Add ?site or #site to see this page anyway.
(function () {
  if (new URLSearchParams(location.search).has('site')) return;
  var app = new URL('./app/', location.href).href;

  // An old link into the app: keep where it pointed.
  if (location.hash.indexOf('#/') === 0) {
    location.replace(app + location.hash);
    return;
  }
  // A link to part of this page (#support, #pricing, or #site for the whole page): show it.
  if (location.hash.length > 1) return;
  // Opened as an installed app.
  if (window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true) {
    location.replace(app);
    return;
  }
  // Came here from the app itself, as from its About link: show the site.
  if (document.referrer.indexOf(app) === 0) return;

  // Already uses BrewHive in this browser: its data lives in the 'brewhive' database.
  if (!window.indexedDB || !indexedDB.databases) return;
  var root = document.documentElement;
  root.classList.add('checking');
  var show = function () {
    root.classList.remove('checking');
  };
  setTimeout(show, 600);
  indexedDB.databases().then(function (list) {
    var uses = list.some(function (db) {
      return db.name === 'brewhive';
    });
    if (uses) location.replace(app);
    else show();
  }, show);
})();

// Copy buttons, as for the Lightning address. Shown only when copying can work.
document.addEventListener('DOMContentLoaded', function () {
  if (!navigator.clipboard) return;
  document.querySelectorAll('button.copy').forEach(function (btn) {
    btn.hidden = false;
    btn.addEventListener('click', function () {
      navigator.clipboard.writeText(btn.getAttribute('data-copy')).then(function () {
        btn.textContent = 'Copied';
        setTimeout(function () {
          btn.textContent = 'Copy';
        }, 1600);
      }, function () {});
    });
  });
});
