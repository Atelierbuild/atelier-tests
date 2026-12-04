// Task interactions shared by Timeline, Projects and Home: assign people, quick menu, edit modal.
import { api } from './api.js';
import { icon } from './icons.js';
import { esc, avatar, openMenu, closeMenu, openModal, confirmDialog, toast, handleError, STATUS_LABEL } from './ui.js';

export function projectCard(p) {
  const cover = p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : '';
  const tag = p.category === 'Film' ? 'Film & TV' : p.category || 'What’s new';
  return `
  <article class="preview-card ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" ${cover}>
    <span class="tag tag-glass">${icon('sparkles', 'icon-sm')} ${esc(tag)}</span>
    <div class="preview-foot">
      <div class="grow">
        <h3 class="preview-title truncate">${esc(p.name)}</h3>
        <p class="preview-sub truncate">By ${esc(p.team_name || (p.owner && p.owner.name) || 'Atelier')}</p>
      </div>
      <a class="btn btn-sm preview-btn" href="/public.html?id=${p.id}">Open preview</a>
    </div>
  </article>`;
}

// Popover to pick task assignees from the project's members.
export function openAssignMenu(anchor, task, members, onSaved) {
  const chosen = new Set((task.assignees || []).map((a) => a.id));
  const render = () =>
    `<div style="width:260px">
      <div class="menu-label">Assign to</div>
      ${members
        .map(
          (m) => `<button class="menu-item" data-uid="${m.id}" type="button">${avatar(m, 'xs')}<span class="grow truncate">${esc(m.name)}</span>${chosen.has(m.id) ? `<span class="check">${icon('check', 'icon-sm')}</span>` : ''}</button>`
        )
        .join('')}
      <div class="menu-sep"></div>
      <a class="menu-item" href="/project.html?id=${task.project_id}&tab=team">${icon('userPlus', 'icon-sm')}Invite someone to the project</a>
    </div>`;
  const menu = openMenu(anchor, render());
  let dirty = false;
  menu.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-uid]');
    if (!b) return;
    const id = +b.dataset.uid;
    chosen.has(id) ? chosen.delete(id) : chosen.add(id);
    dirty = true;
    menu.innerHTML = render();
    try {
      const { task: updated } = await api.patch(`/tasks/${task.id}`, { assignees: [...chosen] });
      task.assignees = updated.assignees;
      onSaved && onSaved(updated, false);
    } catch (err) {
      handleError(err);
    }
  });
  const obs = new MutationObserver(() => {
    if (!document.body.contains(menu)) {
      obs.disconnect();
      if (dirty) onSaved && onSaved(task, true);
    }
  });
  obs.observe(document.body, { childList: true });
}

export function openTaskMenu(anchor, task, { phases = [], onChange } = {}) {
  const statusItems = Object.entries(STATUS_LABEL).map(([k, v]) => ({
    label: v,
    checked: task.status === k,
    onClick: () => update({ status: k }),
  }));
  const update = async (body) => {
    try {
      const { task: t } = await api.patch(`/tasks/${task.id}`, body);
      onChange && onChange(t);
      toast('Task updated');
    } catch (e) {
      handleError(e);
    }
  };
  const approval = async (action, msg) => {
    try {
      const { task: t } = await api.post(`/tasks/${task.id}/approval`, { action });
      onChange && onChange(t);
      toast(msg);
    } catch (e) {
      handleError(e);
    }
  };
  openMenu(anchor, [
    { label: 'Open dossier', icon: 'layers', onClick: () => (location.href = `/dossier.html?task=${task.id}`) },
    { label: 'Edit details', icon: 'edit', onClick: () => openTaskModal({ task, phases, onSaved: onChange }) },
    task.approval === 'pending'
      ? { label: 'Withdraw approval request', icon: 'approve', onClick: () => approval('clear', 'Approval request withdrawn') }
      : { label: task.approval === 'approved' ? 'Request approval again' : 'Request approval', icon: 'approve', onClick: () => approval('request', 'Approval requested from the project lead') },
    { heading: 'Status' },
    ...statusItems,
    ...(phases.length > 1
      ? [{ heading: 'Move to phase' }, ...phases.map((p) => ({ label: p.name, checked: p.id === task.phase_id, onClick: () => update({ phase_id: p.id }) }))]
      : []),
    'sep',
    {
      label: 'Delete task',
      icon: 'trash',
      danger: true,
      onClick: async () => {
        if (!(await confirmDialog('Delete this task?', `“${task.title}” and its dossier will be removed for everyone.`))) return;
        try {
          await api.del(`/tasks/${task.id}`);
          toast('Task deleted');
          onChange && onChange(null, task);
        } catch (e) {
          handleError(e);
        }
      },
    },
  ]);
}

