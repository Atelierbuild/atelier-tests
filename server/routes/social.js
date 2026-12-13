const express = require('express');
const db = require('../db');
const { ensureCommunity } = require('../community');
const { requireAuth, publicUser } = require('../auth');
const { route, httpError, clean, userBrief, projectStats, isMember, notify } = require('../helpers');
const { workOut } = require('./works');
const { talentFilter } = require('../talent');
const safety = require('../safety');

const router = express.Router();

function galleryCard(p, uid) {
  const team = db
    .prepare(
      `SELECT u.id, u.name, u.avatar_url, u.avatar_color FROM project_members m
       JOIN users u ON u.id = m.user_id WHERE m.project_id = ? LIMIT 4`
    )
    .all(p.id);
  return {
    id: p.id,
    name: p.name,
    type: p.type,
    category: p.category,
    team_name: p.team_name,
    gradient: p.gradient,
    cover_url: p.cover_url,
    views: p.views || 0,
    finished: !!p.finished,
    color: p.color,
    logline: p.logline,
    is_public: !!p.is_public,
    team,
    is_member: isMember(p.id, uid),
    stats: projectStats(p.id),
  };
}

// ---- Users & profiles ----
// Done tasks a person has on a project (for their contribution card).
const doneTasks = (projectId, userId) =>
  db
    .prepare(
      `SELECT COUNT(*) c FROM tasks t JOIN task_assignees a ON a.task_id = t.id
       WHERE t.project_id = ? AND a.user_id = ? AND t.status = 'done'`
    )
    .get(projectId, userId).c;

router.get(
  '/users/:handle',
  route((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE handle = ?').get(req.params.handle);
    if (!u) throw httpError(404, 'Creator not found.');
    const uid = req.user && req.user.id;
    const isMe = uid === u.id;
    // ?view=public lets owners preview exactly what visitors see.
    const preview = isMe && req.query.view === 'public';
    const ownerView = isMe && !preview;
    const pub = ownerView ? '' : 'AND p.is_public = 1';
    const led = db.prepare(`SELECT p.* FROM projects p WHERE p.owner_id = ? ${pub} ORDER BY p.finished DESC, p.created_at DESC`).all(u.id);
    const contrib = db
      .prepare(
        `SELECT p.*, m.role AS my_role FROM projects p JOIN project_members m ON m.project_id = p.id
         WHERE m.user_id = ? AND p.owner_id != ? ${pub} ORDER BY p.finished DESC, p.created_at DESC`
      )
      .all(u.id, u.id);
    const wpub = ownerView ? '' : 'AND w.is_public = 1';
    const ownWorks = db.prepare(`SELECT w.* FROM works w WHERE w.owner_id = ? ${wpub} ORDER BY w.id DESC`).all(u.id);
    const creditWorks = db
      .prepare(
        `SELECT w.*, c.role AS credit_role FROM works w JOIN work_credits c ON c.work_id = w.id
         WHERE c.user_id = ? AND w.owner_id != ? ${wpub} ORDER BY w.id DESC`
      )
      .all(u.id, u.id);
    const viewer = preview ? null : uid;
    const views =
      db.prepare('SELECT COALESCE(SUM(views),0) v FROM projects WHERE owner_id = ? AND is_public = 1').get(u.id).v +
      db.prepare('SELECT COALESCE(SUM(views),0) v FROM works WHERE owner_id = ? AND is_public = 1').get(u.id).v;
    res.json({
      user: { ...publicUser(u), email: ownerView ? u.email : undefined },
      is_me: isMe,
      preview,
      private_count: isMe
        ? db.prepare(
            `SELECT COUNT(DISTINCT p.id) c FROM projects p LEFT JOIN project_members m ON m.project_id = p.id
             WHERE (p.owner_id = ? OR m.user_id = ?) AND p.is_public = 0`
          ).get(u.id, u.id).c + db.prepare('SELECT COUNT(*) c FROM works WHERE owner_id = ? AND is_public = 0').get(u.id).c
        : 0,
      following: uid ? !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(uid, u.id) : false,
      followers: db.prepare('SELECT COUNT(*) c FROM follows WHERE followee_id = ?').get(u.id).c,
      following_count: db.prepare('SELECT COUNT(*) c FROM follows WHERE follower_id = ?').get(u.id).c,
      views,
      works: [...ownWorks.map((w) => workOut(w)), ...creditWorks.map((w) => ({ ...workOut(w), credit_role: w.credit_role || 'Collaborator' }))],
      projects: led.map((p) => ({ ...galleryCard(p, viewer), my_role: 'Project lead' })),
      contributions: contrib.map((p) => ({ ...galleryCard(p, viewer), my_role: p.my_role || 'Contributor', my_tasks: doneTasks(p.id, u.id) })),
    });
  })
);

