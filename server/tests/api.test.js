// Smoke tests for the main API flows. Run with `npm test`.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-test-'));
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
