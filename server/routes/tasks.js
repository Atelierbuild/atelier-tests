const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { buildTemplate, TEMPLATES } = require('../templates');
const {
  route,
  httpError,
  clean,
  getProjectOr404,
  assertMember,
  getTaskOr404,
  serializeTask,
  userBrief,
  notify,
  withDossierPreview,
} = require('../helpers');

const router = express.Router();
const STATUSES = ['todo', 'in_progress', 'review', 'done'];
const APPROVALS = ['none', 'pending', 'approved', 'changes'];
const GRADIENTS = ['teal', 'plum', 'rose', 'indigo', 'sunset', 'forest'];

function taskWithContext(t) {
  const p = db.prepare('SELECT id, name, color FROM projects WHERE id = ?').get(t.project_id);
  const ph = t.phase_id ? db.prepare('SELECT id, name FROM phases WHERE id = ?').get(t.phase_id) : null;
  return { ...serializeTask(t), project: p, phase: ph };
}

// Tasks across all my projects that are not done (Home "Pending tasks", Projects page, Upcoming tasks).
router.get(
  '/tasks/pending',
  requireAuth,
  route((req, res) => {
    const mine = req.query.mine === '1';
    const done = req.query.done === '1';
    const rows = db
      .prepare(
        `SELECT DISTINCT t.* FROM tasks t
         JOIN projects p ON p.id = t.project_id
         LEFT JOIN project_members m ON m.project_id = p.id
         ${mine ? 'JOIN task_assignees a ON a.task_id = t.id AND a.user_id = @uid' : ''}
         WHERE (p.owner_id = @uid OR m.user_id = @uid) AND ${done ? "t.status = 'done'" : "t.status != 'done'"}
         ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date, t.updated_at DESC
         LIMIT 60`
      )
      .all({ uid: req.user.id });
    res.json({ tasks: rows.map(taskWithContext).map(withDossierPreview) });
  })
);



