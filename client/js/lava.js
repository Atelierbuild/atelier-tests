// Lava lamp backgrounds. Anything that used a gradient (class "g-<name>": project covers,
// work cards, lessons, profile banners…) gets slow-moving blobs in that palette instead.
// The colours come from CSS variables on the g-<name> class, so changing the class (e.g.
// picking another colour in project settings) recolours the lava at once.
// Blobs only move while they're on screen, and stay still for people who prefer less motion.
(function () {
  var NAMES = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'crimson', 'lagoon'];
  var RE = new RegExp('(^|\\s)g-(' + NAMES.join('|') + ')(\\s|$)');
  var MIN = 40; // smaller things (swatches, dots) keep the still version
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null; // hosts currently on screen
  var io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              if (seen) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
              e.target.classList.toggle('lava-on', e.isIntersecting);
            });
          },
          { rootMargin: '80px' }
        )
      : null;

  function wants(el) {
    if (!el.classList || !RE.test(el.className)) return false;
    if (el.classList.contains('has-img') || el.hasAttribute('data-no-lava')) return false;
    var bg = el.style && el.style.backgroundImage;
    if (bg && bg.indexOf('url(') !== -1) return false;
    var w = el.offsetWidth;
    return !(w && w < MIN);
  }

  function attach(el) {
    var has = el.firstElementChild && el.firstElementChild.classList.contains('lava') ? el.firstElementChild : null;
    if (!wants(el)) {
      if (has) {
        has.remove();
        el.classList.remove('lava-host', 'lava-on');
        if (io) io.unobserve(el);
      }
      return;
    }
    if (has) {
      // Something rewrote the class list (e.g. a new colour was picked): put our classes back.
      if (!el.classList.contains('lava-host')) el.classList.add('lava-host');
      var on = !io || (seen && seen.has(el));
      if (on !== el.classList.contains('lava-on')) el.classList.toggle('lava-on', on);
      return;
    }
    var layer = document.createElement('span');
    layer.className = 'lava';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<i></i><i></i><i></i><i></i><i></i>';
    // A different starting point for each element, so neighbouring cards don't move in step.
    layer.style.setProperty('--lava-t', -Math.round(Math.random() * 30) + 's');
    el.insertBefore(layer, el.firstChild);
    el.classList.add('lava-host');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    if (io) io.observe(el);
    else el.classList.add('lava-on');
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (RE.test(root.className)) attach(root);
    var list = root.querySelectorAll('[class*="g-"]');
    for (var i = 0; i < list.length; i++) attach(list[i]);
  }

  function start() {
    scan(document.body);
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            if (n.nodeType === 1 && !n.classList.contains('lava')) scan(n);
          }
        } else if (m.type === 'attributes' && m.target.nodeType === 1 && !m.target.classList.contains('lava')) {
          var t = m.target;
          var had = t.firstElementChild && t.firstElementChild.classList.contains('lava');
          if (had || RE.test(t.className)) attach(t);
        }
      }
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
