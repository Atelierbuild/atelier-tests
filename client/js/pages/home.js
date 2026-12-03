import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { haptic } from '../haptics.js';
import { $, $$, esc, taskRow, emptyState, handleError, timeAgo, parseDate, toast } from '../ui.js';
import { projectCard } from '../tasks-shared.js';

const user = await mountShell({ active: 'home', crumbs: '<span class="current">Home</span>' });

const now = new Date();
const hour = now.getHours();
const part = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';
const first = esc(user.name.split(' ')[0]);
const dateLine = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

$('#content').innerHTML = `
  <div class="reveal">
    <header class="home-head">
      <div>
        <div class="eyebrow">${esc(dateLine)}</div>
        <h1>Good ${part}, <em>${first}.</em></h1>
        <p class="summary" id="summary">Gathering your day…</p>
      </div>
      <div class="row gap-8">
        <a class="btn btn-light" href="/storm.html">${icon('zap', 'icon-sm')} Storm an idea</a>
        <a class="btn btn-dark" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a>
      </div>
    </header>
    <section class="metrics" id="metrics">${'<div class="skeleton" style="height:112px"></div>'.repeat(4)}</section>
    <div class="home-grid">
      <section class="panel" aria-labelledby="up-title">
        <div class="panel-head">
          <h2 class="h3" id="up-title">Up next</h2>
          <div class="tabs" role="tablist" id="up-tabs">
            <button class="tab active" data-scope="mine">Assigned to me</button>
            <button class="tab" data-scope="all">Everyone</button>
          </div>
        </div>
        <div class="task-list stagger" id="up-list"><div class="skeleton" style="height:220px;margin:8px 0"></div></div>
        <a class="section-link" href="/projects.html?view=upcoming" style="margin:10px 0 4px">View all tasks ${icon('chevronRight', 'icon-sm')}</a>
      </section>
      <div>
        <section class="panel" aria-labelledby="pr-title">
          <div class="panel-head"><h2 class="h3" id="pr-title">Projects</h2><a class="section-link" href="/projects.html">All ${icon('chevronRight', 'icon-sm')}</a></div>
          <div id="proj-list"><div class="skeleton" style="height:150px"></div></div>
        </section>
        <section class="panel activity" aria-labelledby="ac-title">
          <div class="panel-head"><h2 class="h3" id="ac-title">Activity</h2></div>
          <div id="activity"><div class="skeleton" style="height:120px"></div></div>
        </section>
      </div>
    </div>
    <section class="community">
      <div class="community-head">
        <div><div class="eyebrow">From the community</div><h2>Projects looking for collaborators</h2></div>
        <div class="row gap-12">
          <div class="tabs" id="disc-tabs" role="tablist">
            ${[['all', 'All'], ['Film', 'Film & TV'], ['Visual Art', 'Visual art'], ['Technology', 'Technology']]
              .map(([k, l], i) => `<button class="tab${i ? '' : ' active'}" role="tab" data-cat="${k}">${l}</button>`)
              .join('')}
          </div>
          <a class="section-link" href="/discover.html">Explore ${icon('chevronRight', 'icon-sm')}</a>
        </div>
      </div>
      <div class="cards-grid stagger" id="discover-grid">${'<div class="skeleton" style="aspect-ratio:4/3"></div>'.repeat(3)}</div>
    </section>
  </div>`;

let scope = 'mine';
let tasks = [];

function weekCount(list) {
  const end = new Date();
  end.setHours(23, 59, 59);
  end.setDate(end.getDate() + 7);
  return list.filter((t) => t.due_date && parseDate(t.due_date) <= end).length;
}

