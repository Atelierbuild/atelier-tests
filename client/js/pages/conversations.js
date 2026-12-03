import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser, refreshCounts } from '../layout.js';
import { $, $$, esc, params, avatar, timeAgo, clockTime, parseDate, toast, handleError, openModal, openMenu, emptyState, attachMic } from '../ui.js';

await mountShell({ active: 'conversations', rail: true, crumbs: '<span class="current">Conversations</span>' });

const content = $('#content');
content.classList.add('chat-page');
let convs = [];
let activeId = null;
let messages = [];
let filter = '';
let pollTimer = null;

content.innerHTML = `
  <aside class="chat-list">
    <div class="chat-list-head">
      <div class="row between"><h1>Conversations</h1><button class="icon-btn bordered" id="new-chat" aria-label="New conversation">${icon('edit', 'icon-sm')}</button></div>
      <label class="chat-search">${icon('search', 'icon-sm')}<input id="chat-q" placeholder="Search chats" aria-label="Search chats"></label>
    </div>
    <div class="chat-items" id="chat-items"></div>
  </aside>
  <section class="chat-main" id="chat-main"></section>
  <aside class="chat-side" id="chat-side"></aside>`;

const convAvatar = (c, size = '') => {
  if (c.is_group) {
    const colors = ['#6366f1', '#ec4899', '#10b981', '#f59e0b'];
    const col = colors[c.id % colors.length];
    return `<span class="group-avatar" style="background:${col}${size === 'sm' ? ';width:34px;height:34px;border-radius:11px;font-size:13px' : ''}">${esc(c.title.replace(/^Team\s+/i, '').slice(0, 1).toUpperCase())}</span>`;
  }
  return avatar(c.other, size || 'lg');
};

function renderList() {
  const list = convs.filter((c) => !filter || c.title.toLowerCase().includes(filter) || (c.last && c.last.body.toLowerCase().includes(filter)));
  $('#chat-items').innerHTML = list.length
    ? list
        .map(
          (c) => `<button class="chat-item${c.id === activeId ? ' active' : ''}${c.unread ? ' unread' : ''}" data-conv="${c.id}">
            ${convAvatar(c)}
            <div class="grow"><div class="row between gap-8"><strong class="truncate">${esc(c.title)}</strong><span class="tiny faint">${c.last ? timeAgo(c.last.created_at) : ''}</span></div>
              <div class="row between gap-8"><span class="preview truncate">${c.last ? esc((c.is_group && c.last.user_id !== currentUser.id ? c.last.author.split(' ')[0] + ': ' : c.last.user_id === currentUser.id ? 'You: ' : '') + c.last.body) : 'Say hello 👋'}</span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</div></div>
          </button>`
        )
        .join('')
    : `<p class="muted small" style="padding:16px">${filter ? 'No chats match.' : 'No conversations yet.'}</p>`;
}

async function loadList() {
  ({ conversations: convs } = await api.get('/conversations'));
  renderList();
}

