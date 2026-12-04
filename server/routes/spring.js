// Spring: Atelier's learning academy (fields → lessons → resources).
// - Any field can be added: the AI writes a learning path for it (custom fields).
// - Lessons point at free videos; with YOUTUBE_API_KEY set they become real YouTube
//   videos that play on Atelier's watch page, otherwise they open a YouTube search.
// - Learners are matched to open roles at their level, and joining through Spring
//   can't be refused (roles always pay at least a 2% share or money).
// - People on the same path are grouped in twenties with a group discussion.
const express = require('express');
const db = require('../db');
const ai = require('../ai');
const { requireAuth } = require('../auth');
const { route, httpError, clean, notify } = require('../helpers');
const { roleOut, MIN_SHARE } = require('./projects');

const router = express.Router();
const GROUP_SIZE = 20;
const GRADS = ['indigo', 'teal', 'plum', 'rose', 'sunset', 'ember', 'forest', 'aurora'];
const LEVEL_RANK = { beginner: 0, intermediate: 1, expert: 2 };

// ---------- helpers ----------
const STOP = new Set('the and for with from into your you how what that this are a an to of in on at by or is it as be its their our more than about using use basics introduction intro fundamentals core tools practice part'.split(' '));
const words = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => w.replace(/(ing|ers|er|s)$/, (m) => (w.length > 5 ? '' : m)));
const parse = (s, d) => {
  try {
    return JSON.parse(s);
  } catch {
    return d;
  }
};
const slugify = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'field';

function guessIcon(name) {
  const n = name.toLowerCase();
  const map = [
    [/code|develop|program|web|software|data|engineer|devops|ai\b|machine/, 'code'],
    [/3d|blender|model|sculpt|cad|architect/, 'cube'],
    [/edit|film|video|direct|movie/, 'film'],
    [/photo|camera|cinemat/, 'camera'],
    [/music|sound|audio|produc|beat|mix/, 'wave'],
    [/sing|song|compos|piano|guitar/, 'music'],
    [/writ|script|story|copy|poet|journal/, 'doc'],
    [/act|theat|perform|voice/, 'mask'],
    [/draw|illustr|paint|design|graphic|anim|art|fashion/, 'pen'],
    [/market|network|business|manage|product|sales|social/, 'people'],
  ];
  return (map.find(([re]) => re.test(n)) || [null, 'spark'])[1];
}

function fieldOut(f) {
  return { ...f, custom: !!f.custom };
}

function userLevel(userId, fieldId) {
  if (!userId) return { level: 'beginner', done: 0, total: 0 };
  const total = db.prepare('SELECT COUNT(*) c FROM spring_lessons WHERE field_id = ?').get(fieldId).c;
  const done = db
    .prepare('SELECT COUNT(*) c FROM spring_progress p JOIN spring_lessons l ON l.id = p.lesson_id WHERE p.user_id = ? AND l.field_id = ?')
    .get(userId, fieldId).c;
  const pct = total ? done / total : 0;
  return { level: pct >= 1 ? 'expert' : pct >= 0.5 ? 'intermediate' : 'beginner', done, total };
}

