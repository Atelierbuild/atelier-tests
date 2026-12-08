// Creator profile, laid out like an X profile: banner, overlapping avatar, bio line,
// counts, then tabs for Works, Projects and Contributions.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, avatar, emptyState, toast, handleError, openModal } from '../ui.js';
import { galleryProjectCard, workCard } from '../gallery-cards.js';
import { openWorkEditor, openWorkMenu } from '../works-ui.js';
import { openInviteModal } from '../invite-ui.js';

// Suggestions for the country field (people can still type any country).
const COUNTRIES = ['Nigeria', 'Ghana', 'Kenya', 'South Africa', 'Egypt', 'Morocco', 'Ethiopia', 'Rwanda', 'Senegal', 'Côte d’Ivoire', 'Cameroon', 'Uganda', 'Tanzania', 'United Kingdom', 'Ireland', 'United States', 'Canada', 'France', 'Germany', 'Netherlands', 'Spain', 'Italy', 'Portugal', 'Sweden', 'United Arab Emirates', 'Saudi Arabia', 'India', 'China', 'Japan', 'South Korea', 'Brazil', 'Mexico', 'Argentina', 'Australia', 'New Zealand'];

await mountShell({ active: 'gallery', publicPage: true, rail: true });
const handle = params().u || (currentUser && currentUser.handle);
const wantPublic = params().view === 'public';
if (!handle) location.replace('/login.html');

const GRADS = ['indigo', 'crimson', 'lagoon', 'plum', 'sunset', 'teal', 'rose', 'ember', 'forest', 'aurora'];
const bannerLava = (u) => u.banner_gradient || GRADS[u.id % GRADS.length];
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n || 0));
const joined = (s) => {
  const d = new Date(String(s || '').replace(' ', 'T') + (String(s).includes('Z') ? '' : 'Z'));
  return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
const host = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
};

let d;
let tab = ['works', 'projects', 'contributions'].includes(params().tab) ? params().tab : 'works';

async function load() {
  d = await api.get(`/users/${encodeURIComponent(handle)}${wantPublic ? '?view=public' : ''}`);
  render();
}

