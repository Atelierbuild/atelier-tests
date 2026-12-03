// App shell: sidebar, topbar, notifications, create menu and ⌘K command palette.
import { api } from './api.js';
import { icon, LOGO_SVG } from './icons.js';
import { haptic } from './haptics.js';
import { $, esc, avatar, openMenu, closeMenu, timeAgo, openModal, handleError } from './ui.js';

const NAV = [
  { key: 'home', label: 'Home', icon: 'home', href: '/' },
  { key: 'projects', label: 'Projects', icon: 'folder', href: '/projects.html' },
  { key: 'discover', label: 'Discover', icon: 'compass', href: '/discover.html' },
  { key: 'gallery', label: 'Gallery', icon: 'grid', href: '/gallery.html' },
  { key: 'conversations', label: 'Messages', icon: 'chat', href: '/conversations.html', badge: 'messages' },
];
const STUDIO = [
  { key: 'spring', label: 'Spring Academy', icon: 'cap', href: '/spring.html' },
  { key: 'storm', label: 'Storm', icon: 'zap', href: '/storm.html' },
];

export let currentUser = null;

/**
 * Renders the app shell around the page.
 *  active     – nav key to highlight
 *  crumbs     – HTML for the left of the topbar
 *  actions    – extra HTML for the right of the topbar
 *  publicPage – page works signed out
 */
export async function mountShell(opts = {}) {
  const { active = '', crumbs = '', actions = '', publicPage = false } = opts;
  const app = $('#app');

  try {
    const { user } = await api.get('/auth/me');
    currentUser = user;
  } catch {
    currentUser = null;
  }
  if (!currentUser && !publicPage) {
    location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
    return new Promise(() => {});
  }

  app.classList.toggle('rail', localStorage.getItem('atelier.rail') === '1');
  if (!$('.scrim')) app.insertAdjacentHTML('beforeend', '<div class="scrim"></div>');

  renderSidebar(active);
  renderTopbar({ crumbs, actions });
  if (currentUser) {
    refreshCounts();
    loadSidebarProjects();
  }

  const topbar = $('#topbar');
  const onScroll = () => topbar.classList.toggle('scrolled', window.scrollY > 4);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, select, [contenteditable]');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    } else if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === 'c' && currentUser && !document.querySelector('.modal-backdrop, .menu')) {
      e.preventDefault();
      openCreateMenu($('#create-btn'));
    } else if (!typing && e.key === '[' && !e.metaKey) {
      toggleRail();
    }
  });
  $('#content')?.setAttribute('tabindex', '-1');
  return currentUser;
}

function navLink(item, active) {
  const badge = item.badge ? `<span class="badge" data-badge="${item.badge}" hidden></span>` : '';
  const on = item.key === active;
  return `<a class="sb-link${on ? ' active' : ''}" href="${item.href}" data-tip="${esc(item.label)}" ${on ? 'aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span>${badge}</a>`;
}

function toggleRail() {
  const app = $('#app');
  if (innerWidth <= 900) {
    app.classList.toggle('nav-open');
    return;
  }
  app.classList.toggle('rail');
  localStorage.setItem('atelier.rail', app.classList.contains('rail') ? '1' : '0');
  haptic('select');
}

