// Storm page: describe what you want to make and the tools you'll use; Storm breaks it
// into parts with step-by-step instructions, then places the workflow on a task's canvas.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, timeAgo, toast, handleError, attachMic, openModal, isDev } from '../ui.js';
import { runStorm } from '../storm-client.js';

await mountShell({ active: 'storm', crumbs: '<span class="current">Storm</span>' });

const TOOLS = ['Blender', 'Figma', 'Photoshop', 'Illustrator', 'Premiere Pro', 'After Effects', 'DaVinci Resolve', 'Procreate', 'Unreal Engine', 'Cinema 4D'];
const EXAMPLES = [
  ['A rainy neon city street at night', 'Blender'],
  ['A 30-second product teaser with kinetic type', 'After Effects, Premiere Pro'],
  ['A mobile app onboarding flow', 'Figma'],
  ['A painted fantasy book cover', 'Procreate'],
];
const LOADING = {
  deep: ['Reading your references…', 'Planning the parts…', 'Writing detailed steps for each part…', 'Adding exact settings and shortcuts…', 'Checking against your references…', 'Almost there…'],
  quick: ['Reading your references…', 'Breaking the job into parts…', 'Writing the steps…', 'Polishing the workflow…'],
};
let depth = localStorage.getItem('atelier.storm.depth') || 'deep';

let projects = [];
let sessions = [];
let status = null;
let refs = []; // uploaded reference images: { url, title }
let current = null;
try {
  [{ projects }, { sessions }, status] = await Promise.all([api.get('/projects'), api.get('/storm'), api.get('/storm/status')]);
} catch (e) {
  handleError(e);
}

