// Builds a starter timeline (phases with dated tasks) for a project.
// Asks the AI first; if no AI service answers, falls back to a built-in plan for the kind of
// project, so the button always gives people something they can edit.
const ai = require('./ai');
const { clean } = require('./helpers');

const SYSTEM =
  'You are a seasoned producer and project planner for creative teams (film, music, art, writing, design, games, technology). ' +
  'You break projects into clear phases and concrete, doable tasks with sensible timing. Reply with JSON only.';

function prompt({ name, type, category, description, days, phases, solo }) {
  return `Plan a timeline for this project.

Project: ${name}
Kind: ${type || category}${type && category && type !== category ? ` (${category})` : ''}
${description ? `About it: ${description}\n` : ''}Length: about ${days} days from today
Team: ${solo ? 'one person working alone' : 'a small team'}
${
  phases.length
    ? `Use these phases, in this order, with these exact names: ${phases.map((p) => `"${p}"`).join(', ')}.`
    : 'Choose 3 to 6 phases that suit this kind of project.'
}

Rules:
- 3 to 6 tasks per phase, 12 to 30 tasks in total.
- Each task is one concrete piece of work, titled with a verb (e.g. "Lock the shooting script"), at most 60 characters.
- "description": one or two plain sentences on what done looks like.
- "day": whole number of days from today when the task is due, between 1 and ${days}. Phases run in order, so days increase through the plan.
- Use the vocabulary of this field. No generic filler like "Kickoff meeting" unless it really matters.

Return exactly:
{"phases":[{"name":"...","tasks":[{"title":"...","description":"...","day":7}]}]}`;
}

// ---- Built-in fallback plans (used when no AI service answers) ----
const T = (title, description, at) => ({ title, description, at });
const FALLBACK = {
  Film: [
    ['Pre Production Phase', [T('Lock the script', 'Final draft agreed by the team, with page count and scene list.', 0.06), T('Break down the script', 'Every scene listed with cast, locations, props and wardrobe.', 0.1), T('Cast the main roles', 'Leads confirmed and availability noted.', 0.16), T('Scout and secure locations', 'Each location visited, photographed and booked.', 0.2), T('Build the shooting schedule', 'Day-by-day schedule shared with cast and crew.', 0.25), T('Make the shot list and storyboards', 'Key scenes boarded; shot list for every shooting day.', 0.3)]],
    ['Production Phase', [T('Prep gear and run a camera test', 'Camera, sound and lighting checked; test footage reviewed.', 0.35), T('Shoot the first block of scenes', 'Planned scenes captured; footage backed up twice.', 0.45), T('Shoot the remaining scenes', 'Every scene in the schedule captured.', 0.58), T('Capture pickups and B-roll', 'Missing shots and cutaways filmed.', 0.63), T('Back up and log all footage', 'Footage organised by scene and take, with notes.', 0.66)]],
    ['Post Production Phase', [T('Assemble the rough cut', 'All scenes in order for a first watch.', 0.75), T('Get feedback and lock the edit', 'Notes addressed; picture locked.', 0.83), T('Sound design and mix', 'Dialogue cleaned, effects and music mixed.', 0.89), T('Colour grade', 'Consistent look across every scene.', 0.93), T('Titles, credits and final export', 'Deliverable files exported and checked.', 0.97), T('Release or submit', 'Shared online or submitted to festivals.', 1)]],
  ],
  'Visual Art': [
    ['Concept', [T('Define the theme and message', 'A short statement of what the work is about.', 0.08), T('Gather references into a mood board', 'Images, palettes and textures collected.', 0.15), T('Choose medium, size and palette', 'Materials and format decided.', 0.2)]],
    ['Sketches', [T('Make thumbnail sketches', 'Several quick compositions to compare.', 0.3), T('Pick and refine a composition', 'One direction chosen and refined.', 0.4), T('Do colour and value studies', 'Small studies to test the palette.', 0.5)]],
    ['Final Pieces', [T('Block in the final piece', 'Main shapes and values laid down.', 0.65), T('Render details', 'Focal areas finished to full detail.', 0.82), T('Review and make final touches', 'Feedback addressed; edges and highlights polished.', 0.92), T('Photograph or scan the work', 'High-quality images for sharing and print.', 0.96), T('Share and publish', 'Posted to your gallery and channels.', 1)]],
  ],
  Technology: [
    ['Plan', [T('Write the problem statement', 'Who it is for and what it solves, in a page.', 0.05), T('List must-have features', 'A short, prioritised feature list.', 0.1), T('Choose the tech stack', 'Languages, services and hosting decided.', 0.14)]],
    ['Design', [T('Map the user flows', 'Main journeys sketched end to end.', 0.2), T('Wireframe the key screens', 'Low-fidelity layouts for each main screen.', 0.27), T('Design the UI', 'High-fidelity screens and a small component kit.', 0.35)]],
    ['Build', [T('Set up the project and repo', 'Codebase, environments and deploys working.', 0.4), T('Build the core features', 'Must-have features working end to end.', 0.62), T('Connect data and accounts', 'Storage, sign-in and integrations in place.', 0.7)]],
    ['Test', [T('Test with real users', 'At least five people try it; notes collected.', 0.8), T('Fix the top issues', 'Blocking bugs and confusing spots fixed.', 0.88)]],
    ['Launch', [T('Prepare the launch page and assets', 'Screenshots, copy and links ready.', 0.94), T('Launch', 'Live and announced.', 1)]],
  ],
  Music: [
    ['Writing', [T('Collect ideas and voice memos', 'Hooks, chord ideas and lyrics gathered.', 0.08), T('Write the songs', 'Structure, melody and lyrics finished.', 0.25), T('Make demos', 'Rough demos to judge arrangements.', 0.32)]],
    ['Recording', [T('Plan sessions and book the studio', 'Dates, players and gear confirmed.', 0.38), T('Record rhythm tracks', 'Drums, bass and guides captured.', 0.48), T('Record vocals and overdubs', 'Lead vocals, harmonies and extra parts done.', 0.6)]],
    ['Mixing & Mastering', [T('Edit and comp takes', 'Best takes chosen and tightened.', 0.68), T('Mix the songs', 'Balanced mixes approved by the team.', 0.8), T('Master the release', 'Final masters at release loudness.', 0.86)]],
    ['Release', [T('Make the cover art', 'Artwork in the sizes the platforms need.', 0.9), T('Distribute to platforms', 'Uploaded with release date and credits.', 0.94), T('Run the release promo', 'Posts, snippets and outreach scheduled.', 1)]],
  ],
  Writing: [
    ['Outline', [T('Define the premise', 'One paragraph on the story or argument.', 0.06), T('Research', 'Notes and sources gathered.', 0.14), T('Write the outline', 'Chapter or section beats in order.', 0.2)]],
    ['Drafting', [T('Write the first third', 'Opening sections drafted.', 0.38), T('Write the middle', 'Middle sections drafted.', 0.55), T('Finish the first draft', 'A complete draft, start to end.', 0.68)]],
    ['Editing', [T('Structural edit', 'Big-picture fixes to order and pacing.', 0.78), T('Line edit', 'Sentences tightened throughout.', 0.86), T('Get reader feedback', 'Notes from at least two readers addressed.', 0.9)]],
    ['Publishing', [T('Proofread and format', 'Clean, formatted manuscript.', 0.95), T('Publish or submit', 'Released or sent to publishers.', 1)]],
  ],
  Other: [
    ['Plan', [T('Define the goal', 'What finished looks like, in a few lines.', 0.08), T('Gather references and resources', 'Inspiration, tools and materials ready.', 0.15), T('Break the work into steps', 'A clear list of what has to happen.', 0.2)]],
    ['Make', [T('Make the first version', 'A complete first pass.', 0.45), T('Get feedback', 'Notes from people you trust.', 0.6), T('Make the second version', 'Feedback worked in.', 0.78)]],
    ['Finish', [T('Polish the details', 'Final fixes and finishing touches.', 0.88), T('Prepare it for sharing', 'Photos, files or links ready.', 0.94), T('Share it', 'Published and added to your gallery.', 1)]],
  ],
};