function renderSidebar(active) {
  const sb = $('#sidebar');
  if (!sb) return;
  sb.setAttribute('aria-label', 'Main navigation');
  sb.innerHTML = `
    <div class="sb-top">
      <a class="brand" href="/" aria-label="Atelier home"><span class="brand-mark">${LOGO_SVG}</span><span class="brand-name"><strong>Atelier</strong><span>Studio</span></span></a>
      <button class="icon-btn" id="rail-toggle" aria-label="Toggle sidebar" data-tip="Toggle sidebar  [">${icon('sidebar', 'icon-sm')}</button>
    </div>
    ${
      currentUser
        ? `<button class="sb-search" id="sb-search" data-tip="Search  ⌘K">${icon('search', 'icon-sm')}<span>Search</span><span class="kbd">⌘K</span></button>
           <button class="btn btn-accent sb-create" id="create-btn" aria-haspopup="menu" data-tip="Create  C"><span class="plus">${icon('plus', 'icon-sm')}</span><span>Create</span><span class="kbd">C</span></button>`
        : `<a class="btn btn-accent sb-create" href="/login.html?mode=signup" data-tip="Join Atelier"><span class="plus">${icon('plus', 'icon-sm')}</span><span>Join Atelier</span></a>`
    }
    <nav class="sb-nav">${NAV.map((n) => navLink(n, active)).join('')}</nav>
    ${currentUser ? `<div class="sb-projects"><div class="sb-label">Projects<a class="icon-btn" href="/new-project.html" aria-label="New project">${icon('plus', 'icon-sm')}</a></div><nav class="sb-nav" id="sb-projects"></nav></div>` : ''}
    <div class="sb-label">Studio</div>
    <nav class="sb-nav">${STUDIO.map((n) => navLink(n, active)).join('')}</nav>
    <div class="sb-bottom">
      <a class="upgrade" href="/pricing.html"><strong>Go Studio</strong>Unlimited projects, approvals and public previews. One month free yearly.</a>
      ${
        currentUser
          ? `<div class="user-row">
               <button class="user-btn" id="user-btn" aria-haspopup="menu" data-tip="${esc(currentUser.name)}">${avatar(currentUser, 'sm')}<span class="who"><strong class="truncate">${esc(currentUser.name)}</strong><span>@${esc(currentUser.handle)}</span></span></button>
               <button class="icon-btn" id="notif-btn" aria-label="Notifications" data-tip="Notifications">${icon('bell', 'icon-sm')}<span class="badge" data-badge="notifs" hidden></span></button>
             </div>`
          : `<a class="btn btn-light btn-block" href="/login.html">Sign in</a>`
      }
    </div>`;

  $('#rail-toggle').addEventListener('click', toggleRail);
  $('#sb-search')?.addEventListener('click', () => openPalette());
  const create = $('#create-btn');
  create && create.tagName === 'BUTTON' && create.addEventListener('click', () => openCreateMenu(create));
  $('#notif-btn')?.addEventListener('click', (e) => openNotifications(e.currentTarget));
  $('#user-btn')?.addEventListener('click', (e) =>
    openMenu(e.currentTarget, [
      { heading: currentUser.email },
      { label: 'Your profile', icon: 'user', onClick: () => (location.href = `/profile.html?u=${currentUser.handle}`) },
      { label: 'Your gallery', icon: 'grid', onClick: () => (location.href = '/gallery.html?tab=mine') },
      { label: 'Settings', icon: 'settings', onClick: () => (location.href = '/settings.html') },
      'sep',
      { label: 'Help & shortcuts', icon: 'help', onClick: () => (location.href = '/help.html') },
      { label: 'Pricing', icon: 'flag', onClick: () => (location.href = '/pricing.html') },
      'sep',
      { label: 'Sign out', icon: 'logout', onClick: signOut },
    ])
  );
}

async function loadSidebarProjects() {
  const el = $('#sb-projects');
  if (!el) return;
  try {
    const { projects } = await api.get('/projects');
    const current = new URLSearchParams(location.search).get('id');
    const onProject = location.pathname.startsWith('/project');
    el.innerHTML = projects.length
      ? projects
          .slice(0, 8)
          .map(
            (p) => `<a class="sb-link${onProject && String(p.id) === current ? ' active' : ''}" href="/project.html?id=${p.id}" data-tip="${esc(p.name)}"><span class="dot" style="--c:${esc(p.color)}"></span><span class="truncate">${esc(p.name)}</span><span class="count">${p.stats.tasks - p.stats.done || ''}</span></a>`
          )
          .join('')
      : `<a class="sb-link" href="/new-project.html">${icon('plus', 'icon-sm')}<span>Start a project</span></a>`;
  } catch {
    /* sidebar projects are best effort */
  }
}

function renderTopbar({ crumbs, actions }) {
  const tb = $('#topbar');
  if (!tb) return;
  tb.innerHTML = `
    <button class="icon-btn mobile-menu-btn" id="mobile-menu" aria-label="Open menu">${icon('menu')}</button>
    <div class="crumbs">${crumbs}</div>
    <div class="topbar-right">${actions}</div>`;
  $('#mobile-menu').addEventListener('click', () => $('#app').classList.add('nav-open'));
  $('.scrim')?.addEventListener('click', () => $('#app').classList.remove('nav-open'));
}

