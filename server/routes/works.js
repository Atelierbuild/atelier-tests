// Works: finished pieces people show in their gallery (a painting, a digital drawing,
// a short film, a design…), solo or with collaborators, made in or outside Atelier.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { route, httpError, clean, countView } = require('../helpers');

const router = express.Router();
const KINDS = ['Digital art', 'Painting', 'Illustration', 'Photography', '3D', 'Animation', 'Film & video', 'Graphic design', 'UI/UX', 'Music', 'Writing', 'Other'];
const GRADIENTS = ['plum', 'indigo', 'crimson', 'lagoon', 'sunset', 'teal', 'ember', 'forest', 'rose', 'aurora'];

const brief = (id) => db.prepare('SELECT id, name, handle, title, avatar_url, avatar_color FROM users WHERE id = ?').get(id);
function credits(workId) {
  return db
    .prepare(
      `SELECT c.id, c.role, c.name AS plain_name, u.id AS user_id, u.name, u.handle, u.avatar_url, u.avatar_color
       FROM work_credits c LEFT JOIN users u ON u.id = c.user_id WHERE c.work_id = ? ORDER BY c.id`
    )
    .all(workId)
    .map((c) =>
      c.user_id
        ? { role: c.role, user: { id: c.user_id, name: c.name, handle: c.handle, avatar_url: c.avatar_url, avatar_color: c.avatar_color } }
        : { role: c.role, name: c.plain_name }
    );
}
function workOut(w, full = false) {
  let images = [];
  try {
    images = JSON.parse(w.images || '[]');
  } catch {
    images = [];
  }
  const out = {
    id: w.id,
    title: w.title,
    kind: w.kind,
    cover_url: w.cover_url || images[0] || '',
    gradient: w.gradient,
    year: w.year,
    role: w.role,
    views: w.views,
    is_public: !!w.is_public,
    owner: brief(w.owner_id),
    credits: credits(w.id),
    created_at: w.created_at,
  };
  if (full) Object.assign(out, { description: w.description, images, link: w.link, tools: w.tools });
  return out;
}
function canSee(w, uid) {
  if (w.is_public) return true;
  if (!uid) return false;
  return w.owner_id === uid || !!db.prepare('SELECT 1 FROM work_credits WHERE work_id = ? AND user_id = ?').get(w.id, uid);
}
function getWork(id) {
  const w = db.prepare('SELECT * FROM works WHERE id = ?').get(id);
  if (!w) throw httpError(404, 'Work not found.');
  return w;
}
const cleanUrl = (v, field) => {
  let s = clean(v, 1000);
  if (!s) return '';
  if (s.startsWith('/uploads/')) return s;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error();
    return u.toString();
  } catch {
    throw httpError(400, `That ${field} doesn’t look like a valid link.`);
  }
};

// Collaborators: [{ handle } | { name }, role]. Handles that match an Atelier user are linked.
function saveCredits(workId, list) {
  db.prepare('DELETE FROM work_credits WHERE work_id = ?').run(workId);
  (Array.isArray(list) ? list : []).slice(0, 20).forEach((c) => {
    const role = clean(c.role, 60);
    const handle = clean(c.handle || '', 40).replace(/^@/, '');
    const u = handle ? db.prepare('SELECT id FROM users WHERE handle = ?').get(handle) : null;
    const name = clean(c.name, 80);
    if (!u && !name && !handle) return;
    db.prepare('INSERT INTO work_credits (work_id, user_id, name, role) VALUES (?, ?, ?, ?)').run(workId, u ? u.id : null, u ? '' : name || handle, role);
  });
}

function fields(body, partial) {
  const f = {};
  if (!partial || body.title !== undefined) {
    f.title = clean(body.title, 120);
    if (!f.title) throw httpError(400, 'Give your work a title.');
  }
  // One of the listed types, or the person's own words (chosen as "Other").
  if (body.kind !== undefined) {
    const k = clean(body.kind, 40);
    f.kind = KINDS.find((x) => x.toLowerCase() === k.toLowerCase()) || k || 'Other';
  }
  if (body.description !== undefined) f.description = clean(body.description, 3000);
  if (body.year !== undefined) f.year = clean(body.year, 12);
  if (body.role !== undefined) f.role = clean(body.role, 60);
  if (body.tools !== undefined) f.tools = clean(body.tools, 200);
  if (body.cover_url !== undefined) f.cover_url = cleanUrl(body.cover_url, 'cover image');
  if (body.link !== undefined) f.link = cleanUrl(body.link, 'link');
  if (body.images !== undefined) f.images = JSON.stringify((Array.isArray(body.images) ? body.images : []).slice(0, 12).map((u) => cleanUrl(u, 'image')).filter(Boolean));
  if (body.is_public !== undefined) f.is_public = body.is_public ? 1 : 0;
  if (body.gradient !== undefined) f.gradient = GRADIENTS.includes(body.gradient) ? body.gradient : 'plum';
  return f;
}

