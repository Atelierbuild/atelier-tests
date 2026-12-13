// Messages: Instagram-style direct messages (list · thread · optional details panel).
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser, refreshCounts } from '../layout.js';
import { $, $$, esc, params, avatar, timeAgo, clockTime, parseDate, toast, handleError, openModal, openMenu, emptyState } from '../ui.js';
import { openEmojiPicker, isJumbo } from '../emoji-picker.js';
import { canRecord, startRecording, fmtTime, voiceBubble, toggleVoice, seekVoice, cycleRate } from '../voice.js';

await mountShell({ active: 'conversations', rail: true, bare: true, crumbs: '<span class="current">Messages</span>' });

const content = $('#content');
content.classList.add('chat-page');
let convs = [];
let activeId = null;
let messages = [];
let filter = '';
let tab = 'primary';
let replyTo = null;
let infoOpen = false;
let receipts = null; // { delivered, read } for the open chat
let pins = []; // pinned messages in the open chat (newest first)
let pinIdx = 0;
let starred = new Set(); // ids of messages you starred in the open chat
let openChat = null; // summary of the open chat
let communities = [];
let community = null; // the open community (Communities tab)

const NOTE_KEY = 'atelier.note';
const LIKES_KEY = 'atelier.likes';
const likes = new Set(JSON.parse(localStorage.getItem(LIKES_KEY) || '[]'));
const saveLikes = () => localStorage.setItem(LIKES_KEY, JSON.stringify([...likes]));