// ---------- free videos ----------
const lookupBackoff = { until: 0 };
function videoSource() {
  if (process.env.YOUTUBE_API_KEY) return 'youtube';
  if (process.env.INVIDIOUS_URL) return 'invidious';
  return '';
}
async function fetchJSON(url, ms = 6000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) {
      const e = new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      e.status = res.status;
      throw e;
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}
async function findVideo(query) {
  const src = videoSource();
  if (!src || Date.now() < lookupBackoff.until) return null;
  try {
    if (src === 'youtube') {
      const u = new URL((process.env.YOUTUBE_API_BASE || 'https://www.googleapis.com/youtube/v3') + '/search');
      Object.entries({ part: 'snippet', type: 'video', videoEmbeddable: 'true', safeSearch: 'strict', maxResults: '1', q: query, key: process.env.YOUTUBE_API_KEY }).forEach(([k, v]) => u.searchParams.set(k, v));
      const j = await fetchJSON(u);
      const it = j.items && j.items[0];
      if (!it) return null;
      const sn = it.snippet;
      return { video_id: it.id.videoId, title: decode(sn.title), channel: decode(sn.channelTitle), thumb: (sn.thumbnails.high || sn.thumbnails.medium || sn.thumbnails.default).url };
    }
    const base = process.env.INVIDIOUS_URL.replace(/\/$/, '');
    const j = await fetchJSON(`${base}/api/v1/search?type=video&q=${encodeURIComponent(query)}`);
    const it = Array.isArray(j) && j.find((x) => x.type === 'video');
    if (!it) return null;
    return { video_id: it.videoId, title: it.title, channel: it.author, thumb: `https://i.ytimg.com/vi/${it.videoId}/hqdefault.jpg` };
  } catch (e) {
    // Quota used up or a bad key: stop asking for a while instead of slowing every page.
    if (e.status === 403 || e.status === 400 || e.status === 429) lookupBackoff.until = Date.now() + 15 * 60 * 1000;
    console.warn('[spring] video lookup failed:', e.message);
    return null;
  }
}
function decode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
// Look up videos for a lesson's resources the first time someone opens it; results are cached.
async function fillVideos(lessonId) {
  if (!videoSource()) return;
  const todo = db.prepare("SELECT * FROM spring_resources WHERE lesson_id = ? AND looked_up = 0 AND query != ''").all(lessonId);
  await Promise.all(
    todo.map(async (r) => {
      const v = await findVideo(r.query);
      if (v) {
        db.prepare('UPDATE spring_resources SET video_id = ?, title = ?, author = ?, channel = ?, thumb = ?, looked_up = 1 WHERE id = ?').run(v.video_id, v.title, v.channel, v.channel, v.thumb, r.id);
      } else if (Date.now() >= lookupBackoff.until) {
        db.prepare('UPDATE spring_resources SET looked_up = 1 WHERE id = ?').run(r.id);
      }
    })
  );
}
const searchUrl = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
function resourceOut(r) {
  return {
    ...r,
    kind: r.video_id ? 'video' : r.url ? 'link' : 'search',
    href: r.video_id ? `/spring-watch.html?r=${r.id}` : r.url || searchUrl(r.query || r.title),
    thumb: r.thumb || (r.video_id ? `https://i.ytimg.com/vi/${r.video_id}/hqdefault.jpg` : ''),
  };
}
// Free course platforms, searched for the lesson's topic.
function freeCourses(q) {
  const e = encodeURIComponent(q);
  return [
    { name: 'YouTube', url: `https://www.youtube.com/results?search_query=${e}+full+course` },
    { name: 'Coursera (free to audit)', url: `https://www.coursera.org/search?query=${e}` },
    { name: 'edX', url: `https://www.edx.org/search?q=${e}` },
    { name: 'MIT OpenCourseWare', url: `https://ocw.mit.edu/search/?q=${e}` },
    { name: 'Khan Academy', url: `https://www.khanacademy.org/search?page_search_query=${e}` },
  ];
}

// Older rows (and the demo seed) have no search query: give every resource one.
for (const r of db
  .prepare(
    `SELECT r.id, r.title, l.title AS lesson, f.name AS field FROM spring_resources r
     JOIN spring_lessons l ON l.id = r.lesson_id JOIN spring_fields f ON f.id = l.field_id WHERE r.query = ''`
  )
  .all()) {
  const t = r.title.replace(/·\s*part\s*\d+/i, '').trim();
  const q = t.toLowerCase().includes(r.field.toLowerCase()) ? `${t} tutorial` : `${r.field} ${t} tutorial`;
  db.prepare('UPDATE spring_resources SET query = ? WHERE id = ?').run(q, r.id);
}

