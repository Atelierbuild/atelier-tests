import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, params, emptyState, handleError, attachMic } from '../ui.js';
import { galleryProjectCard, creatorCard, workCard } from '../gallery-cards.js';
import { openWorkEditor, openWorkMenu, KINDS } from '../works-ui.js';

const user = await mountShell({ active: 'gallery', publicPage: true, rail: true });
const TABS = {
  wall: { label: 'Gallery', icon: 'image', title: 'Gallery', sub: 'Finished work from the community: paintings, drawings, films, designs and finished projects', ph: 'Search titles, tools or creators' },
  projects: { label: 'In progress', icon: 'layers', title: 'Projects in progress', sub: 'See what teams are making right now', ph: 'Search field or project name' },
  creators: { label: 'Creators', icon: 'users', title: 'Creators', sub: 'Find collaborators for your next project', ph: 'Search field or creator name' },
  mine: { label: 'Your Gallery', icon: 'user', title: 'Your Gallery', sub: 'Your work, your projects and everything you’ve saved', ph: 'Filter your gallery' },
};
let tab = TABS[params().tab] ? params().tab : 'wall';
if (tab === 'mine' && !user) tab = 'wall';
let q = '';
let kind = '';
let sort = 'new';

const content = $('#content');
content.classList.add('with-subnav', 'gallery-page');
content.innerHTML = `
  <aside class="subnav" aria-label="Gallery views">
    <div class="sb-label" style="padding:0 10px 10px">Gallery</div>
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
    <header class="gal-head"><h1 id="gal-title"></h1><p class="muted mt-8" id="gal-sub"></p>
      ${user ? `<button class="btn btn-dark btn-sm mt-16" id="share-work">${icon('plus', 'icon-sm')} Share your work</button>` : `<a class="btn btn-dark btn-sm mt-16" href="/login.html?mode=signup">${icon('plus', 'icon-sm')} Share your work</a>`}</header>
    <form class="composer gal-search" id="gal-form" role="search">
      <input id="gal-q" aria-label="Search gallery">
      <div class="composer-actions"><span></span><span class="row gap-8"><button type="button" class="mic-btn" id="gal-mic" aria-label="Search by voice" style="background:transparent;color:var(--text-muted)">${icon('mic', 'icon-sm')}</button><button class="btn btn-light btn-sm">Search</button></span></div>
    </form>
    <div id="gal-body"></div>
  </section>`;

attachMic($('#gal-mic'), $('#gal-q'));

const wallSkeleton = `<div class="work-wall">${[260, 200, 320, 220, 280, 240].map((h) => `<div class="skeleton" style="height:${h}px;margin-bottom:18px"></div>`).join('')}</div>`;
const filters = () => `
  <div class="wall-bar">
    <div class="chip-row" role="group" aria-label="Type of work">
      <button class="chip${kind === '' ? ' on' : ''}" data-kind="">All</button>
      <button class="chip${kind === 'projects' ? ' on' : ''}" data-kind="projects">Finished projects</button>
      ${KINDS.map((k) => `<button class="chip${kind === k ? ' on' : ''}" data-kind="${esc(k)}">${esc(k)}</button>`).join('')}
    </div>
    <div class="tabs seg" role="tablist" aria-label="Sort">
      <button class="tab${sort === 'new' ? ' active' : ''}" data-sort="new">Newest</button>
      <button class="tab${sort === 'popular' ? ' active' : ''}" data-sort="popular">Popular</button>
    </div>
  </div>`;

function bindWall(body) {
  body.querySelectorAll('[data-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      kind = b.dataset.kind;
      render();
    })
  );
  body.querySelectorAll('[data-sort]').forEach((b) =>
    b.addEventListener('click', () => {
      sort = b.dataset.sort;
      render();
    })
  );
}

// Owner ⋯ menus on work cards.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-work-menu]');
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  openWorkMenu(b, b.dataset.workMenu, () => render());
});

