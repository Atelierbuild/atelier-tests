// Session-based auth: an httpOnly cookie holds a random token stored in the sessions table.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');

const COOKIE = 'atelier_session';
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 1000 * 60 * 60 * 24 * 30, // 30 days
};

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    handle: u.handle,
    email: u.email,
    title: u.title,
    bio: u.bio,
    avatar_url: u.avatar_url,
    avatar_color: u.avatar_color,
    role_field: u.role_field,
    banner_url: u.banner_url || '',
    banner_gradient: u.banner_gradient || '',
    location: u.location || '',
    city: u.city || '',
    country: u.country || '',
    website: u.website || '',
    created_at: u.created_at,
  };
}

function hashPassword(pw) {
  return bcrypt.hashSync(pw, 10);
}

function checkPassword(pw, hash) {
  return bcrypt.compareSync(pw, hash);
}

function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, userId);
  res.cookie(COOKIE, token, COOKIE_OPTS);
  return token;
}

function destroySession(req, res) {
  const token = req.cookies && req.cookies[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie(COOKIE);
}

// Attaches req.user when a valid session cookie is present.
function loadUser(req, _res, next) {
  const token = req.cookies && req.cookies[COOKIE];
  if (token) {
    const row = db
      .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
      .get(token);
    if (row) req.user = row;
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

module.exports = {
  publicUser,
  hashPassword,
  checkPassword,
  createSession,
  destroySession,
  loadUser,
  requireAuth,
};