// ---------- AI path builder ----------
const PATH_SYSTEM = `You design practical, free learning paths for creative and technical careers.
Reply with JSON only, no prose. Shape:
{"summary": "one sentence on what this path gets you to",
 "lessons": [
   {"title": "short lesson name (2-5 words)",
    "summary": "what you learn and why, one sentence",
    "level": "beginner|intermediate|expert",
    "topics": ["3-6 concrete keywords, e.g. tools, techniques, deliverables"],
    "videos": [{"title": "what the video teaches", "query": "a YouTube search that finds a good free tutorial on exactly this"}],
    "project": "a small hands-on project to finish this lesson"}
 ]}
Rules: 6 lessons ordered from first steps to professional level (2 beginner, 2 intermediate, 2 expert).
3 videos per lesson. Queries name real tools and techniques (e.g. "DaVinci Resolve color wheels tutorial"), never vague phrases.
Prefer topics people learn by making things and that map to roles on real creative projects.`;

function fallbackPath(name) {
  const L = (title, summary, level, topics, vids) => ({ title, summary, level, topics, videos: vids.map((v) => ({ title: v, query: `${name} ${v}` })), project: '' });
  return {
    summary: `From first steps to professional work in ${name}.`,
    lessons: [
      L(`What ${name} involves`, 'The roles, the workflow and what good work looks like.', 'beginner', ['overview', 'workflow', 'careers'], ['for beginners', 'workflow explained', 'career guide']),
      L('Tools and setup', 'The tools professionals use and how to set them up.', 'beginner', ['tools', 'software', 'setup'], ['tools for beginners', 'software tutorial', 'setup guide']),
      L('Core techniques', 'The techniques you will use on every project.', 'intermediate', ['techniques', 'fundamentals'], ['techniques tutorial', 'fundamentals course', 'tips and tricks']),
      L('Your first project', 'Make a complete small piece from start to finish.', 'intermediate', ['project', 'portfolio'], ['beginner project', 'step by step project', 'project walkthrough']),
      L('Working with a team', 'How this work fits into larger creative projects.', 'expert', ['collaboration', 'feedback', 'production'], ['team workflow', 'professional workflow', 'industry practices']),
      L('Professional portfolio', 'Present your work and find paid projects.', 'expert', ['portfolio', 'clients', 'freelance'], ['portfolio tips', 'freelancing guide', 'how to get clients']),
    ],
  };
}

const building = new Set();
async function buildPath(fieldId) {
  if (building.has(fieldId)) return;
  building.add(fieldId);
  const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(fieldId);
  let plan;
  let note = '';
  try {
    const { data } = await ai.generateJSON({ system: PATH_SYSTEM, prompt: `Field: ${f.name}\nWrite the learning path.`, images: [] });
    if (!Array.isArray(data.lessons) || !data.lessons.length) throw new Error('The AI returned no lessons');
    plan = data;
  } catch (e) {
    note = `Built from a template because the AI wasn’t available (${e.message}).`;
    plan = fallbackPath(f.name);
  }
  try {
    db.exec('BEGIN');
    db.prepare('DELETE FROM spring_lessons WHERE field_id = ?').run(f.id);
    const addL = db.prepare('INSERT INTO spring_lessons (field_id, title, summary, video_count, project_count, gradient, position, topics, level) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const addR = db.prepare('INSERT INTO spring_resources (lesson_id, title, author, gradient, query) VALUES (?, ?, ?, ?, ?)');
    plan.lessons.slice(0, 8).forEach((l, i) => {
      const vids = (Array.isArray(l.videos) ? l.videos : []).slice(0, 4).filter((v) => v && (v.query || v.title));
      const level = LEVEL_RANK[l.level] !== undefined ? l.level : i < 2 ? 'beginner' : i < 4 ? 'intermediate' : 'expert';
      const topics = (Array.isArray(l.topics) ? l.topics : []).map((t) => clean(String(t), 40)).filter(Boolean).slice(0, 8);
      const lid = addL.run(f.id, clean(l.title, 80) || `Step ${i + 1}`, clean(l.summary, 300), vids.length, l.project ? 1 : 0, ['teal', 'plum', 'rose'][i % 3], i, JSON.stringify(topics), level).lastInsertRowid;
      vids.forEach((v, j) => addR.run(lid, clean(v.title || v.query, 120), 'Free on YouTube', ['teal', 'plum', 'rose'][j % 3], clean(v.query || v.title, 160)));
    });
    db.prepare("UPDATE spring_fields SET status = 'ready', summary = ?, error = ? WHERE id = ?").run(clean(plan.summary, 300), note, f.id);
    db.exec('COMMIT');
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* nothing open */
    }
    db.prepare("UPDATE spring_fields SET status = 'failed', error = ? WHERE id = ?").run(e.message, f.id);
  } finally {
    building.delete(fieldId);
  }
}
// A server restart mid-build leaves fields stuck; pick them up again.
setTimeout(() => {
  for (const f of db.prepare("SELECT id FROM spring_fields WHERE status = 'generating'").all()) buildPath(f.id);
}, 1500).unref();