$('#content').innerHTML = `
  <div class="storm">
    <header class="storm-hero">
      <span class="storm-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13.4 1.8 4.2 13.1c-.4.5 0 1.2.6 1.2h5.6l-1.1 7.4c-.1.8.9 1.2 1.4.6l9.1-11.4c.4-.5 0-1.2-.6-1.2h-5.5l1.1-7.3c.1-.8-.9-1.2-1.4-.6Z"/></svg></span>
      <h1>Storm a workflow</h1>
      <p class="muted mt-8">Say what you want to make and the tools you’ll use. Storm breaks it into the parts you need to create and writes step-by-step instructions for each, ready to drop onto a task’s canvas.</p>
    </header>
    <form class="composer storm-form" id="storm-form" novalidate>
      <textarea name="goal" rows="3" maxlength="500" placeholder="e.g. A rainy neon city street at night, camera at street level" aria-label="What do you want to make?"></textarea>
      <div class="storm-tools">
        <input name="tools" maxlength="200" placeholder="Tools, e.g. Blender, Substance Painter" aria-label="Tools">
        <div class="tool-row">${TOOLS.map((t) => `<button type="button" class="tool-chip" data-tool="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      </div>
      <div class="ref-row" id="ref-row"></div>
      <div class="depth-row" role="radiogroup" aria-label="How detailed">
        <button type="button" class="depth-opt" data-depth="deep">${icon('layers', 'icon-sm')} Deep guide <span class="faint">· click-by-click, about a minute</span></button>
        <button type="button" class="depth-opt" data-depth="quick">${icon('zap', 'icon-sm')} Quick <span class="faint">· a few seconds</span></button>
      </div>
      <div class="composer-actions">
        <span class="row gap-8">
          <button type="button" class="mic-btn" id="storm-mic" aria-label="Dictate">${icon('mic', 'icon-sm')}</button>
          <label class="ref-add">${icon('image', 'icon-sm')} Add reference<input type="file" accept="image/png,image/jpeg,image/webp" multiple class="sr-only" id="ref-input"></label>
        </span>
        <button class="btn btn-dark btn-sm" id="storm-go">${icon('sparkles', 'icon-sm')} <span>Build workflow</span></button>
      </div>
    </form>
    <div class="examples" id="examples">${EXAMPLES.map(([g, t], i) => `<button type="button" class="example" data-ex="${i}">${icon('zap', 'icon-sm')} ${esc(g)} <span class="faint">· ${esc(t)}</span></button>`).join('')}</div>
    <div class="progress" id="progress" hidden><div class="bar"><i></i></div><p></p></div>
    <p class="engine" id="engine"></p>
    <section id="result"></section>
    <section class="history" id="history"></section>
  </div>`;

const form = $('#storm-form');
attachMic($('#storm-mic'), form.goal);
const syncDepth = () => $$('[data-depth]').forEach((b) => {
  b.classList.toggle('on', b.dataset.depth === depth);
  b.setAttribute('aria-pressed', b.dataset.depth === depth);
});
$$('[data-depth]').forEach((b) =>
  b.addEventListener('click', () => {
    depth = b.dataset.depth;
    localStorage.setItem('atelier.storm.depth', depth);
    syncDepth();
  })
);
syncDepth();
const guideOf = (it) => (it.guide && it.guide.length ? it.guide : (it.steps || []).map((t) => ({ title: t, detail: '', check: '' })));

function renderEngine() {
  const el = $('#engine');
  if (!status || !isDev) return; // setup details are only for whoever runs the server
  el.innerHTML =
    status.provider === 'offline'
      ? `${icon('info', 'icon-sm')} No AI connected, so Storm gives a general outline. <a href="/help.html#storm-ai">Add a free key</a> for steps written for your tools.`
      : `${icon('sparkles', 'icon-sm')} Powered by ${esc(status.label)}${status.vision ? ', reads reference images' : ''}.${status.keyed ? '' : ' <a href="/help.html#storm-ai">Add a free key</a> for faster, sharper results.'}`;
}
renderEngine();

const syncChips = () => {
  const have = form.tools.value.split(',').map((t) => t.trim().toLowerCase());
  $$('[data-tool]').forEach((c) => c.classList.toggle('on', have.includes(c.dataset.tool.toLowerCase())));
};
$$('[data-tool]').forEach((c) =>
  c.addEventListener('click', () => {
    const list = form.tools.value.split(',').map((t) => t.trim()).filter(Boolean);
    const i = list.findIndex((t) => t.toLowerCase() === c.dataset.tool.toLowerCase());
    if (i >= 0) list.splice(i, 1);
    else list.push(c.dataset.tool);
    form.tools.value = list.join(', ');
    syncChips();
  })
);
form.tools.addEventListener('input', syncChips);
$$('[data-ex]').forEach((b) =>
  b.addEventListener('click', () => {
    const [g, t] = EXAMPLES[+b.dataset.ex];
    form.goal.value = g;
    form.tools.value = t;
    syncChips();
    form.goal.focus();
  })
);

// Reference images
function renderRefs() {
  $('#ref-row').innerHTML = refs
    .map((r, i) => `<span class="ref-thumb" style="background-image:url('${esc(r.url)}')" title="${esc(r.title)}"><button type="button" data-rm-ref="${i}" aria-label="Remove reference">${icon('x', 'icon-sm')}</button></span>`)
    .join('');
  $$('[data-rm-ref]').forEach((b) =>
    b.addEventListener('click', () => {
      refs.splice(+b.dataset.rmRef, 1);
      renderRefs();
    })
  );
}
$('#ref-input').addEventListener('change', async (e) => {
  const files = [...e.target.files].slice(0, 3 - refs.length);
  e.target.value = '';
  for (const f of files) {
    try {
      const { url } = await api.upload(f);
      refs.push({ url, title: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
      renderRefs();
    } catch (err) {
      handleError(err);
    }
  }
});

// Result
function renderResult(r) {
  current = r;
  const wf = r.workflow;
  const steps = wf.items.reduce((s, it) => s + it.steps.length, 0);
  $('#result').innerHTML = `
    <div class="wf">
      <div class="wf-head">
        <div><h2 class="h2">${esc(wf.title)}</h2>
          <p class="muted small mt-8">${wf.items.length} parts · ${steps} steps${wf.tools && wf.tools.length ? ' · ' + esc(wf.tools.join(', ')) : ''}${r.provider && r.provider.id === 'offline' ? ' · <span class="tag">Offline outline</span>' : ''}</p></div>
        <div class="row gap-8"><button class="btn btn-light btn-sm" id="wf-copy">${icon('copy', 'icon-sm')} Copy</button><button class="btn btn-dark btn-sm" id="wf-place">${icon('layers', 'icon-sm')} Add to a task’s canvas</button></div>
      </div>
      ${wf.summary ? `<p class="wf-summary">${esc(wf.summary)}</p>` : ''}
      ${r.ai_error ? `<p class="wf-warn">${icon('info', 'icon-sm')} Storm couldn’t write detailed steps just now, so here’s a general outline instead.${isDev ? ' ' + esc(r.ai_error) : ''}</p>` : wf.warning ? `<p class="wf-warn">${icon('info', 'icon-sm')} ${esc(wf.warning)}</p>` : ''}
      ${wf.reference_notes ? `<p class="wf-ref">${icon('image', 'icon-sm')} ${esc(wf.reference_notes)}</p>` : ''}
      <div class="row between mt-16"><span class="small muted">${wf.depth === 'deep' ? 'Deep guide' : wf.depth === 'quick' ? 'Quick steps' : ''}</span><button type="button" class="link-btn small" id="wf-toggle-all">Collapse all</button></div>
      <ol class="wf-parts">${wf.items
        .map(
          (it, i) => `<li class="wf-part" style="animation-delay:${i * 60}ms"><details open>
            <summary class="wf-part-head"><span class="wf-num">${i + 1}</span><div class="grow"><strong>${esc(it.name)}</strong>${it.goal ? `<p class="small muted">${esc(it.goal)}</p>` : ''}</div><span class="wf-meta">${it.time ? `<span class="tag">${esc(it.time)}</span>` : ''}<span class="tiny muted">${guideOf(it).length} steps</span>${icon('chevronDown', 'icon-sm')}</span></summary>
            <ol class="wf-steps">${guideOf(it)
              .map(
                (g) => `<li><strong>${esc(g.title)}</strong>${g.detail ? `<p>${esc(g.detail)}</p>` : ''}${g.check ? `<p class="wf-check">${icon('check', 'icon-sm')} ${esc(g.check)}</p>` : ''}</li>`
              )
              .join('')}</ol></details></li>`
        )
        .join('')}</ol>
      ${wf.tips && wf.tips.length ? `<div class="wf-tips"><strong>Tips</strong><ul>${wf.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    </div>`;
  $('#wf-toggle-all').addEventListener('click', (e) => {
    const all = $$('.wf-part details');
    const open = all.some((d) => d.open);
    all.forEach((d) => (d.open = !open));
    e.currentTarget.textContent = open ? 'Expand all' : 'Collapse all';
  });
  $('#wf-copy').addEventListener('click', async () => {
    const text = `${wf.title}\n${wf.summary ? wf.summary + '\n' : ''}\n${wf.items
      .map(
        (it, i) =>
          `${i + 1}. ${it.name}${it.time ? ` (${it.time})` : ''}\n${guideOf(it)
            .map((g, k) => `   ${k + 1}) ${g.title}${g.detail ? `\n      ${g.detail}` : ''}${g.check ? `\n      ✓ ${g.check}` : ''}`)
            .join('\n')}`
      )
      .join('\n\n')}`;
    await navigator.clipboard.writeText(text).catch(() => {});
    toast('Workflow copied');
  });
  $('#wf-place').addEventListener('click', () => placeOnTask(r));
}

