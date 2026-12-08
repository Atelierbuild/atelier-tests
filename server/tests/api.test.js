// Smoke tests for the main API flows. Run with `npm test`.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-test-'));
process.env.NODE_ENV = 'test';
// Tests never call real AI services.
for (const k of ['GEMINI_API_KEY', 'GROQ_API_KEY', 'STORM_API_BASE']) process.env[k] = '';
process.env.STORM_DISABLE_POLLINATIONS = '1';
const { app } = require('../index');

let server;
let base;
let cookie = '';

async function call(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

test('demo login works and bad passwords are rejected', async () => {
  assert.equal((await call('POST', '/auth/login', { email: 'demo@atelier.app', password: 'nope' })).status, 401);
  const ok = await call('POST', '/auth/login', { email: 'demo@atelier.app', password: 'atelier123' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.name, 'Emmanuel Adams');
});

test('create a project with default phases and a task', async () => {
  const { status, body } = await call('POST', '/projects', { name: 'Test Film', type: 'Short', description: 'A test' });
  assert.equal(status, 201);
  const detail = await call('GET', `/projects/${body.project.id}`);
  assert.equal(detail.body.phases.length, 3);
  const t = await call('POST', `/projects/${body.project.id}/tasks`, { title: 'Storyboard', phase_id: detail.body.phases[0].id });
  assert.equal(t.status, 201);
  assert.equal(t.body.task.dossier_initialized, false);
});

test('dossier: first open shows initiation, init creates a page, later opens go to canvas', async () => {
  const { body: list } = await call('GET', '/tasks/pending');
  const task = list.tasks.find((t) => t.title === 'Storyboard');
  const first = await call('GET', `/tasks/${task.id}/dossier`);
  assert.equal(first.body.initialized, false);
  const init = await call('POST', `/tasks/${task.id}/dossier/init`, { template: 'workflow' });
  assert.equal(init.status, 201);
  const page = await call('GET', `/dossier/pages/${init.body.page_id}`);
  assert.equal(page.body.page.data.nodes.length, 4);
  const again = await call('GET', `/tasks/${task.id}/dossier`);
  assert.equal(again.body.initialized, true);
});

test('non-members cannot read a private project', async () => {
  const { body } = await call('POST', '/projects', { name: 'Secret' });
  cookie = '';
  await call('POST', '/auth/signup', { name: 'Stranger', email: 'stranger@example.com', password: 'password123' });
  const res = await call('GET', `/projects/${body.project.id}`);
  assert.equal(res.status, 403);
});

test('dossier templates and deliverable links', async () => {
  await call('POST', '/auth/login', { email: 'demo@atelier.app', password: 'atelier123' });
  const tpl = await call('GET', '/dossier/templates');
  assert.equal(tpl.status, 200);
  assert.deepEqual(tpl.body.templates.map((t) => t.key).sort(), ['deliverables', 'joint', 'moodboard', 'storm', 'workflow']);
  assert.ok(tpl.body.templates.find((t) => t.key === 'deliverables').data.nodes.some((n) => n.type === 'link'));

  const p = await call('POST', '/projects', { name: 'Deliverable test', category: 'Film' });
  const t = await call('POST', `/projects/${p.body.project.id}/tasks`, { title: 'Final cut' });
  const id = t.body.task.id;
  assert.equal((await call('POST', `/tasks/${id}/deliverables`, { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('POST', `/tasks/${id}/deliverables`, { url: '' })).status, 400);
  const d = await call('POST', `/tasks/${id}/deliverables`, { url: 'vimeo.com/123', title: 'Cut v3' });
  assert.equal(d.status, 201);
  assert.equal(d.body.deliverable.url, 'https://vimeo.com/123');
  assert.equal((await call('GET', `/tasks/${id}/deliverables`)).body.deliverables.length, 1);
  assert.ok((await call('GET', '/deliverables')).body.deliverables.some((x) => x.title === 'Cut v3'));
  assert.equal((await call('DELETE', `/deliverables/${d.body.deliverable.id}`)).status, 200);
  assert.equal((await call('GET', `/tasks/${id}/deliverables`)).body.deliverables.length, 0);
});

test('storm builds a workflow (offline outline without an AI key)', async () => {
  await call('POST', '/auth/login', { email: 'demo@atelier.app', password: 'atelier123' });
  assert.equal((await call('GET', '/storm/status')).body.provider, 'offline');
  assert.equal((await call('POST', '/storm/workflow', { goal: '' })).status, 400);
  const r = await call('POST', '/storm/workflow', {
    goal: 'a city scene in Blender',
    tools: 'Blender, Substance Painter',
    references: [{ kind: 'image', url: '/uploads/../../etc/passwd', title: 'evil' }, { kind: 'text', title: 'Mood', text: 'rainy neon' }],
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.provider.id, 'offline');
  assert.equal(r.body.used_images, 0);
  assert.ok(r.body.workflow.items.length >= 3);
  assert.ok(r.body.workflow.items.every((it) => it.name && it.steps.length));
  assert.deepEqual(r.body.workflow.tools, ['Blender', 'Substance Painter']);
  assert.equal((await call('POST', '/storm/workflow', { goal: 'too fast' })).status, 429);
  const hist = await call('GET', '/storm');
  assert.ok(hist.body.sessions.some((x) => x.id === r.body.id));
  assert.equal((await call('GET', `/storm/${r.body.id}`)).body.session.goal, 'a city scene in Blender');
});

test('storm parses fenced JSON from AI replies', () => {
  const { parseJSON } = require('../ai');
  assert.deepEqual(parseJSON('Sure!\n```json\n{"title":"x","items":[]}\n```'), { title: 'x', items: [] });
});

test('people filters: fits your open roles, near you, and invitations to join', async () => {
  await call('POST', '/auth/login', { email: 'demo@atelier.app', password: 'atelier123' });
  // Seeded: demo user is in Lagos, Nigeria and leads Project Ivy, which needs a Cinematographer.
  const fit = await call('GET', '/gallery/creators?role=all');
  const carlo = fit.body.creators.find((c) => c.handle === 'carlo');
  assert.ok(carlo, 'a cinematographer fits the Cinematographer role');
  assert.ok(carlo.fits.some((f) => f.title === 'Cinematographer'));
  assert.ok(!fit.body.creators.some((c) => c.handle === 'emmanuel'), 'you never match yourself');
  const city = await call('GET', '/gallery/creators?near=city');
  assert.ok(city.body.creators.every((c) => c.location.startsWith('Lagos')));
  const country = await call('GET', '/gallery/creators?near=country');
  assert.ok(country.body.creators.length >= city.body.creators.length);
  assert.ok(country.body.creators.every((c) => c.location.endsWith('Nigeria')));

  const mine = await call('GET', '/talent/mine');
  const role = mine.body.roles.find((r) => r.title === 'Cinematographer');
  const sent = await call('POST', `/projects/${role.project_id}/invites`, { user_id: carlo.id, role_id: role.id, message: 'Join us' });
  assert.equal(sent.status, 201);
  assert.equal((await call('POST', `/projects/${role.project_id}/invites`, { user_id: carlo.id })).status, 400, 'no duplicate invites');

  await call('POST', '/auth/logout');
  await call('POST', '/auth/login', { email: 'carlo@atelier.app', password: 'atelier123' });
  const inbox = await call('GET', '/invites');
  assert.equal(inbox.body.invites.length, 1);
  assert.equal(inbox.body.invites[0].role.terms, '10% share');
  const ok = await call('POST', `/invites/${inbox.body.invites[0].id}/accept`);
  assert.equal(ok.status, 200);
  const proj = await call('GET', `/projects/${role.project_id}`);
  assert.equal(proj.status, 200, 'accepting makes you a member');
  await call('POST', '/auth/logout');
});

test('accounts: weak passwords, plan limits, sessions and deleting an account', async () => {
  await call('POST', '/auth/logout');
  assert.equal((await call('POST', '/auth/signup', { name: 'Ada', email: 'ada@example.com', password: 'password' })).status, 400, 'common passwords are refused');
  const s = await call('POST', '/auth/signup', { name: 'Ada', email: 'ada@example.com', password: 'a long safe phrase' });
  assert.equal(s.status, 201);
  assert.equal(s.body.user.plan, 'free');

  // Starter: 3 active projects
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const r = await call('POST', '/projects', { name: `Ada ${i}` });
    assert.equal(r.status, 201);
    ids.push(r.body.project.id);
  }
  const fourth = await call('POST', '/projects', { name: 'One too many' });
  assert.equal(fourth.status, 403);
  assert.equal(fourth.body.code, 'plan_limit');

  // Starter: teams of 4 (Ada + 3)
  for (const h of ['helena', 'mario', 'marina']) assert.equal((await call('POST', `/projects/${ids[0]}/members`, { handle: h })).status, 201);
  const fifth = await call('POST', `/projects/${ids[0]}/members`, { handle: 'sandra' });
  assert.equal(fifth.status, 403);
  assert.equal(fifth.body.code, 'plan_limit');
  const plan = await call('GET', '/auth/plan');
  assert.equal(plan.body.active_projects, 3);

  // Changing the password keeps this session and checks the old one
  assert.equal((await call('POST', '/auth/password', { current: 'wrong', next: 'another long phrase' })).status, 400);
  assert.equal((await call('POST', '/auth/password', { current: 'a long safe phrase', next: 'another long phrase' })).status, 200);
  assert.equal((await call('GET', '/auth/me')).body.user.email, 'ada@example.com');

  // Requests from other sites are refused
  const res = await fetch(base + '/projects', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, origin: 'https://evil.example' }, body: '{"name":"x"}' });
  assert.equal(res.status, 403);

  // Delete the account
  assert.equal((await call('DELETE', '/auth/me', { password: 'another long phrase', confirm: 'nope' })).status, 400);
  assert.equal((await call('DELETE', '/auth/me', { password: 'another long phrase', confirm: 'DELETE' })).status, 200);
  assert.equal((await call('GET', '/auth/me')).body.user, null);
  assert.equal((await call('POST', '/auth/login', { email: 'ada@example.com', password: 'another long phrase' })).status, 401);
});