async function signOut() {
  await api.post('/auth/logout');
  location.href = '/login.html';
}

export async function refreshCounts() {
  try {
    const { unread, unread_messages } = await api.get('/notifications');
    document.querySelectorAll('[data-badge="notifs"]').forEach((b) => {
      b.hidden = !unread;
      b.textContent = unread > 9 ? '9+' : unread;
    });
    document.querySelectorAll('[data-badge="messages"]').forEach((b) => {
      b.hidden = !unread_messages;
      b.textContent = unread_messages > 9 ? '9+' : unread_messages;
    });
  } catch {
    /* counts are best effort */
  }
}

export function openCreateMenu(anchor) {
  if (!anchor) return;
  openMenu(anchor, [
    { heading: 'Create' },
    { html: 'New project<span class="kbd" style="margin-left:auto">P</span>', icon: 'folder', onClick: () => (location.href = '/new-project.html') },
    { label: 'New task', icon: 'checkCircle', onClick: pickProjectForTask },
    { label: 'Storm an idea', icon: 'zap', onClick: () => (location.href = '/storm.html') },
    { label: 'New message', icon: 'chat', onClick: () => (location.href = '/conversations.html?new=1') },
  ]);
  const menu = document.querySelector('.menu');
  menu?.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'p') location.href = '/new-project.html';
  });
}

async function pickProjectForTask() {
  try {
    const { projects } = await api.get('/projects');
    if (!projects.length) return (location.href = '/new-project.html');
    if (projects.length === 1) return (location.href = `/project.html?id=${projects[0].id}&new=task`);
    openModal({
      title: 'Add a task to…',
      subtitle: 'Pick the project this task belongs to.',
      body: `<div class="stack gap-4">${projects
        .map((p) => `<a class="menu-item" href="/project.html?id=${p.id}&new=task"><span class="dot" style="--c:${esc(p.color)}"></span>${esc(p.name)}<span class="faint tiny" style="margin-left:auto">${p.stats.tasks} tasks</span></a>`)
        .join('')}</div>`,
      hideFooter: true,
    });
  } catch (e) {
    handleError(e);
  }
}

