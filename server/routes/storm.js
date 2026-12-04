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
You turn a creative goal into a practical, deeply detailed build workflow that someone can follow click by click.
Rules:
- Break the goal into the distinct parts the person must create, in the order they should make them (blockout and foundations first; polish, lighting and export last).
- Write for the tools they named. Use real menu paths (e.g. Add > Mesh > Cube), panels and tabs, keyboard shortcuts, modifier and node names, and concrete numbers (sizes, values, strengths, units, frame rates, export settings).
- Every step is one focused activity. Explain how to do it AND why it matters, then say how to check it worked.
- If references are attached or described, study them and tie the parts and steps to what is in them (shapes, proportions, materials, colour, lighting, mood, composition, camera). Name the specific things you see.
- Pitch it at a motivated intermediate. No filler, no motivational talk, no "consider" or "you may want to": give the instruction.
Reply with JSON only, no markdown.`;

const STEP_SHAPE = `{
          "title": "the action, imperative, max 90 characters",
          "detail": "3 to 6 sentences: exactly how to do it in the tool (mode, selection, menu path, shortcut, panel, setting names and the values to type), plus why it matters for the result",
          "check": "one short sentence: what you should see when it's right"
        }`;

function contextBlock({ goal, tools, refs }) {
  return `Goal: ${goal}
Tools: ${tools.length ? tools.join(', ') : 'not specified (pick the most common free tool for this job and say so in "tools")'}
${refs.length ? `References from the canvas:\n${refs.map((r, i) => `  ${i + 1}. ${r}`).join('\n')}` : 'References: none'}`;
}

// Quick mode: one call, the whole workflow with detailed steps.
function quickPrompt(ctx) {
  return `${contextBlock(ctx)}

Return this JSON shape:
{
  "title": "short workflow name, max 60 characters",
  "summary": "two or three sentences on the approach and the look you're going for",
  "tools": ["tool names used"],
  "reference_notes": "the specific things you took from the references, or an empty string",
  "items": [
    {
      "name": "part to create, max 40 characters",
      "goal": "one or two sentences: what this part is and exactly what it should look like",
      "time": "rough time, e.g. 30–45 min",
      "steps": [
        ${STEP_SHAPE}
      ]
    }
  ],
  "tips": ["up to 4 pro tips"]
}
Use between 3 and 7 items with 5 to 8 steps each.`;
}

// Deep mode, pass 1: plan the parts.
function outlinePrompt(ctx) {
  return `${contextBlock(ctx)}

First, plan the workflow. Don't write the steps yet.
Inventory every distinct element the person has to build or model (for a city street: road and curbs, a building facade module, windows, fire escapes, a rooftop water tower, a street lamp, a traffic light, neon signs, a taxi, and so on).
Give every element that needs real modelling or making its own part. Only group trivial elements together.
Put setup first (scene, units, camera, reference) and materials, lighting, render or export last.
Return this JSON shape:
{
  "title": "short workflow name, max 60 characters",
  "summary": "two or three sentences on the approach and the look you're going for",
  "tools": ["tool names used"],
  "reference_notes": "the specific things you took from the references, or an empty string",
  "items": [
    {
      "name": "part to create, max 40 characters",
      "goal": "one or two sentences: what this part is and exactly what it should look like",
      "time": "rough time, e.g. 45–60 min",
      "covers": ["3 to 6 short phrases: the sub-tasks this part covers"]
    }
  ],
  "tips": ["up to 4 pro tips"]
}
Use between 6 and 12 items, in build order, with no overlap between them.`;
}

// Deep mode, pass 2: one call per part for the detailed guide.
function expandPrompt(ctx, plan, i) {
  const it = plan.items[i];
  return `${contextBlock(ctx)}

The full plan (${plan.title}):
${plan.items.map((x, k) => `  ${k + 1}. ${x.name}${k === i ? '  <-- write this one' : ''}`).join('\n')}
${plan.reference_notes ? `From the references: ${plan.reference_notes}` : ''}

Write the detailed, click-by-click guide for part ${i + 1}: "${it.name}".
What it should achieve: ${it.goal}
It covers: ${(it.covers || []).join('; ') || 'decide the sub-tasks yourself'}
Assume parts 1 to ${i} are already done${i === 0 ? ' (none yet: start from an empty file or scene)' : ''}. Don't repeat their work, and leave later parts for later.

