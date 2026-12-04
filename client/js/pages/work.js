// A single finished piece, presented like a gallery plaque: the art first, then the story and credits.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, avatar, toast, emptyState } from '../ui.js';
import { workCard } from '../gallery-cards.js';
import { openWorkEditor, openWorkMenu } from '../works-ui.js';

await mountShell({ active: 'gallery', publicPage: true, rail: true });
const id = Number(params().id);

const host = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return 'Link';
  }
};

async function load() {
  let d;
  try {
    d = await api.get(`/works/${id}`);
  } catch (e) {
    $('#content').innerHTML = emptyState('image', 'Work not found', e.status === 404 ? 'It may have been removed or made private.' : e.message);
    return;
  }
  const w = d.work;
  const o = w.owner;
  document.title = `${w.title} · ${o.name} · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/gallery.html">Gallery</a>${icon('chevronRight')}<a href="/profile.html?u=${esc(o.handle)}">@${esc(o.handle)}</a>${icon('chevronRight')}<span class="current">${esc(w.title)}</span>`;
  const images = [w.cover_url, ...(w.images || [])].filter((u, i, a) => u && a.indexOf(u) === i);
  const people = [{ user: o, role: w.role || 'Creator' }, ...w.credits];
  $('#content').innerHTML = `
  <article class="wk">
    <figure class="wk-stage ${images.length ? '' : 'g-' + esc(w.gradient)}" id="wk-stage">
      ${images.length ? `<img src="${esc(images[0])}" alt="${esc(w.title)}" id="wk-img">` : `<span class="wk-plaque-title">${esc(w.title)}</span>`}
    </figure>
    ${images.length > 1 ? `<div class="wk-thumbs">${images.map((u, i) => `<button class="wk-thumb${i ? '' : ' active'}" data-img="${i}" style="background-image:url('${esc(u)}')" aria-label="Image ${i + 1}"></button>`).join('')}</div>` : ''}
    <div class="wk-grid">
      <div>
        <p class="eyebrow">${esc(w.kind)}${w.year ? ' · ' + esc(w.year) : ''}</p>
        <h1 class="wk-title">${esc(w.title)}</h1>
        <a class="wk-owner" href="/profile.html?u=${esc(o.handle)}">${avatar(o, 'sm')}<span><strong>${esc(o.name)}</strong><span class="muted"> @${esc(o.handle)}</span></span></a>
        ${w.description ? `<div class="wk-desc">${esc(w.description)}</div>` : ''}
      </div>
      <aside class="wk-side">
        <div class="wk-actions">
          ${d.is_owner ? `<button class="btn btn-dark btn-sm" id="wk-edit">${icon('edit', 'icon-sm')} Edit</button><button class="btn btn-light btn-sm btn-icon-only" id="wk-more" aria-label="More">${icon('more', 'icon-sm')}</button>` : ''}
          <button class="btn btn-light btn-sm" id="wk-copy">${icon('link', 'icon-sm')} Copy link</button>
          ${w.link ? `<a class="btn btn-light btn-sm" href="${esc(w.link)}" target="_blank" rel="noopener nofollow">${icon('external', 'icon-sm')} ${esc(host(w.link))}</a>` : ''}
        </div>
        <dl class="wk-facts">
          <div><dt>Views</dt><dd>${w.views || 0}</dd></div>
          ${w.tools ? `<div><dt>Made with</dt><dd>${esc(w.tools)}</dd></div>` : ''}
          <div><dt>${people.length > 1 ? 'Made together' : 'Made solo'}</dt><dd>${people.length} ${people.length === 1 ? 'person' : 'people'}</dd></div>
          ${w.is_public ? '' : `<div><dt>Visibility</dt><dd>${icon('lock', 'icon-sm')} Only you</dd></div>`}
        </dl>
        <h2 class="wk-h">Credits</h2>
        <ul class="wk-credits">${people
          .map((c) =>
            c.user
              ? `<li><a href="/profile.html?u=${esc(c.user.handle)}">${avatar(c.user, 'sm')}<span><strong>${esc(c.user.name)}</strong><span>${esc(c.role || 'Collaborator')}</span></span></a></li>`
              : `<li><span class="wk-anon">${avatar({ name: c.name, avatar_color: '#9ca3af' }, 'sm')}<span><strong>${esc(c.name)}</strong><span>${esc(c.role || 'Collaborator')}</span></span></span></li>`
          )
          .join('')}</ul>
      </aside>
    </div>
    ${
      d.more.length
        ? `<section class="wk-more"><div class="section-head"><h2 class="h3">More from ${esc(o.name.split(' ')[0])}</h2><a class="section-link" href="/profile.html?u=${esc(o.handle)}">View profile ${icon('chevronRight', 'icon-sm')}</a></div>
            <div class="work-wall">${d.more.map((m) => workCard(m)).join('')}</div></section>`
        : ''
    }
  </article>`;

  $$('[data-img]').forEach((b) =>
    b.addEventListener('click', () => {
      $('#wk-img').src = images[+b.dataset.img];
      $$('[data-img]').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  $('#wk-copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.href).catch(() => {});
    toast('Link copied');
  });
  $('#wk-edit')?.addEventListener('click', () => openWorkEditor(w, () => load()));
  $('#wk-more')?.addEventListener('click', (e) =>
    openWorkMenu(e.currentTarget, w.id, (saved) => {
      if (saved === null) location.href = `/profile.html?u=${encodeURIComponent(currentUser.handle)}`;
      else load();
    })
  );
}
load();
