import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, params, taskCard, skeletonCards, emptyState, handleError, parseDate, openMenu } from '../ui.js';
import { bindTaskCards } from '../tasks-shared.js';

await mountShell({
  active: 'projects',
  crumbs: `<a href="/projects.html">Projects</a>${icon('chevronRight')}<span class="current" id="crumb-view">All projects</span>`,
});

const content = $('#content');
content.classList.add('with-subnav');

const VIEWS = {
  all: { label: 'All projects', icon: 'grid' },
  upcoming: { label: 'Upcoming tasks', icon: 'clock' },
  deliverables: { label: 'Deliverables', icon: 'upload' },
};
let view = VIEWS[params().view] ? params().view : 'all';
let sort = localStorage.getItem('atelier.projects.sort') || 'recent';
let projects = [];
let tasks = [];
const membersCache = {};

content.innerHTML = `
  <aside class="subnav" aria-label="Project views">
    <nav class="stack gap-4" id="views">
      ${Object.entries(VIEWS)
        .map(([k, v]) => `<a class="sb-link" href="?view=${k}" data-view="${k}">${icon(v.icon, 'icon-sm')}<span>${v.label}</span><span class="count" data-count="${k}"></span></a>`)
        .join('')}
      <a class="sb-link" href="/spring.html">${icon('link', 'icon-sm')}<span>Spring</span></a>
    </nav>
    <div class="subnav-head"><span class="sb-label">Projects</span>
      <a class="icon-btn" style="width:26px;height:26px" href="/new-project.html" aria-label="New project">${icon('plus', 'icon-sm')}</a></div>
    <nav class="stack gap-4 proj-links" id="proj-links"></nav>
  </aside>
  <section class="subnav-body" id="view-body"></section>`;

function setActive() {
  document.querySelectorAll('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  $('#crumb-view').textContent = VIEWS[view].label;
}

$('#views').addEventListener('click', (e) => {
  const a = e.target.closest('[data-view]');
  if (!a) return;
  e.preventDefault();
  view = a.dataset.view;
  history.replaceState(null, '', '?view=' + view);
  render();
});

function sortProjects(list) {
  const copy = [...list];
  if (sort === 'az') copy.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'progress') copy.sort((a, b) => b.stats.done / (b.stats.tasks || 1) - a.stats.done / (a.stats.tasks || 1));
  return copy;
}

function projectTile(p) {
  const pct = p.stats.tasks ? Math.round((p.stats.done / p.stats.tasks) * 100) : 0;
  return `<a class="project-tile ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" href="/project.html?id=${p.id}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}>
    <div class="tile-top"><span class="tag tag-glass">${p.is_public ? 'Public' : 'Private'}</span></div>
    <div>
      <div class="tile-name">${esc(p.name)}</div>
      <div class="tile-meta"><span>${p.stats.tasks} tasks · ${p.stats.members} people</span><span>${pct}%</span></div>
      <div class="tile-progress"><span style="width:${pct}%"></span></div>
    </div>
  </a>`;
}

