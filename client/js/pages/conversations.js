// Messages: Instagram-style direct messages (list · thread · optional details panel).
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser, refreshCounts } from '../layout.js';
import { $, $$, esc, params, avatar, timeAgo, clockTime, parseDate, toast, handleError, openModal, openMenu, emptyState, attachMic } from '../ui.js';

await mountShell({ active: 'conversations', rail: true, crumbs: '<span class="current">Messages</span>' });

const content = $('#content');
content.classList.add('chat-page');
let convs = [];
let activeId = null;
let messages = [];
let filter = '';
let tab = 'primary';
let replyTo = null;
let infoOpen = false;

const NOTE_KEY = 'atelier.note';
const LIKES_KEY = 'atelier.likes';
const likes = new Set(JSON.parse(localStorage.getItem(LIKES_KEY) || '[]'));
const saveLikes = () => localStorage.setItem(LIKES_KEY, JSON.stringify([...likes]));

content.innerHTML = `
  <div class="dm">
    <aside class="dm-list">
      <div class="dm-list-head">
        <div><h1 class="dm-title">Messages</h1><span class="dm-title-sub">People and team chats</span></div>
        <button class="btn btn-dark btn-sm" id="new-chat" aria-label="New message" title="New message">${icon('edit', 'icon-sm')} New</button>
      </div>
      <div class="dm-tabs" role="tablist">
        <button class="dm-tab active" data-tab="primary" role="tab">Primary</button>
        <button class="dm-tab" data-tab="teams" role="tab">Teams</button>
        <button class="dm-tab" data-tab="unread" role="tab">Unread</button>
      </div>
      <label class="dm-search">${icon('search', 'icon-sm')}<input id="chat-q" placeholder="Search" aria-label="Search messages"></label>
      <div class="dm-note">
        <button class="dm-note-btn" id="note-btn" aria-label="Edit your note">
          <span class="dm-note-bubble" id="note-bubble"></span>
          ${avatar(currentUser, 'note')}
        </button>
        <span class="dm-note-label">Your note</span>
      </div>
      <div class="dm-items" id="chat-items"></div>
    </aside>
    <section class="dm-main" id="chat-main"></section>
    <aside class="dm-info" id="chat-side" hidden></aside>
  </div>`;

const COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b'];
const convAvatar = (c, size = 'lg') => {
  if (c.is_group) {
    return `<span class="avatar avatar-${size}" style="--av:${COLORS[c.id % COLORS.length]}">${esc(c.title.replace(/^Team\s+/i, '').slice(0, 1).toUpperCase())}</span>`;
  }
  return avatar(c.other, size);
};

function renderNote() {
  const note = localStorage.getItem(NOTE_KEY);
  const b = $('#note-bubble');
  b.textContent = note || 'Share a thought…';
  b.classList.toggle('is-empty', !note);
}

function shortAgo(s) {
  return timeAgo(s).replace(/ ago$/, '').replace(/ minutes?/, 'm').replace(/ hours?/, 'h').replace(/ days?/, 'd').replace(/ weeks?/, 'w').replace('just now', 'now');
}

function renderList() {
  let list = convs;
  if (tab === 'teams') list = list.filter((c) => c.is_group);
  if (tab === 'unread') list = list.filter((c) => c.unread);
  if (filter) list = list.filter((c) => c.title.toLowerCase().includes(filter) || (c.last && c.last.body.toLowerCase().includes(filter)));
  $('#chat-items').innerHTML = list.length
    ? list
        .map((c) => {
          const who = c.last ? (c.last.user_id === currentUser.id ? 'You: ' : c.is_group ? c.last.author.split(' ')[0] + ': ' : '') : '';
          const preview = c.last ? `${esc(who + c.last.body)}` : 'Say hello 👋';
          return `<button class="dm-item${c.id === activeId ? ' active' : ''}${c.unread ? ' unread' : ''}" data-conv="${c.id}">
            ${convAvatar(c)}
            <span class="dm-item-text"><strong class="truncate">${esc(c.title)}</strong>
              <span class="dm-item-sub"><span class="truncate">${preview}</span>${c.last ? `<span class="dot-sep">·</span><span class="nowrap">${shortAgo(c.last.created_at)}</span>` : ''}</span></span>
            ${c.unread ? '<span class="dm-unread" aria-label="Unread"></span>' : ''}
          </button>`;
        })
        .join('')
    : filter
      ? `<p class="dm-none">No chats match “${esc(filter)}”.</p>`
      : tab === 'unread'
        ? `<p class="dm-none">You’re all caught up.</p>`
        : `<div class="dm-start">
            <span class="dm-start-icon">${icon(tab === 'teams' ? 'users' : 'chat')}</span>
            <strong>${tab === 'teams' ? 'No team chats yet' : 'No conversations yet'}</strong>
            <span>${tab === 'teams' ? 'Every project gets a team chat once people join it.' : 'Message a collaborator, or someone you found in the Gallery.'}</span>
          </div>`;
}