content.innerHTML = `
  <div class="dm">
    <aside class="dm-list">
      <div class="dm-list-head">
        <button class="dm-icon dm-menu-btn" id="dm-menu" aria-label="Open menu">${currentUser ? avatar(currentUser) : icon('menu')}</button>
        <div class="grow"><h1 class="dm-title">Messages</h1><span class="dm-title-sub">People, teams and projects</span></div>
        <button class="dm-icon" id="all-starred" aria-label="Starred messages" title="Starred messages"><svg viewBox="0 0 24 24" width="20" height="20"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></button>
        <button class="btn btn-dark btn-sm" id="new-chat" aria-label="New message" title="New message">${icon('edit', 'icon-sm')} New</button>
      </div>
      <div class="dm-tabs" role="tablist">
        <button class="dm-tab active" data-tab="primary" role="tab">All</button>
        <button class="dm-tab" data-tab="unread" role="tab">Unread</button>
        <button class="dm-tab" data-tab="communities" role="tab">Projects</button>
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

const COLORS = ['#6366f1', '#ec4899', '#10b981', '#f59e0b', '#0ea5e9', '#8b5cf6'];
const KIND_ICON = { announcements: 'megaphone', general: 'chat', group: 'users' };
const convAvatar = (c, size = 'lg') => {
  if (c.kind && KIND_ICON[c.kind]) {
    const col = c.kind === 'announcements' ? 'var(--pink)' : c.kind === 'general' ? (c.project?.color || COLORS[c.id % COLORS.length]) : COLORS[c.id % COLORS.length];
    return `<span class="avatar avatar-${size} dm-av-kind${c.kind === 'announcements' ? ' is-ann' : ''}" style="--av:${col}">${icon(KIND_ICON[c.kind])}</span>`;
  }
  if (c.is_group) {
    return `<span class="avatar avatar-${size}" style="--av:${COLORS[c.id % COLORS.length]}">${esc(c.title.replace(/^Team\s+/i, '').slice(0, 1).toUpperCase())}</span>`;
  }
  return avatar(c.other, size);
};
// A project's community picture: its cover if it has one, otherwise its colour and initial.
const communityAvatar = (p, size = 'lg') =>
  p.cover_url
    ? `<span class="avatar avatar-${size} dm-comm-av" style="background-image:url('${esc(p.cover_url)}')"></span>`
    : `<span class="avatar avatar-${size} dm-comm-av" style="--av:${p.color || '#6366f1'}">${esc((p.name || '?').replace(/^project\s+/i, '').slice(0, 1).toUpperCase())}</span>`;
// Group members get their own name colour, like WhatsApp.
const NAME_COLORS = ['#e0457b', '#3b7be0', '#2f9e5a', '#d97706', '#8b5cf6', '#0891b2', '#dc2626', '#65a30d'];
const nameColor = (uid) => NAME_COLORS[uid % NAME_COLORS.length];

// ✓ sent · ✓✓ delivered · ✓✓ (blue) seen · 🕓 sending
const TICK1 = '<svg viewBox="0 0 16 11" aria-hidden="true"><path d="M1.5 6 5 9.5 14.5 1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const TICK2 = '<svg viewBox="0 0 20 11" aria-hidden="true"><path d="M1 6 4.5 9.5 13.5 1M8.5 8l1.5 1.5L19 1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function ticks(m, r = receipts) {
  if (m.user_id !== currentUser.id) return '';
  if (m.pending) return `<span class="dm-tick sending" title="Sending">${icon('clock')}</span>`;
  if (!r) return `<span class="dm-tick" title="Sent">${TICK1}</span>`;
  if (m.id <= r.read) return `<span class="dm-tick seen" title="Seen">${TICK2}</span>`;
  if (m.id <= r.delivered) return `<span class="dm-tick" title="Delivered">${TICK2}</span>`;
  return `<span class="dm-tick" title="Sent">${TICK1}</span>`;
}
// ---------- Chat background ----------
// Plain by default. People can pick a colour, the doodle pattern or their own photo,
// for every chat or just one (saved on this device).
const WALL_KEY = 'atelier.chatWall';
const WALL_COLORS = [
  ['#e9e4dc', 'Sand'],
  ['#dfe9e1', 'Sage'],
  ['#dde6f2', 'Mist'],
  ['#ece0ef', 'Lilac'],
  ['#f4dde5', 'Blush'],
  ['#1b2430', 'Night'],
  ['#2a1f2e', 'Plum'],
  ['#1f2a24', 'Forest'],
];
const readWalls = () => {
  try {
    return JSON.parse(localStorage.getItem(WALL_KEY) || '{}');
  } catch {
    return {};
  }
};
const wallFor = (id) => {
  const w = readWalls();
  return (id && w[id]) || w.all || { type: 'plain' };
};
function saveWall(id, wall, onlyThis) {
  const w = readWalls();
  if (onlyThis) w[id] = wall;
  else {
    w.all = wall;
    delete w[id];
  }
  try {
    localStorage.setItem(WALL_KEY, JSON.stringify(w));
  } catch {
    /* storage blocked */
  }
}
function applyWall(id) {
  const main = $('#chat-main');
  if (!main) return;
  const wall = wallFor(id);
  main.classList.remove('wall-doodle', 'wall-color', 'wall-image', 'wall-dark');
  main.style.removeProperty('--wall');
  main.style.removeProperty('--wall-img');
  if (wall.type === 'doodle') main.classList.add('wall-doodle');
  if (wall.type === 'color') {
    main.classList.add('wall-color');
    main.style.setProperty('--wall', wall.value);
    // Dark colours get light date pills and notices.
    const n = parseInt(wall.value.slice(1), 16);
    if (((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 110) main.classList.add('wall-dark');
  }
  if (wall.type === 'image') {
    main.classList.add('wall-image');
    main.style.setProperty('--wall-img', `url("${wall.value}")`);
  }
}
function wallPicker(c) {
  const cur = wallFor(c.id);
  const own = !!readWalls()[c.id];
  const sw = (type, value, label, style = '') =>
    `<button type="button" class="wall-sw${cur.type === type && (cur.value || '') === (value || '') ? ' on' : ''}" data-wall="${type}" data-v="${value || ''}" title="${label}" aria-label="${label}" style="${style}">${type === 'plain' ? '<span>Plain</span>' : ''}</button>`;
  openModal({
    title: 'Chat background',
    subtitle: 'Saved on this device.',
    confirm: 'Done',
    body: `<div class="wall-grid">
        ${sw('plain', '', 'Plain')}
        ${WALL_COLORS.map(([v, l]) => sw('color', v, l, `background:${v}`)).join('')}
        ${sw('doodle', '', 'Doodles', '')}
        <button type="button" class="wall-sw wall-photo${cur.type === 'image' ? ' on' : ''}" data-wall-upload title="Your photo" aria-label="Use your own photo" ${cur.type === 'image' ? `style="background-image:url('${esc(cur.value)}')"` : ''}>${cur.type === 'image' ? '' : icon('image')}</button>
      </div>
      <input type="file" accept="image/*" id="wall-file" hidden>
      <label class="wall-only"><input type="checkbox" id="wall-only" ${own ? 'checked' : ''}> Only for ${esc(c.title)}</label>`,
    onOpen: (el) => {
      const only = () => el.querySelector('#wall-only').checked;
      const set = (wall) => {
        saveWall(c.id, wall, only());
        applyWall(c.id);
        el.querySelectorAll('.wall-sw').forEach((b) => b.classList.toggle('on', b.dataset.wall === wall.type && (b.dataset.v || '') === (wall.value || '')));
        el.querySelector('[data-wall-upload]').classList.toggle('on', wall.type === 'image');
      };
      el.querySelectorAll('[data-wall]').forEach((b) => b.addEventListener('click', () => set({ type: b.dataset.wall, value: b.dataset.v || undefined })));
      const file = el.querySelector('#wall-file');
      el.querySelector('[data-wall-upload]').addEventListener('click', () => file.click());
      file.addEventListener('change', async () => {
        const f = file.files[0];
        if (!f) return;
        try {
          const { file: small } = await preparePhoto(f);
          const { url } = await api.upload(small);
          el.querySelector('[data-wall-upload]').style.backgroundImage = `url('${url}')`;
          el.querySelector('[data-wall-upload]').innerHTML = '';
          set({ type: 'image', value: url });
        } catch (e) {
          handleError(e);
        }
      });
      el.querySelector('#wall-only').addEventListener('change', () => set(wallFor(c.id)));
    },
  });
}

const STAR = '<svg viewBox="0 0 24 24" class="dm-star" aria-label="Starred"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor"/></svg>';
const PIN = '<svg viewBox="0 0 24 24" class="dm-pin-ic" aria-hidden="true"><path d="M15 3l6 6-3 1-4 4 .5 4.5L13 20l-4-4-5 5-1-1 5-5-4-4 1.5-1.5L10 10l4-4z" fill="currentColor"/></svg>';
const metaHtml = (m) => `<span class="dm-meta">${starred.has(m.id) ? STAR : ''}${pins.some((p) => p.id === m.id) ? PIN : ''}${clockTime(m.created_at)}${ticks(m)}</span>`;

function renderNote() {
  const note = localStorage.getItem(NOTE_KEY);
  const b = $('#note-bubble');
  b.textContent = note || 'Share a thought…';
  b.classList.toggle('is-empty', !note);
}

function shortAgo(s) {
  return timeAgo(s).replace(/ ago$/, '').replace(/ minutes?/, 'm').replace(/ hours?/, 'h').replace(/ days?/, 'd').replace(/ weeks?/, 'w').replace('just now', 'now');
}

function timeShort(iso) {
  const d = parseDate(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return clockTime(iso);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  if (now - d < 6 * 864e5) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'numeric', year: '2-digit' });
}

function itemHtml(c) {
  const mine = c.last && c.last.user_id === currentUser.id;
  const who = c.last ? (mine ? '' : c.is_group ? c.last.author.split(' ')[0] + ': ' : '') : '';
  const preview = c.last ? esc(who + c.last.body) : c.kind === 'group' ? 'Group created' : 'Say hello 👋';
  return `<button class="dm-item${c.id === activeId ? ' active' : ''}${c.unread ? ' unread' : ''}" data-conv="${c.id}">
    ${convAvatar(c)}
    <span class="dm-item-text">
      <span class="dm-item-top"><strong class="truncate">${esc(c.title)}${c.project ? `<span class="dm-item-comm"> · ${esc(c.project.name)}</span>` : ''}</strong>
        ${c.last ? `<span class="dm-item-time">${timeShort(c.last.created_at)}</span>` : ''}</span>
      <span class="dm-item-sub">${mine ? ticks(c.last, c.receipts) : ''}<span class="truncate">${preview}</span>
        ${c.unread ? `<span class="dm-count" aria-label="${c.unread} unread">${c.unread > 99 ? '99+' : c.unread}</span>` : ''}</span>
    </span>
  </button>`;
}

const isIncoming = (c) => !!(c.request && c.request.incoming);
function renderList() {
  content.classList.toggle('tab-communities', tab === 'communities');
  if (tab === 'communities') return renderCommunities();
  if (tab === 'requests') return renderRequests();
  let list = convs.filter((c) => !isIncoming(c) || c.id === activeId);
  const reqs = convs.filter(isIncoming).length;
  // Announcements live in each project (Projects tab); they only show here when unread.
  if (tab === 'unread') list = list.filter((c) => c.unread && !isIncoming(c));
  else list = list.filter((c) => c.kind !== 'announcements' || c.id === activeId);
  const reqRow =
    reqs && !filter
      ? `<button class="dm-req-row" data-requests><span class="dm-req-ic">${icon('inbox')}</span><span class="grow"><strong>Message requests</strong><span class="dm-head-sub">From people you haven’t worked with</span></span><span class="dm-count">${reqs}</span></button>`
      : '';
  if (filter) list = list.filter((c) => c.title.toLowerCase().includes(filter) || (c.project && c.project.name.toLowerCase().includes(filter)) || (c.last && c.last.body.toLowerCase().includes(filter)));
  $('#chat-items').innerHTML = reqRow + (list.length
    ? list.map(itemHtml).join('')
    : filter
      ? `<p class="dm-none">No chats match “${esc(filter)}”.</p>`
      : tab === 'unread'
        ? `<p class="dm-none">You’re all caught up.</p>`
        : `<div class="dm-start">
            <span class="dm-start-icon">${icon('chat')}</span>
            <strong>No conversations yet</strong>
            <span>Message a collaborator, or someone you found in the Gallery.</span>
          </div>`);
}

// Chats started by people you haven't worked with wait here until you accept them.
function renderRequests() {
  const list = convs.filter(isIncoming);
  $('#chat-items').innerHTML = `<div class="dm-comm-head"><button class="dm-icon" data-req-back aria-label="Back to chats">${icon('chevronLeft')}</button><strong>Message requests</strong></div>
    <p class="dm-req-note">${icon('shield', 'icon-sm')} People you haven’t worked with land here. They can’t call you or send photos, and won’t know you’ve read their message until you accept.</p>
    ${list.length ? list.map(itemHtml).join('') : '<p class="dm-none">No message requests.</p>'}
    <a class="dm-req-settings" href="/settings.html#privacy">Who can message and call you</a>`;
}

// ---------- Communities (one per project) ----------
async function loadCommunities() {
  ({ communities } = await api.get('/communities'));
}
function renderCommunities() {
  const box = $('#chat-items');
  if (community) return renderCommunity();
  let list = communities;
  if (filter) list = list.filter((c) => c.name.toLowerCase().includes(filter));
  box.innerHTML = list.length
    ? list
        .map((p) => {
          const last = p.last ? `${p.last.user_id === currentUser.id ? 'You' : esc(p.last.author.split(' ')[0])} in ${esc(p.last.chat)}: ${esc(p.last.body)}` : 'Announcements and General are ready';
          return `<button class="dm-item dm-comm-item${p.unread ? ' unread' : ''}" data-community="${p.id}">
            ${communityAvatar(p)}
            <span class="dm-item-text">
              <span class="dm-item-top"><strong class="truncate">${esc(p.name)}</strong>${p.last ? `<span class="dm-item-time">${timeShort(p.last.created_at)}</span>` : ''}</span>
              <span class="dm-item-sub"><span class="truncate">${last}</span>${p.unread ? `<span class="dm-count">${p.unread > 99 ? '99+' : p.unread}</span>` : ''}</span>
            </span>
          </button>`;
        })
        .join('')
    : `<div class="dm-start"><span class="dm-start-icon">${icon('users')}</span><strong>No projects yet</strong>
        <span>Every project you’re on gets Announcements, General and groups for your team.</span>
        <a class="btn btn-soft btn-sm" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a></div>`;
}

async function openCommunity(id) {
  tab = 'communities';
  $$('.dm-tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === 'communities'));
  try {
    community = await api.get(`/projects/${id}/community`);
  } catch (e) {
    community = null;
    return handleError(e);
  }
  content.classList.remove('has-active');
  content.classList.add('tab-communities');
  renderCommunity();
}

function renderCommunity() {
  const c = community;
  const p = c.project;
  const row = (g) => {
    const known = convs.find((x) => x.id === g.id) || g;
    const mine = g.last && g.last.user_id === currentUser.id;
    const preview = g.last ? esc((mine ? '' : g.last.author.split(' ')[0] + ': ') + g.last.body) : g.description ? esc(g.description) : 'No messages yet';
    return `<button class="dm-item dm-group${g.id === activeId ? ' active' : ''}${known.unread ? ' unread' : ''}" data-conv="${g.id}" ${g.kind === 'group' && c.is_lead ? `data-group-lead` : ''}>
      ${convAvatar(g)}
      <span class="dm-item-text">
        <span class="dm-item-top"><strong class="truncate">${esc(g.title)}</strong>${g.last ? `<span class="dm-item-time">${timeShort(g.last.created_at)}</span>` : ''}</span>
        <span class="dm-item-sub">${mine ? ticks(g.last, g.receipts) : ''}<span class="truncate">${preview}</span>${known.unread ? `<span class="dm-count">${known.unread}</span>` : ''}</span>
      </span>
    </button>`;
  };
  $('#chat-items').innerHTML = `
    <div class="dm-comm">
      <div class="dm-comm-bar">
        <button class="dm-icon" data-comm-back aria-label="All projects">${icon('chevronLeft')}</button>
        ${c.is_lead ? `<button class="dm-icon" data-comm-menu aria-label="Project options">${icon('more')}</button>` : ''}
      </div>
      <a class="dm-comm-card" href="/project.html?id=${p.id}" title="Open the project">
        ${communityAvatar(p, 'xl')}
        <span><strong>${esc(p.name)}</strong><span class="dm-head-sub">Project · ${c.team.length} member${c.team.length === 1 ? '' : 's'}</span></span>
      </a>
      <h3 class="dm-comm-h">Your groups</h3>
      <div class="dm-comm-list">${c.groups.map(row).join('')}</div>
      ${
        c.other_groups.length
          ? `<h3 class="dm-comm-h">Other groups</h3><div class="dm-comm-list">${c.other_groups
              .map(
                (g) => `<div class="dm-item dm-group is-other">${convAvatar({ ...g, kind: 'group' })}
                  <span class="dm-item-text"><strong class="truncate">${esc(g.title)}</strong><span class="dm-item-sub"><span class="truncate">${g.members} member${g.members === 1 ? '' : 's'}${g.description ? ' · ' + esc(g.description) : ''}</span></span></span>
                  <button class="btn btn-soft btn-sm" data-join="${g.id}">Join</button></div>`
              )
              .join('')}</div>`
          : ''
      }
      ${c.is_lead ? `<button class="dm-add-group" data-add-group>${icon('plus', 'icon-sm')} Add group</button>` : ''}
    </div>`;
}

// Add people from the project to a group (project lead).
async function addMembers(c) {
  let data;
  try {
    data = await api.get(`/projects/${c.project.id}/community`);
  } catch (e) {
    return handleError(e);
  }
  const inGroup = new Set(c.people.map((x) => x.id));
  const outside = data.team.filter((u) => !inGroup.has(u.id));
  openModal({
    title: `Add to ${c.title}`,
    subtitle: outside.length ? `People on ${c.project.name} who aren’t in this group yet.` : `Everyone on ${c.project.name} is already in this group.`,
    confirm: outside.length ? 'Add' : 'Invite people to the project',
    body: `${
      outside.length
        ? `<label class="dm-search dm-pick-search">${icon('search', 'icon-sm')}<input placeholder="Search people" autocomplete="off"></label>
      <div class="dm-pick">${outside
        .map((u) => `<label class="dm-pick-row" data-name="${esc((u.name + ' ' + u.handle).toLowerCase())}">${avatar(u, 'sm')}<span class="grow"><strong>${esc(u.name)}</strong><span class="muted tiny">${esc(u.role || '@' + u.handle)}</span></span><input type="checkbox" name="m" value="${u.id}"></label>`)
        .join('')}</div>`
        : ''
    }
      <a class="dm-invite-link" href="/project.html?id=${c.project.id}&tab=team">${icon('userPlus', 'icon-sm')} Someone new? Add them to the project first</a>`,
    onOpen: (el) => {
      const q = el.querySelector('.dm-pick-search input');
      q?.addEventListener('input', () => {
        const v = q.value.trim().toLowerCase();
        el.querySelectorAll('.dm-pick-row').forEach((r) => (r.hidden = !!v && !r.dataset.name.includes(v)));
      });
    },
    onConfirm: async (el) => {
      if (!outside.length) {
        location.href = `/project.html?id=${c.project.id}&tab=team`;
        return;
      }
      const add = [...el.querySelectorAll('[name=m]:checked')].map((x) => +x.value);
      if (!add.length) {
        toast('Tick the people to add.', 'error');
        return false;
      }
      await api.patch(`/conversations/${c.id}`, { member_ids: [...inGroup, ...add] });
      toast(`Added ${add.length} ${add.length === 1 ? 'person' : 'people'} to ${c.title}`);
      await loadList();
      openConv(c.id);
    },
  });
}

function groupEditor(g = null) {
  const c = community;
  const members = new Set(g ? g.people.map((x) => x.id) : [currentUser.id]);
  openModal({
    title: g ? 'Edit group' : 'Add a group',
    subtitle: g ? `In ${c.project.name}` : `A smaller chat inside ${c.project.name}, e.g. Cast, Crew or Post-production.`,
    confirm: g ? 'Save' : 'Create group',
    body: `<label class="field"><span class="label">Group name</span><input class="input" name="title" maxlength="60" required value="${esc(g?.title || '')}" placeholder="e.g. Cast 🦋"></label>
      <label class="field"><span class="label">Description <span class="muted">(optional)</span></span><input class="input" name="description" maxlength="300" value="${esc(g?.description || '')}" placeholder="What this group is for"></label>
      <span class="label">Members</span>
      <div class="dm-pick">${c.team
        .map(
          (u) => `<label class="dm-pick-row">${avatar(u, 'sm')}<span class="grow"><strong>${esc(u.name)}${u.id === currentUser.id ? ' (you)' : ''}</strong><span class="muted tiny">${esc(u.role || '@' + u.handle)}</span></span>
            <input type="checkbox" name="m" value="${u.id}" ${members.has(u.id) ? 'checked' : ''} ${u.id === c.project.owner_id ? 'disabled checked' : ''}></label>`
        )
        .join('')}</div>`,
    onConfirm: async (_el, form) => {
      const member_ids = [...form.querySelectorAll('[name=m]:checked')].map((x) => +x.value);
      const body = { title: form.title.value.trim(), description: form.description.value.trim(), member_ids };
      const out = g ? await api.patch(`/conversations/${g.id}`, body) : await api.post(`/projects/${c.project.id}/groups`, body);
      community = out;
      await loadList();
      renderCommunity();
      if (!g && out.id) openConv(out.id);
      toast(g ? 'Group updated' : 'Group created');
    },
  });
}

async function loadList() {
  ({ conversations: convs } = await api.get('/conversations'));
  if (tab === 'communities') await loadCommunities().catch(() => {});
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

function dayLabel(d) {
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  if (now - d < 6 * 864e5) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: now.getFullYear() === d.getFullYear() ? undefined : 'numeric' });
}

function threadIntro(c) {
  if (c.kind === 'announcements') {
    return `<div class="dm-sys">${icon('megaphone', 'icon-sm')} ${c.can_post ? 'Only you, as project lead, can post here. Everyone on the project gets it.' : `Only the project lead posts here. Updates for everyone on ${esc(c.project?.name || 'the project')}.`}</div>`;
  }
  if (c.kind) {
    return `<div class="dm-sys">${icon('lock', 'icon-sm')} ${c.kind === 'general' ? `Everyone on ${esc(c.project?.name || 'the project')} is in General.` : `${esc(c.title)} is a group in ${esc(c.project?.name || 'this project')}.`}</div>`;
  }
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
  const meta = metaOf(m);
  if (m.kind === 'image') {
    const ratio = meta.w && meta.h ? `${meta.w} / ${meta.h}` : '4 / 3';
    return `<div class="dm-bubble dm-media${m.body ? ' has-caption' : ''}${m.pending ? ' pending' : ''}">
      <button type="button" class="dm-photo" data-photo="${esc(m.media_url)}" style="aspect-ratio:${ratio}" aria-label="Open photo"><img src="${esc(m.media_url)}" alt="Photo" loading="lazy">${m.body ? '' : metaHtml(m)}</button>
      ${m.body ? `<div class="dm-caption">${esc(m.body)}${metaHtml(m)}</div>` : ''}</div>`;
  }
  if (m.kind === 'call') {
    const mine = m.user_id === currentUser.id;
    const kindName = meta.video ? 'video call' : 'voice call';
    const label =
      meta.status === 'ended'
        ? meta.video ? 'Video call' : 'Voice call'
        : mine
          ? `${meta.video ? 'Video' : 'Voice'} call · ${meta.status === 'declined' ? 'declined' : 'no answer'}`
          : meta.status === 'declined' ? `Declined ${kindName}` : `Missed ${kindName}`;
    const sub = meta.status === 'ended' && meta.duration ? fmtDur(meta.duration) : 'Tap to call back';
    return `<button type="button" class="dm-bubble dm-call${meta.status !== 'ended' && !mine ? ' missed' : ''}" data-callback="${meta.video ? 1 : 0}">
      <span class="dm-call-ic">${icon(meta.video ? 'video' : 'phone', 'icon-sm')}</span><span class="dm-call-text"><strong>${label}</strong><span>${sub}</span></span>
      <span class="dm-call-time">${starred.has(m.id) ? STAR : ''}${clockTime(m.created_at)}</span></button>`;
  }
  if (m.kind === 'voice') {
    return `<div class="dm-bubble dm-voice${m.pending ? ' pending' : ''}">${voiceBubble({ url: esc(m.media_url), duration: meta.duration, peaks: meta.peaks })}${metaHtml(m)}</div>`;
  }
  if (isJumbo(m.body)) return `<div class="dm-jumbo">${esc(m.body)}<span class="dm-jumbo-meta">${metaHtml(m)}</span></div>`;
  return `<div class="dm-bubble">${esc(m.body)}${metaHtml(m)}</div>`;
}
const summaryOf = (m) =>
  m.kind === 'image' ? (m.body ? `📷 ${m.body}` : '📷 Photo') : m.kind === 'voice' ? '🎤 Voice message' : m.kind === 'call' ? (metaOf(m).video ? '📹 Video call' : '📞 Voice call') : m.body;
const fmtDur = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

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
    const newDay = !prev || d.toDateString() !== new Date(prevTime).toDateString();
    const stamp = newDay || d - prevTime > 20 * 60e3;
    if (newDay) html += `<div class="dm-stamp"><span>${dayLabel(d)}</span></div>`;
    prevTime = +d;
    const nextD = next && parseDate(next.created_at);
    const nextBreak = !next || nextD - d > 20 * 60e3;
    const mine = m.user_id === currentUser.id;
    const first = stamp || !prev || prev.user_id !== m.user_id;
    const last = nextBreak || next.user_id !== m.user_id;
    const liked = likes.has(m.id);
    const showName = c.is_group && !mine && first;
    html += `<div class="dm-row${mine ? ' me' : ''}${first ? ' first' : ''}${last ? ' last' : ''}${liked ? ' liked' : ''}" data-msg="${m.id}">
      ${mine || !c.is_group ? '' : `<span class="dm-av">${first ? avatar(m, 'sm') : ''}</span>`}
      <div class="dm-col">${showName ? `<span class="dm-name" style="color:${nameColor(m.user_id)}">${esc(m.name)}</span>` : ''}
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
  if (!messages.length) html += `<div class="dm-stamp"><span>No messages yet. Say hello 👋</span></div>`;
  box.innerHTML = html;
  if (scroll) box.scrollTop = box.scrollHeight;
}

