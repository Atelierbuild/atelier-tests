// Shared UI helpers: escaping, avatars, dates, toasts, modals, menus.
import { icon } from './icons.js';
import { dossierPreviewSvg } from './dossier-preview.js';

export const $ = (sel, root = document) => root.querySelector(sel);
// Running on your own computer: show setup hints (keys, demo account) that real users never need.
export const isDev = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function params() {
  return Object.fromEntries(new URLSearchParams(location.search));
}

export function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

export function avatar(user, size = '') {
  if (!user) return '';
  const cls = size ? `avatar avatar-${size}` : 'avatar';
  const style = user.avatar_url
    ? `background-image:url('${esc(user.avatar_url)}')`
    : `--av:${esc(user.avatar_color || '#6366f1')}`;
  return `<span class="${cls}" style="${style}" title="${esc(user.name)}">${user.avatar_url ? '' : esc(initials(user.name))}</span>`;
}

export function avatarStack(users = [], max = 3, size = 'sm') {
  const shown = users.slice(0, max).map((u) => avatar(u, size)).join('');
  const extra = users.length > max ? `<span class="avatar avatar-${size}" style="--av:#e4e4e7;color:#3f3f46">+${users.length - max}</span>` : '';
  return `<span class="avatar-stack">${shown}${extra}</span>`;
}

// ---------- Dates ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function parseDate(s) {
  if (!s) return null;
  // SQLite datetime('now') is UTC without a zone marker.
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return new Date(s.replace(' ', 'T') + 'Z');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(s + 'T00:00:00');
  return new Date(s);
}

export function dueLabel(due, status) {
  if (!due) return { text: 'No due date', cls: 'faint' };
  if (status === 'done') return { text: 'Done', cls: 'muted' };
  const d = parseDate(due);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((d - today) / 864e5);
  if (days < 0) return { text: days === -1 ? 'Overdue · 1 day' : `Overdue · ${-days} days`, cls: 'due-late' };
  if (days === 0) return { text: 'Due today', cls: 'due-soon' };
  if (days === 1) return { text: 'Due tomorrow', cls: 'due-soon' };
  if (days < 7) return { text: `Due in ${days} days`, cls: 'due-soon' };
  if (days < 14) return { text: 'Due in 1 week', cls: '' };
  if (days < 31) return { text: `Due in ${Math.round(days / 7)} weeks`, cls: '' };
  const sameYear = d.getFullYear() === today.getFullYear();
  return { text: `Due ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}${sameYear ? '' : ', ' + d.getFullYear()}`, cls: '' };
}

export function timeAgo(s) {
  const d = parseDate(s);
  if (!d) return '';
  const sec = Math.round((Date.now() - d) / 1000);
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 7) return `${day}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function clockTime(s) {
  const d = parseDate(s);
  return d ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
}

export const STATUS_LABEL = { todo: 'Not started', in_progress: 'In progress', review: 'In review', done: 'Done' };
export const APPROVAL_LABEL = { none: 'No approval', pending: 'Awaiting approval', approved: 'Approved', changes: 'Changes requested' };

// ---------- Toasts ----------
export function toast(message, type = 'ok') {
  let host = $('.toasts');
  if (!host) {
    host = document.createElement('div');
    host.className = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.innerHTML = `${icon(type === 'error' ? 'x' : 'check')}<span>${esc(message)}</span>`;
  host.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s, transform .3s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 300);
  }, type === 'error' ? 4200 : 2600);
}

export function handleError(e) {
  console.error(e);
  // Hitting a plan limit isn't an error to shrug off: say what the limit is and where to upgrade.
  if (e && e.code === 'plan_limit') {
    openModal({
      title: 'You’ve reached your plan’s limit',
      body: `<p class="muted">${esc(e.message)}</p>`,
      confirm: 'See plans',
      cancel: 'Not now',
      onConfirm: () => {
        location.href = '/pricing.html';
      },
    });
    return;
  }
  toast(e.message || 'Something went wrong.', 'error');
}

// ---------- Modal ----------
// openModal({ title, subtitle, body (html), confirm, cancel, danger, onConfirm(modalEl) -> false to keep open })
export function openModal({ title, subtitle = '', body = '', confirm = 'Save', cancel = 'Cancel', danger = false, wide = false, onConfirm, onOpen, hideFooter = false }) {
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" style="${wide ? 'width:min(640px,100%)' : ''}">
      <div class="modal-head">
        <div>
          <h2 class="h2" id="modal-title">${esc(title)}</h2>
          ${subtitle ? `<p class="muted small mt-8">${esc(subtitle)}</p>` : ''}
        </div>
        <button class="icon-btn" data-close aria-label="Close">${icon('x')}</button>
      </div>
      <form class="modal-body" novalidate>${body}
        ${hideFooter ? '' : `<div class="modal-foot">
          ${cancel ? `<button type="button" class="btn btn-light" data-close>${esc(cancel)}</button>` : ''}
          <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-dark'}">${esc(confirm)}</button>
        </div>`}
      </form>
    </div>`;
  const prevFocus = document.activeElement;
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey);
    prevFocus && prevFocus.focus && prevFocus.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) close();
  });
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  const form = back.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!onConfirm) return close();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const keep = await onConfirm(back.querySelector('.modal'), form);
      if (keep !== false) close();
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(back);
  const first = back.querySelector('input, textarea, select');
  (first || back.querySelector('[type=submit]') || back.querySelector('button')).focus();
  onOpen && onOpen(back.querySelector('.modal'), close);
  return { el: back, close };
}