// Pick a project and task (or create one), then open its dossier with the workflow on it.
async function placeOnTask(r) {
  if (!projects.length) return toast('Create a project first, then add the workflow to one of its tasks.', 'error');
  const projectTasks = async (pid) => {
    const d = await api.get(`/projects/${pid}`);
    return [...d.phases.flatMap((ph) => ph.tasks), ...(d.unphased || [])];
  };
  openModal({
    title: 'Add to a task’s canvas',
    subtitle: 'The workflow lands on the task’s dossier as cards and step checklists.',
    confirm: 'Open dossier',
    body: `<label class="field"><span class="label">Project</span><select class="select" name="project">${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Task</span><select class="select" name="task"><option>Loading…</option></select></label>`,
    onOpen: async (el) => {
      const f = el.querySelector('form');
      const load = async () => {
        f.task.innerHTML = '<option>Loading…</option>';
        try {
          const tasks = await projectTasks(f.project.value);
          f.task.innerHTML = `<option value="new">+ New task: ${esc(r.workflow.title.slice(0, 40))}</option>${tasks.map((t) => `<option value="${t.id}">${esc(t.title)}</option>`).join('')}`;
        } catch (e) {
          handleError(e);
        }
      };
      f.project.addEventListener('change', load);
      load();
    },
    onConfirm: async (_el, f) => {
      let tid = f.task.value;
      if (tid === 'new') {
        const { task } = await api.post(`/projects/${f.project.value}/tasks`, { title: r.workflow.title.slice(0, 120), description: r.workflow.summary || r.goal });
        tid = task.id;
      }
      location.href = `/dossier.html?task=${tid}&storm=${r.id}`;
    },
  });
}

