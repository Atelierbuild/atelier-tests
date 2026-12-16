// App shell: sidebar, topbar, notifications, create menu and ⌘K command palette.
import { api } from './api.js';
import { icon, LOGO_SVG } from './icons.js';
import { livingLogo, styledMark, STYLES, HOLD } from './logo-art.js';
import { initCalls } from './calls.js';
import { initPWA } from './pwa.js';
import { setOfflineUser, syncAll, clearOffline } from './offline-store.js';
import { $, esc, avatar, openMenu, closeMenu, timeAgo, openModal, handleError, toast } from './ui.js';

const NAV = [
  { key: 'home', label: 'Home', icon: 'home', href: '/', open: true },
  { key: 'search', label: 'Search', icon: 'search', action: 'palette' },
  { key: 'gallery', label: 'Gallery', icon: 'grid', href: '/gallery.html', open: true },
  { key: 'discover', label: 'Explore', icon: 'compass', href: '/discover.html', open: true },
  { key: 'projects', label: 'Projects', icon: 'folder', href: '/projects.html' },
  { key: 'conversations', label: 'Messages', icon: 'chat', href: '/conversations.html', badge: 'messages' },
];
const NAV2 = [
  { key: 'tasks', label: 'My tasks', icon: 'checkCircle', href: '/projects.html?view=upcoming' },
  { key: 'storm', label: 'Storm', icon: 'zap', href: '/storm.html' },
  { key: 'spring', label: 'Spring Academy', icon: 'cap', href: '/spring.html', open: true },
  { key: 'mygallery', label: 'Your Gallery', icon: 'image', href: '/gallery.html?tab=mine' },
];
// Signed-out visitors only see the pages they can actually use.
const visible = (list) => (currentUser ? list : list.filter((n) => n.open));

export let currentUser = null;

/**
 * Renders the app shell around the page.
 * @param {object} opts
 *  active     – nav key to highlight
 *  rail       – start with the collapsed icon sidebar
 *  crumbs     – HTML for the left of the topbar
 *  search     – show the centered search pill
 *  actions    – extra HTML for the right of the topbar (before Pricing)
 *  publicPage – page works signed out
 */
export async function mountShell(opts = {}) {
  const { active = '', crumbs = '', search = false, actions = '', publicPage = false } = opts;
  const app = $('#app');
  const goLogin = () => {
    location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search));
    return new Promise(() => {});
  };
  const draw = () => {
    renderSidebar(active);
    renderTopbar({ crumbs, search, actions, offer: !!opts.offer });
    renderTabbar(active);
  };

  const rail = localStorage.getItem('atelier.rail') === '1';
  app.classList.toggle('rail', rail);
  // Full-screen pages (Messages) leave out the top bar.
  app.classList.toggle('bare', !!opts.bare);

  // Draw the shell straight away from the account remembered on the last page, so moving
  // between pages doesn't flash an empty screen, then confirm with the server in the background.
  const cached = readCachedUser();
  const check = api
    .get('/auth/me')
    .then(({ user }) => user)
    .catch(() => null);

  if (cached) {
    currentUser = cached;
    draw();
    check.then((user) => {
      if (!user) {
        cacheUser(null);
        if (!publicPage) return goLogin();
        currentUser = null;
        return draw();
      }
      cacheUser(user);
      if (JSON.stringify(user) !== JSON.stringify(cached)) {
        currentUser = user;
        draw();
      }
    });
  } else {
    currentUser = await check;
    cacheUser(currentUser);
    if (!currentUser && !publicPage) return goLogin();
    draw();
  }
  // Installable app + notifications (registers the service worker for everyone).
  initPWA(currentUser);
  if (currentUser) {
    // Offline dossier edits go up as soon as Atelier opens with a connection.
    setOfflineUser(currentUser.id);
    syncAll().then((n) => n && toast(n === 1 ? 'Your offline changes are synced' : `${n} pages of offline changes are synced`)).catch(() => {});
    // Calls can ring you on any page.
    initCalls(currentUser);
    refreshCounts();
    // Keeps badges fresh, and tells senders their messages reached you (delivered ticks).
    if (!window.__countsTimer) window.__countsTimer = setInterval(() => document.visibilityState === 'visible' && refreshCounts(), 30000);
  }

  const content = $('#content');
  const topbar = $('#topbar');
  // The main panel scrolls on its own (desktop); on phones the window scrolls.
  const scroller = $('.main');
  const onScroll = () => topbar.classList.toggle('scrolled', (scroller.scrollTop || window.scrollY) > 4);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openPalette();
    }
  });
  content && content.setAttribute('tabindex', '-1');
  return currentUser;
}

