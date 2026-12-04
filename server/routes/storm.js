// Storm: turns "what I want to make + the tools I'll use" (plus optional references
// from the canvas) into a build workflow: the parts to create, in order, each with
// step-by-step instructions. Uses a free AI provider (see server/ai.js) and falls back
// to a built-in outline when none is reachable.
const path = require('path');
const fs = require('fs');
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { route, httpError, clean, getTaskOr404, assertMember } = require('../helpers');
const ai = require('../ai');

const router = express.Router();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const lastCall = new Map();

const SYSTEM = `You are Storm, the production planner inside Atelier, a creative collaboration tool.
You turn a creative goal into a practical build workflow.
1. Break the goal into the distinct parts the person must create, in the order they should make them (blockout and foundations first, polish, lighting and export last).
2. For every part, write concrete step-by-step instructions for the tools they named: real menu paths, panels, shortcuts, modifiers, settings and values where they help. Pitch it at a motivated intermediate. One action per step.
3. If references are attached or described, study them and tie the parts and steps to what is in them (shapes, proportions, materials, colour, lighting, mood, composition). Say what you took from them.
4. Keep it achievable. No filler, no motivational talk.
Reply with JSON only, no markdown.`;

function schemaPrompt({ goal, tools, refs }) {
  return `Goal: ${goal}
Tools: ${tools.length ? tools.join(', ') : 'not specified (pick the most common free tool for this job and say so in "tools")'}
${refs.length ? `References from the canvas:\n${refs.map((r, i) => `  ${i + 1}. ${r}`).join('\n')}` : 'References: none'}

Return this JSON shape:
{
  "title": "short workflow name, max 60 characters",
  "summary": "one or two sentences on the approach",
  "tools": ["tool names used"],
  "reference_notes": "what you took from the references, or an empty string",
  "items": [
    {
      "name": "part to create, max 40 characters",
      "goal": "one sentence: what this part is and what it should look like",
      "time": "rough time, e.g. 30–45 min",
      "steps": ["4 to 8 imperative steps, each under 160 characters"]
    }
  ],
  "tips": ["up to 4 short pro tips"]
}
Use between 3 and 8 items.`;
}

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
function normalise(raw, goal, tools) {
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((it) => ({
      name: str(it.name || it.title, 48),
      goal: str(it.goal || it.description, 220),
      time: str(it.time || it.estimate, 30),
      steps: (Array.isArray(it.steps) ? it.steps : [])
        .map((s) => str(typeof s === 'string' ? s : s.text || s.step, 220))
        .filter(Boolean)
        .slice(0, 10),
    }))
    .filter((it) => it.name && it.steps.length)
    .slice(0, 8);
  if (!items.length) throw new Error('The AI reply had no usable steps');
  return {
    title: str(raw.title, 70) || str(goal, 60),
    summary: str(raw.summary, 400),
    tools: (Array.isArray(raw.tools) ? raw.tools : tools).map((t) => str(t, 40)).filter(Boolean).slice(0, 8),
    reference_notes: str(raw.reference_notes, 400),
    items,
    tips: (Array.isArray(raw.tips) ? raw.tips : []).map((t) => str(t, 200)).filter(Boolean).slice(0, 4),
  };
}

// Built-in outline used when no AI provider is reachable. Generic but usable.
function offlineOutline(goal, tools) {
  const tool = tools[0] || 'your tool of choice';
  const ref = 'your reference';
  return {
    title: str(goal, 60),
    summary: `A general build order for ${goal}. Connect a free AI key to get steps written for ${tool} and your references.`,
    tools: tools.length ? tools : [tool],
    reference_notes: '',
    offline: true,
    items: [
      { name: 'Plan & gather references', goal: 'Decide scope, style and the key shots or views.', time: '20–30 min', steps: [`List every element ${goal} needs.`, `Collect 3–5 references and pin them to this canvas.`, 'Mark the hero element and what can stay simple.', 'Set your canvas, scene or document size and units.'] },
      { name: 'Block out the layout', goal: 'Rough shapes in the right places and proportions.', time: '30–60 min', steps: [`In ${tool}, create simple placeholder shapes for each element.`, `Match the overall layout and proportions to ${ref}.`, 'Check the composition from the main viewpoint.', 'Save a version before adding detail.'] },
      { name: 'Build the main elements', goal: 'Turn the blockout into finished main pieces.', time: '1–3 hrs', steps: ['Start with the hero element, then the largest supporting pieces.', 'Reuse and duplicate repeating parts instead of rebuilding them.', 'Keep names and layers/collections organised as you go.', 'Compare against the reference every few steps.'] },
      { name: 'Details, materials & colour', goal: 'Surface detail, colour and texture that sell the look.', time: '1–2 hrs', steps: ['Define a small palette from the reference.', 'Apply base materials or colours to every element.', 'Add detail only where the eye lands first.', 'Remove anything that adds noise without meaning.'] },
      { name: 'Lighting, polish & export', goal: 'Final mood, review and delivery.', time: '45–90 min', steps: ['Set the key light or main contrast to match the mood.', 'Do a full review pass at final size.', 'Export at the delivery spec (format, size, frame rate).', 'Add the exported file as a deliverable link on this task.'] },
    ],
    tips: ['Work big to small: layout first, detail last.', 'Save numbered versions so you can roll back.'],
  };
}

