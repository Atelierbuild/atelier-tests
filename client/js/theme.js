// Theme: light, dark or system. Loaded as a plain script in <head> so the
// right theme is set before the page paints (no white flash).
(function () {
  var KEY = 'atelier.theme';
  var media = window.matchMedia('(prefers-color-scheme: dark)');

  function pref() {
    try {
      return localStorage.getItem(KEY) || 'system';
    } catch (e) {
      return 'system';
    }
  }
  function resolved(p) {
    return p === 'system' ? (media.matches ? 'dark' : 'light') : p;
  }
  function apply() {
    var t = resolved(pref());
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.style.colorScheme = t;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0b0b0d' : '#ececee');
  }

  apply();
  media.addEventListener('change', function () {
    if (pref() === 'system') apply();
  });
  // Keep other open tabs in step.
  window.addEventListener('storage', function (e) {
    if (e.key === KEY) apply();
  });

  window.AtelierTheme = {
    get: pref,
    current: function () {
      return resolved(pref());
    },
    set: function (p) {
      try {
        if (p === 'system') localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, p);
      } catch (e) {
        /* storage blocked: still switch for this page */
      }
      document.documentElement.classList.add('theme-switching');
      apply();
      setTimeout(function () {
        document.documentElement.classList.remove('theme-switching');
      }, 60);
      window.dispatchEvent(new CustomEvent('themechange', { detail: resolved(p) }));
    },
    toggle: function () {
      this.set(resolved(pref()) === 'dark' ? 'light' : 'dark');
    },
  };
})();