function navLink(item, active) {
  const tag = item.href ? 'a' : 'button';
  const attrs = item.href ? `href="${item.href}"` : `type="button" data-action="${item.action}"`;
  const badge = item.badge ? `<span class="badge" data-badge="${item.badge}" hidden></span>` : '';
  return `<${tag} class="sb-link${item.key === active ? ' active' : ''}" ${attrs} data-tip="${esc(item.label)}" ${item.key === active ? 'aria-current="page"' : ''}>${icon(item.icon)}<span>${esc(item.label)}</span>${badge}</${tag}>`;
}

function renderSidebar(active) {
  const sb = $('#sidebar');
  if (!sb) return;
  sb.setAttribute('aria-label', 'Main navigation');
  sb.innerHTML = `
    ${
      currentUser
        ? `<a class="sb-me" href="/profile.html?u=${esc(currentUser.handle)}">${avatar(currentUser)}<span class="grow"><strong>${esc(currentUser.name)}</strong><span>View profile</span></span>${icon('chevronRight', 'icon-sm')}</a>`
        : ''
    }
    <div class="sb-top">
      <a class="brand" href="/" aria-label="Atelier home">${brandMark()}<span>Atelier</span></a>
      <button class="icon-btn" id="rail-toggle" aria-label="Collapse sidebar" data-tip="Toggle sidebar">${icon('sidebar')}</button>
    </div>
    ${
      currentUser
        ? `<button class="sb-link sb-create" id="create-btn" aria-haspopup="menu" data-tip="Create"><span class="create-tile">${icon('plus')}</span><span>Create</span></button>`
        : `<a class="sb-link sb-create" href="/login.html?mode=signup" data-tip="Join Atelier"><span class="create-tile">${icon('plus')}</span><span>Join Atelier</span></a>`
    }
    <nav class="sb-nav">${visible(NAV).map((n) => navLink(n, active)).join('')}</nav>
    <div class="sb-sep"></div>
    <nav class="sb-nav sb-nav-2">${visible(NAV2).map((n) => navLink(n, active)).join('')}</nav>
    <div class="sb-bottom">
      <a class="icon-btn" href="/help.html" aria-label="Help" data-tip="Help">${icon('help')}</a>
      <a class="icon-btn" href="/spring.html" aria-label="Spring Academy" data-tip="Spring Academy">${icon('cap')}</a>
      ${
        currentUser
          ? `<button class="icon-btn" id="notif-btn" aria-label="Notifications" data-tip="Notifications">${icon('bell')}<span class="badge" data-badge="notifs" hidden></span></button>
             <a class="icon-btn" href="/settings.html" aria-label="Settings" data-tip="Settings">${icon('settings')}</a>`
          : ''
      }
      <button class="icon-btn" id="theme-btn" aria-label="Switch to dark mode" data-tip="Dark mode">${icon('moon')}</button>
      <button class="icon-btn" id="more-btn" aria-label="More" data-tip="More">${icon('more')}</button>
    </div>`;
  syncThemeButton();
  $('#theme-btn').addEventListener('click', () => window.AtelierTheme?.toggle());

  $('#rail-toggle').addEventListener('click', () => {
    const app = $('#app');
    if (innerWidth <= 900) {
      app.classList.remove('nav-open');
      return;
    }
    app.classList.toggle('rail');
    localStorage.setItem('atelier.rail', app.classList.contains('rail') ? '1' : '0');
  });
  sb.querySelector('[data-action="palette"]')?.addEventListener('click', openPalette);
  const create = $('#create-btn');
  create && create.addEventListener('click', () => openCreateMenu(create));
  const nb = $('#notif-btn');
  nb && nb.addEventListener('click', () => openNotifications(nb));
  $('#more-btn').addEventListener('click', (e) =>
    openMenu(e.currentTarget, [
      { label: 'Pricing', icon: 'flag', onClick: () => (location.href = '/pricing.html') },
      { label: 'Keyboard shortcuts', icon: 'keyboard', onClick: () => (location.href = '/help.html#shortcuts') },
      { label: 'Brand kit', icon: 'brand', onClick: () => (location.href = '/help.html#brand') },
      'sep',
      { heading: 'Appearance' },
      ...['light', 'dark', 'system'].map((t) => ({
        label: t === 'system' ? 'Match system' : t[0].toUpperCase() + t.slice(1),
        checked: window.AtelierTheme?.get() === t,
        icon: t === 'light' ? 'sun' : t === 'dark' ? 'moon' : 'sliders',
        onClick: () => window.AtelierTheme?.set(t),
      })),
      ...(currentUser ? ['sep', { label: 'Sign out', icon: 'logout', onClick: signOut }] : []),
    ])
  );
}

