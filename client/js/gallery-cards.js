// Cards used by Gallery and Profile.
import { esc, avatar, avatarStack } from './ui.js';

export function galleryProjectCard(p) {
  const href = p.is_member ? `/project.html?id=${p.id}` : `/public.html?id=${p.id}`;
  const cover = p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : '';
  return `<a class="gal-card" href="${href}">
    <div class="gal-cover ${p.cover_url ? '' : 'g-' + esc(p.gradient)}" ${cover}><span class="tag tag-glass">${esc(p.team_name || 'Team')}</span></div>
    <div class="gal-meta"><div><strong>${esc(p.name)}</strong><br><span class="tag">${esc(p.category || 'Project')}</span>${p.is_public ? '' : ' <span class="tag">Private</span>'}</div>
      <span class="people-pill">${avatarStack(p.team || [], 3, 'xs')}</span></div>
  </a>`;
}

export function creatorCard(u) {
  return `<a class="gal-card" href="/profile.html?u=${esc(u.handle)}">
    <div class="gal-cover prism"><span class="tag tag-glass" style="z-index:1">${u.project_count} project${u.project_count === 1 ? '' : 's'}</span></div>
    <div class="gal-meta"><div><strong>${esc(u.name)}</strong><br><span class="tag">${esc(u.title || u.role_field || 'Creator')}</span></div>${avatar(u, 'sm')}</div>
  </a>`;
}