router.post(
  '/users/:handle/follow',
  requireAuth,
  route((req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE handle = ?').get(req.params.handle);
    if (!u) throw httpError(404, 'Creator not found.');
    if (u.id === req.user.id) throw httpError(400, 'You can’t follow yourself.');
    const exists = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, u.id);
    if (exists) db.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(req.user.id, u.id);
    else {
      db.prepare('INSERT INTO follows (follower_id, followee_id) VALUES (?, ?)').run(req.user.id, u.id);
      db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').run(
        u.id,
        `${req.user.name} added you to their network`,
        `/profile.html?u=${req.user.handle}`
      );
    }
    res.json({ following: !exists });
  })
);

// ---- Galleries ----
router.get(
  '/gallery/projects',
  route((req, res) => {
    const q = clean(req.query.q, 80);
    // status=finished → the gallery wall; status=active → work in progress.
    const st = req.query.status === 'finished' ? 'AND finished = 1' : req.query.status === 'active' ? 'AND finished = 0' : '';
    const order = req.query.sort === 'popular' ? 'views DESC, created_at DESC' : 'created_at DESC';
    const rows = db
      .prepare(
        `SELECT * FROM projects WHERE is_public = 1 ${st}
         AND (@q = '' OR name LIKE @like OR category LIKE @like OR team_name LIKE @like)
         ORDER BY ${order} LIMIT 60`
      )
      .all({ q, like: `%${q}%` });
    res.json({ projects: rows.map((p) => galleryCard(p, req.user && req.user.id)) });
  })
);

router.get(
  '/gallery/creators',
  route((req, res) => {
    const q = clean(req.query.q, 80);
    const rows = db
      .prepare(
        `SELECT * FROM users WHERE (@q = '' OR name LIKE @like OR title LIKE @like OR role_field LIKE @like OR location LIKE @like)
         ORDER BY id LIMIT 200`
      )
      .all({ q, like: `%${q}%` });
    // Optional filters: people who fit your open roles (?role=all|<id>) and/or are near you (?near=city|country).
    const tf = talentFilter(req.user, req.query);
    const list = (tf ? rows.filter((u) => tf.ok(u.id)) : rows).slice(0, 60);
    res.json({
      need_location: tf ? tf.needLocation : false,
      creators: list.map((u) => ({
        ...publicUser(u),
        email: undefined,
        fits: tf ? tf.fitsFor(u.id) : [],
        // Their two most-viewed public pieces (projects they're on or works they made).
        covers: db
          .prepare(
            `SELECT * FROM (
               SELECT DISTINCT 'project' AS kind, p.id, p.name AS title, p.cover_url, p.gradient, p.views FROM projects p
                 LEFT JOIN project_members m ON m.project_id = p.id
                 WHERE p.is_public = 1 AND (p.owner_id = @id OR m.user_id = @id)
               UNION ALL
               SELECT 'work', w.id, w.title, w.cover_url, w.gradient, w.views FROM works w
                 WHERE w.is_public = 1 AND w.owner_id = @id
             ) ORDER BY views DESC, id DESC LIMIT 2`
          )
          .all({ id: u.id }),
        work_count: db.prepare('SELECT COUNT(*) c FROM works WHERE is_public = 1 AND owner_id = ?').get(u.id).c,
        project_count: db
          .prepare(
            `SELECT COUNT(DISTINCT p.id) c FROM projects p LEFT JOIN project_members m ON m.project_id = p.id
             WHERE p.is_public = 1 AND (p.owner_id = ? OR m.user_id = ?)`
          )
          .get(u.id, u.id).c,
      })),
    });
  })
);

router.get(
  '/gallery/mine',
  requireAuth,
  route((req, res) => {
    const own = db
      .prepare(
        `SELECT DISTINCT p.* FROM projects p LEFT JOIN project_members m ON m.project_id = p.id
         WHERE p.owner_id = ? OR m.user_id = ? ORDER BY p.created_at DESC`
      )
      .all(req.user.id, req.user.id);
    const saved = db
      .prepare(
        `SELECT p.* FROM gallery_saves s JOIN projects p ON p.id = s.project_id
         WHERE s.user_id = ? ORDER BY s.created_at DESC`
      )
      .all(req.user.id);
    res.json({
      projects: own.map((p) => galleryCard(p, req.user.id)),
      saved: saved.map((p) => galleryCard(p, req.user.id)),
    });
  })
);

