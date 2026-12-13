// Project timeline: phases of task cards, approvals and team/settings tabs.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import {
  $, $$, esc, params, avatar, taskCard, emptyState, toast, handleError, openMenu, openModal,
  confirmDialog, watchRails, STATUS_LABEL, APPROVAL_LABEL, timeAgo,
} from '../ui.js';
import { bindTaskCards, openTaskModal } from '../tasks-shared.js';

const q = params();
const projectId = Number(q.id);
if (!projectId) location.replace('/projects.html');

let data = null; // { project, phases, unphased, roles, moodboard }
let tab = ['timeline', 'approvals', 'team'].includes(q.tab) ? q.tab : 'timeline';
const filters = { status: new Set(), mine: false, text: '' };
const collapsed = new Set(JSON.parse(localStorage.getItem(`atelier.collapsed.${projectId}`) || '[]'));
const expanded = new Set();

async function load() {
  data = await api.get(`/projects/${projectId}`);
  if (!data.project.is_member) {
    location.replace(`/public.html?id=${projectId}`);
    return false;
  }
  return true;
}

try {
  await mountShell({ active: 'projects', rail: true });
  if (!(await load())) throw new Error('redirect');
} catch (e) {
  if (e.message !== 'redirect') {
    $('#content').innerHTML = emptyState('lock', 'Can’t open this project', e.message);
  }
  throw e;
}

const p = () => data.project;
const allTasks = () => [...data.phases.flatMap((ph) => ph.tasks), ...data.unphased];
const isOwner = () => p().owner_id === currentUser.id;

// ---------- Topbar ----------
function renderTopbar() {
  $('#topbar .crumbs').innerHTML = `
    <button class="project-switch" id="proj-switch" aria-haspopup="menu"><span class="dot" style="--c:${esc(p().color)}"></span>${esc(p().name)}${icon('chevronUpDown', 'icon-sm')}</button>`;
  $('#proj-switch').addEventListener('click', async (e) => {
    const anchor = e.currentTarget;
    const { projects } = await api.get('/projects');
    openMenu(anchor, [
      { heading: 'Switch project' },
      ...projects.map((x) => ({
        html: `<span class="dot" style="--c:${esc(x.color)}"></span>${esc(x.name)}`,
        checked: x.id === projectId,
        onClick: () => (location.href = `/project.html?id=${x.id}`),
      })),
      'sep',
      { label: 'New project', icon: 'plus', onClick: () => (location.href = '/new-project.html') },
    ]);
  });
  const right = $('#topbar .topbar-right');
  if (!$('#share-btn')) {
    right.insertAdjacentHTML('afterbegin', `<button class="btn btn-light btn-sm" id="share-btn">${icon(p().is_public ? 'globe' : 'lock', 'icon-sm')} Share</button>`);
    $('#share-btn').addEventListener('click', openShare);
  }
}

function openShare() {
  const url = `${location.origin}/public.html?id=${projectId}`;
  openModal({
    title: `Share ${p().name}`,
    subtitle: 'Invite collaborators, or share the public preview.',
    confirm: 'Done',
    cancel: '',
    body: `
      <div class="field"><span class="label">Invite by email or @handle</span>
        <div class="row gap-8"><input class="input" id="share-invite" placeholder="helena@atelier.app or @helena"><button type="button" class="btn btn-dark" id="share-add">Invite</button></div></div>
      <div class="field"><span class="label">Public preview</span>
        <label class="row gap-8 small"><input type="checkbox" id="share-public" ${p().is_public ? 'checked' : ''}> Anyone with the link can view the preview page (tasks and dossiers stay private).</label>
        <div class="row gap-8"><input class="input input-soft" readonly value="${esc(url)}" id="share-url"><button type="button" class="btn btn-light" id="share-copy">${icon('copy', 'icon-sm')} Copy</button></div></div>`,
    onOpen: (el) => {
      el.querySelector('#share-add').addEventListener('click', async () => {
        const v = el.querySelector('#share-invite').value.trim();
        if (!v) return;
        try {
          await api.post(`/projects/${projectId}/members`, { email: v });
          toast('Added to the project');
          el.querySelector('#share-invite').value = '';
          await load();
        } catch (e) {
          handleError(e);
        }
      });
      el.querySelector('#share-public').addEventListener('change', async (e) => {
        try {
          await api.patch(`/projects/${projectId}`, { is_public: e.target.checked });
          data.project.is_public = e.target.checked;
          $('#share-btn').innerHTML = `${icon(e.target.checked ? 'globe' : 'lock', 'icon-sm')} Share`;
          toast(e.target.checked ? 'Public preview is on' : 'Project is private');
        } catch (err) {
          handleError(err);
        }
      });
      el.querySelector('#share-copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(url).catch(() => {});
        toast('Link copied');
      });
    },
  });
}