function dayLabel(d) {
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function renderMessages(scroll = true) {
  const c = convs.find((x) => x.id === activeId);
  const box = $('#chat-msgs');
  if (!box) return;
  let html = '';
  let lastDay = '';
  messages.forEach((m, i) => {
    const d = parseDate(m.created_at);
    const day = dayLabel(d);
    if (day !== lastDay) {
      html += `<div class="day-sep">${day} · ${clockTime(m.created_at)}</div>`;
      lastDay = day;
    }
    const mine = m.user_id === currentUser.id;
    const next = messages[i + 1];
    const showAv = !mine && (!next || next.user_id !== m.user_id);
    const prev = messages[i - 1];
    const showName = c.is_group && !mine && (!prev || prev.user_id !== m.user_id);
    html += `<div class="msg${mine ? ' me' : ''}">${mine ? '' : showAv ? avatar(m, 'sm') : '<span class="spacer"></span>'}
      <div>${showName ? `<div class="who">${esc(m.name)}</div>` : ''}<div class="bubble">${esc(m.body)}</div></div><span class="time">${clockTime(m.created_at)}</span></div>`;
  });
  box.innerHTML = html || `<div class="chat-empty">${emptyState('chat', 'No messages yet', 'Start the conversation below.')}</div>`;
  if (scroll) box.scrollTop = box.scrollHeight;
}

async function openConv(id) {
  activeId = id;
  content.classList.add('has-active');
  history.replaceState(null, '', `?c=${id}`);
  const main = $('#chat-main');
  main.innerHTML = '<div class="chat-empty"><div class="skeleton" style="width:60%;height:120px"></div></div>';
  try {
    const r = await api.get(`/conversations/${id}/messages`);
    messages = r.messages;
    const c = r.conversation;
    const idx = convs.findIndex((x) => x.id === id);
    if (idx >= 0) convs[idx] = { ...convs[idx], ...c, unread: 0 };
    renderList();
    refreshCounts();
    main.innerHTML = `
      <header class="chat-head">
        <button class="icon-btn mobile-back" id="back-list" aria-label="Back to chats" style="${innerWidth <= 760 ? '' : 'display:none'}">${icon('chevronLeft')}</button>
        ${convAvatar(c, 'sm')}
        <div class="grow"><strong>${esc(c.title)}</strong><div class="tiny">${c.is_group ? `${c.people.length} members` : c.other ? '@' + esc(c.other.handle) : ''}</div></div>
        <button class="icon-btn" data-soon="Voice calls" aria-label="Voice call">${icon('phone', 'icon-sm')}</button>
        <button class="icon-btn" data-soon="Video calls" aria-label="Video call">${icon('video', 'icon-sm')}</button>
      </header>
      <div class="chat-msgs" id="chat-msgs" aria-live="polite"></div>
      <div class="chat-compose"><form id="send-form">
        <textarea rows="1" name="body" placeholder="Enter your message" aria-label="Message"></textarea>
        <button type="button" class="icon-btn" id="mic" aria-label="Dictate">${icon('mic', 'icon-sm')}</button>
        <button type="button" class="icon-btn" id="emoji" aria-label="Emoji">${icon('smile', 'icon-sm')}</button>
        <button class="btn btn-dark btn-sm" style="height:34px" aria-label="Send">${icon('send', 'icon-sm')}</button>
      </form></div>`;
    renderMessages();
    renderSide(c);
    bindComposer();
    $$('[data-soon]').forEach((b) => b.addEventListener('click', () => toast(`${b.dataset.soon} are coming soon`)));
    $('#back-list').addEventListener('click', () => {
      content.classList.remove('has-active');
      activeId = null;
    });
  } catch (e) {
    handleError(e);
  }
}

function renderSide(c) {
  const side = $('#chat-side');
  if (c.is_group) {
    side.innerHTML = `${convAvatar(c)}<strong class="mt-8">${esc(c.title)}</strong><span class="tiny muted">${c.people.length} members</span>
      ${c.project_id ? `<a class="btn btn-dark btn-sm mt-16 btn-block" href="/project.html?id=${c.project_id}">Open project</a>` : ''}
      <div class="stack mt-16" style="width:100%;text-align:left">${c.people.map((p) => `<a class="menu-item" href="/profile.html?u=${esc(p.handle)}">${avatar(p, 'xs')}${esc(p.name)}</a>`).join('')}</div>`;
  } else if (c.other) {
    side.innerHTML = `${avatar(c.other, 'xl')}<strong class="mt-16" style="font-size:16px">${esc(c.other.name)}</strong><span class="tiny muted">${esc(c.other.title || '')}</span>
      <a class="btn btn-dark btn-sm mt-16 btn-block" href="/profile.html?u=${esc(c.other.handle)}">View profile</a>
      <div class="stack mt-16" style="width:100%">
        <button class="menu-item" id="search-chat">${icon('search', 'icon-sm')} Search chat</button>
        <a class="menu-item" href="/gallery.html?tab=creators">${icon('image', 'icon-sm')} Shared projects</a>
      </div>`;
    $('#search-chat').addEventListener('click', () =>
      openModal({
        title: 'Search this chat',
        body: '<input class="input" name="q" placeholder="Word or phrase">',
        confirm: 'Search',
        onConfirm: (_el, form) => {
          const q = form.q.value.trim().toLowerCase();
          const hits = messages.filter((m) => m.body.toLowerCase().includes(q));
          toast(hits.length ? `${hits.length} message${hits.length === 1 ? '' : 's'} found` : 'No matches');
          $$('.bubble').forEach((b) => (b.style.outline = q && b.textContent.toLowerCase().includes(q) ? '2px solid var(--pink)' : ''));
        },
      })
    );
  }
}

function bindComposer() {
  const form = $('#send-form');
  const ta = form.body;
  const grow = () => {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 140) + 'px';
  };
  ta.addEventListener('input', grow);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  attachMic($('#mic'), ta);
  $('#emoji').addEventListener('click', (e) => {
    const menu = openMenu(e.currentTarget, `<div class="emoji-panel">${'😀 😂 😍 🥹 😎 🤔 🙌 👏 🔥 ✨ 🎬 🎨 🎧 📸 ✅ 👀 💡 🚀 ❤️ 🙏 👍 👋 🎉 💯'.split(' ').map((em) => `<button type="button">${em}</button>`).join('')}</div>`, { align: 'right' });
    menu.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      ta.value += b.textContent;
      ta.focus();
    });
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    ta.value = '';
    grow();
    const temp = { id: -Date.now(), user_id: currentUser.id, name: currentUser.name, body, created_at: new Date().toISOString(), avatar_color: currentUser.avatar_color, avatar_url: currentUser.avatar_url };
    messages.push(temp);
    renderMessages();
    try {
      const { message } = await api.post(`/conversations/${activeId}/messages`, { body });
      messages[messages.indexOf(temp)] = message;
      const c = convs.find((x) => x.id === activeId);
      if (c) c.last = { ...message, author: currentUser.name };
      convs.sort((a, b) => (b.id === activeId) - (a.id === activeId));
      renderList();
    } catch (err) {
      messages = messages.filter((m) => m !== temp);
      renderMessages();
      ta.value = body;
      handleError(err);
    }
  });
  ta.focus();
}