function fallbackPlan(category, days, phases) {
  const base = FALLBACK[category] || FALLBACK.Other;
  // Keep the person's own phase names where the count lines up; otherwise use the built-in ones.
  const names = phases.length === base.length ? phases : base.map((b) => b[0]);
  return base.map(([, tasks], i) => ({
    name: names[i],
    tasks: tasks.map((t) => ({ title: t.title, description: t.description, day: Math.max(1, Math.round(t.at * days)) })),
  }));
}

// Make whatever the AI returned safe and sensible.
function tidy(raw, days, phases) {
  const list = Array.isArray(raw?.phases) ? raw.phases : [];
  let lastDay = 1;
  const out = [];
  for (const [i, ph] of list.slice(0, 8).entries()) {
    const name = clean(phases[i] || ph?.name, 80);
    if (!name) continue;
    const tasks = [];
    for (const t of (Array.isArray(ph.tasks) ? ph.tasks : []).slice(0, 8)) {
      const title = clean(t?.title, 120);
      if (!title) continue;
      let day = Math.round(Number(t.day));
      if (!Number.isFinite(day)) day = lastDay;
      day = Math.min(days, Math.max(lastDay, day, 1));
      lastDay = day;
      tasks.push({ title, description: clean(t.description, 600), day });
    }
    if (tasks.length) out.push({ name, tasks });
  }
  return out;
}

const DURATIONS = [14, 30, 60, 90, 180];

async function draftPlan(input) {
  const days = Math.min(365, Math.max(7, Math.round(Number(input.days) || 30)));
  const phases = (Array.isArray(input.phases) ? input.phases : []).map((p) => clean(p, 80)).filter(Boolean).slice(0, 12);
  const ctx = {
    name: clean(input.name, 80) || 'Untitled project',
    type: clean(input.type, 80),
    category: clean(input.category, 40) || 'Other',
    description: clean(input.description, 1200),
    days,
    phases,
    solo: !!input.solo,
  };
  try {
    const { data, provider } = await ai.generateJSON({ system: SYSTEM, prompt: prompt(ctx) });
    const plan = tidy(data, days, phases);
    const count = plan.reduce((n, p) => n + p.tasks.length, 0);
    if (plan.length && count >= 4) return { phases: plan, days, source: 'ai', provider: provider.label };
  } catch (e) {
    console.warn('[planner] AI unavailable, using the built-in plan:', e.message);
  }
  return { phases: fallbackPlan(ctx.category, days, phases), days, source: 'template' };
}

// Plan from the browser, ready to save: same tidying, never trusted as-is.
function sanitizePlan(phasesIn, days = 365) {
  return tidy({ phases: phasesIn }, days, []);
}

function dueDate(day, start = new Date()) {
  const d = new Date(start);
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + day);
  return d.toISOString().slice(0, 10);
}

module.exports = { draftPlan, sanitizePlan, dueDate, DURATIONS, fallbackPlan, tidy };