async function render() {
  setActive();
  const body = $('#view-body');
  if (view === 'all') {
    body.innerHTML = `
      <div class="page-head">
        <h1 class="h2">All projects</h1>
        <div class="row gap-8">
          <a class="btn btn-dark btn-sm" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a>
          <button class="btn btn-light btn-sm" id="sort-btn">${icon('sliders', 'icon-sm')} ${sort === 'az' ? 'A–Z' : sort === 'progress' ? 'Progress' : 'Recent'}</button>
        </div>
      </div>
      <div class="project-tiles">
        ${sortProjects(projects).map(projectTile).join('')}
        <a class="project-tile new" href="/new-project.html"><span class="plus">${icon('plus')}</span><strong>New project</strong><span class="muted tiny">Organise and share your assets</span></a>
      </div>
      <div class="section-head"><span class="section-title">Pending tasks</span><a class="section-link" href="?view=upcoming" data-goto="upcoming">All tasks ${icon('chevronRight', 'icon-sm')}</a></div>
      <div class="tasks-grid" id="task-grid">${skeletonCards(4)}</div>`;
    $('#sort-btn').addEventListener('click', (e) =>
      openMenu(e.currentTarget, [
        { heading: 'Sort projects' },
        ...[['recent', 'Recent'], ['az', 'A–Z'], ['progress', 'Progress']].map(([k, l]) => ({
          label: l,
          checked: sort === k,
          onClick: () => {
            sort = k;
            localStorage.setItem('atelier.projects.sort', k);
            render();
          },
        })),
      ])
    );
    body.querySelector('[data-goto]').addEventListener('click', (e) => {
      e.preventDefault();
      view = 'upcoming';
      history.replaceState(null, '', '?view=upcoming');
      render();
    });
    try {
      ({ tasks } = await api.get('/tasks/pending'));
      $('#task-grid').innerHTML = tasks.length
        ? tasks.slice(0, 8).map((t) => taskCard(t, { showProject: true })).join('')
        : `<div style="grid-column:1/-1">${emptyState('checkCircle', 'No pending tasks', 'Open a project and add tasks to its timeline.')}</div>`;
    } catch (e) {
      handleError(e);
    }
  } else {
    const done = view === 'deliverables';
    body.innerHTML = `
      <div class="page-head"><div><h1 class="h2">${VIEWS[view].label}</h1>
        <p class="muted small mt-8">${done ? 'Finished and approved work across your projects.' : 'Tasks assigned to you, soonest first.'}</p></div>
        ${done ? '' : `<label class="chip"><input type="checkbox" id="all-tasks"> Show everyone’s tasks</label>`}</div>
      ${done ? '<div id="deliv-links"></div>' : ''}
      <div id="task-groups"><div class="tasks-grid">${skeletonCards(4)}</div></div>`;
    if (done)
      api
        .get('/deliverables')
        .then(({ deliverables }) => {
          const box = $('#deliv-links');
          if (!box || !deliverables.length) return;
          box.innerHTML = `<h2 class="group-title">Links · ${deliverables.length}</h2><div class="deliv-grid">${deliverables
            .map(
              (d) => `<a class="deliv-link" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">
                <span class="deliv-link-ico">${icon('link', 'icon-sm')}</span>
                <span class="grow"><strong>${esc(d.title)}</strong><span><i class="dot" style="--c:${esc(d.project_color)}"></i>${esc(d.project_name)} · ${esc(d.task_title)}</span></span>
                ${icon('external', 'icon-sm')}</a>`
            )
            .join('')}</div><h2 class="group-title">Finished tasks</h2>`;
        })
        .catch(() => {});
    const load = async (everyone = false) => {
      try {
        ({ tasks } = await api.get(`/tasks/pending?${done ? 'done=1' : everyone ? '' : 'mine=1'}`));
        $('#task-groups').innerHTML = tasks.length ? groupTasks(tasks, done) : emptyState(done ? 'upload' : 'clock', done ? 'No deliverables yet' : 'You’re all clear', done ? 'Tasks you finish will collect here.' : 'Nothing assigned to you right now.');
      } catch (e) {
        handleError(e);
      }
    };
    const box = $('#all-tasks');
    box && box.addEventListener('change', () => load(box.checked));
    load();
  }
}

function groupTasks(list, done) {
  if (done) return `<div class="tasks-grid">${list.map((t) => taskCard(t, { showProject: true })).join('')}</div>`;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const groups = { Overdue: [], 'This week': [], 'Later': [], 'No due date': [] };
  for (const t of list) {
    if (!t.due_date) groups['No due date'].push(t);
    else {
      const days = (parseDate(t.due_date) - today) / 864e5;
      if (days < 0) groups.Overdue.push(t);
      else if (days < 7) groups['This week'].push(t);
      else groups.Later.push(t);
    }
  }
  return Object.entries(groups)
    .filter(([, v]) => v.length)
    .map(([k, v]) => `<h2 class="group-title">${k} · ${v.length}</h2><div class="tasks-grid">${v.map((t) => taskCard(t, { showProject: true })).join('')}</div>`)
    .join('');
}

bindTaskCards(content, {
  getTask: (id) => tasks.find((t) => t.id === id),
  getMembers: async (task) => {
    if (!membersCache[task.project_id]) membersCache[task.project_id] = (await api.get(`/projects/${task.project_id}`)).project.members;
    return membersCache[task.project_id];
  },
  onChange: () => render(),
});

try {
  ({ projects } = await api.get('/projects'));
  $('#proj-links').innerHTML = projects
    .map((p) => `<a class="sb-link" href="/project.html?id=${p.id}"><span class="dot" style="--c:${esc(p.color)}"></span><span class="truncate">${esc(p.name)}</span></a>`)
    .join('');
  const pending = projects.reduce((n, p) => n + (p.stats.tasks - p.stats.done), 0);
  $('[data-count="all"]').textContent = projects.length;
  $('[data-count="upcoming"]').textContent = pending || '';
} catch (e) {
  handleError(e);
}
render();

const flash = sessionStorage.getItem('atelier.flash');
if (flash) {
  import('../ui.js').then(({ toast }) => toast(flash));
  sessionStorage.removeItem('atelier.flash');
}
