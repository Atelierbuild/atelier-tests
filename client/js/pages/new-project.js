// "Create Your Project" wizard: name → type → description → team → mood board → invite & create.
import { api } from '../api.js';
import { icon, LOGO_SVG } from '../icons.js';
import { $, esc, params, toast, handleError, attachMic } from '../ui.js';

const me = await api.get('/auth/me').then((r) => r.user).catch(() => null);
if (!me) location.replace('/login.html?next=/new-project.html');

const CATEGORIES = ['Film', 'Visual Art', 'Technology', 'Music', 'Writing', 'Other'];
const draftKey = 'atelier.wizard.draft';
const state = Object.assign(
  { name: '', type: '', category: 'Film', description: '', team_name: '', solo: false, moodboard: [], invites: [], is_public: false },
  JSON.parse(sessionStorage.getItem(draftKey) || '{}')
);
let step = 0;
// Started from a Spring hand-in: prefill from the deliverable, hand the project in once created.
const handin = params().handin ? JSON.parse(sessionStorage.getItem('atelier.handin') || 'null') : null;
if (handin && !state.name) {
  state.name = handin.name || '';
  state.description = handin.description || '';
}

const STEPS = [
  { key: 'name', title: 'Create your project', sub: 'Name your project', placeholder: 'Enter project name', required: true, send: true },
  { key: 'type', title: 'Create your project', sub: 'What kind of project is it?', placeholder: 'Enter project type or category, e.g. Limited TV series', mic: true, chips: true },
  { key: 'description', title: 'Create your project', sub: 'Write your project description', placeholder: 'Enter project description', mic: true, multiline: true },
  { key: 'team_name', title: 'Create your project', sub: 'Name your team', placeholder: 'Enter team name', mic: true },
  { key: 'moodboard', title: 'Create your project', sub: 'Add inspirations to your mood board · max 5', custom: true },
  { key: 'phases', title: 'Plan your phases', sub: 'Phases group your tasks. Rename them, remove any you don’t need or add your own.', custom: true },
  { key: 'finish', title: 'Invite your team', sub: 'Add collaborators by email. You can always invite more later.', custom: true },
];

// Starting phases per kind of project; people can change them freely.
const PHASE_PRESETS = {
  Film: ['Pre Production Phase', 'Production Phase', 'Post Production Phase'],
  'Visual Art': ['Concept', 'Sketches', 'Final Pieces'],
  Technology: ['Plan', 'Design', 'Build', 'Test', 'Launch'],
  Music: ['Writing', 'Recording', 'Mixing & Mastering', 'Release'],
  Writing: ['Outline', 'Drafting', 'Editing', 'Publishing'],
  Other: ['Plan', 'Make', 'Finish'],
};
const save = () => sessionStorage.setItem(draftKey, JSON.stringify(state));

function dots() {
  return `<div class="dots" aria-label="Step ${step + 1} of ${STEPS.length}">${STEPS.map((_, i) => `<span class="${i === step ? 'on' : i < step ? 'done' : ''}"></span>`).join('')}</div>`;
}