async function openNotifications(anchor) {
  const menu = openMenu(anchor, `<div class="notif-panel"><div class="skeleton" style="height:140px;margin:6px"></div></div>`);
  const place = () => {
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.max(8, Math.min(r.top - menu.offsetHeight + r.height, innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.style.left = Math.min(r.right + 10, innerWidth - menu.offsetWidth - 8) + 'px';
  };
  place();
  try {
    const { notifications } = await api.get('/notifications');
    menu.innerHTML = `<div class="notif-panel">
      <div class="notif-head"><strong>Notifications</strong>${notifications.some((n) => !n.is_read) ? '<button class="btn btn-ghost btn-sm" id="mark-read">Mark all read</button>' : ''}</div>
      ${
        notifications.length
          ? notifications
              .map((n) => `<a class="notif-item${n.is_read ? '' : ' unread'}" href="${esc(n.link || '#')}"><span class="dot-wrap"></span><div>${esc(n.text)}<time>${timeAgo(n.created_at)}</time></div></a>`)
              .join('')
          : `<div class="empty" style="margin:6px">${icon('bell')}<strong>All caught up</strong><span class="small">Mentions, assignments and approvals will appear here.</span></div>`
      }</div>`;
    menu.querySelector('#mark-read')?.addEventListener('click', async () => {
      await api.post('/notifications/read');
      closeMenu();
      refreshCounts();
    });
    place();
  } catch (e) {
    handleError(e);
  }
}

// ---------- Command palette ----------
const COMMANDS = [
  { label: 'Home', icon: 'home', href: '/' },
  { label: 'All projects', icon: 'folder', href: '/projects.html' },
  { label: 'My upcoming tasks', icon: 'clock', href: '/projects.html?view=upcoming' },
  { label: 'Create a project', icon: 'plus', href: '/new-project.html' },
  { label: 'Storm an idea', icon: 'zap', href: '/storm.html' },
  { label: 'Discover projects', icon: 'compass', href: '/discover.html' },
  { label: 'Gallery', icon: 'grid', href: '/gallery.html' },
  { label: 'Messages', icon: 'chat', href: '/conversations.html' },
  { label: 'Spring Academy', icon: 'cap', href: '/spring.html' },
  { label: 'Settings', icon: 'settings', href: '/settings.html' },
];

export function openPalette(initial = '') {
  if (!currentUser) return (location.href = '/login.html');
  if (document.querySelector('.palette')) return;
  const back = document.createElement('div');
  back.className = 'modal-backdrop palette-backdrop';
  back.innerHTML = `<div class="modal palette" role="dialog" aria-label="Search">
    <div class="palette-input">${icon('search')}<input type="text" placeholder="Search projects, tasks, people, or jump to…" aria-label="Search" value="${esc(typeof initial === 'string' ? initial : '')}"><span class="kbd">esc</span></div>
    <div class="palette-results" role="listbox"></div>
    <div class="palette-foot"><span><span class="kbd">↑</span> <span class="kbd">↓</span> navigate</span><span><span class="kbd">↵</span> open</span><span><span class="kbd">esc</span> close</span></div></div>`;
  document.body.appendChild(back);
  const input = back.querySelector('input');
  const results = back.querySelector('.palette-results');
  let items = [];
  let sel = 0;
  let timer;

  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const render = (groups) => {
    items = [];
    results.innerHTML =
      groups
        .filter((g) => g.items.length)
        .map(
          (g) =>
            `<div class="palette-group">${esc(g.title)}</div>` +
            g.items
              .map((it) => {
                items.push(it);
                const i = items.length - 1;
                return `<button class="palette-item${i === sel ? ' selected' : ''}" data-i="${i}" role="option">${it.lead || icon(it.icon || 'arrowRight', 'icon-sm')}<span class="truncate">${esc(it.label)}</span>${it.meta ? `<span class="meta">${esc(it.meta)}</span>` : ''}</button>`;
              })
              .join('')
        )
        .join('') || '<p class="muted small" style="padding:22px 12px;text-align:center">No matches. Try another word.</p>';
  };
  const go = (it) => it && (location.href = it.href);
  const search = async () => {
    const q = input.value.trim();
    const cmds = COMMANDS.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
    if (!q) {
      sel = 0;
      return render([{ title: 'Jump to', items: cmds }]);
    }
    try {
      const r = await api.get('/search?q=' + encodeURIComponent(q));
      sel = 0;
      render([
        { title: 'Projects', items: r.projects.map((p) => ({ label: p.name, lead: `<span class="dot" style="--c:${esc(p.color)}"></span>`, href: `/project.html?id=${p.id}` })) },
        { title: 'Tasks', items: r.tasks.map((t) => ({ label: t.title, meta: t.project, icon: 'layers', href: `/dossier.html?task=${t.id}` })) },
        { title: 'People', items: r.people.map((u) => ({ label: u.name, meta: '@' + u.handle, lead: avatar(u, 'xs'), href: `/profile.html?u=${u.handle}` })) },
        { title: 'Jump to', items: cmds },
      ]);
    } catch (e) {
      handleError(e);
    }
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      results.querySelectorAll('.palette-item').forEach((b) => b.classList.toggle('selected', +b.dataset.i === sel));
      results.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(items[sel]);
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 140);
  });
  results.addEventListener('click', (e) => {
    const b = e.target.closest('.palette-item');
    if (b) go(items[+b.dataset.i]);
  });
  results.addEventListener('mousemove', (e) => {
    const b = e.target.closest('.palette-item');
    if (b && +b.dataset.i !== sel) {
      sel = +b.dataset.i;
      results.querySelectorAll('.palette-item').forEach((x) => x.classList.toggle('selected', x === b));
    }
  });
  back.addEventListener('mousedown', (e) => e.target === back && close());
  document.addEventListener('keydown', onKey, true);
  input.focus();
  search();
}
