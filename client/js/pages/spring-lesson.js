import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, params, emptyState, toast, handleError, isDev } from '../ui.js';
import { academyNav, levelChip } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
const id = Number(params().id);

function videoCard(r) {
  const ext = r.kind !== 'video';
  return `<a class="video-card" href="${esc(r.href)}" ${ext ? 'target="_blank" rel="noopener"' : ''}>
    <div class="video-thumb ${r.thumb ? '' : 'g-' + esc(r.gradient)}" ${r.thumb ? `style="background-image:url('${esc(r.thumb)}')"` : ''}>
      <span class="video-play">${icon(ext ? 'search' : 'play')}</span>
      ${ext ? `<span class="video-tag">${icon('external', 'icon-sm')} Find on YouTube</span>` : '<span class="video-tag">Free · YouTube</span>'}
    </div>
    <div class="lesson-body"><strong class="clamp-2">${esc(r.title)}</strong><p>${esc(r.channel || (ext ? 'Opens YouTube search' : 'YouTube'))}</p></div>
  </a>`;
}

function projectRow(p) {
  return `<a class="related-row" href="/public.html?id=${p.id}">
    <span class="related-art ${p.cover_url ? '' : 'g-' + esc(p.gradient)}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}></span>
    <span class="grow"><strong>${esc(p.name)}</strong>${p.finished ? ' <span class="tag">Finished</span>' : ''}
      <span class="small muted">${esc(p.type || p.category || '')}${p.matches.length ? ` · Tasks like this: ${p.matches.map(esc).join(', ')}` : ''}</span></span>
    ${icon('chevronRight', 'icon-sm')}</a>`;
}

async function render() {
  const { lesson, field, siblings, resources, related, courses, videos } = await api.get(`/spring/lessons/${id}`);
  const { lessons } = await api.get(`/spring/fields/${field.slug}`);
  document.title = `${lesson.title} · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring.html">Spring</a>${icon('chevronRight')}<a href="/spring-field.html?f=${esc(field.slug)}">${esc(field.name)}</a>${icon('chevronRight')}<span class="current">${esc(lesson.title)}</span>`;
  const idx = siblings.findIndex((s) => s.id === id);
  const next = siblings[idx + 1];
  const firstVideo = resources.find((r) => r.kind === 'video');
  $('#content').innerHTML = `
  <div class="academy">
    ${academyNav(field, lessons, id)}
    <div class="academy-main">
      <section class="learn-hero">
        <div class="eyebrow">Spring · ${esc(field.name)} · Lesson ${idx + 1}</div>
        <h1>${esc(lesson.title)}</h1>
        <p class="learn-sub">${esc(lesson.summary)}</p>
        ${lesson.topics.length ? `<div class="topic-row">${levelChip(lesson.level)}${lesson.topics.map((t) => `<span class="topic">${esc(t)}</span>`).join('')}</div>` : `<div class="topic-row">${levelChip(lesson.level)}</div>`}
        <div class="chips">
          ${firstVideo ? `<a class="chip chip-solid" href="${firstVideo.href}">${icon('play', 'icon-sm')} Start watching</a>` : ''}
          ${currentUser ? `<button class="chip${lesson.completed ? ' active' : ''}" id="complete">${icon(lesson.completed ? 'checkCircle' : 'check', 'icon-sm')} ${lesson.completed ? 'Completed' : 'Mark complete'}</button>` : ''}
          ${next ? `<a class="chip" href="/spring-lesson.html?id=${next.id}">Next: ${esc(next.title)} ${icon('arrowRight', 'icon-sm')}</a>` : ''}
        </div>
      </section>

      ${
        lesson.outcomes.length || lesson.project
          ? `<div class="lesson-brief mt-24">
              ${lesson.outcomes.length ? `<div><h2 class="h3">By the end you can</h2><ul class="outcomes">${lesson.outcomes.map((o) => `<li>${icon('check', 'icon-sm')}<span>${esc(o)}</span></li>`).join('')}</ul></div>` : ''}
              ${lesson.project ? `<div class="exercise"><span class="eyebrow">Practice</span><p>${esc(lesson.project)}</p><a class="small" href="/spring-field.html?f=${esc(field.slug)}#stage-${esc(lesson.level)}">See this stage’s deliverables ${icon('arrowRight', 'icon-sm')}</a></div>` : ''}
            </div>`
          : ''
      }
      <div class="section-head mt-24" id="resources"><h2 class="h3">Videos</h2><span class="small muted">${resources.length} free video${resources.length === 1 ? '' : 's'}</span></div>
      ${videos === 'search' ? `<p class="tiny muted" style="margin:-6px 0 12px">Each one opens a YouTube search for the topic in a new tab.${isDev ? ' (Add a YouTube API key to the server to play videos inside Atelier.)' : ''}</p>` : ''}
      <div class="lesson-grid">${resources.map(videoCard).join('')}</div>

      <div class="section-head mt-24"><h2 class="h3">Free courses on this</h2></div>
      <div class="course-links">${courses.map((c) => `<a class="chip" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)} ${icon('external', 'icon-sm')}</a>`).join('')}</div>

      <div class="section-head mt-24"><h2 class="h3">Related projects</h2><span class="small muted">Projects with phases and tasks like this lesson</span></div>
      ${related.length ? `<div class="related-list">${related.map(projectRow).join('')}</div>` : emptyState('film', 'No matching projects yet', 'When a public project has tasks like this lesson, it shows here.')}
    </div>
  </div>`;
  $('#complete')?.addEventListener('click', async () => {
    try {
      const { completed, me } = await api.post(`/spring/lessons/${id}/complete`);
      toast(completed ? `Lesson complete. Your level: ${me.level[0].toUpperCase() + me.level.slice(1)}` : 'Marked as not complete');
      render();
    } catch (e) {
      handleError(e);
    }
  });
}

render().catch(() => {
  $('#content').innerHTML = emptyState('cap', 'Lesson not found', '', `<a class="btn btn-dark btn-sm mt-8" href="/spring.html">Back to Spring</a>`);
});
