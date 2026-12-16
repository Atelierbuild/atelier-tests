// Dossier: opens the initiation screen on first launch, then the freeform canvas on every launch after.
import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  $, $$, esc, params, avatar, avatarStack, toast, handleError, openMenu, openModal, confirmDialog,
  timeAgo, STATUS_LABEL, APPROVAL_LABEL, isDev,
} from '../ui.js';
import { openAssignMenu } from '../tasks-shared.js';
import { initCanvas } from '../canvas.js';
import { dossierPreviewSvg, toPreview } from '../dossier-preview.js';
import { runStorm } from '../storm-client.js';
import { exportDossierPdf } from '../dossier-export.js';
import { cachedGet, setOfflineUser, loadPage, savePage, keepDossier, syncAll, onSynced, isOffline } from '../offline-store.js';

const taskId = Number(params().task);
const root = $('#root');
if (!taskId) location.replace('/projects.html');

let me = null;
let projectInfo = null;
let dossier = null; // { task, initialized, pages, templates }
let members = [];
let templates = [];

try {
  // Each of these falls back to the copy on this device when there's no connection.
  me = (await cachedGet('/auth/me')).user;
  if (!me) throw Object.assign(new Error('auth'), { status: 401 });
  setOfflineUser(me.id);
  dossier = await cachedGet(`/tasks/${taskId}/dossier`, `dossier:${taskId}`);
  const [proj, tpl] = await Promise.all([
    cachedGet(`/projects/${dossier.task.project_id}`).catch(() => ({ project: { members: [] } })),
    cachedGet('/dossier/templates').catch(() => ({ templates: [] })),
  ]);
  members = proj.project.members || [];
  templates = tpl.templates;
  projectInfo = proj.project;
} catch (e) {
  if (isOffline(e)) {
    root.innerHTML = `<div class="init"><div class="init-inner"><h1>You’re offline</h1><p class="sub">This dossier isn’t saved on this device yet. Open it once while you’re online, and it’ll be here next time.</p><a class="btn btn-dark mt-16" href="/offline.html">Dossiers on this device</a></div></div>`;
    throw e;
  }
  if (e.status === 401 || e.message === 'auth') location.replace(`/login.html?next=${encodeURIComponent(location.pathname + location.search)}`);
  root.innerHTML = `<div class="init"><div class="init-inner"><h1>Can’t open this dossier</h1><p class="sub">${esc(e.message)}</p><a class="btn btn-dark mt-16" href="/projects.html">Back to projects</a></div></div>`;
  throw e;
}

const task = () => dossier.task;
document.title = `${task().title} · Dossier · Atelier`;

// ---------- Shell ----------
root.innerHTML = `
<div class="dz">
  <header class="dz-top">
    <a class="icon-btn bordered" href="/project.html?id=${task().project_id}" aria-label="Back to timeline">${icon('chevronLeft', 'icon-sm')}</a>
    <nav class="dz-crumbs" aria-label="Breadcrumb">
      <a class="proj" href="/project.html?id=${task().project_id}"><span class="dot" style="--c:${esc(task().project.color)}"></span>${esc(task().project.name)}</a>
      ${icon('chevronRight')}
      <span class="dz-title">${icon('connector', 'icon-sm')}<input id="task-title" value="${esc(task().title)}" aria-label="Task title" maxlength="120"><span class="muted" style="font-weight:500">Dossier</span></span>
    </nav>
    <div class="dz-right">
      <span class="save-state" id="save-state" aria-live="polite"></span>
      <a class="pricing-link" href="/pricing.html">Pricing</a>
      <button class="agent-btn" id="agent-btn"><span class="orbs"><span style="background:linear-gradient(135deg,#f97316,#ef4444)"></span><span style="background:#111"></span></span><span>Run in your agent</span></button>
      <button class="icon-btn" id="storm-btn" aria-label="Storm ideas" title="Storm ideas">${icon('zap', 'icon-sm')}</button>
      <button class="icon-btn" id="details-btn" aria-label="Task details" title="Task details">${icon('clock', 'icon-sm')}</button>
      <button class="icon-btn" id="export-btn" aria-label="Export as PDF" title="Export as PDF">${icon('download', 'icon-sm')}</button>
      <button class="btn btn-dark btn-sm" id="share-btn">${icon('share', 'icon-sm')} Share</button>
      <button class="icon-btn" id="comments-btn" aria-label="Comments" title="Comments">${icon('chat', 'icon-sm')}</button>
      <button class="icon-btn dz-more" id="dz-more" aria-label="More" aria-haspopup="menu">${icon('more')}</button>
      <a href="/profile.html?u=${esc(me.handle)}" aria-label="Your profile">${avatar(me, 'sm')}</a>
    </div>
  </header>
  <div class="dz-stage" id="stage"></div>
</div>`;

const stage = $('#stage');

// Phones: the top bar keeps back, title and save state; everything else lives in one menu.
$('#dz-more').addEventListener('click', (e) =>
  openMenu(
    e.currentTarget,
    [
      { label: 'Storm ideas', icon: 'zap', onClick: () => $('#storm-btn').click() },
      { label: 'Comments', icon: 'chat', onClick: () => $('#comments-btn').click() },
      { label: 'Task details', icon: 'clock', onClick: () => $('#details-btn').click() },
      'sep',
      { label: 'Export as PDF', icon: 'download', onClick: () => $('#export-btn').click() },
      { label: 'Share', icon: 'share', onClick: () => $('#share-btn').click() },
      { label: 'Run in your agent', icon: 'external', onClick: () => $('#agent-btn').click() },
    ],
    { align: 'right' }
  )
);

// Title rename
const titleInput = $('#task-title');
const sizeTitle = () => (titleInput.style.width = Math.max(60, Math.min(280, titleInput.value.length * 7.6 + 16)) + 'px');
sizeTitle();
titleInput.addEventListener('input', sizeTitle);
titleInput.addEventListener('keydown', (e) => e.key === 'Enter' && titleInput.blur());
titleInput.addEventListener('change', async () => {
  const v = titleInput.value.trim();
  if (!v) {
    titleInput.value = task().title;
    return sizeTitle();
  }
  try {
    dossier.task = { ...task(), ...(await api.patch(`/tasks/${taskId}`, { title: v })).task };
    document.title = `${v} · Dossier · Atelier`;
    toast('Task renamed');
  } catch (e) {
    handleError(e);
  }
});

