import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, $$, esc, timeAgo, toast, handleError, attachMic, openModal } from '../ui.js';

await mountShell({ active: 'storm', crumbs: '<span class="current">Storm</span>' });

let projects = [];
let sessions = [];
try {
  [{ projects }, { sessions }] = await Promise.all([api.get('/projects'), api.get('/storm')]);
} catch (e) {
  handleError(e);
}

$('#content').innerHTML = `
  <div class="storm">
    <header class="storm-hero">
      <span class="badge-icon">${icon('zap', 'icon-lg')}</span>
      <h1>Storm an idea</h1>
      <p class="muted mt-8">Describe what you’re working on. Storm gives you angles to push it further, and you can send the best ones to a task’s dossier.</p>
    </header>
    <form class="composer storm-form" id="storm-form">
      <textarea name="prompt" rows="3" placeholder="e.g. an opening scene on a crowded train platform" aria-label="What are you working on?"></textarea>
      <div class="composer-actions">
        <span class="row gap-8"><button type="button" class="mic-btn" id="storm-mic" aria-label="Dictate">${icon('mic', 'icon-sm')}</button>
          <select name="project" aria-label="Project"><option value="">No project</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></span>
        <button class="btn btn-dark btn-sm">${icon('sparkles', 'icon-sm')} Storm it</button>
      </div>
    </form>
    <p class="placeholder-note">Storm uses built-in creative prompts in this build. It’s ready to be connected to an AI model later.</p>
    <div class="ideas" id="ideas"></div>
    <section class="history" id="history"></section>
  </div>`;

attachMic($('#storm-mic'), $('#storm-form').prompt);

function renderHistory() {
  $('#history').innerHTML = sessions.length
    ? `<div class="section-head"><h2 class="h3">Recent storms</h2></div>${sessions
        .slice(0, 8)
        .map((s, i) => `<button class="history-item" style="width:100%;text-align:left" data-hist="${i}"><span class="truncate">${icon('zap', 'icon-sm')} ${esc(s.prompt)}</span><span class="tiny faint">${timeAgo(s.created_at)}</span></button>`)
        .join('')}`
    : '';
  $$('[data-hist]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = sessions[+b.dataset.hist];
      $('#storm-form').prompt.value = s.prompt;
      renderIdeas(s.ideas);
    })
  );
}

function renderIdeas(ideas) {
  $('#ideas').innerHTML = ideas
    .map(
      (i, n) => `<div class="idea-card" style="animation-delay:${n * 50}ms"><div class="eyebrow">${esc(i.label)}</div><p>${esc(i.text)}</p>
        <div class="row gap-8"><button class="btn btn-light btn-sm" data-copy="${n}">${icon('copy', 'icon-sm')} Copy</button><button class="btn btn-light btn-sm" data-task="${n}">${icon('plus', 'icon-sm')} Make it a task</button></div></div>`
    )
    .join('');
  $$('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      await navigator.clipboard.writeText(ideas[+b.dataset.copy].text).catch(() => {});
      toast('Copied');
    })
  );
  $$('[data-task]').forEach((b) =>
    b.addEventListener('click', () => {
      const idea = ideas[+b.dataset.task];
      if (!projects.length) return toast('Create a project first', 'error');
      openModal({
        title: 'Turn this into a task',
        confirm: 'Create task',
        body: `<label class="field"><span class="label">Project</span><select class="select" name="project">${projects.map((p) => `<option value="${p.id}" ${String(p.id) === $('#storm-form').project.value ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          <label class="field"><span class="label">Title</span><input class="input" name="title" value="${esc(idea.label)}: ${esc($('#storm-form').prompt.value.slice(0, 60))}"></label>
          <label class="field"><span class="label">Brief</span><textarea class="textarea" name="description" rows="3">${esc(idea.text)}</textarea></label>`,
        onConfirm: async (_el, form) => {
          const { task } = await api.post(`/projects/${form.project.value}/tasks`, { title: form.title.value, description: form.description.value });
          toast('Task created');
          location.href = `/dossier.html?task=${task.id}`;
        },
      });
    })
  );
}

$('#storm-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const prompt = f.prompt.value.trim();
  if (!prompt) return toast('Tell Storm what you’re working on.', 'error');
  const btn = f.querySelector('.btn-dark');
  btn.disabled = true;
  try {
    const r = await api.post('/storm', { prompt, project_id: f.project.value || null });
    renderIdeas(r.ideas);
    sessions.unshift({ prompt, ideas: r.ideas, created_at: new Date().toISOString() });
    renderHistory();
  } catch (err) {
    handleError(err);
  } finally {
    btn.disabled = false;
  }
});
$('#storm-form').prompt.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) $('#storm-form').requestSubmit();
});
renderHistory();
