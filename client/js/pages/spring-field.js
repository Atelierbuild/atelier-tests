import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, params, emptyState, openModal, toast, handleError, isDev } from '../ui.js';
import { lessonCard, academyNav, levelChip, LEVEL_LABEL } from '../spring-shared.js';
import { openWorkEditor } from '../works-ui.js';

await mountShell({ active: 'spring', publicPage: true, rail: true });
const slug = params().f;
let poll;

function roleCard(r) {
  return `<div class="match-row${r.fits ? '' : ' stretch'}">
    <span class="match-art ${r.project.cover_url ? '' : 'g-' + esc(r.project.gradient)}" ${r.project.cover_url ? `style="background-image:url('${esc(r.project.cover_url)}')"` : ''}>${icon('film', 'icon-sm')}</span>
    <div class="grow"><strong>${esc(r.title)}</strong> ${levelChip(r.level)}
      <div class="small muted"><a href="/public.html?id=${r.project.id}">${esc(r.project.name)}</a> · ${esc(r.terms)}${r.fits ? '' : ' · a step above your level'}</div>
      ${r.description ? `<p class="small role-snippet">${esc(r.description)}</p>` : ''}</div>
    ${r.joined ? `<a class="btn btn-light btn-sm" href="/project.html?id=${r.project.id}">On the team</a>` : `<button class="btn btn-dark btn-sm" data-join="${r.id}">Join through Spring</button>`}
  </div>`;
}

const STAGES = ['beginner', 'intermediate', 'expert'];
const STAGE_NOTE = {
  beginner: 'Learn the tools and make your first complete pieces.',
  intermediate: 'Work to briefs, show your process and make things with others.',
  expert: 'Lead work, build your portfolio and teach what you know.',
};

function deliverableCard(dv, n) {
  const sub = dv.submission;
  return `<div class="deliv${sub ? ' done' : ''}">
    <span class="deliv-num">${sub ? icon('check', 'icon-sm') : n}</span>
    <div class="grow"><strong>${esc(dv.title)}</strong><p class="small muted">${esc(dv.brief)}</p>
      ${sub ? `<a class="deliv-work" href="${sub.type === 'project' ? `/project.html?id=${sub.project_id}` : `/work.html?id=${sub.work_id}`}">${sub.type === 'project' ? icon('folder', 'icon-sm') : ''}<span class="${sub.cover_url ? '' : 'g-' + esc(sub.gradient || 'plum')}" ${sub.cover_url ? `style="background-image:url('${esc(sub.cover_url)}')"` : ''}></span>${esc(sub.title)}</a>` : ''}</div>
    ${currentUser ? (sub ? `<button class="btn btn-ghost btn-sm" data-deliv="${dv.id}">Change</button>` : `<button class="btn btn-dark btn-sm" data-deliv="${dv.id}">${icon('upload', 'icon-sm')} Hand in</button>`) : ''}
  </div>`;
}

function stageSection(lv, lessons, deliverables, me) {
  const st = me.stages[lv];
  const mine = lessons.filter((l) => l.level === lv);
  const dels = deliverables.filter((x) => x.level === lv);
  return `<section class="stage${st.complete ? ' complete' : ''}${me.level === lv ? ' current' : ''}" id="stage-${lv}">
    <header class="stage-head">
      <div><h2 class="h3">${LEVEL_LABEL[lv]}</h2><p class="small muted">${esc(STAGE_NOTE[lv])}</p></div>
      <div class="stage-meter"><span>${st.lessons_done}/${st.lessons} lessons</span><span>${st.done}/${st.of} deliverables</span>
        <i><b style="width:${st.of ? Math.round((st.done / st.of) * 100) : 0}%"></b></i></div>
    </header>
    ${mine.length ? `<div class="lesson-grid">${mine.map(lessonCard).join('')}</div>` : '<p class="small muted">No lessons in this stage yet.</p>'}
    <div class="deliv-head"><strong class="small">Stage deliverables</strong><span class="tiny muted">${st.complete ? (lv === 'expert' ? 'Path complete' : `Done: you’re ${LEVEL_LABEL[STAGES[STAGES.indexOf(lv) + 1]]}`) : `Hand in all ${st.of} as works to ${lv === 'expert' ? 'complete the path' : `reach ${LEVEL_LABEL[STAGES[STAGES.indexOf(lv) + 1]]}`}`}</span></div>
    <div class="deliv-list">${dels.map((x, i) => deliverableCard(x, i + 1)).join('')}</div>
  </section>`;
}