// ---------- Page ----------
function render() {
  renderTopbar();
  document.title = `${p().name} · Atelier`;
  const pendingApprovals = allTasks().filter((t) => t.approval === 'pending').length;
  $('#content').innerHTML = `
    <header class="tl-head">
      <h1 class="display">${esc(p().name)} Timeline</h1>
      <p class="tl-sub">Build your project timeline and assign team members to tasks</p>
      <div class="preview-pill">
        <strong>${icon('sparkles', 'icon-sm')} See Public Preview</strong><span class="sep"></span>
        <a class="live" href="/public.html?id=${projectId}">${p().is_public ? 'See it live' : 'Preview (private)'} ${icon('arrowRight', 'icon-sm')}</a>
      </div>
    </header>
    <div class="tl-toolbar">
      <div class="tabs" role="tablist">
        <button class="tab${tab === 'timeline' ? ' active' : ''}" data-tab="timeline" role="tab">Project Timeline</button>
        <button class="tab${tab === 'approvals' ? ' active' : ''}" data-tab="approvals" role="tab">${icon('approve', 'icon-sm')} Approvals ${pendingApprovals ? `<span class="badge">${pendingApprovals}</span>` : ''}</button>
        <button class="tab${tab === 'team' ? ' active' : ''}" data-tab="team" role="tab">${icon('users', 'icon-sm')} Team &amp; settings</button>
      </div>
      ${
        tab === 'timeline'
          ? `<div class="row gap-8 tl-actions">
              <button class="btn btn-ai btn-sm" id="ai-plan">${icon('zap', 'icon-sm')} Plan with Storm</button>
              <button class="btn btn-dark btn-sm" id="new-task">${icon('plus', 'icon-sm')} New Task</button>
              <button class="btn btn-dark btn-sm" id="new-phase">${icon('plus', 'icon-sm')} New Phase</button>
              <button class="btn btn-light btn-sm" id="filters">${icon('sliders', 'icon-sm')} Filters ${filters.status.size || filters.mine ? '<span class="filter-dot"></span>' : ''}</button>
              <label class="tl-search${filters.text ? ' open' : ''}">${icon('search', 'icon-sm')}<input id="tl-q" placeholder="Search tasks" value="${esc(filters.text)}" aria-label="Search tasks"></label>
            </div>`
          : ''
      }
    </div>
    <div id="tab-body"></div>`;

  $$('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.tab;
      history.replaceState(null, '', `?id=${projectId}${tab === 'timeline' ? '' : '&tab=' + tab}`);
      render();
    })
  );
  if (tab === 'timeline') {
    $('#new-task').addEventListener('click', () => newTask());
    $('#ai-plan').addEventListener('click', planWithAI);
    $('#new-phase').addEventListener('click', newPhase);
    $('#filters').addEventListener('click', openFilters);
    $('#tl-q').addEventListener('input', (e) => {
      filters.text = e.target.value;
      renderPhases();
    });
    renderPhases();
  } else if (tab === 'approvals') renderApprovals();
  else renderTeam();
}

function matches(t) {
  if (filters.status.size && !filters.status.has(t.status)) return false;
  if (filters.mine && !t.assignees.some((a) => a.id === currentUser.id)) return false;
  if (filters.text && !t.title.toLowerCase().includes(filters.text.toLowerCase())) return false;
  return true;
}

function renderPhases() {
  const body = $('#tab-body');
  if (!data.phases.length) {
    body.innerHTML = emptyState('layers', 'No phases yet', 'Phases group your tasks, e.g. Pre production, Production, Post.', `<button class="btn btn-dark btn-sm mt-8" id="empty-phase">${icon('plus', 'icon-sm')} Add a phase</button>`);
    $('#empty-phase').addEventListener('click', newPhase);
    return;
  }
  const filtering = filters.status.size || filters.mine || filters.text;
  const loose = data.unphased.filter(matches);
  const noTasks = !allTasks().length;
  body.innerHTML = (noTasks
    ? `<div class="ai-start">
        <span class="ai-start-icon">${icon('zap')}</span>
        <div class="grow"><strong>Start from a planned timeline</strong>
          <span>Storm suggests dated tasks for each phase of ${esc(p().type || p().category || 'your project')}. You choose what to keep.</span></div>
        <button class="btn btn-dark btn-sm" id="ai-plan-empty">${icon('zap', 'icon-sm')} Plan with Storm</button>
      </div>`
    : '') + (data.unphased.length
    ? `<section class="phase" data-phase="none">
        <div class="section-head"><div class="row gap-8"><span class="phase-toggle" style="cursor:default">No phase</span><span class="phase-count">${data.unphased.filter((t) => t.status === 'done').length}/${data.unphased.length}</span></div>
          <span class="tiny muted">Move these into a phase from the task’s ⋯ menu</span></div>
        <div class="phase-body">${loose.length ? `<div class="rail-wrap"><div class="rail">${loose.map((t) => taskCard(t)).join('')}</div></div>` : '<p class="muted small">No tasks match your filters here.</p>'}</div>
      </section>`
    : '') + data.phases
    .map((ph) => {
      const tasks = ph.tasks.filter(matches);
      const isCollapsed = collapsed.has(ph.id);
      const isExpanded = expanded.has(ph.id);
      return `<section class="phase${isCollapsed ? ' collapsed' : ''}${isExpanded ? ' expanded' : ''}" data-phase="${ph.id}">
        <div class="section-head">
          <div class="row gap-8">
            <button class="phase-toggle" data-toggle="${ph.id}" aria-expanded="${!isCollapsed}">${esc(ph.name)} ${icon('chevronDown', 'icon-sm')}</button>
            <span class="phase-count">${ph.tasks.filter((t) => t.status === 'done').length}/${ph.tasks.length}</span>
            <button class="icon-btn" data-phase-menu="${ph.id}" aria-label="Phase options" style="width:28px;height:28px">${icon('more', 'icon-sm')}</button>
          </div>
          ${ph.tasks.length > 3 ? `<button class="section-link" data-expand="${ph.id}">${isExpanded ? 'Show less' : 'All Tasks'} ${icon(isExpanded ? 'chevronDown' : 'chevronRight', 'icon-sm')}</button>` : ''}
        </div>
        <div class="phase-body">
          ${
            tasks.length || !filtering
              ? `<div class="rail-wrap"><div class="rail">${tasks.map((t) => taskCard(t)).join('')}
                  ${filtering ? '' : `<button class="add-card" data-add="${ph.id}">${icon('plus')} Add task</button>`}</div></div>`
              : `<p class="muted small">No tasks match your filters in this phase.</p>`
          }
        </div>
      </section>`;
    })
    .join('');
  $('#ai-plan-empty')?.addEventListener('click', planWithAI);
  watchRails(body);
}

