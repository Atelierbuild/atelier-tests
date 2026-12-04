// Watch a lesson video on its own page, as big as the screen allows.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, emptyState, toast, handleError } from '../ui.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
$('#content').classList.add('watch-page');

async function render(rid) {
  const d = await api.get(`/spring/resources/${rid}`);
  const { resource: r, lesson, field, playlist } = d;
  if (r.kind !== 'video') return location.replace(r.href);
  document.title = `${r.title} · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring-field.html?f=${esc(field.slug)}">${esc(field.name)}</a>${icon('chevronRight')}<a href="/spring-lesson.html?id=${lesson.id}">${esc(lesson.title)}</a>${icon('chevronRight')}<span class="current">Watch</span>`;
  const idx = playlist.findIndex((x) => x.id === r.id);
  const next = playlist.slice(idx + 1).find((x) => x.kind === 'video');
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(r.video_id)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  $('#content').innerHTML = `
    <div class="watch">
      <div class="watch-main">
        <div class="watch-player" id="player">
          <iframe src="${src}" title="${esc(r.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
        </div>
        <div class="watch-bar">
          <div class="grow"><h1>${esc(r.title)}</h1><p class="small muted">${esc(r.channel || 'YouTube')} · ${esc(lesson.title)}</p></div>
          <button class="btn btn-light btn-sm" id="fs">${icon('maximize', 'icon-sm')} Full screen</button>
          <a class="btn btn-light btn-sm" href="https://www.youtube.com/watch?v=${esc(r.video_id)}" target="_blank" rel="noopener">${icon('external', 'icon-sm')} YouTube</a>
          ${currentUser ? `<button class="btn ${lesson.completed ? 'btn-light' : 'btn-dark'} btn-sm" id="done">${icon(lesson.completed ? 'checkCircle' : 'check', 'icon-sm')} ${lesson.completed ? 'Lesson complete' : 'Mark lesson complete'}</button>` : ''}
        </div>
      </div>
      <aside class="watch-side">
        <div class="row between"><strong class="small">In this lesson</strong>${next ? `<a class="small" href="/spring-watch.html?r=${next.id}">Next ${icon('arrowRight', 'icon-sm')}</a>` : ''}</div>
        ${playlist
          .map(
            (x, i) => `<a class="watch-item${x.id === r.id ? ' active' : ''}" href="${esc(x.href)}" ${x.kind === 'video' ? '' : 'target="_blank" rel="noopener"'}>
              <span class="watch-thumb ${x.thumb ? '' : 'g-' + esc(x.gradient)}" ${x.thumb ? `style="background-image:url('${esc(x.thumb)}')"` : ''}>${x.id === r.id ? icon('play', 'icon-sm') : `<em>${i + 1}</em>`}</span>
              <span class="grow"><strong class="clamp-2">${esc(x.title)}</strong><span class="tiny muted">${esc(x.channel || 'YouTube search')}</span></span></a>`
          )
          .join('')}
        <a class="btn btn-ghost btn-sm mt-8" href="/spring-lesson.html?id=${lesson.id}">${icon('arrowLeft', 'icon-sm')} Back to the lesson</a>
      </aside>
    </div>`;
  const goFull = () => {
    const el = $('#player');
    (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el);
  };
  $('#fs').addEventListener('click', goFull);
  $('#done')?.addEventListener('click', async () => {
    try {
      const { completed } = await api.post(`/spring/lessons/${lesson.id}/complete`);
      toast(completed ? 'Lesson complete' : 'Marked as not complete');
      render(rid);
    } catch (e) {
      handleError(e);
    }
  });
  document.onkeydown = (e) => {
    if (e.key === 'f' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) goFull();
  };
  $$('.watch-item').forEach((a) => a.classList.contains('active') && a.scrollIntoView({ block: 'nearest' }));
}

render(Number(params().r)).catch((e) => {
  $('#content').innerHTML = emptyState('video', 'Video not found', e.message);
});
