// Spring: Atelier's learning academy (fields → lessons → resources).
// Also hosts Storm, the idea generator (placeholder logic until an AI provider is connected).
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { route, httpError, clean } = require('../helpers');

const router = express.Router();

router.get(
  '/spring/fields',
  route((req, res) => {
    const fields = db.prepare('SELECT * FROM spring_fields ORDER BY id').all();
    const mine = req.user
      ? db.prepare('SELECT field_id FROM user_fields WHERE user_id = ?').all(req.user.id).map((r) => r.field_id)
      : [];
    res.json({ fields: fields.map((f) => ({ ...f, selected: mine.includes(f.id) })) });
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
    const done = req.user
      ? db.prepare('SELECT lesson_id FROM spring_progress WHERE user_id = ?').all(req.user.id).map((r) => r.lesson_id)
      : [];
    const lessons = db
      .prepare('SELECT * FROM spring_lessons WHERE field_id = ? ORDER BY position, id')
      .all(f.id)
      .map((l) => ({ ...l, completed: done.includes(l.id) }));
    res.json({ field: f, lessons });
  })
);

router.get(
  '/spring/lessons/:id',
  route((req, res) => {
    const l = db.prepare('SELECT * FROM spring_lessons WHERE id = ?').get(req.params.id);
    if (!l) throw httpError(404, 'Lesson not found.');
    const f = db.prepare('SELECT * FROM spring_fields WHERE id = ?').get(l.field_id);
    const siblings = db.prepare('SELECT id, title FROM spring_lessons WHERE field_id = ? ORDER BY position, id').all(f.id);
    const resources = db.prepare('SELECT * FROM spring_resources WHERE lesson_id = ?').all(l.id);
    const related = db
      .prepare('SELECT id, name, type, gradient, cover_url FROM projects WHERE is_public = 1 ORDER BY id LIMIT 3')
      .all();
    const completed = req.user
      ? !!db.prepare('SELECT 1 FROM spring_progress WHERE user_id = ? AND lesson_id = ?').get(req.user.id, l.id)
      : false;
    res.json({ lesson: { ...l, completed }, field: f, siblings, resources, related });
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
    res.json({ completed: !exists });
  })
);

// ---- Storm (placeholder idea generator) ----
// Produces structured prompts from the user's input. Swap `generateIdeas` for a real
// AI call later; the API shape will stay the same.
const ANGLES = [
  ['What if…', (s) => `What if ${s} was told from the point of view of the least important character?`],
  ['Constraint', (s) => `Do ${s} with only one location and three people. What survives?`],
  ['Contrast', (s) => `Pair ${s} with its opposite tone: if it’s dark, find the warmth; if it’s light, find the cost.`],
  ['Visual hook', (s) => `Pick one image that sums up ${s}. Build the opening around it.`],
  ['Audience', (s) => `Who needs ${s} most? Write one sentence that would make them stop scrolling.`],
  ['Stakes', (s) => `What does someone lose if ${s} fails? Make that loss visible early.`],
  ['Reference', (s) => `Name two works ${s} sits between, then list what you will do differently.`],
  ['Next step', (s) => `What is the smallest version of ${s} you could share with the team by Friday?`],
];

function generateIdeas(prompt) {
  const subject = prompt.replace(/[.?!]+$/, '');
  const shuffled = [...ANGLES].sort(() => Math.random() - 0.5).slice(0, 6);
  return shuffled.map(([label, fn]) => ({ label, text: fn(subject) }));
}

router.post(
  '/storm',
  requireAuth,
  route((req, res) => {
    const prompt = clean(req.body.prompt, 400);
    if (!prompt) throw httpError(400, 'Tell Storm what you’re working on.');
    const ideas = generateIdeas(prompt);
    const info = db
      .prepare('INSERT INTO storm_ideas (user_id, project_id, prompt, ideas) VALUES (?, ?, ?, ?)')
      .run(req.user.id, req.body.project_id || null, prompt, JSON.stringify(ideas));
    res.json({ id: info.lastInsertRowid, prompt, ideas, placeholder: true });
  })
);

router.get(
  '/storm',
  requireAuth,
  route((req, res) => {
    const rows = db.prepare('SELECT * FROM storm_ideas WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(req.user.id);
    res.json({ sessions: rows.map((r) => ({ ...r, ideas: JSON.parse(r.ideas) })) });
  })
);

module.exports = router;
