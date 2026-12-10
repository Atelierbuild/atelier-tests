// Messages: Instagram-style direct messages (list · thread · optional details panel).
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser, refreshCounts } from '../layout.js';
import { $, $$, esc, params, avatar, timeAgo, clockTime, parseDate, toast, handleError, openModal, openMenu, emptyState } from '../ui.js';
import { openEmojiPicker, isJumbo } from '../emoji-picker.js';
import { canRecord, startRecording, fmtTime, voiceBubble, toggleVoice, seekVoice, cycleRate } from '../voice.js';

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

const metaOf = (m) => {
  try {
    return typeof m.meta === 'string' ? JSON.parse(m.meta || '{}') : m.meta || {};
  } catch {
    return {};
  }
};
// What a message looks like: text, a big emoji, a photo (with optional caption) or a voice note.
function bubble(m) {
  const t = clockTime(m.created_at);
  const meta = metaOf(m);
  if (m.kind === 'image') {
    const ratio = meta.w && meta.h ? `${meta.w} / ${meta.h}` : '4 / 3';
    return `<div class="dm-media${m.body ? ' has-caption' : ''}${m.pending ? ' pending' : ''}" title="${t}">
      <button type="button" class="dm-photo" data-photo="${esc(m.media_url)}" style="aspect-ratio:${ratio}" aria-label="Open photo"><img src="${esc(m.media_url)}" alt="Photo" loading="lazy"></button>
      ${m.body ? `<div class="dm-bubble dm-caption">${esc(m.body)}</div>` : ''}</div>`;
  }
  if (m.kind === 'voice') {
    return `<div class="dm-bubble dm-voice${m.pending ? ' pending' : ''}" title="${t}">${voiceBubble({ url: esc(m.media_url), duration: meta.duration, peaks: meta.peaks })}</div>`;
  }
  if (isJumbo(m.body)) return `<div class="dm-jumbo" title="${t}">${esc(m.body)}</div>`;
  return `<div class="dm-bubble" title="${t}">${esc(m.body)}</div>`;
}
const summaryOf = (m) => (m.kind === 'image' ? (m.body ? `📷 ${m.body}` : '📷 Photo') : m.kind === 'voice' ? '🎤 Voice message' : m.body);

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
        ${bubble(m)}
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
            <button type="button" class="dm-icon" id="sticker" aria-label="Send a big emoji">${icon('sticker')}</button>
          </span>
          <button class="dm-send" id="send" hidden>Send</button>
          <input type="file" id="photo-input" accept="image/*" multiple hidden>
        </form>
        <div class="dm-rec" id="rec" hidden></div>
        <div class="dm-drop" id="drop" hidden>${icon('image')} Drop photos to send</div>
      </div>`;
    renderMessages();
    renderSide(c);
    bindComposer();
    $$('[data-soon]').forEach((b) => b.addEventListener('click', () => toast(`${b.dataset.soon} are coming soon`)));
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

// ---------- Sending ----------
// Sends a text, photo or voice message. Shows it straight away, then swaps in the saved one.
async function sendMessage({ body = '', kind = 'text', media_url = '', meta = null, preview = '', upload = null }) {
  const convId = activeId;
  if (replyTo && kind === 'text') {
    const rb = summaryOf(replyTo);
    body = `↪ ${replyTo.name.split(' ')[0]}: “${rb.slice(0, 60)}${rb.length > 60 ? '…' : ''}”\n${body}`;
  }
  if (kind === 'text') setReply(null);
  const temp = {
    id: -Date.now() - Math.random(),
    user_id: currentUser.id,
    name: currentUser.name,
    body,
    kind,
    media_url: preview || media_url,
    meta: meta || {},
    pending: true,
    created_at: new Date().toISOString(),
    avatar_color: currentUser.avatar_color,
    avatar_url: currentUser.avatar_url,
  };
  messages.push(temp);
  renderMessages();
  try {
    if (upload) media_url = (await upload()).url;
    const { message } = await api.post(`/conversations/${convId}/messages`, { body, kind, media_url, meta });
    // Polling may already have brought this message in; keep a single copy.
    if (activeId === convId) messages = messages.filter((x) => x.id !== message.id).map((x) => (x === temp ? message : x));
    const c = convs.find((x) => x.id === convId);
    if (c) c.last = { ...message, body: summaryOf(message), author: currentUser.name };
    convs.sort((a, b) => (b.id === convId) - (a.id === convId));
    renderList();
    renderMessages();
    return message;
  } catch (err) {
    messages = messages.filter((m) => m !== temp);
    renderMessages();
    handleError(err);
    throw err;
  } finally {
    if (preview) setTimeout(() => URL.revokeObjectURL(preview), 30000);
  }
}

// Big phone photos are resized (max 2000px) so they send quickly; GIFs are sent as they are.
async function preparePhoto(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return { file, w: 0, h: 0 };
  const { width: w, height: h } = bmp;
  const scale = Math.min(1, 2000 / Math.max(w, h));
  if (file.type === 'image/gif' || (scale === 1 && file.size < 1.5e6)) return { file, w, h };
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * scale);
  cv.height = Math.round(h * scale);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.86));
  return { file: new File([blob], 'photo.jpg', { type: 'image/jpeg' }), w: cv.width, h: cv.height };
}

async function sendPhotos(files) {
  files = files.filter((f) => f.type.startsWith('image/')).slice(0, 10);
  if (!files.length) return;
  const ta = $('#send-form textarea');
  // Text in the box goes with the first photo as its caption.
  let caption = ta?.value.trim() || '';
  if (ta && caption) {
    ta.value = '';
    ta.dispatchEvent(new Event('input'));
  }
  for (const f of files) {
    if (f.size > 25e6) {
      toast('That photo is too large (25 MB max).', 'error');
      continue;
    }
    const { file, w, h } = await preparePhoto(f);
    const body = caption;
    caption = '';
    await sendMessage({ body, kind: 'image', meta: { w, h }, preview: URL.createObjectURL(file), upload: () => api.upload(file) }).catch(() => {});
  }
}

// ---------- Recording a voice message ----------
async function recordVoice() {
  if (!canRecord()) return toast('This browser can’t record audio. Try Chrome or Safari.', 'error');
  let rec;
  try {
    rec = await startRecording();
  } catch (e) {
    return toast(e?.name === 'NotAllowedError' ? 'Allow microphone access to send voice messages.' : 'Couldn’t start the microphone.', 'error');
  }
  const box = $('#rec');
  const form = $('#send-form');
  form.hidden = true;
  box.hidden = false;
  box.innerHTML = `<button type="button" class="dm-icon" data-rec="cancel" aria-label="Delete recording">${icon('trash')}</button>
    <span class="rec-dot" aria-hidden="true"></span><span class="rec-time" aria-live="off">0:00</span>
    <span class="rec-wave" aria-hidden="true">${'<i></i>'.repeat(36)}</span>
    <button type="button" class="dm-rec-send" data-rec="send" aria-label="Send voice message">${icon('send')}</button>`;
  const bars = [...box.querySelectorAll('.rec-wave i')];
  const levels = Array(bars.length).fill(0.08);
  const LIMIT = 180;
  let raf;
  let last = 0;
  const loop = (t) => {
    if (t - last > 70) {
      last = t;
      levels.shift();
      levels.push(Math.max(0.08, rec.level()));
      bars.forEach((b, i) => b.style.setProperty('--h', levels[i]));
      box.querySelector('.rec-time').textContent = fmtTime(rec.elapsed());
      if (rec.elapsed() >= LIMIT) return done(true);
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const close = () => {
    cancelAnimationFrame(raf);
    box.hidden = true;
    box.innerHTML = '';
    form.hidden = false;
    document.removeEventListener('keydown', onKey);
  };
  const done = async (send) => {
    close();
    if (!send) return rec.cancel();
    const out = await rec.stop();
    if (out.duration < 0.8 || !out.blob.size) return toast('Hold on a little longer to record a voice message.');
    const ext = { 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/aac': 'aac' }[out.mime] || 'webm';
    const file = new File([out.blob], `voice.${ext}`, { type: out.mime });
    sendMessage({
      kind: 'voice',
      meta: { duration: out.duration, peaks: out.peaks },
      preview: URL.createObjectURL(out.blob),
      upload: () => api.uploadAudio(file),
    }).catch(() => {});
  };
  const onKey = (e) => {
    if (e.key === 'Escape') done(false);
    if (e.key === 'Enter') done(true);
  };
  document.addEventListener('keydown', onKey);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rec]');
    if (b) done(b.dataset.rec === 'send');
  });
}

// ---------- Viewing a photo ----------
function openPhoto(url) {
  const lb = document.createElement('div');
  lb.className = 'lightbox';
  lb.innerHTML = `<img src="${esc(url)}" alt="Photo"><div class="lb-bar"><a class="lb-btn" href="${esc(url)}" download target="_blank" rel="noopener" aria-label="Save photo">${icon('download')}</a><button class="lb-btn" aria-label="Close">${icon('x')}</button></div>`;
  document.body.appendChild(lb);
  requestAnimationFrame(() => lb.classList.add('open'));
  const close = () => {
    lb.classList.remove('open');
    setTimeout(() => lb.remove(), 180);
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  lb.addEventListener('click', (e) => {
    if (!e.target.closest('a')) close();
  });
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
  bar.innerHTML = `<span><strong>Replying to ${m.user_id === currentUser.id ? 'yourself' : esc(m.name.split(' ')[0])}</strong><span class="truncate">${esc(summaryOf(m))}</span></span>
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
  // Emoji: insert where the cursor is. Stickers: send one big emoji straight away.
  $('#emoji').addEventListener('click', (e) =>
    openEmojiPicker(e.currentTarget, {
      onPick: (em) => {
        const at = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, at) + em + ta.value.slice(ta.selectionEnd ?? at);
        ta.selectionStart = ta.selectionEnd = at + em.length;
        sync();
      },
      onClose: () => ta.isConnected && ta.focus(),
    })
  );
  $('#sticker').addEventListener('click', (e) =>
    openEmojiPicker(e.currentTarget, { title: 'Send a big emoji', keepOpen: false, align: 'right', onPick: (em) => sendMessage({ body: em }) })
  );

  // Photos: the button, pasting an image, or dropping files on the chat.
  const photoInput = $('#photo-input');
  $('#photo').addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', () => {
    sendPhotos([...photoInput.files]);
    photoInput.value = '';
  });
  ta.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      sendPhotos(files);
    }
  });
  const main = $('#chat-main');
  const drop = $('#drop');
  let dragDepth = 0;
  main.addEventListener('dragenter', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
    dragDepth++;
    drop.hidden = false;
  });
  main.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) (dragDepth = 0), (drop.hidden = true);
  });
  main.addEventListener('dragover', (e) => e.preventDefault());
  main.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    drop.hidden = true;
    sendPhotos([...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/')));
  });

  // Voice messages
  $('#mic').addEventListener('click', recordVoice);

  $('#chat-msgs').addEventListener('click', (e) => {
    const vn = e.target.closest('[data-vn]');
    if (vn) {
      const el = vn.closest('.vn');
      if (vn.dataset.vn === 'play') toggleVoice(el);
      if (vn.dataset.vn === 'rate') cycleRate(el, vn);
      if (vn.dataset.vn === 'seek') {
        const r = vn.getBoundingClientRect();
        seekVoice(el, (e.clientX - r.left) / r.width);
        if (!el.classList.contains('playing')) toggleVoice(el);
      }
      return;
    }
    const ph = e.target.closest('[data-photo]');
    if (ph) return openPhoto(ph.dataset.photo);
    const b = e.target.closest('[data-act]');
    const row = e.target.closest('[data-msg]');
    if (!b || !row) return;
    const m = messages.find((x) => x.id === +row.dataset.msg);
    if (!m) return;
    if (b.dataset.act === 'react') toggleLike(m.id);
    if (b.dataset.act === 'reply') setReply(m);
    if (b.dataset.act === 'more') {
      const items = [
        m.body ? `<button class="menu-item" data-m="copy">${icon('copy', 'icon-sm')} Copy text</button>` : '',
        m.kind === 'image' ? `<a class="menu-item" href="${esc(m.media_url)}" download target="_blank" rel="noopener">${icon('download', 'icon-sm')} Save photo</a>` : '',
        `<button class="menu-item" data-m="reply">${icon('reply', 'icon-sm')} Reply</button>`,
      ].join('');
      const menu = openMenu(b, items, { align: row.classList.contains('me') ? 'right' : 'left' });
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    ta.value = '';
    sync();
    sendMessage({ body }).catch(() => {
      ta.value = body;
      sync();
    });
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
