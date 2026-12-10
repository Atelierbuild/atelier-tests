const express = require('express');
const db = require('../db');
const { requireAuth, publicUser } = require('../auth');
const { route, httpError, clean, userBrief, projectStats, isMember } = require('../helpers');
const { workOut } = require('./works');
const { talentFilter } = require('../talent');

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
  return {
    id: c.id,
    title: c.title || (others[0] ? others[0].name : 'Just you'),
    is_group: !!c.project_id || others.length > 1,
    project_id: c.project_id,
    people: people.map(({ last_read_at, ...p }) => p),
    other: others[0] || null,
    last,
    unread,
  };
}

router.get(
  '/conversations',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT MAX(created_at) FROM messages WHERE conversation_id = c.id) AS last_at
         FROM conversations c JOIN conversation_members cm ON cm.conversation_id = c.id
         WHERE cm.user_id = ? ORDER BY last_at DESC NULLS LAST, c.id DESC`
      )
      .all(req.user.id);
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
    const info = db.prepare('INSERT INTO conversations (title) VALUES (?)').run('');
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id) VALUES (?, ?), (?, ?)').run(
      info.lastInsertRowid,
      req.user.id,
      info.lastInsertRowid,
      other.id
    );
    res.status(201).json({ id: info.lastInsertRowid });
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
    if (!after || msgs.length) {
      db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(c.id, req.user.id);
    }
    res.json({ conversation: convSummary(c, req.user.id), messages: msgs });
  })
);

router.post(
  '/conversations/:id/messages',
  requireAuth,
  route((req, res) => {
    const c = assertInConv(req.params.id, req.user.id);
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
    const info = db
      .prepare('INSERT INTO messages (conversation_id, user_id, body, kind, media_url, meta) VALUES (?, ?, ?, ?, ?, ?)')
      .run(c.id, req.user.id, body, kind, media, meta);
    db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?").run(c.id, req.user.id);
    const m = db
      .prepare('SELECT m.*, u.name, u.avatar_url, u.avatar_color FROM messages m JOIN users u ON u.id = m.user_id WHERE m.id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ message: m });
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
    const msgs = db
      .prepare(
        `SELECT COUNT(*) c FROM messages m JOIN conversation_members cm ON cm.conversation_id = m.conversation_id
         WHERE cm.user_id = ? AND m.user_id != ? AND m.created_at > cm.last_read_at`
      )
      .get(req.user.id, req.user.id).c;
    res.json({ notifications: rows.map((n) => ({ ...n, is_read: !!n.is_read })), unread, unread_messages: msgs });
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