async function render() {
  const t = TABS[tab];
  $$('[data-tab]').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  $('#gal-title').textContent = t.title;
  $('#gal-sub').textContent = t.sub;
  $('#gal-q').placeholder = t.ph;
  const body = $('#gal-body');
  body.innerHTML = tab === 'wall' ? filters() + wallSkeleton : `<div class="gal-grid">${'<div class="skeleton" style="aspect-ratio:4/3"></div>'.repeat(4)}</div>`;
  if (tab === 'wall') bindWall(body);
  try {
    if (tab === 'wall') {
      const qs = `q=${encodeURIComponent(q)}&sort=${sort}`;
      const [w, p] = await Promise.all([
        kind === 'projects' ? { works: [] } : api.get(`/works?${qs}&kind=${encodeURIComponent(kind)}`),
        kind === '' || kind === 'projects' ? api.get(`/gallery/projects?status=finished&${qs}`) : { projects: [] },
      ]);
      const works = w.works;
      const finished = p.projects;
      const mine = (x) => user && x.owner && x.owner.id === user.id;
      body.innerHTML =
        filters() +
        (finished.length
          ? `<div class="gal-section"><div class="section-head"><h2 class="h3">Finished projects</h2><span class="small muted">Made by teams on Atelier</span></div>
              <div class="gal-grid">${finished.map((x) => galleryProjectCard(x, { publicLink: true })).join('')}</div></div>`
          : '') +
        (works.length
          ? `<div class="gal-section">${finished.length ? `<div class="section-head"><h2 class="h3">Works</h2><span class="small muted">Shared by creators, solo or together</span></div>` : ''}
              <div class="work-wall">${works.map((x) => workCard(x, { owner: mine(x) })).join('')}</div></div>`
          : '') +
        (!works.length && !finished.length
          ? emptyState('image', q || kind ? 'Nothing matches yet' : 'The walls are empty', q || kind ? 'Try another type or search.' : 'Be the first to share a finished piece.')
          : '');
      bindWall(body);
    } else if (tab === 'projects') {
      const { projects } = await api.get('/gallery/projects?status=active&q=' + encodeURIComponent(q));
      body.innerHTML = `<div class="section-head"><h2 class="h3">Projects</h2><a class="section-link" href="/discover.html">Open roles ${icon('chevronRight', 'icon-sm')}</a></div>` +
        (projects.length ? `<div class="gal-grid">${projects.map((x) => galleryProjectCard(x)).join('')}</div>` : emptyState('search', 'No projects found', 'Try another field or name.'));
    } else if (tab === 'creators') {
      const { creators } = await api.get('/gallery/creators?q=' + encodeURIComponent(q));
      body.innerHTML = `<div class="section-head"><h2 class="h3">Creators</h2><span class="small muted">Covers show each creator’s two most viewed pieces</span></div>` +
        (creators.length ? `<div class="gal-grid">${creators.map(creatorCard).join('')}</div>` : emptyState('search', 'No creators found', 'Try a field like “Cinematography”.'));
    } else {
      const [{ projects, saved }, prof] = await Promise.all([api.get('/gallery/mine'), api.get(`/users/${encodeURIComponent(user.handle)}`)]);
      const f = (list, key = 'name') => list.filter((p) => !q || (p[key] || '').toLowerCase().includes(q.toLowerCase()));
      const works = f(prof.works, 'title');
      const pub = projects.filter((p) => p.is_public).length + prof.works.filter((w) => w.is_public).length;
      const publicUrl = `/profile.html?u=${encodeURIComponent(user.handle)}&view=public`;
      body.innerHTML = `
        <a class="public-card" href="${publicUrl}">
          <span class="pc-icon">${icon('globe')}</span>
          <span class="grow"><strong>See your gallery as the public does</strong>
            <span>${pub} piece${pub === 1 ? ' is' : 's are'} visible to visitors on your profile.</span></span>
          <span class="btn btn-dark btn-sm">${icon('eye', 'icon-sm')} Public view</span>
        </a>
        <div class="gal-section"><div class="section-head"><h2 class="h3">Your work</h2><button class="section-link" id="add-work-2">${icon('plus', 'icon-sm')} Add work</button></div>
          ${works.length ? `<div class="work-wall">${works.map((x) => workCard(x, { owner: !x.credit_role, showRole: true })).join('')}</div>` : emptyState('image', 'No work shared yet', 'Add finished pieces, including work you made outside Atelier.')}</div>
        <div class="gal-section"><div class="section-head"><h2 class="h3">Your projects</h2><a class="section-link" href="/new-project.html">${icon('plus', 'icon-sm')} New project</a></div>
          ${f(projects).length ? `<div class="gal-grid">${f(projects).map((x) => galleryProjectCard(x)).join('')}</div>` : emptyState('folder', 'No projects yet', 'Projects you create or join appear here.')}</div>
        <div class="gal-section"><div class="section-head"><h2 class="h3">Saved</h2></div>
          ${f(saved).length ? `<div class="gal-grid">${f(saved).map((x) => galleryProjectCard(x)).join('')}</div>` : emptyState('bookmark', 'Nothing saved yet', 'Save public projects you love from their preview page.')}</div>`;
      $('#add-work-2').addEventListener('click', () => openWorkEditor(null, () => render()));
    }
  } catch (e) {
    handleError(e);
  }
}

$('#share-work')?.addEventListener('click', () =>
  openWorkEditor(null, (w) => {
    if (w) location.href = `/work.html?id=${w.id}`;
  })
);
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
