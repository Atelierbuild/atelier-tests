// Finding people for your open roles: who fits a role (from what they do and have made),
// and who's near you (same city or same country).
const db = require('./db');

// Words that say little about the craft on their own ("Lighting Designer" is about lighting).
const GENERIC = new Set(
  'designer designers artist artists assistant assistants lead senior junior head chief associate specialist manager freelance freelancer pro professional expert creator maker the and of for with a an & / - to in on'.split(' ')
);
// A few words people use for the same craft.
const ALIASES = {
  dop: 'cinematography',
  dp: 'cinematography',
  camera: 'cinematography',
  cameraman: 'cinematography',
  actress: 'actor',
  acting: 'actor',
  vfx: 'effects',
  sfx: 'effects',
  colorist: 'colour',
  colourist: 'colour',
  color: 'colour',
  grading: 'colour',
  audio: 'sound',
  foley: 'sound',
  composer: 'music',
  scoring: 'music',
  score: 'music',
  writer: 'writing',
  screenwriter: 'screenwriting',
  script: 'screenwriting',
  frontend: 'front',
  'front-end': 'front',
  ux: 'interface',
  ui: 'interface',
  '3d': 'modelling',
  modeling: 'modelling',
};

// "Cinematographer" and "Cinematography" should meet, so compare word stems.
const stem = (w) => (w.length > 5 ? w.slice(0, 5) : w);
function words(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9&\s/-]/g, ' ')
    .split(/[\s/]+/)
    .filter(Boolean)
    .map((w) => ALIASES[w] || w);
}
function roleStems(title) {
  const all = words(title);
  const specific = all.filter((w) => !GENERIC.has(w));
  return { stems: [...new Set((specific.length ? specific : all).map(stem))], generic: !specific.length };
}

// Everything that says what a person does: their title, field, the roles they've held and what they've made.
const profileCache = new Map();
function profileStems(userId) {
  if (profileCache.has(userId)) return profileCache.get(userId);
  const u = db.prepare('SELECT title, role_field FROM users WHERE id = ?').get(userId) || {};
  const bits = [u.title, u.role_field];
  for (const r of db.prepare('SELECT role FROM project_members WHERE user_id = ?').all(userId)) bits.push(r.role);
  for (const r of db.prepare('SELECT kind, role, tools FROM works WHERE owner_id = ?').all(userId)) bits.push(r.kind, r.role, r.tools);
  for (const r of db.prepare('SELECT role FROM work_credits WHERE user_id = ?').all(userId)) bits.push(r.role);
  const set = new Set(words(bits.join(' ')).map(stem));
  profileCache.set(userId, set);
  setTimeout(() => profileCache.delete(userId), 60 * 1000).unref?.();
  return set;
}

function fits(userId, roleTitle) {
  const { stems } = roleStems(roleTitle);
  if (!stems.length) return false;
  const have = profileStems(userId);
  return stems.some((s) => have.has(s));
}

// Open roles on projects this person leads.
function myOpenRoles(userId) {
  return db
    .prepare(
      `SELECT r.id, r.title, r.level, r.share_pct, r.pay, r.share, p.id AS project_id, p.name AS project_name
       FROM open_roles r JOIN projects p ON p.id = r.project_id
       WHERE p.owner_id = ? AND p.finished = 0 ORDER BY p.created_at DESC, r.id`
    )
    .all(userId);
}

const norm = (s) => String(s || '').trim().toLowerCase();

/**
 * Filter people for the gallery. role: 'all' or a role id (only your own roles);
 * near: 'city' | 'country' | ''. Returns null when no filter applies, else
 * { ok(userId) → bool, fitsFor(userId) → [{role_id,title,project_id,project_name}], needLocation }.
 */
function talentFilter(me, query) {
  const roleQ = String(query.role || '');
  const near = ['city', 'country'].includes(query.near) ? query.near : '';
  if (!me || (!roleQ && !near)) return null;
  let roles = [];
  if (roleQ) {
    const mine = myOpenRoles(me.id);
    roles = roleQ === 'all' ? mine : mine.filter((r) => String(r.id) === roleQ);
  }
  const meRow = db.prepare('SELECT city, country FROM users WHERE id = ?').get(me.id) || {};
  const needLocation = near && !(near === 'city' ? meRow.city : meRow.country);
  const members = new Map(); // project id → Set of member ids
  const onProject = (pid, uid) => {
    if (!members.has(pid)) members.set(pid, new Set(db.prepare('SELECT user_id FROM project_members WHERE project_id = ?').all(pid).map((r) => r.user_id)));
    return members.get(pid).has(uid);
  };
  const where = new Map();
  const place = (uid) => {
    if (!where.has(uid)) where.set(uid, db.prepare('SELECT city, country FROM users WHERE id = ?').get(uid) || {});
    return where.get(uid);
  };
  function fitsFor(uid) {
    return roles.filter((r) => !onProject(r.project_id, uid) && fits(uid, r.title)).map((r) => ({ role_id: r.id, title: r.title, project_id: r.project_id, project_name: r.project_name }));
  }
  function ok(uid) {
    if (uid === me.id) return false;
    if (near) {
      if (needLocation) return false;
      const p = place(uid);
      if (norm(p.country) !== norm(meRow.country)) return false;
      if (near === 'city' && norm(p.city) !== norm(meRow.city)) return false;
    }
    if (roleQ) return fitsFor(uid).length > 0;
    return true;
  }
  return { ok, fitsFor: roleQ ? fitsFor : () => [], needLocation: !!needLocation, roleCount: roles.length };
}

module.exports = { talentFilter, myOpenRoles, fits };
