// Dossiers that work without a connection.
//
// - Opening a dossier keeps a copy of it (and all its pages) on this device.
// - With no connection, the dossier opens from that copy and edits are saved on the device.
// - When the connection comes back, edits are sent up. If someone changed the same page
//   meanwhile, nothing is overwritten: the offline edits become a new page, "<name> (offline copy)".
//
// Everything lives in IndexedDB ("atelier-offline"), under the signed-in person's id,
// and is cleared when they sign out.
import { api } from './api.js';

const DB = 'atelier-offline';
const STORE = 'kv';
let dbp = null;
function open() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('no storage'));
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let out;
    Promise.resolve(fn(store)).then((v) => (out = v));
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req = (r) => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));
export const idbGet = (k) => tx('readonly', (s) => req(s.get(k))).catch(() => undefined);
export const idbSet = (k, v) => tx('readwrite', (s) => req(s.put(v, k))).catch(() => {});
export const idbDel = (k) => tx('readwrite', (s) => req(s.delete(k))).catch(() => {});
const idbKeys = () => tx('readonly', (s) => req(s.getAllKeys())).catch(() => []);
export async function clearOffline() {
  await tx('readwrite', (s) => req(s.clear())).catch(() => {});
}

let uid = null;
const key = (k) => `u${uid}:${k}`;
export function setOfflineUser(id) {
  uid = id;
  idbSet('lastUser', id);
}

export const isOffline = (e) => (e && e.status === 0) || !navigator.onLine;

/** GET that falls back to the copy on this device when there's no connection. */
export async function cachedGet(url, k = url) {
  try {
    const data = await api.get(url);
    if (uid != null || k === '/auth/me') idbSet(k === '/auth/me' ? 'me' : key(k), data);
    return data;
  } catch (e) {
    if (!isOffline(e)) throw e;
    const saved = await idbGet(k === '/auth/me' ? 'me' : key(k));
    if (saved) return { ...saved, fromDevice: true };
    throw e;
  }
}

// ---------- Pages ----------
const pageKey = (id) => key(`page:${id}`);
const pendingKey = (id) => key(`pending:${id}`);

/** A page, from the server when we can (keeping a copy), otherwise from this device. Unsent edits win. */
export async function loadPage(pageId) {
  const pending = await idbGet(pendingKey(pageId));
  try {
    if (pending && navigator.onLine) await syncPage(pageId);
    const { page } = await api.get(`/dossier/pages/${pageId}`);
    await idbSet(pageKey(pageId), page);
    const still = await idbGet(pendingKey(pageId));
    return still ? { ...page, data: still.data, pending: true } : page;
  } catch (e) {
    if (!isOffline(e)) throw e;
    const page = await idbGet(pageKey(pageId));
    if (!page) throw Object.assign(new Error('This page isn’t saved on this device yet. Open it once while online to use it offline.'), { status: 0 });
    return { ...page, data: pending ? pending.data : page.data, fromDevice: true, pending: !!pending };
  }
}

/** Keep every page of a dossier on this device (quietly, in the background). */
export async function keepDossier(taskId, dossier, extra) {
  await idbSet(key(`dossier:${taskId}`), dossier);
  if (extra) await idbSet(key(`dossier-extra:${taskId}`), extra);
  const recent = ((await idbGet(key('recent'))) || []).filter((r) => r.taskId !== taskId);
  recent.unshift({ taskId, title: dossier.task.title, project: extra?.projectName || '', color: extra?.projectColor || '', at: Date.now() });
  await idbSet(key('recent'), recent.slice(0, 20));
  for (const p of dossier.pages || []) {
    if (await idbGet(pendingKey(p.id))) continue;
    try {
      const { page } = await api.get(`/dossier/pages/${p.id}`);
      await idbSet(pageKey(p.id), page);
    } catch {
      break;
    }
  }
}
export const savedDossier = (taskId) => idbGet(key(`dossier:${taskId}`));
export const savedExtra = (taskId) => idbGet(key(`dossier-extra:${taskId}`));

/**
 * Save a page. Online: straight to the server (as before). Offline: kept on this device and sent
 * up later. Returns { offline: true } when it was only saved on the device.
 */
export async function savePage(pageId, taskId, data) {
  const page = await idbGet(pageKey(pageId));
  const existing = await idbGet(pendingKey(pageId));
  try {
    if (existing) {
      // Unsent offline edits exist: these new edits build on them, so sync with the conflict check.
      await idbSet(pendingKey(pageId), { ...existing, data, savedAt: Date.now() });
      const r = await syncPage(pageId);
      return r.offline ? r : { ok: true, updated_at: r.updated_at };
    }
    const r = await api.put(`/dossier/pages/${pageId}`, { data });
    if (page) await idbSet(pageKey(pageId), { ...page, data, updated_at: r.updated_at });
    return r;
  } catch (e) {
    if (!isOffline(e)) throw e;
    await idbSet(pendingKey(pageId), {
      pageId,
      taskId,
      data,
      base: existing ? existing.base : page ? page.updated_at : undefined,
      name: page ? page.name : 'Page',
      savedAt: Date.now(),
    });
    return { offline: true };
  }
}

const listeners = new Set();
export const onSynced = (fn) => listeners.add(fn);

/** Send one page's offline edits. Returns { offline } if still no connection. */
export async function syncPage(pageId) {
  const p = await idbGet(pendingKey(pageId));
  if (!p) return { ok: true };
  try {
    const r = await api.put(`/dossier/pages/${pageId}`, p.base ? { data: p.data, base: p.base } : { data: p.data });
    // Only clear if nothing newer was saved while this was in flight.
    const now = await idbGet(pendingKey(pageId));
    if (now && now.savedAt === p.savedAt) await idbDel(pendingKey(pageId));
    const page = await idbGet(pageKey(pageId));
    if (page) await idbSet(pageKey(pageId), { ...page, data: p.data, updated_at: r.updated_at });
    listeners.forEach((fn) => fn({ pageId, kind: 'synced' }));
    return { ok: true, updated_at: r.updated_at };
  } catch (e) {
    if (isOffline(e)) return { offline: true };
    if (e.status === 409) {
      // Someone else changed this page: keep their version, and save ours alongside it.
      const { page_id } = await api.post(`/tasks/${p.taskId}/dossier/pages`, { name: `${p.name} (offline copy)`.slice(0, 60), data: p.data });
      await idbDel(pendingKey(pageId));
      listeners.forEach((fn) => fn({ pageId, kind: 'copied', newPageId: page_id, taskId: p.taskId, name: p.name }));
      return { ok: true, copied: page_id };
    }
    if (e.status === 404 || e.status === 403) {
      await idbDel(pendingKey(pageId)); // the page or your access is gone; nothing to send it to
      return { ok: false };
    }
    throw e;
  }
}

/** Send all offline edits (when the connection comes back, or when Atelier opens). */
// One sync at a time; asking again while one runs waits for that one.
let running = null;
export function syncAll() {
  if (running) return running;
  if (uid == null || !navigator.onLine) return Promise.resolve(0);
  running = (async () => {
    let n = 0;
    const keys = (await idbKeys()).filter((k) => String(k).startsWith(key('pending:')));
    for (const k of keys) {
      const id = Number(String(k).split(':').pop());
      const r = await syncPage(id).catch(() => ({}));
      if (r.ok) n++;
      if (r.offline) break;
    }
    return n;
  })().finally(() => (running = null));
  return running;
}
export async function pendingCount() {
  if (uid == null) return 0;
  return (await idbKeys()).filter((k) => String(k).startsWith(key('pending:'))).length;
}
window.addEventListener('online', () => syncAll());
