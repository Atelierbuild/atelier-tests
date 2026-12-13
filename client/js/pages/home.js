import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, openPalette } from '../layout.js';
import { $, $$, esc, emptyState, watchRails, handleError, timeAgo } from '../ui.js';
import { posterSvg } from '../poster-art.js';
import { dossierPreviewSvg } from '../dossier-preview.js';

const user = await mountShell({ active: 'home', offer: true });

const now = new Date();
const hour = now.getHours();
const firstName = (user && user.name ? user.name.split(' ')[0] : '') || 'there';
// Phones get their own quick actions: a short swipeable row instead of the desktop tool grid.
const QUICK = [
  ['Storm', 'zap', '/storm.html', '#8b5cf6'],
  ['New project', 'plus', '/new-project.html', '#ec4899'],
  ['My tasks', 'checkCircle', '/projects.html?view=upcoming', '#10b981'],
  ['Explore', 'compass', '/discover.html', '#3b82f6'],
  ['Spring', 'cap', '/spring.html', '#f59e0b'],
  ['Creators', 'users', '/gallery.html?tab=creators', '#14b8a6'],
];
const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

// Tool tiles (pastel tile, coloured icon, bold label)
const TOOLS = [
  ['Storm', 'zap', '/storm.html', '#efeafe', '#7c5cdb'],
  ['Project', 'folder', '/new-project.html', '#e9edfd', '#4f63d8'],
  ['Tasks', 'checkCircle', '/projects.html?view=upcoming', '#e5f4ee', '#1f8a62'],
  ['Messages', 'chat', '/conversations.html', '#e4f3f4', '#227f86'],
  ['Gallery', 'image', '/gallery.html', '#fbeaea', '#c2554f'],
  ['Explore', 'compass', '/discover.html', '#e8f5e9', '#3f8f4f', true],
  ['Spring', 'cap', '/spring.html', '#f5efe8', '#9a6b3f'],
  ['Creators', 'users', '/gallery.html?tab=creators', '#f0f0f1', '#3f3f46'],
];

