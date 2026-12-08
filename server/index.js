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
const multer = require('multer');

const db = require('./db');
const { loadUser, requireAuth } = require('./auth');
const { seedIfEmpty } = require('./seed');

seedIfEmpty();

const app = express();
const PORT = process.env.PORT || 3000;
const CLIENT_DIR = path.join(__dirname, '..', 'client');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.disable('x-powered-by');
app.use(express.json({ limit: '3mb' }));
app.use(cookieParser());
app.use(loadUser);

// Basic security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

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
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// ---- API ----
app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api', require('./routes/projects'));
app.use('/api', require('./routes/tasks'));
app.use('/api', require('./routes/social'));
app.use('/api', require('./routes/spring'));
app.use('/api', require('./routes/storm'));
app.use('/api', require('./routes/works').router);
app.use('/api', require('./routes/talent'));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// ---- Front end ----
// "/" is the landing page for visitors and the Home dashboard for signed-in users.
app.get(['/', '/index.html'], (req, res, next) => {
  res.setHeader('Vary', 'Cookie');
  if (req.user) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(CLIENT_DIR, 'landing.html'));
});
app.use(express.static(CLIENT_DIR, { extensions: ['html'] }));
app.use((req, res) => res.status(404).sendFile(path.join(CLIENT_DIR, '404.html')));

// ---- Errors ----
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Images must be under 8 MB.' : status >= 500 ? 'Something went wrong on our side.' : err.message;
  res.status(status).json({ error: message });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Atelier running at http://localhost:${PORT}`));
}

module.exports = { app, db };