export function confirmDialog(title, message, confirm = 'Delete') {
  return new Promise((resolve) => {
    let done = false;
    const m = openModal({
      title,
      body: `<p class="muted">${esc(message)}</p>`,
      confirm,
      danger: true,
      onConfirm: () => {
        done = true;
        resolve(true);
      },
    });
    const obs = new MutationObserver(() => {
      if (!document.body.contains(m.el)) {
        obs.disconnect();
        if (!done) resolve(false);
      }
    });
    obs.observe(document.body, { childList: true });
  });
}

// ---------- Popover menu ----------
let openMenuEl = null;
export function closeMenu() {
  if (openMenuEl) {
    openMenuEl.remove();
    openMenuEl = null;
  }
}

// items: [{ label, icon, onClick, danger, checked } | 'sep' | { heading }] or html string
export function openMenu(anchor, items, { align = 'left', className = '' } = {}) {
  closeMenu();
  const menu = document.createElement('div');
  menu.className = 'menu ' + className;
  menu.setAttribute('role', 'menu');
  if (typeof items === 'string') {
    menu.innerHTML = items;
  } else {
    items.forEach((it) => {
      if (it === 'sep') {
        menu.insertAdjacentHTML('beforeend', '<div class="menu-sep"></div>');
      } else if (it.heading) {
        menu.insertAdjacentHTML('beforeend', `<div class="menu-label">${esc(it.heading)}</div>`);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-item' + (it.danger ? ' danger' : '');
        b.setAttribute('role', 'menuitem');
        b.innerHTML = `${it.icon ? icon(it.icon, 'icon-sm') : ''}${it.html || esc(it.label)}${it.checked ? `<span class="check">${icon('check', 'icon-sm')}</span>` : ''}`;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          closeMenu();
          it.onClick && it.onClick();
        });
        menu.appendChild(b);
      }
    });
  }
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = align === 'right' ? r.right - mw : r.left;
  let top = r.bottom + 6;
  if (left + mw > innerWidth - 8) left = innerWidth - mw - 8;
  if (left < 8) left = 8;
  if (top + mh > innerHeight - 8) top = Math.max(8, r.top - mh - 6);
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  openMenuEl = menu;
  const firstBtn = menu.querySelector('button, input');
  firstBtn && firstBtn.focus({ preventScroll: true });
  return menu;
}

document.addEventListener('mousedown', (e) => {
  if (openMenuEl && !openMenuEl.contains(e.target)) closeMenu();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
});
window.addEventListener('resize', closeMenu);

