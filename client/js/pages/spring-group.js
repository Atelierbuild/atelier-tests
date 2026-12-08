// Spring groups: people on the same path, twenty to a group, with a group discussion.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, params, avatar, emptyState, toast, handleError, timeAgo, confirmDialog } from '../ui.js';
import { academyNav, levelChip } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
if (!currentUser) location.replace(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
const slug = params().f;
let lastId = 0;
let timer;

function msgHtml(m) {
  const me = m.user_id === currentUser.id;
  return `<div class="gm${me ? ' me' : ''}" data-id="${m.id}">${me ? '' : avatar({ name: m.name, avatar_url: m.avatar_url, avatar_color: m.avatar_color }, 'sm')}
    <div class="gm-body">${me ? '' : `<span class="gm-name">${esc(m.name)}</span>`}<div class="gm-bubble">${esc(m.body)}</div><span class="gm-time">${timeAgo(m.created_at)}</span></div></div>`;
}

async function loadMessages(convId) {
  try {
    const { messages } = await api.get(`/conversations/${convId}/messages?after=${lastId}`);
    if (messages.length) {
      const box = $('#gm-list');
      if (!box) return;
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      box.querySelector('.gm-empty')?.remove();
      box.insertAdjacentHTML('beforeend', messages.map(msgHtml).join(''));
      lastId = messages[messages.length - 1].id;
      if (atBottom || lastId === messages[messages.length - 1].id) box.scrollTop = box.scrollHeight;
    }
  } catch {
    /* keep polling quietly */
  }
}

async function render() {
  const [{ field, group, learners, groups }, { lessons }] = await Promise.all([api.get(`/spring/fields/${encodeURIComponent(slug)}/group`), api.get(`/spring/fields/${encodeURIComponent(slug)}`)]);
  document.title = `${field.name} group · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring.html">Spring</a>${icon('chevronRight')}<a href="/spring-field.html?f=${esc(field.slug)}">${esc(field.name)}</a>${icon('chevronRight')}<span class="current">Group</span>`;
  const main = group
    ? `<section class="learn-hero">
        <div class="eyebrow">Spring · ${esc(field.name)}</div>
        <h1>${esc(group.name)}</h1>
        <p class="learn-sub">${group.members.length} of ${group.size} people on the ${esc(field.name)} path. Ask questions, share what you’re making and find people to team up with.</p>
        <div class="seat-bar" aria-label="${group.members.length} of ${group.size} seats taken">${Array.from({ length: group.size }, (_, i) => `<i class="${i < group.members.length ? 'on' : ''}"></i>`).join('')}</div>
      </section>
      <div class="group-grid mt-24">
        <section class="group-chat">
          <div class="gm-list" id="gm-list"><div class="gm-empty small muted">No messages yet. Say hello to your group.</div></div>
          <form class="gm-form" id="gm-form"><input class="input" name="body" placeholder="Message ${esc(group.name)}" autocomplete="off" maxlength="4000" aria-label="Message the group">
            <button class="btn btn-dark btn-sm">${icon('send', 'icon-sm')} Send</button></form>
        </section>
        <aside class="group-people">
          <div class="row between"><strong class="small">Members</strong><a class="tiny muted" href="/conversations.html">Open in Messages</a></div>
          ${group.members
            .map(
              (m) => `<a class="gp-row" href="/profile.html?u=${esc(m.handle)}">${avatar(m, 'sm')}<span class="grow"><strong>${esc(m.name)}${m.id === currentUser.id ? ' <span class="faint">(you)</span>' : ''}</strong>
                <span class="tiny muted">${m.focus && m.focus.toLowerCase() !== field.name.toLowerCase() ? esc(m.focus) + ' · ' : ''}${m.location ? esc(m.location) + ' · ' : ''}${m.done}/${m.total} lessons</span></span>${levelChip(m.level)}</a>`
            )
            .join('')}
          <button class="btn btn-ghost btn-sm mt-8" id="leave">Leave group</button>
        </aside>
      </div>`
    : `<section class="learn-hero">
        <div class="eyebrow">Spring · ${esc(field.name)}</div>
        <h1>Learn alongside 19 others</h1>
        <p class="learn-sub">Spring puts people on the same path in groups of 20, matched on what they’re focusing on, their level and where they are. ${learners ? `${learners} ${learners === 1 ? 'person is' : 'people are'} already in ${groups} ${field.name} group${groups === 1 ? '' : 's'}.` : 'Be the first in this path’s first group.'}</p>
        <div class="chips"><button class="chip chip-solid" id="join">${icon('users', 'icon-sm')} Join a group</button></div>
      </section>`;
  $('#content').innerHTML = `<div class="academy">${academyNav(field, lessons, 'group')}<div class="academy-main">${main}</div></div>`;

  $('#join')?.addEventListener('click', async () => {
    try {
      const { group: g, matched_on } = await api.post(`/spring/fields/${encodeURIComponent(slug)}/group`);
      toast(`You’re in ${g.name}${matched_on.length ? `, matched on ${matched_on.join(' and ')}` : ''}`);
      render();
    } catch (e) {
      handleError(e);
    }
  });
  if (!group) return;
  $('#leave').addEventListener('click', async () => {
    if (!(await confirmDialog('Leave this group?', 'You can join a group on this path again later, though it may be a different one.', 'Leave'))) return;
    await api.del(`/spring/groups/${group.id}/leave`).catch(handleError);
    render();
  });
  lastId = 0;
  await loadMessages(group.conversation_id);
  clearInterval(timer);
  timer = setInterval(() => !document.hidden && loadMessages(group.conversation_id), 4000);
  $('#gm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const body = f.body.value.trim();
    if (!body) return;
    f.body.value = '';
    try {
      await api.post(`/conversations/${group.conversation_id}/messages`, { body });
      await loadMessages(group.conversation_id);
      $('#gm-list').scrollTop = $('#gm-list').scrollHeight;
    } catch (err) {
      f.body.value = body;
      handleError(err);
    }
  });
}

render().catch((e) => {
  $('#content').innerHTML = emptyState('users', 'Group not found', e.message);
});