function syncThemeButton() {
  const b = document.getElementById('theme-btn');
  if (!b) return;
  const dark = window.AtelierTheme?.current() === 'dark';
  b.innerHTML = icon(dark ? 'sun' : 'moon');
  b.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  b.dataset.tip = dark ? 'Light mode' : 'Dark mode';
}
window.addEventListener('themechange', syncThemeButton);
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => setTimeout(syncThemeButton));

function renderTopbar({ crumbs, search, actions, offer }) {
  const tb = $('#topbar');
  if (!tb) return;
  const offerHidden = localStorage.getItem('atelier.offer.dismissed') === '1';
  tb.innerHTML = `
    <button class="icon-btn mobile-menu-btn${currentUser ? ' has-me' : ''}" id="mobile-menu" aria-label="Open menu">${icon('menu')}</button>
    ${currentUser ? `<button class="m-me" id="m-me" aria-label="Open menu">${avatar(currentUser)}</button>` : ''}
    <div class="crumbs">${crumbs}</div>
    ${
      offer && !offerHidden && !(currentUser && currentUser.plan === 'plus')
        ? `<div class="offer-bar" id="offer-bar"><span class="offer-tag">PLANS</span><strong>Unlimited projects from $5 a month</strong><span class="muted offer-more">Starter stays free: 3 projects, teams of 4</span>
            <a class="btn btn-dark btn-sm" href="/pricing.html">See plans</a><button class="icon-btn" id="offer-close" aria-label="Dismiss offer">${icon('x', 'icon-sm')}</button></div>`
        : ''
    }
    ${search ? `<button class="topbar-search" id="topbar-search">${icon('search', 'icon-sm')}<span>Search, navigate, or create anything</span><span class="kbd">⌘K</span></button>` : ''}
    <div class="topbar-right">
      ${actions}
      ${
        currentUser
          ? `<button class="icon-btn m-only" id="m-search" aria-label="Search">${icon('search')}</button>
             <button class="icon-btn m-only" id="m-bell" aria-label="Notifications">${icon('bell')}<span class="badge" data-badge="notifs" hidden></span></button>`
          : ''
      }
      <a class="pricing-link" href="/pricing.html">Pricing</a>
      ${
        currentUser
          ? `<button class="btn btn-soft" id="invite-btn">${icon('user', 'icon-sm')} Invite</button>
             <a class="icon-btn boxed outlined" href="/conversations.html" aria-label="Messages">${icon('chat')}<span class="badge" data-badge="messages" hidden></span></a>
             <button class="avatar-btn" id="avatar-btn" aria-label="Account menu">${avatar(currentUser)}</button>`
          : `<a class="btn btn-soft" href="/login.html">Sign in</a><a class="btn btn-dark" href="/login.html?mode=signup">Join Atelier</a>`
      }
    </div>`;
  $('#offer-close')?.addEventListener('click', () => {
    localStorage.setItem('atelier.offer.dismissed', '1');
    $('#offer-bar').remove();
  });
  $('#invite-btn')?.addEventListener('click', openInvite);
  $('#mobile-menu').addEventListener('click', () => $('#app').classList.add('nav-open'));
  $('#m-me')?.addEventListener('click', () => $('#app').classList.add('nav-open'));
  $('#m-search')?.addEventListener('click', openPalette);
  $('#m-bell')?.addEventListener('click', (e) => openNotifications(e.currentTarget));
  document.addEventListener('mousedown', (e) => {
    const app = $('#app');
    if (app.classList.contains('nav-open') && !e.target.closest('#sidebar') && !e.target.closest('#mobile-menu') && !e.target.closest('#m-me')) app.classList.remove('nav-open');
  });
  const s = $('#topbar-search');
  s && s.addEventListener('click', openPalette);
  const ab = $('#avatar-btn');
  ab &&
    ab.addEventListener('click', () =>
      openMenu(
        ab,
        [
          { heading: currentUser.name },
          { label: 'Your profile', icon: 'user', onClick: () => (location.href = `/profile.html?u=${currentUser.handle}`) },
          { label: 'Your gallery', icon: 'grid', onClick: () => (location.href = '/gallery.html?tab=mine') },
          { label: 'Settings', icon: 'settings', onClick: () => (location.href = '/settings.html') },
          'sep',
          { label: 'Sign out', icon: 'logout', onClick: signOut },
        ],
        { align: 'right' }
      )
    );
}