// ---------- Plan with AI ----------
function planWithAI() {
  const DURATIONS = [
    [14, '2 weeks'],
    [30, '1 month'],
    [60, '2 months'],
    [90, '3 months'],
    [180, '6 months'],
  ];
  let days = 30;
  let plan = null;
  const when = (day) => {
    const d = new Date();
    d.setDate(d.getDate() + day);
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };
  const preview = () =>
    plan.phases
      .map(
        (ph, i) => `<section class="aip-phase"><h3>${esc(ph.name)}${data.phases.some((x) => x.name.toLowerCase() === ph.name.toLowerCase()) ? '' : ' <span class="aip-new">new phase</span>'}</h3>
          ${ph.tasks
            .map(
              (t, j) => `<label class="aip-task"><input type="checkbox" data-keep="${i}:${j}" checked>
                <span class="grow"><strong>${esc(t.title)}</strong>${t.description ? `<span>${esc(t.description)}</span>` : ''}</span>
                <span class="aip-date">${when(t.day)}</span></label>`
            )
            .join('')}</section>`
      )
      .join('');
  const kept = (el) =>
    plan.phases
      .map((ph, i) => ({ name: ph.name, tasks: ph.tasks.filter((_, j) => el.querySelector(`[data-keep="${i}:${j}"]`)?.checked) }))
      .filter((ph) => ph.tasks.length);

  openModal({
    title: 'Plan with Storm',
    subtitle: `Suggested tasks with due dates for ${p().name}. Untick anything you don’t want.`,
    wide: true,
    confirm: 'Build the plan',
    body: `<div class="aip-setup">
        <span class="label">How long will the project run?</span>
        <div class="ai-durations">${DURATIONS.map(([d, l]) => `<button type="button" class="chip${d === days ? ' active' : ''}" data-days="${d}">${l}</button>`).join('')}</div>
      </div>
      <div id="aip-preview"></div>`,
    onOpen: (el) => {
      el.querySelectorAll('[data-days]').forEach((b) =>
        b.addEventListener('click', () => {
          days = +b.dataset.days;
          el.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('active', x === b));
        })
      );
      el.addEventListener('change', (e) => {
        if (!e.target.matches('[data-keep]')) return;
        const n = kept(el).reduce((a, ph) => a + ph.tasks.length, 0);
        el.querySelector('[type=submit]').textContent = n ? `Add ${n} task${n === 1 ? '' : 's'}` : 'Nothing selected';
      });
    },
    onConfirm: async (el) => {
      const btn = el.querySelector('[type=submit]');
      if (!plan) {
        btn.innerHTML = '<span class="spinner"></span> Planning…';
        try {
          plan = await api.post('/plan/draft', {
            name: p().name,
            type: p().type,
            category: p().category,
            description: p().description,
            days,
            phases: data.phases.map((x) => x.name),
            solo: (data.members || p().members || []).length <= 1,
          });
        } catch (e) {
          btn.textContent = 'Build the plan';
          throw e;
        }
        el.querySelector('.aip-setup').hidden = true;
        el.querySelector('#aip-preview').innerHTML =
          (plan.source === 'template' ? `<p class="aip-note">${icon('info', 'icon-sm')} Storm is busy right now, so this is a starter plan for this kind of project.</p>` : '') + preview();
        const n = plan.phases.reduce((a, ph) => a + ph.tasks.length, 0);
        btn.textContent = `Add ${n} tasks`;
        return false;
      }
      const phases = kept(el);
      if (!phases.length) {
        toast('Tick at least one task to add.', 'error');
        return false;
      }
      const { added } = await api.post(`/projects/${projectId}/plan`, { phases });
      await load();
      render();
      toast(`Added ${added} task${added === 1 ? '' : 's'} to your timeline.`);
    },
  });
}

// One delegated handler for the timeline body.
$('#content').addEventListener('click', (e) => {
  const t = e.target.closest('[data-toggle]');
  if (t) {
    const id = +t.dataset.toggle;
    collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id);
    localStorage.setItem(`atelier.collapsed.${projectId}`, JSON.stringify([...collapsed]));
    renderPhases();
    return;
  }
  const ex = e.target.closest('[data-expand]');
  if (ex) {
    const id = +ex.dataset.expand;
    expanded.has(id) ? expanded.delete(id) : expanded.add(id);
    renderPhases();
    return;
  }
  const add = e.target.closest('[data-add]');
  if (add) return newTask(+add.dataset.add);
  const pm = e.target.closest('[data-phase-menu]');
  if (pm) return phaseMenu(pm, data.phases.find((x) => x.id === +pm.dataset.phaseMenu));
});

bindTaskCards($('#content'), {
  getTask: (id) => allTasks().find((t) => t.id === id),
  getMembers: async () => p().members,
  phases: () => data.phases,
  onChange: async () => {
    await load();
    render();
  },
});

function newTask(phaseId = null) {
  openTaskModal({
    projectId,
    phases: data.phases,
    phaseId: phaseId || (data.phases[0] && data.phases[0].id),
    members: p().members,
    onSaved: async () => {
      await load();
      render();
    },
  });
}

function newPhase() {
  openModal({
    title: 'New phase',
    subtitle: 'Phases are the big stages of your project.',
    confirm: 'Add phase',
    body: `<label class="field"><span class="label">Phase name</span><input class="input" name="name" placeholder="e.g. Post Production Phase" required maxlength="80"></label>`,
    onConfirm: async (_el, form) => {
      const name = form.name.value.trim();
      if (!name) return false;
      await api.post(`/projects/${projectId}/phases`, { name });
      toast('Phase added');
      await load();
      render();
    },
  });
}

async function movePhase(ph, move) {
  try {
    await api.patch(`/phases/${ph.id}`, { move });
    await load();
    render();
  } catch (e) {
    handleError(e);
  }
}

