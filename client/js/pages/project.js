// Project timeline: phases of task cards, approvals and team/settings tabs.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import {
  $, $$, esc, params, avatar, taskCard, emptyState, toast, handleError, openMenu, openModal,
  confirmDialog, watchRails, STATUS_LABEL, APPROVAL_LABEL, timeAgo, avatarStack,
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
  const pr = p();
  const pct = pr.stats.tasks ? Math.round((pr.stats.done / pr.stats.tasks) * 100) : 0;
  $('#content').innerHTML = `
    <header class="tl-head reveal">
      <div class="tl-cover ${pr.cover_url ? 'cover' : 'g-' + esc(pr.gradient)}" ${pr.cover_url ? `style="background-image:url('${esc(pr.cover_url)}')"` : ''}></div>
      <div class="tl-title-row">
        <div class="grow">
          <div class="eyebrow">${esc([pr.type || pr.category, pr.team_name].filter(Boolean).join(' · '))}</div>
          <h1 class="display">${esc(pr.name)}</h1>
          <div class="tl-meta">
            <span class="row gap-8">${avatarStack(pr.members, 5, 'sm')}<span>${pr.members.length} people</span></span>
            <span class="sep"></span>
            <span class="row gap-8"><span class="mini-bar" style="--c:${esc(pr.color)}"><span style="width:${pct}%"></span></span>${pr.stats.done}/${pr.stats.tasks} done</span>
            <span class="sep"></span>
            <a class="row gap-4 preview-link" href="/public.html?id=${projectId}">${icon(pr.is_public ? 'globe' : 'eye', 'icon-sm')}${pr.is_public ? 'Public preview' : 'Preview page'}${icon('arrowRight', 'icon-sm')}</a>
          </div>
        </div>
        <div class="row gap-8">
          <button class="btn btn-light" id="share-inline">${icon('share', 'icon-sm')} Share</button>
          <button class="btn btn-dark" id="new-task-top">${icon('plus', 'icon-sm')} New task</button>
        </div>
      </div>
    </header>
    <div class="tl-toolbar">
      <div class="tabs" role="tablist">
        <button class="tab${tab === 'timeline' ? ' active' : ''}" data-tab="timeline" role="tab">${icon('layers', 'icon-sm')} Timeline</button>
        <button class="tab${tab === 'approvals' ? ' active' : ''}" data-tab="approvals" role="tab">${icon('approve', 'icon-sm')} Approvals ${pendingApprovals ? `<span class="badge">${pendingApprovals}</span>` : ''}</button>
        <button class="tab${tab === 'team' ? ' active' : ''}" data-tab="team" role="tab">${icon('users', 'icon-sm')} Team &amp; settings</button>
      </div>
      ${
        tab === 'timeline'
          ? `<div class="row gap-8">
              <label class="tl-search${filters.text ? ' open' : ''}">${icon('search', 'icon-sm')}<input id="tl-q" placeholder="Search tasks" value="${esc(filters.text)}" aria-label="Search tasks"></label>
              <button class="btn btn-light btn-sm" id="filters">${icon('filter', 'icon-sm')} Filter${filters.status.size || filters.mine ? ` <span class="badge">${filters.status.size + (filters.mine ? 1 : 0)}</span>` : ''}</button>
              <button class="btn btn-light btn-sm" id="new-phase">${icon('plus', 'icon-sm')} Phase</button>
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
  $('#new-task-top').addEventListener('click', () => newTask());
  $('#share-inline').addEventListener('click', openShare);
  if (tab === 'timeline') {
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
  body.innerHTML = data.phases
    .map((ph) => {
      const tasks = ph.tasks.filter(matches);
      const isCollapsed = collapsed.has(ph.id);
      const isExpanded = expanded.has(ph.id);
      const done = ph.tasks.filter((t) => t.status === 'done').length;
      const ppct = ph.tasks.length ? Math.round((done / ph.tasks.length) * 100) : 0;
      return `<section class="phase${isCollapsed ? ' collapsed' : ''}${isExpanded ? ' expanded' : ''}" data-phase="${ph.id}">
        <div class="phase-head">
          <button class="phase-toggle" data-toggle="${ph.id}" aria-expanded="${!isCollapsed}">${icon('chevronDown', 'icon-sm')}<span>${esc(ph.name)}</span></button>
          <span class="phase-count">${done}/${ph.tasks.length}</span>
          <span class="mini-bar" style="--c:var(--ink)"><span style="width:${ppct}%"></span></span>
          <span class="grow"></span>
          ${ph.tasks.length > 3 ? `<button class="section-link" data-expand="${ph.id}">${isExpanded ? 'Show as row' : 'Show all'} ${icon(isExpanded ? 'chevronDown' : 'grid', 'icon-sm')}</button>` : ''}
          <button class="icon-btn" data-add="${ph.id}" aria-label="Add task to ${esc(ph.name)}">${icon('plus', 'icon-sm')}</button>
          <button class="icon-btn" data-phase-menu="${ph.id}" aria-label="Phase options">${icon('more', 'icon-sm')}</button>
        </div>
        <div class="phase-body">
          ${
            tasks.length || !filtering
              ? `<div class="rail-wrap"><div class="rail stagger">${tasks.map((t, i) => taskCard(t, { index: i })).join('')}
                  ${filtering ? '' : `<button class="add-card" data-add="${ph.id}" style="--i:${tasks.length}"><span class="plus">${icon('plus')}</span>Add task</button>`}</div></div>`
              : `<p class="muted small" style="padding:6px 0 4px">No tasks match your filters in this phase.</p>`
          }
        </div>
      </section>`;
    })
    .join('');
  watchRails(body);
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
    const { tasks, can_approve } = await api.get(`/projects/${projectId}/approvals`);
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
                  <div class="tiny muted">${esc(t.phase ? t.phase.name : '')} · updated ${timeAgo(t.updated_at)}</div></div>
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
      }`;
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
const GRADS = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest'];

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
            (m) => `<div class="member-row">${avatar(m)}<div class="grow"><a class="h3" href="/profile.html?u=${esc(m.handle)}">${esc(m.name)}</a><div class="tiny muted">${esc(m.role)}</div></div>
              ${m.id === pr.owner_id ? '<span class="tag">Lead</span>' : isOwner() || m.id === currentUser.id ? `<button class="btn btn-ghost btn-sm" data-remove="${m.id}">${m.id === currentUser.id ? 'Leave' : 'Remove'}</button>` : ''}</div>`
          )
          .join('')}</div>
      </section>
      <section class="panel">
        <div class="section-head"><h2 class="h3">Open roles</h2><span class="tiny muted">Shown on your public preview</span></div>
        <div id="roles">${data.roles.map((r) => `<div class="role-row"><div><strong class="small">${esc(r.title)}</strong> <span class="tiny muted">${esc(r.share)}</span></div><button class="icon-btn" data-del-role="${r.id}" aria-label="Remove role">${icon('trash', 'icon-sm')}</button></div>`).join('') || '<p class="muted small">No open roles.</p>'}</div>
        <form class="row gap-8 mt-16" id="role-form"><input class="input" name="title" placeholder="e.g. Cinematographer" aria-label="Role title"><input class="input" name="share" placeholder="Share, e.g. 5%" style="max-width:130px" aria-label="Share"><button class="btn btn-light">Add</button></form>
      </section>
    </div>
    <section class="panel">
      <h2 class="h3" style="margin-bottom:14px">Project settings</h2>
      <form class="settings-form" id="settings-form">
        <div class="cover-preview ${pr.cover_url ? 'cover' : 'g-' + esc(pr.gradient)}" id="cover-preview" ${pr.cover_url ? `style="background-image:url('${esc(pr.cover_url)}')"` : ''}>
          <label class="btn btn-light btn-sm">${icon('upload', 'icon-sm')} Upload cover<input type="file" accept="image/*" class="sr-only" id="cover-file"></label>
          ${pr.cover_url ? '<button type="button" class="btn btn-light btn-sm" id="cover-clear" style="margin-left:6px">Remove</button>' : ''}
        </div>
        <div class="field"><span class="label">Cover colour</span><div class="swatches">${GRADS.map((g) => `<button type="button" class="swatch g-${g}${g === pr.gradient ? ' active' : ''}" data-grad="${g}" aria-label="${g}"></button>`).join('')}</div></div>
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
  $('#role-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!f.title.value.trim()) return;
    try {
      await api.post(`/projects/${projectId}/roles`, { title: f.title.value, share: f.share.value });
      await load();
      render();
    } catch (err) {
      handleError(err);
    }
  });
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