$('#agent-btn').addEventListener('click', () =>
  openModal({
    title: 'Run in your agent',
    subtitle: 'Coming soon',
    confirm: 'Got it',
    cancel: '',
    body: `<p class="muted small">Soon you’ll be able to hand a dossier to your AI agent: it reads the canvas, your notes and the task brief, then drafts next steps back onto the board.</p>
      <p class="placeholder-note">This is a placeholder in this build. No data leaves Atelier.</p>`,
  })
);
$('#share-btn').addEventListener('click', () => {
  const url = location.href;
  openModal({
    title: 'Share this dossier',
    subtitle: 'Anyone on the project team can open this link.',
    confirm: 'Done',
    cancel: '',
    body: `<div class="row gap-8"><input class="input input-soft" readonly value="${esc(url)}"><button type="button" class="btn btn-light" id="copy-link">${icon('copy', 'icon-sm')} Copy</button></div>
      <div class="field"><span class="label">On this task</span><div class="row gap-8">${avatarStack(task().assignees, 6, 'sm')}<button type="button" class="btn btn-light btn-sm" id="share-assign">${icon('userPlus', 'icon-sm')} Assign people</button></div></div>`,
    onOpen: (el) => {
      el.querySelector('#copy-link').addEventListener('click', async () => {
        await navigator.clipboard.writeText(url).catch(() => {});
        toast('Link copied');
      });
      el.querySelector('#share-assign').addEventListener('click', (e) =>
        openAssignMenu(e.currentTarget, task(), members, (t) => {
          dossier.task = { ...task(), assignees: t.assignees };
        })
      );
    },
  });
});

