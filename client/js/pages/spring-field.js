import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, params, emptyState } from '../ui.js';
import { lessonCard, academyNav } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
const slug = params().f;

try {
  const { field, lessons } = await api.get(`/spring/fields/${encodeURIComponent(slug)}`);
  document.title = `${field.name} · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring.html">Spring</a>${icon('chevronRight')}<span class="current">Path</span>`;
  const done = lessons.filter((l) => l.completed).length;
  $('#content').innerHTML = `
  <div class="academy">
    ${academyNav(field, lessons)}
    <div class="academy-main">
      <section class="learn-hero">
        <div class="eyebrow">Spring · ${esc(field.name)}</div>
        <h1>Learn to create with Spring</h1>
        <p class="muted small mt-8" style="position:relative;z-index:1">Courses, tutorials and practical experience from selected projects in your field.</p>
        <div class="chips">
          <a class="chip" href="/discover.html">${icon('book', 'icon-sm')} Projects</a>
          <a class="chip" href="#path">${icon('play', 'icon-sm')} Tutorials</a>
          <span class="chip">${icon('film', 'icon-sm')} ${esc(field.name)}</span>
        </div>
      </section>
      <div class="section-head mt-24" id="path"><h2 class="h3">Your path</h2><span class="small muted">${done}/${lessons.length} complete</span></div>
      ${lessons.length ? `<div class="lesson-grid">${lessons.map(lessonCard).join('')}</div>` : emptyState('cap', 'No lessons yet', 'This path is being written.')}
    </div>
  </div>`;
} catch (e) {
  $('#content').innerHTML = emptyState('cap', 'Path not found', 'Pick a field from Spring.', `<a class="btn btn-dark btn-sm mt-8" href="/spring.html">Back to Spring</a>`);
}