// ---------- matching ----------
function fieldKeywords(f, lesson) {
  const lessons = lesson ? [lesson] : db.prepare('SELECT title, topics FROM spring_lessons WHERE field_id = ?').all(f.id);
  const set = new Set(words(f.name));
  lessons.forEach((l) => {
    words(l.title).forEach((w) => set.add(w));
    parse(l.topics, []).forEach((t) => words(t).forEach((w) => set.add(w)));
  });
  return set;
}

// Public projects ranked by how well their phases and tasks match the lesson.
function relatedProjects(f, lesson) {
  const kw = fieldKeywords(f, lesson);
  const fieldWords = new Set(words(f.name));
  const projects = db.prepare('SELECT id, name, type, category, description, gradient, cover_url, finished FROM projects WHERE is_public = 1').all();
  const out = [];
  for (const p of projects) {
    const tasks = db.prepare('SELECT t.title, ph.name AS phase FROM tasks t LEFT JOIN phases ph ON ph.id = t.phase_id WHERE t.project_id = ?').all(p.id);
    const phases = db.prepare('SELECT name FROM phases WHERE project_id = ?').all(p.id);
    let score = 0;
    const matches = [];
    for (const t of tasks) {
      const hit = words(t.title).filter((w) => kw.has(w));
      if (hit.length) {
        score += 3 * hit.length;
        if (matches.length < 3) matches.push(t.title);
      }
    }
    for (const ph of phases) score += 2 * words(ph.name).filter((w) => kw.has(w)).length;
    score += words(`${p.name} ${p.type} ${p.category} ${p.description}`).filter((w) => fieldWords.has(w) || kw.has(w)).length;
    if (score > 0) out.push({ ...p, score, matches });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 4);
}

// Open roles that fit this path, best level fit first.
function matchingRoles(f, userId) {
  const kw = fieldKeywords(f);
  const me = userLevel(userId, f.id);
  const rows = db
    .prepare(
      `SELECT r.*, p.name AS project_name, p.gradient, p.cover_url, p.category, p.type, p.owner_id FROM open_roles r
       JOIN projects p ON p.id = r.project_id WHERE p.is_public = 1 AND p.finished = 0`
    )
    .all();
  const joined = new Set(userId ? db.prepare('SELECT project_id FROM project_members WHERE user_id = ?').all(userId).map((x) => x.project_id) : []);
  return {
    level: me,
    roles: rows
      .map((r) => {
        // The role's own title counts most; the project's category only nudges.
        const rel = 3 * words(r.title).filter((w) => kw.has(w)).length + words(`${r.category} ${r.type}`).filter((w) => kw.has(w)).length;
        const gap = (LEVEL_RANK[r.level || 'beginner'] ?? 0) - LEVEL_RANK[me.level];
        return { ...roleOut(r), project: { id: r.project_id, name: r.project_name, gradient: r.gradient, cover_url: r.cover_url }, relevance: rel, fits: gap <= 0, joined: joined.has(r.project_id) };
      })
      .filter((r) => r.relevance > 0)
      .sort((a, b) => a.joined - b.joined || b.fits - a.fits || b.relevance - a.relevance)
      .slice(0, 8),
  };
}

// ---------- routes ----------
router.get(
  '/spring/fields',
  route((req, res) => {
    const fields = db.prepare("SELECT * FROM spring_fields WHERE custom = 0 OR created_by = ? OR status = 'ready' ORDER BY custom, id").all(req.user ? req.user.id : -1);
    const mine = req.user ? db.prepare('SELECT field_id FROM user_fields WHERE user_id = ?').all(req.user.id).map((r) => r.field_id) : [];
    res.json({ fields: fields.map((f) => ({ ...fieldOut(f), selected: mine.includes(f.id) })), ai: ai.status() });
  })
);