// ---- AI timeline (on the phases step) ----
const DURATIONS = [
  [14, '2 weeks'],
  [30, '1 month'],
  [60, '2 months'],
  [90, '3 months'],
  [180, '6 months'],
];
const planCount = () => (state.plan || []).reduce((n, t) => n + (t ? t.length : 0), 0);
const dayLabel = (day) => {
  const d = new Date();
  d.setDate(d.getDate() + day);
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
let planning = false;

function aiCard() {
  const n = planCount();
  if (n) {
    return `<div class="ai-plan on">
        <span class="ai-plan-icon">${icon('sparkles', 'icon-sm')}</span>
        <div class="grow"><strong>${n} tasks planned over ${DURATIONS.find((d) => d[0] === state.days)?.[1] || state.days + ' days'}</strong>
          <span class="tiny muted">Rename phases, remove tasks you don’t need, or try again.</span></div>
        <button type="button" class="btn btn-light btn-sm" id="ai-again">Try again</button>
        <button type="button" class="icon-btn" id="ai-clear" aria-label="Remove the planned tasks">${icon('x', 'icon-sm')}</button>
      </div>`;
  }
  return `<div class="ai-plan">
      <div class="ai-plan-top">
        <span class="ai-plan-icon">${icon('sparkles', 'icon-sm')}</span>
        <div class="grow"><strong>Let AI build your timeline</strong>
          <span class="tiny muted">Phases and dated tasks for ${esc(state.type || state.category || 'your project')}. You can edit everything.</span></div>
      </div>
      <div class="ai-plan-row">
        <div class="ai-durations" role="radiogroup" aria-label="How long will it take?">${DURATIONS.map(
          ([d, label]) => `<button type="button" class="chip${(state.days || 30) === d ? ' active' : ''}" data-days="${d}">${label}</button>`
        ).join('')}</div>
        <button type="button" class="btn btn-dark btn-sm" id="ai-build" ${planning ? 'disabled' : ''}>${planning ? '<span class="spinner"></span> Planning…' : `${icon('sparkles', 'icon-sm')} Build my timeline`}</button>
      </div>
    </div>`;
}

function phaseTasks(i) {
  const tasks = (state.plan || [])[i] || [];
  if (!tasks.length) return '';
  return `<ul class="ph-tasks">${tasks
    .map(
      (t, j) => `<li><span class="ph-task-title">${esc(t.title)}</span><span class="ph-task-date">${dayLabel(t.day)}</span>
        <button type="button" class="icon-btn" data-task-rm="${i}:${j}" aria-label="Remove ${esc(t.title)}">${icon('x', 'icon-sm')}</button></li>`
    )
    .join('')}</ul>`;
}

function stepBody(s) {
  if (s.key === 'moodboard') {
    const slots = Array.from({ length: 5 }, (_, i) => {
      const m = state.moodboard[i];
      return m
        ? `<div class="mood-slot filled" style="background-image:url('${esc(m.url)}')"><button class="icon-btn remove" data-remove="${i}" aria-label="Remove image">${icon('x', 'icon-sm')}</button></div>`
        : `<div class="mood-slot">${icon('image', 'icon-sm')}</div>`;
    }).join('');
    return `<label class="mood-drop" id="mood-drop">${icon('plus', 'icon-lg')}<span>Drop images or click to upload</span>
        <input type="file" accept="image/*" multiple class="sr-only" id="mood-file"></label>
      <div class="mood-grid">${slots}</div>`;
  }
  if (s.key === 'phases') {
    if (!Array.isArray(state.phases)) state.phases = [...(PHASE_PRESETS[state.category] || PHASE_PRESETS.Film)];
    return `<div class="phase-edit">
        ${aiCard()}
        <div class="phase-presets">${Object.keys(PHASE_PRESETS).map((k) => `<button type="button" class="chip${k === state.category ? ' active' : ''}" data-preset="${esc(k)}">${esc(k)}</button>`).join('')}</div>
        <ol class="phase-list">${state.phases
          .map(
            (ph, i) => `<li><span class="ph-num">${i + 1}</span><input class="input" data-ph="${i}" value="${esc(ph)}" maxlength="80" aria-label="Phase ${i + 1} name">
              <button type="button" class="icon-btn ph-up" data-ph-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">${icon('arrowRight', 'icon-sm')}</button>
              <button type="button" class="icon-btn" data-ph-rm="${i}" aria-label="Remove phase">${icon('x', 'icon-sm')}</button>${phaseTasks(i)}</li>`
          )
          .join('')}</ol>
        ${state.phases.length < 12 ? `<button type="button" class="btn btn-light btn-sm" id="ph-add">${icon('plus', 'icon-sm')} Add a phase</button>` : ''}
        ${state.phases.length ? '' : '<p class="tiny muted">No phases: tasks will sit in one list. You can add phases later.</p>'}
      </div>`;
  }
  if (s.key === 'finish') {
    const invite = state.solo
      ? `<div class="solo-note">${icon('user', 'icon-sm')}<span><strong>Just you for now.</strong> Invite people any time from the project’s Team tab.</span></div>`
      : `<div class="composer"><input type="email" id="invite-input" placeholder="teammate@studio.com, press Enter" aria-label="Invite by email">
        <div class="composer-actions"><span class="hint">Only people with an Atelier account can be added for now.</span><button class="send-btn" id="invite-add" aria-label="Add">${icon('plus', 'icon-sm')}</button></div></div>
      <div class="invite-list" id="invite-list">${state.invites.map((e, i) => `<span class="chip">${esc(e)}<button data-uninvite="${i}" aria-label="Remove ${esc(e)}">${icon('x', 'icon-sm')}</button></span>`).join('')}</div>`;
    return `${invite}
      <div class="vis-toggle" role="radiogroup" aria-label="Visibility">
        <label><input type="radio" name="vis" value="private" ${state.is_public ? '' : 'checked'}><span><strong>Private</strong><br><span class="muted tiny">${state.solo ? 'Only you' : 'Only your team'}</span></span></label>
        <label><input type="radio" name="vis" value="public" ${state.is_public ? 'checked' : ''}><span><strong>Public preview</strong><br><span class="muted tiny">Listed in Discovery</span></span></label>
      </div>
      <dl class="summary">
        <div><dt>Project</dt><dd>${esc(state.name)}</dd></div>
        <div><dt>Type</dt><dd>${esc(state.type || state.category)}</dd></div>
        <div><dt>Team</dt><dd>${state.solo ? `Solo · ${esc(me?.name || 'You')}` : esc(state.team_name || 'Team ' + state.name.replace(/^project\s+/i, ''))}</dd></div>
        <div><dt>Phases</dt><dd>${(state.phases || PHASE_PRESETS[state.category] || []).map(esc).join(' → ') || 'None'}</dd></div>
        ${planCount() ? `<div><dt>Tasks</dt><dd>${planCount()} planned, with due dates</dd></div>` : ''}
        <div><dt>Mood board</dt><dd>${state.moodboard.length} image${state.moodboard.length === 1 ? '' : 's'}</dd></div>
      </dl>`;
  }
  const val = esc(state[s.key] || '');
  const field = s.multiline
    ? `<textarea id="wiz-input" rows="3" placeholder="${esc(s.placeholder)}" aria-label="${esc(s.sub)}">${val}</textarea>`
    : `<textarea id="wiz-input" rows="1" placeholder="${esc(s.placeholder)}" aria-label="${esc(s.sub)}">${val}</textarea>`;
  return `<div class="composer wiz-box">${field}
      <div class="composer-actions">
        ${s.mic ? `<button class="mic-btn" id="mic" type="button" aria-label="Dictate">${icon('mic', 'icon-sm')}</button>` : '<span></span>'}
        ${s.send ? `<button class="send-btn" id="send" type="button" aria-label="Next">${icon('send')}</button>` : ''}
      </div>
    </div>
    ${
      s.key === 'team_name'
        ? `<label class="solo-check"><input type="checkbox" id="solo" ${state.solo ? 'checked' : ''}><span><strong>Just me: it’s a solo project</strong><span class="muted tiny">No team name or invites. You can add people later.</span></span></label>`
        : ''
    }
    ${s.chips ? `<div class="cat-chips" role="radiogroup" aria-label="Category">${CATEGORIES.map((c) => `<button type="button" class="chip${state.category === c ? ' active' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>` : ''}`;
}

function render() {
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  $('#root').innerHTML = `
  <div class="ambient">
    <div class="float-card wiz-card" role="dialog" aria-labelledby="wiz-title">
      <div class="float-head"><span class="brand">${LOGO_SVG}Atelier</span>
        <button class="icon-btn" id="wiz-close" aria-label="Close and discard">${icon('x', 'icon-sm')}</button></div>
      <div class="wiz-step">
        ${stepBody(s)}
        <h1 class="wiz-title" id="wiz-title">${esc(s.key === 'finish' && state.solo ? 'Ready to create' : s.title)}</h1>
        <p class="wiz-sub">${esc(s.key === 'finish' && state.solo ? 'Choose who can see it, check the details, and you’re set.' : s.sub)}</p>
      </div>
      <div class="wiz-foot">${dots()}
        <div class="row gap-8">
          <button class="btn btn-light" id="back" ${step === 0 ? 'disabled' : ''}>Back</button>
          <button class="btn btn-dark" id="next">${last ? `${icon('check', 'icon-sm')} Create project` : 'Next'}</button>
        </div>
      </div>
    </div>
  </div>`;
  bind(s);
}

function grow(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 200) + 'px';
}

function bind(s) {
  $('#wiz-close').addEventListener('click', () => {
    sessionStorage.removeItem(draftKey);
    history.length > 1 ? history.back() : (location.href = '/');
  });
  $('#back').addEventListener('click', () => {
    step = Math.max(0, step - 1);
    render();
  });
  $('#next').addEventListener('click', next);
  const input = $('#wiz-input');
  if (input) {
    grow(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.addEventListener('input', () => {
      state[s.key] = input.value;
      save();
      grow(input);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        next();
      }
    });
  }
  const mic = $('#mic');
  mic && input && attachMic(mic, input);
  const send = $('#send');
  send && send.addEventListener('click', next);
  document.querySelectorAll('[data-cat]').forEach((b) =>
    b.addEventListener('click', () => {
      state.category = b.dataset.cat;
      save();
      document.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('active', x === b));
    })
  );

  const solo = $('#solo');
  if (solo) {
    const sync = () => {
      $('.wiz-box').classList.toggle('is-off', solo.checked);
      input.disabled = solo.checked;
    };
    solo.addEventListener('change', () => {
      state.solo = solo.checked;
      save();
      sync();
      if (!solo.checked) input.focus();
    });
    sync();
  }
  if (s.key === 'moodboard') bindMood();
  if (s.key === 'phases') bindPhases();
  if (s.key === 'finish') bindInvites();
}

function bindPhases() {
  document.querySelectorAll('[data-ph]').forEach((inp) =>
    inp.addEventListener('input', () => {
      state.phases[+inp.dataset.ph] = inp.value;
      save();
    })
  );
  document.querySelectorAll('[data-ph-rm]').forEach((b) =>
    b.addEventListener('click', () => {
      state.phases.splice(+b.dataset.phRm, 1);
      state.plan?.splice(+b.dataset.phRm, 1);
      save();
      render();
    })
  );
  document.querySelectorAll('[data-ph-up]').forEach((b) =>
    b.addEventListener('click', () => {
      const i = +b.dataset.phUp;
      [state.phases[i - 1], state.phases[i]] = [state.phases[i], state.phases[i - 1]];
      if (state.plan) [state.plan[i - 1], state.plan[i]] = [state.plan[i] || [], state.plan[i - 1] || []];
      save();
      render();
    })
  );
  document.querySelectorAll('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      state.phases = [...PHASE_PRESETS[b.dataset.preset]];
      state.plan = null;
      save();
      render();
    })
  );
  document.querySelectorAll('[data-days]').forEach((b) =>
    b.addEventListener('click', () => {
      state.days = +b.dataset.days;
      save();
      document.querySelectorAll('[data-days]').forEach((x) => x.classList.toggle('active', x === b));
    })
  );
  const build = async () => {
    planning = true;
    render();
    try {
      const out = await api.post('/plan/draft', {
        name: state.name,
        type: state.type,
        category: state.category,
        description: state.description,
        days: state.days || 30,
        solo: state.solo,
        phases: state.phases,
      });
      state.days = out.days;
      state.phases = out.phases.map((p) => p.name);
      state.plan = out.phases.map((p) => p.tasks);
      save();
      if (out.source === 'template') toast('The AI is busy, so here’s a starter plan for this kind of project. Edit it freely.');
    } catch (e) {
      handleError(e);
    } finally {
      planning = false;
      render();
    }
  };
  $('#ai-build')?.addEventListener('click', build);
  $('#ai-again')?.addEventListener('click', build);
  $('#ai-clear')?.addEventListener('click', () => {
    state.plan = null;
    save();
    render();
  });
  document.querySelectorAll('[data-task-rm]').forEach((b) =>
    b.addEventListener('click', () => {
      const [i, j] = b.dataset.taskRm.split(':').map(Number);
      state.plan[i].splice(j, 1);
      save();
      render();
    })
  );
  $('#ph-add')?.addEventListener('click', () => {
    state.phases.push(`Phase ${state.phases.length + 1}`);
    if (state.plan) state.plan.push([]);
    save();
    render();
    const all = document.querySelectorAll('[data-ph]');
    const last = all[all.length - 1];
    last.focus();
    last.select();
  });
}

function bindMood() {
  const drop = $('#mood-drop');
  const file = $('#mood-file');
  const handle = async (files) => {
    const room = 5 - state.moodboard.length;
    if (room <= 0) return toast('Mood board is full (max 5).', 'error');
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, room);
    drop.querySelector('span').textContent = 'Uploading…';
    for (const f of list) {
      try {
        const { url } = await api.upload(f);
        state.moodboard.push({ url, label: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
      } catch (e) {
        handleError(e);
      }
    }
    save();
    render();
  };
  file.addEventListener('change', () => handle(file.files));
  ['dragenter', 'dragover'].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add('drag');
    })
  );
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('drag')));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    handle(e.dataTransfer.files);
  });
  document.querySelectorAll('[data-remove]').forEach((b) =>
    b.addEventListener('click', () => {
      state.moodboard.splice(+b.dataset.remove, 1);
      save();
      render();
    })
  );
}

function bindInvites() {
  document.querySelectorAll('[name=vis]').forEach((r) =>
    r.addEventListener('change', () => {
      state.is_public = r.value === 'public' && r.checked;
      save();
    })
  );
  const input = $('#invite-input');
  if (!input) return; // solo project: nobody to invite yet
  const add = () => {
    const emails = input.value.split(/[\s,;]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!emails.length && input.value.trim()) return toast('That doesn’t look like an email.', 'error');
    for (const e of emails) if (!state.invites.includes(e.toLowerCase())) state.invites.push(e.toLowerCase());
    save();
    render();
    $('#invite-input').focus();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  });
  $('#invite-add').addEventListener('click', add);
  document.querySelectorAll('[data-uninvite]').forEach((b) =>
    b.addEventListener('click', () => {
      state.invites.splice(+b.dataset.uninvite, 1);
      save();
      render();
    })
  );
}

async function next() {
  const s = STEPS[step];
  if (s.required && !String(state[s.key] || '').trim()) {
    toast('Give your project a name to continue.', 'error');
    $('#wiz-input') && $('#wiz-input').focus();
    return;
  }
  if (step < STEPS.length - 1) {
    step++;
    render();
    return;
  }
  const btn = $('#next');
  btn.disabled = true;
  btn.textContent = 'Creating…';
  try {
    const body = { ...state, plan: planCount() ? state.plan : undefined };
    if (state.solo) Object.assign(body, { team_name: me?.name || '', invites: [] });
    const { project, invites_not_found } = await api.post('/projects', body);
    sessionStorage.removeItem(draftKey);
    if (handin) {
      sessionStorage.removeItem('atelier.handin');
      try {
        await api.post(`/spring/deliverables/${handin.deliverable}/submit`, { project_id: project.id });
        sessionStorage.setItem('atelier.flash', `Project created and handed in for “${handin.title}”.`);
      } catch {
        sessionStorage.setItem('atelier.flash', 'Project created. Hand it in from your Spring path.');
      }
      location.href = `/project.html?id=${project.id}`;
      return;
    }
    if (invites_not_found && invites_not_found.length) {
      sessionStorage.setItem('atelier.flash', `Project created. ${invites_not_found.length} invite(s) don’t have Atelier accounts yet.`);
    } else {
      sessionStorage.setItem('atelier.flash', planCount() ? `Project created with ${planCount()} planned tasks.` : 'Project created. Add your first task!');
    }
    location.href = `/project.html?id=${project.id}`;
  } catch (e) {
    handleError(e);
    btn.disabled = false;
    btn.textContent = 'Create project';
  }
}

if (params().first) toast(`Welcome to Atelier, ${me.name.split(' ')[0]}!`);
render();
