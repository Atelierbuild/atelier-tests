import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, params, emptyState, handleError, attachMic } from '../ui.js';
import { galleryProjectCard, creatorCard } from '../gallery-cards.js';

const user = await mountShell({ active: 'gallery', publicPage: true, rail: true });
const TABS = {
  projects: { label: 'Project Gallery', icon: 'plus', title: 'Gallery', sub: 'Find inspiration and connect', ph: 'Search field or project name' },
  creators: { label: 'Creator Gallery', icon: 'connector', title: 'Creators Gallery', sub: 'Find collaborators for your next project', ph: 'Search field or creator name' },
  mine: { label: 'Your Gallery', icon: 'clock', title: 'Your Gallery', sub: 'Your projects and everything you’ve saved', ph: 'Filter your gallery' },
};
let tab = TABS[params().tab] ? params().tab : 'projects';
if (tab === 'mine' && !user) tab = 'projects';
let q = '';

const content = $('#content');
content.classList.add('with-subnav', 'gallery-page');
content.innerHTML = `
  <aside class="subnav" aria-label="Gallery views">
    <div class="sb-label" style="padding:4px 10px 10px">Gallery</div>
    <nav class="stack gap-4">${Object.entries(TABS)
      .filter(([k]) => k !== 'mine' || user)
      .map(([k, t]) => `<a class="sb-link" href="?tab=${k}" data-tab="${k}">${icon(t.icon, 'icon-sm')}<span>${t.label}</span></a>`)
      .join('')}
      ${user ? `<a class="sb-link" href="/profile.html?u=${encodeURIComponent(user.handle)}&view=public">${icon('globe', 'icon-sm')}<span>Public view</span></a>` : ''}</nav>
    <nav class="stack gap-4" style="margin-top:auto">
      <a class="sb-link" href="/help.html#brand">${icon('pen', 'icon-sm')}<span>Brand kits</span></a>
      <a class="sb-link" href="/help.html">${icon('help', 'icon-sm')}<span>Help &amp; tutorial</span></a>
      <a class="sb-link" href="/help.html#shortcuts">${icon('keyboard', 'icon-sm')}<span>Keyboard shortcuts</span></a>
    </nav>
  </aside>
  <section class="subnav-body" style="max-width:1100px;margin:0 auto;width:100%">
    <header class="gal-head"><h1 id="gal-title"></h1><p class="muted mt-8" id="gal-sub"></p></header>
    <form class="composer gal-search" id="gal-form" role="search">
      <input id="gal-q" aria-label="Search gallery">
      <div class="composer-actions"><span></span><span class="row gap-8"><button type="button" class="mic-btn" id="gal-mic" aria-label="Search by voice" style="background:transparent;color:var(--text-muted)">${icon('mic', 'icon-sm')}</button><button class="btn btn-light btn-sm">Search</button></span></div>
    </form>
    <div id="gal-body"></div>
  </section>`;

attachMic($('#gal-mic'), $('#gal-q'));

async function render() {
  const t = TABS[tab];
  $$('[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  $('#gal-title').textContent = t.title;
  $('#gal-sub').textContent = t.sub;
  $('#gal-q').placeholder = t.ph;
  const body = $('#gal-body');
  body.innerHTML = `<div class="gal-grid">${'<div class="skeleton" style="aspect-ratio:4/3"></div>'.repeat(4)}</div>`;
  try {
    if (tab === 'projects') {
      const { projects } = await api.get('/gallery/projects?q=' + encodeURIComponent(q));
      body.innerHTML = `<div class="section-head"><h2 class="h3">Projects</h2><a class="section-link" href="/discover.html">Open roles ${icon('chevronRight', 'icon-sm')}</a></div>` +
        (projects.length ? `<div class="gal-grid">${projects.map(galleryProjectCard).join('')}</div>` : emptyState('search', 'No projects found', 'Try another field or name.'));
    } else if (tab === 'creators') {
      const { creators } = await api.get('/gallery/creators?q=' + encodeURIComponent(q));
      body.innerHTML = `<div class="section-head"><h2 class="h3">Creators</h2></div>` +
        (creators.length ? `<div class="gal-grid">${creators.map(creatorCard).join('')}</div>` : emptyState('search', 'No creators found', 'Try a field like “Cinematography”.'));
    } else {
      const { projects, saved } = await api.get('/gallery/mine');
      const f = (list) => list.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
      const pub = projects.filter((p) => p.is_public).length;
      const publicUrl = `/profile.html?u=${encodeURIComponent(user.handle)}&view=public`;
      body.innerHTML = `
        <a class="public-card" href="${publicUrl}">
          <span class="pc-icon">${icon('globe')}</span>
          <span class="grow"><strong>See your gallery as the public does</strong>
            <span>${pub} of ${projects.length} project${projects.length === 1 ? ' is' : 's are'} visible to visitors on your profile.</span></span>
          <span class="btn btn-dark btn-sm">${icon('eye', 'icon-sm')} Public view</span>
        </a>
        <div class="gal-section"><div class="section-head"><h2 class="h3">Your projects</h2><a class="section-link" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a></div>
          ${f(projects).length ? `<div class="gal-grid">${f(projects).map(galleryProjectCard).join('')}</div>` : emptyState('folder', 'No projects yet', 'Projects you create or join appear here.')}</div>
        <div class="gal-section"><div class="section-head"><h2 class="h3">Saved</h2></div>
          ${f(saved).length ? `<div class="gal-grid">${f(saved).map(galleryProjectCard).join('')}</div>` : emptyState('bookmark', 'Nothing saved yet', 'Save public projects you love from their preview page.')}</div>`;
    }
  } catch (e) {
    handleError(e);
  }
}

$$('[data-tab]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    tab = a.dataset.tab;
    q = '';
    $('#gal-q').value = '';
    history.replaceState(null, '', '?tab=' + tab);
    render();
  })
);
$('#gal-form').addEventListener('submit', (e) => {
  e.preventDefault();
  q = $('#gal-q').value.trim();
  render();
});
let t;
$('#gal-q').addEventListener('input', () => {
  clearTimeout(t);
  t = setTimeout(() => {
    q = $('#gal-q').value.trim();
    render();
  }, 250);
});
render();