function loadImages(refs) {
  const images = [];
  for (const r of refs) {
    if (images.length >= 3) break;
    if (r.kind !== 'image' || typeof r.url !== 'string') continue;
    const m = r.url.match(/^\/uploads\/([A-Za-z0-9._-]+)$/);
    if (!m) continue;
    const file = path.join(UPLOAD_DIR, path.basename(m[1]));
    const mime = IMAGE_TYPES[path.extname(file).toLowerCase()];
    if (!mime || !fs.existsSync(file)) continue;
    const size = fs.statSync(file).size;
    if (size > 4 * 1024 * 1024) continue;
    images.push({ mime, data: fs.readFileSync(file).toString('base64'), title: str(r.title, 60) });
  }
  return images;
}

router.get(
  '/storm/status',
  requireAuth,
  route((_req, res) => res.json(ai.status()))
);

router.post(
  '/storm/workflow',
  requireAuth,
  route(async (req, res) => {
    const goal = clean(req.body.goal, 500);
    if (!goal) throw httpError(400, 'Tell Storm what you want to make.');
    const tools = (Array.isArray(req.body.tools) ? req.body.tools : String(req.body.tools || '').split(','))
      .map((t) => str(t, 40))
      .filter(Boolean)
      .slice(0, 8);
    let projectId = null;
    if (req.body.task_id) {
      const t = getTaskOr404(req.body.task_id);
      assertMember(t.project_id, req.user);
      projectId = t.project_id;
    }
    const now = Date.now();
    if (now - (lastCall.get(req.user.id) || 0) < 3000) throw httpError(429, 'Give Storm a few seconds between requests.');
    lastCall.set(req.user.id, now);

    const refsIn = Array.isArray(req.body.references) ? req.body.references.slice(0, 8) : [];
    const images = loadImages(refsIn);
    const refLines = refsIn
      .map((r) => {
        if (r.kind === 'image') return `Image “${str(r.title, 60) || 'reference'}”${images.some((i) => i.title === str(r.title, 60)) ? ' (attached)' : ''}`;
        return `${str(r.title, 60) || 'Note'}: ${str(r.text, 600)}`;
      })
      .filter(Boolean);

    let workflow;
    let provider;
    try {
      const out = await ai.generateJSON({ system: SYSTEM, prompt: schemaPrompt({ goal, tools, refs: refLines }), images });
      workflow = normalise(out.data, goal, tools);
      provider = out.provider;
    } catch (e) {
      if (process.env.NODE_ENV !== 'test') console.warn('[storm] falling back to offline outline:', e.message, e.details || '');
      workflow = offlineOutline(goal, tools);
      provider = { id: 'offline', label: 'Offline outline', model: '', vision: false };
    }
    const info = db
      .prepare('INSERT INTO storm_ideas (user_id, project_id, prompt, ideas) VALUES (?, ?, ?, ?)')
      .run(req.user.id, projectId, goal, JSON.stringify({ kind: 'workflow', goal, tools, workflow, provider }));
    res.json({ id: info.lastInsertRowid, goal, tools, workflow, provider, used_images: images.length });
  })
);

const sessionOut = (r) => {
  let d = {};
  try {
    d = JSON.parse(r.ideas);
  } catch {
    /* old row */
  }
  return d && d.kind === 'workflow' ? { id: r.id, goal: r.prompt, created_at: r.created_at, project_id: r.project_id, ...d } : null;
};

router.get(
  '/storm',
  requireAuth,
  route((req, res) => {
    const rows = db.prepare('SELECT * FROM storm_ideas WHERE user_id = ? ORDER BY id DESC LIMIT 30').all(req.user.id);
    res.json({ sessions: rows.map(sessionOut).filter(Boolean).slice(0, 20) });
  })
);

router.get(
  '/storm/:id',
  requireAuth,
  route((req, res) => {
    const r = db.prepare('SELECT * FROM storm_ideas WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    const s = r && sessionOut(r);
    if (!s) throw httpError(404, 'Storm session not found.');
    res.json({ session: s });
  })
);

module.exports = router;