const content = $('#content');
content.classList.add('home');
content.innerHTML = `
  <section class="hero">
    <p class="m-date">${now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <h1 class="m-hi">${greeting},<br>${esc(firstName)}</h1>
    <h1 class="d-hi">${greeting} ${esc(firstName)}, start creating!</h1>
    <button class="home-search" id="home-search" aria-label="Search Atelier">
      ${icon('search')}<span class="grow">Ask Atelier or jump to a project, task or person</span><span class="kbd">⌘ K</span>
    </button>
  </section>

  <nav class="tools" aria-label="Tools">
    ${TOOLS.map(([l, i, h, bg, ink, isNew]) => `<a class="tool" href="${h}"><span class="tile" style="--tile:${bg};--ink-tile:${ink}">${icon(i)}</span><span>${l}${isNew ? '<span class="new">New</span>' : ''}</span></a>`).join('')}
    <button class="tool all" id="all-tools"><span class="tile">${icon('grid')}</span><span>All tools</span></button>
  </nav>

  <nav class="m-quick" aria-label="Quick actions">
    ${QUICK.map(([l, i, h, c]) => `<a href="${h}" style="--q:${c}"><span class="q-ic">${icon(i)}</span><span>${l}</span></a>`).join('')}
    <button type="button" id="m-all-tools" style="--q:var(--text-muted)"><span class="q-ic">${icon('grid')}</span><span>More</span></button>
  </nav>
  <div id="m-continue"></div>

  <div id="home-invites"></div>

  ${
    localStorage.getItem('atelier.strip.dismissed')
      ? ''
      : `<div class="strip" id="strip">
          <strong>Get more from Atelier</strong>
          <a href="/discover.html"><span class="bubble">${icon('compass', 'icon-sm')}</span>Open roles ${icon('external', 'go')}</a>
          <a href="/gallery.html?tab=creators&role=all"><span class="bubble">${icon('userPlus', 'icon-sm')}</span>Find people ${icon('external', 'go')}</a>
          <a href="/spring.html"><span class="bubble">${icon('cap', 'icon-sm')}</span>Spring Academy ${icon('external', 'go')}</a>
          <a href="/help.html#shortcuts"><span class="bubble">${icon('keyboard', 'icon-sm')}</span>Shortcuts ${icon('external', 'go')}</a>
          <a href="/help.html"><span class="bubble">${icon('help', 'icon-sm')}</span>Help ${icon('external', 'go')}</a>
          <button class="icon-btn" id="strip-close" aria-label="Dismiss">${icon('x')}</button>
        </div>`
  }

  <div class="duo">
    <section class="box" aria-labelledby="p-title">
      <div class="box-head"><a class="title" id="p-title" href="/projects.html">Projects ${icon('chevronRight', 'icon-sm')}</a><a class="add-btn" href="/new-project.html" aria-label="New project">${icon('plus', 'icon-sm')}</a></div>
      <div class="rail-wrap"><div class="rail" id="home-projects"><div class="skeleton" style="aspect-ratio:1;border-radius:16px"></div><div class="skeleton" style="aspect-ratio:1;border-radius:16px"></div></div></div>
    </section>
    <section class="box" aria-labelledby="d-title">
      <div class="box-head"><a class="title" id="d-title" href="/projects.html?view=upcoming">Dossiers ${icon('chevronRight', 'icon-sm')}</a><a class="add-btn" href="/projects.html?view=upcoming" aria-label="Open a task">${icon('plus', 'icon-sm')}</a></div>
      <div class="rail-wrap"><div class="rail" id="home-dossiers"><div class="skeleton" style="aspect-ratio:1.15;border-radius:16px"></div><div class="skeleton" style="aspect-ratio:1.15;border-radius:16px"></div></div></div>
    </section>
  </div>

  <div class="mywork"><a href="/projects.html?view=upcoming">My work ${icon('chevronRight', 'icon-sm')}</a></div>

  <div class="feed-head">
    <div class="feed-tabs" id="feed-tabs" role="tablist">
      ${[['all', 'What’s new'], ['Film', 'Film & TV'], ['Visual Art', 'Visual Art'], ['Technology', 'Technology'], ['spring', 'Academy']]
        .map(([k, l], i) => `<button class="${i ? '' : 'active'}" role="tab" data-feed="${k}">${l}</button>`)
        .join('')}
    </div>
    <a class="explore" href="/discover.html">Explore all ${icon('chevronRight', 'icon-sm')}</a>
  </div>
  <div class="feed-wrap"><div class="rail feed" id="feed"><div class="skeleton" style="aspect-ratio:16/9;border-radius:20px"></div><div class="skeleton" style="aspect-ratio:16/9;border-radius:20px"></div></div></div>
  <div class="feed-controls"><span class="grow"></span><div class="dots" id="feed-dots"></div><span class="grow arrows"><button class="arrow" id="feed-prev" aria-label="Previous">${icon('chevronLeft')}</button><button class="arrow" id="feed-next" aria-label="Next">${icon('chevronRight')}</button></span></div>
`;

$('#home-search').addEventListener('click', () => openPalette());
$('#all-tools').addEventListener('click', () => openPalette());
$('#m-all-tools').addEventListener('click', () => openPalette());
$('#strip-close')?.addEventListener('click', () => {
  localStorage.setItem('atelier.strip.dismissed', '1');
  $('#strip').remove();
});

// Invitations waiting for you: answer them right from Home.
async function loadInvites() {
  try {
    const { invites } = await api.get('/invites');
    if (!invites.length) return;
    $('#home-invites').innerHTML = `<section class="inv-strip" aria-label="Invitations">
      ${invites
        .slice(0, 3)
        .map(
          (i) => `<a class="inv-item" href="/invite.html?id=${i.id}">
            <span class="inv-dot g-${esc(i.project.gradient || 'plum')}"></span>
            <span class="grow"><strong>${esc(i.from.name)}</strong> asked you to join <strong>${esc(i.project.name)}</strong> as ${esc(i.role_title)}</span>
            <span class="btn btn-dark btn-sm">View</span></a>`
        )
        .join('')}
      ${invites.length > 3 ? `<p class="small muted">+${invites.length - 3} more in your notifications</p>` : ''}
    </section>`;
  } catch {
    /* Home still works without them */
  }
}
loadInvites();