function render() {
  const owner = d.is_me && !d.preview;
  const selfUrl = `/profile.html?u=${encodeURIComponent(d.user.handle)}`;
  const u = d.user;
  document.title = `${u.name} (@${u.handle}) · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/gallery.html?tab=creators">Creators</a>${icon('chevronRight')}<span class="current">@${esc(u.handle)}</span>`;
  const grad = bannerLava(u);
  const counts = { works: d.works.length, projects: d.projects.length, contributions: d.contributions.length };
  if (!counts[tab] && tab !== 'works') tab = 'works';

  const actions = owner
    ? `<button class="btn btn-light" id="edit-profile">Edit profile</button>
       <a class="btn btn-light btn-icon-only" href="${selfUrl}&view=public" title="View as public" aria-label="View as public">${icon('eye', 'icon-sm')}</a>`
    : currentUser
    ? `<a class="btn btn-light btn-icon-only" ${d.preview ? 'aria-disabled="true"' : `href="/conversations.html?to=${esc(u.handle)}"`} title="Message" aria-label="Message">${icon('chat', 'icon-sm')}</a>
       <button class="btn btn-light" id="invite" ${d.preview ? 'disabled' : ''} title="Ask them to join one of your projects">${icon('userPlus', 'icon-sm')} Invite</button>
       <button class="btn ${d.following ? 'btn-light' : 'btn-dark'}" id="follow" ${d.preview ? 'disabled' : ''}>${d.following ? 'Following' : 'Follow'}</button>`
    : `<a class="btn btn-dark" href="/login.html?mode=signup">Follow</a>`;

  $('#content').innerHTML = `
    ${
      d.preview
        ? `<div class="preview-banner">${icon('eye')}<div class="grow"><strong>Public view</strong><span>This is exactly what visitors see.${d.private_count ? ` ${d.private_count} private item${d.private_count === 1 ? ' is' : 's are'} hidden.` : ''}</span></div>
            <button class="btn btn-light btn-sm" id="copy-link">${icon('link', 'icon-sm')} Copy link</button><a class="btn btn-dark btn-sm" href="${selfUrl}">Exit public view</a></div>`
        : ''
    }
    <article class="xprof">
      <div class="xp-banner ${u.banner_url ? 'has-img' : 'g-' + grad}" ${u.banner_url ? `style="background-image:url('${esc(u.banner_url)}')"` : ''}></div>
      <div class="xp-head">
        <div class="xp-avatar">${avatar(u, 'xl')}</div>
        <div class="xp-actions">${actions}</div>
      </div>
      <div class="xp-id">
        <h1>${esc(u.name)}</h1>
        <p class="xp-handle">@${esc(u.handle)}${u.title ? ` · ${esc(u.title)}` : ''}</p>
        ${u.bio ? `<p class="xp-bio">${esc(u.bio)}</p>` : owner ? `<p class="xp-bio faint">Add a short bio so people know what you make.</p>` : ''}
        <p class="xp-facts">
          ${u.role_field ? `<span>${icon('brand', 'icon-sm')} ${esc(u.role_field)}</span>` : ''}
          ${u.location ? `<span>${icon('compass', 'icon-sm')} ${esc(u.location)}</span>` : ''}
          ${u.website ? `<a href="${esc(u.website)}" target="_blank" rel="noopener nofollow">${icon('link', 'icon-sm')} ${esc(host(u.website))}</a>` : ''}
          ${u.created_at ? `<span>${icon('calendar', 'icon-sm')} Joined ${joined(u.created_at)}</span>` : ''}
        </p>
        <p class="xp-counts">
          <span><strong>${fmt(d.following_count)}</strong> Following</span>
          <span><strong id="followers">${fmt(d.followers)}</strong> Followers</span>
          <span><strong>${fmt(d.views)}</strong> Views</span>
        </p>
      </div>
      <nav class="xp-tabs" role="tablist" aria-label="Profile sections">
        ${[
          ['works', 'Works'],
          ['projects', 'Projects'],
          ['contributions', 'Contributions'],
        ]
          .map(([k, l]) => `<button class="xp-tab${tab === k ? ' active' : ''}" role="tab" aria-selected="${tab === k}" data-ptab="${k}">${l}<span class="xp-count">${counts[k]}</span></button>`)
          .join('')}
      </nav>
    </article>
    <section class="xp-body" id="xp-body"></section>`;

  renderTab(owner);

  $$('[data-ptab]').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.ptab;
      const url = new URL(location.href);
      url.searchParams.set('tab', tab);
      history.replaceState(null, '', url);
      $$('[data-ptab]').forEach((x) => {
        x.classList.toggle('active', x === b);
        x.setAttribute('aria-selected', x === b);
      });
      renderTab(owner);
    })
  );
  $('#copy-link')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.origin + selfUrl).catch(() => {});
    toast('Profile link copied');
  });
  $('#edit-profile')?.addEventListener('click', editProfile);
  $('#invite')?.addEventListener('click', () => openInviteModal(u));
  // ?edit=1 (e.g. from "Add location" in the gallery) opens the editor straight away
  if (owner && params().edit && !window.__editedOnce) {
    window.__editedOnce = true;
    editProfile();
  }
  const f = $('#follow');
  f &&
    !d.preview &&
    f.addEventListener('click', async () => {
      try {
        const { following } = await api.post(`/users/${u.handle}/follow`);
        d.following = following;
        d.followers += following ? 1 : -1;
        f.textContent = following ? 'Following' : 'Follow';
        f.className = `btn ${following ? 'btn-light' : 'btn-dark'}`;
        $('#followers').textContent = fmt(d.followers);
        toast(following ? `You’re following ${u.name.split(' ')[0]}` : `Unfollowed ${u.name.split(' ')[0]}`);
      } catch (e) {
        handleError(e);
      }
    });
}

function renderTab(owner) {
  const body = $('#xp-body');
  const h = d.user.handle;
  if (tab === 'works') {
    const add = owner ? `<button class="add-tile" id="add-work">${icon('plus')}<strong>Add work</strong><span>A painting, a drawing, a film, a project from outside Atelier…</span></button>` : '';
    body.innerHTML = d.works.length || owner
      ? `<div class="work-wall">${add}${d.works.map((w) => workCard(w, { owner: owner && !w.credit_role, showRole: true })).join('')}</div>`
      : emptyState('image', 'No works yet', 'Finished pieces will show here.');
    $('#add-work')?.addEventListener('click', () => openWorkEditor(null, () => load()));
    body.querySelectorAll('[data-work-menu]').forEach((b) =>
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openWorkMenu(b, b.dataset.workMenu, () => load());
      })
    );
  } else if (tab === 'projects') {
    body.innerHTML = d.projects.length
      ? `<div class="gal-grid">${d.projects.map((p) => galleryProjectCard(p, owner ? {} : { by: h })).join('')}</div>`
      : emptyState('folder', 'No projects yet', owner ? 'Projects you lead will show here.' : '');
  } else {
    body.innerHTML = d.contributions.length
      ? `<p class="small muted mb-16">Projects ${owner ? 'you' : esc(d.user.name.split(' ')[0])} worked on, with ${owner ? 'your' : 'their'} role and the tasks ${owner ? 'you' : 'they'} completed.</p>
         <div class="gal-grid">${d.contributions.map((p) => galleryProjectCard(p, { by: h })).join('')}</div>`
      : emptyState('users', 'No contributions yet', owner ? 'Projects you join as a collaborator show here, with your role.' : '');
  }
}