function phaseMenu(anchor, ph) {
  openMenu(anchor, [
    { label: 'Add task here', icon: 'plus', onClick: () => newTask(ph.id) },
    {
      label: 'Rename phase',
      icon: 'edit',
      onClick: () =>
        openModal({
          title: 'Rename phase',
          body: `<input class="input" name="name" value="${esc(ph.name)}" maxlength="80" aria-label="Phase name">`,
          onConfirm: async (_el, form) => {
            await api.patch(`/phases/${ph.id}`, { name: form.name.value });
            await load();
            render();
          },
        }),
    },
    ...(data.phases.findIndex((x) => x.id === ph.id) > 0 ? [{ label: 'Move earlier', icon: 'arrowLeft', onClick: () => movePhase(ph, 'up') }] : []),
    ...(data.phases.findIndex((x) => x.id === ph.id) < data.phases.length - 1 ? [{ label: 'Move later', icon: 'arrowRight', onClick: () => movePhase(ph, 'down') }] : []),
    { label: 'Add a phase', icon: 'plus', onClick: newPhase },
    'sep',
    {
      label: 'Delete phase',
      icon: 'trash',
      danger: true,
      onClick: async () => {
        if (!(await confirmDialog('Delete this phase?', `Tasks in “${ph.name}” are kept and moved out of any phase.`))) return;
        await api.del(`/phases/${ph.id}`);
        toast('Phase deleted');
        await load();
        render();
      },
    },
  ]);
}

function openFilters(e) {
  const anchor = e.currentTarget;
  openMenu(
    anchor,
    [
      { heading: 'Status' },
      ...Object.entries(STATUS_LABEL).map(([k, v]) => ({
        label: v,
        checked: filters.status.has(k),
        onClick: () => {
          filters.status.has(k) ? filters.status.delete(k) : filters.status.add(k);
          render();
        },
      })),
      'sep',
      { label: 'Assigned to me', icon: 'user', checked: filters.mine, onClick: () => ((filters.mine = !filters.mine), render()) },
      ...(filters.status.size || filters.mine ? ['sep', { label: 'Clear filters', icon: 'x', onClick: () => (filters.status.clear(), (filters.mine = false), render()) }] : []),
    ],
    { align: 'right' }
  );
}

// ---------- Approvals ----------
async function renderApprovals() {
  const body = $('#tab-body');
  body.innerHTML = '<div class="skeleton" style="height:140px"></div>';
  try {
    const [{ tasks, can_approve }, { deliverables }] = await Promise.all([api.get(`/projects/${projectId}/approvals`), api.get(`/projects/${projectId}/deliverables`)]);
    const host = (u) => {
      try {
        return new URL(u).hostname.replace(/^www\./, '');
      } catch {
        return u;
      }
    };
    const chip = (d) => `<a class="deliv-chip" href="${esc(d.url)}" target="_blank" rel="noopener" title="${esc(d.note || d.url)}">${icon('link', 'icon-sm')}<span>${esc(d.title)}</span>${icon('external', 'icon-sm')}</a>`;
    // Deliverables grouped by task, newest task activity first.
    const byTask = [];
    deliverables.forEach((d) => {
      let g = byTask.find((x) => x.id === d.task_id);
      if (!g) byTask.push((g = { id: d.task_id, title: d.task_title, phase: d.phase_name, approval: d.task_approval, items: [] }));
      g.items.push(d);
    });
    const requestable = allTasks().filter((t) => t.approval === 'none' && t.status !== 'done');
    body.innerHTML = `
      <div class="section-head"><p class="muted small">${can_approve ? 'You lead this project, so you approve work or send it back.' : 'Send finished work to the project lead for approval.'}</p>
        ${requestable.length ? `<button class="btn btn-light btn-sm" id="request-appr">${icon('approve', 'icon-sm')} Request approval</button>` : ''}</div>
      ${
        tasks.length
          ? `<div class="appr-list">${tasks
              .map(
                (t) => `<div class="appr-row">
                <div class="appr-thumb g-${esc(t.gradient)}"></div>
                <div class="grow"><a class="h3" href="/dossier.html?task=${t.id}">${esc(t.title)}</a>
                  <div class="tiny muted">${esc(t.phase ? t.phase.name : '')} · updated ${timeAgo(t.updated_at)}</div>
                  ${t.deliverables.length ? `<div class="deliv-chips">${t.deliverables.map(chip).join('')}</div>` : `<div class="tiny faint mt-8">No deliverable link yet</div>`}</div>
                <span class="appr-state appr-${t.approval}">${esc(APPROVAL_LABEL[t.approval])}</span>
                <div class="row gap-8">
                  ${
                    can_approve && t.approval === 'pending'
                      ? `<button class="btn btn-light btn-sm" data-appr="changes" data-id="${t.id}">Request changes</button><button class="btn btn-dark btn-sm" data-appr="approve" data-id="${t.id}">${icon('check', 'icon-sm')} Approve</button>`
                      : t.approval === 'changes'
                      ? `<button class="btn btn-light btn-sm" data-appr="request" data-id="${t.id}">Resubmit</button>`
                      : ''
                  }
                </div></div>`
              )
              .join('')}</div>`
          : emptyState('approve', 'No approvals yet', 'When a task is ready, request approval and the project lead can sign it off.')
      }
      <section class="deliv-section mt-24">
        <div class="section-head"><div><h2 class="h3">Deliverables</h2><p class="tiny muted">Links to the finished work for each task. Everyone on the team can open them.</p></div>
          <button class="btn btn-light btn-sm" id="add-deliv">${icon('plus', 'icon-sm')} Add a deliverable</button></div>
        ${
          byTask.length
            ? `<div class="deliv-groups">${byTask
                .map(
                  (g) => `<div class="deliv-group">
                    <div class="deliv-group-head"><a class="small" href="/dossier.html?task=${g.id}"><strong>${esc(g.title)}</strong></a>
                      <span class="tiny muted">${esc(g.phase || 'No phase')}${g.approval && g.approval !== 'none' ? ` · ${esc(APPROVAL_LABEL[g.approval])}` : ''}</span></div>
                    ${g.items
                      .map(
                        (d) => `<a class="deliv-link" href="${esc(d.url)}" target="_blank" rel="noopener">
                          <span class="dl-icon">${icon('link', 'icon-sm')}</span>
                          <span class="grow"><strong>${esc(d.title)}</strong><span class="tiny muted">${esc(host(d.url))}${d.note ? ' · ' + esc(d.note) : ''}</span></span>
                          ${d.user ? `<span class="tiny muted">${esc(d.user.name.split(' ')[0])} · ${timeAgo(d.created_at)}</span>` : ''}
                          ${icon('external', 'icon-sm')}</a>`
                      )
                      .join('')}</div>`
                )
                .join('')}</div>`
            : emptyState('link', 'No deliverables yet', 'Add a link to finished work from a task’s dossier, or with “Add a deliverable”.')
        }
      </section>`;
    $('#add-deliv').addEventListener('click', () => {
      const tasks = allTasks();
      if (!tasks.length) return toast('Add a task first', 'error');
      openModal({
        title: 'Add a deliverable',
        subtitle: 'A link to the finished work: a Drive folder, a Figma file, a video, a repo…',
        confirm: 'Add link',
        body: `<label class="field"><span class="label">Task</span><select class="select" name="task">${tasks.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}</select></label>
          <label class="field"><span class="label">Link</span><input class="input" name="url" placeholder="https://" required></label>
          <label class="field"><span class="label">Title <span class="muted">(optional)</span></span><input class="input" name="title" maxlength="120" placeholder="e.g. Final cut v3"></label>
          <label class="field"><span class="label">Note <span class="muted">(optional)</span></span><input class="input" name="note" maxlength="500"></label>`,
        onConfirm: async (_el, f) => {
          await api.post(`/tasks/${f.task.value}/deliverables`, { url: f.url.value, title: f.title.value, note: f.note.value });
          toast('Deliverable added');
          renderApprovals();
        },
      });
    });
    body.querySelectorAll('[data-appr]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await api.post(`/tasks/${b.dataset.id}/approval`, { action: b.dataset.appr });
          toast(b.dataset.appr === 'approve' ? 'Approved, nice work!' : b.dataset.appr === 'changes' ? 'Sent back for changes' : 'Resubmitted');
          await load();
          render();
        } catch (e) {
          handleError(e);
        }
      })
    );
    const rq = $('#request-appr');
    rq &&
      rq.addEventListener('click', (e) =>
        openMenu(e.currentTarget, [
          { heading: 'Which task is ready?' },
          ...requestable.map((t) => ({
            label: t.title,
            onClick: async () => {
              await api.post(`/tasks/${t.id}/approval`, { action: 'request' });
              toast('Approval requested');
              await load();
              render();
            },
          })),
        ])
      );
  } catch (e) {
    handleError(e);
  }
}