async function loadPanels() {
  try {
    const [{ projects }, { tasks }] = await Promise.all([api.get('/projects'), api.get('/tasks/pending?preview=1')]);
    // An empty panel shows one centred message; the list stays in the page (hidden) so the
    // panel can refresh either way when you come back to Home.
    const setEmpty = (railId, empty) => {
      const wrap = $('#' + railId).closest('.rail-wrap');
      wrap.parentElement.querySelector('.box-empty')?.remove();
      wrap.hidden = !!empty;
      if (!empty) return;
      const [ic, title, text, href, label] = empty;
      wrap.insertAdjacentHTML(
        'afterend',
        `<div class="box-empty">
          <span class="box-empty-icon">${icon(ic)}</span>
          <strong>${title}</strong><span>${text}</span>
          <a class="btn btn-soft btn-sm" href="${href}">${label}</a></div>`
      );
    };
    const boxEmpty = (railId, ...empty) => setEmpty(railId, empty);

    if (!projects.length) {
      boxEmpty('home-projects', 'folder', 'Start your first project', 'Plan it, invite your team and keep every task in one place.', '/new-project.html', `${icon('plus', 'icon-sm')} New project`);
    } else {
      setEmpty('home-projects', null);
      $('#home-projects').innerHTML =
        projects
        .map(
          (p) => `<a class="proj-sq ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" href="/project.html?id=${p.id}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}>
            <span class="lock" title="${p.is_public ? 'Public' : 'Private'}">${icon(p.is_public ? 'globe' : 'lock')}</span>
            <span><strong>${esc(p.name)}</strong><br><span class="count">${p.stats.tasks - p.stats.done} open task${p.stats.tasks - p.stats.done === 1 ? '' : 's'}</span></span></a>`
        )
        .join('') + `<a class="sq-new" href="/new-project.html"><span>${icon('plus')}New project</span></a>`;
    }

    // Dossiers: tasks with a canvas first, most recently touched first
    const withCanvas = tasks.filter((t) => t.dossier_initialized).sort((a, b) => (b.dossier_updated_at > a.dossier_updated_at ? 1 : -1));
    const rest = tasks.filter((t) => !t.dossier_initialized);
    const list = [...withCanvas, ...rest].slice(0, 8);
    const last = withCanvas[0];
    $('#m-continue').innerHTML = last
      ? `<div class="m-sec-head"><h2>Pick up where you left off</h2></div>
         <a class="m-continue" href="/dossier.html?task=${last.id}">
           <div class="m-cont-preview">${dossierPreviewSvg(last.preview)}</div>
           <div class="m-cont-meta"><span class="grow"><strong>${esc(last.title)}</strong>
             <span><span class="m-dot" style="background:${esc(last.project?.color || 'var(--pink)')}"></span>${esc(last.project?.name || '')} · ${timeAgo(last.dossier_updated_at)}</span></span>
             <span class="m-cont-go">${icon('chevronRight')}</span></div>
         </a>`
      : '';
    if (!list.length) {
      boxEmpty(
        'home-dossiers',
        'layers',
        'No dossiers yet',
        projects.length ? 'Each task gets a canvas for notes, references and drafts. Open a task to start one.' : 'Once you have tasks, each one gets a canvas for notes, references and drafts.',
        projects.length ? '/projects.html?view=upcoming' : '/new-project.html',
        projects.length ? 'Open my tasks' : 'Create a project first'
      );
    } else {
      setEmpty('home-dossiers', null);
      $('#home-dossiers').innerHTML = list
          .map(
            (t) => `<a class="dossier-card" href="/dossier.html?task=${t.id}">
              <div class="preview">${t.dossier_initialized ? dossierPreviewSvg(t.preview) : `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--text-faint);font-size:12px">Not started</div>`}</div>
              <div class="meta"><span>${esc(t.title)}</span><span>${t.dossier_initialized ? timeAgo(t.dossier_updated_at) : 'New'}</span></div></a>`
          )
          .join('');
    }
    watchRails(content);
  } catch (e) {
    handleError(e);
  }
}

const FEATURE_BLURB = {
  Film: 'Now casting and crewing',
  'Visual Art': 'Looking for collaborators',
  Technology: 'Building in the open',
};

const LABEL = { Film: 'Film & TV', 'Visual Art': 'Visual Art', Technology: 'Technology' };

async function loadFeed(kind = 'all') {
  const feed = $('#feed');
  try {
    if (kind === 'spring') {
      const { fields } = await api.get('/spring/fields');
      feed.innerHTML = fields
        .slice(0, 8)
        .map(
          (f, i) => `<article class="feature">${posterSvg(i * 31 + 5, f.gradient, i % 3 === 0 ? 'Film' : i % 3 === 1 ? 'Visual Art' : 'Technology')}
            <span class="tag">${icon('cap', 'icon-sm')} Academy</span>
            <div><h3>Learn ${esc(f.name)}</h3><a class="btn" href="/spring-field.html?f=${esc(f.slug)}">Start learning</a></div></article>`
        )
        .join('');
    } else {
      const { projects } = await api.get('/discover?category=' + encodeURIComponent(kind));
      feed.innerHTML = projects.length
        ? projects
            .map(
              (p) => `<article class="feature">${p.cover_url ? `<img class="poster" src="${esc(p.cover_url)}" alt="">` : posterSvg(p.id * 13, p.gradient, p.category)}
                <span class="tag">${icon('sparkles', 'icon-sm')} ${kind === 'all' ? 'What’s new' : esc(LABEL[p.category] || p.category)}</span>
                <div><h3>${esc(p.name)}</h3><p>${esc(p.logline || p.team_name)}</p>
                <a class="btn" href="/public.html?id=${p.id}">${p.roles && p.roles.length ? `See ${p.roles.length} open role${p.roles.length === 1 ? '' : 's'}` : 'Open preview'}</a></div></article>`
            )
            .join('')
        : `<div style="width:100%">${emptyState('compass', 'Nothing here yet', 'No public projects in this category.')}</div>`;
    }
    feed.scrollLeft = 0;
    setupCarousel();
  } catch (e) {
    handleError(e);
  }
}

function setupCarousel() {
  const feed = $('#feed');
  const cards = [...feed.querySelectorAll('.feature')];
  const dots = $('#feed-dots');
  dots.innerHTML = cards.map((_, i) => `<button class="dot${i ? '' : ' on'}" data-i="${i}" aria-label="Go to card ${i + 1}"></button>`).join('');
  const step = () => (cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : feed.clientWidth);
  const update = () => {
    const i = Math.round(feed.scrollLeft / step());
    dots.querySelectorAll('.dot').forEach((d, n) => d.classList.toggle('on', n === Math.min(i, cards.length - 1)));
    $('#feed-prev').disabled = feed.scrollLeft < 4;
    $('#feed-next').disabled = feed.scrollLeft + feed.clientWidth > feed.scrollWidth - 4;
  };
  feed.onscroll = update;
  dots.onclick = (e) => {
    const d = e.target.closest('.dot');
    if (d) feed.scrollTo({ left: +d.dataset.i * step(), behavior: 'smooth' });
  };
  $('#feed-prev').onclick = () => feed.scrollBy({ left: -step(), behavior: 'smooth' });
  $('#feed-next').onclick = () => feed.scrollBy({ left: step(), behavior: 'smooth' });
  update();
}

$('#feed-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-feed]');
  if (!b) return;
  $$('#feed-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  loadFeed(b.dataset.feed);
});

loadPanels();
// Keep dossier thumbnails in step with the canvases: refresh when you come back
// from a dossier (back button) or return to this tab.
window.addEventListener('pageshow', (e) => e.persisted && loadPanels());
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (Date.now() - hiddenAt > 3000) loadPanels();
});
loadFeed();