// Add a field that isn't listed: the AI writes its learning path in the background.
router.post(
  '/spring/fields',
  requireAuth,
  route((req, res) => {
    const name = clean(req.body.name, 60).replace(/\s+/g, ' ');
    if (name.length < 2) throw httpError(400, 'Type the field you want to learn, e.g. “Motion design”.');
    const existing = db.prepare('SELECT * FROM spring_fields WHERE lower(name) = lower(?)').get(name);
    if (existing) {
      db.prepare('INSERT OR IGNORE INTO user_fields (user_id, field_id) VALUES (?, ?)').run(req.user.id, existing.id);
      return res.json({ field: fieldOut(existing), existing: true });
    }
    const building = db.prepare("SELECT COUNT(*) c FROM spring_fields WHERE created_by = ? AND status = 'generating'").get(req.user.id).c;
    if (building >= 2) throw httpError(429, 'Your other paths are still being written. Give them a moment.');
    const mine = db.prepare('SELECT COUNT(*) c FROM spring_fields WHERE created_by = ? AND custom = 1').get(req.user.id).c;
    if (mine >= 25) throw httpError(429, 'You’ve added a lot of fields. Try one of those first.');
    let slug = slugify(name);
    for (let n = 2; db.prepare('SELECT 1 FROM spring_fields WHERE slug = ?').get(slug); n++) slug = `${slugify(name)}-${n}`;
    const grad = GRADS[Math.floor(Math.random() * GRADS.length)];
    const id = db
      .prepare("INSERT INTO spring_fields (slug, name, gradient, icon, custom, created_by, status) VALUES (?, ?, ?, ?, 1, ?, 'generating')")
      .run(slug, name, grad, guessIcon(name), req.user.id).lastInsertRowid;
    db.prepare('INSERT OR IGNORE INTO user_fields (user_id, field_id) VALUES (?, ?)').run(req.user.id, id);
    buildPath(id);
    res.status(201).json({ field: fieldOut(db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(id)) });
  })
);

router.post(
  '/spring/fields/:slug/rebuild',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    if (!f.custom || f.created_by !== req.user.id) throw httpError(403, 'Only the person who added this field can rebuild it.');
    db.prepare("UPDATE spring_fields SET status = 'generating', error = '' WHERE id = ?").run(f.id);
    buildPath(f.id);
    res.json({ ok: true });
  })
);

router.post(
  '/spring/fields/:slug/select',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    db.prepare('INSERT OR IGNORE INTO user_fields (user_id, field_id) VALUES (?, ?)').run(req.user.id, f.id);
    db.prepare("UPDATE users SET role_field = ? WHERE id = ? AND (role_field IS NULL OR role_field = '')").run(f.name, req.user.id);
    res.json({ ok: true });
  })
);

router.get(
  '/spring/fields/:slug',
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    const uid = req.user && req.user.id;
    const done = uid ? db.prepare('SELECT lesson_id FROM spring_progress WHERE user_id = ?').all(uid).map((r) => r.lesson_id) : [];
    const lessons = db
      .prepare('SELECT * FROM spring_lessons WHERE field_id = ? ORDER BY position, id')
      .all(f.id)
      .map((l) => ({
        ...l,
        topics: parse(l.topics, []),
        completed: done.includes(l.id),
        video_count: db.prepare('SELECT COUNT(*) c FROM spring_resources WHERE lesson_id = ?').get(l.id).c,
      }));
    const group = uid
      ? db.prepare('SELECT g.id, g.number FROM spring_groups g JOIN spring_group_members m ON m.group_id = g.id WHERE g.field_id = ? AND m.user_id = ?').get(f.id, uid)
      : null;
    res.json({
      field: { ...fieldOut(f), can_rebuild: !!(f.custom && uid === f.created_by) },
      lessons,
      me: userLevel(uid, f.id),
      group: group || null,
      matches: f.status === 'ready' ? matchingRoles(f, uid).roles : [],
      videos: videoSource() || 'search',
    });
  })
);

