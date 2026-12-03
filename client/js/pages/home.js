import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, openPalette } from '../layout.js';
import { $, esc, taskCard, skeletonCards, emptyState, watchRails, handleError } from '../ui.js';
import { bindTaskCards, projectCard } from '../tasks-shared.js';

const user = await mountShell({ active: 'home' });

const hour = new Date().getHours();
const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
const first = esc(user.name.split(' ')[0]);

const QUICK = [
  ['Storm', 'zap', '/storm.html', '#f1e8ff', '#7c3aed'],
  ['Create', 'plus', '/new-project.html', '#e7f0ff', '#2563eb'],
  ['Collaborate', 'users', '/conversations.html', '#e3f7f4', '#0f766e'],
  ['Gallery', 'grid', '/gallery.html', '#ffe8ef', '#e11d48'],
  ['Tasks', 'checkCircle', '/projects.html?view=upcoming', '#eaf7e6', '#15803d'],
  ['Spring', 'cap', '/spring.html', '#fff1e3', '#c2410c'],
  ['Converse', 'chat', '/conversations.html?new=1', '#efeaff', '#5b21b6'],
  ['Your Gallery', 'image', '/gallery.html?tab=mine', '#eef0f3', '#3f3f46'],
];

$('#content').innerHTML = `
  <div class="offer-row"><a class="offer" href="/pricing.html"><span class="offer-tag">ANNUAL OFFER</span><span><strong>Get 1 month free</strong> <span class="muted">· same plans, billed once a year</span></span><span class="btn btn-dark btn-sm">See pricing</span></a></div>
  <section class="hero">
    <h1>${greeting} ${first}, start creating!</h1>
    <form class="home-search" id="home-search" role="search">
      ${icon('search')}
      <input type="text" placeholder="What would you be doing today?" aria-label="Search or jump to anything">
      <span class="kbd">⌘K</span>
    </form>
  </section>
  <nav class="quick" aria-label="Quick actions">
    ${QUICK.map(([l, i, h, bg, ink]) => `<a href="${h}"><span class="tile" style="--tile:${bg};--tile-ink:${ink}">${icon(i)}</span>${l}</a>`).join('')}
  </nav>
  ${
    localStorage.getItem('atelier.tip.dismissed')
      ? ''
      : `<div class="tip-banner" id="tip"><span class="icon-btn bordered">${icon('keyboard', 'icon-sm')}</span>
          <div class="grow"><strong>Move faster with ⌘K.</strong> <span class="muted">Search projects, tasks and people, or create something new, from anywhere.</span></div>
          <button class="icon-btn" id="tip-close" aria-label="Dismiss tip">${icon('x', 'icon-sm')}</button></div>`
  }
  <div class="home-grid">
    <section class="panel home-projects" aria-labelledby="hp-title">
      <div class="section-head" style="margin-bottom:8px">
        <a class="section-title" id="hp-title" href="/projects.html">Projects ${icon('chevronRight', 'icon-sm')}</a>
        <a class="icon-btn bordered" href="/new-project.html" aria-label="New project" style="width:28px;height:28px">${icon('plus', 'icon-sm')}</a>
      </div>
      <div id="home-projects"><div class="skeleton" style="height:80px"></div></div>
    </section>
    <section class="panel home-tasks" aria-labelledby="ht-title">
      <div class="section-head">
        <a class="section-title" id="ht-title" href="/projects.html?view=upcoming">${icon('grid', 'icon-sm')} Pending Tasks ${icon('chevronRight', 'icon-sm')}</a>
      </div>
      <div class="rail-wrap"><div class="rail" id="home-tasks">${skeletonCards(3)}</div></div>
    </section>
  </div>
  <div class="discover-head">
    <div class="tabs" id="disc-tabs" role="tablist">
      ${[['all', 'What’s new'], ['Film', 'Film and TV'], ['Visual Art', 'Visual Art'], ['Technology', 'Technology']]
        .map(([k, l], i) => `<button class="tab${i ? '' : ' active'}" role="tab" data-cat="${k}">${l}</button>`)
        .join('')}
    </div>
    <a class="section-link" href="/discover.html">Explore all ${icon('chevronRight', 'icon-sm')}</a>
  </div>
  <div class="cards-grid" id="discover-grid">${skeletonCards(3)}</div>
`;

$('#home-search').addEventListener('submit', (e) => {
  e.preventDefault();
  openPalette($('#home-search input').value);
});
$('#home-search input').addEventListener('focus', (e) => {
  if (!e.target.value) {
    e.target.blur();
    openPalette();
  }
});
const tipClose = $('#tip-close');
tipClose &&
  tipClose.addEventListener('click', () => {
    localStorage.setItem('atelier.tip.dismissed', '1');
    $('#tip').remove();
  });

// ---- Projects + pending tasks ----
let tasks = [];
const membersCache = {};

async function loadProjects() {
  try {
    const { projects } = await api.get('/projects');
    $('#home-projects').innerHTML = projects.length
      ? projects
          .map((p) => {
            const pct = p.stats.tasks ? Math.round((p.stats.done / p.stats.tasks) * 100) : 0;
            return `<a class="proj-row" href="/project.html?id=${p.id}"><span class="dot" style="--c:${esc(p.color)}"></span><span class="truncate">${esc(p.name)}</span>
              <span class="meta" title="${pct}% of tasks done"><span class="progress" style="--c:${esc(p.color)}"><span style="width:${pct}%"></span></span></span></a>`;
          })
          .join('')
      : `<p class="muted small" style="padding:8px 4px">No projects yet.</p><a class="btn btn-dark btn-sm mt-8" href="/new-project.html">${icon('plus', 'icon-sm')} Create your first</a>`;
  } catch (e) {
    handleError(e);
  }
}

async function loadTasks() {
  try {
    ({ tasks } = await api.get('/tasks/pending'));
    const el = $('#home-tasks');
    if (!tasks.length) {
      el.parentElement.innerHTML = emptyState('checkCircle', 'Nothing pending', 'Tasks from your projects will show up here.');
      return;
    }
    el.innerHTML = tasks.slice(0, 10).map((t) => taskCard(t, { showProject: true })).join('');
    watchRails($('.home-tasks'));
  } catch (e) {
    handleError(e);
  }
}

bindTaskCards($('#content'), {
  getTask: (id) => tasks.find((t) => t.id === id),
  getMembers: async (task) => {
    if (!membersCache[task.project_id]) {
      const d = await api.get(`/projects/${task.project_id}`);
      membersCache[task.project_id] = d.project.members;
    }
    return membersCache[task.project_id];
  },
  onChange: () => loadTasks(),
});

// ---- Discover ----
async function loadDiscover(cat = 'all') {
  const grid = $('#discover-grid');
  try {
    const { projects } = await api.get('/discover?category=' + encodeURIComponent(cat));
    grid.innerHTML = projects.length
      ? projects.slice(0, 6).map(projectCard).join('')
      : `<div style="grid-column:1/-1">${emptyState('compass', 'Nothing here yet', 'No public projects in this category. Check back soon.')}</div>`;
  } catch (e) {
    handleError(e);
  }
}
$('#disc-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  document.querySelectorAll('#disc-tabs .tab').forEach((t) => t.classList.toggle('active', t === b));
  loadDiscover(b.dataset.cat);
});

loadProjects();
loadTasks();
loadDiscover();
