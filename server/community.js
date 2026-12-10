// Every project is a community, like WhatsApp Communities:
//   Announcements: everyone on the project reads it; only the project lead posts.
//   General: the whole team talks.
//   Groups: smaller chats the lead sets up (Cast, Crew, Post-production…) with chosen people.
const db = require('./db');

const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

// Make sure a project has its Announcements and General chats, with every member in both.
function ensureCommunity(projectId) {
  const p = one('SELECT id, name FROM projects WHERE id = ?', projectId);
  if (!p) return null;
  return db.transaction(() => {
    let general = one("SELECT id FROM conversations WHERE project_id = ? AND kind = 'general'", p.id);
    if (!general) {
      // Projects made before communities have one team chat: that becomes General.
      const old = one("SELECT id FROM conversations WHERE project_id = ? AND (kind = '' OR kind IS NULL) ORDER BY id LIMIT 1", p.id);
      if (old) {
        run("UPDATE conversations SET kind = 'general', title = 'General' WHERE id = ?", old.id);
        general = old;
      } else {
        general = { id: run("INSERT INTO conversations (title, project_id, kind) VALUES ('General', ?, 'general')", p.id).lastInsertRowid };
      }
    }
    let ann = one("SELECT id FROM conversations WHERE project_id = ? AND kind = 'announcements'", p.id);
    if (!ann) {
      ann = { id: run("INSERT INTO conversations (title, project_id, kind) VALUES ('Announcements', ?, 'announcements')", p.id).lastInsertRowid };
      run(
        'INSERT INTO messages (conversation_id, user_id, body) SELECT ?, owner_id, ? FROM projects WHERE id = ?',
        ann.id,
        `Welcome to ${p.name}! Important updates for everyone on the project will be posted here.`,
        p.id
      );
    }
    for (const c of [general.id, ann.id]) {
      run(
        'INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) SELECT ?, user_id FROM project_members WHERE project_id = ?',
        c,
        p.id
      );
    }
    return { general: general.id, announcements: ann.id };
  })();
}

// Someone joined the project: they join its Announcements and General.
function joinCommunity(projectId, userId) {
  const ids = ensureCommunity(projectId);
  if (!ids) return;
  for (const c of [ids.general, ids.announcements]) {
    run('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', c, userId);
  }
}

// Someone left or was removed: they leave every chat in the project's community.
function leaveCommunity(projectId, userId) {
  run('DELETE FROM conversation_members WHERE user_id = ? AND conversation_id IN (SELECT id FROM conversations WHERE project_id = ?)', userId, projectId);
}

// One-time upgrade of existing projects (fast; runs at startup).
function migrateAll() {
  for (const { id } of all('SELECT id FROM projects')) ensureCommunity(id);
  // Earlier welcome notes said "community"; they're simply projects now.
  run(
    `UPDATE messages SET body = REPLACE(REPLACE(body, 'Welcome to the ', 'Welcome to '), ' community! Important updates', '! Important updates')
     WHERE body LIKE 'Welcome to the % community! Important updates%'`
  );
}

module.exports = { ensureCommunity, joinCommunity, leaveCommunity, migrateAll };