async function openInvite() {
  try {
    const { projects } = await api.get('/projects');
    if (!projects.length) {
      location.href = '/new-project.html';
      return;
    }
    openModal({
      title: 'Invite to a project',
      subtitle: 'Add a collaborator by their email or @handle.',
      confirm: 'Send invite',
      body: `<label class="field"><span class="label">Project</span><select class="select" name="project">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
        <label class="field"><span class="label">Email or @handle</span><input class="input" name="who" placeholder="helena@atelier.app" required></label>
        <label class="field"><span class="label">Role <span class="faint">(optional)</span></span><input class="input" name="role" placeholder="e.g. Editor"></label>`,
      onConfirm: async (_el, form) => {
        if (!form.who.value.trim()) return false;
        await api.post(`/projects/${form.project.value}/members`, { email: form.who.value.trim(), role: form.role.value.trim() });
        const { toast } = await import('./ui.js');
        toast('Invite sent. They now have access.');
      },
    });
  } catch (e) {
    handleError(e);
  }
}

const USER_KEY = 'atelier.me';
function readCachedUser() {
  try {
    return JSON.parse(sessionStorage.getItem(USER_KEY) || 'null');
  } catch {
    return null;
  }
}
export function cacheUser(user) {
  try {
    if (user) sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    else sessionStorage.removeItem(USER_KEY);
  } catch {
    /* storage blocked: the shell just waits for the server like before */
  }
}

async function signOut() {
  cacheUser(null);
  await clearOffline(); // dossiers kept on this device belong to you; don't leave them behind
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
    // The app icon shows the count too: the Dock (Mac app) or the home-screen icon (installed app).
    const total = (unread || 0) + (unread_messages || 0);
    window.atelierDesktop?.setUnread(total);
    if ('setAppBadge' in navigator && !window.atelierDesktop) {
      (total ? navigator.setAppBadge(total) : navigator.clearAppBadge()).catch(() => {});
    }
  } catch {
    /* counts are best effort */
  }
}

