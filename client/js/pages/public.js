// Public project preview: what anyone sees when a project is shared or listed in Discovery.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, avatar, toast, handleError, openModal, emptyState } from '../ui.js';

const id = Number(params().id);
await mountShell({ active: params().by ? 'gallery' : 'discover', publicPage: true, rail: true });

const by = params().by || '';
let data;
let credits = { showcase: false, people: [] };
try {
  [data, credits] = await Promise.all([api.get(`/projects/${id}`), api.get(`/projects/${id}/credits`).catch(() => credits)]);
} catch (e) {
  $('#content').innerHTML = emptyState('lock', 'This project isn’t public', e.status === 403 ? 'The team keeps it private for now.' : e.message);
  throw e;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// "Made by" credits: everyone, their role and how many tasks they finished.
function creditsSection(p, person) {
  const people = [...credits.people].sort((a, b) => b.is_lead - a.is_lead || b.tasks_done - a.tasks_done);
  if (!people.length) return '';
  return `<section class="pub-section" id="credits"><h2>${p.finished ? 'Credits' : 'The team'}</h2>
    <div class="credit-grid">${people
      .map(
        (m) => `<a class="credit-card${person && person.id === m.id ? ' me' : ''}" href="/public.html?id=${p.id}&by=${esc(m.handle)}" title="See ${esc(m.name.split(' ')[0])}’s part">
          ${avatar(m, 'md')}<span class="grow"><strong>${esc(m.name)}</strong><span>${esc(m.is_lead ? 'Project lead' : m.role || 'Contributor')}</span></span>
          ${credits.showcase && m.tasks_done ? `<span class="credit-count">${plural(m.tasks_done, 'task')}</span>` : ''}</a>`
      )
      .join('')}</div></section>`;
}

// The finished tasks, phase by phase, with who did each one. Shown when the lead opens it up.
function workSection(p, person) {
  if (!credits.showcase) return '';
  const byTask = new Map();
  credits.people.forEach((m) =>
    m.tasks.forEach((t) => {
      if (!byTask.has(t.id)) byTask.set(t.id, { ...t, people: [] });
      byTask.get(t.id).people.push(m);
    })
  );
  const tasks = [...byTask.values()];
  if (!tasks.length) return '';
  const phases = [];
  tasks.forEach((t) => {
    const name = t.phase || 'Other';
    let ph = phases.find((x) => x.name === name);
    if (!ph) phases.push((ph = { name, tasks: [] }));
    ph.tasks.push(t);
  });
  const mine = (t) => person && t.people.some((x) => x.id === person.id);
  return `<section class="pub-section" id="the-work"><div class="row between wrap gap-8"><h2>The work</h2><span class="small muted">${plural(tasks.length, 'finished task')} across ${plural(phases.length, 'phase')}</span></div>
    ${phases
      .map(
        (ph) => `<div class="work-phase"><h3>${esc(ph.name)}</h3><div class="done-grid">${ph.tasks
          .sort((a, b) => mine(b) - mine(a))
          .map(
            (t) => `<div class="done-task${mine(t) ? ' mine' : ''}">
              <span class="dt-thumb ${t.cover_url ? '' : 'g-' + esc(t.gradient || 'indigo')}" ${t.cover_url ? `style="background-image:url('${esc(t.cover_url)}')"` : ''}>${icon('checkCircle', 'icon-sm')}</span>
              <span class="grow"><strong>${esc(t.title)}</strong><span class="dt-by">${t.people.map((m) => `${avatar(m, 'xs')} ${esc(m.name.split(' ')[0])}`).join(' · ')}</span></span></div>`
          )
          .join('')}</div></div>`
      )
      .join('')}</section>`;
}

// ?by=handle: the project told from one contributor's side, as linked from their profile.
function personHero(p, person) {
  const mineTasks = person.tasks || [];
  const role = person.is_lead ? 'Project lead' : person.role || 'Contributor';
  return `<section class="by-hero">
    <a class="by-back" href="/profile.html?u=${esc(person.handle)}&tab=${person.is_lead ? 'projects' : 'contributions'}">${icon('arrowLeft', 'icon-sm')} ${esc(person.name.split(' ')[0])}’s profile</a>
    <div class="by-id">${avatar(person, 'lg')}
      <div><p class="eyebrow">${esc(role)} on</p><h2>${esc(p.name)}</h2>
        <p class="muted small">${esc(person.name)}${credits.showcase ? ` · ${plural(person.tasks_done, 'task')} completed` : ''}</p></div></div>
    ${
      credits.showcase && mineTasks.length
        ? `<div class="by-tasks">${mineTasks
            .map((t) => `<span class="by-task">${icon('checkCircle', 'icon-sm')}<span><strong>${esc(t.title)}</strong>${t.phase ? `<span>${esc(t.phase)}</span>` : ''}</span></span>`)
            .join('')}</div>`
        : ''
    }</section>`;
}

const bg = (item, fallback) => (item && item.url ? `background-image:url('${esc(item.url)}')` : '');
const gcls = (item, fallback) => (item && item.url ? '' : `g-${esc((item && item.gradient) || fallback)}`);

function render() {
  const p = data.project;
  document.title = `${p.name} · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/discover.html">Explore</a>${icon('chevronRight')}<a href="/projects.html">Projects</a>${icon('chevronRight')}<span class="current">${esc(p.name.replace(/^Project\s+/i, ''))}</span>`;
  const lead = p.owner;
  const person = by ? credits.people.find((m) => m.handle === by) : null;
  if (person) document.title = `${person.name} · ${p.name} · Atelier`;
  if (person)
    $('#topbar .crumbs').innerHTML = `<a href="/gallery.html?tab=creators">Creators</a>${icon('chevronRight')}<a href="/profile.html?u=${esc(person.handle)}">@${esc(person.handle)}</a>${icon('chevronRight')}<span class="current">${esc(p.name)}</span>`;
  const mood = data.moodboard;
  const stats = [
    [p.stats.tasks, 'Number of tasks'],
    [p.stats.members, 'Team members'],
    [p.duration_days ? `${p.duration_days} days` : '—', 'Estimated duration'],
    [p.stats.done, 'Completed tasks'],
    [p.stats.phases, 'Phases'],
  ];
  $('#content').innerHTML = `
  <article class="pub${p.finished ? ' is-finished' : ''}">
    ${person ? personHero(p, person) : ''}
    <section class="pub-hero ${p.cover_url ? 'cover' : 'g-' + esc(p.gradient)}" ${p.cover_url ? `style="background-image:url('${esc(p.cover_url)}')"` : ''}>
      ${p.finished ? `<span class="finished-pill">${icon('checkCircle', 'icon-sm')} Finished${p.year ? ' · ' + esc(p.year) : ''}</span>` : ''}
      <h1>${esc(p.name)}</h1>
      <p class="pub-kicker">${esc([p.type, p.year].filter(Boolean).join(' · '))}</p>
      <p class="pub-logline">${esc(p.description || p.logline)}</p>
      <div class="pub-actions">
        <span class="glass-chip">${avatar(lead, 'xs')} Team Lead · <strong>${esc(lead.name)}</strong></span>
        ${p.is_member ? `<a class="btn btn-white" href="/project.html?id=${p.id}">${icon('play', 'icon-sm')} Open timeline</a>` : p.finished ? `<a class="btn btn-white" href="${credits.showcase ? '#the-work' : '#credits'}">${icon('play', 'icon-sm')} See the work</a>` : `<a class="btn btn-white" href="#roles">${icon('play', 'icon-sm')} See open roles</a>`}
        ${currentUser && !p.is_member ? `<button class="btn btn-glass" id="save-btn">${icon('bookmark', 'icon-sm')} ${p.saved ? 'Saved' : 'Save'}</button>` : ''}
        ${p.is_member ? `<button class="btn btn-glass" id="edit-btn">${icon('edit', 'icon-sm')} Edit page</button>` : ''}
        <button class="btn btn-glass" id="copy-btn">${icon('link', 'icon-sm')} Copy link</button>
      </div>
    </section>

    <div class="stats">${stats.map(([v, l]) => `<div class="stat"><strong>${esc(v)}</strong><span>${esc(l)}</span></div>`).join('')}</div>

    ${p.finished ? creditsSection(p, person) + workSection(p, person) : ''}

    ${p.finished && !data.roles.length ? '' : `<section class="pub-section" id="roles"><h2>Open roles</h2>
      ${
        data.roles.length
          ? `<div class="tile-grid">${data.roles
              .map((r) => `<div class="info-tile role-tile"><div><strong>${esc(r.title)}</strong><span>${esc({ beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' }[r.level] || 'Beginner')} · ${esc(r.terms || r.share || 'Terms to be agreed')}</span>${r.description ? `<p class="role-snippet">${esc(r.description)}</p>` : ''}</div>${p.is_member ? '' : `<button class="btn btn-dark btn-sm" data-apply="${r.id}">Apply</button>`}</div>`)
              .join('')}</div>`
          : '<p class="muted">No open roles right now.</p>'
      }
    </section>`}

    ${p.finished ? '' : creditsSection(p, person) + workSection(p, person)}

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
        body: `<div class="role-brief">
            <div class="role-brief-meta"><span>${esc({ beginner: 'Beginner', intermediate: 'Intermediate', expert: 'Expert' }[role.level] || 'Beginner')}</span><span>${esc(role.terms || 'Terms to be agreed')}</span></div>
            <p>${role.description ? esc(role.description) : `${esc(p.owner.name.split(' ')[0])} hasn’t described this role yet. Ask about it in your note.`}</p></div>
          <label class="field mt-16"><span class="label">Your note</span><textarea class="textarea" name="message" rows="4" placeholder="Why you, and a link to relevant work"></textarea></label>`,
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
