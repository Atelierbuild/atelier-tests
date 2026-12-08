// One invitation to join a project: what it is, who sent it, and Accept / Decline.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, params, avatar, emptyState, handleError, toast, timeAgo } from '../ui.js';

const me = await mountShell({ active: 'home', crumbs: `<a href="/">Home</a>${icon('chevronRight', 'icon-sm')}<span class="current">Invitation</span>` });
const content = $('#content');
const LEVEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };

async function render() {
  let d;
  try {
    d = await api.get(`/invites/${encodeURIComponent(params().id || '')}`);
  } catch (e) {
    content.innerHTML = emptyState('inbox', 'Invitation not found', 'It may have been withdrawn, or it was meant for someone else.') + `<p class="center mt-16"><a class="btn btn-light" href="/">Go to Home</a></p>`;
    return;
  }
  const i = d.invite;
  const p = i.project;
  const mine = i.to && i.to.id === me.id;
  const r = i.role;
  const cover = p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : '';
  const answered = i.status !== 'pending';
  const statusText = { accepted: 'You accepted this invitation.', declined: 'You declined this invitation.', withdrawn: 'This invitation was withdrawn.' }[i.status] || '';
  content.innerHTML = `
    <article class="inv">
      <div class="inv-cover ${p.cover_url ? 'has-img' : 'g-' + esc(p.gradient || 'plum')}" ${cover}>
        <span class="inv-kicker">${mine ? 'You’re invited to join' : `You invited ${esc(i.to.name)} to join`}</span>
        <h1>${esc(p.name)}</h1>
        ${p.logline ? `<p>${esc(p.logline)}</p>` : ''}
      </div>
      <div class="inv-body">
        <div class="inv-from">${avatar(i.from, 'md')}<div><strong>${esc(i.from.name)}</strong> <span class="muted">${mine ? 'asked you' : ''} · ${esc(timeAgo(i.created_at))}</span>
          ${i.message ? `<p class="inv-msg">${esc(i.message)}</p>` : ''}</div></div>
        <div class="inv-role">
          <div class="inv-role-head"><span class="muted small">Role</span><strong>${esc(i.role_title)}</strong>${r && r.level ? `<span class="chip sm">${LEVEL[r.level] || esc(r.level)}</span>` : ''}</div>
          ${r && r.terms ? `<p class="small"><span class="muted">What it offers:</span> <strong>${esc(r.terms)}</strong></p>` : ''}
          ${r && r.description ? `<p class="small muted mt-8">${esc(r.description)}</p>` : ''}
        </div>
        ${
          answered
            ? `<p class="inv-status">${statusText}</p><div class="row gap-8">${i.status === 'accepted' ? `<a class="btn btn-dark" href="/project.html?id=${p.id}">Open ${esc(p.name)}</a>` : ''}<a class="btn btn-light" href="/">Go to Home</a></div>`
            : mine
              ? `<p class="small muted">If you accept, you join the team straight away and can see its tasks, chat and timeline.</p>
                 <div class="row gap-8 mt-12"><button class="btn btn-dark" id="accept">${icon('check', 'icon-sm')} Accept and join</button><button class="btn btn-light" id="decline">Decline</button></div>`
              : `<p class="small muted">Waiting for ${esc(i.to.name)} to answer.</p>
                 <div class="row gap-8 mt-12"><button class="btn btn-light" id="withdraw">Withdraw invitation</button></div>`
        }
      </div>
    </article>`;
  $('#accept')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const { project_id } = await api.post(`/invites/${i.id}/accept`);
      toast(`Welcome to ${p.name}!`);
      location.href = `/project.html?id=${project_id}`;
    } catch (err) {
      e.target.disabled = false;
      handleError(err);
    }
  });
  for (const id of ['decline', 'withdraw']) {
    $('#' + id)?.addEventListener('click', async (e) => {
      e.target.disabled = true;
      try {
        await api.post(`/invites/${i.id}/decline`);
        toast(id === 'decline' ? 'Invitation declined' : 'Invitation withdrawn');
        render();
      } catch (err) {
        e.target.disabled = false;
        handleError(err);
      }
    });
  }
}
render();