// ---------- Pinned messages ----------
function renderPins() {
  const bar = $('#pinbar');
  if (!bar) return;
  bar.hidden = !pins.length;
  if (!pins.length) return;
  pinIdx = Math.min(pinIdx, pins.length - 1);
  const p = pins[pinIdx];
  bar.innerHTML = `<button class="dm-pinbar-main" data-pin-go="${p.id}" aria-label="Go to pinned message">
      <span class="dm-pinbar-dots">${pins.map((_, i) => `<i class="${i === pinIdx ? 'on' : ''}"></i>`).join('')}</span>
      ${PIN}<span class="dm-pinbar-text"><strong>${pins.length > 1 ? `Pinned message ${pinIdx + 1} of ${pins.length}` : 'Pinned message'}</strong><span class="truncate">${esc(p.name.split(' ')[0])}: ${esc(p.text)}</span></span>
    </button>
    ${openChat?.can_pin ? `<button class="dm-icon" data-unpin="${p.id}" aria-label="Unpin" title="Unpin">${icon('x', 'icon-sm')}</button>` : ''}`;
}
function flashMessage(id) {
  const row = document.querySelector(`[data-msg="${id}"]`);
  if (!row) return toast('That message is further back in the chat.');
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.classList.remove('flash');
  void row.offsetWidth;
  row.classList.add('flash');
}
async function togglePin(m) {
  const on = pins.some((p) => p.id === m.id);
  try {
    ({ pins } = on ? await api.del(`/conversations/${activeId}/pins/${m.id}`) : await api.post(`/conversations/${activeId}/pins`, { message_id: m.id }));
    pinIdx = 0;
    renderPins();
    renderMessages(false);
    toast(on ? 'Unpinned' : 'Pinned for everyone in this chat');
  } catch (e) {
    handleError(e);
  }
}
async function toggleStar(m) {
  const on = starred.has(m.id);
  try {
    if (on) await api.del(`/messages/${m.id}/star`);
    else await api.post(`/messages/${m.id}/star`);
    if (on) starred.delete(m.id);
    else starred.add(m.id);
    renderMessages(false);
    toast(on ? 'Removed from starred' : 'Starred');
  } catch (e) {
    handleError(e);
  }
}