// ---------- Team & settings ----------
function memberSpring(m) {
  if (m.supervision)
    return `<div class="tiny muted">${icon('cap', 'icon-sm')} Spring hire · ${esc(m.supervision.student_terms)} · supervised by <a href="/profile.html?u=${esc(m.supervision.supervisor.handle)}">${esc(m.supervision.supervisor.name)}</a></div>`;
  const sup = m.supervising ? `<div class="tiny muted">${icon('users', 'icon-sm')} Supervising ${m.supervising.map((x) => esc(x.student.name)).join(', ')} · ${esc(m.supervising.map((x) => x.terms).join('; '))}</div>` : '';
  return (m.spring ? `<div class="tiny muted">${icon('cap', 'icon-sm')} Joined through Spring · ${esc(m.terms)}</div>` : '') + sup;
}

// Put a supervisor on a Spring hire who needs support: the hire keeps half of the role's pay,
// the supervisor gets the other half plus whatever supervision fee the lead adds.
function openSupervisor(m) {
  const pr = p();
  const sv = m.supervision;
  const others = pr.members.filter((x) => x.id !== m.id);
  openModal({
    title: `Supervisor for ${m.name}`,
    subtitle: `${m.name.split(' ')[0]} joined through Spring as ${m.role}. A supervisor takes half of their pay as a flat fee; you can add a supervision fee on top.`,
    confirm: sv ? 'Update supervision' : 'Add supervisor',
    wide: true,
    body: `
      <label class="field"><span class="label">Supervisor</span>
        <input class="input" name="supervisor" list="sup-people" placeholder="@handle of someone on Atelier" value="${sv ? '@' + esc(sv.supervisor.handle) : ''}" required>
        <datalist id="sup-people">${others.map((x) => `<option value="@${esc(x.handle)}">${esc(x.name)} · ${esc(x.role || '')}</option>`).join('')}</datalist>
        <span class="tiny muted">Pick someone on the team, or any @handle; they’re added to the project.</span></label>
      <div class="field"><span class="label">Supervision fee <span class="muted">(added on top, paid by the project)</span></span>
        <div class="row gap-8"><label class="input-suffix" style="width:120px"><input class="input" name="extra_pct" type="number" min="0" max="100" step="0.5" placeholder="Share" value="${sv && sv.extra_pct ? sv.extra_pct : ''}"><span>%</span></label>
          <input class="input grow" name="extra_pay" placeholder="and/or money, e.g. ₦30,000" value="${sv ? esc(sv.extra_pay || '') : ''}"></div></div>
      <div class="split-preview" id="split-preview"></div>
      ${sv ? '<button type="button" class="btn btn-ghost btn-sm mt-8" id="end-sup">End supervision</button>' : ''}`,
    onOpen: (el, close) => {
      const pct = m.spring_pct || 0;
      const pay = m.spring_pay || '';
      const halfPay = (x) => {
        const mm = String(x).match(/^(\D*?)(\d[\d,]*(?:\.\d+)?)([\s\S]*)$/);
        return !x ? '' : mm ? `${mm[1]}${(Number(mm[2].replace(/,/g, '')) / 2).toLocaleString('en-US', { maximumFractionDigits: 2 })}${mm[3]}` : `half of ${x}`;
      };
      const t = (a, b) => [a ? `${Math.round(a * 100) / 100}% share` : '', b].filter(Boolean).join(' + ');
      const paint = () => {
        const ep = Number(el.querySelector('[name=extra_pct]').value) || 0;
        const ey = el.querySelector('[name=extra_pay]').value.trim();
        const flat = t(pct / 2, halfPay(pay));
        el.querySelector('#split-preview').innerHTML = `
          <div><span class="tiny muted">Role paid</span><strong>${esc(t(pct, pay) || '—')}</strong></div>
          <div><span class="tiny muted">${esc(m.name.split(' ')[0])} gets</span><strong>${esc(flat || 'Nothing')}</strong></div>
          <div><span class="tiny muted">Supervisor gets</span><strong>${esc([flat ? flat + ' flat' : '', t(ep, ey) ? t(ep, ey) + ' fee' : ''].filter(Boolean).join(' + ') || 'Nothing')}</strong></div>`;
      };
      el.querySelectorAll('[name=extra_pct],[name=extra_pay]').forEach((i) => i.addEventListener('input', paint));
      paint();
      el.querySelector('#end-sup')?.addEventListener('click', async () => {
        try {
          await api.del(`/projects/${projectId}/members/${m.id}/supervisor`);
          toast(`${m.name.split(' ')[0]} is back on their full terms`);
          close();
          await load();
          render();
        } catch (err) {
          handleError(err);
        }
      });
    },
    onConfirm: async (_el, f) => {
      await api.post(`/projects/${projectId}/members/${m.id}/supervisor`, { supervisor: f.supervisor.value, extra_pct: f.extra_pct.value, extra_pay: f.extra_pay.value });
      toast('Supervisor added');
      await load();
      render();
    },
  });
}
const LEVELS = ['beginner', 'intermediate', 'expert'];
const LEVEL_LABEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };
const GRADS = ['indigo', 'crimson', 'lagoon', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora'];

// People you've asked to join who haven't answered yet (lead only), with Withdraw.
async function loadPendingInvites() {
  const box = $('#pending-invites');
  if (!box) return;
  try {
    const { invites } = await api.get(`/invites?project=${projectId}`);
    if (!box.isConnected) return;
    if (!invites.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `<div class="section-head mt-16"><h3 class="small" style="margin:0">Waiting for an answer</h3><a class="tiny section-link" href="/gallery.html?tab=creators&role=all">Find more people ${icon('chevronRight', 'icon-sm')}</a></div>
      ${invites
        .map(
          (i) => `<div class="role-row"><div class="row gap-8">${avatar(i.to, 'sm')}<span class="small"><a href="/profile.html?u=${esc(i.to.handle)}"><strong>${esc(i.to.name)}</strong></a> <span class="muted">invited as ${esc(i.role_title)} · ${esc(timeAgo(i.created_at))}</span></span></div>
            <button class="btn btn-light btn-sm" data-withdraw="${i.id}">Withdraw</button></div>`
        )
        .join('')}`;
    box.querySelectorAll('[data-withdraw]').forEach((b) =>
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          await api.post(`/invites/${b.dataset.withdraw}/decline`);
          toast('Invitation withdrawn');
          loadPendingInvites();
        } catch (e) {
          b.disabled = false;
          handleError(e);
        }
      })
    );
  } catch {
    /* optional panel */
  }
}

