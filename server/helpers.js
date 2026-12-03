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
}

function clean(str, max = 2000) {
  if (str === undefined || str === null) return '';
  return String(str).trim().slice(0, max);
}

module.exports = {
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
