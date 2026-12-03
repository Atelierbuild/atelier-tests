import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { haptic } from '../haptics.js';
import { $, $$, esc, params, taskCard, taskRow, skeletonCards, emptyState, handleError, avatarStack, parseDate, openMenu, toast } from '../ui.js';
import { bindTaskCards } from '../tasks-shared.js';

await mountShell({
  active: 'projects',
  crumbs: `<a href="/projects.html">Projects</a>${icon('chevronRight')}<span class="current" id="crumb-view">All projects</span>`,
});

const content = $('#content');

const VIEWS = {
  all: { label: 'All projects', icon: 'grid', title: 'Projects', desc: 'Everything your teams are making, and what’s waiting on you.' },
  upcoming: { label: 'My tasks', icon: 'clock', title: 'My tasks', desc: 'Work assigned to you, soonest first.' },
  deliverables: { label: 'Deliverables', icon: 'upload', title: 'Deliverables', desc: 'Finished and approved work across every project.' },
};
let view = VIEWS[params().view] ? params().view : 'all';
if (params().view === 'upcoming') view = 'upcoming';
let sort = localStorage.getItem('atelier.projects.sort') || 'recent';
let projects = [];
let tasks = [];
const membersCache = {};

content.innerHTML = `<section id="view-body"></section>`;

function setActive() {
  $$('[data-view]').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  $('#crumb-view').textContent = VIEWS[view].label;
}

content.addEventListener('click', (e) => {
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

function projectTile(p, i) {
  const pct = p.stats.tasks ? Math.round((p.stats.done / p.stats.tasks) * 100) : 0;
  const open = p.stats.tasks - p.stats.done;
  return `<a class="project-tile" href="/project.html?id=${p.id}" style="--i:${i}">
    <div class="cover-art ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}>
      <span class="tag tag-glass">${icon(p.is_public ? 'globe' : 'lock', 'icon-sm')}${p.is_public ? 'Public' : 'Private'}</span>
    </div>
    <div class="tile-body">
      <div><div class="tile-name">${esc(p.name)}</div><div class="tile-type">${esc(p.type || p.category)}</div></div>
      <div class="progress-line"><span class="bar" style="--c:${esc(p.color)}"><span style="width:${pct}%"></span></span>${pct}%</div>
      <div class="tile-foot">${avatarStack(p.members, 4, 'sm')}<span class="tiny muted">${open ? `${open} open task${open === 1 ? '' : 's'}` : 'All clear'}</span></div>
    </div>
  </a>`;
}

function header(extra = '') {
  const v = VIEWS[view];
  return `<header class="page-header"><div><div class="eyebrow">Workspace</div><h1 class="h1">${v.title}</h1><p class="desc">${v.desc}</p></div><div class="actions">${extra}</div></header>
    <nav class="tabs view-tabs" aria-label="Views">${Object.entries(VIEWS)
      .map(([k, x]) => `<a class="tab" href="?view=${k}" data-view="${k}">${icon(x.icon, 'icon-sm')}${x.label}<span class="count mono tiny faint" data-count="${k}">${counts[k] ?? ''}</span></a>`)
      .join('')}</nav>`;
}
const counts = {};

async function render() {
  const body = $('#view-body');
  if (view === 'all') {
    body.innerHTML = `<div class="reveal">
      ${header(`<button class="btn btn-light" id="sort-btn">${icon('sliders', 'icon-sm')} ${sort === 'az' ? 'A–Z' : sort === 'progress' ? 'Progress' : 'Recent'}</button>
        <a class="btn btn-dark" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a>`)}
      <div class="project-tiles stagger">
        ${sortProjects(projects).map(projectTile).join('')}
        <a class="project-tile new" href="/new-project.html" style="--i:${projects.length}"><span class="plus">${icon('plus')}</span><strong>Start a project</strong><span class="small">Name it, invite your team, plan the phases.</span></a>
      </div>
      <div class="section-head"><h2 class="section-title">Open tasks <span class="badge neutral" id="open-count"></span></h2><a class="section-link" href="?view=upcoming" data-goto="upcoming">Only mine ${icon('chevronRight', 'icon-sm')}</a></div>
      <div class="tasks-grid stagger" id="task-grid">${skeletonCards(4)}</div></div>`;
    setActive();
    $('#sort-btn').addEventListener('click', (e) =>
      openMenu(e.currentTarget, [
        { heading: 'Sort by' },
        ...[['recent', 'Recent'], ['az', 'Name A–Z'], ['progress', 'Progress']].map(([k, l]) => ({
          label: l,
          checked: sort === k,
          onClick: () => {
            sort = k;
            localStorage.setItem('atelier.projects.sort', k);
            render();
          },
        })),
      ], { align: 'right' })
    );
    body.querySelector('[data-goto]').addEventListener('click', (e) => {
      e.preventDefault();
      view = 'upcoming';
      history.replaceState(null, '', '?view=upcoming');
      render();
    });
    try {
      ({ tasks } = await api.get('/tasks/pending'));
      $('#open-count').textContent = tasks.length;
      $('#task-grid').innerHTML = tasks.length
        ? tasks.slice(0, 8).map((t, i) => taskCard(t, { showProject: true, index: i })).join('')
        : `<div style="grid-column:1/-1">${emptyState('checkCircle', 'No open tasks', 'Open a project and add tasks to its timeline.')}</div>`;
    } catch (e) {
      handleError(e);
    }
  } else {
    const done = view === 'deliverables';
    body.innerHTML = `<div class="reveal">
      ${header(done ? '' : `<div class="tabs" id="scope"><button class="tab active" data-scope="mine">Mine</button><button class="tab" data-scope="all">Everyone</button></div>`)}
      <div id="task-groups"><div class="skeleton" style="height:260px"></div></div></div>`;
    setActive();
    const load = async (everyone = false) => {
      try {
        ({ tasks } = await api.get(`/tasks/pending?${done ? 'done=1' : everyone ? '' : 'mine=1'}`));
        $('#task-groups').innerHTML = tasks.length
          ? groupTasks(tasks, done)
          : emptyState(done ? 'upload' : 'checkCircle', done ? 'No deliverables yet' : 'You’re all clear', done ? 'Tasks you finish collect here.' : 'Nothing is assigned to you right now.');
      } catch (e) {
        handleError(e);
      }
    };
    $('#scope')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-scope]');
      if (!b) return;
      $$('#scope .tab').forEach((t) => t.classList.toggle('active', t === b));
      load(b.dataset.scope === 'all');
    });
    load();
  }
}