async function loadOverview() {
  try {
    const [{ tasks: mine }, { tasks: all }, { projects }, notes] = await Promise.all([
      api.get('/tasks/pending?mine=1'),
      api.get('/tasks/pending'),
      api.get('/projects'),
      api.get('/notifications'),
    ]);
    const dueWeek = weekCount(mine);
    const review = all.filter((t) => t.approval === 'pending').length;
    const overdue = mine.filter((t) => t.due_date && parseDate(t.due_date) < new Date(new Date().toDateString())).length;
    $('#summary').innerHTML =
      mine.length === 0
        ? `Nothing is assigned to you right now. A good moment to <a class="link" href="/storm.html">storm an idea</a>.`
        : `You have <strong>${dueWeek} task${dueWeek === 1 ? '' : 's'}</strong> due this week across <strong>${new Set(mine.map((t) => t.project_id)).size} project${new Set(mine.map((t) => t.project_id)).size === 1 ? '' : 's'}</strong>${overdue ? `, and <strong style="color:var(--danger)">${overdue} overdue</strong>` : ''}.`;
    const metric = (label, value, sub, href, color) =>
      `<a class="metric" href="${href}" style="--m:${color}"><span class="eyebrow">${label}</span><strong>${value}</strong><span class="sub">${sub}</span>${icon('arrowRight', 'icon-sm go')}</a>`;
    $('#metrics').innerHTML = [
      metric('Due this week', dueWeek, 'assigned to you', '/projects.html?view=upcoming', 'var(--accent)'),
      metric('Awaiting review', review, 'approvals pending', projects[0] ? `/project.html?id=${projects[0].id}&tab=approvals` : '/projects.html', 'var(--review)'),
      metric('Open tasks', all.length, `across ${projects.length} project${projects.length === 1 ? '' : 's'}`, '/projects.html', 'var(--progress)'),
      metric('Unread', notes.unread + notes.unread_messages, `${notes.unread_messages} message${notes.unread_messages === 1 ? '' : 's'}`, '/conversations.html', 'var(--plum)'),
    ].join('');

    $('#proj-list').innerHTML = projects.length
      ? projects
          .map((p) => {
            const pct = p.stats.tasks ? Math.round((p.stats.done / p.stats.tasks) * 100) : 0;
            return `<a class="proj-card" href="/project.html?id=${p.id}">
              <span class="swatch ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}></span>
              <div class="grow"><strong class="truncate">${esc(p.name)}</strong><div class="meta">${p.stats.tasks} tasks · ${p.stats.members} people</div></div>
              <span class="meter" title="${pct}% complete"><span class="bar" style="--c:${esc(p.color)}"><span style="width:${pct}%"></span></span>${pct}%</span></a>`;
          })
          .join('')
      : emptyState('folder', 'No projects yet', 'Start one and invite your team.', `<a class="btn btn-dark btn-sm mt-8" href="/new-project.html">New project</a>`);

    const ICON = (t) => (/approv/i.test(t) ? 'approve' : /comment/i.test(t) ? 'chat' : /assign/i.test(t) ? 'userPlus' : /network|added/i.test(t) ? 'users' : 'bell');
    $('#activity').innerHTML = notes.notifications.length
      ? notes.notifications
          .slice(0, 5)
          .map((n) => `<a class="act-item${n.is_read ? '' : ' unread'}" href="${esc(n.link || '#')}"><span class="ic">${icon(ICON(n.text), 'icon-sm')}</span><div>${esc(n.text)}<time>${timeAgo(n.created_at)}</time></div></a>`)
          .join('')
      : '<p class="small muted" style="padding:8px 0">Quiet so far. Updates from your team land here.</p>';
  } catch (e) {
    handleError(e);
  }
}

async function loadTasks() {
  try {
    ({ tasks } = await api.get(`/tasks/pending${scope === 'mine' ? '?mine=1' : ''}`));
    $('#up-list').innerHTML = tasks.length
      ? tasks.slice(0, 7).map((t, i) => taskRow(t, i)).join('')
      : emptyState('checkCircle', scope === 'mine' ? 'You’re all clear' : 'No open tasks', scope === 'mine' ? 'Nothing assigned to you. Enjoy the calm.' : 'Add tasks from a project timeline.');
  } catch (e) {
    handleError(e);
  }
}

$('#up-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-scope]');
  if (!b || b.dataset.scope === scope) return;
  scope = b.dataset.scope;
  $$('#up-tabs .tab').forEach((t) => t.classList.toggle('active', t === b));
  loadTasks();
});

$('#up-list').addEventListener('click', async (e) => {
  const done = e.target.closest('[data-complete]');
  if (done) {
    e.stopPropagation();
    const row = done.closest('.task-row');
    const t = tasks.find((x) => x.id === +done.dataset.complete);
    row.classList.add('is-done');
    haptic('success');
    try {
      await api.patch(`/tasks/${t.id}`, { status: 'done' });
      toast(`“${t.title}” marked done`);
      setTimeout(() => {
        row.style.transition = 'opacity .3s, transform .3s';
        row.style.opacity = '0';
        row.style.transform = 'translateX(8px)';
        setTimeout(() => {
          loadTasks();
          loadOverview();
        }, 300);
      }, 500);
    } catch (err) {
      row.classList.remove('is-done');
      handleError(err);
    }
    return;
  }
  const row = e.target.closest('[data-task]');
  if (row) location.href = `/dossier.html?task=${row.dataset.task}`;
});
$('#up-list').addEventListener('keydown', (e) => {
  const row = e.target.closest('[data-task]');
  if (row && e.key === 'Enter') location.href = `/dossier.html?task=${row.dataset.task}`;
});

async function loadDiscover(cat = 'all') {
  try {
    const { projects } = await api.get('/discover?category=' + encodeURIComponent(cat));
    $('#discover-grid').innerHTML = projects.length
      ? projects.slice(0, 3).map((p, i) => projectCard(p).replace('<article class="preview-card', `<article style="--i:${i}" class="preview-card`)).join('')
      : `<div style="grid-column:1/-1">${emptyState('compass', 'Nothing here yet', 'No public projects in this category.')}</div>`;
  } catch (e) {
    handleError(e);
  }
}
$('#disc-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  $$('#disc-tabs .tab').forEach((t) => t.classList.toggle('active', t === b));
  loadDiscover(b.dataset.cat);
});

loadOverview();
loadTasks();
loadDiscover();
