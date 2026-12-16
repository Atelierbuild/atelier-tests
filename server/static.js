// Fast page loads for the front end.
//
// 1. Every script, stylesheet and image is served under a versioned path (/v/<version>/...)
//    that browsers may keep forever: a new deploy changes the version, so nothing stale is
//    ever used and nothing unchanged is ever re-checked.
// 2. Each page lists every script it will need up front (<link rel="modulepreload">), so the
//    browser fetches them all at once instead of discovering them one import at a time.
// 3. In browsers that support it, hovering a link starts loading that page early.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Pages safe to fully prepare in the background (they only read data). Every other page is
// only fetched early, never run, so nothing gets marked as read or counted as a view by a hover.
const PRERENDER = ['/', '/index.html', '/projects.html', '/gallery.html', '/discover.html', '/help.html', '/pricing.html'];
// Installable app: every page links the manifest and the home-screen icon, and tells iPhones
// to open it full screen when it's added to the Home Screen.
const APP_TAGS = [
  '<link rel="manifest" href="/manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="/assets/app/apple-touch-icon.png?v=spring3">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="Atelier">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  // Register the service worker from every page, signed in or not, once the page has loaded.
  "<script>if('serviceWorker' in navigator)addEventListener('load',function(){navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(function(){})})</script>",
].join('\n    ');
// The loading screen: the first app page of each visit (opening the app, the Mac app or the home
// screen app) starts hidden behind the living logo; layout.js shows the page once it's ready.
// If anything goes wrong the page shows itself after a few seconds anyway.
const BOOT_TAGS = [
  '<style>html.booting body>*:not(.boot-splash){visibility:hidden!important}.boot-splash{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;align-content:center;gap:18px;background:var(--bg,#0b0b0d);transition:opacity .45s ease}.boot-splash.out{opacity:0;pointer-events:none}.boot-splash b{font:800 22px/1 Nunito,Inter,sans-serif;letter-spacing:-.02em;color:var(--ink,#f4f4f5)}</style>',
  "<script>try{if(!sessionStorage.getItem('atl-booted')){document.documentElement.classList.add('booting');setTimeout(function(){document.documentElement.classList.remove('booting')},6000)}}catch(e){}</script>",
].join('\n    ');
const NO_BOOT = new Set(['landing.html', 'login.html', 'dossier.html', 'new-project.html', '_logo-lab.html', 'offline.html', '404.html', 'pricing.html', 'public.html', 'invite.html', 'help.html']);
const SPECULATION = JSON.stringify({
  prerender: [{ where: { or: PRERENDER.map((p) => ({ href_matches: p })) }, eagerness: 'moderate' }],
  prefetch: [{ where: { and: [{ href_matches: '/*.html' }, { not: { href_matches: '/login.html' } }] }, eagerness: 'moderate' }],
});

function createStatic(CLIENT_DIR) {
  const files = walk(CLIENT_DIR).filter((f) => !f.endsWith('.html'));
  const hash = crypto.createHash('sha1');
  for (const f of files.sort()) hash.update(f).update(fs.readFileSync(f));
  const VERSION = hash.digest('hex').slice(0, 10);
  const prefix = `/v/${VERSION}`;

  // Static import graph of the browser modules.
  const IMPORT_RE = /(?:^|[;\s])(?:import|export)\s+(?:[^'";]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g;
  const deps = new Map();
  function depsOf(abs) {
    if (deps.has(abs)) return deps.get(abs);
    const list = [];
    deps.set(abs, list);
    let src = '';
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch {
      return list;
    }
    for (const m of src.matchAll(IMPORT_RE)) list.push(path.resolve(path.dirname(abs), m[1]));
    return list;
  }
  function closure(entry) {
    const seen = new Set();
    const stack = [entry];
    while (stack.length) {
      const f = stack.pop();
      for (const d of depsOf(f)) if (!seen.has(d) && d !== entry) seen.add(d), stack.push(d);
    }
    return [...seen];
  }
  const toUrl = (abs) => prefix + '/' + path.relative(CLIENT_DIR, abs).split(path.sep).join('/');

  const pages = new Map();
  function page(file) {
    if (pages.has(file)) return pages.get(file);
    let html = fs.readFileSync(file, 'utf8');
    html = html.replace(/(\s(?:src|href)=")\/(js|css|assets)\//g, `$1${prefix}/$2/`);
    const preloads = [];
    for (const m of html.matchAll(/<script type="module" src="([^"]+)"/g)) {
      const entry = path.join(CLIENT_DIR, m[1].slice(prefix.length));
      for (const d of closure(entry)) preloads.push(`<link rel="modulepreload" href="${toUrl(d)}">`);
    }
    const extra = [...new Set(preloads)].join('\n    ') + `\n    <script type="speculationrules">${SPECULATION}</script>` + `\n    ${APP_TAGS}` + (NO_BOOT.has(path.basename(file)) ? '' : `\n    ${BOOT_TAGS}`);
    html = html.replace('</head>', `    ${extra}\n  </head>`);
    pages.set(file, html);
    return html;
  }

  function sendPage(res, file, status = 200) {
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(page(file));
  }

  const router = express.Router();
  // The service worker must live at the root and change with every deploy.
  const swSource = fs.readFileSync(path.join(CLIENT_DIR, 'sw.js'), 'utf8').replace('__ATELIER_VERSION__', VERSION);
  router.get('/sw.js', (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(swSource);
  });
  router.get('/manifest.webmanifest', (req, res, next) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(CLIENT_DIR, 'manifest.webmanifest'), (err) => err && next(err));
  });
  // Versioned files: whatever version is asked for, the current file is served.
  router.use(
    '/v/:version',
    express.static(CLIENT_DIR, { index: false, maxAge: '365d', immutable: true, fallthrough: false })
  );
  // Pages (with or without .html)
  router.get(/^\/[\w-]+(\.html)?$/, (req, res, next) => {
    const name = req.path.endsWith('.html') ? req.path.slice(1) : req.path.slice(1) + '.html';
    const file = path.join(CLIENT_DIR, name);
    if (!fs.existsSync(file)) return next();
    sendPage(res, file);
  });
  // Unversioned asset paths still work (old links, emails, the service's own files).
  router.use(
    express.static(CLIENT_DIR, {
      index: false,
      setHeaders: (res, file) => {
        if (/\/assets\/fonts\//.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        else res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );

  return { router, sendPage, VERSION };
}

module.exports = { createStatic };