// Phone navigation: the five places people go most, always one tap away.
function renderTabbar(active) {
  let bar = $('#tabbar');
  if (!bar) {
    bar = document.createElement('nav');
    bar.id = 'tabbar';
    bar.className = 'tabbar';
    bar.setAttribute('aria-label', 'Main');
    document.body.appendChild(bar);
    document.body.classList.add('has-tabbar');
  }
  const tab = (key, href, ic, label, extra = '') =>
    `<a class="tb-item${key === active ? ' active' : ''}" href="${href}" ${key === active ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span>${extra}</a>`;
  bar.innerHTML = currentUser
    ? tab('home', '/', 'home', 'Home') +
      tab('projects', '/projects.html', 'folder', 'Projects') +
      `<button class="tb-create" id="tb-create" aria-label="Create" aria-haspopup="menu">${icon('plus')}</button>` +
      tab('conversations', '/conversations.html', 'chat', 'Messages', '<span class="badge" data-badge="messages" hidden></span>') +
      tab('gallery', '/gallery.html', 'grid', 'Gallery')
    : tab('home', '/', 'home', 'Home') +
      tab('gallery', '/gallery.html', 'grid', 'Gallery') +
      tab('discover', '/discover.html', 'compass', 'Explore') +
      tab('spring', '/spring.html', 'cap', 'Spring') +
      `<a class="tb-item tb-join" href="/login.html?mode=signup">${icon('plus')}<span>Join</span></a>`;
  bar.insertAdjacentHTML('afterbegin', '<span class="tb-pill" aria-hidden="true"></span>');
  placePill(bar);
  $('#tb-create')?.addEventListener('click', (e) => {
    navigator.vibrate?.(8);
    openCreateMenu(e.currentTarget, 'tb-menu');
  });
  bar.addEventListener('click', (e) => {
    const t = e.target.closest('.tb-item');
    if (!t || t.classList.contains('active')) return;
    // Move the highlight straight away, so the tap feels answered before the next page loads.
    bar.querySelectorAll('.tb-item').forEach((x) => x.classList.toggle('active', x === t));
    placePill(bar);
  });
  if (!window.__tabbarScroll) {
    window.__tabbarScroll = true;
    let lastY = window.scrollY;
    let acc = 0;
    window.addEventListener(
      'scroll',
      () => {
        const y = window.scrollY;
        const d = y - lastY;
        lastY = y;
        // Tuck the bar away while reading down a page; bring it back on any scroll up.
        acc = Math.sign(d) === Math.sign(acc) ? acc + d : d;
        const b = document.getElementById('tabbar');
        if (!b) return;
        if (y < 40 || acc < -12) b.classList.remove('tucked');
        else if (acc > 24 && !document.querySelector('.modal-backdrop, .menu')) b.classList.add('tucked');
      },
      { passive: true }
    );
    window.addEventListener('resize', () => placePill(document.getElementById('tabbar')));
  }
}
function placePill(bar) {
  const pill = bar && bar.querySelector('.tb-pill');
  const on = bar && bar.querySelector('.tb-item.active');
  if (!pill) return;
  if (!on) {
    pill.style.opacity = '0';
    return;
  }
  const r = on.getBoundingClientRect();
  const br = bar.getBoundingClientRect();
  pill.style.opacity = '';
  pill.style.transform = `translateX(${r.left - br.left + (r.width - 56) / 2}px)`;
}

function openCreateMenu(anchor, className = '') {
  openMenu(anchor, [
    { label: 'New project', icon: 'folder', onClick: () => (location.href = '/new-project.html') },
    { label: 'New task', icon: 'plus', onClick: pickProjectForTask },
    { label: 'Storm an idea', icon: 'zap', onClick: () => (location.href = '/storm.html') },
    { label: 'Start a conversation', icon: 'chat', onClick: () => (location.href = '/conversations.html?new=1') },
  ], { className });
}

async function pickProjectForTask() {
  try {
    const { projects } = await api.get('/projects');
    if (!projects.length) {
      location.href = '/new-project.html';
      return;
    }
    if (projects.length === 1) {
      location.href = `/project.html?id=${projects[0].id}&new=task`;
      return;
    }
    openModal({
      title: 'Which project?',
      subtitle: 'Pick the project this task belongs to.',
      body: `<div class="stack gap-8">${projects
        .map(
          (p) => `<a class="menu-item" href="/project.html?id=${p.id}&new=task"><span class="dot" style="--c:${esc(p.color)}"></span>${esc(p.name)}</a>`
        )
        .join('')}</div>`,
      hideFooter: true,
    });
  } catch (e) {
    handleError(e);
  }
}

