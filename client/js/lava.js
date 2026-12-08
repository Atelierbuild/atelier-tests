// Fluid "acrylic pour" backgrounds. Anything with a class "g-<name>" (project covers, work
// cards, lessons, profile banners, the landing page…) gets slowly flowing marbled paint with
// glowing cell lacing, in that palette. Colours come from CSS variables on the g-<name> class
// (--l-bg, --l1, --l2, --l3), so changing the class recolours the paint at once, and palettes
// that fade (via @property) fade in the paint too.
//
// One shared WebGL context renders every element in turn and copies the frame into that
// element's own canvas, so a page full of cards still uses a single GPU context. Only
// on-screen elements are drawn, at a reduced resolution and ~24fps; people who prefer less
// motion get a still frame. Without WebGL the still CSS gradient from base.css stays.
// (The file keeps its old name so every page's <script src="/js/lava.js"> still works.)
(function () {
  var NAMES = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'crimson', 'lagoon'];
  var RE = new RegExp('(^|\\s)g-(' + NAMES.join('|') + ')(\\s|$)');
  var MIN = 40; // smaller things (swatches, dots) keep the still gradient
  var FPS = 24;
  var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- WebGL ----------
  var VERT = 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}';
  var FRAG = [
    'precision highp float;',
    'varying vec2 v;',
    'uniform vec2 uRes;uniform float uT;uniform vec2 uSeed;uniform float uScale;',
    'uniform vec3 c0;uniform vec3 c1;uniform vec3 c2;uniform vec3 c3;',
    'float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float n(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);',
    ' return mix(mix(h(i),h(i+vec2(1.,0.)),u.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.,1.)),u.x),u.y);}',
    'float fbm(vec2 p){float s=0.,a=.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);',
    ' for(int i=0;i<5;i++){s+=a*n(p);p=m*p;a*=.5;}return s;}',
    'vec2 h2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}',
    // distance to the nearest cell wall (F2-F1): small on the walls, big inside a cell
    'float cell(vec2 p,float t){vec2 g=floor(p),f=fract(p);float d1=8.,d2=8.;',
    ' for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 o=vec2(float(i),float(j));vec2 r=h2(g+o);',
    '  r=.5+.42*sin(t+6.2831*r);vec2 d=o+r-f;float q=dot(d,d);',
    '  if(q<d1){d2=d1;d1=q;}else if(q<d2){d2=q;}}',
    ' return sqrt(d2)-sqrt(d1);}',
    'void main(){',
    ' vec2 p=(v-.5)*vec2(uRes.x/uRes.y,1.)*uScale+uSeed;',
    ' float t=uT*.045;',
    // domain warping: paint folded into itself, like a pour
    ' vec2 q=vec2(fbm(p+vec2(0.,t)),fbm(p+vec2(5.2,1.3)-t));',
    ' vec2 r=vec2(fbm(p+3.2*q+vec2(1.7,9.2)+1.3*t),fbm(p+3.2*q+vec2(8.3,2.8)-t));',
    ' float f=fbm(p+3.4*r);',
    // a broad light/dark sweep in the element's own space, so every card gets bright pours
    ' float g=n(v*1.6+uSeed*.37+t*.4);',
    ' float x=clamp((f-.36)*2.3+.45*(r.x-.5)+.75*(g-.42),0.,1.);',
    // colour ramp: near-black, base, body colours, rim, then white-hot
    ' vec3 deep=c0*.22;',
    ' vec3 col=mix(deep,c0*.8,smoothstep(.12,.34,x));',
    ' col=mix(col,c1,smoothstep(.32,.52,x));',
    ' col=mix(col,c2,smoothstep(.5,.68,x));',
    ' col=mix(col,c3,smoothstep(.66,.84,x));',
    ' col=mix(col,mix(c3,vec3(1.),.65),smoothstep(.88,1.,x));',
    // cells: patches of dark bubbles with bright lacing where the paint thins out
    ' float e=cell(p*3.+1.4*r,uT*.1);',
    ' float patchy=smoothstep(.36,.6,fbm(p*.7+q*1.5+vec2(11.,4.)));',
    ' float zone=patchy*smoothstep(.22,.4,x)*(1.-smoothstep(.62,.8,x));',
    ' float wall=1.-smoothstep(.0,.07,e);',
    ' col=mix(col,deep*1.6+c1*.08,zone*smoothstep(.08,.3,e)*.9);',
    ' col+=zone*wall*mix(c2,c3,.6)*1.15;',
    // fine combed streaks running through the bright flows
    ' float s=sin(f*48.+r.y*11.);',
    ' col+=smoothstep(.5,.92,x)*(1.-zone)*s*.07;',
    ' gl_FragColor=vec4(col,1.);',
    '}',
  ].join('\n');

  var gl = null, prog = null, glCanvas = null, U = {};
  function initGL() {
    if (gl !== null) return !!gl;
    gl = false;
    try {
      glCanvas = document.createElement('canvas');
      var ctx = glCanvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
      if (!ctx) return false;
      var sh = function (type, src) {
        var s = ctx.createShader(type);
        ctx.shaderSource(s, src);
        ctx.compileShader(s);
        if (!ctx.getShaderParameter(s, ctx.COMPILE_STATUS)) throw new Error(ctx.getShaderInfoLog(s));
        return s;
      };
      prog = ctx.createProgram();
      ctx.attachShader(prog, sh(ctx.VERTEX_SHADER, VERT));
      ctx.attachShader(prog, sh(ctx.FRAGMENT_SHADER, FRAG));
      ctx.linkProgram(prog);
      if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) throw new Error(ctx.getProgramInfoLog(prog));
      ctx.useProgram(prog);
      var buf = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
      ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), ctx.STATIC_DRAW);
      var loc = ctx.getAttribLocation(prog, 'a');
      ctx.enableVertexAttribArray(loc);
      ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);
      ['uRes', 'uT', 'uSeed', 'uScale', 'c0', 'c1', 'c2', 'c3'].forEach(function (k) {
        U[k] = ctx.getUniformLocation(prog, k);
      });
      glCanvas.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        gl = false;
      });
      gl = ctx;
    } catch (err) {
      if (window.console) console.warn('[fluid] falling back to still gradients:', err.message || err);
      gl = false;
    }
    return !!gl;
  }

  // ---------- Colours ----------
  var colCache = {};
  function parseColor(s) {
    s = (s || '').trim();
    if (colCache[s]) return colCache[s];
    var out = [0, 0, 0];
    var m;
    if (s[0] === '#') {
      var x = s.slice(1);
      if (x.length === 3) x = x[0] + x[0] + x[1] + x[1] + x[2] + x[2];
      out = [parseInt(x.slice(0, 2), 16) / 255, parseInt(x.slice(2, 4), 16) / 255, parseInt(x.slice(4, 6), 16) / 255];
    } else if ((m = s.match(/rgba?\(([^)]+)\)/))) {
      var p = m[1].split(/[\s,\/]+/).filter(Boolean);
      out = [parseFloat(p[0]) / 255, parseFloat(p[1]) / 255, parseFloat(p[2]) / 255];
    }
    colCache[s] = out;
    return out;
  }
  function colors(el) {
    var cs = getComputedStyle(el);
    return [
      parseColor(cs.getPropertyValue('--l-bg')),
      parseColor(cs.getPropertyValue('--l1')),
      parseColor(cs.getPropertyValue('--l2')),
      parseColor(cs.getPropertyValue('--l3')),
    ];
  }

  // ---------- Hosts ----------
  var hosts = new Set(); // on screen
  var dirty = new Set(); // need a redraw even when still (resize, recolour)
  var io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (e) {
              e.target.classList.toggle('lava-on', e.isIntersecting);
              if (e.isIntersecting) {
                hosts.add(e.target);
                dirty.add(e.target);
              } else hosts.delete(e.target);
            });
            kick();
          },
          { rootMargin: '80px' }
        )
      : null;
  var ro =
    'ResizeObserver' in window
      ? new ResizeObserver(function (entries) {
          entries.forEach(function (e) {
            dirty.add(e.target);
          });
          kick();
        })
      : null;

  function wants(el) {
    if (!el.classList || !RE.test(el.className)) return false;
    if (el.classList.contains('has-img') || el.hasAttribute('data-no-lava')) return false;
    var bg = el.style && el.style.backgroundImage;
    if (bg && bg.indexOf('url(') !== -1) return false;
    var w = el.offsetWidth;
    return !(w && w < MIN);
  }

  function detach(el, layer) {
    layer.remove();
    el.classList.remove('lava-host', 'lava-on');
    hosts.delete(el);
    if (io) io.unobserve(el);
    if (ro) ro.unobserve(el);
  }

  function attach(el) {
    var has = el.firstElementChild && el.firstElementChild.classList.contains('lava') ? el.firstElementChild : null;
    if (!wants(el) || !initGL()) {
      if (has) detach(el, has);
      return;
    }
    if (has) {
      // Something rewrote the class list (e.g. a new colour was picked): put our classes back.
      if (!el.classList.contains('lava-host')) el.classList.add('lava-host');
      if (hosts.has(el) && !el.classList.contains('lava-on')) el.classList.add('lava-on');
      dirty.add(el);
      kick();
      return;
    }
    var layer = document.createElement('span');
    layer.className = 'lava';
    layer.setAttribute('aria-hidden', 'true');
    var c = document.createElement('canvas');
    layer.appendChild(c);
    el.insertBefore(layer, el.firstChild);
    // each element gets its own patch of paint and its own moment in the flow
    el._fluid = { canvas: c, ctx: c.getContext('2d', { alpha: false }), seed: [Math.random() * 40, Math.random() * 40], t0: Math.random() * 200 };
    el.classList.add('lava-host');
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    if (io) io.observe(el);
    else {
      hosts.add(el);
      el.classList.add('lava-on');
    }
    if (ro) ro.observe(el);
    dirty.add(el);
    kick();
  }

  // ---------- Drawing ----------
  function draw(el, time) {
    var f = el._fluid;
    if (!f || !f.ctx) return;
    var w = el.clientWidth, hgt = el.clientHeight;
    if (!w || !hgt) return;
    // reduced resolution: paint is soft anyway, and it keeps many cards cheap
    var k = Math.min(0.6, 900 / w, 900 / hgt);
    var rw = Math.max(16, Math.round(w * k)), rh = Math.max(16, Math.round(hgt * k));
    if (f.canvas.width !== rw || f.canvas.height !== rh) {
      f.canvas.width = rw;
      f.canvas.height = rh;
    }
    if (glCanvas.width < rw || glCanvas.height < rh) {
      glCanvas.width = Math.max(glCanvas.width, rw);
      glCanvas.height = Math.max(glCanvas.height, rh);
    }
    var c = colors(el);
    gl.viewport(0, 0, rw, rh);
    gl.uniform2f(U.uRes, rw, rh);
    gl.uniform1f(U.uT, f.t0 + time);
    gl.uniform2f(U.uSeed, f.seed[0], f.seed[1]);
    // about the same size of swirl on a small card and a wide banner
    gl.uniform1f(U.uScale, Math.max(1.3, Math.min(3.4, hgt / 230)));
    gl.uniform3fv(U.c0, c[0]);
    gl.uniform3fv(U.c1, c[1]);
    gl.uniform3fv(U.c2, c[2]);
    gl.uniform3fv(U.c3, c[3]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    f.ctx.drawImage(glCanvas, 0, glCanvas.height - rh, rw, rh, 0, 0, rw, rh);
  }

  var raf = 0, last = 0, start0 = performance.now();
  function frame(now) {
    raf = 0;
    if (!gl) return;
    var time = calm ? 0 : (now - start0) / 1000;
    if (!calm && now - last < 1000 / FPS - 2) {
      raf = requestAnimationFrame(frame);
      return;
    }
    last = now;
    var list = calm ? dirty : hosts;
    list.forEach(function (el) {
      if (!el.isConnected) {
        hosts.delete(el);
        return;
      }
      draw(el, time);
    });
    dirty.clear();
    if (!calm && hosts.size && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (!raf && gl) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) kick();
  });

  // Palettes that fade (the Spring header, the landing hero) need redrawing while still
  if (calm) {
    document.addEventListener('transitionrun', function (e) {
      var el = e.target;
      if (el._fluid) {
        var stop = performance.now() + 3000;
        (function step() {
          dirty.add(el);
          kick();
          if (performance.now() < stop) setTimeout(step, 100);
        })();
      }
    });
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (RE.test(root.className)) attach(root);
    var list = root.querySelectorAll('[class*="g-"]');
    for (var i = 0; i < list.length; i++) attach(list[i]);
  }

  function begin() {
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin);
  else begin();
})();
