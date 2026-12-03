// Public project preview: what anyone sees when a project is shared or listed in Discovery.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, avatar, toast, handleError, openModal, emptyState } from '../ui.js';

const id = Number(params().id);
await mountShell({ active: 'discover', publicPage: true, rail: true });

let data;
try {
  data = await api.get(`/projects/${id}`);
} catch (e) {
  $('#content').innerHTML = emptyState('lock', 'This project isn’t public', e.status === 403 ? 'The team keeps it private for now.' : e.message);
  throw e;
}

const bg = (item, fallback) => (item && item.url ? `background-image:url('${esc(item.url)}')` : '');
const gcls = (item, fallback) => (item && item.url ? '' : `g-${esc((item && item.gradient) || fallback)}`);

function render() {
  const p = data.project;
  document.title = `${p.name} · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/discover.html">Explore</a>${icon('chevronRight')}<a href="/projects.html">Projects</a>${icon('chevronRight')}<span class="current">${esc(p.name.replace(/^Project\s+/i, ''))}</span>`;
  const lead = p.owner;
  const mood = data.moodboard;
  const stats = [
    [p.stats.tasks, 'Number of tasks'],
    [p.stats.members, 'Team members'],
    [p.duration_days ? `${p.duration_days} days` : '—', 'Estimated duration'],
    [p.stats.done, 'Completed tasks'],
    [p.stats.phases, 'Phases'],
  ];
  $('#content').innerHTML = `
  <article class="pub">
    <section class="pub-hero ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}>
      <h1>${esc(p.name)}</h1>
      <p class="pub-kicker">${esc([p.type, p.year].filter(Boolean).join(' · '))}</p>
      <p class="pub-logline">${esc(p.description || p.logline)}</p>
      <div class="pub-actions">
        <span class="glass-chip">${avatar(lead, 'xs')} Team Lead · <strong>${esc(lead.name)}</strong></span>
        ${p.is_member ? `<a class="btn btn-white" href="/project.html?id=${p.id}">${icon('play', 'icon-sm')} Open timeline</a>` : `<a class="btn btn-white" href="#roles">${icon('play', 'icon-sm')} See open roles</a>`}
        ${currentUser && !p.is_member ? `<button class="btn btn-glass" id="save-btn">${icon('bookmark', 'icon-sm')} ${p.saved ? 'Saved' : 'Save'}</button>` : ''}
        ${p.is_member ? `<button class="btn btn-glass" id="edit-btn">${icon('edit', 'icon-sm')} Edit page</button>` : ''}
        <button class="btn btn-glass" id="copy-btn">${icon('link', 'icon-sm')} Copy link</button>
      </div>
    </section>

    <div class="stats">${stats.map(([v, l]) => `<div class="stat"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join('')}</div>

    <section class="pub-section" id="roles"><h2>Open roles</h2>
      ${
        data.roles.length
          ? `<div class="tile-grid">${data.roles
              .map((r) => `<div class="info-tile"><div><strong>${esc(r.title)}</strong><span>${esc(r.share || 'Share to be agreed')}</span></div>${p.is_member ? '' : `<button class="btn btn-dark btn-sm" data-apply="${r.id}">Apply</button>`}</div>`)
              .join('')}</div>`
          : '<p class="muted">No open roles right now.</p>'
      }
    </section>

    <section class="pub-section"><h2>The team</h2>
      <div class="tile-grid">${p.members
        .map((m) => `<a class="info-tile" href="/profile.html?u=${esc(m.handle)}"><div class="row gap-12">${avatar(m, 'sm')}<div><strong>${esc(m.name)}</strong><span>${esc(m.role)}</span></div></div></a>`)
        .join('')}</div>
    </section>

    ${
      p.notes.length || p.is_member
        ? `<section class="pub-section notes"><h2>Creator’s notes</h2><p class="muted">${esc(p.logline)}</p>
            ${p.notes.map((n) => `<h3>${esc(n.heading)}</h3><p>${esc(n.body)}</p>`).join('') || '<p class="muted small mt-8">No notes yet. Use “Edit page” to tell people where this project came from.</p>'}</section>`
        : ''
    }

    ${
      mood.length
        ? `<section class="pub-section"><div class="row between"><h2>Mood board</h2></div>
            <div class="mood-main ${gcls(mood[0], p.gradient)}" id="mood-main" style="${bg(mood[0])}"></div>
            <div class="mood-thumbs">${mood
              .slice(0, 8)
              .map((m, i) => `<button class="mood-thumb ${gcls(m, 'teal')}${i === 0 ? ' active' : ''}" data-mood="${i}" style="${bg(m)}">${esc(m.label)}</button>`)
              .join('')}</div></section>`
        : ''
    }

    ${
      p.methodology.length
        ? `<section class="pub-section"><h2 style="font-size:18px">Methodology notes</h2><ul class="method">${p.methodology.map((m) => `<li>• <strong>${esc(m.label)}:</strong> ${esc(m.text)}</li>`).join('')}</ul></section>`
        : ''
    }

    <section class="pub-section"><h2 style="font-size:18px">About the creator</h2>
      <div class="creator">${avatar(lead, 'lg')}
        <div><strong>${esc(lead.name)}</strong><div class="eyebrow" style="color:var(--text-faint);margin-top:2px">${esc(lead.title || 'Creator')}</div>
          <div class="socials"><a class="btn btn-light btn-sm" href="/profile.html?u=${esc(lead.handle)}">${icon('user', 'icon-sm')} Profile</a>
          ${currentUser && currentUser.id !== lead.id ? `<a class="btn btn-light btn-sm" href="/conversations.html?to=${esc(lead.handle)}">${icon('chat', 'icon-sm')} Message</a>` : ''}</div></div>
      </div>
    </section>

    <section class="cta">
      <p class="eyebrow" style="color:#ff8cc0">Atelier</p>
      <h2 class="mt-8">Create without borders<br><span>by collaborating</span></h2>
      <p class="mt-8" style="opacity:.85">Would you like to start a project of your own?</p>
      <a class="btn btn-lg" href="${currentUser ? '/new-project.html' : '/login.html?mode=signup'}">Start creating</a>
    </section>
  </article>`;
  bind();
}

function bind() {
  const p = data.project;
  $$('[data-mood]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = data.moodboard[+b.dataset.mood];
      const main = $('#mood-main');
      main.className = `mood-main ${gcls(m, 'teal')}`;
      main.style.cssText = bg(m);
      $$('[data-mood]').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  $('#copy-btn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(location.href).catch(() => {});
    toast('Link copied');
  });
  const save = $('#save-btn');
  save &&
    save.addEventListener('click', async () => {
      try {
        const { saved } = await api.post(`/projects/${p.id}/save`);
        p.saved = saved;
        save.innerHTML = `${icon('bookmark', 'icon-sm')} ${saved ? 'Saved' : 'Save'}`;
        toast(saved ? 'Saved to your gallery' : 'Removed from your gallery');
      } catch (e) {
        handleError(e);
      }
    });
  $$('[data-apply]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!currentUser) return (location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
      const role = data.roles.find((r) => r.id === +b.dataset.apply);
      openModal({
        title: `Apply for ${role.title}`,
        subtitle: `Your note goes to ${p.owner.name}, along with a link to your profile.`,
        confirm: 'Send application',
        body: `<textarea class="textarea" name="message" rows="4" placeholder="Why you, and a link to relevant work"></textarea>`,
        onConfirm: async (_el, form) => {
          await api.post(`/roles/${role.id}/apply`, { message: form.message.value });
          toast('Application sent');
        },
      });
    })
  );
  const edit = $('#edit-btn');
  edit && edit.addEventListener('click', editPage);
}

function editPage() {
  const p = data.project;
  const notes = p.notes.length ? p.notes : [{ heading: '', body: '' }];
  openModal({
    title: 'Edit public page',
    subtitle: 'Notes and methodology appear on your public preview.',
    wide: true,
    confirm: 'Save page',
    body: `
      <div class="field"><span class="label">Creator’s notes</span><div class="stack gap-8" id="note-list">${notes
        .map((n) => `<div class="edit-block"><input class="input" data-h placeholder="Heading, e.g. Where it came from" value="${esc(n.heading)}"><textarea class="textarea" data-b rows="3" placeholder="A short paragraph">${esc(n.body)}</textarea></div>`)
        .join('')}</div>
        <button type="button" class="btn btn-light btn-sm" id="add-note" style="align-self:flex-start">${icon('plus', 'icon-sm')} Add note</button></div>
      <label class="field"><span class="label">Methodology <span class="faint">(one per line, as “Label: detail”)</span></span>
        <textarea class="textarea" name="method" rows="4">${esc(p.methodology.map((m) => `${m.label}: ${m.text}`).join('\n'))}</textarea></label>`,
    onOpen: (el) =>
      el.querySelector('#add-note').addEventListener('click', () =>
        el.querySelector('#note-list').insertAdjacentHTML('beforeend', `<div class="edit-block"><input class="input" data-h placeholder="Heading"><textarea class="textarea" data-b rows="3" placeholder="A short paragraph"></textarea></div>`)
      ),
    onConfirm: async (el, form) => {
      const notesOut = [...el.querySelectorAll('.edit-block')]
        .map((b) => ({ heading: b.querySelector('[data-h]').value.trim(), body: b.querySelector('[data-b]').value.trim() }))
        .filter((n) => n.heading || n.body);
      const methodology = form.method.value
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
          const i = l.indexOf(':');
          return i > 0 ? { label: l.slice(0, i).trim(), text: l.slice(i + 1).trim() } : { label: l, text: '' };
        });
      await api.patch(`/projects/${p.id}`, { notes: notesOut, methodology });
      data = await api.get(`/projects/${id}`);
      render();
      toast('Page updated');
    },
  });
}

render();