// ---- Conversations ----
function convSummary(c, uid) {
  const people = db
    .prepare(
      `SELECT u.id, u.name, u.handle, u.title, u.avatar_url, u.avatar_color, cm.last_read_at
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = ?`
    )
    .all(c.id);
  const others = people.filter((p) => p.id !== uid);
  const last = db
    .prepare('SELECT m.*, u.name AS author FROM messages m JOIN users u ON u.id = m.user_id WHERE conversation_id = ? ORDER BY m.id DESC LIMIT 1')
    .get(c.id);
  const me = people.find((p) => p.id === uid);
  const unread = me
    ? db
        .prepare('SELECT COUNT(*) c FROM messages WHERE conversation_id = ? AND user_id != ? AND created_at > ?')
        .get(c.id, uid, me.last_read_at).c
    : 0;
  // The chat list shows a line for photos and voice notes too.
  if (last && last.kind === 'image' && !last.body) last.body = '📷 Photo';
  if (last && last.kind === 'voice') {
    const d = Math.round(JSON.parse(last.meta || '{}').duration || 0);
    last.body = `🎤 Voice message${d ? ` (${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')})` : ''}`;
  }
  if (last && last.kind === 'call') {
    const cm = JSON.parse(last.meta || '{}');
    last.body = `${cm.video ? '📹 Video call' : '📞 Voice call'}${cm.status === 'missed' ? ' · missed' : cm.status === 'declined' ? ' · declined' : ''}`;
  }
  const project = c.project_id ? db.prepare('SELECT id, name, color, owner_id, cover_url FROM projects WHERE id = ?').get(c.project_id) : null;
  const incoming = (c.status === 'request' || c.status === 'declined') && c.requested_to === uid;
  const dmOther = !c.project_id && others.length === 1 ? others[0] : null;
  return {
    id: c.id,
    title: c.title || (others[0] ? others[0].name : 'Just you'),
    kind: c.kind || '',
    description: c.description || '',
    is_group: !!c.project_id || others.length > 1,
    project_id: c.project_id,
    project: project && { id: project.id, name: project.name, color: project.color, cover_url: project.cover_url || '', owner_id: project.owner_id },
    is_lead: !!project && project.owner_id === uid,
    can_post: c.kind !== 'announcements' || (!!project && project.owner_id === uid),
    // In project chats the lead pins; in direct and ad-hoc chats anyone can.
    can_pin: !project || project.owner_id === uid,
    people: people.map(({ last_read_at, ...p }) => p),
    other: others[0] || null,
    last,
    unread,
    receipts: incoming ? null : receiptsFor(c.id, uid),
    // Message requests and blocking (direct chats).
    status: c.status || '',
    request: c.status === 'request' || c.status === 'declined' ? { incoming, declined: c.status === 'declined' } : null,
    blocked: dmOther ? { by_me: safety.iBlocked(uid, dmOther.id), by_them: safety.iBlocked(dmOther.id, uid) } : null,
    can_call: !c.status && c.kind !== 'announcements' && others.length > 0 && !(dmOther && safety.isBlocked(uid, dmOther.id)),
  };
}

// ---- Read receipts ----
// Sent: saved here. Delivered: it reached everyone else's app. Seen: everyone else opened the chat.
// Returned as the newest message id that everyone else has received / seen.
function receiptsFor(convId, uid) {
  const r = db
    .prepare('SELECT MIN(delivered_id) d, MIN(read_id) r, COUNT(*) n FROM conversation_members WHERE conversation_id = ? AND user_id != ?')
    .get(convId, uid);
  return r && r.n ? { delivered: Math.max(r.d || 0, r.r || 0), read: r.r || 0 } : null;
}
const NEWEST = '(SELECT COALESCE(MAX(id), 0) FROM messages WHERE conversation_id = conversation_members.conversation_id)';
// Opening the app counts as receiving everything sent to you so far.
function markDelivered(uid) {
  db.prepare(`UPDATE conversation_members SET delivered_id = ${NEWEST} WHERE user_id = ? AND delivered_id < ${NEWEST}`).run(uid);
}
function markRead(convId, uid) {
  db.prepare(
    `UPDATE conversation_members SET last_read_at = datetime('now'), read_id = ${NEWEST}, delivered_id = MAX(delivered_id, ${NEWEST})
     WHERE conversation_id = ? AND user_id = ?`
  ).run(convId, uid);
}

router.get(
  '/conversations',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT MAX(created_at) FROM messages WHERE conversation_id = c.id) AS last_at
         FROM conversations c JOIN conversation_members cm ON cm.conversation_id = c.id
         WHERE cm.user_id = @me AND NOT (c.status = 'declined' AND c.requested_to = @me)
         ORDER BY last_at DESC NULLS LAST, c.id DESC`
      )
      .all({ me: req.user.id });
    markDelivered(req.user.id);
    res.json({ conversations: rows.map((c) => convSummary(c, req.user.id)) });
  })
);

router.post(
  '/conversations',
  requireAuth,
  route((req, res) => {
    const handle = clean(req.body.handle, 60).replace(/^@/, '');
    const other = db.prepare('SELECT * FROM users WHERE handle = ? OR email = ?').get(handle, handle.toLowerCase());
    if (!other) throw httpError(404, 'No creator with that handle.');
    if (other.id === req.user.id) throw httpError(400, 'Pick someone other than yourself.');
    const existing = db
      .prepare(
        `SELECT c.id FROM conversations c
         JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
         JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
         WHERE c.project_id IS NULL AND (SELECT COUNT(*) FROM conversation_members WHERE conversation_id = c.id) = 2`
      )
      .get(req.user.id, other.id);
    if (existing) return res.json({ id: existing.id });
    const status = safety.statusForNewChat(req.user.id, other.id);
    const info = db
      .prepare('INSERT INTO conversations (title, status, requested_to, created_by) VALUES (?, ?, ?, ?)')
      .run('', status, status ? other.id : null, req.user.id);
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)').run(
      info.lastInsertRowid,
      req.user.id,
      info.lastInsertRowid,
      other.id
    );
    res.status(201).json({ id: info.lastInsertRowid, request: !!status });
  })
);

// ---- Message requests, blocking and reporting ----
function incomingRequest(req) {
  const c = assertInConv(req.params.id, req.user.id);
  if (!(c.status === 'request' || c.status === 'declined') || c.requested_to !== req.user.id) throw httpError(400, 'This isn’t a message request.');
  return c;
}
router.post(
  '/conversations/:id/accept',
  requireAuth,
  route((req, res) => {
    const c = incomingRequest(req);
    db.prepare("UPDATE conversations SET status = '' WHERE id = ?").run(c.id);
    markRead(c.id, req.user.id);
    res.json({ conversation: convSummary(db.prepare('SELECT * FROM conversations WHERE id = ?').get(c.id), req.user.id) });
  })
);
// Deleting a request hides it from you; the sender isn't told, and can't send more than the limit.
router.post(
  '/conversations/:id/decline',
  requireAuth,
  route((req, res) => {
    const c = incomingRequest(req);
    db.prepare("UPDATE conversations SET status = 'declined' WHERE id = ?").run(c.id);
    res.json({ ok: true });
  })
);
const userById = (id) => {
  const u = db.prepare('SELECT id, name, handle FROM users WHERE id = ?').get(Number(id));
  if (!u) throw httpError(404, 'Creator not found.');
  return u;
};
router.get(
  '/blocks',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.handle, u.title, u.avatar_url, u.avatar_color, b.created_at FROM user_blocks b
         JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`
      )
      .all(req.user.id);
    res.json({ blocked: rows });
  })
);
router.post(
  '/users/:id/block',
  requireAuth,
  route((req, res) => {
    const u = userById(req.params.id);
    if (u.id === req.user.id) throw httpError(400, 'You can’t block yourself.');
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user.id, u.id);
    // A pending request from them goes away too.
    db.prepare(
      `UPDATE conversations SET status = 'declined' WHERE status = 'request' AND requested_to = ? AND created_by = ?`
    ).run(req.user.id, u.id);
    res.json({ blocked: true });
  })
);
router.delete(
  '/users/:id/block',
  requireAuth,
  route((req, res) => {
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user.id, Number(req.params.id));
    res.json({ blocked: false });
  })
);
// Report sends the chat to us to review, and blocks them.
router.post(
  '/conversations/:id/report',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
    const other = db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id != ?').all(c.id, req.user.id);
    if (c.project_id || other.length !== 1) throw httpError(400, 'You can report people from your direct chats.');
    const them = other[0].user_id;
    db.prepare('INSERT INTO user_reports (reporter_id, reported_id, conversation_id, reason) VALUES (?, ?, ?, ?)').run(
      req.user.id,
      them,
      c.id,
      clean(req.body.reason, 500)
    );
    db.prepare('INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user.id, them);
    if (c.requested_to === req.user.id) db.prepare("UPDATE conversations SET status = 'declined' WHERE id = ?").run(c.id);
    res.json({ ok: true });
  })
);

