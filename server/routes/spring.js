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
const { assertRoomOnTeam } = require('../plans');
const { roleOut, MIN_SHARE } = require('./projects');
const { termsText } = require('../terms');

const router = express.Router();
const GROUP_SIZE = 20;
const GRADS = ['indigo', 'teal', 'plum', 'rose', 'sunset', 'ember', 'forest', 'aurora'];
const LEVEL_RANK = { beginner: 0, intermediate: 1, expert: 2 };
const STAGES = ['beginner', 'intermediate', 'expert'];
const PER_STAGE = 3;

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

// ---------- matching similar fields ----------
// "Fashion", "fashion designer" and "Fashion design" are the same path: drop role words,
// stem the rest and compare.
const ROLE_WORDS = new Set('designer designers artist artists specialist creator creators maker makers making professional pro expert beginner career careers basics course courses learning learn the and of for in a an'.split(' '));
function stem(w) {
  if (w.length <= 4) return w;
  return w.replace(/(ments|ment|ings|ing|ers|er|ors|or|ists|ist|ions|ion|ies|y|s)$/, '') || w;
}
function nameTokens(name) {
  return [...new Set(String(name || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !ROLE_WORDS.has(w)).map(stem).filter(Boolean))];
}
function nameScore(a, b) {
  const A = nameTokens(a);
  const B = nameTokens(b);
  if (!A.length || !B.length) return 0;
  const inter = A.filter((x) => B.includes(x)).length;
  const jac = inter / new Set([...A, ...B]).size;
  const subset = inter === Math.min(A.length, B.length) && Math.abs(A.length - B.length) <= 1;
  return subset ? Math.max(jac, 0.8) : jac;
}
const learnerCount = (fid) => db.prepare('SELECT COUNT(*) c FROM user_fields WHERE field_id = ?').get(fid).c;
// Best existing fields for a typed name (by name or by names people typed before).
function similarFields(name) {
  const out = [];
  for (const f of db.prepare("SELECT * FROM spring_fields WHERE status != 'failed'").all()) {
    const names = [f.name, ...db.prepare('SELECT name FROM spring_field_aliases WHERE field_id = ?').all(f.id).map((r) => r.name)];
    const score = Math.max(...names.map((n) => nameScore(name, n)));
    if (score >= 0.5) out.push({ ...fieldOut(f), score: Math.round(score * 100) / 100, learners: learnerCount(f.id) });
  }
  return out.sort((a, b) => b.score - a.score || b.learners - a.learners).slice(0, 3);
}
function joinField(userId, fieldId, focus) {
  db.prepare('INSERT INTO user_fields (user_id, field_id, focus) VALUES (?, ?, ?) ON CONFLICT(user_id, field_id) DO UPDATE SET focus = excluded.focus').run(userId, fieldId, clean(focus, 60));
}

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

// Whose version of a path someone sees: their own if they've regenerated it, else the shared one.
// Used as "user_id IS ?" so a null owner matches the shared rows.
function ownerFor(fieldId, userId) {
  if (!userId) return null;
  return db.prepare('SELECT 1 FROM spring_lessons WHERE field_id = ? AND user_id = ? LIMIT 1').get(fieldId, userId) ? userId : null;
}