// ---------- Starred messages (across all chats) ----------
async function showStarred(onlyChat = null) {
  let list;
  try {
    ({ starred: list } = await api.get('/starred'));
  } catch (e) {
    return handleError(e);
  }
  if (onlyChat) list = list.filter((m) => m.conversation_id === onlyChat);
  openModal({
    title: 'Starred messages',
    subtitle: onlyChat ? 'In this chat. Only you can see what you star.' : 'Only you can see what you star.',
    wide: true,
    confirm: 'Close',
    cancel: false,
    body: list.length
      ? `<div class="dm-starred">${list
          .map(
            (m) => `<button class="dm-starred-item" data-go-conv="${m.conversation_id}" data-go-msg="${m.id}">
              ${avatar(m, 'sm')}<span class="grow"><span class="dm-starred-top"><strong>${esc(m.user_id === currentUser.id ? 'You' : m.name)}</strong><span class="muted tiny"> in ${esc(m.chat)}</span><span class="muted tiny dm-starred-time">${timeShort(m.created_at)}</span></span>
              <span class="dm-starred-text">${esc(m.text)}</span></span>${STAR}</button>`
          )
          .join('')}</div>`
      : `<div class="dm-start"><span class="dm-start-icon">${STAR}</span><strong>No starred messages yet</strong><span>Open a message’s menu (⋯) and choose Star to keep it here.</span></div>`,
    onOpen: (el, close) =>
      el.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-go-conv]');
        if (!b) return;
        close();
        if (activeId !== +b.dataset.goConv) await openConv(+b.dataset.goConv);
        setTimeout(() => flashMessage(+b.dataset.goMsg), 150);
      }),
  });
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
    receipts = c.receipts;
    pins = r.pins || [];
    pinIdx = 0;
    starred = new Set(r.starred || []);
    openChat = c;
    const names = c.people
      .map((x) => (x.id === currentUser.id ? 'You' : x.name.split(' ')[0]))
      .sort((a, b) => (a === 'You') - (b === 'You'))
      .join(', ');
    const sub = c.project ? `${esc(c.project.name)} · ${c.kind === 'group' ? esc(names) : `${c.people.length} members`}` : c.is_group ? esc(names) : c.other ? '@' + esc(c.other.handle) : '';
    const link = c.project ? '#' : c.is_group ? '#' : c.other ? `/profile.html?u=${esc(c.other.handle)}` : '#';
    main.innerHTML = `
      <header class="dm-head">
        <button class="dm-icon mobile-back" id="back-list" aria-label="Back to messages">${icon('chevronLeft')}</button>
        <a class="dm-head-who" href="${link}" ${c.project ? `data-open-community="${c.project.id}"` : ''}>${convAvatar(cc, 'md')}<span><strong>${esc(c.title)}</strong><span class="dm-head-sub truncate">${sub}</span></span></a>
        <div class="dm-head-actions">
          ${c.kind === 'group' && c.is_lead ? `<button class="dm-icon" id="add-members" aria-label="Add members" title="Add members">${icon('userPlus')}</button>` : ''}
          ${c.kind !== 'announcements' ? `<button class="dm-icon" data-call="0" aria-label="Voice call" title="Voice call">${icon('phone')}</button>
          <button class="dm-icon" data-call="1" aria-label="Video call" title="Video call">${icon('video')}</button>` : ''}
          <button class="dm-icon${infoOpen ? ' on' : ''}" id="info-btn" aria-label="Conversation details" aria-pressed="${infoOpen}">${icon('info')}</button>
        </div>
      </header>
      <div class="dm-callbar" id="callbar" hidden></div>
      <div class="dm-pinbar" id="pinbar" hidden></div>
      <div class="dm-msgs" id="chat-msgs" aria-live="polite"></div>
      <div class="dm-compose">
        <div class="dm-reply" id="reply-bar" hidden></div>
        ${c.request && !c.request.incoming ? `<div class="dm-req-sent">${icon('shield', 'icon-sm')}<span>Message request sent. You can send up to 3 messages until ${esc(c.title.split(' ')[0])} accepts. Photos, voice notes and calls unlock once they do.</span></div>` : ''}
        ${
          c.request && c.request.incoming
            ? `<div class="dm-request"><p><strong>${esc(c.title)}</strong> wants to send you a message. You haven’t worked together yet. They won’t know you’ve seen this until you accept.</p>
                <div class="dm-request-actions"><button class="btn btn-ghost btn-sm" data-req="block">${icon('ban', 'icon-sm')} Block</button><button class="btn btn-light btn-sm" data-req="decline">Delete</button><button class="btn btn-dark btn-sm" data-req="accept">Accept</button></div></div>`
            : c.blocked && c.blocked.by_me
              ? `<div class="dm-readonly">${icon('ban', 'icon-sm')} You blocked ${esc(c.title)}. <button class="dm-link" data-req="unblock">Unblock</button></div>`
              : c.blocked && c.blocked.by_them
                ? `<div class="dm-readonly">You can’t reply to this conversation.</div>`
                : c.can_post === false
            ? `<div class="dm-readonly">${icon('megaphone', 'icon-sm')} Only the project lead can send messages here.</div>`
            : `<form id="send-form" class="dm-form">
          <button type="button" class="dm-icon dm-plus" id="attach" aria-label="Attach" aria-haspopup="menu">${icon('plus')}</button>
          <div class="dm-field">
            <textarea rows="1" name="body" placeholder="Type a message" aria-label="Message"></textarea>
            <button type="button" class="dm-icon" id="emoji" aria-label="Emoji">${icon('smile')}</button>
          </div>
          <span class="dm-tools" hidden>
            <button type="button" id="photo" aria-label="Send photo"></button>
            <button type="button" id="sticker" aria-label="Send a big emoji"></button>
          </span>
          <button type="button" class="dm-round" id="mic" aria-label="Record a voice message">${icon('mic')}</button>
          <button class="dm-round" id="send" aria-label="Send" hidden>${icon('send')}</button>
          <input type="file" id="photo-input" accept="image/*" multiple hidden>
        </form>`
        }
        <div class="dm-rec" id="rec" hidden></div>
        <div class="dm-drop" id="drop" hidden>${icon('image')} Drop photos to send</div>
      </div>`;
    applyWall(c.id);
    renderPins();
    renderMessages();
    renderSide(c);
    renderCallbar(r.active_call);
    if ($('#send-form')) bindComposer();
    main.querySelectorAll('[data-req]').forEach((b) => b.addEventListener('click', () => requestAction(c, b.dataset.req)));
    main.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => callChat(c, b.dataset.call === '1')));
    $('#chat-msgs').addEventListener('click', (e) => {
      const cb = e.target.closest('[data-callback]');
      if (cb) callChat(c, cb.dataset.callback === '1');
    });
    $('[data-open-community]')?.addEventListener('click', (e) => {
      e.preventDefault();
      openCommunity(c.project.id);
      if (innerWidth <= 760) content.classList.remove('has-active');
    });
    $('#info-btn').addEventListener('click', () => setInfo(!infoOpen));
    $('#add-members')?.addEventListener('click', () => addMembers(c));
    $('#pinbar').addEventListener('click', (e) => {
      const un = e.target.closest('[data-unpin]');
      if (un) return togglePin({ id: +un.dataset.unpin });
      const go = e.target.closest('[data-pin-go]');
      if (!go) return;
      flashMessage(+go.dataset.pinGo);
      pinIdx = (pinIdx + 1) % pins.length; // next tap shows the next pin, like WhatsApp
      renderPins();
    });
    $('#back-list').addEventListener('click', () => {
      content.classList.remove('has-active');
      activeId = null;
      renderList();
    });
  } catch (e) {
    handleError(e);
  }
}