// Create or edit a task.
export function openTaskModal({ task = null, projectId, phases = [], phaseId = null, members = [], onSaved }) {
  const isNew = !task;
  const t = task || { title: '', description: '', due_date: '', phase_id: phaseId || (phases[0] && phases[0].id), status: 'todo' };
  openModal({
    title: isNew ? 'New task' : 'Edit task',
    subtitle: isNew ? 'Tasks open into their own dossier, a freeform canvas for the work.' : '',
    confirm: isNew ? 'Create task' : 'Save changes',
    body: `
      <label class="field"><span class="label">Title</span><input class="input" name="title" required maxlength="120" value="${esc(t.title)}" placeholder="e.g. Script breakdown"></label>
      <label class="field"><span class="label">Description <span class="faint">(optional)</span></span><textarea class="textarea" name="description" rows="3" placeholder="What does done look like?">${esc(t.description || '')}</textarea></label>
      <div class="row gap-12">
        ${phases.length ? `<label class="field grow"><span class="label">Phase</span><select class="select" name="phase_id">${phases.map((p) => `<option value="${p.id}" ${p.id === t.phase_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        <label class="field grow"><span class="label">Due date</span><input class="input" type="date" name="due_date" value="${esc(t.due_date || '')}"></label>
      </div>
      ${
        isNew && members.length
          ? `<div class="field"><span class="label">Assign</span><div class="row wrap gap-8">${members
              .map((m) => `<label class="chip assign-chip"><input type="checkbox" name="assignees" value="${m.id}" class="sr-only">${avatar(m, 'xs')}${esc(m.name.split(' ')[0])}</label>`)
              .join('')}</div></div>`
          : ''
      }`,
    onOpen: (el) => {
      el.querySelectorAll('.assign-chip input').forEach((cb) =>
        cb.addEventListener('change', () => cb.parentElement.classList.toggle('active', cb.checked))
      );
    },
    onConfirm: async (_el, form) => {
      const fd = new FormData(form);
      const body = {
        title: fd.get('title'),
        description: fd.get('description'),
        due_date: fd.get('due_date') || null,
      };
      if (fd.get('phase_id')) body.phase_id = Number(fd.get('phase_id'));
      if (!String(body.title).trim()) {
        toast('Give the task a title.', 'error');
        return false;
      }
      if (isNew) {
        body.assignees = fd.getAll('assignees').map(Number);
        const { task: created } = await api.post(`/projects/${projectId}/tasks`, body);
        toast('Task created');
        onSaved && onSaved(created, null, true);
      } else {
        const { task: updated } = await api.patch(`/tasks/${t.id}`, body);
        toast('Task saved');
        onSaved && onSaved(updated);
      }
    },
  });
}

// Wire up click handling for a container of task cards.
export function bindTaskCards(container, { getTask, getMembers, phases = () => [], onChange }) {
  container.addEventListener('click', async (e) => {
    const menuBtn = e.target.closest('[data-card-menu]');
    const assignBtn = e.target.closest('[data-assign]');
    if (menuBtn) {
      e.stopPropagation();
      openTaskMenu(menuBtn, getTask(+menuBtn.dataset.cardMenu), { phases: phases(), onChange });
      return;
    }
    if (assignBtn) {
      e.stopPropagation();
      const task = getTask(+assignBtn.dataset.assign);
      const members = await getMembers(task);
      openAssignMenu(assignBtn, task, members, (t, closed) => closed && onChange(t));
      return;
    }
    const card = e.target.closest('[data-task]');
    if (card) location.href = `/dossier.html?task=${card.dataset.task}`;
  });
  container.addEventListener('keydown', (e) => {
    const card = e.target.closest('[data-task]');
    if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      location.href = `/dossier.html?task=${card.dataset.task}`;
    }
  });
}

export { closeMenu };