// ---------- Task card ----------
export function taskCard(t, { showProject = false } = {}) {
  const due = dueLabel(t.due_date, t.status);
  // Dossier thumbnail: live canvas, an empty canvas, or "Not started" on the dotted
  // canvas background. A custom cover image wins over the "Not started" state.
  const hasNodes = t.dossier_initialized && t.preview && t.preview.nodes && t.preview.nodes.length;
  const hidden = t.dossier_initialized && t.preview === undefined; // visitors don't get canvas data
  const blank = !hasNodes && !hidden && (t.dossier_initialized ? 'Empty canvas' : t.cover_url ? '' : 'Not started');
  const canvas = hasNodes || !!blank;
  const thumbStyle = !canvas && t.cover_url ? `style="background-image:url('${esc(t.cover_url)}')"` : '';
  const gradient = canvas ? 'canvas-thumb' : t.cover_url ? 'cover' : `g-${t.gradient || 'teal'}`;
  const approval =
    t.approval && t.approval !== 'none'
      ? `<span class="thumb-label">${icon(t.approval === 'approved' ? 'checkCircle' : 'approve', 'icon-sm')}${esc(APPROVAL_LABEL[t.approval])}</span>`
      : t.dossier_initialized
      ? `<span class="thumb-label">${icon('layers', 'icon-sm')}Dossier</span>`
      : '';
  return `
  <article class="task-card" data-task="${t.id}" tabindex="0" aria-label="${esc(t.title)}, ${esc(STATUS_LABEL[t.status])}">
    <div class="thumb ${gradient}" ${thumbStyle}>
      ${hasNodes ? dossierPreviewSvg(t.preview) : blank ? `<span class="thumb-blank">${icon(t.dossier_initialized ? 'layers' : 'circleDashed', 'icon-sm')}${blank}</span>` : ''}
      ${approval}
      <button class="icon-btn card-menu" data-card-menu="${t.id}" aria-label="Task options">${icon('more', 'icon-sm')}</button>
    </div>
    <div class="body">
      ${showProject && t.project ? `<div class="project-name"><span class="dot" style="--c:${esc(t.project.color)}"></span>${esc(t.project.name)}</div>` : ''}
      <div class="row">
        <span class="title">${esc(t.title)}</span>
        <span class="due ${due.cls}">${esc(due.text)}</span>
      </div>
      <div class="divider"></div>
      <div class="row">
        <span class="status status-${t.status}">${esc(STATUS_LABEL[t.status])}</span>
        <span class="row gap-4">
          ${avatarStack(t.assignees || [], 3, 'sm')}
          <button class="avatar-add" data-assign="${t.id}" aria-label="Assign people">${icon('plus', 'icon-sm')}</button>
        </span>
      </div>
    </div>
  </article>`;
}

export function skeletonCards(n = 4) {
  return Array.from({ length: n }, () => '<div class="skeleton" style="height:226px"></div>').join('');
}

export function emptyState(iconName, title, text, actionHtml = '') {
  return `<div class="empty">${icon(iconName)}<strong>${esc(title)}</strong><span class="small">${esc(text)}</span>${actionHtml}</div>`;
}

// Mark horizontal rails that overflow so the CSS can show an edge fade.
export function watchRails(root = document) {
  $$('.rail', root).forEach((rail) => {
    const wrap = rail.parentElement;
    if (!wrap.classList.contains('rail-wrap')) return;
    const update = () => wrap.classList.toggle('has-more', rail.scrollLeft + rail.clientWidth < rail.scrollWidth - 4);
    rail.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(rail);
    update();
  });
}

// Voice input via the Web Speech API (where the browser supports it).
export function attachMic(button, input) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    button.addEventListener('click', () => toast('Voice input isn’t supported in this browser. Try Chrome.', 'error'));
    return;
  }
  let rec = null;
  button.addEventListener('click', () => {
    if (rec) {
      rec.stop();
      return;
    }
    rec = new SR();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    const base = input.value ? input.value + ' ' : '';
    rec.onresult = (e) => {
      input.value = base + [...e.results].map((r) => r[0].transcript).join('');
      input.dispatchEvent(new Event('input'));
    };
    rec.onend = () => {
      button.classList.remove('listening');
      rec = null;
    };
    rec.onerror = () => toast('Couldn’t hear anything. Check microphone access.', 'error');
    button.classList.add('listening');
    rec.start();
  });
}