function assertInConv(convId, uid) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(convId);
  if (!c) throw httpError(404, 'Conversation not found.');
  if (!db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, uid)) {
    throw httpError(403, 'You are not part of this conversation.');
  }
  return c;
}

router.get(
  '/conversations/:id/messages',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
    const after = Number(req.query.after) || 0;
    // First load: the latest 300 messages (oldest first). Polling: only what's new since `after`.
    const msgs = after
      ? db
          .prepare(
            `SELECT m.*, u.name, u.avatar_url, u.avatar_color FROM messages m JOIN users u ON u.id = m.user_id
             WHERE conversation_id = ? AND m.id > ? ORDER BY m.id LIMIT 300`
          )
          .all(c.id, after)
      : db
          .prepare(
            `SELECT * FROM (SELECT m.*, u.name, u.avatar_url, u.avatar_color FROM messages m JOIN users u ON u.id = m.user_id
             WHERE conversation_id = ? ORDER BY m.id DESC LIMIT 300) ORDER BY id`
          )
          .all(c.id);
    // Mark read only when something was actually seen, so quiet polling doesn't write to the database.
    const pending = (c.status === 'request' || c.status === 'declined') && c.requested_to === req.user.id;
    if ((!after || msgs.length) && !pending) markRead(c.id, req.user.id);
    // Polling also brings the latest ticks for your own messages.
    const extra = { receipts: receiptsFor(c.id, req.user.id), pins: pinsFor(c.id), active_call: require('../calls').activeCallFor(c.id) };
    if (after) return res.json({ messages: msgs, ...extra });
    const starred = db
      .prepare('SELECT s.message_id id FROM message_stars s JOIN messages m ON m.id = s.message_id WHERE s.user_id = ? AND m.conversation_id = ?')
      .all(req.user.id, c.id)
      .map((r) => r.id);
    res.json({ conversation: convSummary(c, req.user.id), messages: msgs, starred, ...extra });
  })
);