function editProfile() {
  const u = d.user;
  let banner = u.banner_url || '';
  let av = u.avatar_url || '';
  let lava = bannerLava(u);
  openModal({
    title: 'Edit profile',
    wide: true,
    confirm: 'Save',
    body: `
      <div class="ep-media">
        <label class="ep-banner ${banner ? 'has-img' : 'g-' + lava}" id="ep-banner" ${banner ? `style="background-image:url('${esc(banner)}')"` : ''}>
          <span class="ep-cam">${icon('camera')}</span><input type="file" accept="image/*" class="sr-only" id="ep-banner-in" aria-label="Upload banner"></label>
        <label class="ep-avatar" id="ep-avatar">${avatar({ ...u, avatar_url: av }, 'xl')}<span class="ep-cam">${icon('camera')}</span>
          <input type="file" accept="image/*" class="sr-only" id="ep-avatar-in" aria-label="Upload photo"></label>
        ${banner ? `<button type="button" class="btn btn-ghost btn-sm ep-rm" id="ep-rm-banner">Remove banner</button>` : ''}
      </div>
      <div class="field"><span class="label">Banner lava colour <span class="muted">(shown when there’s no banner image)</span></span>
        <div class="ep-swatches">${GRADS.map((g) => `<button type="button" class="ep-swatch g-${g}${g === lava ? ' active' : ''}" data-lava="${g}" aria-label="${g} lava" title="${g[0].toUpperCase() + g.slice(1)}"></button>`).join('')}</div></div>
      <label class="field"><span class="label">Name</span><input class="input" name="name" maxlength="80" value="${esc(u.name)}" required></label>
      <label class="field"><span class="label">Title</span><input class="input" name="title" maxlength="80" value="${esc(u.title || '')}" placeholder="e.g. Illustrator & animator"></label>
      <label class="field"><span class="label">Bio</span><textarea class="textarea" name="bio" rows="3" maxlength="280">${esc(u.bio || '')}</textarea></label>
      <div class="row gap-12">
        <label class="field grow"><span class="label">City</span><input class="input" name="city" maxlength="60" value="${esc(u.city || '')}" placeholder="e.g. Lagos" autocomplete="address-level2"></label>
        <label class="field grow"><span class="label">Country</span><input class="input" name="country" maxlength="60" value="${esc(u.country || '')}" placeholder="e.g. Nigeria" list="ep-countries" autocomplete="country-name"></label>
      </div>
      <datalist id="ep-countries">${COUNTRIES.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <p class="tiny muted" style="margin-top:-6px">Shown on your profile, and lets project leads near you find you.</p>
      <label class="field"><span class="label">Website</span><input class="input" name="website" maxlength="200" value="${esc(u.website || '')}" placeholder="yoursite.com"></label>`,
    onOpen: (el) => {
      const up = async (input, done) => {
        const f = input.files[0];
        if (!f) return;
        try {
          done((await api.upload(f)).url);
        } catch (e) {
          handleError(e);
        }
      };
      el.querySelector('#ep-banner-in').addEventListener('change', (e) =>
        up(e.target, (url) => {
          banner = url;
          const b = el.querySelector('#ep-banner');
          b.className = 'ep-banner has-img';
          b.style.backgroundImage = `url('${url}')`;
        })
      );
      el.querySelector('#ep-avatar-in').addEventListener('change', (e) =>
        up(e.target, (url) => {
          av = url;
          el.querySelector('#ep-avatar .avatar').outerHTML = avatar({ ...u, avatar_url: url }, 'xl');
        })
      );
      el.querySelectorAll('[data-lava]').forEach((b) =>
        b.addEventListener('click', () => {
          lava = b.dataset.lava;
          el.querySelectorAll('[data-lava]').forEach((x) => x.classList.toggle('active', x === b));
          const ban = el.querySelector('#ep-banner');
          if (!banner) ban.className = 'ep-banner g-' + lava;
        })
      );
      el.querySelector('#ep-rm-banner')?.addEventListener('click', (e) => {
        banner = '';
        const b = el.querySelector('#ep-banner');
        b.className = 'ep-banner g-' + lava;
        b.style.backgroundImage = '';
        e.target.remove();
      });
    },
    onConfirm: async (_el, f) => {
      await api.patch('/auth/me', {
        name: f.name.value,
        title: f.title.value,
        bio: f.bio.value,
        city: f.city.value.trim(),
        country: f.country.value.trim(),
        website: f.website.value,
        banner_url: banner,
        banner_gradient: lava,
        avatar_url: av,
      });
      toast('Profile saved');
      await load();
    },
  });
}

try {
  await load();
} catch (e) {
  $('#content').innerHTML = emptyState('user', 'Creator not found', e.message);
}
