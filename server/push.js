// Push notifications to phones and computers, even when Atelier is closed.
//
// - Each browser that turns notifications on gives us a "subscription" (where to deliver).
// - We sign each push with our own key pair (VAPID). It's made once and kept in the database,
//   or taken from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY if those are set.
// - We don't push about something you're already looking at: if an Atelier tab of yours is
//   open and on screen, the app shows it there instead.
const webpush = require('web-push');
const db = require('./db');

db.exec(`
CREATE TABLE IF NOT EXISTS app_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  last_ok_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_subscriptions(user_id);
`);
try {
  db.exec("ALTER TABLE users ADD COLUMN notify_messages INTEGER DEFAULT 1");
} catch {}
try {
  db.exec("ALTER TABLE users ADD COLUMN notify_activity INTEGER DEFAULT 1");
} catch {}

function keys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  }
  const row = db.prepare("SELECT value FROM app_kv WHERE key = 'vapid'").get();
  if (row) return JSON.parse(row.value);
  const k = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO app_kv (key, value) VALUES ('vapid', ?)").run(JSON.stringify(k));
  return k;
}
const VAPID = keys();
// Push services want a way to reach whoever runs the server.
webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:hello@atlcandela.name.ng', VAPID.publicKey, VAPID.privateKey);

// ---- Who is looking at Atelier right now (an open tab that's on screen) ----
const looking = new Map(); // uid -> Map(tab -> visible)
function setVisible(uid, tab, visible) {
  if (!tab) return;
  if (!looking.has(uid)) looking.set(uid, new Map());
  looking.get(uid).set(String(tab).slice(0, 40), !!visible);
}
function dropTab(uid, tab) {
  const m = looking.get(uid);
  if (!m) return;
  m.delete(tab);
  if (!m.size) looking.delete(uid);
}
const isLooking = (uid) => [...(looking.get(uid)?.values() || [])].some(Boolean);

function subscribe(uid, sub, device = '') {
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth || endpoint.length > 1000) return false;
  db.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device`
  ).run(uid, endpoint, p256dh, auth, String(device).slice(0, 120));
  return true;
}
function unsubscribe(uid, endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(uid, String(endpoint || ''));
}
const hasDevices = (uid) => db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?').get(uid).n;

/**
 * Send to every device of a person. Never throws; dead subscriptions are removed.
 * @param {object} payload { title, body, url, tag, kind, icon, requireInteraction, close }
 * @param {object} o { urgency: 'high'|'normal'|'low', ttl: seconds, force: send even if they're looking }
 */
async function sendTo(uid, payload, o = {}) {
  if (!o.force && isLooking(uid)) return 0;
  const subs = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(uid);
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), {
          TTL: o.ttl ?? 60 * 60 * 24,
          urgency: o.urgency || 'normal',
          topic: payload.tag ? String(payload.tag).replace(/[^\w-]/g, '').slice(0, 32) : undefined,
        });
        sent++;
        db.prepare("UPDATE push_subscriptions SET last_ok_at = datetime('now') WHERE id = ?").run(s.id);
      } catch (e) {
        // Gone or no longer valid: forget this device.
        if (e && (e.statusCode === 404 || e.statusCode === 410 || e.statusCode === 403)) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(s.id);
        } else if (process.env.NODE_ENV !== 'test') {
          console.warn('push failed', e && (e.statusCode || e.message));
        }
      }
    })
  );
  return sent;
}
const fire = (uid, payload, o) => {
  sendTo(uid, payload, o).catch(() => {});
};

// ---- What we push about ----
const preview = (m) =>
  m.kind === 'image' ? (m.body ? `📷 ${m.body}` : '📷 Photo') : m.kind === 'voice' ? '🎤 Voice message' : String(m.body || '').replace(/\s+/g, ' ').slice(0, 160);

function onMessage(conversationId, message) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversationId);
  if (!c) return;
  const from = db.prepare('SELECT id, name, avatar_url FROM users WHERE id = ?').get(message.user_id);
  const members = db
    .prepare('SELECT u.id, u.notify_messages FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? AND m.user_id != ?')
    .all(c.id, message.user_id);
  const project = c.project_id ? db.prepare('SELECT name FROM projects WHERE id = ?').get(c.project_id) : null;
  for (const m of members) {
    if (m.notify_messages === 0) continue;
    // Strangers' message requests wait quietly until you open Requests.
    if ((c.status === 'request' || c.status === 'declined') && c.requested_to === m.id) continue;
    const group = !!c.project_id || !!c.title;
    fire(m.id, {
      kind: 'message',
      title: group ? `${c.title || 'Chat'}${project ? ` · ${project.name}` : ''}` : from.name,
      body: group ? `${from.name.split(' ')[0]}: ${preview(message)}` : preview(message),
      tag: `conv-${c.id}`,
      url: `/conversations.html?c=${c.id}`,
      icon: from.avatar_url && from.avatar_url.startsWith('/') ? from.avatar_url : undefined,
    });
  }
}

function onCallRing(call, toIds, from) {
  for (const id of toIds) {
    fire(
      id,
      {
        kind: 'call',
        title: from.name,
        body: `Incoming ${call.video ? 'video' : 'voice'} call · tap to answer`,
        tag: `call-${call.id}`,
        url: `/conversations.html?c=${call.convId}`,
        requireInteraction: true,
        icon: from.avatar_url && from.avatar_url.startsWith('/') ? from.avatar_url : undefined,
      },
      { urgency: 'high', ttl: 40 }
    );
  }
}
// Nobody picked up: swap the ringing notification for a missed-call one.
// (Every push shows something: iPhones turn notifications off for sites that push silently.)
function onCallMissed(call, ids, from) {
  for (const id of ids) {
    fire(
      id,
      { close: `call-${call.id}`, kind: 'missed', title: `Missed ${call.video ? 'video' : 'voice'} call`, body: from.name, tag: `missed-${call.id}`, url: `/conversations.html?c=${call.convId}` },
      { urgency: 'high', ttl: 600, force: true }
    );
  }
}

// In-app notifications (invites, assignments, approvals…) also reach your phone.
function onNotify(uid, text, link) {
  const u = db.prepare('SELECT notify_activity FROM users WHERE id = ?').get(uid);
  if (!u || u.notify_activity === 0) return;
  fire(uid, { kind: 'activity', title: 'Atelier', body: String(text).slice(0, 200), url: link || '/', tag: `n-${Date.now()}` });
}

module.exports = { publicKey: VAPID.publicKey, subscribe, unsubscribe, hasDevices, sendTo, setVisible, dropTab, isLooking, onMessage, onCallRing, onCallMissed, onNotify };