// ---------- Calls ----------
function callChat(c, video) {
  const calls = window.AtelierCalls;
  if (!calls) return toast('Calls aren’t ready yet. Try again in a moment.');
  if (c.request) return toast(c.request.incoming ? 'Accept the message request to call.' : 'You can call once they accept your message request.');
  if (c.blocked && (c.blocked.by_me || c.blocked.by_them)) return toast(c.blocked.by_me ? 'Unblock them to call.' : 'You can’t call this person.');
  calls.start(c.id, video, c.title);
}
let shownCall = null;
function renderCallbar(call) {
  const bar = $('#callbar');
  if (!bar) return;
  const mineNow = window.AtelierCalls?.inCall(activeId);
  const inIt = call && call.participants.some((u) => u.id === currentUser.id);
  shownCall = call;
  bar.hidden = !call || mineNow || inIt;
  if (bar.hidden) return;
  const n = call.participants.length;
  bar.innerHTML = `${icon(call.video ? 'video' : 'phone', 'icon-sm')}<span class="grow">${call.video ? 'Video' : 'Voice'} call in progress · ${n} ${n === 1 ? 'person' : 'people'}</span><button type="button" id="join-call">Join</button>`;
  $('#join-call').addEventListener('click', () => window.AtelierCalls?.start(activeId, call.video, openChat?.title || ''));
}
window.addEventListener('atelier:call-finished', () => setTimeout(poll, 600));