function groupTasks(list, done) {
  if (done) return `<div class="tasks-grid stagger">${list.map((t, i) => taskCard(t, { showProject: true, index: i })).join('')}</div>`;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const groups = { Overdue: [], 'This week': [], Later: [], 'No date': [] };
  for (const t of list) {
    if (!t.due_date) groups['No date'].push(t);
    else {
      const days = (parseDate(t.due_date) - today) / 864e5;
      if (days < 0) groups.Overdue.push(t);
      else if (days < 7) groups['This week'].push(t);
      else groups.Later.push(t);
    }
  }
  let i = 0;
  return `<section class="panel list-panel">${Object.entries(groups)
    .filter(([, v]) => v.length)
    .map(([k, v]) => `<h2 class="group-title${k === 'Overdue' ? ' late' : ''}">${k}<span class="badge neutral">${v.length}</span></h2><div class="task-list stagger">${v.map((t) => taskRow(t, i++)).join('')}</div>`)
    .join('')}</section>`;
}

bindTaskCards(content, {
  getTask: (id) => tasks.find((t) => t.id === id),
  getMembers: async (task) => {
    if (!membersCache[task.project_id]) membersCache[task.project_id] = (await api.get(`/projects/${task.project_id}`)).project.members;
    return membersCache[task.project_id];
  },
  onChange: () => render(),
});

// Completing tasks straight from the list view
content.addEventListener(
  'click',
  async (e) => {
    const b = e.target.closest('[data-complete]');
    if (!b) return;
    e.stopPropagation();
    const row = b.closest('.task-row');
    const t = tasks.find((x) => x.id === +b.dataset.complete);
    row.classList.add('is-done');
    haptic('success');
    try {
      await api.patch(`/tasks/${t.id}`, { status: 'done' });
      toast(`“${t.title}” marked done`);
      setTimeout(render, 600);
    } catch (err) {
      row.classList.remove('is-done');
      handleError(err);
    }
  },
  true
);

try {
  ({ projects } = await api.get('/projects'));
  counts.all = projects.length;
  counts.upcoming = (await api.get('/tasks/pending?mine=1')).tasks.length || '';
} catch (e) {
  handleError(e);
}
render();

const flash = sessionStorage.getItem('atelier.flash');
if (flash) {
  toast(flash);
  sessionStorage.removeItem('atelier.flash');
}