Return this JSON shape:
{
  "steps": [
    ${STEP_SHAPE}
  ]
}
Go microscopic. If this part is an object, model it from nothing: which mode you're in, exactly what to select (vertices, edges, faces, loops), each operation with its key and the values to type, modifiers in stack order with their settings, when to apply them, naming, and where to place it in the scene relative to the reference.
One operation per step. Write 10 to 18 steps. Someone who has never built this object should be able to follow it without looking anything up.`;
}

const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
function normSteps(list) {
  return (Array.isArray(list) ? list : [])
    .map((s) => {
      if (typeof s === 'string') return { title: str(s, 160), detail: '', check: '' };
      return {
        title: str(s.title || s.action || s.step || s.text, 140),
        detail: str(s.detail || s.how || s.description, 1400),
        check: str(s.check || s.verify || s.result, 240),
      };
    })
    .filter((s) => s.title)
    .slice(0, 20);
}
// Turn whatever the model sent into a clean workflow. `guide` holds the detailed
// steps; `steps` keeps just the action titles (checklists, counts, older clients).
function normalise(raw, goal, tools) {
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map((it) => {
      const guide = normSteps(it.steps || it.guide);
      return {
        name: str(it.name || it.title, 48),
        goal: str(it.goal || it.description, 320),
        time: str(it.time || it.estimate, 30),
        covers: (Array.isArray(it.covers) ? it.covers : []).map((c) => str(c, 80)).filter(Boolean).slice(0, 6),
        guide,
        steps: guide.map((g) => g.title),
      };
    })
    .filter((it) => it.name)
    .slice(0, 12);
  if (!items.length) throw new Error('The AI reply had no usable parts');
  return {
    title: str(raw.title, 70) || str(goal, 60),
    summary: str(raw.summary, 500),
    tools: (Array.isArray(raw.tools) && raw.tools.length ? raw.tools : tools).map((t) => str(t, 40)).filter(Boolean).slice(0, 8),
    reference_notes: str(raw.reference_notes, 500),
    items,
    tips: (Array.isArray(raw.tips) ? raw.tips : []).map((t) => str(t, 220)).filter(Boolean).slice(0, 4),
  };
}

// Run tasks with a small concurrency limit (free tiers allow only a few calls at once).
async function pool(tasks, limit) {
  const out = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      out[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

async function buildWorkflow({ goal, tools, refLines, images, depth }) {
  const ctx = { goal, tools, refs: refLines };
  if (depth === 'quick') {
    const out = await ai.generateJSON({ system: SYSTEM, prompt: quickPrompt(ctx), images });
    const wf = normalise(out.data, goal, tools);
    if (!wf.items.some((it) => it.guide.length)) throw new Error('The AI reply had no steps');
    return { workflow: { ...wf, depth: 'quick' }, provider: out.provider };
  }
  // Deep: plan first, then write each part's guide with the whole plan in view.
  const outline = await ai.generateJSON({ system: SYSTEM, prompt: outlinePrompt(ctx), images });
  const plan = normalise(out_items(outline.data), goal, tools);
  const only = outline.provider.id;
  // Slow, keyless services get one part at a time; keyed ones two.
  const limit = only === 'pollinations' ? 1 : 2;
  const guides = await pool(
    plan.items.map((_, i) => async () => {
      try {
        const r = await ai.generateJSON({ system: SYSTEM, prompt: expandPrompt(ctx, plan, i), images }, { only });
        return normSteps(r.data.steps);
      } catch (e) {
        if (process.env.NODE_ENV !== 'test') console.warn(`[storm] part ${i + 1} detail failed:`, e.message);
        return null;
      }
    }),
    limit
  );
  plan.items.forEach((it, i) => {
    // If one part's detail call failed, fall back to its "covers" list so nothing is empty.
    it.guide = guides[i] && guides[i].length ? guides[i] : it.covers.map((c) => ({ title: c, detail: '', check: '' }));
    it.steps = it.guide.map((g) => g.title);
  });
  const items = plan.items.filter((it) => it.guide.length);
  if (!items.length) throw new Error('No detailed steps came back');
  return { workflow: { ...plan, items, depth: 'deep' }, provider: outline.provider };
}
// The outline has no steps yet; keep items so normalise doesn't drop them.
const out_items = (d) => ({ ...d, items: (d.items || []).map((it) => ({ ...it, steps: [] })) });

// Built-in outline used when no AI provider is reachable. Generic but usable.
function offlineOutline(goal, tools) {
  const tool = tools[0] || 'your tool of choice';
  const g = (title, detail, check) => ({ title, detail, check });
  const parts = [
    ['Plan & gather references', 'Decide scope, style and the key shots or views.', '20–30 min', [
      g(`List every element ${goal} needs`, 'Write each element on a sticky on this canvas, then mark the hero element. Knowing what matters most tells you where to spend detail.', 'You have one hero and a short list of supporting pieces.'),
      g('Collect 3–5 references', 'Drop images onto this canvas and label what each one is for: shape, colour, lighting or mood.', 'Every reference has a clear job.'),
      g('Set your file up', `In ${tool}, set the canvas, scene or document size, units and frame rate you'll deliver at.`, 'Settings match the delivery spec.'),
    ]],
    ['Block out the layout', 'Rough shapes in the right places and proportions.', '30–60 min', [
      g('Place simple stand-in shapes', `In ${tool}, block every element with the simplest shapes you can. Don't add detail yet.`, 'The whole layout reads at a glance.'),
      g('Match proportions to the reference', 'Compare side by side and adjust sizes and spacing until the silhouette matches.', 'Squint: the shapes match the reference.'),
      g('Save a version', 'Save as _v01 before adding detail so you can roll back.', 'A blockout version exists.'),
    ]],
    ['Build the main elements', 'Turn the blockout into finished main pieces.', '1–3 hrs', [
      g('Finish the hero element first', 'Bring the hero to final quality before the supporting pieces so the rest can be judged against it.', 'The hero looks finished on its own.'),
      g('Reuse repeating parts', 'Duplicate or instance anything that repeats instead of rebuilding it.', 'Edits to one copy are quick to roll out.'),
      g('Keep things organised', 'Name layers, objects or collections as you go.', 'You can find any piece in seconds.'),
    ]],
    ['Details, materials & colour', 'Surface detail, colour and texture that sell the look.', '1–2 hrs', [
      g('Pull a palette from the reference', 'Pick 4–6 colours from the reference and save them as swatches.', 'Every colour in the piece comes from the palette.'),
      g('Apply base materials or colours', 'Give every element its base before adding detail anywhere.', 'Nothing is left grey or default.'),
      g('Add detail where the eye lands', 'Concentrate detail near the focal point and keep the edges simpler.', 'The eye goes to the hero first.'),
    ]],
    ['Lighting, polish & export', 'Final mood, review and delivery.', '45–90 min', [
      g('Set the key light or contrast', 'Match the direction and colour of light in the reference.', 'The mood matches the reference.'),
      g('Review at final size', 'View at 100% and on a phone-sized screen and fix anything that falls apart.', 'It reads well at both sizes.'),
      g('Export and link it', 'Export at the delivery spec, then add the file as a deliverable link on this task.', 'The link opens the final file.'),
    ]],
  ];
  return {
    title: str(goal, 60),
    summary: `A general build order for ${goal}. Connect a free AI key to get click-by-click steps written for ${tool} and your references.`,
    tools: tools.length ? tools : [tool],
    reference_notes: '',
    offline: true,
    depth: 'offline',
    items: parts.map(([name, goalText, time, guide]) => ({ name, goal: goalText, time, covers: [], guide, steps: guide.map((x) => x.title) })),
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

    const depth = req.body.depth === 'quick' ? 'quick' : 'deep';
    let workflow;
    let provider;
    try {
      ({ workflow, provider } = await buildWorkflow({ goal, tools, refLines, images, depth }));
    } catch (e) {
      if (process.env.NODE_ENV !== 'test') console.warn('[storm] falling back to offline outline:', e.message, e.details || '');
      workflow = offlineOutline(goal, tools);
      provider = { id: 'offline', label: 'Offline outline', model: '', vision: false };
    }
    const info = db
      .prepare('INSERT INTO storm_ideas (user_id, project_id, prompt, ideas) VALUES (?, ?, ?, ?)')
      .run(req.user.id, projectId, goal, JSON.stringify({ kind: 'workflow', goal, tools, workflow, provider }));
    res.json({ id: info.lastInsertRowid, goal, tools, depth, workflow, provider, used_images: images.length });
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
