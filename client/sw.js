// Atelier's service worker.
//
// - Keeps the app's scripts, styles and icons on the phone, so Atelier opens fast.
//   (They live under /v/<version>/, which never changes for a given deploy.)
// - Shows a friendly page when there's no connection.
// - Shows push notifications for messages and calls, and opens the right chat when tapped.
//
// The server fills in the version below on every deploy, which retires the old cache.
const VERSION = '__ATELIER_VERSION__';
const ASSETS = `atelier-assets-${VERSION}`;
const SHELL = `atelier-shell-${VERSION}`;
const OFFLINE = '/offline.html';
const UPLOADS = 'atelier-uploads'; // pictures on boards; kept across deploys, trimmed to the newest
const MAX_UPLOADS = 300;
// Screens that work offline. Each is kept along with every file it needs.
const OFFLINE_SCREENS = ['/dossier.html'];

// Keep a screen and everything it loads (scripts, styles, fonts) for offline use.
async function keepScreen(path, html) {
  const shell = await caches.open(SHELL);
  const assets = await caches.open(ASSETS);
  if (!html) {
    const res = await fetch(path, { credentials: 'same-origin' });
    if (!res.ok) return;
    html = await res.clone().text();
    await shell.put(path, res);
  }
  const urls = new Set([...html.matchAll(/(?:href|src)="(\/v\/[^"]+)"/g)].map((m) => m[1]));
  // Styles pull in fonts and pictures of their own.
  for (const u of [...urls]) {
    if (!u.endsWith('.css')) continue;
    try {
      const css = await (await fetch(u)).text();
      for (const m of css.matchAll(/url\(["']?(\/v\/[^"')]+)["']?\)/g)) urls.add(m[1]);
    } catch {}
  }
  await Promise.all(
    [...urls].map(async (u) => {
      if (await assets.match(u)) return;
      try {
        const r = await fetch(u);
        if (r.ok) await assets.put(u, r);
      } catch {}
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(['/assets/app/icon-192.png', '/assets/app/badge-96.png']))
      .then(() => Promise.all([OFFLINE, ...OFFLINE_SCREENS].map((p) => keepScreen(p).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('atelier-') && k !== ASSETS && k !== SHELL && k !== UPLOADS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Uploaded pictures never change (random names): keep them so boards show them offline.
  if (url.pathname.startsWith('/uploads/') && /\.(png|jpe?g|webp|gif|avif)$/i.test(url.pathname)) {
    event.respondWith(
      caches.open(UPLOADS).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) {
          await cache.put(req, res.clone());
          const keys = await cache.keys();
          for (const k of keys.slice(0, Math.max(0, keys.length - MAX_UPLOADS))) await cache.delete(k);
        }
        return res;
      })
    );
    return;
  }
  if (url.pathname.startsWith('/uploads/')) return;

  // Versioned files never change: answer from the phone when we have them.
  if (url.pathname.startsWith('/v/')) {
    event.respondWith(
      caches.open(ASSETS).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Pages: always the latest from the server. With no connection, screens that work offline
  // (the dossier) open from the copy on this device; anything else shows the offline page.
  if (req.mode === 'navigate') {
    const screen = OFFLINE_SCREENS.find((p) => url.pathname === p);
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (screen && res.ok) {
            const copy = res.clone();
            event.waitUntil(copy.text().then((html) => caches.open(SHELL).then((c) => c.put(screen, new Response(html, { headers: res.headers })).then(() => keepScreen(screen, html)))));
          }
          return res;
        })
        .catch(async () => (screen && (await caches.match(screen, { ignoreSearch: true }))) || (await caches.match(OFFLINE)) || new Response('You’re offline.', { headers: { 'Content-Type': 'text/plain' } }))
    );
  }
  else {
    // Anything else (icons, the manifest…): the network, or what's kept on the device.
    event.respondWith(fetch(req).catch(async () => (await caches.match(req)) || Response.error()));
  }
});

// ---------- Push notifications ----------
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Atelier', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    (async () => {
      // A call that ended: take its ringing notification away.
      if (data.close) {
        const open = await self.registration.getNotifications({ tag: data.close });
        open.forEach((n) => n.close());
        if (!data.title) return;
      }
      await self.registration.showNotification(data.title || 'Atelier', {
        body: data.body || '',
        tag: data.tag,
        renotify: !!data.tag,
        icon: data.icon || '/assets/app/icon-192.png',
        badge: '/assets/app/badge-96.png',
        data: { url: data.url || '/' },
        requireInteraction: !!data.requireInteraction,
        vibrate: data.kind === 'call' ? [400, 200, 400, 200, 400] : [120],
        timestamp: Date.now(),
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // Reuse an open Atelier window if there is one.
      for (const w of wins) {
        if (new URL(w.url).origin !== self.location.origin) continue;
        try {
          await w.focus();
          if (w.url !== target && 'navigate' in w) await w.navigate(target);
          return;
        } catch {}
      }
      await self.clients.openWindow(target);
    })()
  );
});

// The browser replaced the subscription (it does this now and then): tell the server.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const { key } = await (await fetch('/api/push/key', { credentials: 'include' })).json();
        const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        await fetch('/api/push/subscribe', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON() }),
        });
      } catch {}
    })()
  );
});