async function render() {
  const d = await api.get(`/spring/fields/${encodeURIComponent(slug)}`);
  const { field, lessons, me, matches, deliverables } = d;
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
          ${currentUser && !field.started && !building ? `<button class="chip chip-solid" id="start-path">${icon('play', 'icon-sm')} Start this path</button>` : ''}
          <a class="chip" href="#roles">${icon('book', 'icon-sm')} Projects</a>
          <a class="chip" href="#path">${icon('play', 'icon-sm')} Tutorials</a>
          <a class="chip" href="/spring-group.html?f=${esc(field.slug)}">${icon('users', 'icon-sm')} ${d.group ? `Group ${d.group.number}` : 'Join a group'}</a>
          ${currentUser && !building ? `<span class="chip chip-static">Your level: <strong>${LEVEL_LABEL[me.level]}</strong>${me.certified ? ' · Path complete' : ''}</span>` : ''}
        </div>
      </section>
      ${
        building
          ? `<div class="building-card">${icon('sparkles')}<div><strong>Writing your ${esc(field.name)} path…</strong>
              <p class="small muted">Spring is planning the lessons, from first steps to professional work, and finding free videos for each. This takes up to a minute.</p></div></div>
             <div class="lesson-grid mt-16">${'<div class="skeleton" style="height:200px"></div>'.repeat(6)}</div>`
          : `${field.error ? `<p class="tiny muted mt-16">${esc(field.error)}${field.can_rebuild ? ' <button class="link-btn" id="rebuild">Try again</button>' : ''}</p>` : field.can_rebuild ? `<p class="tiny muted mt-16">Not quite right? <button class="link-btn" id="rebuild">Rebuild this path</button></p>` : ''}
            ${!d.upgrading && !d.personal && field.upgrade_error && !field.detailed && field.can_upgrade ? `<div class="notice-card mt-16">${icon('info')}<div class="grow"><strong>Spring couldn’t write a more detailed path yet</strong>
                <p class="small muted">${esc(/quota|limit|429/i.test(field.upgrade_error) ? 'Spring has reached its limit for writing paths today. It resets within a day.' + (isDev ? ' Adding a second free key (Groq) in .env avoids this.' : '') : isDev ? field.upgrade_error : 'Something went wrong on our side. You can try again in a little while.')}</p></div>
                <button class="btn btn-light btn-sm" id="upgrade">Try again</button></div>` : ''}
            ${d.upgrading && !d.personal && !field.started ? `<div class="building-card mt-16">${icon('sparkles')}<div><strong>${field.detailed ? 'Regenerating this path…' : 'Writing a more detailed path…'}</strong><p class="small muted">Spring is expanding this path with more lessons, videos and stage deliverables. It updates here when it’s ready.</p></div></div>` : ''}
            <div class="section-head mt-24" id="path"><h2 class="h3">Your path</h2><span class="row gap-12"><span class="small muted">${me.done}/${lessons.length} lessons · hand in each stage’s 3 deliverables to level up</span>
              ${field.can_regenerate && !d.regenerating ? `<button class="btn btn-light btn-sm" id="regenerate">${icon('refresh', 'icon-sm')} Regenerate for me</button>` : ''}</span></div>
            ${d.regenerating ? `<div class="building-card mt-8">${icon('sparkles')}<div><strong>Writing your own version of this path…</strong><p class="small muted">Only you will see it. Your current path stays here until it’s ready.</p></div></div>` : ''}
            ${!d.regenerating && d.personal_error ? `<div class="notice-card mt-8">${icon('info')}<div class="grow"><strong>Your path couldn’t be regenerated</strong><p class="small muted">${esc(/quota|limit|429/i.test(d.personal_error) ? 'Spring has reached its limit for writing paths today. Try again later.' : isDev ? d.personal_error : 'Something went wrong on our side. Try again in a little while.')}</p></div></div>` : ''}
            ${d.personal && !d.regenerating ? `<p class="tiny muted mt-8">${icon('user', 'icon-sm')} You’re on your own version of this path. <button class="link-btn" id="to-shared">Switch to the latest shared path</button></p>` : ''}
            <nav class="stage-tabs">${STAGES.map((lv) => `<a href="#stage-${lv}" class="${me.level === lv ? 'on' : ''}">${me.stages[lv].complete ? icon('checkCircle', 'icon-sm') : ''}${LEVEL_LABEL[lv]}<span>${me.stages[lv].done}/${me.stages[lv].of}</span></a>`).join('')}</nav>
            ${lessons.length ? STAGES.map((lv) => stageSection(lv, lessons, deliverables, me)).join('') : emptyState('cap', 'No lessons yet', 'This path is being written.')}
            <div class="section-head mt-24" id="roles"><h2 class="h3">Projects looking for you</h2><span class="small muted">Matched to this path and your level</span></div>
            <p class="small muted" style="margin:-6px 0 12px">Joining through Spring can’t be turned down. Every role pays at least a 2% share of the project, or money.</p>
            ${matches.length ? `<div class="match-list">${matches.map(roleCard).join('')}</div>` : emptyState('folder', 'No matching roles right now', 'As teams post roles for this field, they show up here.')}`
      }
    </div>
  </div>`;

  clearTimeout(poll);
  if (building || d.upgrading || d.regenerating) poll = setTimeout(() => render().catch(() => {}), building ? 2500 : 5000);
  $('#regenerate')?.addEventListener('click', () =>
    openModal({
      title: `Regenerate ${field.name} for you?`,
      subtitle: 'Spring writes a fresh version of this path: new lessons, videos and stage deliverables. Only you will see it; everyone else keeps their path.',
      confirm: 'Regenerate for me',
      body: `<ul class="confirm-points">
        <li>${icon('check', 'icon-sm')} Your current path stays up until the new one is ready.</li>
        <li>${icon('check', 'icon-sm')} You can switch back to the shared path any time.</li>
        <li>${icon('info', 'icon-sm')} Lessons you’ve marked complete start again on the new version.</li>
        <li>${icon('info', 'icon-sm')} If Spring can’t write a new version right now, nothing changes.</li></ul>`,
      onConfirm: async () => {
        try {
          await api.post(`/spring/fields/${field.slug}/regenerate`);
          toast('Writing your version of the path. It shows here when it’s ready.');
        } catch (e) {
          handleError(e);
        }
        render();
      },
    })
  );
  $('#to-shared')?.addEventListener('click', () =>
    openModal({
      title: 'Switch to the latest shared path?',
      subtitle: 'You’ll follow the same path as everyone else who starts it now.',
      confirm: 'Switch',
      danger: true,
      body: `<ul class="confirm-points"><li>${icon('info', 'icon-sm')} Your own version is removed, with its ticked lessons and hand-ins. Your works and projects stay in your gallery.</li></ul>`,
      onConfirm: async () => {
        await api.del(`/spring/fields/${field.slug}/regenerate`);
        toast('You’re on the shared path');
        render();
      },
    })
  );
  $('#upgrade')?.addEventListener('click', async () => {
    try {
      await api.post(`/spring/fields/${field.slug}/upgrade`);
      render();
    } catch (e) {
      handleError(e);
    }
  });
  $('#start-path')?.addEventListener('click', () =>
    openModal({
      title: `Start the ${field.name} path?`,
      subtitle: `${field.learners ? `${field.learners} ${field.learners === 1 ? 'person is' : 'people are'} on this path.` : 'You’ll be the first on this path.'} You can follow more than one path.`,
      confirm: 'Start this path',
      body: `<ul class="confirm-points">
        <li>${icon('check', 'icon-sm')} It’s added to your paths and your progress is saved.</li>
        <li>${icon('check', 'icon-sm')} You start at Beginner; hand in each stage’s 3 deliverables to move up.</li>
        <li>${icon('check', 'icon-sm')} Teams looking for ${esc(field.name)} learners can find you.</li></ul>
        <label class="row gap-8 small mt-16"><input type="checkbox" name="group" checked> Also put me in a group of up to 20 people like me</label>`,
      onConfirm: async (_el, f) => {
        await api.post(`/spring/fields/${field.slug}/select`);
        if (f.group.checked) {
          const { group, matched_on } = await api.post(`/spring/fields/${field.slug}/group`);
          toast(`You’re on the path and in ${group.name}${matched_on.length ? `, matched on ${matched_on.join(' and ')}` : ''}`);
        } else toast(`You’re on the ${field.name} path`);
        render();
      },
    })
  );
  $$('[data-deliv]').forEach((b) => b.addEventListener('click', () => handIn(deliverables.find((x) => x.id === +b.dataset.deliv), field)));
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
          <div class="role-brief mt-16"><strong class="small">About the role</strong><p>${r.description ? esc(r.description) : 'The team hasn’t described this role yet. Ask them in the team chat once you join.'}</p></div>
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

// Hand in a deliverable: a work (new or from your gallery) or a project (new, in progress
// or finished).
async function handIn(dv, field) {
  let works = [];
  let projects = [];
  try {
    const [u, g] = await Promise.all([api.get(`/users/${encodeURIComponent(currentUser.handle)}`), api.get('/gallery/mine')]);
    works = u.works;
    projects = g.projects;
  } catch {
    /* offer the "new" options only */
  }
  const submit = async (body) => {
    const { me, levelled_up } = await api.post(`/spring/deliverables/${dv.id}/submit`, body);
    toast(levelled_up ? `Stage complete! You’re now ${LEVEL_LABEL[me.level]} in ${field.name}` : 'Handed in');
    render();
  };
  const newWork = () =>
    openWorkEditor(
      { title: dv.title, kind: dv.kind && dv.kind !== 'Other' ? dv.kind : 'Other', year: String(new Date().getFullYear()), role: '', description: dv.brief, tools: '', link: '', cover_url: '', images: [], credits: [], is_public: true },
      (w) => w && submit({ work_id: w.id }).catch(handleError),
      { title: `Hand in: ${dv.title}`, confirm: 'Save and hand in', isNew: true }
    );
  // The project wizard hands the new project in when it's created, then comes back here.
  const newProject = () => {
    sessionStorage.setItem('atelier.handin', JSON.stringify({ deliverable: dv.id, title: dv.title, field: field.slug, name: dv.title, description: dv.brief }));
    location.href = `/new-project.html?handin=${dv.id}`;
  };
  const cur = dv.submission;
  const item = (type, x, label, sub) => `<label class="pick-work"><input type="radio" name="pick" value="${type}:${x.id}" ${cur && ((type === 'work' && cur.work_id === x.id) || (type === 'project' && cur.project_id === x.id)) ? 'checked' : ''}>
      <span class="pw-cover ${x.cover_url ? '' : 'g-' + esc(x.gradient || 'plum')}" ${x.cover_url ? `style="background-image:url('${esc(x.cover_url)}')"` : ''}></span>
      <span class="grow"><strong>${esc(label)}</strong><span class="tiny muted">${sub}</span></span></label>`;
  openModal({
    title: `Hand in: ${dv.title}`,
    subtitle: dv.brief,
    confirm: 'Hand this in',
    wide: true,
    body: `
      <div class="tabs seg pick-tabs" role="tablist">
        <button type="button" class="tab active" data-ptab="works">Works · ${works.length}</button>
        <button type="button" class="tab" data-ptab="projects">Projects · ${projects.length}</button>
      </div>
      <div class="pick-pane" data-pane="works">
        ${works.length ? `<div class="pick-works">${works.map((w) => item('work', w, w.title, `${esc(w.kind)}${w.year ? ' · ' + esc(w.year) : ''}`)).join('')}</div>` : '<p class="small muted">No works in your gallery yet.</p>'}
        <button type="button" class="btn btn-light btn-sm mt-16" id="new-work">${icon('plus', 'icon-sm')} Make a new work for this</button>
      </div>
      <div class="pick-pane" data-pane="projects" hidden>
        ${projects.length ? `<div class="pick-works">${projects.map((pr) => item('project', pr, pr.name, `${pr.finished ? 'Finished' : 'In progress'}${pr.my_role ? ' · ' + esc(pr.my_role) : ''}${pr.category ? ' · ' + esc(pr.category) : ''}`)).join('')}</div>` : '<p class="small muted">You’re not on any projects yet.</p>'}
        <button type="button" class="btn btn-light btn-sm mt-16" id="new-project">${icon('plus', 'icon-sm')} Start a new project for this</button>
      </div>
      ${cur ? `<button type="button" class="btn btn-ghost btn-sm mt-8" id="unsubmit">Take back my hand-in</button>` : ''}`,
    onOpen: (el, close) => {
      el.querySelectorAll('[data-ptab]').forEach((t) =>
        t.addEventListener('click', () => {
          el.querySelectorAll('[data-ptab]').forEach((x) => x.classList.toggle('active', x === t));
          el.querySelectorAll('[data-pane]').forEach((pn) => (pn.hidden = pn.dataset.pane !== t.dataset.ptab));
        })
      );
      if (cur && cur.type === 'project') el.querySelector('[data-ptab=projects]').click();
      el.querySelector('#new-work').addEventListener('click', () => {
        close();
        newWork();
      });
      el.querySelector('#new-project').addEventListener('click', newProject);
      el.querySelector('#unsubmit')?.addEventListener('click', async () => {
        await api.del(`/spring/deliverables/${dv.id}/submit`).catch(handleError);
        close();
        render();
      });
    },
    onConfirm: async (_el, f) => {
      const pick = f.querySelector('input[name=pick]:checked');
      if (!pick) {
        toast('Pick a work or a project, or make a new one', 'error');
        return false;
      }
      const [type, id] = pick.value.split(':');
      await submit(type === 'project' ? { project_id: Number(id) } : { work_id: Number(id) });
    },
  });
}

render().catch(() => {
  $('#content').innerHTML = emptyState('cap', 'Path not found', 'Pick a field from Spring.', `<a class="btn btn-dark btn-sm mt-8" href="/spring.html">Back to Spring</a>`);
});