async function openNotifications(anchor) {
  const menu = openMenu(anchor, `<div class="notif-panel"><div class="skeleton" style="height:120px"></div></div>`, { className: 'notif-menu' });
  try {
    const { notifications } = await api.get('/notifications');
    menu.innerHTML = `<div class="notif-panel">
      <div class="notif-head"><strong>Notifications</strong>${notifications.some((n) => !n.is_read) ? '<button class="btn btn-ghost btn-sm" id="mark-read">Mark all read</button>' : ''}</div>
      ${
        notifications.length
          ? notifications
              .map(
                (n) => `<a class="notif-item${n.is_read ? '' : ' unread'}" href="${esc(n.link || '#')}"><div>${esc(n.text)}<time>${timeAgo(n.created_at)}</time></div></a>`
              )
              .join('')
          : '<p class="muted small" style="padding:16px 10px">You’re all caught up.</p>'
      }</div>`;
    const mr = menu.querySelector('#mark-read');
    mr &&
      mr.addEventListener('click', async () => {
        await api.post('/notifications/read');
        closeMenu();
        refreshCounts();
      });
    // Position may change once content loads
    const r = anchor.getBoundingClientRect();
    menu.style.top = Math.max(8, Math.min(r.top, innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.style.left = r.right + 10 + 'px';
  } catch (e) {
    handleError(e);
  }
}

// ---------- Command palette ----------
// Quick actions: pastel icon tile, label, optional global shortcut (⌘⇧ + key).
const COMMANDS = [
  { label: 'Search projects', icon: 'search', href: '/projects.html', tile: '#f0f0f1', ink: '#3f3f46' },
  { label: 'Create a project', icon: 'folder', href: '/new-project.html', tile: '#e9edfd', ink: '#4f63d8', key: 'P' },
  { label: 'Add a task', icon: 'checkCircle', action: 'task', tile: '#e5f4ee', ink: '#1f8a62', key: 'L' },
  { label: 'Storm an idea', icon: 'zap', href: '/storm.html', tile: '#efeafe', ink: '#7c5cdb' },
  { label: 'My tasks', icon: 'clock', href: '/projects.html?view=upcoming', tile: '#fff3e2', ink: '#b26a12', key: 'U' },
  { label: 'New message', icon: 'chat', href: '/conversations.html?new=1', tile: '#e4f3f4', ink: '#227f86' },
  { label: 'Explore open roles', icon: 'compass', href: '/discover.html', tile: '#e8f5e9', ink: '#3f8f4f' },
  { label: 'Gallery', icon: 'image', href: '/gallery.html', tile: '#fbeaea', ink: '#c2554f' },
  { label: 'Spring Academy', icon: 'cap', href: '/spring.html', tile: '#f5efe8', ink: '#9a6b3f' },
  { label: 'Settings', icon: 'settings', href: '/settings.html', tile: '#f0f0f1', ink: '#3f3f46' },
  { label: 'Toggle dark mode', icon: 'moon', action: 'theme', tile: '#ececf3', ink: '#4b4b63' },
];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const kbdFor = (key) => (isMac ? `⌘ ⇧ ${key}` : `Ctrl ⇧ ${key}`);

function runCommand(c, newTab = false) {
  if (c.action === 'task') return pickProjectForTask();
  if (c.action === 'theme') {
    document.querySelector('.palette-backdrop')?.remove();
    return window.AtelierTheme?.toggle();
  }
  if (newTab) window.open(c.href, '_blank', 'noopener');
  else location.href = c.href;
}

// Global shortcuts for quick actions (⌘⇧ + key)
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || !currentUser) return;
  const c = COMMANDS.find((x) => x.key && x.key === e.key.toUpperCase());
  if (c) {
    e.preventDefault();
    runCommand(c);
  }
});

