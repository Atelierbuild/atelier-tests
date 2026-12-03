import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, params, emptyState, handleError, attachMic } from '../ui.js';
import { galleryProjectCard, creatorCard } from '../gallery-cards.js';

const user = await mountShell({ active: 'gallery', publicPage: true, rail: true });
const TABS = {
  projects: { label: 'Projects', icon: 'plus', title: 'Work in progress', sub: 'Find inspiration and connect', ph: 'Search field or project name' },
  creators: { label: 'Creators', icon: 'connector', title: 'The people', sub: 'Find collaborators for your next project', ph: 'Search field or creator name' },
  mine: { label: 'Yours', icon: 'clock', title: 'Your gallery', sub: 'Your projects and everything you’ve saved', ph: 'Filter your gallery' },
};
let tab = TABS[params().tab] ? params().tab : 'projects';
if (tab === 'mine' && !user) tab = 'projects';
let q = '';

const content = $('#content');
content.innerHTML = `
  <section class="reveal" style="max-width:1100px;margin:0 auto;width:100%">
    <header class="gal-head"><div class="eyebrow">Gallery</div><h1 id="gal-title" class="mt-8"></h1><p class="muted mt-8" id="gal-sub"></p></header>
    <nav class="tabs gal-tabs" aria-label="Gallery views">${Object.entries(TABS)
      .filter(([k]) => k !== 'mine' || user)
      .map(([k, t]) => `<a class="tab" href="?tab=${k}" data-tab="${k}">${t.label}</a>`)
      .join('')}</nav>
    <form class="composer gal-search" id="gal-form" role="search">
      <input id="gal-q" aria-label="Search gallery">
      <div class="composer-actions"><span class="hint">Search by field, project or person</span><span class="row gap-8"><button type="button" class="mic-btn" id="gal-mic" aria-label="Search by voice">${icon('mic', 'icon-sm')}</button><button class="btn btn-dark btn-sm">${icon('search', 'icon-sm')} Search</button></span></div>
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
      body.innerHTML = `<div class="section-head"><h2 class="section-title">${projects.length} projects</h2><a class="section-link" href="/discover.html">See open roles ${icon('chevronRight', 'icon-sm')}</a></div>` +
        (projects.length ? `<div class="gal-grid stagger">${projects.map(galleryProjectCard).join('')}</div>` : emptyState('search', 'No projects found', 'Try another field or name.'));
    } else if (tab === 'creators') {
      const { creators } = await api.get('/gallery/creators?q=' + encodeURIComponent(q));
      body.innerHTML = `<div class="section-head"><h2 class="section-title">${creators.length} creators</h2></div>` +
        (creators.length ? `<div class="gal-grid stagger">${creators.map(creatorCard).join('')}</div>` : emptyState('search', 'No creators found', 'Try a field like “Cinematography”.'));
    } else {
      const { projects, saved } = await api.get('/gallery/mine');
      const f = (list) => list.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
      body.innerHTML = `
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
