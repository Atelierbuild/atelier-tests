import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, emptyState, openModal, toast, handleError } from '../ui.js';
import { lessonCard, academyNav, levelChip, LEVEL_LABEL } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
const slug = params().f;
let poll;

function roleCard(r) {
  return `<div class="match-row${r.fits ? '' : ' stretch'}">
    <span class="match-art ${r.project.cover_url ? '' : 'g-' + esc(r.project.gradient)}" ${r.project.cover_url ? `style="background-image:url('${esc(r.project.cover_url)}')"` : ''}>${icon('film', 'icon-sm')}</span>
    <div class="grow"><strong>${esc(r.title)}</strong> ${levelChip(r.level)}
      <div class="small muted"><a href="/public.html?id=${r.project.id}">${esc(r.project.name)}</a> · ${esc(r.terms)}${r.fits ? '' : ' · a step above your level'}</div></div>
    ${r.joined ? `<a class="btn btn-light btn-sm" href="/project.html?id=${r.project.id}">On the team</a>` : `<button class="btn btn-dark btn-sm" data-join="${r.id}">Join through Spring</button>`}
  </div>`;
}

async function render() {
  const d = await api.get(`/spring/fields/${encodeURIComponent(slug)}`);
  const { field, lessons, me, matches } = d;
  document.title = `${field.name} · Spring · Atelier`;
  $('#topbar .crumbs').innerHTML = `<a href="/spring.html">Spring</a>${icon('chevronRight')}<span class="current">${esc(field.name)}</span>`;
  const building = field.status === 'generating';
  $('#content').innerHTML = `
  <div class="academy">
    ${academyNav(field, lessons)}
    <div class="academy-main">
      <section class="learn-hero">
        <div class="eyebrow">Spring · ${esc(field.name)}${field.custom ? ' · Built by AI' : ''}</div>
        <h1>Learn to create with Spring</h1>
        <p class="learn-sub">${esc(field.summary || 'Courses, tutorials and practical experience from selected projects in your field.')}</p>
        <div class="chips">
          <a class="chip" href="#roles">${icon('book', 'icon-sm')} Projects</a>
          <a class="chip" href="#path">${icon('play', 'icon-sm')} Tutorials</a>
          <a class="chip" href="/spring-group.html?f=${esc(field.slug)}">${icon('users', 'icon-sm')} ${d.group ? `Group ${d.group.number}` : 'Join a group'}</a>
          ${currentUser && !building ? `<span class="chip chip-static">Your level: <strong>${LEVEL_LABEL[me.level]}</strong> · ${me.done}/${me.total}</span>` : ''}
        </div>
      </section>
      ${
        building
          ? `<div class="building-card">${icon('sparkles')}<div><strong>Writing your ${esc(field.name)} path…</strong>
              <p class="small muted">Spring is planning the lessons, from first steps to professional work, and finding free videos for each. This takes up to a minute.</p></div></div>
             <div class="lesson-grid mt-16">${'<div class="skeleton" style="height:200px"></div>'.repeat(6)}</div>`
          : `${field.error ? `<p class="tiny muted mt-16">${esc(field.error)}${field.can_rebuild ? ' <button class="link-btn" id="rebuild">Try the AI again</button>' : ''}</p>` : field.can_rebuild ? `<p class="tiny muted mt-16">Not quite right? <button class="link-btn" id="rebuild">Rebuild this path</button></p>` : ''}
            <div class="section-head mt-24" id="path"><h2 class="h3">Your path</h2><span class="small muted">${me.done}/${lessons.length} complete</span></div>
            ${lessons.length ? `<div class="lesson-grid">${lessons.map(lessonCard).join('')}</div>` : emptyState('cap', 'No lessons yet', 'This path is being written.')}
            <div class="section-head mt-24" id="roles"><h2 class="h3">Projects looking for you</h2><span class="small muted">Matched to this path and your level</span></div>
            <p class="small muted" style="margin:-6px 0 12px">Joining through Spring can’t be turned down. Every role pays at least a 2% share of the project, or money.</p>
            ${matches.length ? `<div class="match-list">${matches.map(roleCard).join('')}</div>` : emptyState('folder', 'No matching roles right now', 'As teams post roles for this field, they show up here.')}`
      }
    </div>
  </div>`;

  clearTimeout(poll);
  if (building) poll = setTimeout(() => render().catch(() => {}), 2500);
  $('#rebuild')?.addEventListener('click', async () => {
    await api.post(`/spring/fields/${field.slug}/rebuild`).catch(handleError);
    render();
  });
  $$('[data-join]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!currentUser) return (location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
      const r = matches.find((x) => x.id === +b.dataset.join);
      openModal({
        title: `Join ${r.project.name} as ${r.title}`,
        subtitle: 'Through Spring you’re in straight away: the team can’t turn you down.',
        confirm: 'Join the project',
        body: `<div class="join-terms">
            <div><span class="tiny muted">Role</span><strong>${esc(r.title)}</strong></div>
            <div><span class="tiny muted">Level</span><strong>${LEVEL_LABEL[r.level]}</strong></div>
            <div><span class="tiny muted">You’re paid</span><strong>${esc(r.terms === 'Terms to be agreed' ? '2% share (Spring minimum)' : r.terms)}</strong></div></div>
          <label class="field mt-16"><span class="label">A note to the team <span class="muted">(optional)</span></span>
            <textarea class="textarea" name="message" rows="3" placeholder="Say hi and what you’re hoping to learn"></textarea></label>`,
        onConfirm: async (_el, f) => {
          const { project_id } = await api.post(`/spring/roles/${r.id}/join`, { message: f.message.value });
          toast(`You’re on the ${r.project.name} team`);
          location.href = `/project.html?id=${project_id}`;
        },
      });
    })
  );
}

render().catch(() => {
  $('#content').innerHTML = emptyState('cap', 'Path not found', 'Pick a field from Spring.', `<a class="btn btn-dark btn-sm mt-8" href="/spring.html">Back to Spring</a>`);
});