export function openPalette(initial = '') {
  if (!currentUser) {
    location.href = '/login.html';
    return;
  }
  if (document.querySelector('.palette')) return;
  const back = document.createElement('div');
  back.className = 'modal-backdrop palette-backdrop';
  back.innerHTML = `<div class="modal palette" role="dialog" aria-label="Search">
    <div class="palette-input">${icon('search')}<input type="text" placeholder="Ask Atelier or search projects" aria-label="Search" value="${esc(typeof initial === 'string' ? initial : '')}">
      <button class="pal-icon" id="pal-mic" type="button" aria-label="Search by voice">${icon('mic')}</button><span class="pal-k">⌘ K</span></div>
    <div class="palette-results" role="listbox"></div>
    <div class="palette-foot"><span><b>↑ ↓</b> Navigate</span><span><b>↵</b> Select</span><span><b>ESC</b> Close</span><span><b>⇧ ↵</b> Open in new tab</span></div></div>`;
  document.body.appendChild(back);
  const input = back.querySelector('input');
  const results = back.querySelector('.palette-results');
  import('./ui.js').then(({ attachMic }) => attachMic(back.querySelector('#pal-mic'), input));
  let items = [];
  let sel = 0;
  let timer;

  const close = () => {
    back.classList.add('closing');
    document.removeEventListener('keydown', onKey, true);
    setTimeout(() => back.remove(), 140);
  };
  const tile = (it) =>
    it.lead ? `<span class="pal-tile plain">${it.lead}</span>` : `<span class="pal-tile" style="--t:${it.tile || '#f0f0f1'};--ti:${it.ink || '#3f3f46'}">${icon(it.icon || 'arrowRight')}</span>`;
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
                return `<button class="palette-item${i === sel ? ' selected' : ''}" data-i="${i}" role="option">${tile(it)}<span class="truncate">${esc(it.label)}</span>
                  ${it.meta ? `<span class="meta">${esc(it.meta)}</span>` : ''}${it.key ? `<span class="pal-kbd">${kbdFor(it.key)}</span>` : ''}<span class="enter">${icon('undo', 'icon-sm')}</span></button>`;
              })
              .join('')
        )
        .join('') || '<p class="pal-empty">No matches. Try another word.</p>';
  };
  const go = (it, newTab = false) => {
    if (!it) return;
    if (it.action || !it.isResult) return runCommand(it, newTab);
    newTab ? window.open(it.href, '_blank', 'noopener') : (location.href = it.href);
  };
  const search = async () => {
    const q = input.value.trim();
    const cmds = COMMANDS.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
    if (!q) {
      sel = 0;
      return render([{ title: 'Quick actions', items: cmds }]);
    }
    try {
      const r = await api.get('/search?q=' + encodeURIComponent(q));
      sel = 0;
      render([
        { title: 'Projects', items: r.projects.map((p) => ({ isResult: true, label: p.name, tile: '#f4f4f5', ink: p.color, icon: 'folder', href: `/project.html?id=${p.id}` })) },
        { title: 'Tasks', items: r.tasks.map((t) => ({ isResult: true, label: t.title, meta: t.project, icon: 'layers', tile: '#f4f4f5', ink: '#52525b', href: `/dossier.html?task=${t.id}` })) },
        { title: 'People', items: r.people.map((u) => ({ isResult: true, label: u.name, meta: '@' + u.handle, lead: avatar(u, 'sm'), href: `/profile.html?u=${u.handle}` })) },
        { title: 'Quick actions', items: cmds },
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
      go(items[sel], e.shiftKey);
    }
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(search, 140);
  });
  results.addEventListener('click', (e) => {
    const b = e.target.closest('.palette-item');
    if (b) go(items[+b.dataset.i], e.shiftKey || e.metaKey);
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

// ---------- The logo in the sidebar ----------
// Spring pages wear the Spring mark and Storm the Cyber sigilism one; everywhere else the living
// logo, turning through its styles (cheap: the graphics chip animates it on its own).
function brandMark() {
  const p = location.pathname;
  if (p.startsWith('/spring')) return styledMark('spring');
  if (p.startsWith('/storm')) return styledMark('cyber');
  return livingLogo({ label: '', cls: 'logo-mark living', hold: 30, keep: 'sidebar', start: Math.floor(Math.random() * STYLES.length) });
}

// ---------- Loading screen ----------
// The first app page of a visit starts hidden (the <head> decides, see server/static.js); show the
// living logo until the page has loaded, at least long enough to see it change once, then reveal.
(function bootSplash() {
  const root = document.documentElement;
  if (!root.classList.contains('booting') || !document.body) return;
  const el = document.createElement('div');
  el.className = 'boot-splash';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-label', 'Loading Atelier');
  el.innerHTML = livingLogo({ size: 112, label: '', start: Math.floor(Math.random() * STYLES.length), skip: HOLD - 0.8 }) + '<b aria-hidden="true">Atelier</b>';
  document.body.appendChild(el);
  let shown = false;
  const reveal = () => {
    if (shown) return;
    shown = true;
    setTimeout(() => {
      root.classList.remove('booting');
      el.classList.add('out');
      try {
        sessionStorage.setItem('atl-booted', '1');
      } catch {}
      setTimeout(() => el.remove(), 500);
    }, Math.max(0, 1500 - performance.now()));
  };
  if (document.readyState === 'complete') reveal();
  else addEventListener('load', reveal, { once: true });
  setTimeout(reveal, 4000); // a slow image shouldn't keep anyone waiting
})();
