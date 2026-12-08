// Plans and their limits. The project lead's plan decides how big a project's team can be.
//   Starter (free):   3 active projects, teams of up to 4 people
//   Studio ($5/mo):   unlimited projects, up to 20 people per project
//   Atelier+ ($10/mo): unlimited projects and unlimited people
// Finished projects don't count towards the project limit, so your history never blocks you.
// Billing isn't connected yet: plans are set with `npm run plan -- <email> <starter|studio|plus>`.
const db = require('./db');

const PLANS = {
  free: { id: 'free', name: 'Starter', price: 0, projects: 3, members: 4 },
  studio: { id: 'studio', name: 'Studio', price: 5, projects: Infinity, members: 20 },
  plus: { id: 'plus', name: 'Atelier+', price: 10, projects: Infinity, members: Infinity },
};
const ALIASES = { starter: 'free', 'atelier+': 'plus', pro: 'plus', full: 'plus' };

function planOf(user) {
  const id = user && user.plan;
  return PLANS[id] || PLANS[ALIASES[id]] || PLANS.free;
}
function planById(id) {
  return PLANS[id] || PLANS[ALIASES[String(id || '').toLowerCase()]] || null;
}

const fmt = (n) => (n === Infinity ? 'unlimited' : String(n));
function limitError(message) {
  const err = new Error(message);
  err.status = 403;
  err.code = 'plan_limit';
  return err;
}

function activeProjects(userId) {
  return db.prepare('SELECT COUNT(*) c FROM projects WHERE owner_id = ? AND finished = 0').get(userId).c;
}
function teamSize(projectId) {
  return db.prepare('SELECT COUNT(*) c FROM project_members WHERE project_id = ?').get(projectId).c;
}

function assertCanCreateProject(user) {
  const plan = planOf(user);
  if (activeProjects(user.id) >= plan.projects) {
    throw limitError(
      `The ${plan.name} plan includes ${plan.projects} active projects. Finish or delete one, or upgrade to Studio for unlimited projects.`
    );
  }
}

// adding: how many people are about to join. Uses the project lead's plan.
function assertRoomOnTeam(projectId, adding = 1) {
  const p = db.prepare('SELECT owner_id, name FROM projects WHERE id = ?').get(projectId);
  if (!p) return;
  const owner = db.prepare('SELECT id, plan FROM users WHERE id = ?').get(p.owner_id);
  const plan = planOf(owner);
  const size = teamSize(projectId);
  if (size + adding > plan.members) {
    const next = plan.id === 'free' ? 'Studio (up to 20 people)' : 'Atelier+ (no limit)';
    throw limitError(
      `${p.name} is full: the lead’s ${plan.name} plan allows teams of up to ${plan.members}. The lead can upgrade to ${next} to add more people.`
    );
  }
}

// What the account page shows: the plan, its limits and how much is used.
function usage(user) {
  const plan = planOf(user);
  const projects = db
    .prepare('SELECT id, name FROM projects WHERE owner_id = ? AND finished = 0 ORDER BY created_at DESC')
    .all(user.id)
    .map((p) => ({ ...p, members: teamSize(p.id) }));
  return {
    plan: { ...plan, projects: fmt(plan.projects), members: fmt(plan.members) },
    active_projects: projects.length,
    projects,
  };
}

module.exports = { PLANS, planOf, planById, assertCanCreateProject, assertRoomOnTeam, usage, activeProjects, teamSize };