router.get(
  '/spring/lessons/:id',
  route(async (req, res) => {
    const l = db.prepare('SELECT * FROM spring_lessons WHERE id = ?').get(req.params.id);
    if (!l) throw httpError(404, 'Lesson not found.');
    const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(l.field_id);
    await fillVideos(l.id);
    const siblings = db.prepare('SELECT id, title FROM spring_lessons WHERE field_id = ? ORDER BY position, id').all(f.id);
    const resources = db.prepare('SELECT * FROM spring_resources WHERE lesson_id = ? ORDER BY id').all(l.id).map(resourceOut);
    const completed = req.user ? !!db.prepare('SELECT 1 FROM spring_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id) : false;
    const topics = parse(l.topics, []);
    res.json({
      lesson: { ...l, topics, completed },
      field: fieldOut(f),
      siblings,
      resources,
      related: relatedProjects(f, l),
      courses: freeCourses(`${f.name} ${l.title}`.replace(new RegExp(`^${f.name}\\s+${f.name}`, 'i'), f.name)),
      videos: videoSource() || 'search',
    });
  })
);

// One video, for the full-screen watch page.
router.get(
  '/spring/resources/:id',
  route((req, res) => {
    const r = db.prepare('SELECT * FROM spring_resources WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'Video not found.');
    const l = db.prepare('SELECT * FROM spring_lessons WHERE id = ?').get(r.lesson_id);
    const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(l.field_id);
    const playlist = db.prepare('SELECT * FROM spring_resources WHERE lesson_id = ? ORDER BY id').all(l.id).map(resourceOut);
    const completed = req.user ? !!db.prepare('SELECT 1 FROM spring_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id) : false;
    res.json({ resource: resourceOut(r), lesson: { id: l.id, title: l.title, completed }, field: { slug: f.slug, name: f.name }, playlist });
  })
);

router.post(
  '/spring/lessons/:id/complete',
  requireAuth,
  route((req, res) => {
    const l = db.prepare('SELECT * FROM spring_lessons WHERE id = ?').get(req.params.id);
    if (!l) throw httpError(404, 'Lesson not found.');
    const exists = db.prepare('SELECT 1 FROM spring_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id);
    if (exists) db.prepare('DELETE FROM spring_progress WHERE user_id = ? AND lesson_id = ?').run(req.user.id, l.id);
    else db.prepare('INSERT INTO spring_progress (user_id, lesson_id) VALUES (?, ?)').run(req.user.id, l.id);
    res.json({ completed: !exists, me: userLevel(req.user.id, l.field_id) });
  })
);

// Join a project through Spring. The lead can't turn this down; the role's terms
// (at least a 2% share, or money) are recorded on the membership.
router.post(
  '/spring/roles/:id/join',
  requireAuth,
  route((req, res) => {
    const r = db.prepare('SELECT * FROM open_roles WHERE id = ?').get(req.params.id);
    if (!r) throw httpError(404, 'This role is no longer open.');
    const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(r.project_id);
    if (!p || !p.is_public) throw httpError(404, 'This project isn’t open to Spring.');
    if (p.finished) throw httpError(400, 'This project is finished.');
    if (db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, req.user.id)) {
      throw httpError(400, 'You’re already on this project.');
    }
    const pct = Math.max(r.share_pct || 0, r.pay ? 0 : MIN_SHARE);
    const terms = [pct ? `${pct}% share` : '', r.pay].filter(Boolean).join(' + ');
    db.prepare('INSERT INTO project_members (project_id, user_id, role, level, terms) VALUES (?, ?, ?, ?, ?)').run(p.id, req.user.id, r.title, r.level || 'beginner', terms);
    db.prepare(
      `INSERT INTO role_applications (role_id, user_id, message, via_spring, status) VALUES (?, ?, ?, 1, 'accepted')
       ON CONFLICT(role_id, user_id) DO UPDATE SET via_spring = 1, status = 'accepted'`
    ).run(r.id, req.user.id, clean(req.body.message, 1000));
    const conv = db.prepare('SELECT id FROM conversations WHERE project_id = ?').get(p.id);
    if (conv) db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(conv.id, req.user.id);
    notify(p.owner_id, `${req.user.name} joined ${p.name} through Spring as ${r.title} (${terms})`, `/project.html?id=${p.id}&tab=team`);
    res.json({ project_id: p.id, terms });
  })
);

// ---------- groups of 20 ----------
function groupOut(g, uid) {
  const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(g.field_id);
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.handle, u.title, u.avatar_url, u.avatar_color, m.joined_at FROM spring_group_members m
       JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at`
    )
    .all(g.id)
    .map((u) => ({ ...u, ...userLevel(u.id, f.id) }));
  return { id: g.id, number: g.number, name: `${f.name} · Group ${g.number}`, conversation_id: g.conversation_id, size: GROUP_SIZE, members, is_member: members.some((m) => m.id === uid) };
}

router.get(
  '/spring/fields/:slug/group',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    const g = db.prepare('SELECT g.* FROM spring_groups g JOIN spring_group_members m ON m.group_id = g.id WHERE g.field_id = ? AND m.user_id = ?').get(f.id, req.user.id);
    const total = db.prepare('SELECT COUNT(*) c FROM spring_group_members m JOIN spring_groups g ON g.id = m.group_id WHERE g.field_id = ?').get(f.id).c;
    const groups = db.prepare('SELECT COUNT(*) c FROM spring_groups WHERE field_id = ?').get(f.id).c;
    res.json({ field: fieldOut(f), group: g ? groupOut(g, req.user.id) : null, learners: total, groups });
  })
);

// Put the learner in the first group on this path with a free seat, or start a new one.
router.post(
  '/spring/fields/:slug/group',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    let g = db.prepare('SELECT g.* FROM spring_groups g JOIN spring_group_members m ON m.group_id = g.id WHERE g.field_id = ? AND m.user_id = ?').get(f.id, req.user.id);
    if (!g) {
      g = db
        .prepare(
          `SELECT g.* FROM spring_groups g WHERE g.field_id = ?
           AND (SELECT COUNT(*) FROM spring_group_members m WHERE m.group_id = g.id) < ? ORDER BY g.number LIMIT 1`
        )
        .get(f.id, GROUP_SIZE);
      if (!g) {
        const n = db.prepare('SELECT COALESCE(MAX(number), 0) + 1 n FROM spring_groups WHERE field_id = ?').get(f.id).n;
        const conv = db.prepare('INSERT INTO conversations (title) VALUES (?)').run(`${f.name} · Group ${n}`).lastInsertRowid;
        const gid = db.prepare('INSERT INTO spring_groups (field_id, number, conversation_id) VALUES (?, ?, ?)').run(f.id, n, conv).lastInsertRowid;
        g = db.prepare('SELECT * FROM spring_groups WHERE id = ?').get(gid);
      }
      db.prepare('INSERT OR IGNORE INTO spring_group_members (group_id, user_id) VALUES (?, ?)').run(g.id, req.user.id);
      db.prepare('INSERT OR IGNORE INTO user_fields (user_id, field_id) VALUES (?, ?)').run(req.user.id, f.id);
      if (g.conversation_id) {
        db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(g.conversation_id, req.user.id);
        db.prepare('INSERT INTO messages (conversation_id, user_id, body) VALUES (?, ?, ?)').run(g.conversation_id, req.user.id, `👋 ${req.user.name.split(' ')[0]} joined the group.`);
      }
    }
    res.json({ group: groupOut(g, req.user.id) });
  })
);

router.delete(
  '/spring/groups/:id/leave',
  requireAuth,
  route((req, res) => {
    const g = db.prepare('SELECT * FROM spring_groups WHERE id = ?').get(req.params.id);
    if (!g) throw httpError(404, 'Group not found.');
    db.prepare('DELETE FROM spring_group_members WHERE group_id = ? AND user_id = ?').run(g.id, req.user.id);
    if (g.conversation_id) db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(g.conversation_id, req.user.id);
    res.json({ ok: true });
  })
);

module.exports = router;