// A learner's level comes from the stage deliverables they've handed in:
// finish Beginner's three and you're Intermediate, finish Intermediate's and you're Expert.
function userLevel(userId, fieldId) {
  const o = ownerFor(fieldId, userId);
  const total = db.prepare('SELECT COUNT(*) c FROM spring_lessons WHERE field_id = ? AND user_id IS ?').get(fieldId, o).c;
  const stages = {};
  for (const lv of STAGES) {
    const of = db.prepare('SELECT COUNT(*) c FROM spring_deliverables WHERE field_id = ? AND level = ? AND user_id IS ?').get(fieldId, lv, o).c;
    const done = userId
      ? db.prepare('SELECT COUNT(*) c FROM spring_submissions s JOIN spring_deliverables d ON d.id = s.deliverable_id WHERE s.user_id = ? AND d.field_id = ? AND d.level = ? AND d.user_id IS ?').get(userId, fieldId, lv, o).c
      : 0;
    const lessons = db.prepare('SELECT COUNT(*) c FROM spring_lessons WHERE field_id = ? AND level = ? AND user_id IS ?').get(fieldId, lv, o).c;
    const lessonsDone = userId
      ? db.prepare('SELECT COUNT(*) c FROM spring_progress p JOIN spring_lessons l ON l.id = p.lesson_id WHERE p.user_id = ? AND l.field_id = ? AND l.level = ? AND l.user_id IS ?').get(userId, fieldId, lv, o).c
      : 0;
    stages[lv] = { done, of, complete: of > 0 && done >= of, lessons, lessons_done: lessonsDone };
  }
  if (!userId) return { level: 'beginner', done: 0, total, stages, certified: false };
  const done = db
    .prepare('SELECT COUNT(*) c FROM spring_progress p JOIN spring_lessons l ON l.id = p.lesson_id WHERE p.user_id = ? AND l.field_id = ? AND l.user_id IS ?')
    .get(userId, fieldId, o).c;
  const level = stages.intermediate.complete && stages.beginner.complete ? 'expert' : stages.beginner.complete ? 'intermediate' : 'beginner';
  return { level, done, total, stages, certified: STAGES.every((lv) => stages[lv].complete) };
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
const PATH_SYSTEM = `You design detailed, practical, free learning paths for creative and technical careers.
Reply with JSON only, no prose. Shape:
{"summary": "one sentence on what this path gets you to",
 "stages": [
   {"level": "beginner|intermediate|expert",
    "summary": "what someone can do by the end of this stage",
    "lessons": [
      {"title": "short lesson name (2-5 words)",
       "summary": "what you learn and why, one or two sentences",
       "topics": ["4-6 concrete keywords: tools, techniques, terms"],
       "outcomes": ["3-5 specific things you can do after this lesson, each starting with a verb"],
       "videos": [{"title": "what the video teaches", "query": "a YouTube search that finds a good free tutorial on exactly this"}],
       "project": "a small hands-on exercise for this lesson"}
    ],
    "deliverables": [
      {"title": "short name of a finished piece", "brief": "exactly what to make and what it must show, 1-2 sentences", "kind": "Digital art|Painting|Illustration|Photography|3D|Animation|Film & video|Graphic design|UI/UX|Music|Writing|Other"}
    ]}
 ]}
Rules: exactly 3 stages in order beginner, intermediate, expert. 3 lessons per stage (9 total), ordered.
4 videos per lesson. Queries name real tools and techniques (e.g. "DaVinci Resolve color wheels tutorial"), never vague phrases.
Exactly 3 deliverables per stage: finished pieces a learner can show in a portfolio, harder at each stage. At expert level at least one is made with a team.
Be concrete and microscopic: name the actual software, settings, file formats and industry practices of this field.`;

function fallbackPath(name) {
  const L = (title, summary, topics, vids) => ({ title, summary, topics, outcomes: [], videos: vids.map((v) => ({ title: `${name}: ${v}`, query: `${name} ${v}` })), project: '' });
  return {
    summary: `From first steps to professional work in ${name}.`,
    stages: [
      { level: 'beginner', lessons: [L(`What ${name} involves`, 'The roles, the workflow and what good work looks like.', ['overview', 'workflow', 'careers'], ['for beginners', 'workflow explained', 'career guide']), L('Tools and setup', 'The tools professionals use and how to set them up.', ['tools', 'software', 'setup'], ['tools for beginners', 'software tutorial', 'setup guide']), L('First techniques', 'The basic techniques you will use on every piece.', ['basics', 'techniques'], ['basics tutorial', 'beginner techniques', 'common mistakes'])] },
      { level: 'intermediate', lessons: [L('Core techniques', 'The techniques that separate good work from okay work.', ['techniques', 'fundamentals'], ['intermediate tutorial', 'techniques course', 'tips and tricks']), L('Your first full project', 'Make a complete piece from start to finish.', ['project', 'process'], ['project walkthrough', 'step by step project', 'process breakdown']), L('Working with a team', 'How this work fits into larger creative projects.', ['collaboration', 'feedback', 'production'], ['team workflow', 'professional workflow', 'giving and taking feedback'])] },
      { level: 'expert', lessons: [L('Advanced craft', 'Advanced techniques used by professionals.', ['advanced', 'professional'], ['advanced tutorial', 'professional techniques', 'masterclass']), L('Leading the work', 'Directing others and owning the result.', ['leadership', 'direction'], ['leading a team', 'creative direction', 'project management']), L('Professional portfolio', 'Present your work and find paid projects.', ['portfolio', 'clients', 'freelance'], ['portfolio tips', 'freelancing guide', 'how to get clients'])] },
    ],
  };
}

// Three deliverables per stage. Used for fields whose path hasn't been written by the AI.
function defaultDeliverables(name) {
  return {
    beginner: [
      ['Study piece', `Recreate a short piece of ${name} you admire, and note what you learned from doing it.`],
      ['Tool test', 'A small piece that shows you can use the core tools of the field from start to finish.'],
      ['First original piece', 'A short, complete piece of your own, however simple.'],
    ],
    intermediate: [
      ['Answer a brief', 'Pick or write a short client-style brief and deliver it within a week.'],
      ['Process breakdown', 'A finished piece with its drafts, versions and the choices you made along the way.'],
      ['Team contribution', 'Your part of a project made with other people on Atelier.'],
    ],
    expert: [
      ['Portfolio centrepiece', 'Your strongest complete piece, made to lead your portfolio.'],
      ['Lead a piece', 'A piece where you led other people or the whole process.'],
      ['Teach it', 'A tutorial or guide that teaches one technique from this path to beginners.'],
    ],
  };
}
function ensureDeliverables(fieldId) {
  if (db.prepare('SELECT 1 FROM spring_deliverables WHERE field_id = ? AND user_id IS NULL').get(fieldId)) return;
  const f = db.prepare('SELECT name FROM spring_fields WHERE id = ?').get(fieldId);
  const add = db.prepare('INSERT INTO spring_deliverables (field_id, level, position, title, brief) VALUES (?, ?, ?, ?, ?)');
  for (const [lv, list] of Object.entries(defaultDeliverables(f.name))) list.forEach(([t, b], i) => add.run(fieldId, lv, i, t, b));
}
for (const f of db.prepare('SELECT id FROM spring_fields').all()) ensureDeliverables(f.id);

// Older AI replies (and the template) may come back as a flat lesson list: put them in stages.
function normalisePlan(plan) {
  if (Array.isArray(plan.stages) && plan.stages.length) return plan;
  const lessons = Array.isArray(plan.lessons) ? plan.lessons : [];
  const stageOf = (l, i) => (STAGES.includes(l.level) ? l.level : STAGES[Math.min(2, Math.floor((i * 3) / Math.max(1, lessons.length)))]);
  return { summary: plan.summary, stages: STAGES.map((lv) => ({ level: lv, lessons: lessons.filter((l, i) => stageOf(l, i) === lv) })) };
}

const building = new Set();
const isBuilding = (id, userId) => building.has(userId ? `${id}:${userId}` : id);
const aiAvailable = () => ai.providers().length > 0;

// Writes a field's path. opts.upgrade: a field that already has lessons. If the AI isn't
// available we keep what's there instead of swapping in the template.
// People stay on the path as it was when they started it. Before the shared path changes,
// everyone already on it gets their own copy (lessons, videos, deliverables), with their
// ticked lessons and hand-ins moved across. opts.except: the person who asked for the change.
function freezeForStarters(fieldId, except) {
  const shared = db.prepare('SELECT * FROM spring_lessons WHERE field_id = ? AND user_id IS NULL ORDER BY position, id').all(fieldId);
  if (!shared.length) return 0;
  const sharedDel = db.prepare('SELECT * FROM spring_deliverables WHERE field_id = ? AND user_id IS NULL').all(fieldId);
  const users = db
    .prepare('SELECT user_id FROM user_fields WHERE field_id = ? AND user_id NOT IN (SELECT DISTINCT user_id FROM spring_lessons WHERE field_id = ? AND user_id IS NOT NULL)')
    .all(fieldId, fieldId)
    .map((r) => r.user_id)
    .filter((u) => u !== except);
  const addL = db.prepare(
    'INSERT INTO spring_lessons (field_id, title, summary, video_count, project_count, gradient, position, topics, level, outcomes, project, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const addR = db.prepare('INSERT INTO spring_resources (lesson_id, title, author, url, gradient, query, video_id, channel, thumb, looked_up) SELECT ?, title, author, url, gradient, query, video_id, channel, thumb, looked_up FROM spring_resources WHERE lesson_id = ?');
  const addD = db.prepare('INSERT INTO spring_deliverables (field_id, level, position, title, brief, kind, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const u of users) {
    for (const l of shared) {
      const id = addL.run(fieldId, l.title, l.summary, l.video_count, l.project_count, l.gradient, l.position, l.topics, l.level, l.outcomes, l.project, u).lastInsertRowid;
      addR.run(id, l.id);
      db.prepare('UPDATE spring_progress SET lesson_id = ? WHERE user_id = ? AND lesson_id = ?').run(id, u, l.id);
    }
    for (const d of sharedDel) {
      const id = addD.run(fieldId, d.level, d.position, d.title, d.brief, d.kind, u).lastInsertRowid;
      db.prepare('UPDATE spring_submissions SET deliverable_id = ? WHERE user_id = ? AND deliverable_id = ?').run(id, u, d.id);
    }
  }
  return users.length;
}

// opts.userId: write a personal version for that learner only; the shared path is untouched.
const personal = new Map(); // "field:user" -> { error, at } for personal regenerations
async function buildPath(fieldId, opts = {}) {
  const owner = opts.userId || null;
  const key = owner ? `${fieldId}:${owner}` : fieldId;
  if (building.has(key)) return 'busy';
  building.add(key);
  const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(fieldId);
  let plan;
  let note = '';
  try {
    const { data } = await ai.generateJSON({ system: PATH_SYSTEM, prompt: `Field: ${f.name}\nWrite the full learning path.`, images: [] }, { onWait: opts.onWait });
    plan = normalisePlan(data);
    if (!plan.stages.some((st) => Array.isArray(st.lessons) && st.lessons.length)) throw new Error('The AI returned no lessons');
  } catch (e) {
    if (owner) {
      personal.set(key, { error: e.message, at: Date.now() });
      building.delete(key);
      return `kept (${e.message})`;
    }
    if (opts.upgrade) {
      db.prepare("UPDATE spring_fields SET status = 'ready', upgrade_tried = 1, upgrade_error = ?, upgrade_at = datetime('now') WHERE id = ?").run(e.message, f.id);
      building.delete(key);
      return `kept (${e.message})`;
    }
    note = `Built from a template because the AI wasn’t available (${e.message}).`;
    plan = fallbackPath(f.name);
  }
  try {
    db.exec('BEGIN');
    if (!owner) freezeForStarters(f.id, opts.except);
    db.prepare('DELETE FROM spring_lessons WHERE field_id = ? AND user_id IS ?').run(f.id, owner);
    const addL = db.prepare('INSERT INTO spring_lessons (field_id, title, summary, video_count, project_count, gradient, position, topics, level, outcomes, project, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const addR = db.prepare('INSERT INTO spring_resources (lesson_id, title, author, gradient, query) VALUES (?, ?, ?, ?, ?)');
    const list = (x, n, len = 160) => (Array.isArray(x) ? x : []).map((t) => clean(String(t), len)).filter(Boolean).slice(0, n);
    let pos = 0;
    const byLevel = {};
    for (const st of plan.stages) {
      const lv = STAGES.includes(st.level) ? st.level : STAGES[Math.min(2, plan.stages.indexOf(st))];
      byLevel[lv] = st;
      for (const l of (st.lessons || []).slice(0, 5)) {
        const vids = (Array.isArray(l.videos) ? l.videos : []).filter((v) => v && (v.query || v.title)).slice(0, 5);
        const lid = addL.run(f.id, clean(l.title, 80) || `Step ${pos + 1}`, clean(l.summary, 400), vids.length, l.project ? 1 : 0, ['teal', 'plum', 'rose'][pos % 3], pos, JSON.stringify(list(l.topics, 8, 40)), lv, JSON.stringify(list(l.outcomes, 6)), clean(l.project || '', 400), owner).lastInsertRowid;
        vids.forEach((v, j) => addR.run(lid, clean(v.title || v.query, 120), 'Free on YouTube', ['teal', 'plum', 'rose'][j % 3], clean(v.query || v.title, 160)));
        pos++;
      }
    }
    // Deliverables: replace them only if nobody has handed anything in yet.
    const submitted = db.prepare('SELECT 1 FROM spring_submissions s JOIN spring_deliverables d ON d.id = s.deliverable_id WHERE d.field_id = ? AND d.user_id IS ? LIMIT 1').get(f.id, owner);
    const aiDeliv = STAGES.every((lv) => byLevel[lv] && Array.isArray(byLevel[lv].deliverables) && byLevel[lv].deliverables.length >= PER_STAGE);
    if (!submitted && aiDeliv) {
      db.prepare('DELETE FROM spring_deliverables WHERE field_id = ? AND user_id IS ?').run(f.id, owner);
      const add = db.prepare('INSERT INTO spring_deliverables (field_id, level, position, title, brief, kind, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const lv of STAGES) byLevel[lv].deliverables.slice(0, PER_STAGE).forEach((d, i) => add.run(f.id, lv, i, clean(d.title, 80) || `Deliverable ${i + 1}`, clean(d.brief, 400), clean(d.kind, 30) || 'Other', owner));
    } else if (owner && !db.prepare('SELECT 1 FROM spring_deliverables WHERE field_id = ? AND user_id = ?').get(f.id, owner)) {
      // No new deliverables from the AI: start the personal version from the shared ones.
      db.prepare('INSERT INTO spring_deliverables (field_id, level, position, title, brief, kind, user_id) SELECT field_id, level, position, title, brief, kind, ? FROM spring_deliverables WHERE field_id = ? AND user_id IS NULL').run(owner, f.id);
    }
    ensureDeliverables(f.id);
    if (owner) {
      personal.set(key, { error: '', at: Date.now() });
      db.exec('COMMIT');
      return 'ai';
    }
    db.prepare("UPDATE spring_fields SET status = 'ready', summary = ?, error = ?, detailed = ?, upgrade_tried = 1, upgrade_error = ?, upgrade_at = datetime('now') WHERE id = ?").run(clean(plan.summary, 300), note, note ? 0 : 1, note, f.id);
    db.exec('COMMIT');
    return note ? 'template' : 'ai';
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* nothing open */
    }
    if (owner) personal.set(key, { error: e.message, at: Date.now() });
    else db.prepare("UPDATE spring_fields SET status = ?, error = ? WHERE id = ?").run(opts.upgrade ? 'ready' : 'failed', e.message, f.id);
    return `failed (${e.message})`;
  } finally {
    building.delete(key);
  }
}
// A server restart mid-build leaves fields stuck; pick them up again.
setTimeout(() => {
  for (const f of db.prepare("SELECT id FROM spring_fields WHERE status = 'generating'").all()) buildPath(f.id);
}, 1500).unref();

function deliverablesFor(fieldId, userId) {
  return db
    .prepare("SELECT * FROM spring_deliverables WHERE field_id = ? AND user_id IS ? ORDER BY CASE level WHEN 'beginner' THEN 0 WHEN 'intermediate' THEN 1 ELSE 2 END, position, id")
    .all(fieldId, ownerFor(fieldId, userId))
    .map((d) => {
      const sub = userId
        ? db
            .prepare(
              `SELECT s.id, s.created_at, s.work_id, s.project_id, COALESCE(w.title, p.name) AS title, COALESCE(w.cover_url, p.cover_url) AS cover_url,
                 COALESCE(w.gradient, p.gradient) AS gradient, CASE WHEN s.project_id IS NOT NULL THEN 'project' ELSE 'work' END AS type
               FROM spring_submissions s LEFT JOIN works w ON w.id = s.work_id LEFT JOIN projects p ON p.id = s.project_id
               WHERE s.deliverable_id = ? AND s.user_id = ?`
            )
            .get(d.id, userId)
        : null;
      return { ...d, submission: sub || null };
    });
}

// ---------- matching ----------
function fieldKeywords(f, lesson) {
  const lessons = lesson ? [lesson] : db.prepare('SELECT title, topics FROM spring_lessons WHERE field_id = ? AND user_id IS NULL').all(f.id);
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

// Open roles that fit this path, best level fit first. A role matches only when its own
// title names something this path teaches ("Frontend Developer" for Front End Development,
// "Camera Assistant" for Cinematography). Job words (designer, assistant, lead…) and broad
// words (design, system, team…) don't count, so "Lighting Designer" won't match a web path.
const JOB_WORDS = new Set('designer designers artist assistant lead senior junior head chief associate intern freelance specialist manager coordinator expert professional'.split(' '));
const GENERIC = new Set(
  'design system team project workflow basic fundamental intro introduction core tool tools practice professional portfolio advanced career careers skill skills work working process principle principles theory history overview concept concepts studio production management planning client clients collaboration feedback build building create creating making real world modern pro level stage test testing'
    .split(' ')
    .map(stem)
);
function roleTokens(title) {
  const words = String(title || '').toLowerCase().replace(/&/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set();
  words.forEach((w, i) => {
    if (!JOB_WORDS.has(w) && !ROLE_WORDS.has(w)) out.add(stem(w));
    if (words[i + 1]) out.add(stem(w + words[i + 1])); // "front end" also reads as "frontend"
  });
  return [...out].filter((t) => t && !GENERIC.has(t));
}
function fieldVocab(f) {
  const vocab = new Set();
  const add = (text) => roleTokens(text).forEach((t) => vocab.add(t));
  add(f.name);
  db.prepare('SELECT name FROM spring_field_aliases WHERE field_id = ?').all(f.id).forEach((a) => add(a.name));
  for (const l of db.prepare('SELECT title, topics FROM spring_lessons WHERE field_id = ? AND user_id IS NULL').all(f.id)) {
    add(l.title);
    parse(l.topics, []).forEach(add);
  }
  return vocab;
}
function matchingRoles(f, userId) {
  const vocab = fieldVocab(f);
  const nameVocab = new Set(roleTokens(f.name));
  const me = userLevel(userId, f.id);
  const rows = db
    .prepare(
      `SELECT r.*, p.name AS project_name, p.gradient, p.cover_url, p.category, p.type, p.owner_id FROM open_roles r
       JOIN projects p ON p.id = r.project_id WHERE p.is_public = 1 AND p.finished = 0 AND r.spring = 1`
    )
    .all();
  const joined = new Set(userId ? db.prepare('SELECT project_id FROM project_members WHERE user_id = ?').all(userId).map((x) => x.project_id) : []);
  return {
    level: me,
    roles: rows
      .map((r) => {
        const t = roleTokens(r.title);
        const hits = t.filter((x) => vocab.has(x));
        // Matching the path's own name counts double ("Frontend Developer" ↔ Front End Development).
        const rel = hits.length + t.filter((x) => nameVocab.has(x)).length;
        const gap = (LEVEL_RANK[r.level || 'beginner'] ?? 0) - LEVEL_RANK[me.level];
        return { ...roleOut(r), project: { id: r.project_id, name: r.project_name, gradient: r.gradient, cover_url: r.cover_url }, relevance: rel, matched: hits, fits: gap <= 0, joined: joined.has(r.project_id) };
      })
      .filter((r) => r.relevance > 0)
      .sort((a, b) => a.joined - b.joined || b.relevance - a.relevance || b.fits - a.fits)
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

// What would this name join? Used to confirm before building a new path.
router.get(
  '/spring/fields/similar',
  route((req, res) => {
    const name = clean(req.query.name, 60);
    res.json({ similar: name.length >= 2 ? similarFields(name) : [], ai: aiAvailable() });
  })
);

// Add a field that isn't listed: the AI writes its learning path in the background.
router.post(
  '/spring/fields',
  requireAuth,
  route((req, res) => {
    const name = clean(req.body.name, 60).replace(/\s+/g, ' ');
    if (name.length < 2) throw httpError(400, 'Type the field you want to learn, e.g. “Motion design”.');
    // Join a path that's the same thing under another name, unless they chose to make a separate one.
    const match = similarFields(name)[0];
    if (match && (match.score >= 0.99 || (match.score >= 0.75 && !req.body.separate))) {
      joinField(req.user.id, match.id, name);
      if (match.name.toLowerCase() !== name.toLowerCase()) db.prepare('INSERT OR IGNORE INTO spring_field_aliases (field_id, name) VALUES (?, ?)').run(match.id, name);
      return res.json({ field: match, existing: true });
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
    joinField(req.user.id, id, name);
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
    buildPath(f.id, { except: req.user.id });
    res.json({ ok: true });
  })
);

// Ask the AI for a detailed path again (after it failed, e.g. on a used-up free quota).
router.post(
  '/spring/fields/:slug/upgrade',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    if (!aiAvailable()) throw httpError(400, 'No AI is set up on this server.');
    if (isBuilding(f.id)) return res.json({ ok: true });
    // A path can be regenerated at most every couple of minutes (each run is one big AI request).
    const wait = f.detailed ? '-2 minutes' : '-1 minute';
    if (f.upgrade_at && !db.prepare('SELECT ? < datetime(\'now\', ?) old').get(f.upgrade_at, wait).old) {
      throw httpError(429, f.detailed ? 'This path was just regenerated. Try again in a couple of minutes.' : 'It was just tried. Give it a minute.');
    }
    db.prepare("UPDATE spring_fields SET upgrade_at = datetime('now'), upgrade_error = '' WHERE id = ?").run(f.id);
    buildPath(f.id, { upgrade: true, except: req.user.id });
    res.json({ ok: true });
  })
);

// Regenerate a path for yourself only. Everyone else keeps the shared path.
router.post(
  '/spring/fields/:slug/regenerate',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    if (!aiAvailable()) throw httpError(400, 'No AI is set up on this server.');
    const key = `${f.id}:${req.user.id}`;
    if (isBuilding(f.id, req.user.id)) return res.json({ ok: true });
    const last = personal.get(key);
    if (last && Date.now() - last.at < 2 * 60 * 1000) throw httpError(429, 'You just regenerated this path. Try again in a couple of minutes.');
    personal.set(key, { error: '', at: Date.now() });
    joinField(req.user.id, f.id, (db.prepare('SELECT focus FROM user_fields WHERE user_id = ? AND field_id = ?').get(req.user.id, f.id) || {}).focus || f.name);
    buildPath(f.id, { userId: req.user.id });
    res.json({ ok: true });
  })
);

// Drop your own version and go back to the shared path.
router.delete(
  '/spring/fields/:slug/regenerate',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    db.prepare('DELETE FROM spring_lessons WHERE field_id = ? AND user_id = ?').run(f.id, req.user.id);
    db.prepare('DELETE FROM spring_deliverables WHERE field_id = ? AND user_id = ?').run(f.id, req.user.id);
    res.json({ ok: true });
  })
);

router.post(
  '/spring/fields/:slug/select',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    const had = db.prepare('SELECT focus FROM user_fields WHERE user_id = ? AND field_id = ?').get(req.user.id, f.id);
    joinField(req.user.id, f.id, clean(req.body.focus, 60) || (had && had.focus) || f.name);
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
    // Built-in fields get a detailed AI-written path the first time someone opens them.
    // After a failure (often a used-up free quota) it tries again on a later visit, six hours on.
    let upgrading = isBuilding(f.id) && f.status === 'ready';
    const stale = !f.upgrade_at || db.prepare("SELECT ? < datetime('now', '-6 hours') old").get(f.upgrade_at).old;
    if (!f.detailed && !upgrading && f.status === 'ready' && stale && aiAvailable()) {
      db.prepare("UPDATE spring_fields SET upgrade_at = datetime('now') WHERE id = ?").run(f.id);
      buildPath(f.id, { upgrade: true });
      upgrading = true;
    }
    const done = uid ? db.prepare('SELECT lesson_id FROM spring_progress WHERE user_id = ?').all(uid).map((r) => r.lesson_id) : [];
    const lessons = db
      .prepare('SELECT * FROM spring_lessons WHERE field_id = ? AND user_id IS ? ORDER BY position, id')
      .all(f.id, ownerFor(f.id, uid))
      .map((l) => ({
        ...l,
        topics: parse(l.topics, []),
        outcomes: parse(l.outcomes, []),
        completed: done.includes(l.id),
        video_count: db.prepare('SELECT COUNT(*) c FROM spring_resources WHERE lesson_id = ?').get(l.id).c,
      }));
    const group = uid
      ? db.prepare('SELECT g.id, g.number FROM spring_groups g JOIN spring_group_members m ON m.group_id = g.id WHERE g.field_id = ? AND m.user_id = ?').get(f.id, uid)
      : null;
    res.json({
      field: { ...fieldOut(db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(f.id)), can_rebuild: !!(f.custom && uid === f.created_by), can_upgrade: !!uid && !f.detailed && aiAvailable(), can_regenerate: !!uid && aiAvailable() && f.status === 'ready', started: !!(uid && db.prepare('SELECT 1 FROM user_fields WHERE user_id = ? AND field_id = ?').get(uid, f.id)), learners: learnerCount(f.id), aliases: db.prepare('SELECT name FROM spring_field_aliases WHERE field_id = ? LIMIT 4').all(f.id).map((r) => r.name) },
      lessons,
      deliverables: deliverablesFor(f.id, uid),
      upgrading,
      personal: !!ownerFor(f.id, uid),
      regenerating: !!uid && isBuilding(f.id, uid),
      personal_error: uid ? (personal.get(`${f.id}:${uid}`) || {}).error || '' : '',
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
    const siblings = db.prepare('SELECT id, title FROM spring_lessons WHERE field_id = ? AND user_id IS ? ORDER BY position, id').all(f.id, l.user_id ?? null);
    const resources = db.prepare('SELECT * FROM spring_resources WHERE lesson_id = ? ORDER BY id').all(l.id).map(resourceOut);
    const completed = req.user ? !!db.prepare('SELECT 1 FROM spring_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id) : false;
    const topics = parse(l.topics, []);
    res.json({
      lesson: { ...l, topics, outcomes: parse(l.outcomes, []), completed },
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
    if (!r.spring) throw httpError(403, 'The team hasn’t opened this role to Spring learners.');
    if (db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, req.user.id)) {
      throw httpError(400, 'You’re already on this project.');
    }
    assertRoomOnTeam(p.id);
    const pct = Math.max(r.share_pct || 0, r.pay ? 0 : MIN_SHARE);
    const terms = termsText(pct, r.pay);
    db.prepare('INSERT INTO project_members (project_id, user_id, role, level, terms, spring_pct, spring_pay) VALUES (?, ?, ?, ?, ?, ?, ?)').run(p.id, req.user.id, r.title, r.level || 'beginner', terms, pct, r.pay || '');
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
      `SELECT u.id, u.name, u.handle, u.title, u.avatar_url, u.avatar_color, u.location, uf.focus, m.joined_at FROM spring_group_members m
       JOIN users u ON u.id = m.user_id LEFT JOIN user_fields uf ON uf.user_id = u.id AND uf.field_id = ? WHERE m.group_id = ? ORDER BY m.joined_at`
    )
    .all(g.field_id, g.id)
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

// Place the learner in the group of people most like them: what they typed when they
// picked the path ("fashion designer" vs "fashion stylist"), their level, and where they are.
function placeInGroup(f, user) {
  const me = db.prepare('SELECT focus FROM user_fields WHERE user_id = ? AND field_id = ?').get(user.id, f.id);
  const myFocus = nameTokens((me && me.focus) || '');
  const myLevel = userLevel(user.id, f.id).level;
  const myPlace = String(user.location || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  const groups = db
    .prepare('SELECT g.*, (SELECT COUNT(*) FROM spring_group_members m WHERE m.group_id = g.id) n FROM spring_groups g WHERE g.field_id = ?')
    .all(f.id)
    .filter((g) => g.n < GROUP_SIZE);
  let best = null;
  for (const g of groups) {
    const people = db
      .prepare('SELECT u.id, u.location, uf.focus FROM spring_group_members m JOIN users u ON u.id = m.user_id LEFT JOIN user_fields uf ON uf.user_id = u.id AND uf.field_id = ? WHERE m.group_id = ?')
      .all(f.id, g.id);
    if (!people.length) {
      if (!best) best = { g, score: 0.2, why: [] };
      continue;
    }
    let focus = 0;
    let level = 0;
    let place = 0;
    for (const p of people) {
      const t = nameTokens(p.focus || '');
      if (myFocus.length && t.length) focus += t.filter((x) => myFocus.includes(x)).length / new Set([...t, ...myFocus]).size;
      if (userLevel(p.id, f.id).level === myLevel) level++;
      const loc = String(p.location || '').toLowerCase().split(',').map((x) => x.trim());
      if (myPlace.length && myPlace.some((x) => loc.includes(x))) place++;
    }
    focus /= people.length;
    level /= people.length;
    place /= people.length;
    const score = 2 * focus + level + place + 0.3 * (g.n / GROUP_SIZE);
    const why = [focus >= 0.5 ? 'what you’re focusing on' : '', level >= 0.5 ? 'your level' : '', place >= 0.3 ? 'where you are' : ''].filter(Boolean);
    if (!best || score > best.score) best = { g, score, why };
  }
  // Nobody alike in groups that are already well under way: start a fresh group instead.
  if (!best || (best.score < 0.35 && best.g.n >= 8)) {
    const n = db.prepare('SELECT COALESCE(MAX(number), 0) + 1 n FROM spring_groups WHERE field_id = ?').get(f.id).n;
    const conv = db.prepare('INSERT INTO conversations (title) VALUES (?)').run(`${f.name} · Group ${n}`).lastInsertRowid;
    const gid = db.prepare('INSERT INTO spring_groups (field_id, number, conversation_id) VALUES (?, ?, ?)').run(f.id, n, conv).lastInsertRowid;
    return { g: db.prepare('SELECT * FROM spring_groups WHERE id = ?').get(gid), why: [] };
  }
  return best;
}

router.post(
  '/spring/fields/:slug/group',
  requireAuth,
  route((req, res) => {
    const f = db.prepare('SELECT * FROM spring_fields WHERE slug = ?').get(req.params.slug);
    if (!f) throw httpError(404, 'Field not found.');
    let g = db.prepare('SELECT g.* FROM spring_groups g JOIN spring_group_members m ON m.group_id = g.id WHERE g.field_id = ? AND m.user_id = ?').get(f.id, req.user.id);
    let why = [];
    if (!g) {
      if (!db.prepare('SELECT 1 FROM user_fields WHERE user_id = ? AND field_id = ?').get(req.user.id, f.id)) joinField(req.user.id, f.id, f.name);
      const placed = placeInGroup(f, req.user);
      g = placed.g;
      why = placed.why;
      db.prepare('INSERT OR IGNORE INTO spring_group_members (group_id, user_id) VALUES (?, ?)').run(g.id, req.user.id);
      if (g.conversation_id) {
        db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)').run(g.conversation_id, req.user.id);
        db.prepare('INSERT INTO messages (conversation_id, user_id, body) VALUES (?, ?, ?)').run(g.conversation_id, req.user.id, `👋 ${req.user.name.split(' ')[0]} joined the group.`);
      }
    }
    res.json({ group: groupOut(g, req.user.id), matched_on: why });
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

// ---------- stage deliverables ----------
// Hand in a work (one you own or are credited on) for a deliverable.
router.post(
  '/spring/deliverables/:id/submit',
  requireAuth,
  route((req, res) => {
    const d = db.prepare('SELECT * FROM spring_deliverables WHERE id = ?').get(req.params.id);
    if (!d) throw httpError(404, 'Deliverable not found.');
    // A work they own or are credited on, or a project they lead or are on.
    let workId = null;
    let projectId = null;
    if (req.body.project_id) {
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(req.body.project_id));
      const on = p && (p.owner_id === req.user.id || db.prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?').get(p.id, req.user.id));
      if (!on) throw httpError(400, 'Pick a project you’re on.');
      projectId = p.id;
    } else {
      const w = db.prepare('SELECT * FROM works WHERE id = ?').get(Number(req.body.work_id));
      const mine = w && (w.owner_id === req.user.id || db.prepare('SELECT 1 FROM work_credits WHERE work_id = ? AND user_id = ?').get(w.id, req.user.id));
      if (!mine) throw httpError(400, 'Pick a work from your gallery, or a project.');
      workId = w.id;
    }
    const before = userLevel(req.user.id, d.field_id).level;
    db.prepare(
      `INSERT INTO spring_submissions (deliverable_id, user_id, work_id, project_id) VALUES (?, ?, ?, ?)
       ON CONFLICT(deliverable_id, user_id) DO UPDATE SET work_id = excluded.work_id, project_id = excluded.project_id, created_at = datetime('now')`
    ).run(d.id, req.user.id, workId, projectId);
    db.prepare('INSERT OR IGNORE INTO user_fields (user_id, field_id) VALUES (?, ?)').run(req.user.id, d.field_id);
    const me = userLevel(req.user.id, d.field_id);
    const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(d.field_id);
    if (me.level !== before) notify(req.user.id, `You reached ${me.level[0].toUpperCase() + me.level.slice(1)} in ${f.name}`, `/spring-field.html?f=${f.slug}`);
    res.json({ me, levelled_up: me.level !== before });
  })
);

router.delete(
  '/spring/deliverables/:id/submit',
  requireAuth,
  route((req, res) => {
    const d = db.prepare('SELECT * FROM spring_deliverables WHERE id = ?').get(req.params.id);
    if (!d) throw httpError(404, 'Deliverable not found.');
    db.prepare('DELETE FROM spring_submissions WHERE deliverable_id = ? AND user_id = ?').run(d.id, req.user.id);
    res.json({ me: userLevel(req.user.id, d.field_id) });
  })
);

module.exports = router;
module.exports.buildPath = buildPath;
module.exports.STAGES = STAGES;