router.post(
  '/conversations/:id/messages',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
    if (c.kind === 'announcements' && db.prepare('SELECT owner_id FROM projects WHERE id = ?').get(c.project_id)?.owner_id !== req.user.id) {
      throw httpError(403, 'Only the project lead can post announcements.');
    }
    const body = clean(req.body.body, 4000);
    // A photo or voice note must be a file uploaded here (random name), nothing else.
    const kind = ['image', 'voice'].includes(req.body.kind) ? req.body.kind : 'text';
    let media = '';
    let meta = '';
    if (kind !== 'text') {
      media = String(req.body.media_url || '');
      const ok = kind === 'image' ? /^\/uploads\/[a-f0-9]{24}\.(png|jpg|webp|gif)$/ : /^\/uploads\/[a-f0-9]{24}\.(webm|ogg|m4a|aac|mp3)$/;
      if (!ok.test(media)) throw httpError(400, kind === 'image' ? 'That photo didn’t upload properly. Try again.' : 'That recording didn’t upload properly. Try again.');
      const m = req.body.meta || {};
      meta = JSON.stringify(
        kind === 'image'
          ? { w: Math.min(10000, Math.max(0, Math.round(+m.w) || 0)), h: Math.min(10000, Math.max(0, Math.round(+m.h) || 0)) }
          : {
              duration: Math.min(600, Math.max(0, Math.round((+m.duration || 0) * 10) / 10)),
              peaks: (Array.isArray(m.peaks) ? m.peaks : []).slice(0, 64).map((v) => Math.min(1, Math.max(0, Math.round((+v || 0) * 100) / 100))),
            }
      );
    } else if (!body) throw httpError(400, 'Message is empty.');
    if (safety.assertCanSend(c, req.user.id, kind) === 'accept') db.prepare("UPDATE conversations SET status = '' WHERE id = ?").run(c.id);
    const info = db
      .prepare('INSERT INTO messages (conversation_id, user_id, body, kind, media_url, meta) VALUES (?, ?, ?, ?, ?, ?)')
      .run(c.id, req.user.id, body, kind, media, meta);
    markRead(c.id, req.user.id);
    const m = db
      .prepare('SELECT m.*, u.name, u.avatar_url, u.avatar_color FROM messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ message: m });
    // Everyone else in the chat gets it on their phone (unless they're looking at Atelier).
    require('../push').onMessage(c.id, m);
  })
);

