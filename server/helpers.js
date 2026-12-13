// Shared query helpers and permission checks.
const db = require('./db');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// Wraps a route handler so thrown errors become JSON responses.
function route(fn) {
  return (req, res, next) => {
    try {
      const out = fn(req, res, next);
      if (out && typeof out.catch === 'function') out.catch(next);
    } catch (e) {
      next(e);
    }
  };
}

function isMember(projectId, userId) {
  if (!userId) return false;
  const p = db.prepare('SELECT owner_id FROM projects WHERE id = ?').get(projectId);
  if (!p) return false;
  if (p.owner_id === userId) return true;
  return !!db
    .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
    .get(projectId, userId);
}

function getProjectOr404(id) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!p) throw httpError(404, 'Project not found.');
  return p;
}

function assertMember(projectId, user) {
  if (!user || !isMember(projectId, user.id)) {
    throw httpError(403, 'You are not a member of this project.');
  }
}

function getTaskOr404(id) {
  const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id);
  if (!t) throw httpError(404, 'Task not found.');
  return t;
}

function userBrief(id) {
  return db
    .prepare('SELECT id, name, handle, title, avatar_url, avatar_color FROM users WHERE id = ?')
    .get(id);
}

function taskAssignees(taskId) {
  return db
    .prepare(
      `SELECT u.id, u.name, u.handle, u.avatar_url, u.avatar_color
       FROM task_assignees a JOIN users u ON u.id = a.user_id WHERE a.task_id = ?`
    )
    .all(taskId);
}

function serializeTask(t) {
  return { ...t, dossier_initialized: !!t.dossier_initialized, assignees: taskAssignees(t.id) };
}

function projectStats(projectId) {
  const total = db.prepare('SELECT COUNT(*) c FROM tasks WHERE project_id = ?').get(projectId).c;
  const done = db
    .prepare("SELECT COUNT(*) c FROM tasks WHERE project_id = ? AND status = 'done'")
    .get(projectId).c;
  const members =
    db.prepare('SELECT COUNT(*) c FROM project_members WHERE project_id = ?').get(projectId).c;
  const phases = db.prepare('SELECT COUNT(*) c FROM phases WHERE project_id = ?').get(projectId).c;
  return { tasks: total, done, members, phases };
}

function notify(userId, text, link = '') {
  db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').run(
    userId,
    text,
    link
  );
  // Also to their phone, if they've turned notifications on.
  require('./push').onNotify(userId, text, link);
}

function clean(str, max = 2000) {
  if (str === undefined || str === null) return '';
  return String(str).trim().slice(0, max);
}

// A compact, read-only copy of a canvas page for thumbnails: positions, sizes,
// colours and the first few words of text. Keeps the list response small.
function canvasPreview(raw) {
  let d;
  try {
    d = JSON.parse(raw || '{}');
  } catch {
    return null;
  }
  const snip = (v, n) =>
    String(v || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);
  const nodes = (d.nodes || []).slice(0, 80).map((n) => ({
    id: n.id,
    type: n.type,
    x: Math.round(n.x || 0),
    y: Math.round(n.y || 0),
    w: Math.round(n.w || 100),
    h: Math.round(n.h || 80),
    color: n.color || undefined,
    title: snip(n.title, 40) || undefined,
    text: snip(n.body, 120) || undefined,
    url: n.type === 'image' && n.url ? n.url : undefined,
    host: n.type === 'link' && n.url ? safeHost(n.url) : undefined,
    items: n.type === 'checklist' ? (n.items || []).slice(0, 6).map((i) => ({ t: snip(i.text, 30), d: !!i.done })) : undefined,
  }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (d.edges || []).filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => [e.from, e.to]);
  return { nodes, edges };
}

function safeHost(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Adds `preview` (first canvas page) and `dossier_updated_at` to a task that has a dossier.
function withDossierPreview(t) {
  if (!t.dossier_initialized) return t;
  const pg = db.prepare('SELECT data FROM dossier_pages WHERE task_id = ? ORDER BY id LIMIT 1').get(t.id);
  const last = db.prepare('SELECT MAX(updated_at) u FROM dossier_pages WHERE task_id = ?').get(t.id).u;
  return { ...t, preview: pg ? canvasPreview(pg.data) : null, dossier_updated_at: last || t.updated_at };
}

// Count a view at most once per viewer per item every 30 minutes, and never for the
// owner or team (they open their own pages all day).
const recentViews = new Map();
function countView(table, id, req, skip = false) {
  if (skip) return;
  const who = (req.user && req.user.id) || req.ip || 'anon';
  const key = `${table}:${id}:${who}`;
  const now = Date.now();
  if (now - (recentViews.get(key) || 0) < 30 * 60 * 1000) return;
  recentViews.set(key, now);
  if (recentViews.size > 5000) for (const [k, t] of recentViews) if (now - t > 30 * 60 * 1000) recentViews.delete(k);
  db.prepare(`UPDATE ${table === 'works' ? 'works' : 'projects'} SET views = views + 1 WHERE id = ?`).run(id);
}

module.exports = {
  countView,
  withDossierPreview,
  httpError,
  route,
  isMember,
  getProjectOr404,
  assertMember,
  getTaskOr404,
  userBrief,
  taskAssignees,
  serializeTask,
  projectStats,
  notify,
  clean,
};
