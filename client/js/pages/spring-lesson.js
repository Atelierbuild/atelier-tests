import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, emptyState, toast, handleError, openModal } from '../ui.js';
import { academyNav } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
const id = Number(params().id);

async function render() {
  const { lesson, field, siblings, resources, related } = await api.get(`/spring/lessons/${id}`);
  const { lessons } = await api.get(`/spring/fields/${field.slug}`);
  document.title = `${lesson.title} · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring.html">Help Center</a>${icon('chevronRight')}<a href="/spring-field.html?f=${esc(field.slug)}">Academy</a>${icon('chevronRight')}<span class="current">${esc(lesson.title)}</span>`;
  const idx = siblings.findIndex((s) => s.id === id);
  const next = siblings[idx + 1];
  const card = (r, i) => `<button class="lesson-card" data-res="${i}" style="text-align:left">
      <div class="lesson-art g-${esc(r.gradient)}"><span>${icon('video', 'icon-sm')}</span><span class="main">${icon('play')}</span><span>${icon('refresh', 'icon-sm')}</span></div>
      <div class="lesson-body"><strong>${esc(r.title)}</strong><p>${esc(r.author)}</p></div></button>`;
  $('#content').innerHTML = `
  <div class="academy">
    ${academyNav(field, lessons, id)}
    <div class="academy-main">
      <section class="learn-hero">
        <div class="eyebrow">Spring</div>
        <h1>${esc(lesson.title)}</h1>
        <p class="muted small mt-8" style="position:relative;z-index:1">${esc(lesson.summary)}</p>
        <p class="small mt-16" style="position:relative;z-index:1"><strong>Complete projects to move to the next phase</strong></p>
        <div class="chips">
          ${currentUser ? `<button class="chip${lesson.completed ? ' active' : ''}" id="complete">${icon(lesson.completed ? 'checkCircle' : 'check', 'icon-sm')} ${lesson.completed ? 'Completed' : 'Mark complete'}</button>` : ''}
          <a class="chip" href="#resources">${icon('play', 'icon-sm')} Tutorials</a>
          <a class="chip" href="/help.html#webinars">${icon('video', 'icon-sm')} Webinars</a>
          ${next ? `<a class="chip" href="/spring-lesson.html?id=${next.id}">Next: ${esc(next.title)} ${icon('arrowRight', 'icon-sm')}</a>` : ''}
        </div>
      </section>
      <div class="section-head mt-24" id="resources"><h2 class="h3">Resources</h2><span class="small muted">${lesson.video_count} videos</span></div>
      <div class="lesson-grid">${resources.map(card).join('')}</div>
      <div class="section-head mt-24"><h2 class="h3">Related projects</h2><a class="section-link" href="/discover.html">Explore ${icon('chevronRight', 'icon-sm')}</a></div>
      ${related.length ? `<div class="lesson-grid">${related.map((p) => `<a class="lesson-card" href="/public.html?id=${p.id}"><div class="lesson-art g-${esc(p.gradient)}"><span class="main">${icon('film')}</span></div><div class="lesson-body"><strong>${esc(p.name)}</strong><p>${esc(p.type)}</p></div></a>`).join('')}</div>` : emptyState('film', 'No related projects yet', '')}
    </div>
  </div>`;
  $$('[data-res]').forEach((b) =>
    b.addEventListener('click', () => {
      const r = resources[+b.dataset.res];
      if (r.url) return window.open(r.url, '_blank', 'noopener');
      openModal({
        title: r.title,
        subtitle: r.author,
        confirm: 'Close',
        cancel: '',
        body: `<div class="lesson-art g-${esc(r.gradient)}" style="height:220px;border-radius:14px"><span class="main">${icon('play')}</span></div>
          <p class="placeholder-note" style="font-size:12px;color:var(--text-muted);margin-top:4px">Video lessons are placeholders in this build. Add a video URL to each resource in the database to make them play.</p>`,
      });
    })
  );
  const c = $('#complete');
  c &&
    c.addEventListener('click', async () => {
      try {
        const { completed } = await api.post(`/spring/lessons/${id}/complete`);
        toast(completed ? 'Lesson complete, nice!' : 'Marked as not complete');
        render();
      } catch (e) {
        handleError(e);
      }
    });
}

render().catch(() => {
  $('#content').innerHTML = emptyState('cap', 'Lesson not found', '', `<a class="btn btn-dark btn-sm mt-8" href="/spring.html">Back to Spring</a>`);
});
