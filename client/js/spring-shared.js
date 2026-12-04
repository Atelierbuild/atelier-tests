// Shared bits for Spring pages.
import { icon } from './icons.js';
import { esc } from './ui.js';

export const FIELD_ICON = {
  code: 'code', cube: 'cube', film: 'film', camera: 'camera', spark: 'sparkles', pen: 'pen',
  user: 'user', doc: 'doc', people: 'people', music: 'music', mask: 'mask', wave: 'wave',
};
export const LEVEL_LABEL = { beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' };
export const levelChip = (l) => `<span class="level-chip lv-${esc(l || 'beginner')}">${LEVEL_LABEL[l] || 'Beginner'}</span>`;

export function lessonCard(l) {
  const icons = [['video', 'layers', 'refresh'], ['refresh', 'image', 'video'], ['note', 'sparkles', 'pen']][l.position % 3];
  return `<a class="lesson-card" href="/spring-lesson.html?id=${l.id}">
    <div class="lesson-art g-${esc(l.gradient)}">${l.completed ? `<span class="done-badge">${icon('check', 'icon-sm')} Done</span>` : ''}
      <span>${icon(icons[0], 'icon-sm')}</span><span class="main">${icon(icons[1])}</span><span>${icon(icons[2], 'icon-sm')}</span></div>
    <div class="lesson-body"><div class="row between gap-8"><strong>${esc(l.title)}</strong>${levelChip(l.level)}</div>
      <p>${l.video_count} video${l.video_count === 1 ? '' : 's'}${l.project_count ? ` · ${l.project_count} project${l.project_count === 1 ? '' : 's'}` : ''}</p></div>
  </a>`;
}

export function academyNav(field, lessons, active = null) {
  return `<nav class="academy-nav" aria-label="Spring navigation">
    <a class="sb-link" href="/help.html">${icon('help', 'icon-sm')}<span>Help Center</span></a>
    <div class="sb-label" style="margin-top:8px">Academy</div>
    <a class="sb-link${active === null ? ' active' : ''}" href="/spring-field.html?f=${esc(field.slug)}">${icon('home', 'icon-sm')}<span>Overview</span></a>
    <a class="sb-link" href="/spring.html">${icon('grid', 'icon-sm')}<span>All fields</span>${icon('chevronRight')}</a>
    <div class="sb-label" style="margin-top:8px">Path · ${esc(field.name)}</div>
    ${lessons
      .map(
        (l, i) => `<a class="sb-link${l.id === active ? ' active' : ''}${l.completed ? ' done' : ''}" href="/spring-lesson.html?id=${l.id}">
          <span class="done-dot">${icon(l.completed ? 'checkCircle' : i === 0 ? 'sparkles' : 'circleDashed', 'icon-sm')}</span><span class="truncate">${esc(l.title)}</span>${icon('chevronRight')}</a>`
      )
      .join('')}
    <div class="sb-sep"></div>
    <a class="sb-link" href="/help.html#webinars">${icon('video', 'icon-sm')}<span>Webinars</span></a>
    <a class="sb-link${active === 'group' ? ' active' : ''}" href="/spring-group.html?f=${esc(field.slug)}">${icon('users', 'icon-sm')}<span>Your group</span><span class="nav-hint">20</span></a>
  </nav>`;
}
