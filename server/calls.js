// Voice and video calls.
//
// The browsers talk to each other directly (WebRTC). The server only:
//   - keeps a live event stream open to each signed-in tab (/api/events) to ring people and pass
//     connection details between them,
//   - keeps track of calls in progress (in memory: a restart ends calls, which is fine),
//   - writes a call line into the chat when a call ends ("Missed voice call", "Video call · 4:12").
//
// Group chats use a mesh (everyone connects to everyone), which works well up to about 6 people.
const crypto = require('crypto');
const express = require('express');
const db = require('./db');
const { requireAuth } = require('./auth');
const { route, httpError } = require('./helpers');
const safety = require('./safety');
const push = require('./push');

const RING_MS = 40 * 1000;
const MAX_IN_CALL = 8;

// ---- Live events ----
const streams = new Map(); // uid -> Set(res)
function send(uid, type, data) {
  const set = streams.get(uid);
  if (!set) return false;
  const line = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) res.write(line);
  return true;
}
const online = (uid) => streams.has(uid);

// ---- Calls in progress ----
let nextId = 1;
const calls = new Map(); // callId -> call
const byConv = new Map(); // convId -> callId

function iceServers(uid) {
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  // Our own relay (coturn with a shared secret): short-lived logins, so nothing secret reaches the browser.
  const host = process.env.TURN_HOST;
  const secret = process.env.TURN_SECRET;
  if (host && secret) {
    const username = `${Math.floor(Date.now() / 1000) + 6 * 3600}:${uid}`;
    const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
    list.push({ urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`], username, credential });
  } else if (process.env.TURN_URL) {
    list.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });
  }
  return list;
}

function userLite(id) {
  return db.prepare('SELECT id, name, handle, avatar_url, avatar_color FROM users WHERE id = ?').get(id);
}
function convTitle(c, forUid) {
  if (c.title) return c.title;
  const o = db.prepare('SELECT u.name FROM conversation_members m JOIN users u ON u.id = m.user_id WHERE m.conversation_id = ? AND m.user_id != ?').get(c.id, forUid);
  return o ? o.name : 'Call';
}
function publicCall(call) {
  return {
    id: call.id,
    conversation_id: call.convId,
    video: call.video,
    from: userLite(call.from),
    started_at: call.started,
    connected_at: call.connectedAt || null,
    participants: [...call.participants].map(userLite),
    ringing: [...call.ringing].map(userLite),
  };
}
function activeCallFor(convId) {
  const id = byConv.get(Number(convId));
  return id && calls.has(id) ? publicCall(calls.get(id)) : null;
}

function broadcast(call, type, data, except) {
  for (const uid of new Set([...call.participants, ...call.ringing])) if (uid !== except) send(uid, type, data);
}

// Write the call into the chat so everyone sees it happened.
function logCall(call, status) {
  const duration = call.connectedAt ? Math.round((Date.now() - call.connectedAt) / 1000) : 0;
  db.prepare("INSERT INTO messages (conversation_id, user_id, body, kind, media_url, meta) VALUES (?, ?, '', 'call', '', ?)").run(
    call.convId,
    call.from,
    JSON.stringify({ video: call.video, status: duration ? 'ended' : status, duration })
  );
  db.prepare("UPDATE conversation_members SET read_id = (SELECT MAX(id) FROM messages WHERE conversation_id = ?), last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(
    call.convId,
    call.convId,
    call.from
  );
}

function endCall(call, status = 'missed') {
  if (!calls.has(call.id)) return;
  clearTimeout(call.ringTimer);
  if (call.ringing.size) push.onCallMissed(call, [...call.ringing], userLite(call.from));
  calls.delete(call.id);
  byConv.delete(call.convId);
  broadcast(call, 'call-end', { call_id: call.id, reason: status });
  // Also tell anyone who was ringing in other tabs.
  for (const uid of call.invited) if (!call.participants.has(uid)) send(uid, 'call-end', { call_id: call.id, reason: status });
  logCall(call, status);
}

function maybeEnd(call) {
  // A call needs at least two people in it, or someone still being rung.
  if (call.participants.size >= 2) return;
  if (call.participants.size === 1 && call.ringing.size && !call.connectedAt) return;
  endCall(call, call.connectedAt ? 'ended' : call.declined ? 'declined' : 'missed');
}

function leave(call, uid) {
  if (!call.participants.delete(uid) && !call.ringing.delete(uid)) return;
  broadcast(call, 'call-left', { call_id: call.id, user_id: uid });
  maybeEnd(call);
}

function getCall(req) {
  const call = calls.get(Number(req.params.id));
  if (!call) throw httpError(404, 'This call has ended.');
  if (!call.invited.has(req.user.id)) throw httpError(403, 'You’re not part of this call.');
  return call;
}

const router = express.Router();

router.get('/events', requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const uid = req.user.id;
  if (!streams.has(uid)) streams.set(uid, new Set());
  streams.get(uid).add(res);
  const tab = String(req.query.tab || '').slice(0, 40);
  push.setVisible(uid, tab, req.query.visible === '1');
  // A call that is still ringing for you shows up when you open the app.
  for (const call of calls.values()) {
    if (call.ringing.has(uid)) send(uid, 'call-ring', { ...publicCall(call), title: convTitle(db.prepare('SELECT * FROM conversations WHERE id = ?').get(call.convId), uid) });
  }
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(ping);
    push.dropTab(uid, tab);
    const set = streams.get(uid);
    if (!set) return;
    set.delete(res);
    if (set.size) return;
    streams.delete(uid);
    // Closed the app for good: leave any call after a short grace (page reloads reconnect quickly).
    setTimeout(() => {
      if (online(uid)) return;
      for (const call of [...calls.values()]) if (call.participants.has(uid)) leave(call, uid);
    }, 15000);
  });
});

// Is this tab on screen? (We don't push about what you're already looking at.)
router.post('/presence', requireAuth, (req, res) => {
  push.setVisible(req.user.id, String(req.body.tab || '').slice(0, 40), !!req.body.visible);
  res.json({ ok: true });
});

router.post(
  '/calls/:convId/start',
  requireAuth,
  route((req, res) => {
    const uid = req.user.id;
    const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(req.params.convId));
    if (!c || !db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(c.id, uid)) {
      throw httpError(404, 'Conversation not found.');
    }
    // A call is already going on in this chat: join it.
    const existing = byConv.get(c.id) && calls.get(byConv.get(c.id));
    if (existing) {
      existing.invited.add(uid);
      return res.json({ call: publicCall(existing), ice_servers: iceServers(uid), join: true });
    }
    for (const call of calls.values()) if (call.participants.has(uid)) throw httpError(409, 'You’re already on a call.');
    const ring = safety.assertCanCall(c, uid).slice(0, MAX_IN_CALL - 1);
    // Don't let anyone ring the same chat over and over.
    const recent = db
      .prepare("SELECT COUNT(*) n FROM messages WHERE conversation_id = ? AND user_id = ? AND kind = 'call' AND created_at > datetime('now', '-2 minutes')")
      .get(c.id, uid).n;
    if (recent >= 3) throw httpError(429, 'You’ve called a few times already. Give it a couple of minutes.');
    const call = {
      id: nextId++,
      convId: c.id,
      video: !!req.body.video,
      from: uid,
      started: Date.now(),
      connectedAt: 0,
      participants: new Set([uid]),
      ringing: new Set(ring),
      invited: new Set([uid, ...ring]),
      declined: false,
    };
    calls.set(call.id, call);
    byConv.set(c.id, call.id);
    for (const to of ring) send(to, 'call-ring', { ...publicCall(call), title: convTitle(c, to) });
    // Phones with Atelier closed get a push that rings until it's answered or missed.
    push.onCallRing(call, ring, userLite(uid));
    call.ringTimer = setTimeout(() => {
      // Nobody picked up: stop ringing. In a group, a call someone joined carries on.
      for (const to of call.ringing) send(to, 'call-end', { call_id: call.id, reason: 'missed' });
      push.onCallMissed(call, [...call.ringing], userLite(call.from));
      call.ringing.clear();
      broadcast(call, 'call-update', publicCall(call));
      maybeEnd(call);
    }, RING_MS);
    res.status(201).json({ call: publicCall(call), ice_servers: iceServers(uid), offline: ring.filter((id) => !online(id)).length });
  })
);

router.post(
  '/calls/:id/join',
  requireAuth,
  route((req, res) => {
    const call = getCall(req);
    const uid = req.user.id;
    if (call.participants.size >= MAX_IN_CALL) throw httpError(409, 'This call is full.');
    const already = [...call.participants];
    call.ringing.delete(uid);
    call.participants.add(uid);
    if (!call.connectedAt) call.connectedAt = Date.now();
    // Other tabs of yours stop ringing.
    send(uid, 'call-answered-elsewhere', { call_id: call.id });
    broadcast(call, 'call-joined', { call_id: call.id, user: userLite(uid), call: publicCall(call) }, uid);
    // The newcomer calls each person already in the call.
    res.json({ call: publicCall(call), ice_servers: iceServers(uid), peers: already.filter((id) => id !== uid) });
  })
);

router.post(
  '/calls/:id/decline',
  requireAuth,
  route((req, res) => {
    const call = getCall(req);
    if (call.ringing.delete(req.user.id)) {
      call.declined = true;
      send(req.user.id, 'call-answered-elsewhere', { call_id: call.id });
      broadcast(call, 'call-declined', { call_id: call.id, user_id: req.user.id, call: publicCall(call) });
      maybeEnd(call);
    }
    res.json({ ok: true });
  })
);

router.post(
  '/calls/:id/leave',
  requireAuth,
  route((req, res) => {
    const call = calls.get(Number(req.params.id));
    if (call) leave(call, req.user.id);
    res.json({ ok: true });
  })
);

// Pass connection details (offer, answer, network candidates) to another person in the call.
router.post(
  '/calls/:id/signal',
  requireAuth,
  route((req, res) => {
    const call = getCall(req);
    const to = Number(req.body.to);
    if (!call.participants.has(req.user.id) || !call.participants.has(to)) throw httpError(409, 'They’re not in the call.');
    const data = req.body.data;
    if (!data || typeof data !== 'object' || JSON.stringify(data).length > 20000) throw httpError(400, 'Bad signal.');
    send(to, 'call-signal', { call_id: call.id, from: req.user.id, data });
    res.json({ ok: true });
  })
);

// Mute / camera state, so others can show it.
router.post(
  '/calls/:id/state',
  requireAuth,
  route((req, res) => {
    const call = getCall(req);
    broadcast(call, 'call-state', { call_id: call.id, user_id: req.user.id, muted: !!req.body.muted, camera: !!req.body.camera }, req.user.id);
    res.json({ ok: true });
  })
);

module.exports = { router, activeCallFor, send, online };