function renderTeam() {
  const pr = p();
  $('#tab-body').innerHTML = `
  <div class="team-grid">
    <div class="stack gap-16">
      <section class="panel">
        <div class="section-head"><h2 class="h3">Team · ${pr.members.length}</h2></div>
        <form class="row gap-8" id="invite-form"><input class="input" name="who" placeholder="Invite by email or @handle" aria-label="Invite by email or handle"><input class="input" name="role" placeholder="Role (optional)" style="max-width:180px" aria-label="Role"><button class="btn btn-dark">Invite</button></form>
        <div class="mt-16">${pr.members
          .map(
            (m) => `<div class="member-row">${avatar(m)}<div class="grow"><a class="h3" href="/profile.html?u=${esc(m.handle)}">${esc(m.name)}</a>${isOwner() || m.id === currentUser.id ? `<input class="role-input" data-role-of="${m.id}" value="${esc(m.role || '')}" placeholder="Add a role, e.g. UI Designer" maxlength="60" aria-label="${esc(m.name)}’s role">` : `<div class="tiny muted">${esc(m.role)}</div>`}${memberSpring(m)}</div>
              ${isOwner() || m.id === currentUser.id ? `<select class="level-select" data-level-of="${m.id}" aria-label="${esc(m.name)}’s experience level"><option value="">Level</option>${LEVELS.map((l) => `<option value="${l}" ${m.level === l ? 'selected' : ''}>${LEVEL_LABEL[l]}</option>`).join('')}</select>` : m.level ? `<span class="level-chip lv-${esc(m.level)}">${LEVEL_LABEL[m.level]}</span>` : ''}
              ${m.spring && isOwner() ? `<button class="btn btn-light btn-sm" data-supervise="${m.id}">${icon('users', 'icon-sm')} ${m.supervision ? 'Supervision' : 'Add supervisor'}</button>` : ''}
              ${m.id === pr.owner_id ? '<span class="tag">Lead</span>' : isOwner() || m.id === currentUser.id ? `<button class="btn btn-ghost btn-sm" data-remove="${m.id}">${m.id === currentUser.id ? 'Leave' : 'Remove'}</button>` : ''}</div>`
          )
          .join('')}</div>
      </section>
      <section class="panel">
        <div class="section-head"><h2 class="h3">Gallery &amp; credits</h2><span class="tiny muted">${isOwner() ? 'Only you, the lead, can change these' : 'Set by the project lead'}</span></div>
        <label class="toggle-row"><span class="grow"><strong class="small">Mark project as finished</strong><span class="tiny muted">Moves it to the Gallery wall with a Finished badge and a credits list.</span></span>
          <input type="checkbox" class="switch" id="set-finished" ${pr.finished ? 'checked' : ''} ${isOwner() ? '' : 'disabled'}></label>
        <label class="toggle-row"><span class="grow"><strong class="small">Show the tasks and who did them</strong><span class="tiny muted">Visitors see every finished task and its assignees on the public page. Briefs and dossiers stay private.</span></span>
          <input type="checkbox" class="switch" id="set-showcase" ${pr.showcase_tasks ? 'checked' : ''} ${isOwner() ? '' : 'disabled'}></label>
        ${pr.is_public ? '' : '<p class="tiny muted mt-8">The project is private, so none of this is visible until you turn on the public preview.</p>'}
      </section>
      <section class="panel">
        <div class="section-head"><h2 class="h3">Open roles</h2><span class="tiny muted">Shown on your public preview</span></div>
        <div id="roles">${data.roles.map((r) => `<div class="role-row"><div><strong class="small">${esc(r.title)}</strong> <span class="level-chip lv-${esc(r.level)}">${LEVEL_LABEL[r.level] || 'Beginner'}</span> <span class="tiny muted">${esc(r.terms)}</span>
            ${r.description ? `<p class="role-desc">${esc(r.description)}</p>` : `<p class="role-desc faint">No description yet: applicants see this before they apply.</p>`}</div>
          <button class="icon-btn" data-edit-role="${r.id}" aria-label="Edit description" title="Edit description">${icon('edit', 'icon-sm')}</button>
          <label class="spring-toggle" title="${isOwner() ? 'Let Spring learners join this role' : 'Set by the project lead'}"><input type="checkbox" class="switch" data-spring-role="${r.id}" ${r.spring ? 'checked' : ''} ${isOwner() ? '' : 'disabled'}><span>Spring</span></label>
          ${isOwner() ? `<a class="icon-btn" href="/gallery.html?tab=creators&role=${r.id}" aria-label="Find people for this role" title="Find people for this role">${icon('userPlus', 'icon-sm')}</a>` : ''}
          <button class="icon-btn" data-del-role="${r.id}" aria-label="Remove role">${icon('trash', 'icon-sm')}</button></div>`).join('') || '<p class="muted small">No open roles.</p>'}</div>
        ${isOwner() ? '<div id="pending-invites"></div>' : ''}
        <form class="role-form mt-16" id="role-form">
          <input class="input" name="title" placeholder="e.g. Cinematographer" aria-label="Role title">
          <select class="select" name="level" aria-label="Experience level">${LEVELS.map((l) => `<option value="${l}">${LEVEL_LABEL[l]}</option>`).join('')}</select>
          <label class="input-suffix"><input class="input" name="share" type="number" min="0" max="100" step="0.5" placeholder="Share" aria-label="Share in percent"><span>%</span></label>
          <input class="input" name="pay" placeholder="or pay, e.g. ₦50,000" aria-label="Payment">
          <textarea class="textarea" name="description" rows="3" maxlength="1500" placeholder="What the role involves: the work, the time it takes, tools, who they’ll work with" aria-label="Role description"></textarea>
          <button class="btn btn-light">Add</button>
          ${isOwner() ? `<label class="row gap-8 small role-form-spring"><input type="checkbox" name="spring" checked> Open to Spring learners</label>` : ''}
        </form>
        <p class="tiny muted mt-8">Spring learners join roles that are open to them without being turned down, so every role offers at least a 2% share or a payment. Switch Spring off on a role to keep it to normal applications only.</p>
      </section>
    </div>
    <section class="panel">
      <h2 class="h3" style="margin-bottom:14px">Project settings</h2>
      <form class="settings-form" id="settings-form">
        <div class="cover-preview ${pr.cover_url ? 'cover' : 'g-' + esc(pr.gradient)}" id="cover-preview" ${pr.cover_url ? `style="background-image:url('${esc(pr.cover_url)}')"` : ''}>
          <label class="btn btn-light btn-sm">${icon('upload', 'icon-sm')} Upload cover<input type="file" accept="image/*" class="sr-only" id="cover-file"></label>
          ${pr.cover_url ? '<button type="button" class="btn btn-light btn-sm" id="cover-clear" style="margin-left:6px">Remove</button>' : ''}
        </div>
        <div class="field"><span class="label">Lava colour <span class="muted">(shown when there’s no cover image)</span></span><div class="swatches">${GRADS.map((g) => `<button type="button" class="swatch g-${g}${g === pr.gradient ? ' active' : ''}" data-grad="${g}" aria-label="${g} lava" title="${g[0].toUpperCase() + g.slice(1)}"></button>`).join('')}</div></div>
        <label class="field"><span class="label">Project name</span><input class="input" name="name" value="${esc(pr.name)}" maxlength="80"></label>
        <div class="row gap-12">
          <label class="field grow"><span class="label">Type</span><input class="input" name="type" value="${esc(pr.type)}"></label>
          <label class="field grow"><span class="label">Category</span><select class="select" name="category">${['Film', 'Visual Art', 'Technology', 'Music', 'Writing', 'Other'].map((c) => `<option ${c === pr.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        </div>
        <label class="field"><span class="label">Description</span><textarea class="textarea" name="description" rows="3">${esc(pr.description)}</textarea></label>
        <div class="row gap-12">
          <label class="field grow"><span class="label">Team name</span><input class="input" name="team_name" value="${esc(pr.team_name)}"></label>
          <label class="field" style="width:150px"><span class="label">Duration (days)</span><input class="input" type="number" min="0" name="duration_days" value="${pr.duration_days || ''}"></label>
        </div>
        <label class="row gap-8 small"><input type="checkbox" name="is_public" ${pr.is_public ? 'checked' : ''}> List a public preview in Project Discovery</label>
        <div><button class="btn btn-dark">Save changes</button></div>
      </form>
      ${
        isOwner()
          ? `<div class="panel danger-zone mt-24" style="padding:14px"><div class="row between gap-12"><div><strong class="small">Delete project</strong><p class="tiny muted">Removes every task, dossier and conversation in it.</p></div><button class="btn btn-danger btn-sm" id="del-project">Delete</button></div></div>`
          : ''
      }
    </section>
  </div>`;

  $('#invite-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.who.value.trim()) return;
    try {
      await api.post(`/projects/${projectId}/members`, { email: f.who.value.trim(), role: f.role.value.trim() });
      toast('Added to the team');
      await load();
      render();
    } catch (err) {
      handleError(err);
    }
  });
  $$('[data-remove]').forEach((b) =>
    b.addEventListener('click', async () => {
      const self = +b.dataset.remove === currentUser.id;
      if (!(await confirmDialog(self ? 'Leave this project?' : 'Remove this member?', self ? 'You’ll lose access to its tasks and dossiers.' : 'They’ll lose access to tasks and dossiers.', self ? 'Leave' : 'Remove'))) return;
      try {
        await api.del(`/projects/${projectId}/members/${b.dataset.remove}`);
        if (self) return (location.href = '/projects.html');
        await load();
        render();
      } catch (err) {
        handleError(err);
      }
    })
  );
  $$('[data-role-of]').forEach((inp) => {
    const save = async () => {
      const m = pr.members.find((x) => x.id === +inp.dataset.roleOf);
      if (!m || inp.value.trim() === (m.role || '')) return;
      try {
        await api.patch(`/projects/${projectId}/members/${m.id}`, { role: inp.value.trim() });
        m.role = inp.value.trim();
        toast('Role updated');
      } catch (err) {
        handleError(err);
      }
    };
    inp.addEventListener('change', save);
    inp.addEventListener('keydown', (e) => e.key === 'Enter' && (e.preventDefault(), inp.blur()));
  });
  $$('[data-level-of]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      try {
        await api.patch(`/projects/${projectId}/members/${sel.dataset.levelOf}`, { level: sel.value });
        toast('Experience level updated');
      } catch (err) {
        handleError(err);
      }
    })
  );
  [
    ['#set-finished', 'finished', 'Marked as finished', 'Back in progress'],
    ['#set-showcase', 'showcase_tasks', 'Tasks are now on the public page', 'Tasks hidden from the public page'],
  ].forEach(([sel, key, on, off]) =>
    $(sel).addEventListener('change', async (e) => {
      try {
        await api.patch(`/projects/${projectId}`, { [key]: e.target.checked });
        data.project[key] = e.target.checked ? 1 : 0;
        toast(e.target.checked ? on : off);
      } catch (err) {
        e.target.checked = !e.target.checked;
        handleError(err);
      }
    })
  );
  $('#role-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.title.value.trim()) return;
    try {
      await api.post(`/projects/${projectId}/roles`, { title: f.title.value, level: f.level.value, share_pct: f.share.value, pay: f.pay.value, description: f.description.value, spring: f.spring ? f.spring.checked : false });
      await load();
      render();
    } catch (err) {
      handleError(err);
    }
  });
  $$('[data-edit-role]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = data.roles.find((x) => x.id === +b.dataset.editRole);
      openModal({
        title: `Describe the ${r.title} role`,
        subtitle: 'Shown to people when they apply, on the public page and in Spring.',
        confirm: 'Save',
        body: `<textarea class="textarea" name="description" rows="6" maxlength="1500" placeholder="What the role involves: the work, the time it takes, tools, who they’ll work with">${esc(r.description || '')}</textarea>`,
        onConfirm: async (_el, f) => {
          await api.patch(`/roles/${r.id}`, { description: f.description.value });
          toast('Role description saved');
          await load();
          render();
        },
      });
    })
  );
  $$('[data-spring-role]').forEach((c) =>
    c.addEventListener('change', async () => {
      try {
        await api.patch(`/roles/${c.dataset.springRole}`, { spring: c.checked });
        toast(c.checked ? 'Open to Spring learners' : 'Closed to Spring: normal applications only');
      } catch (err) {
        c.checked = !c.checked;
        handleError(err);
      }
    })
  );
  $$('[data-supervise]').forEach((b) => b.addEventListener('click', () => openSupervisor(pr.members.find((m) => m.id === +b.dataset.supervise))));
  loadPendingInvites();
  $$('[data-del-role]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api.del(`/roles/${b.dataset.delRole}`).catch(handleError);
      await load();
      render();
    })
  );
  $$('[data-grad]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api.patch(`/projects/${projectId}`, { gradient: b.dataset.grad }).catch(handleError);
      await load();
      render();
    })
  );
  $('#cover-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const { url } = await api.upload(f);
      await api.patch(`/projects/${projectId}`, { cover_url: url });
      toast('Cover updated');
      await load();
      render();
    } catch (err) {
      handleError(err);
    }
  });
  const cc = $('#cover-clear');
  cc &&
    cc.addEventListener('click', async () => {
      await api.patch(`/projects/${projectId}`, { cover_url: '' });
      await load();
      render();
    });
  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await api.patch(`/projects/${projectId}`, {
        name: f.name.value,
        type: f.type.value,
        category: f.category.value,
        description: f.description.value,
        logline: f.description.value.slice(0, 200),
        team_name: f.team_name.value,
        duration_days: f.duration_days.value,
        is_public: f.is_public.checked,
      });
      toast('Project saved');
      await load();
      render();
    } catch (err) {
      handleError(err);
    }
  });
  const del = $('#del-project');
  del &&
    del.addEventListener('click', async () => {
      if (!(await confirmDialog(`Delete ${pr.name}?`, 'This can’t be undone. Every task, dossier and the team chat will be removed.'))) return;
      await api.del(`/projects/${projectId}`);
      sessionStorage.setItem('atelier.flash', 'Project deleted');
      location.href = '/projects.html';
    });
}

render();
const flash = sessionStorage.getItem('atelier.flash');
if (flash) {
  toast(flash);
  sessionStorage.removeItem('atelier.flash');
}
if (q.new === 'task') newTask();