// ---------- Message requests and blocking ----------
async function requestAction(c, act) {
  const uid = c.other && c.other.id;
  try {
    if (act === 'accept') {
      await api.post(`/conversations/${c.id}/accept`);
      toast(`You can now chat with ${c.title.split(' ')[0]}`);
      tab = 'primary';
      $$('.dm-tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === 'primary'));
    } else if (act === 'decline') {
      if (!confirm(`Delete this request from ${c.title}? They won’t be told.`)) return;
      await api.post(`/conversations/${c.id}/decline`);
      toast('Request deleted');
    } else if (act === 'block') {
      if (!confirm(`Block ${c.title}? They won’t be able to message or call you. They won’t be told.`)) return;
      await api.post(`/users/${uid}/block`);
      toast(`${c.title} is blocked`);
    } else if (act === 'unblock') {
      await api.del(`/users/${uid}/block`);
      toast(`${c.title} is unblocked`);
    } else if (act === 'report') {
      return reportChat(c);
    }
    await loadList();
    if (act === 'decline' || act === 'block') {
      activeId = null;
      content.classList.remove('has-active');
      renderList();
      return emptyMain();
    }
    openConv(c.id);
  } catch (e) {
    handleError(e);
  }
}
function reportChat(c) {
  openModal({
    title: `Report ${c.title}`,
    subtitle: 'We’ll look at this chat. They’ll be blocked, and won’t be told who reported them.',
    confirm: 'Report and block',
    body: `<div class="stack gap-8">${['Spam or scam', 'Harassment or bullying', 'Pretending to be someone else', 'Something else']
      .map((r, i) => `<label class="dm-radio"><input type="radio" name="reason" value="${r}" ${i ? '' : 'checked'}> ${r}</label>`)
      .join('')}<textarea class="textarea" name="more" rows="2" maxlength="400" placeholder="Anything else we should know (optional)"></textarea></div>`,
    onConfirm: async (_el, form) => {
      await api.post(`/conversations/${c.id}/report`, { reason: [form.reason.value, form.more.value.trim()].filter(Boolean).join(': ') });
      toast('Thanks. We’ll take a look.');
      await loadList();
      openConv(c.id);
    },
  });
}

// A new message from you starts with one tick; keep the known receipts for older ones.
function c0Receipts(message) {
  if (!receipts) receipts = { delivered: 0, read: 0 };
  const c = convs.find((x) => x.id === activeId);
  if (c) c.receipts = receipts;
  return message;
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
    if (activeId === convId) c0Receipts(message);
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
      <h3>${c.is_group ? `${people.length} member${people.length === 1 ? '' : 's'}` : 'Member'}</h3>
      ${
        c.kind === 'group' && c.is_lead
          ? `<button class="dm-person dm-add-row" id="side-add">${'<span class="dm-add-ic">' + icon('userPlus') + '</span>'}<span><strong>Add members</strong><span class="dm-head-sub">From people on ${esc(c.project.name)}</span></span></button>`
          : (c.kind === 'general' || c.kind === 'announcements') && c.is_lead
            ? `<a class="dm-person dm-add-row" href="/project.html?id=${c.project.id}&tab=team">${'<span class="dm-add-ic">' + icon('userPlus') + '</span>'}<span><strong>Add people to the project</strong><span class="dm-head-sub">Everyone on the project is in ${esc(c.title)}</span></span></a>`
            : ''
      }
      ${people
        .sort((a, b) => (b.id === c.project?.owner_id) - (a.id === c.project?.owner_id))
        .map(
          (p) => `<div class="dm-person-row"><a class="dm-person" href="/profile.html?u=${esc(p.handle)}">${avatar(p, 'md')}<span><strong>${p.id === currentUser.id ? 'You' : esc(p.name)}${p.id === c.project?.owner_id ? '<span class="dm-admin">Lead</span>' : ''}</strong><span class="dm-head-sub">@${esc(p.handle)}${p.title ? ' · ' + esc(p.title) : ''}</span></span></a>
            ${c.kind === 'group' && c.is_lead && p.id !== c.project.owner_id ? `<button class="dm-icon" data-remove-member="${p.id}" aria-label="Remove ${esc(p.name)}" title="Remove from group">${icon('x', 'icon-sm')}</button>` : ''}</div>`
        )
        .join('')}
      ${c.kind === 'group' && !c.is_lead ? `<button class="dm-leave" id="leave-group">Leave group</button>` : ''}
    </div>
    ${
      !c.project_id && c.other && !c.is_group
        ? `<div class="dm-info-sec dm-info-links dm-info-danger">
        ${c.blocked && c.blocked.by_me ? `<button data-side-req="unblock">${icon('ban', 'icon-sm')} Unblock ${esc(c.other.name.split(' ')[0])}</button>` : `<button data-side-req="block">${icon('ban', 'icon-sm')} Block ${esc(c.other.name.split(' ')[0])}</button>`}
        <button data-side-req="report">${icon('flag2', 'icon-sm')} Report ${esc(c.other.name.split(' ')[0])}</button>
      </div>`
        : ''
    }
    <div class="dm-info-sec dm-info-links">
      <button id="starred-btn">${STAR} Starred messages</button>
      <button id="wall-btn">${icon('image', 'icon-sm')} Chat background</button>
      <button id="search-chat">${icon('search', 'icon-sm')} Search in conversation</button>
      ${c.project_id ? `<a href="/project.html?id=${c.project_id}">${icon('folder', 'icon-sm')} Open project</a>` : `<a href="/gallery.html?tab=creators">${icon('image', 'icon-sm')} Shared projects</a>`}
    </div>`;
  $('#info-close').addEventListener('click', () => setInfo(false));
  $('#wall-btn').addEventListener('click', () => wallPicker(c));
  $('#starred-btn').addEventListener('click', () => showStarred(c.id));
  $('#side-add')?.addEventListener('click', () => addMembers(c));
  side.querySelectorAll('[data-side-req]').forEach((b) => b.addEventListener('click', () => requestAction(c, b.dataset.sideReq)));
  side.querySelectorAll('[data-remove-member]').forEach((b) =>
    b.addEventListener('click', async () => {
      const uid = +b.dataset.removeMember;
      const who = c.people.find((x) => x.id === uid);
      if (!confirm(`Remove ${who?.name || 'this person'} from ${c.title}?`)) return;
      try {
        await api.patch(`/conversations/${c.id}`, { member_ids: c.people.map((x) => x.id).filter((x) => x !== uid) });
        toast(`${who?.name.split(' ')[0] || 'They'} left ${c.title}`);
        await loadList();
        openConv(c.id);
      } catch (e) {
        handleError(e);
      }
    })
  );
  $('#leave-group')?.addEventListener('click', async () => {
    if (!confirm(`Leave ${c.title}? You can join again from the project.`)) return;
    try {
      await api.post(`/conversations/${c.id}/leave`);
      setInfo(false);
      await loadList();
      emptyMain();
      toast(`You left ${c.title}`);
    } catch (e) {
      handleError(e);
    }
  });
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
    $('#mic').hidden = has;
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
  // + : photos and big emoji
  $('#attach').addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const menu = openMenu(
      btn,
      `<button class="menu-item" data-a="photo"><span class="dm-att" style="--c:#7c5cff">${icon('image', 'icon-sm')}</span> Photos</button>
       <button class="menu-item" data-a="sticker"><span class="dm-att" style="--c:#f59e0b">${icon('sticker', 'icon-sm')}</span> Big emoji</button>`,
      { align: 'left', className: 'dm-attach-menu' }
    );
    menu.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-a]')?.dataset.a;
      if (a === 'photo') $('#photo-input').click();
      if (a === 'sticker')
        setTimeout(() => openEmojiPicker(btn, { title: 'Send a big emoji', keepOpen: false, onPick: (em) => sendMessage({ body: em }) }), 0);
    });
  });

  // Photos: the button, pasting an image, or dropping files on the chat.
  const photoInput = $('#photo-input');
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
        m.id > 0 ? `<button class="menu-item" data-m="star">${STAR} ${starred.has(m.id) ? 'Unstar' : 'Star'}</button>` : '',
        m.id > 0 && openChat?.can_pin ? `<button class="menu-item" data-m="pin">${PIN} ${pins.some((p) => p.id === m.id) ? 'Unpin' : 'Pin'}</button>` : '',
      ].join('');
      const menu = openMenu(b, items, { align: row.classList.contains('me') ? 'right' : 'left' });
      menu.addEventListener('click', async (ev) => {
        const it = ev.target.closest('[data-m]');
        if (!it) return;
        if (it.dataset.m === 'copy') {
          await navigator.clipboard?.writeText(m.body).catch(() => {});
          toast('Copied');
        } else if (it.dataset.m === 'star') toggleStar(m);
        else if (it.dataset.m === 'pin') togglePin(m);
        else setReply(m);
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
      const ticksMoved = JSON.stringify(r.receipts) !== JSON.stringify(receipts) || JSON.stringify(r.pins || []) !== JSON.stringify(pins);
      receipts = r.receipts;
      if (JSON.stringify(r.active_call || null) !== JSON.stringify(shownCall || null)) renderCallbar(r.active_call);
      if (JSON.stringify(r.pins || []) !== JSON.stringify(pins)) {
        pins = r.pins || [];
        renderPins();
      }
      if (ticksMoved && !r.messages.length) renderMessages(false);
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
    // Your request was accepted (or the chat was blocked): redraw the chat so the composer matches.
    const now = convs.find((c) => c.id === activeId);
    if (now && openChat && (!!now.request !== !!openChat.request || JSON.stringify(now.blocked) !== JSON.stringify(openChat.blocked))) openConv(activeId);
    if (tab === 'communities') {
      if (community) community = await api.get(`/projects/${community.project.id}/community`);
      else await loadCommunities();
    }
    renderList();
  } catch {
    /* polling is best effort */
  }
}

function newChat(prefill = '') {
  openModal({
    title: 'New message',
    subtitle: 'Message any creator by their @handle or email. If you haven’t worked together, it goes to their message requests.',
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

$('#chat-items').addEventListener('click', async (e) => {
  const t = e.target;
  if (t.closest('[data-requests]')) {
    tab = 'requests';
    return renderList();
  }
  if (t.closest('[data-req-back]')) {
    tab = 'primary';
    return renderList();
  }
  if (t.closest('[data-comm-back]')) {
    community = null;
    return renderList();
  }
  const comm = t.closest('[data-community]');
  if (comm) return openCommunity(+comm.dataset.community);
  if (t.closest('[data-add-group]')) return groupEditor();
  const menuBtn = t.closest('[data-comm-menu]');
  if (menuBtn) {
    const groups = community.groups.filter((g) => g.kind === 'group');
    const m = openMenu(
      menuBtn,
      [`<a class="menu-item" href="/project.html?id=${community.project.id}">${icon('folder', 'icon-sm')} Open project</a>`,
        `<a class="menu-item" href="/project.html?id=${community.project.id}&tab=team">${icon('userPlus', 'icon-sm')} Add people to the project</a>`,
        ...groups.map((g) => `<button class="menu-item" data-edit-group="${g.id}">${icon('edit', 'icon-sm')} Edit “${esc(g.title)}”</button>`)].join(''),
      { align: 'right' }
    );
    m.addEventListener('click', (ev) => {
      const id = ev.target.closest('[data-edit-group]')?.dataset.editGroup;
      if (id) groupEditor(community.groups.find((g) => g.id === +id));
    });
    return;
  }
  const join = t.closest('[data-join]');
  if (join) {
    try {
      community = await api.post(`/conversations/${join.dataset.join}/join`);
      await loadList();
      openConv(+join.dataset.join);
    } catch (err) {
      handleError(err);
    }
    return;
  }
  const b = t.closest('[data-conv]');
  if (b) openConv(+b.dataset.conv);
});
$('#chat-q').addEventListener('input', (e) => {
  filter = e.target.value.trim().toLowerCase();
  renderList();
});
$$('.dm-tab').forEach((t) =>
  t.addEventListener('click', () => {
    tab = t.dataset.tab;
    if (tab !== 'communities') community = null;
    $$('.dm-tab').forEach((x) => x.classList.toggle('active', x === t));
    if (tab === 'communities') loadCommunities().then(renderList, handleError);
    renderList();
  })
);
$('#new-chat').addEventListener('click', () => newChat());
$('#dm-menu').addEventListener('click', () => $('#mobile-menu')?.click());
$('#all-starred').addEventListener('click', () => showStarred());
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
  } else if (q.community) {
    await openCommunity(+q.community);
    if (innerWidth > 760) emptyMain();
  } else if (q.c && convs.some((c) => c.id === +q.c)) await openConv(+q.c);
  else if (convs.some((c) => !isIncoming(c)) && innerWidth > 760) await openConv(convs.find((c) => !isIncoming(c)).id);
  else emptyMain();
  if (q.new) newChat();
} catch (e) {
  handleError(e);
}
// Only poll while the tab is visible: hidden tabs cost the server nothing.
setInterval(() => !document.hidden && poll(), 4000);