router.post(
  '/projects/:id/tasks',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const title = clean(req.body.title, 120);
    if (!title) throw httpError(400, 'Give the task a title.');
    let phaseId = req.body.phase_id ? Number(req.body.phase_id) : null;
    if (phaseId && !db.prepare('SELECT 1 FROM phases WHERE id = ? AND project_id = ?').get(phaseId, p.id)) {
      throw httpError(400, 'That phase is not part of this project.');
    }
    // No phase given: use the project's first phase so the task shows on the timeline.
    if (!phaseId) {
      const first = db.prepare('SELECT id FROM phases WHERE project_id = ? ORDER BY position, id LIMIT 1').get(p.id);
      if (first) phaseId = first.id;
    }
    const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 n FROM tasks WHERE project_id = ?').get(p.id).n;
    const info = db
      .prepare(
        `INSERT INTO tasks (project_id, phase_id, title, description, due_date, gradient, position, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        p.id,
        phaseId,
        title,
        clean(req.body.description, 4000),
        req.body.due_date || null,
        GRADIENTS[pos % GRADIENTS.length],
        pos,
        req.user.id
      );
    const ids = Array.isArray(req.body.assignees) ? req.body.assignees : [];
    setAssignees(info.lastInsertRowid, ids, p, req.user);
    res.status(201).json({ task: taskWithContext(getTaskOr404(info.lastInsertRowid)) });
  })
);

router.get(
  '/tasks/:id',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    res.json({ task: taskWithContext(t) });
  })
);

router.patch(
  '/tasks/:id',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const updates = {};
    if (req.body.title !== undefined) {
      updates.title = clean(req.body.title, 120);
      if (!updates.title) throw httpError(400, 'Task title cannot be empty.');
    }
    if (req.body.description !== undefined) updates.description = clean(req.body.description, 4000);
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) throw httpError(400, 'Unknown status.');
      updates.status = req.body.status;
    }
    if (req.body.due_date !== undefined) updates.due_date = req.body.due_date || null;
    if (req.body.phase_id !== undefined) updates.phase_id = req.body.phase_id ? Number(req.body.phase_id) : null;
    if (req.body.position !== undefined) updates.position = Number(req.body.position) || 0;
    if (req.body.cover_url !== undefined) updates.cover_url = clean(req.body.cover_url, 500);
    const keys = Object.keys(updates);
    if (keys.length) {
      db.prepare(
        `UPDATE tasks SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`
      ).run({ ...updates, id: t.id });
    }
    if (Array.isArray(req.body.assignees)) {
      setAssignees(t.id, req.body.assignees, getProjectOr404(t.project_id), req.user);
    }
    res.json({ task: taskWithContext(getTaskOr404(t.id)) });
  })
);

router.delete(
  '/tasks/:id',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(t.id);
    res.json({ ok: true });
  })
);

function setAssignees(taskId, ids, project, actor) {
  const before = new Set(db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(taskId).map((r) => r.user_id));
  db.prepare('DELETE FROM task_assignees WHERE task_id = ?').run(taskId);
  const task = db.prepare('SELECT title FROM tasks WHERE id = ?').get(taskId);
  for (const raw of ids.slice(0, 12)) {
    const uid = Number(raw);
    const member =
      uid === project.owner_id ||
      db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(project.id, uid);
    if (!member) continue;
    db.prepare('INSERT OR IGNORE INTO task_assignees (task_id, user_id) VALUES (?, ?)').run(taskId, uid);
    if (!before.has(uid) && uid !== actor.id) {
      notify(uid, `${actor.name} assigned you to “${task.title}”`, `/dossier.html?task=${taskId}`);
    }
  }
}

// ---- Approvals ----
router.post(
  '/tasks/:id/approval',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const map = { request: 'pending', approve: 'approved', changes: 'changes', clear: 'none' };
    const next = map[req.body.action];
    if (!next) throw httpError(400, 'Unknown approval action.');
    const p = getProjectOr404(t.project_id);
    if ((next === 'approved' || next === 'changes') && p.owner_id !== req.user.id) {
      throw httpError(403, 'Only the project lead can approve or request changes.');
    }
    const status = next === 'approved' ? 'done' : next === 'pending' ? 'review' : next === 'changes' ? 'in_progress' : t.status;
    db.prepare("UPDATE tasks SET approval = ?, status = ?, updated_at = datetime('now') WHERE id = ?").run(next, status, t.id);
    if (next === 'pending' && p.owner_id !== req.user.id) {
      notify(p.owner_id, `${req.user.name} requested approval on “${t.title}”`, `/project.html?id=${p.id}&tab=approvals`);
    }
    if (next === 'approved' || next === 'changes') {
      const verb = next === 'approved' ? 'approved' : 'requested changes on';
      for (const a of db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(t.id)) {
        if (a.user_id !== req.user.id) notify(a.user_id, `${req.user.name} ${verb} “${t.title}”`, `/dossier.html?task=${t.id}`);
      }
    }
    res.json({ task: taskWithContext(getTaskOr404(t.id)) });
  })
);

router.get(
  '/projects/:id/approvals',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const rows = db
      .prepare("SELECT * FROM tasks WHERE project_id = ? AND approval != 'none' ORDER BY updated_at DESC")
      .all(p.id);
    const links = (taskId) => db.prepare('SELECT * FROM deliverables WHERE task_id = ? ORDER BY id DESC').all(taskId).map(deliverableRow);
    res.json({ tasks: rows.map((t) => ({ ...taskWithContext(t), deliverables: links(t.id) })), can_approve: p.owner_id === req.user.id });
  })
);

// Every deliverable link in a project, newest first, with its task.
router.get(
  '/projects/:id/deliverables',
  requireAuth,
  route((req, res) => {
    const p = getProjectOr404(req.params.id);
    assertMember(p.id, req.user);
    const rows = db
      .prepare(
        `SELECT d.*, t.title AS task_title, t.status AS task_status, t.approval AS task_approval, ph.name AS phase_name
         FROM deliverables d JOIN tasks t ON t.id = d.task_id LEFT JOIN phases ph ON ph.id = t.phase_id
         WHERE t.project_id = ? ORDER BY d.id DESC`
      )
      .all(p.id);
    res.json({ deliverables: rows.map(deliverableRow) });
  })
);

// ---- Dossier ----
function pageList(taskId) {
  return db
    .prepare(
      `SELECT d.id, d.name, d.updated_at, d.created_by, u.name AS creator
       FROM dossier_pages d LEFT JOIN users u ON u.id = d.created_by
       WHERE d.task_id = ? ORDER BY d.id`
    )
    .all(taskId);
}

router.get(
  '/tasks/:id/dossier',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    res.json({
      task: taskWithContext(t),
      initialized: !!t.dossier_initialized,
      pages: pageList(t.id),
      templates: Object.entries(TEMPLATES).map(([key, v]) => ({ key, label: v.label })),
    });
  })
);

// ---- Dossier templates (used by the setup screen previews and the canvas Add menu) ----
router.get(
  '/dossier/templates',
  requireAuth,
  route((_req, res) => {
    res.json({
      templates: Object.entries(TEMPLATES)
        .filter(([k]) => k !== 'blank')
        .map(([key, t]) => {
          const { nodes, edges } = buildTemplate(key);
          return { key, label: t.label, data: { nodes, edges } };
        }),
    });
  })
);

// ---- Deliverable links ----
function deliverableRow(d) {
  const u = d.created_by ? db.prepare('SELECT id, name, handle, avatar_color, avatar_url FROM users WHERE id = ?').get(d.created_by) : null;
  return { ...d, user: u || null };
}
function cleanUrl(v) {
  let s = String(v || '').trim();
  if (!s) throw httpError(400, 'Add the link to your deliverable.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    throw httpError(400, 'That doesn’t look like a valid link.');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw httpError(400, 'Links must start with http or https.');
  return u.toString().slice(0, 2000);
}

router.get(
  '/tasks/:id/deliverables',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const rows = db.prepare('SELECT * FROM deliverables WHERE task_id = ? ORDER BY id DESC').all(t.id);
    res.json({ deliverables: rows.map(deliverableRow) });
  })
);

router.post(
  '/tasks/:id/deliverables',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const url = cleanUrl(req.body.url);
    const title = clean(req.body.title, 120) || new URL(url).hostname.replace(/^www\./, '');
    const info = db
      .prepare('INSERT INTO deliverables (task_id, title, url, note, created_by) VALUES (?, ?, ?, ?, ?)')
      .run(t.id, title, url, clean(req.body.note, 500) || '', req.user.id);
    db.prepare("UPDATE tasks SET updated_at = datetime('now') WHERE id = ?").run(t.id);
    res.status(201).json({ deliverable: deliverableRow(db.prepare('SELECT * FROM deliverables WHERE id = ?').get(info.lastInsertRowid)) });
  })
);

router.delete(
  '/deliverables/:id',
  requireAuth,
  route((req, res) => {
    const d = db.prepare('SELECT * FROM deliverables WHERE id = ?').get(req.params.id);
    if (!d) throw httpError(404, 'Deliverable not found.');
    const t = getTaskOr404(d.task_id);
    assertMember(t.project_id, req.user);
    db.prepare('DELETE FROM deliverables WHERE id = ?').run(d.id);
    res.json({ ok: true });
  })
);

// Deliverable links across every project I'm on (Projects → Deliverables).
router.get(
  '/deliverables',
  requireAuth,
  route((req, res) => {
    const rows = db
      .prepare(
        `SELECT DISTINCT d.*, t.title AS task_title, t.project_id, p.name AS project_name, p.color AS project_color
         FROM deliverables d JOIN tasks t ON t.id = d.task_id JOIN projects p ON p.id = t.project_id
         LEFT JOIN project_members m ON m.project_id = p.id
         WHERE p.owner_id = @uid OR m.user_id = @uid
         ORDER BY d.id DESC LIMIT 100`
      )
      .all({ uid: req.user.id });
    res.json({ deliverables: rows.map(deliverableRow) });
  })
);

router.post(
  '/tasks/:id/dossier/init',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const key = TEMPLATES[req.body.template] ? req.body.template : 'blank';
    let page;
    db.transaction(() => {
      const first = req.user.name.split(' ')[0];
      const info = db
        .prepare('INSERT INTO dossier_pages (task_id, name, data, created_by) VALUES (?, ?, ?, ?)')
        .run(t.id, `${first}’s Page`, JSON.stringify(buildTemplate(key)), req.user.id);
      db.prepare("UPDATE tasks SET dossier_initialized = 1, dossier_template = ?, status = CASE WHEN status = 'todo' THEN 'in_progress' ELSE status END, updated_at = datetime('now') WHERE id = ?").run(key, t.id);
      page = info.lastInsertRowid;
    })();
    res.status(201).json({ page_id: page, pages: pageList(t.id) });
  })
);

router.post(
  '/tasks/:id/dossier/pages',
  requireAuth,
  route((req, res) => {
    const t = getTaskOr404(req.params.id);
    assertMember(t.project_id, req.user);
    const name = clean(req.body.name, 60) || `${req.user.name.split(' ')[0]}’s Page`;
    // A page can start with content (e.g. edits made offline that are kept as a copy).
    let data = buildTemplate(req.body.template || 'blank');
    if (req.body.data && Array.isArray(req.body.data.nodes) && Array.isArray(req.body.data.edges)) {
      if (JSON.stringify(req.body.data).length > 2_000_000) throw httpError(413, 'This page is too large to save.');
      data = { nodes: req.body.data.nodes, edges: req.body.data.edges };
    }
    const info = db
      .prepare('INSERT INTO dossier_pages (task_id, name, data, created_by) VALUES (?, ?, ?, ?)')
      .run(t.id, name, JSON.stringify(data), req.user.id);
    db.prepare('UPDATE tasks SET dossier_initialized = 1 WHERE id = ?').run(t.id);
    res.status(201).json({ page_id: info.lastInsertRowid, pages: pageList(t.id) });
  })
);

function getPage(id, user) {
  const pg = db.prepare('SELECT * FROM dossier_pages WHERE id = ?').get(id);
  if (!pg) throw httpError(404, 'Page not found.');
  const t = getTaskOr404(pg.task_id);
  assertMember(t.project_id, user);
  return { pg, t };
}

router.get(
  '/dossier/pages/:id',
  requireAuth,
  route((req, res) => {
    const { pg } = getPage(req.params.id, req.user);
    res.json({ page: { ...pg, data: JSON.parse(pg.data) } });
  })
);

router.put(
  '/dossier/pages/:id',
  requireAuth,
  route((req, res) => {
    const { pg } = getPage(req.params.id, req.user);
    // Syncing edits made offline: if the page changed since that copy was taken, say so
    // instead of overwriting someone else's work.
    if (req.body.base !== undefined && req.body.base !== pg.updated_at) {
      return res.status(409).json({ error: 'This page changed while you were offline.', code: 'conflict', updated_at: pg.updated_at });
    }
    const updates = {};
    if (req.body.data !== undefined) {
      const json = JSON.stringify(req.body.data);
      if (json.length > 2_000_000) throw httpError(413, 'This page is too large to save.');
      updates.data = json;
    }
    if (req.body.name !== undefined) {
      updates.name = clean(req.body.name, 60);
      if (!updates.name) throw httpError(400, 'Page name cannot be empty.');
    }
    const keys = Object.keys(updates);
    if (keys.length) {
      db.prepare(
        `UPDATE dossier_pages SET ${keys.map((k) => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`
      ).run({ ...updates, id: pg.id });
      db.prepare("UPDATE tasks SET updated_at = datetime('now') WHERE id = ?").run(pg.task_id);
    }
    res.json({ ok: true, updated_at: db.prepare('SELECT updated_at FROM dossier_pages WHERE id = ?').get(pg.id).updated_at });
  })
);

router.delete(
  '/dossier/pages/:id',
  requireAuth,
  route((req, res) => {
    const { pg } = getPage(req.params.id, req.user);
    const count = db.prepare('SELECT COUNT(*) c FROM dossier_pages WHERE task_id = ?').get(pg.task_id).c;
    if (count <= 1) throw httpError(400, 'A dossier needs at least one page.');
    db.prepare('DELETE FROM dossier_pages WHERE id = ?').run(pg.id);
    res.json({ pages: pageList(pg.task_id) });
  })
);

// Comments on a dossier page
router.get(
  '/dossier/pages/:id/comments',
  requireAuth,
  route((req, res) => {
    const { pg } = getPage(req.params.id, req.user);
    const rows = db
      .prepare('SELECT * FROM dossier_comments WHERE page_id = ? ORDER BY created_at')
      .all(pg.id)
      .map((c) => ({ ...c, resolved: !!c.resolved, user: userBrief(c.user_id) }));
    res.json({ comments: rows });
  })
);

router.post(
  '/dossier/pages/:id/comments',
  requireAuth,
  route((req, res) => {
    const { pg, t } = getPage(req.params.id, req.user);
    const body = clean(req.body.body, 2000);
    if (!body) throw httpError(400, 'Write a comment first.');
    const info = db
      .prepare('INSERT INTO dossier_comments (page_id, user_id, body, x, y) VALUES (?, ?, ?, ?, ?)')
      .run(pg.id, req.user.id, body, Number(req.body.x) || 0, Number(req.body.y) || 0);
    for (const a of db.prepare('SELECT user_id FROM task_assignees WHERE task_id = ?').all(t.id)) {
      if (a.user_id !== req.user.id) notify(a.user_id, `${req.user.name} commented on “${t.title}”`, `/dossier.html?task=${t.id}`);
    }
    const c = db.prepare('SELECT * FROM dossier_comments WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ comment: { ...c, resolved: false, user: userBrief(c.user_id) } });
  })
);

router.patch(
  '/dossier/comments/:id',
  requireAuth,
  route((req, res) => {
    const c = db.prepare('SELECT * FROM dossier_comments WHERE id = ?').get(req.params.id);
    if (!c) throw httpError(404, 'Comment not found.');
    getPage(c.page_id, req.user);
    db.prepare('UPDATE dossier_comments SET resolved = ? WHERE id = ?').run(req.body.resolved ? 1 : 0, c.id);
    res.json({ ok: true });
  })
);

router.delete(
  '/dossier/comments/:id',
  requireAuth,
  route((req, res) => {
    const c = db.prepare('SELECT * FROM dossier_comments WHERE id = ?').get(req.params.id);
    if (!c) throw httpError(404, 'Comment not found.');
    getPage(c.page_id, req.user);
    if (c.user_id !== req.user.id) throw httpError(403, 'You can only delete your own comments.');
    db.prepare('DELETE FROM dossier_comments WHERE id = ?').run(c.id);
    res.json({ ok: true });
  })
);

module.exports = router;
