// Dossier: opens the initiation screen on first launch, then the freeform canvas on every launch after.
import { api } from '../api.js';
import { icon } from '../icons.js';
import {
  $, $$, esc, params, avatar, avatarStack, toast, handleError, openMenu, openModal, confirmDialog,
  timeAgo, STATUS_LABEL, APPROVAL_LABEL,
} from '../ui.js';
import { openAssignMenu } from '../tasks-shared.js';
import { initCanvas } from '../canvas.js';

const taskId = Number(params().task);
const root = $('#root');
if (!taskId) location.replace('/projects.html');

let me = null;
let dossier = null; // { task, initialized, pages, templates }
let members = [];

try {
  me = (await api.get('/auth/me')).user;
  if (!me) throw Object.assign(new Error('auth'), { status: 401 });
  dossier = await api.get(`/tasks/${taskId}/dossier`);
  members = (await api.get(`/projects/${dossier.task.project_id}`)).project.members;
} catch (e) {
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
      <button class="agent-btn" id="agent-btn"><span class="orbs"><span style="background:linear-gradient(135deg,#f97316,#ef4444)"></span><span style="background:#111"></span></span><span>Run in your agent</span></button>
      <button class="icon-btn" id="storm-btn" aria-label="Storm ideas" title="Storm ideas">${icon('zap', 'icon-sm')}</button>
      <button class="icon-btn" id="details-btn" aria-label="Task details" title="Task details">${icon('clock', 'icon-sm')}</button>
      <button class="btn btn-dark btn-sm" id="share-btn">${icon('share', 'icon-sm')} Share</button>
      <button class="icon-btn" id="comments-btn" aria-label="Comments" title="Comments">${icon('chat', 'icon-sm')}</button>
      <a href="/profile.html?u=${esc(me.handle)}" aria-label="Your profile">${avatar(me, 'sm')}</a>
    </div>
  </header>
  <div class="dz-stage" id="stage"></div>
</div>`;

const stage = $('#stage');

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

// ---------- Initiation screen (first launch only) ----------
const TEMPLATE_ART = {
  storm: { grad: 'radial-gradient(90% 80% at 85% 10%,#b5dccf,transparent 55%),linear-gradient(140deg,#1d4c4f,#4d8d86)', label: 'Storm concepts', art: '<circle cx="80" cy="54" r="16" fill="#fff" opacity=".95"/><rect x="18" y="16" width="30" height="20" rx="4" fill="#fbe7a6"/><rect x="112" y="16" width="30" height="20" rx="4" fill="#f6d3c4"/><rect x="18" y="72" width="30" height="20" rx="4" fill="#d9dfec"/><rect x="112" y="72" width="30" height="20" rx="4" fill="#d2e3d8"/><path d="M48 26 66 46M112 26 94 46M48 82 66 62M112 82 94 62" stroke="#fff" stroke-width="1.5" opacity=".8"/>' },
  moodboard: { grad: 'radial-gradient(90% 80% at 85% 10%,#f6d2c0,transparent 55%),linear-gradient(140deg,#8f4238,#d68f78)', label: 'Create a moodboard', art: '<rect x="16" y="12" width="44" height="34" rx="5" fill="#fff" opacity=".9"/><rect x="66" y="12" width="34" height="34" rx="5" fill="#fff" opacity=".6"/><rect x="106" y="12" width="38" height="34" rx="5" fill="#fff" opacity=".8"/><rect x="16" y="52" width="34" height="30" rx="5" fill="#fff" opacity=".7"/><rect x="56" y="52" width="48" height="30" rx="5" fill="#fff" opacity=".9"/><rect x="110" y="52" width="34" height="30" rx="5" fill="#fff" opacity=".6"/>' },
  workflow: { grad: 'radial-gradient(90% 80% at 85% 10%,#b9b4e0,transparent 55%),linear-gradient(140deg,#2a2d5e,#5c5fa3)', label: 'Create workflow timeline', art: '<rect x="12" y="20" width="30" height="24" rx="4" fill="#fff"/><rect x="52" y="34" width="30" height="24" rx="4" fill="#fff" opacity=".9"/><rect x="92" y="20" width="30" height="24" rx="4" fill="#fff" opacity=".8"/><rect x="128" y="44" width="22" height="24" rx="4" fill="#fff" opacity=".7"/><path d="M42 32C48 32 46 46 52 46M82 46C88 46 86 32 92 32M122 32C128 32 124 56 128 56" stroke="#fff" fill="none" stroke-width="1.5"/>' },
  joint: { grad: 'radial-gradient(90% 80% at 85% 10%,#b7c9ae,transparent 55%),linear-gradient(140deg,#1f2f25,#4a6a55)', label: 'Joint workflows', art: '<rect x="12" y="14" width="26" height="18" rx="4" fill="#fff"/><rect x="48" y="14" width="26" height="18" rx="4" fill="#fff"/><rect x="84" y="14" width="26" height="18" rx="4" fill="#fff"/><rect x="12" y="60" width="26" height="18" rx="4" fill="#fbe7a6"/><rect x="48" y="60" width="26" height="18" rx="4" fill="#fbe7a6"/><rect x="84" y="60" width="26" height="18" rx="4" fill="#fbe7a6"/><rect x="122" y="36" width="28" height="22" rx="4" fill="#fff"/><path d="M110 23C118 23 114 47 122 47M110 69C118 69 114 47 122 47" stroke="#fff" fill="none" stroke-width="1.5"/>' },
  deliverables: { grad: 'radial-gradient(90% 80% at 85% 10%,#ffd6a3,transparent 55%),linear-gradient(140deg,#b8471f,#e98a4c)', label: 'Deliverables', art: '<rect x="20" y="12" width="76" height="70" rx="6" fill="#fff"/><rect x="30" y="24" width="8" height="8" rx="2" fill="#2e9467"/><rect x="44" y="26" width="40" height="4" rx="2" fill="#d4d4d8"/><rect x="30" y="40" width="8" height="8" rx="2" fill="#2e9467"/><rect x="44" y="42" width="34" height="4" rx="2" fill="#d4d4d8"/><rect x="30" y="56" width="8" height="8" rx="2" fill="none" stroke="#a1a1aa"/><rect x="44" y="58" width="30" height="4" rx="2" fill="#d4d4d8"/><rect x="104" y="12" width="40" height="44" rx="6" fill="#fff" opacity=".7"/>' },
};
const CHIP_TEMPLATE = { approvals: 'deliverables', inspo: 'moodboard', deliverables: 'deliverables', storm: 'storm' };

function ringSvg() {
  // Scattered dots in a loose ring, echoing the "Your Dossier is ready" design.
  let dots = '';
  for (let i = 0; i < 260; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.36 + Math.random() * 0.1 + (Math.random() < 0.2 ? Math.random() * 0.06 : 0);
    const x = 0.5 + Math.cos(a) * r;
    const y = 0.5 + Math.sin(a) * r;
    dots += `<circle cx="${(x * 100).toFixed(2)}" cy="${(y * 100).toFixed(2)}" r="${(0.18 + Math.random() * 0.22).toFixed(2)}" fill="#9ca3af" opacity="${(0.3 + Math.random() * 0.6).toFixed(2)}"/>`;
  }
  return `<svg class="init-ring" viewBox="0 0 100 100" aria-hidden="true">${dots}</svg>`;
}

function showInitiation() {
  stage.innerHTML = `
    <div class="canvas" style="cursor:default"></div>
    <section class="init" aria-labelledby="init-title">
      ${ringSvg()}
      <div class="init-inner">
        <div class="eyebrow">New dossier · ${esc(task().project.name)}</div>
        <h1 id="init-title" class="mt-8">Your dossier is <em style="color:var(--accent)">ready.</em></h1>
        <p class="sub mt-16">Choose a starting flow for <strong>${esc(task().title)}</strong>. You can change everything later.</p>
        <div class="init-chips">
          <button class="chip" data-chip="approvals">${icon('plus', 'icon-sm')} Approvals</button>
          <button class="chip" data-chip="inspo">${icon('target', 'icon-sm')} Add Inspo</button>
          <button class="chip" data-chip="deliverables">${icon('flag', 'icon-sm')} Deliverables</button>
          <button class="chip active" data-chip="storm">${icon('zap', 'icon-sm')} Storm</button>
        </div>
        <div class="tpl-row">
          ${Object.entries(TEMPLATE_ART)
            .map(
              ([key, t]) => `<button class="tpl${key === 'storm' ? ' highlight' : ''}" data-template="${key}" style="background:${t.grad}">
                <svg class="art" viewBox="0 0 160 126" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g transform="translate(8,0) scale(0.9)">${t.art}</g></svg>
                <span class="tpl-label">${esc(t.label)}</span></button>`
            )
            .join('')}
        </div>
        <button class="blank-link" data-template="blank">${icon('square', 'icon-sm')} Or start with a blank canvas</button>
        <p class="init-foot">You’ll only see this once. Next time, this task opens straight into its canvas.</p>
      </div>
    </section>`;
  $$('[data-chip]').forEach((c) =>
    c.addEventListener('click', () => {
      $$('[data-chip]').forEach((x) => x.classList.toggle('active', x === c));
      const key = CHIP_TEMPLATE[c.dataset.chip];
      $$('.tpl').forEach((t) => t.classList.toggle('highlight', t.dataset.template === key));
      $(`.tpl[data-template="${key}"]`).focus();
      if (c.dataset.chip === 'approvals') sessionStorage.setItem('atelier.openDetails', '1');
    })
  );
  $$('[data-template]').forEach((b) =>
    b.addEventListener('click', async () => {
      $$('.tpl').forEach((t) => t.classList.add('busy'));
      try {
        const { page_id, pages } = await api.post(`/tasks/${taskId}/dossier/init`, { template: b.dataset.template });
        dossier.initialized = true;
        dossier.pages = pages;
        await openCanvas(page_id);
        if (sessionStorage.getItem('atelier.openDetails')) {
          sessionStorage.removeItem('atelier.openDetails');
          showDetails();
        }
      } catch (e) {
        handleError(e);
        $$('.tpl').forEach((t) => t.classList.remove('busy'));
      }
    })
  );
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
  const { page } = await api.get(`/dossier/pages/${pageId}`);
  stage.innerHTML = '';
  canvas && canvas.destroy();
  canvas = initCanvas(stage, {
    data: page.data,
    pageId,
    me,
    viewKey: `atelier.view.${pageId}`,
    save: (data) => api.put(`/dossier/pages/${pageId}`, { data }),
    onSaveState: setSaveState,
    onCommentPlace: (pt) => {
      pendingPin = pt;
      showComments(true);
    },
    onPinClick: (id) => showComments(false, id),
  });
  // Bottom-left page switcher
  const bl = stage.querySelector('.bottom-left');
  bl.insertAdjacentHTML('afterbegin', `<button class="pill-btn" id="page-btn">${icon('doc', 'icon-sm')}<span>${esc(page.name)}</span>${icon('chevronDown', 'icon-sm')}</button>`);
  $('#page-btn').addEventListener('click', (e) => pageMenu(e.currentTarget, page));
  stage.querySelector('#give-feedback')?.addEventListener('click', () => (location.href = '/help.html#feedback'));
  await loadComments();
  setSaveState('saved', page.updated_at);
}

function setSaveState(state, when) {
  const el = $('#save-state');
  if (!el) return;
  el.className = 'save-state ' + state;
  el.innerHTML =
    state === 'saving'
      ? `${icon('refresh', 'icon-sm')}<span>Saving…</span>`
      : state === 'error'
      ? `${icon('x', 'icon-sm')}<span>Not saved, retrying</span>`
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
    handleError(e);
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

function showStorm(ideas = null, prompt = '') {
  const side = openSide(
    'storm',
    `<div class="side-head"><h2 class="h3">${icon('zap', 'icon-sm')} Storm</h2><button class="icon-btn" data-close-side aria-label="Close">${icon('x', 'icon-sm')}</button></div>
     <div class="side-body">
       <form id="storm-form" class="composer" style="padding:10px"><textarea name="prompt" rows="3" placeholder="What are you stuck on? e.g. the opening scene of ${esc(task().title)}" aria-label="Storm prompt">${esc(prompt)}</textarea>
         <div class="composer-actions"><span></span><button class="btn btn-dark btn-sm">${icon('sparkles', 'icon-sm')} Storm it</button></div></form>
       <div class="mt-16" id="storm-ideas">${
         ideas
           ? ideas.map((i, n) => `<div class="idea"><strong>${esc(i.label)}</strong>${esc(i.text)}<div class="mt-8"><button class="btn btn-light btn-sm" data-add-idea="${n}">${icon('plus', 'icon-sm')} Add to canvas</button></div></div>`).join('') +
             `<button class="btn btn-dark btn-sm btn-block" id="add-all">${icon('sticky', 'icon-sm')} Add all as stickies</button>`
           : '<p class="small muted">Storm gives you angles to push an idea further. Ideas land on the canvas as sticky notes.</p>'
       }</div>
       <p class="placeholder-note">Storm uses built-in prompts in this build. It can be connected to an AI model later.</p>
     </div>`
  );
  side.querySelector('#storm-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = e.currentTarget.prompt.value.trim();
    if (!p) return;
    try {
      const r = await api.post('/storm', { prompt: p, project_id: task().project_id });
      showStorm(r.ideas, p);
    } catch (err) {
      handleError(err);
    }
  });
  if (ideas) {
    side.querySelectorAll('[data-add-idea]').forEach((b) =>
      b.addEventListener('click', () => {
        const i = ideas[+b.dataset.addIdea];
        canvas.addStickies([`${i.label}: ${i.text}`]);
        toast('Added to canvas');
      })
    );
    side.querySelector('#add-all').addEventListener('click', () => {
      canvas.addStickies(ideas.map((i) => `${i.label}: ${i.text}`));
      toast(`${ideas.length} stickies added`);
    });
  }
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

// First launch → initiation. Every launch after → straight to the canvas.
if (dossier.initialized && dossier.pages.length) {
  await openCanvas();
} else {
  showInitiation();
}
