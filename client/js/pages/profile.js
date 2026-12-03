import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, params, avatar, emptyState, toast, handleError } from '../ui.js';
import { galleryProjectCard } from '../gallery-cards.js';

await mountShell({ active: 'gallery', publicPage: true, rail: true });
const handle = params().u || (currentUser && currentUser.handle);
if (!handle) location.replace('/login.html');

try {
  const d = await api.get(`/users/${encodeURIComponent(handle)}`);
  const u = d.user;
  document.title = `${u.name} · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/gallery.html?tab=creators">Community</a>${icon('chevronRight')}<span class="current">${esc(u.handle)}</span>`;
  $('#content').innerHTML = `
    <section class="prof-hero">
      <div class="prof-id">
        ${avatar(u, 'xl')}
        <div>
          <h1>${esc(u.name)}</h1>
          <p>${esc(u.bio || u.title || 'Creator on Atelier')}</p>
          <div class="prof-stats"><span><strong>${d.projects.length}</strong> projects</span><span><strong id="followers">${d.followers}</strong> in network</span>${u.role_field ? `<span>${esc(u.role_field)}</span>` : ''}</div>
          <div class="prof-actions">
            ${
              d.is_me
                ? `<a class="btn btn-dark btn-sm" href="/new-project.html">${icon('plus', 'icon-sm')} Add projects</a><a class="btn btn-light btn-sm" href="/settings.html">${icon('edit', 'icon-sm')} Edit profile</a>`
                : currentUser
                ? `<button class="btn btn-dark btn-sm" id="follow">${icon(d.following ? 'check' : 'userPlus', 'icon-sm')} ${d.following ? 'In your network' : 'Add'}</button><a class="btn btn-light btn-sm" href="/conversations.html?to=${esc(u.handle)}">${icon('chat', 'icon-sm')} Message</a>`
                : `<a class="btn btn-dark btn-sm" href="/login.html?mode=signup">${icon('userPlus', 'icon-sm')} Join to connect</a>`
            }
          </div>
        </div>
      </div>
      <div class="prof-art prism" aria-hidden="true"></div>
    </section>
    <h2 class="underline-title">${d.is_me ? 'Your Gallery' : 'Gallery'}</h2>
    ${d.projects.length ? `<div class="gal-grid">${d.projects.map(galleryProjectCard).join('')}</div>` : emptyState('image', 'No public projects yet', d.is_me ? 'Make a project public to show it here.' : 'Check back soon.')}`;
  const f = $('#follow');
  f &&
    f.addEventListener('click', async () => {
      try {
        const { following } = await api.post(`/users/${u.handle}/follow`);
        f.innerHTML = `${icon(following ? 'check' : 'userPlus', 'icon-sm')} ${following ? 'In your network' : 'Add'}`;
        const el = $('#followers');
        el.textContent = +el.textContent + (following ? 1 : -1);
        toast(following ? `${u.name.split(' ')[0]} added to your network` : 'Removed from your network');
      } catch (e) {
        handleError(e);
      }
    });
} catch (e) {
  $('#content').innerHTML = emptyState('user', 'Creator not found', e.message);
}
