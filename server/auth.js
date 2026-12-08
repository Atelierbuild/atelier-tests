// Accounts and sessions.
//
// Sessions: the browser keeps a random token in an httpOnly cookie; the database keeps only
// its SHA-256 hash, so a leaked database can't be used to sign in. Sessions expire after
// 30 days without use and renew themselves while people keep using Atelier.
//
// Passwords: scrypt (built into Node, runs off the main thread so sign-ins never stall the
// server). Older bcrypt hashes still work and are upgraded the next time that person signs in.
const crypto = require('crypto');
const { promisify } = require('util');
const bcrypt = require('bcryptjs');
const db = require('./db');
const { planOf } = require('./plans');

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'atelier_session';
const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 30;
const COOKIE_OPTS = {
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_DAYS * DAY,
};
// scrypt cost: N=2^15 is ~50ms on a server core and uses 32 MB, well inside the default limit.
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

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
    plan: planOf(u).id,
    created_at: u.created_at,
  };
}

// ---- Passwords ----
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw), salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
// For seed scripts, which run before the server starts.
function hashPasswordSync(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, KEYLEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

// Resolves to { ok, upgrade } (upgrade: the hash should be replaced with a scrypt one).
async function checkPassword(pw, stored) {
  pw = String(pw || '');
  if (!stored) return { ok: false };
  if (stored.startsWith('scrypt$')) {
    const [, N, r, p, salt, key] = stored.split('$');
    const want = Buffer.from(key, 'base64');
    const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
    return { ok: got.length === want.length && crypto.timingSafeEqual(got, want), upgrade: +N < SCRYPT.N };
  }
  if (stored.startsWith('$2')) return { ok: await bcrypt.compare(pw, stored), upgrade: true };
  return { ok: false };
}

// Spend the same time when the email doesn't exist, so response times don't reveal accounts.
let dummy = null;
async function burnPasswordCheck(pw) {
  if (!dummy) dummy = await hashPassword('not-a-real-password');
  await checkPassword(pw, dummy);
}

// ---- Sessions ----
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function createSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ua = String((req && req.get && req.get('user-agent')) || '').slice(0, 200);
  db.prepare(
    `INSERT INTO sessions (token, user_id, expires_at, last_seen, user_agent)
     VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'), datetime('now'), ?)`
  ).run(sha(token), userId, ua);
  res.cookie(COOKIE, token, COOKIE_OPTS);
  return token;
}

function destroySession(req, res) {
  const token = req.cookies && req.cookies[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(token));
  res.clearCookie(COOKIE, { path: '/' });
}

// Sign out every other device (keeps the current one, if any).
function destroyOtherSessions(req, userId) {
  const token = req.cookies && req.cookies[COOKIE];
  const keep = token ? sha(token) : '';
  return db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(userId, keep).changes;
}

// Attaches req.user when a valid, unexpired session cookie is present. Renews the session
// (at most once an hour per session, to keep writes rare) so active people stay signed in.
const touchStmt = () =>
  db.prepare(`UPDATE sessions SET last_seen = datetime('now'), expires_at = datetime('now', '+${SESSION_DAYS} days') WHERE token = ?`);
function loadUser(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE];
  if (token && token.length < 200) {
    const h = sha(token);
    const row = db
      .prepare(
        `SELECT u.*, s.last_seen AS _seen FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > datetime('now')`
      )
      .get(h);
    if (row) {
      const seen = Date.parse(String(row._seen).replace(' ', 'T') + 'Z');
      delete row._seen;
      req.user = row;
      if (!seen || Date.now() - seen > 60 * 60 * 1000) {
        touchStmt().run(h);
        res.cookie(COOKIE, token, COOKIE_OPTS);
      }
    } else {
      res.clearCookie(COOKIE, { path: '/' });
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

// Expired sessions are cleaned up every few hours.
function pruneSessions() {
  return db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run().changes;
}

module.exports = {
  publicUser,
  hashPassword,
  hashPasswordSync,
  checkPassword,
  burnPasswordCheck,
  createSession,
  destroySession,
  destroyOtherSessions,
  loadUser,
  requireAuth,
  pruneSessions,
  COOKIE,
};
