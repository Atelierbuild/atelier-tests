import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, params, avatar, emptyState, toast, handleError } from '../ui.js';
import { galleryProjectCard } from '../gallery-cards.js';

await mountShell({ active: 'gallery', publicPage: true, rail: true });
const handle = params().u || (currentUser && currentUser.handle);
const wantPublic = params().view === 'public';
if (!handle) location.replace('/login.html');

try {
  const d = await api.get(`/users/${encodeURIComponent(handle)}${wantPublic ? '?view=public' : ''}`);
  const owner = d.is_me && !d.preview;
  const selfUrl = `/profile.html?u=${encodeURIComponent(d.user.handle)}`;
  const u = d.user;
  document.title = `${u.name} · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/gallery.html?tab=creators">Community</a>${icon('chevronRight')}<span class="current">${esc(u.handle)}</span>`;
  const visitorActions = `<button class="btn btn-dark btn-sm" id="follow" ${d.preview ? 'disabled title="Visitors use this to add you to their network"' : ''}>${icon(d.following ? 'check' : 'userPlus', 'icon-sm')} ${d.following ? 'In your network' : 'Add'}</button>
    <a class="btn btn-light btn-sm" ${d.preview ? 'aria-disabled="true" style="pointer-events:none;opacity:.6"' : `href="/conversations.html?to=${esc(u.handle)}"`}>${icon('chat', 'icon-sm')} Message</a>`;
  $('#content').innerHTML = `
    ${
      d.preview
        ? `<div class="preview-banner">${icon('eye')}<div class="grow"><strong>Public view</strong><span>This is exactly what visitors see. ${d.private_count ? `${d.private_count} private project${d.private_count === 1 ? ' is' : 's are'} hidden.` : ''}</span></div>
            <button class="btn btn-light btn-sm" id="copy-link">${icon('link', 'icon-sm')} Copy public link</button><a class="btn btn-dark btn-sm" href="${selfUrl}">Exit public view</a></div>`
        : ''
    }
    <section class="prof-hero">
      <div class="prof-id">
        ${avatar(u, 'xl')}
        <div>
          <h1>${esc(u.name)}</h1>
          <p>${esc(u.bio || u.title || 'Creator on Atelier')}</p>
          <div class="prof-stats"><span><strong>${d.projects.length}</strong> ${owner ? 'projects' : 'public projects'}</span><span><strong id="followers">${d.followers}</strong> in network</span>${u.role_field ? `<span>${esc(u.role_field)}</span>` : ''}</div>
          <div class="prof-actions">
            ${
              owner
                ? `<a class="btn btn-dark btn-sm" href="/new-project.html">${icon('plus', 'icon-sm')} Add projects</a><a class="btn btn-light btn-sm" href="/settings.html">${icon('edit', 'icon-sm')} Edit profile</a><a class="btn btn-light btn-sm" href="${selfUrl}&view=public">${icon('eye', 'icon-sm')} View as public</a>`
                : currentUser
                ? visitorActions
                : `<a class="btn btn-dark btn-sm" href="/login.html?mode=signup">${icon('userPlus', 'icon-sm')} Join to connect</a>`
            }
          </div>
        </div>
      </div>
      <div class="prof-art prism" aria-hidden="true"></div>
    </section>
    <div class="gallery-head">
      <h2 class="underline-title">${owner ? 'Your Gallery' : 'Gallery'}</h2>
      ${
        d.is_me
          ? `<div class="tabs view-toggle" role="tablist" aria-label="Gallery view">
              <a class="tab${owner ? ' active' : ''}" href="${selfUrl}" role="tab">${icon('user', 'icon-sm')} Your view</a>
              <a class="tab${d.preview ? ' active' : ''}" href="${selfUrl}&view=public" role="tab">${icon('globe', 'icon-sm')} Public view</a></div>`
          : ''
      }
    </div>
    ${
      d.projects.length
        ? `<div class="gal-grid">${d.projects.map(galleryProjectCard).join('')}</div>`
        : emptyState('image', 'No public projects yet', d.is_me ? 'Visitors can’t see anything yet. Turn on the public preview in a project’s Team & settings tab.' : 'Check back soon.')
    }`;
  $('#copy-link')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.origin + selfUrl).catch(() => {});
    toast('Public profile link copied');
  });
  const f = $('#follow');
  f && !d.preview &&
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
