// Cards used by Gallery and Profile. Covers show the image when one is set and fall
// back to the item's gradient.
import { esc, avatar, avatarStack } from './ui.js';
import { icon } from './icons.js';

const coverAttrs = (url, gradient) => ({
  cls: url ? 'has-img' : `g-${esc(gradient || 'indigo')}`,
  style: url ? `style="background-image:url('${esc(url)}')"` : '',
});
const fmtViews = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k' : String(n || 0));

// opts.by: show the card from one contributor's point of view (their role, their tasks).
export function galleryProjectCard(p, opts = {}) {
  const by = opts.by;
  const href = by ? `/public.html?id=${p.id}&by=${encodeURIComponent(by)}` : p.is_member && !opts.publicLink ? `/project.html?id=${p.id}` : `/public.html?id=${p.id}`;
  const c = coverAttrs(p.cover_url, p.gradient);
  const role = p.my_role ? `<span class="role-badge">${esc(p.my_role)}${p.my_tasks ? ` · ${p.my_tasks} task${p.my_tasks === 1 ? '' : 's'}` : ''}</span>` : '';
  return `<a class="gal-card" href="${href}">
    <div class="gal-cover ${c.cls}" ${c.style}>
      <span class="tag tag-glass">${esc(p.team_name || 'Team')}</span>
      ${p.finished ? `<span class="tag tag-glass tag-done">${icon('checkCircle', 'icon-sm')} Finished</span>` : ''}
      ${role}
    </div>
    <div class="gal-meta"><div><strong>${esc(p.name)}</strong><br><span class="tag">${esc(p.category || 'Project')}</span>${p.is_public ? '' : ' <span class="tag">Private</span>'}${p.views ? ` <span class="tag tag-plain">${icon('eye', 'icon-sm')} ${fmtViews(p.views)}</span>` : ''}</div>
      <span class="people-pill">${avatarStack(p.team || [], 3, 'xs')}</span></div>
  </a>`;
}

// A finished team project on the gallery wall: always two card spaces wide.
export function projectWallCard(p) {
  const c = coverAttrs(p.cover_url, p.gradient);
  const team = p.team || [];
  return `<a class="work-card wide is-project" href="/public.html?id=${p.id}">
    <div class="work-cover ${c.cls}" ${c.style}>
      <span class="tag tag-glass tag-done">${icon('checkCircle', 'icon-sm')} Finished project</span>
    </div>
    <div class="work-title truncate">${esc(p.name)}</div>
    <div class="work-meta">
      <span class="work-by"><span class="people-pill">${avatarStack(team, 3, 'xs')}</span><span class="truncate">${esc(p.team_name || 'Team')}</span>${team.length > 1 ? `<span class="work-more">${team.length} people</span>` : ''}</span>
      <span class="work-stats" title="${p.views || 0} views">${icon('eye', 'icon-sm')} ${fmtViews(p.views)}</span>
    </div>
    <div class="work-kind">${esc(p.category || 'Project')}${p.logline ? ' · ' + esc(p.logline) : ''}</div>
  </a>`;
}

// Wide pictures (landscape art, film stills) take two card spaces so they aren't cropped,
// and wide cards keep the row's height: --cover-h is one normal cover's height on that wall.
const WIDE = 1.3;
function sizeWall(wall) {
  const col = parseFloat(getComputedStyle(wall).gridTemplateColumns);
  if (col) wall.style.setProperty('--cover-h', `${Math.round(col * 1.25)}px`);
}
if (typeof window !== 'undefined' && !window.__wallWatch) {
  window.__wallWatch = true;
  const ro = new ResizeObserver((entries) => entries.forEach((e) => sizeWall(e.target)));
  const seen = new WeakSet();
  const scan = () =>
    document.querySelectorAll('.work-wall').forEach((w) => {
      if (seen.has(w)) return;
      seen.add(w);
      ro.observe(w);
      sizeWall(w);
    });
  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener(
    'load',
    (e) => {
      const img = e.target;
      if (img.tagName !== 'IMG' || !img.closest('.work-wall .work-cover')) return;
      if (img.naturalWidth / img.naturalHeight >= WIDE) img.closest('.work-card')?.classList.add('wide');
    },
    true
  );
}

