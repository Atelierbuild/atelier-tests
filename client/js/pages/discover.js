import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, params, skeletonCards, emptyState, handleError } from '../ui.js';
import { projectCard } from '../tasks-shared.js';

// Show at most three roles per card (the ones matching your field first), then "+N more".
const MAX_ROLES = 3;
function roleTags(p, score) {
  const sorted = [...p.roles].sort((a, b) => score({ roles: [b] }) - score({ roles: [a] }));
  const tag = (r) =>
    `<span class="tag role-tag${score({ roles: [r] }) ? ' role-match' : ''}"><strong>${esc(r.title)}</strong><span>${[r.terms, r.level ? r.level[0].toUpperCase() + r.level.slice(1) : ''].filter(Boolean).map(esc).join(' · ')}</span></span>`;
  const extra = sorted.length - MAX_ROLES;
  return (
    sorted.slice(0, MAX_ROLES).map(tag).join('') +
    (extra > 0 ? `<a class="tag role-more" href="/public.html?id=${p.id}#roles" title="${esc(sorted.slice(MAX_ROLES).map((r) => r.title).join(', '))}">+${extra} more role${extra === 1 ? '' : 's'}</a>` : '')
  );
}

const user = await mountShell({ active: 'discover', publicPage: true });
const CATS = [['all', 'Discover'], ['Film', 'Film'], ['Visual Art', 'Visual Art'], ['Technology', 'Technology'], ['Music', 'Music']];
let cat = CATS.some(([k]) => k === params().category) ? params().category : 'all';
let q = '';

$('#content').innerHTML = `
  <div class="disc-head">
    <div>
      <div class="tabs tabs-big" role="tablist">${CATS.map(([k, l]) => `<button class="tab${k === cat ? ' active' : ''}" role="tab" data-cat="${k}">${l}</button>`).join('')}</div>
      <p class="disc-sub">${
        user && user.role_field
          ? `Showing projects with open roles for <strong>${esc(user.role_field)}</strong> first · <a href="/settings.html">Change your role</a>`
          : user
          ? `Set your creative field in <a href="/settings.html">settings</a> to see matching roles first.`
          : `Find a project to join. <a href="/login.html?mode=signup">Create an account</a> to apply for a role.`
      }</p>
    </div>
    <label class="disc-search">${icon('search', 'icon-sm')}<input id="disc-q" placeholder="Search projects or teams" aria-label="Search projects"></label>
  </div>
  <div class="open-head"><h2 class="h3">Open projects</h2><span class="small muted" id="count"></span></div>
  <div class="cards-grid" id="grid">${skeletonCards(6)}</div>`;

async function load() {
  const grid = $('#grid');
  try {
    const { projects } = await api.get(`/discover?category=${encodeURIComponent(cat)}&q=${encodeURIComponent(q)}`);
    const field = (user && user.role_field || '').toLowerCase();
    const score = (p) => (field && p.roles.some((r) => field.includes(r.title.toLowerCase()) || r.title.toLowerCase().includes(field.split(' ')[0])) ? 1 : 0);
    projects.sort((a, b) => score(b) - score(a));
    $('#count').textContent = `${projects.length} project${projects.length === 1 ? '' : 's'}`;
    grid.innerHTML = projects.length
      ? projects
          .map(
            (p) => `<div class="open-card">${projectCard(p)}
              <div class="roles">${p.roles.length ? roleTags(p, score) : '<span class="tiny muted">No open roles right now</span>'}</div></div>`
          )
          .join('')
      : `<div style="grid-column:1/-1">${emptyState('compass', q ? 'No matches' : 'Nothing here yet', q ? 'Try a different search.' : 'No public projects in this category yet.')}</div>`;
  } catch (e) {
    handleError(e);
  }
}

$$('[data-cat]').forEach((b) =>
  b.addEventListener('click', () => {
    cat = b.dataset.cat;
    $$('[data-cat]').forEach((x) => x.classList.toggle('active', x === b));
    history.replaceState(null, '', cat === 'all' ? location.pathname : `?category=${encodeURIComponent(cat)}`);
    load();
  })
);
let t;
$('#disc-q').addEventListener('input', (e) => {
  clearTimeout(t);
  t = setTimeout(() => {
    q = e.target.value.trim();
    load();
  }, 200);
});
load();
