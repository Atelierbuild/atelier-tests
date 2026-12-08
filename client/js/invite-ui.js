// "Invite to project": ask someone to join a project you lead, for one of its open roles or another role.
import { api } from './api.js';
import { esc, openModal, toast, handleError } from './ui.js';

let mineCache = null;
export async function myTalent(force = false) {
  if (!mineCache || force) mineCache = api.get('/talent/mine');
  return mineCache;
}

const firstName = (n) => String(n || '').split(' ')[0];

/**
 * person: { id, name, handle }. opts.roleId preselects a role; opts.projectId a project.
 */
export async function openInviteModal(person, opts = {}) {
  let mine;
  try {
    mine = await myTalent();
  } catch (e) {
    return handleError(e);
  }
  if (!mine.projects.length) {
    openModal({
      title: `Invite ${firstName(person.name)} to a project`,
      body: `<p class="muted">You don’t lead any projects yet. Start one, open the roles it needs, and you can invite people to join it.</p>`,
      confirm: 'Start a project',
      onConfirm: () => {
        location.href = '/new-project.html';
      },
    });
    return;
  }
  const preRole = opts.roleId ? mine.roles.find((r) => String(r.id) === String(opts.roleId)) : null;
  const startProject = preRole ? preRole.project_id : opts.projectId || mine.projects[0].id;
  const rolesFor = (pid) => mine.roles.filter((r) => r.project_id === Number(pid));
  const roleOptions = (pid, sel) => {
    const list = rolesFor(pid);
    return (
      list.map((r) => `<option value="${r.id}"${String(sel) === String(r.id) ? ' selected' : ''}>${esc(r.title)}${r.share_pct || r.pay ? ` · ${esc([r.share_pct ? r.share_pct + '% share' : '', r.pay].filter(Boolean).join(' + '))}` : ''}</option>`).join('') +
      `<option value="other"${!list.length ? ' selected' : ''}>Another role…</option>`
    );
  };
  const msgFor = (projectName, roleTitle) =>
    `Hi ${firstName(person.name)}, I’d love you to join ${projectName}${roleTitle ? ` as ${roleTitle}` : ''}. Take a look and let me know what you think!`;

  openModal({
    title: `Invite ${firstName(person.name)} to a project`,
    subtitle: 'They’ll get a notification and can accept or decline. If they accept, they join the team straight away.',
    confirm: 'Send invitation',
    body: `
      <label class="field"><span class="label">Project</span>
        <select class="input" name="project">${mine.projects.map((p) => `<option value="${p.id}"${p.id === startProject ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field mt-12"><span class="label">Role</span>
        <select class="input" name="role">${roleOptions(startProject, preRole && preRole.id)}</select></label>
      <label class="field mt-12" data-other hidden><span class="label">Role title</span>
        <input class="input" name="role_title" maxlength="60" placeholder="e.g. Production Designer"></label>
      <label class="field mt-12"><span class="label">Message</span>
        <textarea class="input" name="message" rows="4" maxlength="1000"></textarea></label>`,
    onOpen: (m) => {
      const f = m.querySelector('form');
      let edited = false;
      const sync = () => {
        const other = f.role.value === 'other';
        m.querySelector('[data-other]').hidden = !other;
        if (!edited) {
          const p = mine.projects.find((x) => String(x.id) === f.project.value);
          const r = mine.roles.find((x) => String(x.id) === f.role.value);
          f.message.value = msgFor(p ? p.name : 'my project', other ? f.role_title.value.trim() : r && r.title);
        }
      };
      f.message.addEventListener('input', () => (edited = true));
      f.project.addEventListener('change', () => {
        f.role.innerHTML = roleOptions(f.project.value);
        sync();
      });
      f.role.addEventListener('change', sync);
      f.role_title.addEventListener('input', sync);
      sync();
    },
    onConfirm: async (m, f) => {
      const other = f.role.value === 'other';
      if (other && !f.role_title.value.trim()) {
        toast('Add a role title, or pick one of your open roles.');
        f.role_title.focus();
        return false;
      }
      try {
        await api.post(`/projects/${f.project.value}/invites`, {
          user_id: person.id,
          role_id: other ? null : Number(f.role.value),
          role_title: other ? f.role_title.value.trim() : '',
          message: f.message.value.trim(),
        });
        toast(`Invitation sent to ${firstName(person.name)}`);
      } catch (e) {
        handleError(e);
        return false;
      }
    },
  });
}