// A finished piece (painting, drawing, film…). Collaborators show as a small stack.
export function workCard(w, opts = {}) {
  const c = coverAttrs(w.cover_url, w.gradient);
  const others = w.credits.length;
  const role = w.credit_role || (opts.showRole && w.role) || '';
  return `<a class="work-card" href="/work.html?id=${w.id}" data-work="${w.id}">
    <div class="work-cover ${w.cover_url ? 'has-img' : c.cls}">
      ${w.cover_url ? `<img src="${esc(w.cover_url)}" alt="${esc(w.title)}" loading="lazy">` : ''}
      ${role ? `<span class="role-badge">${esc(role)}</span>` : ''}
      ${w.is_public ? '' : `<span class="tag tag-glass">${icon('lock', 'icon-sm')} Private</span>`}
      ${opts.owner ? `<button class="icon-btn work-menu" data-work-menu="${w.id}" aria-label="Edit or delete">${icon('more', 'icon-sm')}</button>` : ''}
    </div>
    <div class="work-title truncate">${esc(w.title)}</div>
    <div class="work-meta">
      <span class="work-by">${w.owner ? avatar(w.owner, 'xs') : ''}<span class="truncate">${esc(w.owner ? w.owner.name : '')}</span>${others ? `<span class="work-more" title="Made with ${others} other${others === 1 ? '' : 's'}">+${others}</span>` : ''}</span>
      <span class="work-stats" title="${w.views || 0} views">${icon('eye', 'icon-sm')} ${fmtViews(w.views)}</span>
    </div>
    <div class="work-kind">${esc(w.kind)}${w.year ? ' · ' + esc(w.year) : ''}</div>
  </a>`;
}

// Creator card: their two most-viewed pieces as the cover (one fills it; none shows a note).
// opts.invite adds an "Invite" button (when you lead a project); c.fits lists your roles they fit.
export function creatorCard(u, opts = {}) {
  if (typeof opts !== 'object') opts = {};
  const tiles = (u.covers || [])
    .map((x) => {
      const c = coverAttrs(x.cover_url, x.gradient);
      return `<span class="cc-tile ${c.cls}" ${c.style} title="${esc(x.title)}"></span>`;
    })
    .join(''); // one piece fills the whole cover
  const count = (u.project_count || 0) + (u.work_count || 0);
  const fits = u.fits || [];
  const fit = fits[0];
  const fitText = fit ? `Fits ${esc(fit.title)} · ${esc(fit.project_name)}${fits.length > 1 ? ` +${fits.length - 1}` : ''}` : '';
  return `<a class="gal-card creator-card" href="/profile.html?u=${esc(u.handle)}">
    <div class="cc-covers${u.covers && u.covers.length ? '' : ' empty'}">${tiles || '<span class="cc-empty">No public work yet</span>'}</div>
    <div class="gal-meta"><div class="row gap-12">${avatar(u, 'md')}<div class="grow" style="min-width:0"><strong>${esc(u.name)}</strong><br><span class="small muted">${esc(u.title || u.role_field || 'Creator')}${count ? ` · ${count} piece${count === 1 ? '' : 's'}` : ''}</span>
      ${u.location ? `<span class="cc-place">${icon('pin', 'icon-sm')}${esc(u.location)}</span>` : ''}</div>
      ${opts.invite ? `<button type="button" class="btn btn-dark btn-sm cc-invite" data-invite="${u.id}" data-name="${esc(u.name)}"${fit ? ` data-role="${fit.role_id}"` : ''}>${icon('userPlus', 'icon-sm')} Invite</button>` : ''}</div>
      ${fit ? `<span class="cc-fit">${icon('check', 'icon-sm')}${fitText}</span>` : ''}</div>
  </a>`;
}
