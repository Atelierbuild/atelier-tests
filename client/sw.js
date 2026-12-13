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

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll([OFFLINE, '/assets/app/icon-192.png', '/assets/app/badge-96.png']))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('atelier-') && k !== ASSETS && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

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

  // Pages: always the latest from the server; the offline page if there's no connection.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(OFFLINE)) || new Response('You’re offline.', { headers: { 'Content-Type': 'text/plain' } }))
    );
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
