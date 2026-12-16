// Lava lamp backgrounds. Anything that used a gradient (class "g-<name>": project covers,
// work cards, lessons, profile banners…) gets slow-moving blobs in that palette instead.
// The colours come from CSS variables on the g-<name> class, so changing the class (e.g.
// picking another colour in project settings) recolours the lava at once.
//
// Drawn by the graphics chip. A small shader program draws the five blobs, their gradients, and
// the gooey bridges where they meet, straight onto each card. It's sharp at any size and the
// processor does next to nothing: no filters, no repainting the page. Only one graphics context
// is used, however many cards there are; each card gets a copy of its frame.
// It still saves where it can: only cards on screen move (the biggest few), at 30 frames a second,
// and everything rests while the window is in the background, hidden, or untouched for a minute.
// A card that rests keeps its last frame.
//
// Browsers without WebGL fall back to the CSS version (blobs + an SVG "goo" filter), moved by the
// same clock at 12 frames a second.
(function () {
  var NAMES = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'crimson', 'lagoon'];
  var RE = new RegExp('(^|\\s)g-(' + NAMES.join('|') + ')(\\s|$)');
  var MIN = 40; // smaller things (swatches, dots) keep the still version
  var MAX = 8; // at most this many covers move at once (the biggest on screen); the rest hold still
  var IDLE = 60000; // ms without input before the lava rests
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  var seen = typeof WeakSet === 'function' ? new WeakSet() : null; // hosts currently on screen
  var io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              if (seen) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
              e.target.classList.toggle('lava-on', e.isIntersecting);
              if (e.isIntersecting && gpu) drawHost(e.target); // show a frame straight away, even at rest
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
      if (gpu) drawHost(el); // recolour now, even if the lava is resting
      return;
    }
    var layer = document.createElement('span');
    layer.className = 'lava';
    layer.setAttribute('aria-hidden', 'true');
    // A different starting point for each element, so neighbouring cards don't move in step.
    var offset = Math.round(Math.random() * 30);
    if (gpu) {
      layer.innerHTML = '<canvas class="lava-gl"></canvas>';
      layer.__t = offset;
    } else {
      // Outer span clips to the card; the inner one holds the filter. Safari doesn't clip a
      // filtered element by its parent's rounded overflow, so the two jobs are kept apart.
      layer.innerHTML = '<span class="lava-goo"><i></i><i></i><i></i><i></i><i></i></span>';
      layer.style.setProperty('--lava-t', -offset + 's');
    }
    el.insertBefore(layer, el.firstChild);
    var w = el.offsetWidth || 300;
    if (!gpu) layer.firstChild.setAttribute('data-size', w < 160 ? 's' : w > 640 ? 'l' : 'm');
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

  // ======================================================================= GPU
  // The same five blobs as the CSS version (base.css): size and place as a share of the lava area,
  // how long each rise and wobble takes, and where each rises to (as a share of its own size).
  //            width left  top   rise wob  x1    y1    x2    y2
  var BLOBS = [
    [0.46, 0.06, 0.08, 26, 9, 0.08, 0.55, 0.22, -0.1],
    [0.38, 0.52, 0.46, 21, 7, -0.3, -0.6, -0.08, 0.2],
    [0.54, 0.3, 0.7, 30, 11, 0.12, -0.48, -0.24, -0.18],
    [0.2, 0.18, 0.62, 17, 6, 0.7, -1.2, 0.3, -0.4],
    [0.12, 0.64, 0.14, 15, 5, -0.9, 1.6, -0.4, 0.6],
  ];
  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FRAG = [
    '#extension GL_OES_standard_derivatives : enable',
    'precision highp float;',
    'uniform vec2 uRes;uniform vec3 uBg,uC1,uC2,uC3;uniform float uSigma;',
    'uniform vec4 uBox[5];', // blob centre (px), half size (px) for each blob
    'uniform vec4 uMove[5];', // scale x, scale y, wobble phase, wobble amount
    'vec3 grad(vec2 b){float t=length(b-vec2(.45,.42))/.8;',
    '  vec3 c=mix(uC1,uC2,smoothstep(.26,.6,t));return mix(c,uC3,smoothstep(.6,.86,t));}',
    'void main(){',
    '  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);',
    '  float keep=1.;vec3 acc=vec3(0.);float wsum=0.;vec3 col=vec3(0.);float d[5];vec3 bc[5];',
    '  for(int i=0;i<5;i++){',
    '    vec2 q=(px-uBox[i].xy)/(uBox[i].zw*uMove[i].xy);',
    '    float th=atan(q.y,q.x);',
    // the outline keeps changing, like the CSS border-radius wobble, so it reads as liquid
    '    float r=1.+uMove[i].w*(.6*sin(2.*th+uMove[i].z)+.4*sin(3.*th-1.7*uMove[i].z));',
    '    float di=length(q)/r;d[i]=di;',
    // a soft halo around each blob, as if blurred, so nearby blobs flow into each other
    // a blurred edge: half covered right at the edge, fading over the blur width either side
    '    float x=(di-1.)*uBox[i].z*min(uMove[i].x,uMove[i].y)/uSigma;',
    '    float g=1./(1.+exp(1.702*x));',
    '    keep*=1.-g;bc[i]=grad(q/max(length(q)/r,1.)*.5+.5);acc+=bc[i]*g;wsum+=g;',
    '  }',
    '  float F=1.-keep;', // how much of the lava covers this pixel, blurred
    '  col=acc/max(wsum,1e-4);', // the bridges between blobs take their blurred colours
    '  for(int i=0;i<5;i++){float e=fwidth(d[i])*.8+1e-4;col=mix(col,bc[i],1.-smoothstep(1.-e,1.+e,d[i]));}',
    '  float fw=fwidth(F)*.8+.002;',
    '  float a=smoothstep(.47-fw,.47+fw,F);', // cut the blur back to a sharp edge: the goo
    '  gl_FragColor=vec4(mix(uBg,col,a),1.);',
    '}',
  ].join('\n');

  var gpu = null; // { gl, canvas, prog, loc }
  function initGL() {
    try {
      var c = document.createElement('canvas');
      var opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' };
      var gl = c.getContext('webgl', opts) || c.getContext('experimental-webgl', opts);
      if (!gl || !gl.getExtension('OES_standard_derivatives')) return null;
      function sh(type, src) {
        var s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      }
      var prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      var buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var p = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(p);
      gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
      var loc = {};
      ['uRes', 'uBg', 'uC1', 'uC2', 'uC3', 'uSigma', 'uBox', 'uMove'].forEach(function (n) {
        loc[n] = gl.getUniformLocation(prog, n);
      });
      c.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        gpu = null;
      });
      c.addEventListener('webglcontextrestored', function () {
        gpu = initGL();
      });
      return { gl: gl, canvas: c, loc: loc };
    } catch (e) {
      return null;
    }
  }

  // "#120e6a" / "rgb(18, 14, 106)" → [r, g, b] in 0..1
  var colours = {};
  var probe = null;
  function rgb(s) {
    s = (s || '').trim();
    if (colours[s]) return colours[s];
    if (!probe) probe = document.createElement('canvas').getContext('2d');
    probe.fillStyle = '#000';
    probe.fillStyle = s;
    var v = probe.fillStyle;
    var out;
    if (v[0] === '#') out = [parseInt(v.substr(1, 2), 16) / 255, parseInt(v.substr(3, 2), 16) / 255, parseInt(v.substr(5, 2), 16) / 255];
    else {
      var m = v.match(/[\d.]+/g) || [0, 0, 0];
      out = [m[0] / 255, m[1] / 255, m[2] / 255];
    }
    colours[s] = out;
    return out;
  }

  // CSS's ease-in-out, close enough
  function ease(p) {
    return p * p * (3 - 2 * p);
  }
  // an "alternate" animation: forwards, then backwards
  function swing(t, dur) {
    var c = Math.floor(t / dur);
    var p = t / dur - c;
    return c % 2 ? 1 - p : p;
  }
  // wide banners use smaller blobs, as in their CSS
  function blobScale(host, w, h) {
    if (host.matches('.lp-hero')) return w < 760 ? 1.5 : 0.74;
    if (host.matches('.lp-spring-art')) return 0.66;
    if (host.matches('.spring-hero, .xp-banner')) return 0.54;
    return 1;
  }

  var clock = 0; // seconds of lava time so far; only moves while someone is looking
  var box = new Float32Array(20);
  var move = new Float32Array(20);
  function drawHost(host) {
    if (!gpu) return;
    var layer = host.firstElementChild;
    var cv = layer && layer.firstElementChild;
    if (!cv || cv.tagName !== 'CANVAS') return;
    var w = host.clientWidth;
    var h = host.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = Math.round(w * dpr);
    var H = Math.round(h * dpr);
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    var gl = gpu.gl;
    var c = gpu.canvas;
    if (c.width < W || c.height < H) {
      c.width = Math.max(c.width, W);
      c.height = Math.max(c.height, H);
    }
    var cs = getComputedStyle(host);
    var L = gpu.loc;
    gl.viewport(0, 0, W, H);
    gl.uniform2f(L.uRes, W, H);
    gl.uniform3fv(L.uBg, rgb(cs.getPropertyValue('--l-bg')));
    gl.uniform3fv(L.uC1, rgb(cs.getPropertyValue('--l1')));
    gl.uniform3fv(L.uC2, rgb(cs.getPropertyValue('--l2')));
    gl.uniform3fv(L.uC3, rgb(cs.getPropertyValue('--l3')));
    // the blur, in pixels, that the CSS version used for cards of this width
    gl.uniform1f(L.uSigma, (w < 160 ? 5 : w > 640 ? 18 : 11) * dpr);
    // the lava area is a little bigger than the card, so blobs leaving the edge don't get a soft rim
    var gw = W * 1.24;
    var gh = H * 1.24;
    var ox = -W * 0.12;
    var oy = -H * 0.12;
    var k = blobScale(host, w, h);
    var t = (still && still.matches ? 0 : clock) + (layer.__t || 0);
    for (var i = 0; i < 5; i++) {
      var b = BLOBS[i];
      var s = b[0] * gw * k;
      var p = swing(t, b[3]);
      // keyframes: rest → (x1, y1, wider) at 45% → (x2, y2, taller) at 100%
      var tx, ty, sx, sy;
      if (p < 0.45) {
        var e = ease(p / 0.45);
        tx = b[5] * e;
        ty = b[6] * e;
        sx = 1 + 0.12 * e;
        sy = 1 - 0.08 * e;
      } else {
        var f = ease((p - 0.45) / 0.55);
        tx = b[5] + (b[7] - b[5]) * f;
        ty = b[6] + (b[8] - b[6]) * f;
        sx = 1.12 - 0.2 * f;
        sy = 0.92 + 0.18 * f;
      }
      box[i * 4] = ox + b[1] * gw + s / 2 + tx * s;
      box[i * 4 + 1] = oy + b[2] * gh + s / 2 + ty * s;
      box[i * 4 + 2] = s / 2;
      box[i * 4 + 3] = s / 2;
      move[i * 4] = sx;
      move[i * 4 + 1] = sy;
      move[i * 4 + 2] = swing(t, b[4]) * 6.283;
      move[i * 4 + 3] = 0.07;
    }
    gl.uniform4fv(L.uBox, box);
    gl.uniform4fv(L.uMove, move);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    var ctx = cv.__ctx || (cv.__ctx = cv.getContext('2d', { alpha: false }));
    // the GL picture starts at the bottom-left of its (possibly bigger) canvas
    ctx.drawImage(c, 0, c.height - H, W, H, 0, 0, W, H);
  }

  // ======================================================================= the clock
  var lastInput = Date.now();
  var raf = 0;
  var timer = null;
  var last = 0;
  function awake() {
    return document.visibilityState === 'visible' && document.hasFocus() && Date.now() - lastInput < IDLE && !(still && still.matches);
  }
  function moving() {
    var hosts = Array.prototype.slice.call(document.querySelectorAll('.lava-host.lava-on'));
    if (hosts.length > MAX) {
      hosts.sort(function (a, b) {
        return b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight;
      });
      hosts.length = MAX;
    }
    return hosts;
  }
  var GPU_FPS = 30;
  function frame(now) {
    raf = 0;
    if (!awake()) return;
    if (now - last >= 1000 / GPU_FPS - 2) {
      clock += Math.min(now - last, 250) / 1000;
      last = now;
      if (gpu) moving().forEach(drawHost);
    }
    raf = requestAnimationFrame(frame);
  }

  // the CSS fallback: step the blob animations a few times a second
  var CSS_FPS = 12;
  var anims = typeof WeakMap === 'function' ? new WeakMap() : null;
  function cssTick() {
    var now = performance.now();
    if (!awake()) return stop();
    clock += Math.min(now - last, 250) / 1000;
    last = now;
    moving().forEach(function (host) {
      var a = anims && anims.get(host);
      if (!a || !a.length || a[0].playState === 'idle') {
        var layer = host.firstElementChild;
        a = layer && layer.getAnimations ? layer.getAnimations({ subtree: true }) : [];
        if (anims) anims.set(host, a);
      }
      for (var j = 0; j < a.length; j++) a[j].currentTime = clock * 1000;
    });
  }

  function go() {
    if (!awake()) return;
    if (gpu) {
      if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    } else if (!timer) {
      last = performance.now();
      timer = setInterval(cssTick, 1000 / CSS_FPS);
    }
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    clearInterval(timer);
    timer = null;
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
  window.addEventListener('resize', function () {
    if (gpu) moving().forEach(drawHost);
  });
  document.addEventListener('visibilitychange', function () {
    document.visibilityState === 'visible' ? poke() : stop();
  });

  // "Gooey" filters for the CSS fallback: blur the blobs, then cut the blur back to a sharp edge.
  // The fallback draws the lava at half size (base.css), so the blurs are halved too.
  function addFilters() {
    if (document.getElementById('lava-goo-m')) return;
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.position = 'absolute';
    svg.innerHTML = [['s', 2.5, 14, -6], ['m', 5.5, 22, -10], ['l', 9, 26, -12]]
      .map(function (f) {
        return '<filter id="lava-goo-' + f[0] + '" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">' +
          '<feGaussianBlur in="SourceGraphic" stdDeviation="' + f[1] + '" result="b"/>' +
          '<feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ' + f[2] + ' ' + f[3] + '" result="g"/>' +
          '<feComposite in="SourceGraphic" in2="g" operator="atop"/></filter>';
      })
      .join('');
    document.body.appendChild(svg);
  }

  function start() {
    gpu = initGL();
    if (!gpu) addFilters();
    scan(document.body);
    go();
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
