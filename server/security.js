// Request protections: rate limits, a same-origin check for changes, and security headers.
//
// The rate limiter keeps counts in memory, which is right for one server. When Atelier runs on
// several servers, swap the Map for a shared store (e.g. Redis) behind the same `hit()` call.
const buckets = new Map(); // key -> { count, reset }

function hit(key, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.count += 1;
  return { ok: b.count <= max, retry: Math.ceil((b.reset - now) / 1000) };
}
// Forget windows that have ended, so memory stays flat.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
}, 60 * 1000).unref();

function tooMany(res, retry, message) {
  res.setHeader('Retry-After', String(retry));
  res.status(429).json({ error: message || `Too many attempts. Try again in ${retry < 90 ? `${retry} seconds` : `${Math.ceil(retry / 60)} minutes`}.` });
}

/**
 * Express middleware: at most `max` requests per `windowMs` for each key.
 * keyFn(req) picks the key (default: signed-in user, else IP).
 */
function limit(name, max, windowMs, keyFn, message) {
  return (req, res, next) => {
    const who = keyFn ? keyFn(req) : req.user ? `u${req.user.id}` : `ip${req.ip}`;
    const r = hit(`${name}:${who}`, max, windowMs);
    if (!r.ok) return tooMany(res, r.retry, message);
    next();
  };
}
// For use inside a handler (e.g. per email address on sign-in).
function check(key, max, windowMs) {
  return hit(key, max, windowMs);
}

// Browsers send Origin on cross-site POSTs. Changes to data must come from Atelier itself.
// (The session cookie is SameSite=Lax as well; this is a second lock on the same door.)
function sameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.get('origin');
  if (!origin) return next(); // non-browser clients and same-origin form posts in older browsers
  let host = '';
  try {
    host = new URL(origin).host;
  } catch {
    /* bad header */
  }
  if (host && host === req.get('host')) return next();
  res.status(403).json({ error: 'Request blocked: it didn’t come from Atelier.' });
}

function headers(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=(self), display-capture=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

module.exports = { limit, check, sameOrigin, headers, tooMany };