// ---- Pinned and starred messages ----
const preview = (m) => (m.kind === 'image' ? (m.body ? '📷 ' + m.body : '📷 Photo') : m.kind === 'voice' ? '🎤 Voice message' : m.body);
function pinsFor(convId) {
  return db
    .prepare(
      `SELECT p.message_id, p.created_at AS pinned_at, m.body, m.kind, m.user_id, m.created_at, u.name FROM message_pins p
       JOIN messages m ON m.id = p.message_id JOIN users u ON u.id = m.user_id WHERE p.conversation_id = ? ORDER BY p.created_at DESC`
    )
    .all(convId)
    .map((r) => ({ id: r.message_id, name: r.name, user_id: r.user_id, text: preview(r), created_at: r.created_at }));
}
function messageIn(req) {
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.mid || req.params.id || req.body.message_id);
  if (!m) throw httpError(404, 'Message not found.');
  const c = assertInConv(m.conversation_id, req.user.id);
  return { m, c };
}
function assertCanPin(c, uid) {
  if (!c.project_id) return;
  const p = db.prepare('SELECT owner_id FROM projects WHERE id = ?').get(c.project_id);
  if (p.owner_id !== uid) throw httpError(403, 'Only the project lead can pin messages here.');
}
router.post(
  '/conversations/:id/pins',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
    assertCanPin(c, req.user.id);
    const m = db.prepare('SELECT * FROM messages WHERE id = ? AND conversation_id = ?').get(Number(req.body.message_id), c.id);
    if (!m) throw httpError(404, 'Message not found.');
    db.prepare('INSERT OR REPLACE INTO message_pins (conversation_id, message_id, pinned_by) VALUES (?, ?, ?)').run(c.id, m.id, req.user.id);
    // Up to three pins, like WhatsApp: pinning a fourth unpins the oldest.
    db.prepare(
      'DELETE FROM message_pins WHERE conversation_id = ? AND message_id NOT IN (SELECT message_id FROM message_pins WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 3)'
    ).run(c.id, c.id);
    res.json({ pins: pinsFor(c.id) });
  })
);
router.delete(
  '/conversations/:id/pins/:mid',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
    assertCanPin(c, req.user.id);
    db.prepare('DELETE FROM message_pins WHERE conversation_id = ? AND message_id = ?').run(c.id, Number(req.params.mid));
    res.json({ pins: pinsFor(c.id) });
  })
);
router.post(
  '/messages/:id/star',
  requireAuth,
  route((req, res) => {
    const { m } = messageIn(req);
    db.prepare('INSERT OR IGNORE INTO message_stars (user_id, message_id) VALUES (?, ?)').run(req.user.id, m.id);
    res.json({ ok: true });
  })
);
router.delete(
  '/messages/:id/star',
  requireAuth,
  route((req, res) => {
    db.prepare('DELETE FROM message_stars WHERE user_id = ? AND message_id = ?').run(req.user.id, Number(req.params.id));
    res.json({ ok: true });
  })
);
// Everything you've starred, newest first (only from chats you're still in).
router.get(
  '/starred',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT m.*, u.name, u.avatar_url, u.avatar_color, c.title AS chat_title, c.kind AS chat_kind, c.project_id, s.created_at AS starred_at
         FROM message_stars s JOIN messages m ON m.id = s.message_id JOIN users u ON u.id = m.user_id
         JOIN conversations c ON c.id = m.conversation_id
         JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = s.user_id
         WHERE s.user_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 200`
      )
      .all(req.user.id);
    res.json({
      starred: rows.map((m) => {
        const chat = m.chat_title || (db.prepare('SELECT u.name FROM conversation_members cm JOIN users u ON u.id = cm.user_id WHERE cm.conversation_id = ? AND cm.user_id != ? LIMIT 1').get(m.conversation_id, req.user.id) || {}).name || 'Chat';
        const project = m.project_id ? db.prepare('SELECT name FROM projects WHERE id = ?').get(m.project_id)?.name : '';
        return { ...m, text: preview(m), chat: project ? `${chat} · ${project}` : chat };
      }),
    });
  })
);

// ---- Project communities ----
const isProjectMember = (pid, uid) => !!db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(pid, uid);
function projectFor(req) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) throw httpError(404, 'Project not found.');
  if (!isProjectMember(p.id, req.user.id)) throw httpError(403, 'You’re not on this project.');
  return p;
}
const ORDER = { announcements: 0, group: 1, general: 2 };
function communityOut(p, uid) {
  ensureCommunity(p.id);
  const chats = db.prepare('SELECT * FROM conversations WHERE project_id = ?').all(p.id);
  const mine = new Set(db.prepare('SELECT conversation_id id FROM conversation_members WHERE user_id = ?').all(uid).map((r) => r.id));
  const summary = (c) => convSummary(c, uid);
  const byOrder = (a, b) => (ORDER[a.kind] ?? 1) - (ORDER[b.kind] ?? 1) || ((b.last && b.last.id) || 0) - ((a.last && a.last.id) || 0);
  const team = db
    .prepare(
      `SELECT u.id, u.name, u.handle, u.avatar_url, u.avatar_color, m.role FROM project_members m JOIN users u ON u.id = m.user_id
       WHERE m.project_id = ? ORDER BY u.id = ? DESC, u.name`
    )
    .all(p.id, p.owner_id);
  return {
    project: { id: p.id, name: p.name, color: p.color, cover_url: p.cover_url || '', description: p.description || '', owner_id: p.owner_id },
    is_lead: p.owner_id === uid,
    team,
    groups: chats.filter((c) => mine.has(c.id)).map(summary).sort(byOrder),
    // Groups you're not in yet: anyone on the project can see and join them.
    other_groups: chats
      .filter((c) => !mine.has(c.id) && c.kind === 'group')
      .map((c) => ({ id: c.id, title: c.title, description: c.description || '', members: db.prepare('SELECT COUNT(*) n FROM conversation_members WHERE conversation_id = ?').get(c.id).n })),
  };
}

// Your communities: one per project you're on.
router.get(
  '/communities',
  requireAuth,
  route((req, res) => {
    const projects = db
      .prepare(
        `SELECT p.* FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = ?
         ORDER BY (SELECT MAX(msg.id) FROM messages msg JOIN conversations c ON c.id = msg.conversation_id WHERE c.project_id = p.id) DESC NULLS LAST, p.id DESC`
      )
      .all(req.user.id);
    res.json({
      communities: projects.map((p) => {
        ensureCommunity(p.id);
        const last = db
          .prepare(
            `SELECT msg.*, u.name AS author, c.title AS chat, c.kind AS chat_kind FROM messages msg
             JOIN conversations c ON c.id = msg.conversation_id JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
             JOIN users u ON u.id = msg.user_id WHERE c.project_id = ? ORDER BY msg.id DESC LIMIT 1`
          )
          .get(req.user.id, p.id);
        const unread = db
          .prepare(
            `SELECT COUNT(*) n FROM messages msg JOIN conversation_members cm ON cm.conversation_id = msg.conversation_id AND cm.user_id = ?
             JOIN conversations c ON c.id = msg.conversation_id WHERE c.project_id = ? AND msg.user_id != ? AND msg.created_at > cm.last_read_at`
          )
          .get(req.user.id, p.id, req.user.id).n;
        if (last && last.kind === 'image' && !last.body) last.body = '📷 Photo';
        if (last && last.kind === 'voice') last.body = '🎤 Voice message';
        return { id: p.id, name: p.name, color: p.color, cover_url: p.cover_url || '', last, unread };
      }),
    });
  })
);

router.get(
  '/projects/:id/community',
  requireAuth,
  route((req, res) => res.json(communityOut(projectFor(req), req.user.id)))
);

// The project lead adds a group, with the people in it (the lead is always included).
router.post(
  '/projects/:id/groups',
  requireAuth,
  route((req, res) => {
    const p = projectFor(req);
    if (p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can add groups.');
    const title = clean(req.body.title, 60);
    if (!title) throw httpError(400, 'Name the group, e.g. Cast or Post-production.');
    const ids = new Set([req.user.id, ...(Array.isArray(req.body.member_ids) ? req.body.member_ids.map(Number) : [])]);
    const id = db.transaction(() => {
      const cid = db
        .prepare("INSERT INTO conversations (title, project_id, kind, description, created_by) VALUES (?, ?, 'group', ?, ?)")
        .run(title, p.id, clean(req.body.description, 300), req.user.id).lastInsertRowid;
      for (const uid of ids) if (isProjectMember(p.id, uid)) db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(cid, uid);
      return cid;
    })();
    for (const uid of ids) if (uid !== req.user.id && isProjectMember(p.id, uid)) notify(uid, `${req.user.name} added you to ${title} in ${p.name}`, `/conversations.html?c=${id}`);
    res.status(201).json({ id, ...communityOut(p, req.user.id) });
  })
);

function groupFor(req, { lead = false } = {}) {
  const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
  if (!c || !c.project_id) throw httpError(404, 'Group not found.');
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(c.project_id);
  if (!isProjectMember(p.id, req.user.id)) throw httpError(403, 'You’re not on this project.');
  if (lead && p.owner_id !== req.user.id) throw httpError(403, 'Only the project lead can change this group.');
  return { c, p };
}

// Join a group in your project's community.
router.post(
  '/conversations/:id/join',
  requireAuth,
  route((req, res) => {
    const { c, p } = groupFor(req);
    if (c.kind !== 'group') throw httpError(400, 'You’re already in this chat.');
    db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(c.id, req.user.id);
    res.json(communityOut(p, req.user.id));
  })
);

// Leave a group (you stay in Announcements and General while you're on the project).
router.post(
  '/conversations/:id/leave',
  requireAuth,
  route((req, res) => {
    const { c, p } = groupFor(req);
    if (c.kind !== 'group') throw httpError(400, 'Everyone on the project stays in Announcements and General.');
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(c.id, req.user.id);
    res.json(communityOut(p, req.user.id));
  })
);

// The lead renames a group, changes its description, or sets who's in it.
router.patch(
  '/conversations/:id',
  requireAuth,
  route((req, res) => {
    const { c, p } = groupFor(req, { lead: true });
    if (c.kind !== 'group') throw httpError(400, 'Announcements and General can’t be renamed.');
    if (req.body.title !== undefined) {
      const t = clean(req.body.title, 60);
      if (!t) throw httpError(400, 'Name the group.');
      db.prepare('UPDATE conversations SET title = ? WHERE id = ?').run(t, c.id);
    }
    if (req.body.description !== undefined) db.prepare('UPDATE conversations SET description = ? WHERE id = ?').run(clean(req.body.description, 300), c.id);
    if (Array.isArray(req.body.member_ids)) {
      const ids = new Set([p.owner_id, ...req.body.member_ids.map(Number)].filter((u) => isProjectMember(p.id, u)));
      const before = new Set(db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(c.id).map((r) => r.user_id));
      for (const u of before) if (!ids.has(u)) db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(c.id, u);
      for (const u of ids)
        if (!before.has(u)) {
          db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(c.id, u);
          notify(u, `${req.user.name} added you to ${c.title} in ${p.name}`, `/conversations.html?c=${c.id}`);
        }
    }
    res.json(communityOut(p, req.user.id));
  })
);

router.delete(
  '/conversations/:id',
  requireAuth,
  route((req, res) => {
    const { c, p } = groupFor(req, { lead: true });
    if (c.kind !== 'group') throw httpError(400, 'Announcements and General can’t be deleted.');
    db.prepare('DELETE FROM conversations WHERE id = ?').run(c.id);
    res.json(communityOut(p, req.user.id));
  })
);

// ---- Notifications ----
router.get(
  '/notifications',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40')
      .all(req.user.id);
    const unread = db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user.id).c;
    markDelivered(req.user.id);
    const msgs = db
      .prepare(
        `SELECT COUNT(*) c FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
         JOIN conversations c ON c.id = m.conversation_id
         WHERE cm.user_id = ? AND m.user_id != ? AND m.created_at > cm.last_read_at
           AND NOT (c.status IN ('request', 'declined') AND c.requested_to = cm.user_id)`
      )
      .get(req.user.id, req.user.id).c;
    const requests = db
      .prepare("SELECT COUNT(*) c FROM conversations WHERE status = 'request' AND requested_to = ?")
      .get(req.user.id).c;
    res.json({ notifications: rows.map((n) => ({ ...n, is_read: !!n.is_read })), unread, unread_messages: msgs, message_requests: requests });
  })
);

router.post(
  '/notifications/read',
  requireAuth,
  route((req, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  })
);

// ---- Global search (command palette) ----
router.get(
  '/search',
  requireAuth,
  route((req, res) => {
    const q = clean(req.query.q, 80);
    if (!q) return res.json({ projects: [], tasks: [], people: [] });
    const like = `%${q}%`;
    const projects = db
      .prepare(
        `SELECT DISTINCT p.id, p.name, p.color FROM projects p LEFT JOIN project_members m ON m.project_id = p.id
         WHERE (p.owner_id = @uid OR m.user_id = @uid OR p.is_public = 1) AND p.name LIKE @like LIMIT 6`
      )
      .all({ uid: req.user.id, like });
    const tasks = db
      .prepare(
        `SELECT DISTINCT t.id, t.title, p.name AS project FROM tasks t JOIN projects p ON p.id = t.project_id
         LEFT JOIN project_members m ON m.project_id = p.id
         WHERE (p.owner_id = @uid OR m.user_id = @uid) AND t.title LIKE @like LIMIT 6`
      )
      .all({ uid: req.user.id, like });
    const people = db
      .prepare('SELECT id, name, handle, title, avatar_url, avatar_color FROM users WHERE name LIKE ? OR handle LIKE ? LIMIT 6')
      .all(like, like);
    res.json({ projects, tasks, people });
  })
);

module.exports = router;
