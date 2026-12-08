const express = require('express');
const db = require('../db');
const {
  publicUser,
  hashPassword,
  checkPassword,
  createSession,
  destroySession,
  requireAuth,
} = require('../auth');
const { route, httpError, clean } = require('../helpers');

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
  route((req, res) => {
    const name = clean(req.body.name, 80);
    const email = clean(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    if (!name) throw httpError(400, 'Please enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'Please enter a valid email.');
    if (password.length < 8) throw httpError(400, 'Password must be at least 8 characters.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
      throw httpError(409, 'An account with this email already exists.');
    }
    const color = COLORS[Math.floor(Math.random() * COLORS.length)];
    const info = db
      .prepare(
        'INSERT INTO users (name, handle, email, password_hash, avatar_color) VALUES (?, ?, ?, ?, ?)'
      )
      .run(name, makeHandle(name), email, hashPassword(password), color);
    createSession(res, info.lastInsertRowid);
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
  route((req, res) => {
    const email = clean(req.body.email, 160).toLowerCase();
    const password = String(req.body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !checkPassword(password, user.password_hash)) {
      throw httpError(401, 'That email and password don’t match an account.');
    }
    createSession(res, user.id);
    res.json({ user: publicUser(user) });
  })
);

router.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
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
    if (updates.name === '') throw httpError(400, 'Name cannot be empty.');
    const keys = Object.keys(updates);
    if (keys.length) {
      db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({
        ...updates,
        id: req.user.id,
      });
    }
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  })
);

router.post(
  '/password',
  requireAuth,
  route((req, res) => {
    const { current, next } = req.body;
    if (!checkPassword(String(current || ''), req.user.password_hash)) {
      throw httpError(400, 'Your current password is incorrect.');
    }
    if (String(next || '').length < 8) throw httpError(400, 'New password must be at least 8 characters.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
    res.json({ ok: true });
  })
);

module.exports = router;
