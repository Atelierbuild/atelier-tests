// Database connection and schema, using the SQLite engine built into Node.js (node:sqlite).
// No native packages to compile, so `npm install` works on any machine with Node 22.13+.
const path = require('path');
const fs = require('fs');

// Hide Node's one-line "SQLite is experimental" notice; everything else still prints.
const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...args) => {
  if (String(warning).includes('SQLite is an experimental feature')) return;
  return emitWarning.call(process, warning, ...args);
};
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'atelier.db'));
// WAL lets reads continue while a write happens; NORMAL sync is safe with WAL and much faster;
// busy_timeout makes a second writer wait briefly instead of failing; a bigger page cache and
// memory-mapped reads keep hot data in RAM.
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = NORMAL');
db.exec('PRAGMA busy_timeout = 5000');
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA cache_size = -64000'); // ~64 MB
db.exec('PRAGMA mmap_size = 268435456'); // 256 MB
db.exec('PRAGMA temp_store = MEMORY');

// Run a function inside a transaction: db.transaction(fn)(...args)
// Nested calls use savepoints, so helpers that need a transaction can be called from inside another.
let depth = 0;
db.transaction = (fn) => (...args) => {
  const sp = `sp${depth}`;
  db.exec(depth ? `SAVEPOINT ${sp}` : 'BEGIN');
  depth++;
  try {
    const result = fn(...args);
    depth--;
    db.exec(depth ? `RELEASE ${sp}` : 'COMMIT');
    return result;
  } catch (e) {
    depth--;
    db.exec(depth ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
    throw e;
  }
};

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  handle TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  title TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  avatar_color TEXT DEFAULT '#6366f1',
  role_field TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT DEFAULT '',
  category TEXT DEFAULT 'Film',
  description TEXT DEFAULT '',
  logline TEXT DEFAULT '',
  team_name TEXT DEFAULT '',
  color TEXT DEFAULT '#f5b301',
  cover_url TEXT DEFAULT '',
  gradient TEXT DEFAULT 'indigo',
  year TEXT DEFAULT '',
  duration_days INTEGER DEFAULT 0,
  is_public INTEGER DEFAULT 0,
  notes TEXT DEFAULT '[]',
  methodology TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS project_members (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'Member',
  PRIMARY KEY (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS open_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  share TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS role_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role_id INTEGER NOT NULL REFERENCES open_roles(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(role_id, user_id)
);

CREATE TABLE IF NOT EXISTS moodboard_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT DEFAULT '',
  url TEXT DEFAULT '',
  gradient TEXT DEFAULT '',
  position INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS phases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  position INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  status TEXT DEFAULT 'todo',
  approval TEXT DEFAULT 'none',
  due_date TEXT,
  cover_url TEXT DEFAULT '',
  gradient TEXT DEFAULT '',
  position INTEGER DEFAULT 0,
  dossier_initialized INTEGER DEFAULT 0,
  dossier_template TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS task_assignees (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, user_id)
);

CREATE TABLE IF NOT EXISTS dossier_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT DEFAULT '{"nodes":[],"edges":[],"view":{"x":0,"y":0,"zoom":1}}',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS dossier_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL REFERENCES dossier_pages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  x REAL DEFAULT 0,
  y REAL DEFAULT 0,
  resolved INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS deliverables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Finished pieces shown in galleries: art, films, designs… made in or outside Atelier.
CREATE TABLE IF NOT EXISTS works (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  kind TEXT DEFAULT 'Digital art',
  description TEXT DEFAULT '',
  cover_url TEXT DEFAULT '',
  images TEXT DEFAULT '[]',
  link TEXT DEFAULT '',
  year TEXT DEFAULT '',
  role TEXT DEFAULT '',
  tools TEXT DEFAULT '',
  gradient TEXT DEFAULT 'plum',
  views INTEGER DEFAULT 0,
  is_public INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Collaborators on a work: an Atelier user, or just a name for people not on Atelier.
CREATE TABLE IF NOT EXISTS work_credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name TEXT DEFAULT '',
  role TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT DEFAULT '',
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  link TEXT DEFAULT '',
  is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gallery_saves (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, project_id)
);

CREATE TABLE IF NOT EXISTS follows (
  follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (follower_id, followee_id)
);

CREATE TABLE IF NOT EXISTS spring_fields (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  gradient TEXT DEFAULT 'indigo',
  icon TEXT DEFAULT 'film'
);

CREATE TABLE IF NOT EXISTS spring_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  field_id INTEGER NOT NULL REFERENCES spring_fields(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  video_count INTEGER DEFAULT 0,
  project_count INTEGER DEFAULT 0,
  gradient TEXT DEFAULT 'teal',
  position INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS spring_resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lesson_id INTEGER NOT NULL REFERENCES spring_lessons(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT DEFAULT '',
  url TEXT DEFAULT '',
  gradient TEXT DEFAULT 'teal'
);

CREATE TABLE IF NOT EXISTS spring_progress (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id INTEGER NOT NULL REFERENCES spring_lessons(id) ON DELETE CASCADE,
  completed_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE IF NOT EXISTS user_fields (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field_id INTEGER NOT NULL REFERENCES spring_fields(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, field_id)
);

CREATE TABLE IF NOT EXISTS storm_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  ideas TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// ---- Additive migrations for databases created by earlier versions ----
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('users', 'banner_url', "TEXT DEFAULT ''");
addColumn('users', 'banner_gradient', "TEXT DEFAULT ''"); // lava colour for the profile banner
addColumn('users', 'location', "TEXT DEFAULT ''");
addColumn('users', 'website', "TEXT DEFAULT ''");
// City and country kept apart so the gallery can find people nearby; location stays "City, Country".
addColumn('users', 'city', "TEXT DEFAULT ''");
addColumn('users', 'country', "TEXT DEFAULT ''");
for (const u of db.prepare("SELECT id, location FROM users WHERE location != '' AND city = '' AND country = ''").all()) {
  const parts = u.location.split(',').map((x) => x.trim()).filter(Boolean);
  db.prepare('UPDATE users SET city = ?, country = ? WHERE id = ?').run(parts.length > 1 ? parts[0] : '', parts.length ? parts[parts.length - 1] : '', u.id);
}

// Messages can carry a photo or a voice note as well as text.
addColumn('messages', 'kind', "TEXT DEFAULT 'text'"); // text | image | voice
addColumn('messages', 'media_url', "TEXT DEFAULT ''");
addColumn('messages', 'meta', "TEXT DEFAULT ''"); // JSON: { w, h } for photos, { duration, peaks } for voice

// Project communities: '' = a direct or ad-hoc group chat; general / announcements / group = a project's chats.
addColumn('conversations', 'kind', "TEXT DEFAULT ''");
addColumn('conversations', 'description', "TEXT DEFAULT ''");
addColumn('conversations', 'created_by', 'INTEGER');
// Read receipts: the newest message each person's app has received, and the newest they've seen.
addColumn('conversation_members', 'delivered_id', 'INTEGER DEFAULT 0');
addColumn('conversation_members', 'read_id', 'INTEGER DEFAULT 0');
// Pinned messages (per chat, shown to everyone) and starred messages (per person, private).
db.exec(`
CREATE TABLE IF NOT EXISTS message_pins (
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  pinned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (conversation_id, message_id)
);
CREATE TABLE IF NOT EXISTS message_stars (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX IF NOT EXISTS idx_message_stars_msg ON message_stars(message_id);
-- Blocking: the blocked person can't message or call you, and can't start a new chat.
CREATE TABLE IF NOT EXISTS user_blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE TABLE IF NOT EXISTS user_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id INTEGER,
  reason TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
`);
// Message requests: a chat a stranger starts waits in the other person's Requests until they accept.
addColumn('conversations', 'status', "TEXT DEFAULT ''"); // '' accepted | request | declined
addColumn('conversations', 'requested_to', 'INTEGER');
// Who can reach you. dm_policy: requests (strangers land in Requests) | connections (only people you know).
// call_policy: chats (anyone in a chat you've accepted) | connections (people you work with) | off.
addColumn('users', 'dm_policy', "TEXT DEFAULT 'requests'");
addColumn('users', 'call_policy', "TEXT DEFAULT 'chats'");

// Someone joining a chat only counts for messages sent after they joined.
db.exec(`CREATE TRIGGER IF NOT EXISTS receipts_on_join AFTER INSERT ON conversation_members BEGIN
  UPDATE conversation_members SET
    delivered_id = (SELECT COALESCE(MAX(id), 0) FROM messages WHERE conversation_id = NEW.conversation_id),
    read_id = (SELECT COALESCE(MAX(id), 0) FROM messages WHERE conversation_id = NEW.conversation_id)
  WHERE conversation_id = NEW.conversation_id AND user_id = NEW.user_id;
END;`);
// Existing members start fully caught up, so old messages don't show as unseen.
if (!db.prepare("SELECT 1 FROM conversation_members WHERE read_id > 0 LIMIT 1").get()) {
  db.exec(`UPDATE conversation_members SET
    delivered_id = (SELECT COALESCE(MAX(id), 0) FROM messages m WHERE m.conversation_id = conversation_members.conversation_id),
    read_id = (SELECT COALESCE(MAX(id), 0) FROM messages m WHERE m.conversation_id = conversation_members.conversation_id AND m.created_at <= conversation_members.last_read_at)`);
}

// Asking someone to join your project (optionally for one of its open roles).
db.exec(`
CREATE TABLE IF NOT EXISTS project_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  role_id INTEGER REFERENCES open_roles(id) ON DELETE SET NULL,
  role_title TEXT DEFAULT '',
  from_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now')),
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_invites_to ON project_invites(to_user, status);
`);
addColumn('projects', 'views', 'INTEGER DEFAULT 0');
// Finished projects get the complete showcase look; showcase_tasks lets visitors see
// every completed task and who did it.
addColumn('projects', 'finished', 'INTEGER DEFAULT 0');
addColumn('projects', 'showcase_tasks', 'INTEGER DEFAULT 0');

// ---- Spring: AI-built paths, real videos, groups, experience levels ----
addColumn('spring_fields', 'custom', 'INTEGER DEFAULT 0');
addColumn('spring_fields', 'created_by', 'INTEGER');
addColumn('spring_fields', 'summary', "TEXT DEFAULT ''");
addColumn('spring_fields', 'status', "TEXT DEFAULT 'ready'"); // ready | generating | failed
addColumn('spring_fields', 'error', "TEXT DEFAULT ''");
addColumn('spring_lessons', 'topics', "TEXT DEFAULT '[]'");
addColumn('spring_lessons', 'level', "TEXT DEFAULT 'beginner'");
addColumn('spring_resources', 'query', "TEXT DEFAULT ''");
addColumn('spring_resources', 'video_id', "TEXT DEFAULT ''");
addColumn('spring_resources', 'channel', "TEXT DEFAULT ''");
addColumn('spring_resources', 'thumb', "TEXT DEFAULT ''");
addColumn('spring_resources', 'looked_up', 'INTEGER DEFAULT 0');
// Experience level on every role: open roles and team members.
addColumn('open_roles', 'level', "TEXT DEFAULT 'beginner'");
addColumn('open_roles', 'share_pct', 'REAL DEFAULT 0');
addColumn('open_roles', 'pay', "TEXT DEFAULT ''");
addColumn('project_members', 'level', "TEXT DEFAULT ''");
addColumn('project_members', 'terms', "TEXT DEFAULT ''");
addColumn('role_applications', 'via_spring', 'INTEGER DEFAULT 0');
addColumn('role_applications', 'status', "TEXT DEFAULT 'pending'");
db.exec(`
CREATE TABLE IF NOT EXISTS spring_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  field_id INTEGER NOT NULL REFERENCES spring_fields(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS spring_group_members (
  group_id INTEGER NOT NULL REFERENCES spring_groups(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, user_id)
);
`);
// Paths split into Beginner / Intermediate / Expert stages, each with three deliverables
// that learners submit as works. Finishing a stage's deliverables moves them up a level.
addColumn('spring_fields', 'detailed', 'INTEGER DEFAULT 0');
addColumn('spring_fields', 'upgrade_tried', 'INTEGER DEFAULT 0');
addColumn('spring_lessons', 'outcomes', "TEXT DEFAULT '[]'");
addColumn('spring_lessons', 'project', "TEXT DEFAULT ''");
// Owners choose whether each role is open to Spring learners.
addColumn('open_roles', 'spring', 'INTEGER DEFAULT 1');
// What a Spring hire was promised when they joined (before any supervision split).
addColumn('project_members', 'spring_pct', 'REAL DEFAULT 0');
addColumn('project_members', 'spring_pay', "TEXT DEFAULT ''");
db.exec(`
CREATE TABLE IF NOT EXISTS spring_deliverables (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  field_id INTEGER NOT NULL REFERENCES spring_fields(id) ON DELETE CASCADE,
  level TEXT NOT NULL,
  position INTEGER DEFAULT 0,
  title TEXT NOT NULL,
  brief TEXT DEFAULT '',
  kind TEXT DEFAULT 'Other'
);
CREATE TABLE IF NOT EXISTS spring_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  deliverable_id INTEGER NOT NULL REFERENCES spring_deliverables(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_id INTEGER NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(deliverable_id, user_id)
);
CREATE TABLE IF NOT EXISTS spring_supervisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  supervisor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  extra_pct REAL DEFAULT 0,
  extra_pay TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(project_id, student_id)
);
`);
// A learner can regenerate a path just for themselves: their own lessons and deliverables
// (user_id set) are used in place of the shared ones (user_id empty).
addColumn('spring_lessons', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');
addColumn('spring_deliverables', 'user_id', 'INTEGER REFERENCES users(id) ON DELETE CASCADE');

// What the role involves, shown to people before they apply.
addColumn('open_roles', 'description', "TEXT DEFAULT ''");

// Hand-ins can be a work or a project. Rebuild the table once so work_id can be empty.
if (!db.prepare('PRAGMA table_info(spring_submissions)').all().some((c) => c.name === 'project_id')) {
  db.exec(`
    CREATE TABLE spring_submissions_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      deliverable_id INTEGER NOT NULL REFERENCES spring_deliverables(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      work_id INTEGER REFERENCES works(id) ON DELETE CASCADE,
      project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(deliverable_id, user_id)
    );
    INSERT INTO spring_submissions_new (id, deliverable_id, user_id, work_id, created_at)
      SELECT id, deliverable_id, user_id, work_id, created_at FROM spring_submissions;
    DROP TABLE spring_submissions;
    ALTER TABLE spring_submissions_new RENAME TO spring_submissions;
  `);
}

// Spring hires from before these columns: read the share back out of the terms text.
for (const m of db.prepare("SELECT project_id, user_id, terms FROM project_members WHERE terms != '' AND spring_pct = 0 AND spring_pay = ''").all()) {
  const pct = parseFloat((m.terms.match(/([\d.]+)%/) || [])[1]) || 0;
  const pay = m.terms.replace(/[\d.]+% share/, '').replace(/^\s*\+\s*/, '').trim();
  db.prepare('UPDATE project_members SET spring_pct = ?, spring_pay = ? WHERE project_id = ? AND user_id = ?').run(pct, pay, m.project_id, m.user_id);
}

// Retrying the AI upgrade of a built-in path after a failure (e.g. a used-up free quota).
addColumn('spring_fields', 'upgrade_error', "TEXT DEFAULT ''");
addColumn('spring_fields', 'upgrade_at', "TEXT DEFAULT ''");
// What the learner actually typed ("fashion designer"), used to group similar people together.
addColumn('user_fields', 'focus', "TEXT DEFAULT ''");
db.exec(`
CREATE TABLE IF NOT EXISTS spring_field_aliases (
  field_id INTEGER NOT NULL REFERENCES spring_fields(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  PRIMARY KEY (field_id, name)
);
`);

// Older roles stored their share as text ("5%"): copy the number across once.
for (const r of db.prepare("SELECT id, share FROM open_roles WHERE share_pct = 0 AND share != ''").all()) {
  const n = parseFloat(String(r.share).replace(',', '.'));
  if (n > 0) db.prepare('UPDATE open_roles SET share_pct = ? WHERE id = ?').run(n, r.id);
}

// ---- Accounts: plans and safer sessions ----
addColumn('users', 'plan', "TEXT DEFAULT 'free'");
{
  // Sessions now store a hash of the token and expire. Old rows held raw tokens, so they're
  // cleared once (everyone signs in again after this upgrade).
  const cols = db.prepare('PRAGMA table_info(sessions)').all();
  if (!cols.some((c) => c.name === 'expires_at')) {
    db.exec('DELETE FROM sessions');
    addColumn('sessions', 'expires_at', 'TEXT');
    addColumn('sessions', 'last_seen', 'TEXT');
    addColumn('sessions', 'user_agent', "TEXT DEFAULT ''");
  }
}

// ---- Indexes for the lookups every page makes (safe to run on every start) ----
const INDEXES = [
  ['sessions', 'user_id'],
  ['sessions', 'expires_at'],
  ['users', 'email'],
  ['projects', 'owner_id'],
  ['projects', 'is_public, finished, created_at'],
  ['projects', 'views'],
  ['project_members', 'user_id'],
  ['open_roles', 'project_id'],
  ['role_applications', 'user_id'],
  ['phases', 'project_id, position'],
  ['tasks', 'project_id'],
  ['tasks', 'phase_id'],
  ['task_assignees', 'user_id'],
  ['dossier_pages', 'task_id'],
  ['dossier_comments', 'page_id'],
  ['deliverables', 'task_id'],
  ['works', 'owner_id'],
  ['works', 'is_public, created_at'],
  ['works', 'is_public, views'],
  ['work_credits', 'work_id'],
  ['work_credits', 'user_id'],
  ['conversation_members', 'user_id'],
  ['conversations', 'project_id'],
  ['conversations', 'project_id, kind'],
  ['messages', 'conversation_id, id'],
  ['messages', 'conversation_id, created_at'],
  ['notifications', 'user_id, is_read, id'],
  ['gallery_saves', 'user_id'],
  ['follows', 'followee_id'],
  ['moodboard_items', 'project_id'],
  ['storm_ideas', 'user_id'],
  ['spring_lessons', 'field_id'],
  ['spring_resources', 'lesson_id'],
  ['spring_progress', 'user_id'],
  ['spring_group_members', 'user_id'],
  ['spring_deliverables', 'field_id'],
  ['spring_submissions', 'user_id'],
  ['project_invites', 'project_id, status'],
];
for (const [table, cols] of INDEXES) {
  const name = `ix_${table}_${cols.replace(/[^a-z_]+/g, '_')}`;
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${cols})`);
  } catch {
    /* a column this install doesn't have yet */
  }
}
db.exec('PRAGMA optimize');

module.exports = db;
