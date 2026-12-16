// Lava lamp backgrounds. Anything that used a gradient (class "g-<name>": project covers,
// work cards, lessons, profile banners…) gets slow-moving blobs in that palette instead.
// The colours come from CSS variables on the g-<name> class, so changing the class (e.g.
// picking another colour in project settings) recolours the lava at once.
// Blobs only move while they're on screen, and stay still for people who prefer less motion.
//
// Keeping it cheap: cards and covers play a pre-made looping video of their palette
// (client/assets/lava, recorded from this same lava by tools/lava/record.py). Video is decoded by
// the Mac's or phone's own hardware, so a whole grid of them costs next to nothing. Only the few
// wide banners that fade from one palette to another still draw the lava live.
//
// Drawing live: the gooey look is an SVG filter, which Chromium (and so the Mac app) redraws
// on the processor for every frame, for every card. So the blobs aren't left to animate at 60
// frames a second. A small clock moves them 15 times a second (they drift slowly, so it looks the
// same), and the clock stops while the window is in the background, hidden, or nobody has touched
// anything for a minute. Then the lava costs nothing.
(function () {
  var NAMES = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'crimson', 'lagoon'];
  var RE = new RegExp('(^|\\s)g-(' + NAMES.join('|') + ')(\\s|$)');
  var MIN = 40; // smaller things (swatches, dots) keep the still version
  var LIVE = '.lp-hero, .lp-spring-art, .spring-hero, .xp-banner'; // banners whose palette changes over time
  var LOOP = 36; // seconds in each recorded loop
  var BASE = '/assets/lava/';
  function palette(el) {
    var m = RE.exec(el.className);
    return m ? m[2] : 'indigo';
  }
  var seen = typeof WeakSet === 'function' ? new WeakSet() : null; // hosts currently on screen
  var io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              if (seen) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
              e.target.classList.toggle('lava-on', e.isIntersecting);
            });
            syncVideos();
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
      var vid = has.firstElementChild && has.firstElementChild.tagName === 'VIDEO' ? has.firstElementChild : null;
      if (vid && vid.getAttribute('data-p') !== palette(el)) setPalette(vid, palette(el)); // a new colour was picked
      // Something rewrote the class list (e.g. a new colour was picked): put our classes back.
      if (!el.classList.contains('lava-host')) el.classList.add('lava-host');
      var on = !io || (seen && seen.has(el));
      if (on !== el.classList.contains('lava-on')) el.classList.toggle('lava-on', on);
      return;
    }
    var layer = document.createElement('span');
    layer.className = 'lava';
    layer.setAttribute('aria-hidden', 'true');
    if (el.matches(LIVE)) {
      // Outer span clips to the card; the inner one holds the filter. Safari doesn't clip a
      // filtered element by its parent's rounded overflow, so the two jobs are kept apart.
      layer.innerHTML = '<span class="lava-goo"><i></i><i></i><i></i><i></i><i></i></span>';
    } else {
      var v = document.createElement('video');
      v.className = 'lava-vid';
      v.muted = true;
      v.loop = true;
      v.playsInline = true;
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.setAttribute('disablepictureinpicture', '');
      v.setAttribute('aria-hidden', 'true');
      v.preload = 'none';
      v.addEventListener('loadedmetadata', function () {
        // a different starting point for each card, so neighbours don't move in step
        if (!v.__started) v.currentTime = Math.random() * LOOP;
        v.__started = true;
      });
      setPalette(v, palette(el));
      layer.appendChild(v);
    }
    // A different starting point for each element, so neighbouring cards don't move in step.
    layer.style.setProperty('--lava-t', -Math.round(Math.random() * 30) + 's');
    el.insertBefore(layer, el.firstChild);
    var w = el.offsetWidth || 300;
    if (layer.firstChild.tagName !== 'VIDEO') layer.firstChild.setAttribute('data-size', w < 160 ? 's' : w > 640 ? 'l' : 'm');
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

  // "Gooey" filters: blur the blobs, then cut the blur back to a sharp edge. Where two
  // blobs come close, their blurs overlap and they flow into each other like liquid.
  // Three strengths, so small icons and wide banners both look right.
  function addFilters() {
    if (document.getElementById('lava-goo-m')) return;
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    // Blur sizes are divided by LOW because the lava is drawn at 1/LOW size (see base.css).
    svg.innerHTML = [['s', 5 / LOW, 14, -6], ['m', 11 / LOW, 22, -10], ['l', 18 / LOW, 26, -12]]
      .map(function (f) {
        return '<filter id="lava-goo-' + f[0] + '" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">' +
          '<feGaussianBlur in="SourceGraphic" stdDeviation="' + f[1] + '" result="b"/>' +
          '<feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ' + f[2] + ' ' + f[3] + '" result="g"/>' +
          '<feComposite in="SourceGraphic" in2="g" operator="atop"/></filter>';
      })
      .join('');
    document.body.appendChild(svg);
  }

  // ---------- the clock ----------
  var FPS = 12;
  var MAX = 6; // at most this many covers move at once (the biggest on screen); the rest hold still
  var LOW = 2; // the lava is drawn at half size and scaled up: a quarter of the pixels, same look
  var IDLE = 60000; // ms without input before the lava rests
  var clock = 0; // ms of lava time so far; only moves while someone is looking
  var last = 0;
  var lastInput = Date.now();
  var timer = null;
  var anims = typeof WeakMap === 'function' ? new WeakMap() : null; // host -> its blob animations

  function blobAnims(host) {
    var a = anims && anims.get(host);
    if (!a || !a.length || a[0].playState === 'idle') {
      var layer = host.firstElementChild;
      a = layer && layer.getAnimations ? layer.getAnimations({ subtree: true }) : [];
      if (anims) anims.set(host, a);
    }
    return a;
  }
  function awake() {
    return document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < IDLE;
  }
  function tick() {
    var now = performance.now();
    if (!awake()) return stop();
    if (Math.random() < 0.05) syncVideos(); // now and then, in case the lava rested while idle
    clock += Math.min(now - last, 250);
    last = now;
    var hosts = Array.prototype.slice.call(document.querySelectorAll('.lava-on > .lava > .lava-goo')).map(function (g) {
      return g.parentNode.parentNode;
    });
    if (hosts.length > MAX) {
      hosts.sort(function (a, b) {
        return b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight;
      });
      hosts.length = MAX;
    }
    for (var i = 0; i < hosts.length; i++) {
      var a = blobAnims(hosts[i]);
      for (var j = 0; j < a.length; j++) a[j].currentTime = clock;
    }
  }
  function setPalette(v, name) {
    v.setAttribute('data-p', name);
    v.poster = BASE + name + '.jpg';
    var playing = !v.paused;
    v.src = BASE + name + '.mp4';
    v.__started = false;
    if (playing) v.play().catch(function () {});
  }

  // Play the videos that are on screen (the biggest few) while someone's looking; pause the rest.
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  function syncVideos() {
    var vids = document.querySelectorAll('video.lava-vid');
    if (!vids.length) return;
    var on = [];
    var ok = awake() && !(still && still.matches);
    for (var i = 0; i < vids.length; i++) {
      var host = vids[i].parentNode && vids[i].parentNode.parentNode;
      if (ok && host && host.classList.contains('lava-on')) on.push(vids[i]);
      else if (!vids[i].paused) vids[i].pause();
    }
    if (on.length > MAX * 2) {
      on.sort(function (a, b) {
        return b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight;
      });
      for (var j = MAX * 2; j < on.length; j++) if (!on[j].paused) on[j].pause();
      on.length = MAX * 2;
    }
    on.forEach(function (v) {
      if (v.paused) v.play().catch(function () {});
    });
  }

  function go() {
    if (timer || !awake()) return;
    syncVideos();
    last = performance.now();
    timer = setInterval(tick, 1000 / FPS);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    syncVideos();
  }
  function poke() {
    lastInput = Date.now();
    go();
  }
  ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function (t) {
    window.addEventListener(t, poke, { passive: true, capture: true });
  });
  window.addEventListener('focus', poke);
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', function () {
    document.visibilityState === 'visible' ? poke() : stop();
  });

  function start() {
    addFilters();
    go();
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
