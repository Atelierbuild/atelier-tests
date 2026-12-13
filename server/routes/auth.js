const express = require('express');
const db = require('../db');
const {
  publicUser,
  hashPassword,
  checkPassword,
  burnPasswordCheck,
  createSession,
  destroySession,
  destroyOtherSessions,
  requireAuth,
} = require('../auth');
const { route, httpError, clean } = require('../helpers');
const { limit, check } = require('../security');
const { usage } = require('../plans');

const MIN = 60 * 1000;
// Passwords: 8+ characters, not just a common one.
const COMMON = new Set(['password', 'password1', '12345678', '123456789', '1234567890', 'qwerty123', 'iloveyou', 'atelier123', 'abc12345', 'password123', '11111111', '00000000']);
function passwordProblem(pw) {
  if (pw.length < 8) return 'Use at least 8 characters for your password.';
  if (pw.length > 200) return 'That password is too long.';
  if (COMMON.has(pw.toLowerCase())) return 'That password is too common. Try a longer phrase only you would think of.';
  return '';
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const router = express.Router();
const COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#0ea5e9', '#8b5cf6', '#ef4444'];

function makeHandle(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'creator';
  let handle = base;
  let n = 1;
  while (db.prepare('SELECT 1 FROM users WHERE handle = ?').get(handle)) {
    handle = base + ++n;
  }
  return handle;
}

router.post(
  '/signup',
  limit('signup', 10, 60 * MIN, (req) => req.ip, 'Too many new accounts from this network. Try again in an hour.'),
  route(async (req, res) => {
    const name = clean(req.body.name, 80);
    const email = clean(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    if (!name) throw httpError(400, 'Please enter your name.');
    if (!EMAIL.test(email)) throw httpError(400, 'Please enter a valid email.');
    const problem = passwordProblem(password);
    if (problem) throw httpError(400, problem);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw httpError(409, 'An account with this email already exists. Try signing in instead.');
    }
    const hash = await hashPassword(password);
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    let info;
    try {
      info = db
        .prepare('INSERT INTO users (name, handle, email, password_hash, avatar_color) VALUES (?, ?, ?, ?, ?)')
        .run(name, makeHandle(name), email, hash, color);
    } catch (e) {
      // two sign-ups with the same email at the same moment
      if (/UNIQUE/i.test(e.message)) throw httpError(409, 'An account with this email already exists. Try signing in instead.');
      throw e;
    }
    createSession(req, res, info.lastInsertRowid);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    db.prepare('INSERT INTO notifications (user_id, text, link) VALUES (?, ?, ?)').run(
      user.id,
      'Welcome to Atelier! Start by creating your first project.',
      '/new-project.html'
    );
    res.status(201).json({ user: publicUser(user) });
  })
);

router.post(
  '/login',
  limit('login-ip', 40, 15 * MIN, (req) => req.ip),
  route(async (req, res) => {
    const email = clean(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    // At most 8 tries per account every 15 minutes, whoever is trying.
    const per = check(`login:${email}`, 8, 15 * MIN);
    if (!per.ok) throw httpError(429, `Too many sign-in attempts for this account. Try again in ${Math.ceil(per.retry / 60)} minutes.`);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user) {
      await burnPasswordCheck(password);
      throw httpError(401, 'That email and password don’t match an account.');
    }
    const r = await checkPassword(password, user.password_hash);
    if (!r.ok) throw httpError(401, 'That email and password don’t match an account.');
    if (r.upgrade) db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
    createSession(req, res, user.id);
    res.json({ user: publicUser(user) });
  })
);

router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// Your own account also carries who can message and call you.
const meOut = (u) =>
  u && {
    ...publicUser(u),
    dm_policy: u.dm_policy || 'requests',
    call_policy: u.call_policy || 'chats',
    notify_messages: u.notify_messages !== 0,
    notify_activity: u.notify_activity !== 0,
  };
router.get('/me', (req, res) => {
  res.json({ user: meOut(req.user) });
});

router.patch(
  '/me',
  requireAuth,
  route((req, res) => {
    const fields = ['name', 'title', 'bio', 'avatar_url', 'role_field', 'banner_url', 'location'];
    const LAVA = ['indigo', 'crimson', 'lagoon', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora'];
    if (req.body.banner_gradient !== undefined && (LAVA.includes(req.body.banner_gradient) || req.body.banner_gradient === '')) {
      db.prepare('UPDATE users SET banner_gradient = ? WHERE id = ?').run(req.body.banner_gradient, req.user.id);
    }
    const updates = {};
    for (const f of fields) if (req.body[f] !== undefined) updates[f] = clean(req.body[f], f === 'bio' ? 600 : 200);
    if (req.body.city !== undefined || req.body.country !== undefined) {
      const me = db.prepare('SELECT city, country FROM users WHERE id = ?').get(req.user.id);
      updates.city = req.body.city !== undefined ? clean(req.body.city, 60) : me.city;
      updates.country = req.body.country !== undefined ? clean(req.body.country, 60) : me.country;
      updates.location = [updates.city, updates.country].filter(Boolean).join(', ');
    }
    if (req.body.website !== undefined) {
      let w = clean(req.body.website, 200);
      if (w && !/^https?:\/\//i.test(w)) w = 'https://' + w;
      if (w && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(w)) throw httpError(400, 'That website doesn’t look right.');
      updates.website = w;
    }
    if (['requests', 'connections'].includes(req.body.dm_policy)) updates.dm_policy = req.body.dm_policy;
    if (['chats', 'connections', 'off'].includes(req.body.call_policy)) updates.call_policy = req.body.call_policy;
    if (typeof req.body.notify_messages === 'boolean') updates.notify_messages = req.body.notify_messages ? 1 : 0;
    if (typeof req.body.notify_activity === 'boolean') updates.notify_activity = req.body.notify_activity ? 1 : 0;
    if (updates.name === '') throw httpError(400, 'Name cannot be empty.');
    const keys = Object.keys(updates);
    if (keys.length) {
      db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({
        ...updates,
        id: req.user.id,
      });
    }
    res.json({ user: meOut(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  })
);

// Re-check the password before anything sensitive.
async function confirmPassword(req) {
  const per = check(`confirm:${req.user.id}`, 10, 15 * MIN);
  if (!per.ok) throw httpError(429, `Too many attempts. Try again in ${Math.ceil(per.retry / 60)} minutes.`);
  const r = await checkPassword(String(req.body.password ?? req.body.current ?? ''), req.user.password_hash);
  if (!r.ok) throw httpError(400, 'Your current password is incorrect.');
}

// Change password. Signs out every other device.
router.post(
  '/password',
  requireAuth,
  route(async (req, res) => {
    await confirmPassword(req);
    const next = String(req.body.next || '');
    const problem = passwordProblem(next);
    if (problem) throw httpError(400, problem);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(next), req.user.id);
    const others = destroyOtherSessions(req, req.user.id);
    res.json({ ok: true, signed_out: others });
  })
);

// Change the email you sign in with.
router.post(
  '/email',
  requireAuth,
  route(async (req, res) => {
    await confirmPassword(req);
    const email = clean(req.body.email, 160).toLowerCase();
    if (!EMAIL.test(email)) throw httpError(400, 'Please enter a valid email.');
    const taken = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (taken && taken.id !== req.user.id) throw httpError(409, 'Another account already uses that email.');
    db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, req.user.id);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  })
);

// Where you're signed in, and signing out everywhere else.
router.get(
  '/sessions',
  requireAuth,
  route((req, res) => {
    const n = db.prepare("SELECT COUNT(*) c FROM sessions WHERE user_id = ? AND expires_at > datetime('now')").get(req.user.id).c;
    res.json({ count: n });
  })
);
router.post(
  '/sessions/revoke-others',
  requireAuth,
  route((req, res) => res.json({ signed_out: destroyOtherSessions(req, req.user.id) }))
);

// Your plan, its limits and what you're using.
router.get(
  '/plan',
  requireAuth,
  route((req, res) => res.json(usage(req.user)))
);

// Delete your account for good. Projects you lead go with it; on other teams you're removed.
router.delete(
  '/me',
  requireAuth,
  route(async (req, res) => {
    await confirmPassword(req);
    if (String(req.body.confirm || '').trim().toUpperCase() !== 'DELETE') throw httpError(400, 'Type DELETE to confirm.');
    db.transaction(() => {
      db.prepare('DELETE FROM projects WHERE owner_id = ?').run(req.user.id);
      db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
    })();
    destroySession(req, res);
    res.json({ ok: true });
  })
);

module.exports = router;
