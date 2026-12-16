// Atelier server: serves the vanilla front end from /client and the JSON API under /api.
const path = require('path');
// Optional settings (AI keys, port…) from a .env file in the project folder.
try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  /* no .env file: that's fine */
}
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const multer = require('multer');

const db = require('./db');
const { loadUser, requireAuth, pruneSessions } = require('./auth');
const { seedIfEmpty } = require('./seed');
const security = require('./security');

const PROD = process.env.NODE_ENV === 'production';
// Demo accounts (known password) are for your own computer only. On the live site they'd be a
// way in for anyone, so they're never created there unless SEED_DEMO=1 is set on purpose.
if (!PROD || process.env.SEED_DEMO === '1') seedIfEmpty();
// Every project gets its community (Announcements + General); quick and safe to run on each start.
require('./community').migrateAll();

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_DIR = path.join(__dirname, '..', 'client');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.disable('x-powered-by');
// Render (and most hosts) put a proxy in front: trust it so req.ip is the visitor's address.
app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY : 1);
// The live event stream must not be buffered by compression.
app.use(compression({ filter: (req, res) => req.path !== '/api/events' && compression.filter(req, res) }));
app.use(security.headers);
app.use(express.json({ limit: '3mb' }));
app.use(cookieParser());
app.use('/api', security.sameOrigin);
app.use(loadUser);
// A ceiling for everyone (generous for people, stops scripts hammering the API)…
app.use('/api', security.limit('api', 600, 60 * 1000));
// …and tighter ones for the expensive or spammy actions.
app.use('/api/storm', security.limit('storm', 30, 60 * 60 * 1000, null, 'You’ve used Storm a lot this hour. Try again a little later.'));
app.use('/api/spring/fields', (req, res, next) => (req.method === 'GET' ? next() : security.limit('spring-build', 20, 60 * 60 * 1000)(req, res, next)));
app.use('/api/uploads', security.limit('uploads', 60, 60 * 60 * 1000, null, 'Too many uploads this hour. Try again later.'));
app.use(/^\/api\/projects\/\d+\/invites$/, security.limit('invites', 60, 60 * 60 * 1000, null, 'You’ve sent a lot of invitations this hour. Try again later.'));
app.use(/^\/api\/conversations\/\d+\/messages$/, (req, res, next) => (req.method === 'POST' ? security.limit('messages', 120, 60 * 1000)(req, res, next) : next()));

// ---- Uploads (images only) ----
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => {
      const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[file.mimetype];
      cb(null, crypto.randomBytes(12).toString('hex') + ext);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.mimetype);
    cb(ok ? null : Object.assign(new Error('Only PNG, JPG, WEBP or GIF images can be uploaded.'), { status: 400 }), ok);
  },
});

app.post('/api/uploads', requireAuth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file received.' });
  res.status(201).json({ url: '/uploads/' + req.file.filename });
});
// Voice messages: short audio recorded in the browser.
const AUDIO = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/mpeg': '.mp3' };
const audioUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + AUDIO[file.mimetype.split(';')[0]]),
  }),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = !!AUDIO[file.mimetype.split(';')[0]];
    cb(ok ? null : Object.assign(new Error('That recording format isn’t supported.'), { status: 400 }), ok);
  },
});
app.post('/api/uploads/audio', requireAuth, audioUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No recording received.' });
  res.status(201).json({ url: '/uploads/' + req.file.filename });
});
// Uploaded files never change (each gets a new random name), so browsers can keep them for a year.
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '365d', immutable: true }));

// ---- API ----
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, time: new Date().toISOString() });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/projects'));
app.use('/api', require('./routes/tasks'));
app.use('/api', require('./routes/social'));
app.use('/api', require('./routes/spring'));
app.use('/api', require('./routes/storm'));
app.use('/api', require('./routes/works').router);
app.use('/api', require('./routes/talent'));
app.use('/api', security.limit('calls', 400, 60 * 1000), require('./calls').router);
app.use('/api', require('./routes/push'));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// ---- Front end ----
// Pages are rewritten to load versioned, long-cached scripts and styles (see static.js).
const { createStatic } = require('./static');
const front = createStatic(CLIENT_DIR);
// The Mac app: always the newest build (published by the "Mac app" GitHub workflow).
const MAC_DOWNLOAD = process.env.DESKTOP_MAC_URL || 'https://github.com/Atelierbuild/atelier-tests/releases/download/mac-latest/Atelier-mac.dmg';
app.get('/download/mac', (req, res) => res.redirect(302, MAC_DOWNLOAD));
// "/" is the landing page for visitors and the Home dashboard for signed-in users.
app.get(['/', '/index.html'], (req, res) => {
  res.setHeader('Vary', 'Cookie');
  front.sendPage(res, path.join(CLIENT_DIR, req.user ? 'index.html' : 'landing.html'));
});
app.use(front.router);
app.use((req, res) => front.sendPage(res, path.join(CLIENT_DIR, '404.html'), 404));

// ---- Errors ----
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Images must be under 8 MB.' : status >= 500 ? 'Something went wrong on our side.' : err.message;
  res.status(status).json(err.code === 'plan_limit' ? { error: message, code: 'plan_limit' } : { error: message });
});

// ---- Housekeeping: expired sessions and a daily database backup ----
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(DATA_DIR, 'backups');
const KEEP_BACKUPS = Number(process.env.KEEP_BACKUPS) || 7;
function backup() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `atelier-${new Date().toISOString().slice(0, 10)}.db`);
    if (fs.existsSync(file)) return;
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`); // a consistent copy while the app keeps running
    const old = fs.readdirSync(BACKUP_DIR).filter((f) => /^atelier-.*\.db$/.test(f)).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(BACKUP_DIR, f));
    console.log('Database backup written:', path.basename(file));
  } catch (e) {
    console.error('Backup failed:', e.message);
  }
}

if (require.main === module) {
  const server = app.listen(PORT, () => console.log(`Atelier running at http://localhost:${PORT}${PROD ? ' (production)' : ''}`));
  server.keepAliveTimeout = 65 * 1000; // longer than the proxy's, so connections aren't cut mid-request
  server.headersTimeout = 66 * 1000;
  pruneSessions();
  setInterval(pruneSessions, 6 * 60 * 60 * 1000).unref();
  if (PROD || process.env.BACKUPS === '1') {
    setTimeout(backup, 60 * 1000).unref();
    setInterval(backup, 6 * 60 * 60 * 1000).unref();
  }
  // Finish in-flight requests and close the database cleanly when the host restarts us.
  const stop = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10 * 1000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { app, db };