router.get('/works/kinds', (_req, res) => res.json({ kinds: KINDS }));

// Gallery feed: public works, newest first (or most viewed), with optional kind / search.
router.get(
  '/works',
  route((req, res) => {
    const q = clean(req.query.q, 80);
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : '';
    const sort = req.query.sort === 'popular' ? 'w.views DESC, w.id DESC' : 'w.id DESC';
    const rows = db
      .prepare(
        `SELECT w.* FROM works w JOIN users u ON u.id = w.owner_id
         WHERE w.is_public = 1 AND (@kind = '' OR w.kind = @kind OR (@kind = 'Other' AND w.kind NOT IN (${KINDS.filter((k) => k !== 'Other').map((k) => `'${k}'`).join(', ')})))
         AND (@q = '' OR w.title LIKE @like OR w.kind LIKE @like OR w.tools LIKE @like OR u.name LIKE @like)
         ORDER BY ${sort} LIMIT 300`
      )
      .all({ q, kind, like: `%${q}%` });
    // Same people filters as the Creators tab: fits your open roles and/or near you.
    const tf = require('../talent').talentFilter(req.user, req.query);
    const list = (tf ? rows.filter((w) => tf.ok(w.owner_id)) : rows).slice(0, 80);
    res.json({ works: list.map((w) => workOut(w)), need_location: tf ? tf.needLocation : false });
  })
);

router.get(
  '/works/:id',
  route((req, res) => {
    const w = getWork(req.params.id);
    const uid = req.user && req.user.id;
    if (!canSee(w, uid)) throw httpError(404, 'Work not found.');
    countView('works', w.id, req, uid === w.owner_id);
    const more = db
      .prepare('SELECT * FROM works WHERE owner_id = ? AND id != ? AND is_public = 1 ORDER BY views DESC, id DESC LIMIT 6')
      .all(w.owner_id, w.id);
    res.json({ work: workOut(getWork(w.id), true), is_owner: uid === w.owner_id, more: more.map((m) => workOut(m)) });
  })
);

router.post(
  '/works',
  requireAuth,
  route((req, res) => {
    const f = fields(req.body, false);
    if (!f.gradient) f.gradient = GRADIENTS[Math.floor(Math.random() * GRADIENTS.length)];
    const keys = Object.keys(f);
    const info = db
      .prepare(`INSERT INTO works (owner_id, ${keys.join(', ')}) VALUES (@owner_id, ${keys.map((k) => '@' + k).join(', ')})`)
      .run({ owner_id: req.user.id, ...f });
    saveCredits(info.lastInsertRowid, req.body.credits);
    res.status(201).json({ work: workOut(getWork(info.lastInsertRowid), true) });
  })
);

router.patch(
  '/works/:id',
  requireAuth,
  route((req, res) => {
    const w = getWork(req.params.id);
    if (w.owner_id !== req.user.id) throw httpError(403, 'Only the person who added this work can edit it.');
    const f = fields(req.body, true);
    const keys = Object.keys(f);
    if (keys.length) db.prepare(`UPDATE works SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...f, id: w.id });
    if (req.body.credits !== undefined) saveCredits(w.id, req.body.credits);
    res.json({ work: workOut(getWork(w.id), true) });
  })
);

router.delete(
  '/works/:id',
  requireAuth,
  route((req, res) => {
    const w = getWork(req.params.id);
    if (w.owner_id !== req.user.id) throw httpError(403, 'Only the person who added this work can delete it.');
    db.prepare('DELETE FROM works WHERE id = ?').run(w.id);
    res.json({ ok: true });
  })
);

module.exports = { router, workOut, KINDS };