// ---------- Export as PDF ----------
const EXPORT_KEY = 'atelier.pdfExport';
$('#export-btn').addEventListener('click', () => {
  if (!canvas) return toast('Set up the dossier first, then export it.');
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(EXPORT_KEY) || '{}');
  } catch {}
  const many = dossier.pages.length > 1;
  const current = dossier.pages.find((p) => p.id === pageId) || dossier.pages[0];
  const chip = (name, value, label, on) => `<label class="exp-chip"><input type="radio" name="${name}" value="${value}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  const theme = saved.theme || 'light';
  const paper = saved.paper || (/^en-(US|CA)/.test(navigator.language) ? 'letter' : 'a4');
  openModal({
    title: 'Export as PDF',
    subtitle: 'Each canvas page goes on its own sheet, sized to fit.',
    confirm: 'Export PDF',
    body: `<div class="exp-opts">
      ${
        many
          ? `<div class="field"><span class="label">Pages</span><div class="exp-row">${chip('pages', 'current', `This page (${esc(current.name)})`, saved.pages !== 'all')}${chip('pages', 'all', `All ${dossier.pages.length} pages`, saved.pages === 'all')}</div></div>`
          : ''
      }
      <div class="field"><span class="label">Look</span><div class="exp-row">${chip('theme', 'light', 'Light', theme === 'light')}${chip('theme', 'dark', 'Dark', theme === 'dark')}</div></div>
      <div class="field"><span class="label">Paper</span><div class="exp-row">${chip('paper', 'a4', 'A4', paper === 'a4')}${chip('paper', 'letter', 'Letter', paper === 'letter')}</div></div>
      <label class="row gap-8 small"><input type="checkbox" name="grid" ${saved.grid ? 'checked' : ''}> Show the dot grid</label>
      <p class="exp-note">Your browser’s print window opens next. Choose <strong>Save as PDF</strong> as the printer. On iPhone, tap Share, then Save to Files.</p>
    </div>`,
    onConfirm: async (_el, form) => {
      const opts = {
        pages: form.pages ? form.pages.value : 'current',
        theme: form.theme.value,
        paper: form.paper.value,
        grid: form.grid.checked,
      };
      try {
        localStorage.setItem(EXPORT_KEY, JSON.stringify(opts));
      } catch {}
      await canvas.flush();
      // Let the dialog close first so it isn't in the way.
      setTimeout(async () => {
        try {
          await exportDossierPdf({
            pages: opts.pages === 'all' ? dossier.pages : [current],
            currentId: pageId,
            canvas,
            me,
            load: async (id) => (await api.get(`/dossier/pages/${id}`)).page.data,
            theme: opts.theme,
            paper: opts.paper,
            info: { project: task().project.name, color: task().project.color, task: task().title, grid: opts.grid },
          });
        } catch (e) {
          handleError(e);
        }
      }, 250);
    },
  });
});

// ---------- Initiation screen (first launch only) ----------
const TEMPLATE_ORDER = ['storm', 'moodboard', 'workflow', 'joint', 'deliverables'];
const tplByKey = (k) => templates.find((t) => t.key === k);

// Drifting particle ring behind the setup screen: dots orbit slowly with a
// little colour variation. Stops when the screen goes away or motion is reduced.
function startParticles(canvasEl) {
  const ctx = canvasEl.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dark = () => document.documentElement.dataset.theme === 'dark';
  const PALETTE = [
    [244, 114, 182], // pink
    [167, 139, 250], // violet
    [129, 140, 248], // indigo
    [94, 234, 212], // teal
    [251, 191, 36], // amber
    [156, 163, 175], // grey
    [156, 163, 175],
    [156, 163, 175],
  ];
  const N = innerWidth < 700 ? 160 : 280;
  const dots = Array.from({ length: N }, () => {
    const c = PALETTE[Math.floor(Math.random() * PALETTE.length)];
    return {
      a: Math.random() * Math.PI * 2,
      r: 0.36 + Math.random() * 0.1 + (Math.random() < 0.2 ? Math.random() * 0.07 : 0),
      speed: (0.00012 + Math.random() * 0.00028) * (Math.random() < 0.5 ? 1 : -1),
      wob: Math.random() * Math.PI * 2,
      wobSpeed: 0.0006 + Math.random() * 0.0012,
      size: 0.8 + Math.random() * 1.6,
      alpha: 0.25 + Math.random() * 0.6,
      c,
    };
  });
  let raf = 0;
  let last = performance.now();
  function resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const r = canvasEl.getBoundingClientRect();
    canvasEl.width = r.width * dpr;
    canvasEl.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function frame(now) {
    const dt = Math.min(50, now - last);
    last = now;
    const r = canvasEl.getBoundingClientRect();
    const size = Math.min(r.width, r.height * 1.25, 900);
    const cx = r.width / 2;
    const cy = r.height / 2;
    ctx.clearRect(0, 0, r.width, r.height);
    const d = dark();
    for (const p of dots) {
      if (!reduce) {
        p.a += p.speed * dt;
        p.wob += p.wobSpeed * dt;
      }
      const rr = (p.r + Math.sin(p.wob) * 0.012) * size;
      const x = cx + Math.cos(p.a) * rr;
      const y = cy + Math.sin(p.a) * rr * 0.92;
      const [cr, cg, cb] = p.c;
      ctx.fillStyle = `rgba(${cr},${cg},${cb},${p.alpha * (d ? 0.85 : 0.75)})`;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!reduce && canvasEl.isConnected) raf = requestAnimationFrame(frame);
  }
  resize();
  addEventListener('resize', resize);
  raf = requestAnimationFrame(frame);
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener('resize', resize);
  };
}
let stopParticles = null;

function showInitiation() {
  const tiles = TEMPLATE_ORDER.map(tplByKey).filter(Boolean);
  stage.innerHTML = `
    <div class="canvas" style="cursor:default"></div>
    <section class="init" aria-labelledby="init-title">
      <canvas class="init-ring" aria-hidden="true"></canvas>
      <div class="init-inner">
        <h1 id="init-title">Your Dossier is ready</h1>
        <p class="sub">Drop in a flow to jumpstart your creative work on <strong>${esc(task().title)}</strong></p>
        <div class="init-chips">
          <button class="chip" data-chip="inspo">${icon('target', 'icon-sm')} Add Inspo</button>
          <button class="chip" data-chip="deliverables">${icon('flag', 'icon-sm')} Deliverables</button>
          <button class="chip" data-chip="storm">${icon('zap', 'icon-sm')} Storm</button>
        </div>
        <input type="file" accept="image/*" multiple class="sr-only" id="init-inspo" tabindex="-1" aria-hidden="true">
        <div class="tpl-row">
          ${tiles
            .map(
              (t) => `<button class="tpl" data-template="${esc(t.key)}" aria-label="${esc(t.label)}">
                <span class="tpl-pv">${dossierPreviewSvg(toPreview(t.data))}</span>
                <span class="tpl-label"><i class="ap-dot tg-${esc(t.key)}"></i>${esc(t.label)}</span></button>`
            )
            .join('')}
        </div>
        <button class="blank-link" data-template="blank">${icon('square', 'icon-sm')} Or start with a blank canvas</button>
        <p class="init-foot">You’ll only see this once. Next time, this task opens straight into its canvas.</p>
      </div>
    </section>`;
  stopParticles && stopParticles();
  stopParticles = startParticles(stage.querySelector('.init-ring'));

  const setBusy = (on) => $$('.tpl, .blank-link, [data-chip]').forEach((t) => t.classList.toggle('busy', on));
  const start = async (key) => {
    setBusy(true);
    try {
      const { page_id, pages } = await api.post(`/tasks/${taskId}/dossier/init`, { template: key });
      dossier.initialized = true;
      dossier.pages = pages;
      stopParticles && stopParticles();
      stopParticles = null;
      await openCanvas(page_id);
      return true;
    } catch (e) {
      handleError(e);
      setBusy(false);
      return false;
    }
  };

  $$('[data-template]').forEach((b) =>
    b.addEventListener('click', async () => {
      const key = b.dataset.template;
      if (!(await start(key))) return;
      if (key === 'deliverables') openDeliverableModal(canvas.emptyLinkId(), { skippable: true });
      if (key === 'storm') showStorm();
    })
  );
  // Chips do the thing straight away.
  const inspo = $('#init-inspo');
  $('[data-chip="inspo"]').addEventListener('click', () => inspo.click());
  inspo.addEventListener('change', async () => {
    const files = [...inspo.files].filter((f) => f.type.startsWith('image/'));
    inspo.value = '';
    if (!files.length || !(await start('moodboard'))) return;
    toast(files.length > 1 ? `Uploading ${files.length} images…` : 'Uploading image…');
    const urls = [];
    for (const f of files) {
      try {
        const { url } = await api.upload(f);
        urls.push({ url, title: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
      } catch (e) {
        handleError(e);
      }
    }
    canvas.fillImages(urls);
  });
  $('[data-chip="deliverables"]').addEventListener('click', () =>
    openDeliverableModal(null, {
      beforeSave: async () => (dossier.initialized ? true : start('deliverables')),
      targetEmptyLink: true,
    })
  );
  $('[data-chip="storm"]').addEventListener('click', async () => {
    if (await start('blank')) showStorm();
  });
}

// ---------- Deliverable links ----------
// Pop-up to attach the link to a task's finished deliverable. Saved on the task
// (so it shows in Task details and Projects → Deliverables) and placed on the canvas.
function openDeliverableModal(nodeId = null, { skippable = false, beforeSave = null, targetEmptyLink = false } = {}) {
  openModal({
    title: 'Add deliverable link',
    subtitle: `Link the finished work for ${task().title}: a file, folder, cut, doc or site.`,
    confirm: 'Add link',
    cancel: skippable ? 'Skip for now' : 'Cancel',
    body: `<label class="field"><span class="label">Link</span><input class="input" name="url" type="url" inputmode="url" placeholder="https://drive.google.com/…" required autocomplete="off"></label>
      <label class="field"><span class="label">Title <span class="muted">(optional)</span></span><input class="input" name="title" maxlength="120" placeholder="e.g. Final cut v3"></label>
      <label class="field"><span class="label">Note <span class="muted">(optional)</span></span><textarea class="textarea" name="note" rows="2" maxlength="500" placeholder="Format, version, password hints…"></textarea></label>`,
    onConfirm: async (_el, form) => {
      const url = form.url.value.trim();
      if (!url) {
        form.url.focus();
        throw new Error('Paste the link to your deliverable.');
      }
      if (beforeSave && !(await beforeSave())) return false;
      const { deliverable } = await api.post(`/tasks/${taskId}/deliverables`, { url, title: form.title.value, note: form.note.value });
      if (canvas) {
        const target = nodeId || (targetEmptyLink ? canvas.emptyLinkId() : null);
        canvas.setLink(target, { title: deliverable.title, url: deliverable.url, deliverable: deliverable.id });
      }
      toast('Deliverable linked');
      if (sidePanel === 'details') showDetails();
    },
  });
}

// ---------- Canvas ----------
let canvas = null;
let pageId = null;
let comments = [];
let sidePanel = null; // 'comments' | 'details' | 'storm'
let pendingPin = null;

async function openCanvas(id) {
  pageId = id || Number(localStorage.getItem(`atelier.page.${taskId}`)) || dossier.pages[0].id;
  if (!dossier.pages.some((p) => p.id === pageId)) pageId = dossier.pages[0].id;
  localStorage.setItem(`atelier.page.${taskId}`, pageId);
  let page;
  try {
    page = await loadPage(pageId);
  } catch (e) {
    if (!isOffline(e)) throw e;
    toast(e.message);
    // Fall back to a page that is on this device.
    for (const p of dossier.pages) {
      if (p.id === pageId) continue;
      try {
        page = await loadPage(p.id);
        pageId = p.id;
        break;
      } catch {}
    }
    if (!page) return;
  }
  stage.innerHTML = '';
  canvas && canvas.destroy();
  canvas = initCanvas(stage, {
    data: page.data,
    pageId,
    me,
    viewKey: `atelier.view.${pageId}`,
    save: (data) => savePage(pageId, taskId, data),
    onSaveState: setSaveState,
    onCommentPlace: (pt) => {
      pendingPin = pt;
      showComments(true);
    },
    onPinClick: (id) => showComments(false, id),
    templates,
    onStorm: () => (sidePanel === 'storm' ? null : showStorm()),
    onSelectionChange: () => sidePanel === 'storm' && renderStormRefs(),
    onLinkRequest: (nodeId) => openDeliverableModal(nodeId),
  });
  // Bottom-left page switcher
  const bl = stage.querySelector('.bottom-left');
  bl.insertAdjacentHTML('afterbegin', `<button class="pill-btn" id="page-btn">${icon('doc', 'icon-sm')}<span>${esc(page.name)}</span>${icon('chevronDown', 'icon-sm')}</button>`);
  $('#page-btn').addEventListener('click', (e) => pageMenu(e.currentTarget, page));
  stage.querySelector('#give-feedback')?.addEventListener('click', () => (location.href = '/help.html#feedback'));
  await loadComments();
  setSaveState(page.pending ? 'offline' : 'saved', page.updated_at);
  updateOfflineBar(page.fromDevice);
  // Keep this dossier on the device for next time (quietly).
  if (!page.fromDevice) keepDossier(taskId, dossier, { projectName: projectInfo?.name, projectColor: projectInfo?.color }).catch(() => {});
}

// ---------- Offline ----------
function updateOfflineBar(fromDevice) {
  let bar = $('#offline-bar');
  const off = !navigator.onLine || fromDevice;
  if (!off) return bar && bar.remove();
  if (!bar) {
    stage.insertAdjacentHTML('beforeend', `<div class="offline-bar" id="offline-bar" role="status">${icon('cloudOff', 'icon-sm')}<span>Offline · your changes are saved on this device</span></div>`);
  }
}
window.addEventListener('offline', () => updateOfflineBar(true));
window.addEventListener('online', async () => {
  $('#offline-bar')?.remove();
  await canvas?.flush();
  const n = await syncAll();
  if (n) {
    toast('Back online. Your changes are synced.');
    setSaveState('saved', new Date().toISOString());
  }
  loadComments();
});
// Someone changed a page while you were offline: their version stays, yours becomes a copy.
onSynced(async (ev) => {
  if (ev.kind === 'synced' && ev.pageId === pageId) setSaveState('saved', new Date().toISOString());
  if (ev.kind !== 'copied' || ev.taskId !== taskId) return;
  dossier = await api.get(`/tasks/${taskId}/dossier`);
  if (ev.pageId === pageId) await openCanvas(pageId);
  openModal({
    title: 'Your offline edits were kept',
    subtitle: `“${ev.name}” was changed by someone else while you were offline. Their version stays on that page, and your edits are on a new page: “${ev.name} (offline copy)”.`,
    confirm: 'Open my copy',
    onConfirm: () => openCanvas(ev.newPageId),
  });
});
syncAll();

function setSaveState(state, when) {
  const el = $('#save-state');
  if (!el) return;
  el.className = 'save-state ' + state;
  el.innerHTML =
    state === 'saving'
      ? `${icon('refresh', 'icon-sm')}<span>Saving…</span>`
      : state === 'error'
      ? `${icon('x', 'icon-sm')}<span>Not saved, retrying</span>`
      : state === 'offline'
      ? `${icon('cloudOff', 'icon-sm')}<span>Saved on this device</span>`
      : `${icon('check', 'icon-sm')}<span>Saved${when ? ' · ' + timeAgo(when) : ''}</span>`;
}

function pageMenu(anchor, page) {
  openMenu(anchor, [
    { heading: 'Pages' },
    ...dossier.pages.map((p) => ({
      label: p.name,
      checked: p.id === pageId,
      onClick: () => p.id !== pageId && canvas.flush().then(() => openCanvas(p.id)),
    })),
    'sep',
    {
      label: 'New page',
      icon: 'plus',
      onClick: async () => {
        await canvas.flush();
        const { page_id, pages } = await api.post(`/tasks/${taskId}/dossier/pages`, {});
        dossier.pages = pages;
        await openCanvas(page_id);
        toast('Page added');
      },
    },
    {
      label: 'Rename page',
      icon: 'edit',
      onClick: () =>
        openModal({
          title: 'Rename page',
          body: `<input class="input" name="name" value="${esc(page.name)}" maxlength="60" aria-label="Page name">`,
          onConfirm: async (_el, form) => {
            await api.put(`/dossier/pages/${pageId}`, { name: form.name.value });
            dossier = await api.get(`/tasks/${taskId}/dossier`);
            await openCanvas(pageId);
          },
        }),
    },
    ...(dossier.pages.length > 1
      ? [
          {
            label: 'Delete page',
            icon: 'trash',
            danger: true,
            onClick: async () => {
              if (!(await confirmDialog('Delete this page?', `“${page.name}” and its comments will be removed.`))) return;
              try {
                const { pages } = await api.del(`/dossier/pages/${pageId}`);
                dossier.pages = pages;
                localStorage.removeItem(`atelier.page.${taskId}`);
                await openCanvas(pages[0].id);
              } catch (e) {
                handleError(e);
              }
            },
          },
        ]
      : []),
  ]);
}

// ---------- Side panels ----------
function closeSide() {
  stage.querySelector('.side')?.remove();
  sidePanel = null;
  pendingPin = null;
  canvas && canvas.setActivePin(null);
  $$('#comments-btn, #details-btn, #storm-btn').forEach((b) => b.classList.remove('active'));
}

function openSide(kind, html) {
  stage.querySelector('.side')?.remove();
  sidePanel = kind;
  stage.insertAdjacentHTML('beforeend', `<aside class="side" aria-label="${kind}">${html}</aside>`);
  $$('#comments-btn, #details-btn, #storm-btn').forEach((b) => b.classList.remove('active'));
  ({ comments: $('#comments-btn'), details: $('#details-btn'), storm: $('#storm-btn') })[kind]?.classList.add('active');
  stage.querySelector('.side [data-close-side]').addEventListener('click', closeSide);
  return stage.querySelector('.side');
}

async function loadComments() {
  try {
    ({ comments } = await api.get(`/dossier/pages/${pageId}/comments`));
    canvas.setPins(comments);
    if (sidePanel === 'comments') showComments();
  } catch (e) {
    if (isOffline(e)) comments = []; // comments need a connection
    else handleError(e);
  }
}

function showComments(focusComposer = false, activeId = null) {
  if (!canvas) return toast('Pick a starting flow first.');
  const open = comments.filter((c) => !c.resolved).length;
  const side = openSide(
    'comments',
    `<div class="side-head"><h2 class="h3">Comments</h2><button class="icon-btn" data-close-side aria-label="Close">${icon('x', 'icon-sm')}</button></div>
     <div class="row between" style="padding:0 16px 8px"><span class="row gap-8"><span class="big-count">${open}</span><span class="small muted">open on this page</span></span>
       <button class="btn btn-light btn-sm" id="pin-mode">${icon('plus', 'icon-sm')} Pin</button></div>
     <div class="side-body">${
       comments.length
         ? comments
             .map(
               (c) => `<div class="comment${c.resolved ? ' resolved' : ''}${c.id === activeId ? ' active' : ''}" data-cid="${c.id}">${avatar(c.user, 'sm')}
                 <div class="grow"><div class="row between"><strong class="small">${esc(c.user.name)}</strong><span class="meta">${timeAgo(c.created_at)}</span></div>
                 <p>${esc(c.body)}</p>
                 <div class="comment-actions"><button class="btn btn-ghost btn-sm" data-resolve="${c.id}">${c.resolved ? 'Reopen' : 'Resolve'}</button>${c.user.id === me.id ? `<button class="btn btn-ghost btn-sm" data-del-c="${c.id}">Delete</button>` : ''}</div></div></div>`
             )
             .join('')
         : `<div class="side-empty"><span class="icon-btn bordered">${icon('chat', 'icon-sm')}</span><strong style="color:var(--text)">No comments yet</strong><span>Comments on the canvas and its creations will show up here.</span></div>`
     }</div>
     <form class="side-foot" id="comment-form">
       ${pendingPin ? `<p class="tiny muted" style="margin-bottom:6px">${icon('target', 'icon-sm')} Pinned to the spot you clicked</p>` : ''}
       <div class="composer" style="padding:10px"><textarea rows="2" name="body" placeholder="${pendingPin ? 'Comment on this spot…' : 'Comment on this page…'}" aria-label="Write a comment"></textarea>
       <div class="composer-actions"><span class="hint">⌘ + Enter to post</span><button class="btn btn-dark btn-sm">Post</button></div></div>
     </form>`
  );
  side.querySelector('#pin-mode').addEventListener('click', () => {
    canvas.setTool('comment');
    toast('Click anywhere on the canvas to pin a comment');
  });
  side.querySelectorAll('[data-cid]').forEach((el) =>
    el.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const c = comments.find((x) => x.id === +el.dataset.cid);
      canvas.focusPoint(c.x, c.y);
      canvas.setActivePin(c.id);
      side.querySelectorAll('.comment').forEach((x) => x.classList.toggle('active', x === el));
    })
  );
  side.querySelectorAll('[data-resolve]').forEach((b) =>
    b.addEventListener('click', async () => {
      const c = comments.find((x) => x.id === +b.dataset.resolve);
      await api.patch(`/dossier/comments/${c.id}`, { resolved: !c.resolved }).catch(handleError);
      loadComments();
    })
  );
  side.querySelectorAll('[data-del-c]').forEach((b) =>
    b.addEventListener('click', async () => {
      await api.del(`/dossier/comments/${b.dataset.delC}`).catch(handleError);
      loadComments();
    })
  );
  const form = side.querySelector('#comment-form');
  const ta = form.querySelector('textarea');
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    const pt = pendingPin || canvas.centerPoint();
    try {
      await api.post(`/dossier/pages/${pageId}/comments`, { body, x: pt.x, y: pt.y });
      pendingPin = null;
      await loadComments();
      toast('Comment posted');
    } catch (err) {
      handleError(err);
    }
  });
  if (focusComposer) ta.focus();
  if (activeId) canvas.setActivePin(activeId);
}

function showDetails() {
  const t = task();
  const side = openSide(
    'details',
    `<div class="side-head"><h2 class="h3">Task details</h2><button class="icon-btn" data-close-side aria-label="Close">${icon('x', 'icon-sm')}</button></div>
     <div class="side-body">
       <div class="detail-row"><span>Status</span><select class="select" id="d-status" style="height:34px">${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${k === t.status ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
       <div class="detail-row"><span>Due date</span><input class="input" type="date" id="d-due" value="${esc(t.due_date || '')}" style="height:34px"></div>
       <div class="detail-row"><span>Phase</span><span>${esc(t.phase ? t.phase.name : 'No phase')}</span></div>
       <div class="detail-row"><span>People</span><span class="row gap-4">${avatarStack(t.assignees, 5, 'sm')}<button class="avatar-add" id="d-assign" aria-label="Assign people">${icon('plus', 'icon-sm')}</button></span></div>
       <div class="detail-row"><span>Approval</span><span class="small"><strong>${esc(APPROVAL_LABEL[t.approval])}</strong></span></div>
       <div class="row gap-8 mt-8">
         ${t.approval === 'none' || t.approval === 'changes' ? `<button class="btn btn-dark btn-sm" data-approval="request">${icon('approve', 'icon-sm')} Request approval</button>` : ''}
         ${t.approval === 'pending' ? `<button class="btn btn-dark btn-sm" data-approval="approve">${icon('check', 'icon-sm')} Approve</button><button class="btn btn-light btn-sm" data-approval="changes">Request changes</button>` : ''}
       </div>
       <div class="deliv-sec mt-24">
         <div class="row between"><span class="label" style="margin:0">Deliverables</span><button class="btn btn-light btn-sm" id="d-add-deliv">${icon('link', 'icon-sm')} Add link</button></div>
         <div class="deliv-list" id="d-deliv"><p class="tiny muted">Loading…</p></div>
       </div>
       <label class="field mt-24"><span class="label">Brief</span><textarea class="textarea" id="d-desc" rows="5" placeholder="What does done look like?">${esc(t.description || '')}</textarea></label>
       <p class="tiny muted mt-8">Last updated ${timeAgo(t.updated_at)}</p>
     </div>`
  );
  const patch = async (body) => {
    try {
      const { task: updated } = await api.patch(`/tasks/${taskId}`, body);
      dossier.task = { ...task(), ...updated };
      toast('Saved');
    } catch (e) {
      handleError(e);
    }
  };
  side.querySelector('#d-add-deliv').addEventListener('click', () => openDeliverableModal());
  api
    .get(`/tasks/${taskId}/deliverables`)
    .then(({ deliverables }) => {
      const list = side.querySelector('#d-deliv');
      if (!list) return;
      list.innerHTML = deliverables.length
        ? deliverables
            .map(
              (d) => `<div class="deliv-item"><span class="deliv-ico">${icon('link', 'icon-sm')}</span>
                <a class="grow" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer"><strong>${esc(d.title)}</strong><span>${esc(d.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))}</span></a>
                <button class="icon-btn" data-del-deliv="${d.id}" aria-label="Remove link">${icon('trash', 'icon-sm')}</button></div>`
            )
            .join('')
        : '<p class="tiny muted">No links yet. Add the link to the finished work when it’s ready.</p>';
      list.querySelectorAll('[data-del-deliv]').forEach((b) =>
        b.addEventListener('click', async () => {
          if (!(await confirmDialog('Remove this link?', 'It will be removed from the task. Any card on the canvas stays until you delete it.'))) return;
          await api.del(`/deliverables/${b.dataset.delDeliv}`).catch(handleError);
          showDetails();
        })
      );
    })
    .catch(() => {});
  side.querySelector('#d-status').addEventListener('change', (e) => patch({ status: e.target.value }));
  side.querySelector('#d-due').addEventListener('change', (e) => patch({ due_date: e.target.value || null }));
  side.querySelector('#d-desc').addEventListener('change', (e) => patch({ description: e.target.value }));
  side.querySelector('#d-assign').addEventListener('click', (e) =>
    openAssignMenu(e.currentTarget, task(), members, (t2, closed) => {
      dossier.task = { ...task(), assignees: t2.assignees };
      if (closed) showDetails();
    })
  );
  side.querySelectorAll('[data-approval]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const { task: updated } = await api.post(`/tasks/${taskId}/approval`, { action: b.dataset.approval });
        dossier.task = { ...task(), ...updated };
        toast(b.dataset.approval === 'request' ? 'Approval requested' : b.dataset.approval === 'approve' ? 'Approved' : 'Changes requested');
        showDetails();
      } catch (e) {
        handleError(e);
      }
    })
  );
}

// ---------- Storm: describe what to make → step-by-step workflow on the canvas ----------
const TOOL_SUGGESTIONS = ['Blender', 'Figma', 'Photoshop', 'Illustrator', 'Premiere Pro', 'After Effects', 'DaVinci Resolve', 'Procreate', 'Unreal Engine', 'Cinema 4D'];
const STORM_STEPS = {
  deep: ['Reading your references…', 'Planning the parts…', 'Writing detailed steps for each part…', 'Adding exact settings and shortcuts…', 'Checking against your references…', 'Almost there…'],
  quick: ['Reading your references…', 'Breaking the job into parts…', 'Writing the steps…', 'Laying out the workflow…'],
};
let stormStatus = null;
let stormDraft = { goal: '', tools: '', depth: localStorage.getItem('atelier.storm.depth') || 'deep' };
let stormLast = null;

const stripHtml = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function nodeToRef(n) {
  switch (n.type) {
    case 'image':
      return n.url ? { kind: 'image', url: n.url, title: n.title || 'Reference image' } : null;
    case 'note':
      return { kind: 'text', title: 'Note', text: stripHtml(n.body) };
    case 'sticky':
      return { kind: 'text', title: 'Sticky', text: n.body || '' };
    case 'card':
      return { kind: 'text', title: n.title || 'Card', text: n.body || '' };
    case 'checklist':
      return { kind: 'text', title: n.title || 'Checklist', text: (n.items || []).map((i) => i.text).filter(Boolean).join('; ') };
    case 'text':
      return { kind: 'text', title: 'Heading', text: n.title || '' };
    case 'link':
      return n.url ? { kind: 'text', title: n.title || 'Link', text: n.url } : null;
    default:
      return null;
  }
}
const refNodes = () => (canvas ? canvas.getSelected().filter((n) => nodeToRef(n) && (n.type !== 'text' || n.title)) : []);

function renderStormRefs() {
  const box = stage.querySelector('#storm-refs');
  if (!box) return;
  const nodes = refNodes();
  box.innerHTML = nodes.length
    ? `<div class="storm-ref-list">${nodes
        .slice(0, 8)
        .map((n) =>
          n.type === 'image'
            ? `<span class="storm-ref img" title="${esc(n.title || '')}" style="background-image:url('${esc(n.url)}')"></span>`
            : `<span class="storm-ref txt">${icon(n.type === 'sticky' ? 'sticky' : n.type === 'checklist' ? 'checklist' : 'note', 'icon-sm')}<span>${esc((n.title && n.type !== 'note' && n.type !== 'sticky' ? n.title : stripHtml(n.body || '')).slice(0, 28) || n.type)}</span></span>`
        )
        .join('')}</div><p class="tiny muted mt-8">${nodes.length} selected on the canvas. Storm will build around ${nodes.length > 1 ? 'them' : 'it'}.</p>`
    : `<div class="storm-ref-empty">${icon('image', 'icon-sm')}<span>Select images, notes or cards on the canvas to use them as references. <button type="button" class="link-btn" id="storm-upload-ref">Upload an image</button></span></div>`;
  box.querySelector('#storm-upload-ref')?.addEventListener('click', () => canvas.openInspo());
}

function stormEngineHtml() {
  if (!stormStatus || !isDev) return ''; // setup details are only for whoever runs the server
  if (stormStatus.provider === 'offline') return `${icon('info', 'icon-sm')} Offline outline. <a href="/help.html#storm-ai">Add a free AI key</a> for real steps.`;
  return `${icon('sparkles', 'icon-sm')} ${esc(stormStatus.label)}${stormStatus.vision ? ' · reads images' : ''}${stormStatus.keyed ? '' : ' · <a href="/help.html#storm-ai">add a free key for faster, sharper results</a>'}`;
}

async function showStorm() {
  if (!canvas) return;
  const engine = stormEngineHtml();
  const side = openSide(
    'storm',
    `<div class="side-head"><h2 class="h3">${icon('zap', 'icon-sm')} Storm</h2><button class="icon-btn" data-close-side aria-label="Close">${icon('x', 'icon-sm')}</button></div>
     <div class="side-body storm-body">
       <p class="storm-intro">Say what you want to make and the tools you’ll use. Storm breaks it into parts and writes step-by-step instructions onto the canvas.</p>
       <form id="storm-form" class="storm-form" novalidate>
         <label class="field"><span class="label">What do you want to make?</span>
           <textarea class="textarea" name="goal" rows="3" maxlength="500" placeholder="e.g. A rainy neon city street at night, camera at street level">${esc(stormDraft.goal)}</textarea></label>
         <label class="field"><span class="label">Tools</span>
           <input class="input" name="tools" maxlength="200" placeholder="e.g. Blender, Substance Painter" value="${esc(stormDraft.tools)}"></label>
         <div class="tool-chips">${TOOL_SUGGESTIONS.map((t) => `<button type="button" class="tool-chip" data-tool-chip="${esc(t)}">${esc(t)}</button>`).join('')}</div>
         <div class="field"><span class="label">Detail</span>
           <div class="depth-toggle" role="radiogroup" aria-label="How detailed">
             <label><input type="radio" name="depth" value="deep" ${stormDraft.depth !== 'quick' ? 'checked' : ''}><span><b>Deep guide</b><small>Click-by-click steps for every part · about a minute</small></span></label>
             <label><input type="radio" name="depth" value="quick" ${stormDraft.depth === 'quick' ? 'checked' : ''}><span><b>Quick</b><small>Shorter steps · a few seconds</small></span></label>
           </div></div>
         <div class="field"><span class="label">References</span><div id="storm-refs"></div></div>
         <button class="btn btn-dark btn-block storm-go" id="storm-go">${icon('sparkles', 'icon-sm')} <span>Build workflow</span></button>
         <div class="storm-progress" id="storm-progress" hidden><div class="storm-bar"><i></i></div><p></p></div>
       </form>
       <div id="storm-result"></div>
       <div id="storm-history"></div>
       <p class="storm-engine" id="storm-engine">${engine}</p>
     </div>`
  );
  const form = side.querySelector('#storm-form');
  const syncChips = () => {
    const have = form.tools.value.split(',').map((t) => t.trim().toLowerCase());
    side.querySelectorAll('[data-tool-chip]').forEach((c) => c.classList.toggle('on', have.includes(c.dataset.toolChip.toLowerCase())));
  };
  form.goal.addEventListener('input', () => (stormDraft.goal = form.goal.value));
  form.querySelectorAll('[name=depth]').forEach((r) =>
    r.addEventListener('change', () => {
      stormDraft.depth = r.value;
      localStorage.setItem('atelier.storm.depth', r.value);
    })
  );
  form.tools.addEventListener('input', () => {
    stormDraft.tools = form.tools.value;
    syncChips();
  });
  side.querySelectorAll('[data-tool-chip]').forEach((c) =>
    c.addEventListener('click', () => {
      const list = form.tools.value.split(',').map((t) => t.trim()).filter(Boolean);
      const i = list.findIndex((t) => t.toLowerCase() === c.dataset.toolChip.toLowerCase());
      if (i >= 0) list.splice(i, 1);
      else list.push(c.dataset.toolChip);
      form.tools.value = list.join(', ');
      stormDraft.tools = form.tools.value;
      syncChips();
    })
  );
  form.goal.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit();
  });
  syncChips();
  renderStormRefs();
  if (stormLast) renderStormResult(stormLast);
  renderStormHistory();
  if (!stormStatus)
    api
      .get('/storm/status')
      .then((st) => {
        stormStatus = st;
        const el = stage.querySelector('#storm-engine');
        if (el) el.innerHTML = stormEngineHtml();
      })
      .catch(() => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const goal = form.goal.value.trim();
    if (!goal) {
      form.goal.focus();
      return toast('Tell Storm what you want to make.');
    }
    const refsUsed = refNodes();
    const btn = form.querySelector('#storm-go');
    const label = btn.querySelector('span');
    btn.disabled = true;
    btn.classList.add('loading');
    const depth = form.depth.value === 'quick' ? 'quick' : 'deep';
    const prog = stage.querySelector('#storm-progress');
    const setProg = (p) => {
      if (!prog) return;
      prog.hidden = false;
      prog.querySelector('p').textContent = p.message || '';
      const pct = p.total ? Math.round(((p.done || 0) / p.total) * 100) : null;
      const bar = prog.querySelector('.storm-bar');
      bar.classList.toggle('indeterminate', pct == null);
      bar.querySelector('i').style.width = pct == null ? '' : Math.max(6, pct) + '%';
    };
    label.textContent = depth === 'deep' ? 'Building deep guide…' : 'Building…';
    setProg({ message: refsUsed.length ? 'Reading your references…' : 'Starting…' });
    try {
      const r = await runStorm(
        {
          goal,
          tools: form.tools.value,
          task_id: taskId,
          depth,
          references: refsUsed.map(nodeToRef).filter(Boolean),
        },
        setProg
      );
      canvas.insertWorkflow(r.workflow, refsUsed.map((n) => n.id));
      stormLast = r;
      const steps = r.workflow.items.reduce((s, it) => s + it.steps.length, 0);
      toast(`Added ${r.workflow.items.length} parts and ${steps} steps to the canvas`);
      if (r.ai_error) toast(`AI unavailable: ${r.ai_error} Showing a general outline instead.`, 'error');
      else if (r.workflow.warning) toast(r.workflow.warning, 'error');
      renderStormResult(r);
      stormHistory = null;
      renderStormHistory();
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
      btn.classList.remove('loading');
      label.textContent = 'Build workflow';
      if (prog) prog.hidden = true;
    }
  });
}

function renderStormResult(r) {
  const box = stage.querySelector('#storm-result');
  if (!box) return;
  const wf = r.workflow;
  box.innerHTML = `<div class="storm-result">
      <div class="row between"><strong>${esc(wf.title)}</strong>${r.provider && r.provider.id === 'offline' ? '<span class="tag">Offline outline</span>' : ''}</div>
      ${wf.summary ? `<p class="small muted mt-8">${esc(wf.summary)}</p>` : ''}
      ${r.ai_error ? `<p class="storm-warn">${icon('info', 'icon-sm')} ${esc(r.ai_error)}</p>` : wf.warning ? `<p class="storm-warn">${icon('info', 'icon-sm')} ${esc(wf.warning)}</p>` : ''}
      <ol class="storm-parts">${wf.items.map((it) => `<li><span>${esc(it.name)}</span><span class="tiny muted">${it.steps.length} steps${it.time ? ' · ' + esc(it.time) : ''}</span></li>`).join('')}</ol>
      ${r.used_images ? `<p class="tiny muted">${icon('image', 'icon-sm')} Used ${r.used_images} reference image${r.used_images > 1 ? 's' : ''}</p>` : ''}
      <div class="row gap-8 mt-8"><button type="button" class="btn btn-light btn-sm" id="storm-again">${icon('refresh', 'icon-sm')} Try again</button></div>
    </div>`;
  box.querySelector('#storm-again').addEventListener('click', () => stage.querySelector('#storm-form')?.requestSubmit());
}

let stormHistory = null;
async function renderStormHistory() {
  const box = stage.querySelector('#storm-history');
  if (!box) return;
  try {
    if (!stormHistory) stormHistory = (await api.get('/storm')).sessions;
  } catch {
    return;
  }
  const list = stormHistory.filter((s) => !stormLast || s.id !== stormLast.id).slice(0, 5);
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = `<div class="storm-hist-head">Recent workflows</div>${list
    .map((s) => `<button type="button" class="storm-hist" data-hist="${s.id}"><span class="truncate">${esc(s.workflow.title || s.goal)}</span><span class="tiny muted">${timeAgo(s.created_at)} · Add</span></button>`)
    .join('')}`;
  box.querySelectorAll('[data-hist]').forEach((b) =>
    b.addEventListener('click', () => {
      const s = stormHistory.find((x) => x.id === +b.dataset.hist);
      if (!s) return;
      canvas.insertWorkflow(s.workflow, refNodes().map((n) => n.id));
      toast('Workflow added to the canvas');
    })
  );
}

const toggle = (kind, fn) => () => {
  if (!canvas) return toast('Pick a starting flow first.');
  sidePanel === kind ? closeSide() : fn();
};
$('#comments-btn').addEventListener('click', toggle('comments', () => showComments()));
$('#details-btn').addEventListener('click', toggle('details', showDetails));
$('#storm-btn').addEventListener('click', toggle('storm', () => showStorm()));

// Light polling so teammates' comments show up without a refresh.
setInterval(() => {
  if (canvas && document.visibilityState === 'visible') {
    api.get(`/dossier/pages/${pageId}/comments`).then((r) => {
      if (JSON.stringify(r.comments.map((c) => [c.id, c.resolved])) !== JSON.stringify(comments.map((c) => [c.id, c.resolved]))) {
        comments = r.comments;
        canvas.setPins(comments);
        if (sidePanel === 'comments' && !document.activeElement.closest('.side')) showComments();
      }
    }).catch(() => {});
  }
}, 8000);

window.addEventListener('beforeunload', (e) => {
  if (canvas && canvas.isDirty()) {
    canvas.flush();
    e.preventDefault();
  }
});

// Coming from the Storm page with a workflow to place on this task's canvas.
async function placeStormFromUrl() {
  const sid = Number(params().storm);
  if (!sid) return;
  history.replaceState(null, '', `?task=${taskId}`);
  try {
    if (!dossier.initialized) {
      const { page_id, pages } = await api.post(`/tasks/${taskId}/dossier/init`, { template: 'blank' });
      dossier.initialized = true;
      dossier.pages = pages;
      await openCanvas(page_id);
    }
    const { session } = await api.get(`/storm/${sid}`);
    canvas.insertWorkflow(session.workflow);
    stormLast = { ...session, used_images: 0 };
    toast('Storm workflow added to the canvas');
    showStorm();
  } catch (e) {
    handleError(e);
  }
}

// First launch → initiation. Every launch after → straight to the canvas.
if (dossier.initialized && dossier.pages.length) {
  await openCanvas();
  await placeStormFromUrl();
} else if (params().storm) {
  await placeStormFromUrl();
} else {
  showInitiation();
}