function renderHistory() {
  $('#history').innerHTML = sessions.length
    ? `<div class="section-head"><h2 class="h3">Recent workflows</h2></div>${sessions
        .slice(0, 8)
        .map((s, i) => `<button class="history-item" data-hist="${i}"><span class="truncate">${icon('zap', 'icon-sm')} ${esc(s.workflow.title || s.goal)}</span><span class="tiny faint">${s.workflow.items.length} parts · ${timeAgo(s.created_at)}</span></button>`)
        .join('')}`
    : '';
  $$('[data-hist]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = sessions[+b.dataset.hist];
      form.goal.value = s.goal;
      form.tools.value = (s.tools || []).join(', ');
      syncChips();
      renderResult({ ...s, used_images: 0 });
      $('#result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    })
  );
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const goal = form.goal.value.trim();
  if (!goal) {
    form.goal.focus();
    return toast('Tell Storm what you want to make.', 'error');
  }
  const btn = $('#storm-go');
  const label = btn.querySelector('span');
  btn.disabled = true;
  btn.classList.add('loading');
  const prog = $('#progress');
  const setProg = (p) => {
    prog.hidden = false;
    prog.querySelector('p').textContent = p.message || '';
    const pct = p.total ? Math.round(((p.done || 0) / p.total) * 100) : null;
    prog.querySelector('.bar').classList.toggle('indeterminate', pct == null);
    prog.querySelector('i').style.width = pct == null ? '' : Math.max(6, pct) + '%';
  };
  label.textContent = depth === 'deep' ? 'Building deep guide…' : 'Building…';
  setProg({ message: refs.length ? 'Reading your references…' : 'Starting…' });
  $('#result').innerHTML = `<div class="wf wf-loading"><div class="skeleton" style="height:22px;width:50%"></div><div class="skeleton mt-16" style="height:80px"></div><div class="skeleton mt-16" style="height:80px"></div></div>`;
  try {
    const r = await runStorm({ goal, tools: form.tools.value, depth, references: refs.map((x) => ({ kind: 'image', ...x })) }, setProg);
    renderResult(r);
    sessions.unshift({ id: r.id, goal, tools: r.tools, workflow: r.workflow, provider: r.provider, created_at: new Date().toISOString() });
    renderHistory();
  } catch (err) {
    $('#result').innerHTML = '';
    handleError(err);
  } finally {
    prog.hidden = true;
    btn.disabled = false;
    btn.classList.remove('loading');
    label.textContent = 'Build workflow';
  }
});
form.goal.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit();
});
renderHistory();