async function loadList() {
  ({ conversations: convs } = await api.get('/conversations'));
  renderList();
}

// Time stamp shown between bubbles: new day, or a gap of 20+ minutes.
function stampLabel(d) {
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const t = clockTime(d.toISOString());
  if (d.toDateString() === now.toDateString()) return t;
  if (d.toDateString() === y.toDateString()) return `Yesterday ${t}`;
  if (now - d < 6 * 864e5) return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${t}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, ${t}`;
}

function threadIntro(c) {
  if (c.is_group) {
    return `<div class="dm-intro">${convAvatar(c, 'xl')}<strong>${esc(c.title)}</strong><span>${c.people.length} members · Atelier team chat</span>
      ${c.project_id ? `<a class="dm-pill" href="/project.html?id=${c.project_id}">Open project</a>` : ''}</div>`;
  }
  if (!c.other) return '';
  return `<div class="dm-intro">${avatar(c.other, 'xl')}<strong>${esc(c.other.name)}</strong><span>@${esc(c.other.handle)} · Atelier</span>
    ${c.other.title ? `<span>${esc(c.other.title)}</span>` : ''}
    <a class="dm-pill" href="/profile.html?u=${esc(c.other.handle)}">View profile</a></div>`;
}

function renderMessages(scroll = true) {
  const c = convs.find((x) => x.id === activeId);
  const box = $('#chat-msgs');
  if (!box || !c) return;
  let html = threadIntro(c);
  let prevTime = 0;
  messages.forEach((m, i) => {
    const d = parseDate(m.created_at);
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const stamp = !prev || d - prevTime > 20 * 60e3 || d.toDateString() !== new Date(prevTime).toDateString();
    if (stamp) html += `<div class="dm-stamp">${stampLabel(d)}</div>`;
    prevTime = +d;
    const nextD = next && parseDate(next.created_at);
    const nextBreak = !next || nextD - d > 20 * 60e3;
    const mine = m.user_id === currentUser.id;
    const first = stamp || !prev || prev.user_id !== m.user_id;
    const last = nextBreak || next.user_id !== m.user_id;
    const liked = likes.has(m.id);
    const showName = c.is_group && !mine && first;
    html += `<div class="dm-row${mine ? ' me' : ''}${first ? ' first' : ''}${last ? ' last' : ''}${liked ? ' liked' : ''}" data-msg="${m.id}">
      ${mine ? '' : `<span class="dm-av">${last ? avatar(m, 'sm') : ''}</span>`}
      <div class="dm-col">${showName ? `<span class="dm-name">${esc(m.name.split(' ')[0])}</span>` : ''}
        <div class="dm-bubble" title="${clockTime(m.created_at)}">${esc(m.body)}</div>
        ${liked ? '<span class="dm-heart" aria-label="Liked">❤️</span>' : ''}
      </div>
      <div class="dm-actions">
        <button data-act="more" aria-label="More">${icon('moreV', 'icon-sm')}</button>
        <button data-act="reply" aria-label="Reply">${icon('reply', 'icon-sm')}</button>
        <button data-act="react" aria-label="Like">${icon('smile', 'icon-sm')}</button>
      </div>
    </div>`;
  });
  if (!messages.length) html += `<p class="dm-none">No messages yet. Say hello 👋</p>`;
  box.innerHTML = html;
  if (scroll) box.scrollTop = box.scrollHeight;
}

function toggleLike(id) {
  if (likes.has(id)) likes.delete(id);
  else likes.add(id);
  saveLikes();
  renderMessages(false);
}

async function openConv(id) {
  activeId = id;
  replyTo = null;
  content.classList.add('has-active');
  history.replaceState(null, '', `?c=${id}`);
  const main = $('#chat-main');
  main.innerHTML = '<div class="dm-empty"><div class="skeleton" style="width:60%;height:120px"></div></div>';
  try {
    const r = await api.get(`/conversations/${id}/messages`);
    messages = r.messages;
    const c = r.conversation;
    const idx = convs.findIndex((x) => x.id === id);
    if (idx >= 0) convs[idx] = { ...convs[idx], ...c, unread: 0 };
    const cc = convs[idx] || c;
    renderList();
    refreshCounts();
    const sub = c.is_group ? `${c.people.length} members` : c.other ? esc(c.other.handle) : '';
    const link = c.is_group ? (c.project_id ? `/project.html?id=${c.project_id}` : '#') : c.other ? `/profile.html?u=${esc(c.other.handle)}` : '#';
    main.innerHTML = `
      <header class="dm-head">
        <button class="dm-icon mobile-back" id="back-list" aria-label="Back to messages">${icon('chevronLeft')}</button>
        <a class="dm-head-who" href="${link}">${convAvatar(cc, 'md')}<span><strong>${esc(c.title)}</strong><span class="dm-head-sub">${sub}</span></span></a>
        <div class="dm-head-actions">
          <button class="dm-icon" data-soon="Voice calls" aria-label="Voice call">${icon('phone')}</button>
          <button class="dm-icon" data-soon="Video calls" aria-label="Video call">${icon('video')}</button>
          <button class="dm-icon${infoOpen ? ' on' : ''}" id="info-btn" aria-label="Conversation details" aria-pressed="${infoOpen}">${icon('info')}</button>
        </div>
      </header>
      <div class="dm-msgs" id="chat-msgs" aria-live="polite"></div>
      <div class="dm-compose">
        <div class="dm-reply" id="reply-bar" hidden></div>
        <form id="send-form" class="dm-form">
          <button type="button" class="dm-icon" id="emoji" aria-label="Emoji">${icon('smile')}</button>
          <textarea rows="1" name="body" placeholder="Message..." aria-label="Message"></textarea>
          <span class="dm-tools">
            <button type="button" class="dm-icon" id="mic" aria-label="Voice message">${icon('mic')}</button>
            <button type="button" class="dm-icon" id="photo" aria-label="Send photo">${icon('image')}</button>
            <button type="button" class="dm-icon" id="sticker" aria-label="Stickers">${icon('sticker')}</button>
          </span>
          <button class="dm-send" id="send" hidden>Send</button>
        </form>
      </div>`;
    renderMessages();
    renderSide(c);
    bindComposer();
    $$('[data-soon]').forEach((b) => b.addEventListener('click', () => toast(`${b.dataset.soon} are coming soon`)));
    $('#photo').addEventListener('click', () => toast('Photo sharing is coming soon'));
    $('#info-btn').addEventListener('click', () => setInfo(!infoOpen));
    $('#back-list').addEventListener('click', () => {
      content.classList.remove('has-active');
      activeId = null;
      renderList();
    });
  } catch (e) {
    handleError(e);
  }
}

function setInfo(open) {
  infoOpen = open;
  $('#chat-side').hidden = !infoOpen;
  content.classList.toggle('info-open', infoOpen);
  $('#info-btn').classList.toggle('on', infoOpen);
  $('#info-btn').setAttribute('aria-pressed', infoOpen);
}

function renderSide(c) {
  const side = $('#chat-side');
  side.hidden = !infoOpen;
  content.classList.toggle('info-open', infoOpen);
  const people = c.is_group ? c.people : c.other ? [c.other] : [];
  side.innerHTML = `
    <h2>Details<button class="dm-icon" id="info-close" aria-label="Close details">${icon('x', 'icon-sm')}</button></h2>
    <div class="dm-info-sec">
      <label class="dm-switch"><span>Mute messages</span><input type="checkbox" id="mute"><span class="dm-switch-ui"></span></label>
    </div>
    <div class="dm-info-sec">
      <h3>${c.is_group ? 'Members' : 'Member'}</h3>
      ${people.map((p) => `<a class="dm-person" href="/profile.html?u=${esc(p.handle)}">${avatar(p, 'md')}<span><strong>${esc(p.name)}</strong><span class="dm-head-sub">${esc(p.handle)}${p.title ? ' · ' + esc(p.title) : ''}</span></span></a>`).join('')}
    </div>
    <div class="dm-info-sec dm-info-links">
      <button id="search-chat">${icon('search', 'icon-sm')} Search in conversation</button>
      ${c.project_id ? `<a href="/project.html?id=${c.project_id}">${icon('folder', 'icon-sm')} Open project</a>` : `<a href="/gallery.html?tab=creators">${icon('image', 'icon-sm')} Shared projects</a>`}
    </div>`;
  $('#info-close').addEventListener('click', () => setInfo(false));
  const mk = `atelier.mute.${c.id}`;
  $('#mute').checked = localStorage.getItem(mk) === '1';
  $('#mute').addEventListener('change', (e) => {
    localStorage.setItem(mk, e.target.checked ? '1' : '0');
    toast(e.target.checked ? 'Conversation muted' : 'Conversation unmuted');
  });
  $('#search-chat').addEventListener('click', () =>
    openModal({
      title: 'Search this chat',
      body: '<input class="input" name="q" placeholder="Word or phrase">',
      confirm: 'Search',
      onConfirm: (_el, form) => {
        const q = form.q.value.trim().toLowerCase();
        let firstHit = null;
        $$('.dm-bubble').forEach((b) => {
          const hit = q && b.textContent.toLowerCase().includes(q);
          b.classList.toggle('hit', !!hit);
          if (hit && !firstHit) firstHit = b;
        });
        if (firstHit) firstHit.scrollIntoView({ block: 'center', behavior: 'smooth' });
        toast(firstHit ? `${$$('.dm-bubble.hit').length} found` : 'No matches');
      },
    })
  );
}

function setReply(m) {
  replyTo = m;
  const bar = $('#reply-bar');
  if (!m) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.innerHTML = `<span><strong>Replying to ${m.user_id === currentUser.id ? 'yourself' : esc(m.name.split(' ')[0])}</strong><span class="truncate">${esc(m.body)}</span></span>
    <button class="dm-icon" id="reply-x" aria-label="Cancel reply">${icon('x', 'icon-sm')}</button>`;
  $('#reply-x').addEventListener('click', () => setReply(null));
  $('#send-form').body.focus();
}

function bindComposer() {
  const form = $('#send-form');
  const ta = form.body;
  const sync = () => {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    const has = !!ta.value.trim();
    $('#send').hidden = !has;
    form.querySelector('.dm-tools').hidden = has;
  };
  ta.addEventListener('input', sync);
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.requestSubmit();
    }
    if (e.key === 'Escape' && replyTo) setReply(null);
  });
  attachMic($('#mic'), ta);
  const emojiMenu = (btn, set) => {
    const menu = openMenu(btn, `<div class="emoji-panel">${set.split(' ').map((em) => `<button type="button">${em}</button>`).join('')}</div>`, { align: btn.id === 'emoji' ? 'left' : 'right' });
    menu.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      ta.value += b.textContent;
      sync();
      ta.focus();
    });
  };
  $('#emoji').addEventListener('click', (e) => emojiMenu(e.currentTarget, '😀 😂 😍 🥹 😎 🤔 🙌 👏 🔥 ✨ 💯 👀 ❤️ 🙏 👍 👋 🎉 😭 🥲 😅 🤝 💪 😴 🫡'));
  $('#sticker').addEventListener('click', (e) => emojiMenu(e.currentTarget, '🎬 🎨 🎧 📸 🎞️ 🎭 🖌️ 🎹 🎤 🎥 📝 💡 🚀 ✅ 📌 🗂️ 🧠 ⏰ 🌙 ☕ 🍿 🏆 🌟 🫶'));

  $('#chat-msgs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    const row = e.target.closest('[data-msg]');
    if (!b || !row) return;
    const m = messages.find((x) => x.id === +row.dataset.msg);
    if (!m) return;
    if (b.dataset.act === 'react') toggleLike(m.id);
    if (b.dataset.act === 'reply') setReply(m);
    if (b.dataset.act === 'more') {
      const menu = openMenu(b, `<button class="menu-item" data-m="copy">${icon('copy', 'icon-sm')} Copy</button><button class="menu-item" data-m="reply">${icon('reply', 'icon-sm')} Reply</button>`, { align: row.classList.contains('me') ? 'right' : 'left' });
      menu.addEventListener('click', async (ev) => {
        const it = ev.target.closest('[data-m]');
        if (!it) return;
        if (it.dataset.m === 'copy') {
          await navigator.clipboard?.writeText(m.body).catch(() => {});
          toast('Copied');
        } else setReply(m);
      });
    }
  });
  // Double-click a bubble to like it, like a double-tap.
  $('#chat-msgs').addEventListener('dblclick', (e) => {
    const row = e.target.closest('[data-msg]');
    if (row && e.target.closest('.dm-bubble')) toggleLike(+row.dataset.msg);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let body = ta.value.trim();
    if (!body) return;
    if (replyTo) body = `↪ ${replyTo.name.split(' ')[0]}: “${replyTo.body.slice(0, 60)}${replyTo.body.length > 60 ? '…' : ''}”\n${body}`;
    ta.value = '';
    setReply(null);
    sync();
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
      renderMessages();
    } catch (err) {
      messages = messages.filter((m) => m !== temp);
      renderMessages();
      ta.value = body;
      sync();
      handleError(err);
    }
  });
  sync();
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
    title: 'New message',
    subtitle: 'Message any creator by their @handle or email.',
    confirm: 'Chat',
    body: `<input class="input" name="handle" placeholder="@helena or helena@atelier.app" value="${esc(prefill)}">`,
    onConfirm: async (_el, form) => {
      const { id } = await api.post('/conversations', { handle: form.handle.value.trim() });
      await loadList();
      openConv(id);
    },
  });
}

function emptyMain() {
  $('#chat-main').innerHTML = `<div class="dm-empty">
    <span class="dm-empty-ring">${icon('chat')}</span>
    <strong>Your messages</strong><span>Send a message to a collaborator or your team.</span>
    <button class="dm-blue" id="empty-new">Send message</button></div>`;
  $('#empty-new').addEventListener('click', () => newChat());
}

$('#chat-items').addEventListener('click', (e) => {
  const b = e.target.closest('[data-conv]');
  if (b) openConv(+b.dataset.conv);
});
$('#chat-q').addEventListener('input', (e) => {
  filter = e.target.value.trim().toLowerCase();
  renderList();
});
$$('.dm-tab').forEach((t) =>
  t.addEventListener('click', () => {
    tab = t.dataset.tab;
    $$('.dm-tab').forEach((x) => x.classList.toggle('active', x === t));
    renderList();
  })
);
$('#new-chat').addEventListener('click', () => newChat());
$('#note-btn').addEventListener('click', () =>
  openModal({
    title: 'Your note',
    subtitle: 'A short thought your collaborators see above your messages.',
    confirm: 'Share',
    body: `<input class="input" name="note" maxlength="60" placeholder="What’s on your mind?" value="${esc(localStorage.getItem(NOTE_KEY) || '')}">`,
    onConfirm: (_el, form) => {
      const v = form.note.value.trim();
      if (v) localStorage.setItem(NOTE_KEY, v);
      else localStorage.removeItem(NOTE_KEY);
      renderNote();
    },
  })
);
renderNote();

try {
  await loadList();
  const q = params();
  if (q.to) {
    const { id } = await api.post('/conversations', { handle: q.to });
    await loadList();
    await openConv(id);
  } else if (q.c && convs.some((c) => c.id === +q.c)) await openConv(+q.c);
  else if (convs.length && innerWidth > 760) await openConv(convs[0].id);
  else emptyMain();
  if (q.new) newChat();
} catch (e) {
  handleError(e);
}
// Only poll while the tab is visible: hidden tabs cost the server nothing.
setInterval(() => !document.hidden && poll(), 4000);