async function poll() {
  if (document.visibilityState !== 'visible') return;
  try {
    if (activeId) {
      const lastId = Math.max(0, ...messages.filter((m) => m.id > 0).map((m) => m.id));
      const r = await api.get(`/conversations/${activeId}/messages?after=${lastId}`);
      if (r.messages.length) {
        const box = $('#chat-msgs');
        const atBottom = box && box.scrollHeight - box.scrollTop - box.clientHeight < 80;
        const known = new Set(messages.map((m) => m.id));
        messages.push(...r.messages.filter((m) => !known.has(m.id)));
        renderMessages(atBottom);
      }
    }
    const { conversations } = await api.get('/conversations');
    convs = conversations.map((c) => (c.id === activeId ? { ...c, unread: 0 } : c));
    renderList();
  } catch {
    /* polling is best effort */
  }
}

function newChat(prefill = '') {
  openModal({
    title: 'New conversation',
    subtitle: 'Message any creator by their @handle or email.',
    confirm: 'Start chat',
    body: `<input class="input" name="handle" placeholder="@helena or helena@atelier.app" value="${esc(prefill)}">`,
    onConfirm: async (_el, form) => {
      const { id } = await api.post('/conversations', { handle: form.handle.value.trim() });
      await loadList();
      openConv(id);
    },
  });
}

$('#chat-items').addEventListener('click', (e) => {
  const b = e.target.closest('[data-conv]');
  if (b) openConv(+b.dataset.conv);
});
$('#chat-q').addEventListener('input', (e) => {
  filter = e.target.value.trim().toLowerCase();
  renderList();
});
$('#new-chat').addEventListener('click', () => newChat());

try {
  await loadList();
  const q = params();
  if (q.to) {
    const { id } = await api.post('/conversations', { handle: q.to });
    await loadList();
    await openConv(id);
  } else if (q.c && convs.some((c) => c.id === +q.c)) await openConv(+q.c);
  else if (convs.length && innerWidth > 760) await openConv(convs[0].id);
  else $('#chat-main').innerHTML = `<div class="chat-empty">${emptyState('chat', 'Pick a conversation', 'Or start a new one with the pencil button.')}</div>`;
  if (q.new) newChat();
} catch (e) {
  handleError(e);
}
pollTimer = setInterval(poll, 4000);
