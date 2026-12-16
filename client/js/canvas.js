// Freeform canvas engine for dossiers: dot grid, pan/zoom, nodes, connectors,
// marquee selection, comment pins, undo/redo, copy/paste and autosave.
//
// Interaction model (like most design tools):
//   Select tool  · click selects, drag moves, drag on empty canvas draws a selection box,
//                  double-click edits. Click straight into text to type.
//   Hand tool    · drag pans. Hold Space, use the middle button, or scroll to pan any time.
//   ⌘/Ctrl + scroll or pinch zooms (Safari pinch included).
//
// The DOM is updated per node (no full redraw on add, move, nudge or delete) and
// pointer, wheel and connector work is batched to one update per animation frame.
import { icon } from './icons.js';
import { esc, avatar, openMenu, closeMenu, openModal, toast, handleError } from './ui.js';
import { api } from './api.js';
import { dossierPreviewSvg, toPreview } from './dossier-preview.js';

const GRID = 22;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const STICKY_COLORS = ['#fde68a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#ddd6fe', '#fed7aa'];
const DEFAULTS = {
  card: { w: 200, h: 140, title: 'Process', body: '', placeholder: 'Describe this step…' },
  note: { w: 300, h: 180, body: '', size: 's' },
  sticky: { w: 170, h: 130, body: '' },
  image: { w: 220, h: 180, title: 'Reference', url: '' },
  checklist: { w: 280, h: 220, title: 'Checklist', items: [{ text: '', done: false }] },
  frame: { w: 480, h: 320, title: 'Frame' },
  text: { w: 320, h: 48, title: 'Heading' },
  link: { w: 300, h: 110, title: '', url: '' },
};
const MIN_SIZE = { card: [140, 70], note: [180, 90], sticky: [110, 80], image: [100, 80], checklist: [200, 120], frame: [160, 120], text: [80, 34], link: [220, 90] };
const ELEMENTS = [
  ['card', 'Process card', 'square', 'P'],
  ['note', 'Note', 'note', 'N'],
  ['sticky', 'Sticky note', 'sticky', 'S'],
  ['image', 'Image', 'image', 'I'],
  ['checklist', 'Checklist', 'checklist', 'L'],
  ['frame', 'Frame', 'frame', 'F'],
  ['text', 'Heading', 'type', 'T'],
  ['link', 'Deliverable link', 'link', 'D'],
];
const KEY_ADD = { p: 'card', n: 'note', s: 'sticky', i: 'image', l: 'checklist', f: 'frame', t: 'text', d: 'link' };
const KEY_TOOL = { v: 'select', h: 'hand', c: 'connect', m: 'comment' };

// Allow only simple formatting in notes so collaborators can't inject markup.
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P', 'HR', 'SPAN', 'MARK', 'H1', 'H2', 'H3', 'BLOCKQUOTE']);
// Text colours and highlights are classes from a fixed palette (they adapt to light and dark),
// never raw styles, so pasted or shared text can't carry its own colours or anything else.
const TEXT_COLORS = [
  ['', 'Default'],
  ['muted', 'Grey'],
  ['pink', 'Pink'],
  ['red', 'Red'],
  ['orange', 'Orange'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['purple', 'Purple'],
];
const HIGHLIGHTS = [
  ['', 'None'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['pink', 'Pink'],
  ['purple', 'Purple'],
];
const FORMAT_CLASS = /^(tc|hl)-(muted|pink|red|orange|yellow|green|blue|purple)$/;
function sanitize(html) {
  const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === 1) {
        if (!ALLOWED.has(child.tagName)) {
          child.replaceWith(...child.childNodes);
          walk(node);
          return;
        }
        const keep = [...child.classList].filter((c) => FORMAT_CLASS.test(c));
        [...child.attributes].forEach((a) => child.removeAttribute(a.name));
        if (keep.length && (child.tagName === 'SPAN' || child.tagName === 'MARK')) child.className = keep.join(' ');
        walk(child);
      } else if (child.nodeType !== 3) {
        child.remove();
      }
    });
  };
  const root = doc.body.firstChild;
  walk(root);
  return root.innerHTML;
}
const hostOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

let uid = 0;
const newId = () => 'n' + Date.now().toString(36) + (uid++).toString(36) + Math.random().toString(36).slice(2, 5);
const CLIP_KEY = 'atelier.canvas.clipboard';

export function initCanvas(stage, opts) {
  const data = { nodes: [], edges: [], ...structuredClone(opts.data || {}) };
  delete data.view;
  let view = JSON.parse(localStorage.getItem(opts.viewKey) || 'null');
  let tool = 'select';
  let selected = new Set();
  let selectedEdge = null;
  let undoStack = [];
  let redoStack = [];
  let dirty = false;
  let saveState = 'saved';
  let saveTimer = null;
  let savePromise = Promise.resolve();
  let pins = [];
  let activePin = null;
  let spaceDown = false;
  let showGrid = localStorage.getItem('atelier.grid') !== '0';
  let addOffset = 0;
  let pasteCount = 0;

  // ---------- DOM ----------
  stage.insertAdjacentHTML(
    'beforeend',
    `<div class="canvas tool-select" tabindex="-1" aria-label="Dossier canvas">
       <div class="world"><svg class="edges"></svg><div class="nodes"></div><div class="pins"></div></div>
       <div class="marquee" hidden></div>
     </div>
     <div class="m-selbar" role="toolbar" aria-label="Selected item" hidden>
       <button type="button" data-sel="edit">${icon('edit', 'icon-sm')}<span>Edit</span></button>
       <button type="button" data-sel="rename">${icon('type', 'icon-sm')}<span>Rename</span></button>
       <button type="button" data-sel="duplicate">${icon('copy', 'icon-sm')}<span>Duplicate</span></button>
       <button type="button" data-sel="delete" class="danger">${icon('trash', 'icon-sm')}<span>Delete</span></button>
     </div>
     <div class="canvas-empty" hidden><strong>Your canvas is empty</strong>Use <b>+</b> on the left, or press P, N or S to add a card, note or sticky.</div>
     <nav class="toolbar" aria-label="Canvas tools">
       <button class="icon-btn" data-tool-add aria-label="Add" aria-haspopup="true" data-tip="Add elements & templates">${icon('plus')}</button>
       <button class="icon-btn" data-tool="select" aria-label="Select" data-tip="Select · V">${icon('pointer')}</button>
       <button class="icon-btn" data-tool="hand" aria-label="Pan" data-tip="Pan · H or hold Space">${icon('hand')}</button>
       <button class="icon-btn" data-tool="connect" aria-label="Connect" data-tip="Connect · C">${icon('connector')}</button>
       <button class="icon-btn" data-add-direct="frame" aria-label="Frame" data-tip="Frame · F">${icon('frame')}</button>
       <button class="icon-btn" data-tool="comment" aria-label="Comment" data-tip="Comment · M">${icon('chat')}</button>
       <span class="sep"></span>
       <button class="icon-btn" data-undo aria-label="Undo" data-tip="Undo · ⌘Z">${icon('undo')}</button>
       <button class="icon-btn" data-redo aria-label="Redo" data-tip="Redo · ⇧⌘Z">${icon('redo')}</button>
       <span class="sep"></span>
       <button class="icon-btn" data-settings aria-label="Canvas settings" data-tip="Canvas settings">${icon('settings')}</button>
     </nav>
     <input type="file" accept="image/*" multiple class="sr-only" data-inspo-input aria-hidden="true" tabindex="-1">
     <div class="bottom-left"></div>
     <div class="bottom-right">
       <span class="hint-chip">Hold Space to pan · ⌘ + scroll to zoom</span>
       <button class="pill-btn" id="give-feedback">${icon('smile', 'icon-sm')} Give feedback</button>
       <div class="zoom-group">
         <button class="icon-btn" data-zoom="out" aria-label="Zoom out">${icon('minus', 'icon-sm')}</button>
         <button class="zoom-val" data-zoom="menu" aria-label="Zoom options">100%</button>
         <button class="icon-btn" data-zoom="in" aria-label="Zoom in">${icon('plus', 'icon-sm')}</button>
         <button class="icon-btn" data-zoom="fit" aria-label="Fit to screen">${icon('maximize', 'icon-sm')}</button>
       </div>
     </div>`
  );
  const cv = stage.querySelector('.canvas');
  const world = cv.querySelector('.world');
  const edgesSvg = cv.querySelector('.edges');
  const nodesEl = cv.querySelector('.nodes');
  const pinsEl = cv.querySelector('.pins');
  const marqueeEl = cv.querySelector('.marquee');
  const emptyEl = stage.querySelector('.canvas-empty');
  const zoomVal = stage.querySelector('.zoom-val');
  const inspoInput = stage.querySelector('[data-inspo-input]');
  let fmtBar = null;

  const byId = (id) => data.nodes.find((n) => n.id === id);
  const elFor = (id) => nodesEl.querySelector(`[data-id="${CSS.escape(id)}"]`);

  // ---------- Undo / redo ----------
  const snapshot = () => JSON.stringify({ nodes: data.nodes, edges: data.edges });
  const restore = (s) => {
    const parsed = JSON.parse(s);
    data.nodes = parsed.nodes;
    data.edges = parsed.edges;
    selected = new Set([...selected].filter((id) => byId(id)));
    render();
    markDirty();
  };
  const checkpoint = (s = snapshot()) => {
    undoStack.push(s);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  };
  const undo = () => {
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
    updateUndoButtons();
  };
  const redo = () => {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
    updateUndoButtons();
  };
  function updateUndoButtons() {
    const u = stage.querySelector('[data-undo]');
    const r = stage.querySelector('[data-redo]');
    u.disabled = !undoStack.length;
    r.disabled = !redoStack.length;
  }

  // ---------- Saving ----------
  function markDirty() {
    dirty = true;
    if (saveState !== 'saving') {
      saveState = 'saving';
      opts.onSaveState('saving');
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 800);
    emptyEl.hidden = data.nodes.length > 0;
  }
  function payload() {
    return {
      nodes: data.nodes.map((n) => (n.type === 'note' ? { ...n, body: sanitize(n.body) } : n)),
      edges: data.edges,
    };
  }
  function doSave() {
    clearTimeout(saveTimer);
    if (!dirty) return savePromise;
    dirty = false;
    savePromise = opts
      .save(payload())
      .then((r) => {
        if (dirty) return;
        // { offline: true }: kept on this device, sent up when the connection is back.
        saveState = r && r.offline ? 'offline' : 'saved';
        opts.onSaveState(saveState, new Date().toISOString());
      })
      .catch(() => {
        dirty = true;
        saveState = 'error';
        opts.onSaveState('error');
        saveTimer = setTimeout(doSave, 4000);
      });
    return savePromise;
  }

  // ---------- View ----------
  let viewFrame = 0;
  function applyView() {
    if (viewFrame) return;
    viewFrame = requestAnimationFrame(() => {
      viewFrame = 0;
      world.style.transform = `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.zoom})`;
      cv.style.setProperty('--grid', GRID * view.zoom + 'px');
      cv.style.setProperty('--gx', view.x + 'px');
      cv.style.setProperty('--gy', view.y + 'px');
      cv.classList.toggle('no-grid', !showGrid);
      cv.classList.toggle('zoomed-out', view.zoom < 0.45);
      zoomVal.textContent = Math.round(view.zoom * 100) + '%';
      positionFmtBar();
      clearTimeout(applyView.t);
      applyView.t = setTimeout(() => localStorage.setItem(opts.viewKey, JSON.stringify(view)), 300);
    });
  }
  function zoomAt(nz, px, py) {
    nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nz));
    view.x = px - ((px - view.x) * nz) / view.zoom;
    view.y = py - ((py - view.y) * nz) / view.zoom;
    view.zoom = nz;
    applyView();
  }
  const zoomCenter = (z) => zoomAt(z, cv.clientWidth / 2, cv.clientHeight / 2);
  function bounds(nodes) {
    const xs = nodes.flatMap((n) => [n.x, n.x + n.w]);
    const ys = nodes.flatMap((n) => [n.y - (n.type === 'frame' || n.type === 'card' ? 30 : 0), n.y + n.h]);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  function fitTo(nodes, maxZoom = 1.1) {
    const r = cv.getBoundingClientRect();
    if (!nodes.length) {
      view = { x: r.width / 2 - 300, y: r.height / 2 - 200, zoom: 1 };
      return applyView();
    }
    const b = bounds(nodes);
    const pad = 110;
    // Leave room for an open side panel so nothing ends up hidden behind it.
    const side = stage.querySelector('.side');
    const w = r.width - (side ? side.offsetWidth + 24 : 0);
    const zoom = Math.min(maxZoom, Math.max(MIN_ZOOM, Math.min((w - pad * 2) / (b.maxX - b.minX || 1), (r.height - pad * 2) / (b.maxY - b.minY || 1))));
    view = { zoom, x: (w - (b.maxX - b.minX) * zoom) / 2 - b.minX * zoom, y: (r.height - (b.maxY - b.minY) * zoom) / 2 - b.minY * zoom };
    applyView();
  }
  const fit = () => fitTo(data.nodes);
  // Phones open at a readable size: whole board if it fits, otherwise its start at ~55%+.
  function fitPhone() {
    const r = cv.getBoundingClientRect();
    if (!data.nodes.length) return fitTo([]);
    const b = bounds(data.nodes);
    const pad = 20;
    const fz = Math.min((r.width - pad * 2) / (b.maxX - b.minX || 1), (r.height - 190) / (b.maxY - b.minY || 1));
    const zoom = Math.min(1, Math.max(0.55, fz));
    const w = (b.maxX - b.minX) * zoom;
    const h = (b.maxY - b.minY) * zoom;
    view = {
      zoom,
      x: w <= r.width - pad * 2 ? (r.width - w) / 2 - b.minX * zoom : pad - b.minX * zoom,
      y: h <= r.height - 190 ? (r.height - h) / 2 - b.minY * zoom : 80 - b.minY * zoom,
    };
    applyView();
  }
  const toWorld = (clientX, clientY) => {
    const r = cv.getBoundingClientRect();
    return { x: (clientX - r.left - view.x) / view.zoom, y: (clientY - r.top - view.y) / view.zoom };
  };
  const centerPoint = () => {
    const r = cv.getBoundingClientRect();
    return toWorld(r.left + r.width / 2, r.top + r.height / 2);
  };

  // ---------- Rendering ----------
  function nodeHtml(n) {
    const sel = selected.has(n.id) ? ' selected' : '';
    const style = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px`;
    const ports = '<span class="port port-in" data-port="in"></span><span class="port port-out" data-port="out"></span>';
    const resize = '<span class="resize" data-resize></span>';
    const id = esc(n.id);
    switch (n.type) {
      case 'card':
        return `<div class="node node-card${sel}" data-id="${id}" style="${style}">
          <div class="node-label grip"><span class="t-icon">T</span><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span></div>
          <div class="node-box grip"><textarea data-field="body" placeholder="${esc(n.placeholder || 'Write something…')}">${esc(n.body || '')}</textarea></div>${ports}${resize}</div>`;
      case 'note':
        return `<div class="node node-note${sel}" data-id="${id}" style="${style}">
          <div class="note-grip grip"></div>
          <div class="note-body size-${n.size || 's'}" contenteditable="true" data-field="html" data-ph="${esc(n.placeholder || 'Write a note…')}">${sanitize(n.body)}</div>
          <div class="note-author grip">${esc(n.author || '')}</div>${ports}${resize}</div>`;
      case 'sticky':
        return `<div class="node node-sticky${sel}" data-id="${id}" style="${style};--sticky:${esc(n.color || STICKY_COLORS[0])}">
          <div class="sticky-grip grip"></div><textarea data-field="body" placeholder="${esc(n.placeholder || 'Idea…')}">${esc(n.body || '')}</textarea>${ports}${resize}</div>`;
      case 'image':
        return `<div class="node node-image${sel}" data-id="${id}" style="${style}">
          <div class="img-label grip"><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title || '')}</span></div>
          <div class="img-box grip${n.url ? ' has-img' : ''}" ${n.url ? `style="background-image:url('${esc(n.url)}')"` : ''}>
            ${n.url ? '' : `<label class="upload">${icon('upload')}<span>Upload image</span><input type="file" accept="image/*" class="sr-only" data-upload></label>`}
          </div>${ports}${resize}</div>`;
      case 'checklist': {
        const items = n.items || [];
        const done = items.filter((i) => i.done).length;
        return `<div class="node node-checklist${sel}" data-id="${id}" style="${style}">
          <div class="check-head grip"><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span><span class="check-progress">${done}/${items.length}</span></div>
          <div class="check-items">${items
            .map(
              (it, i) => `<div class="check-item${it.done ? ' done' : ''}"><input type="checkbox" data-check="${i}" ${it.done ? 'checked' : ''} aria-label="Done">
                <textarea rows="1" class="item-text" data-item="${i}" placeholder="List item">${esc(it.text)}</textarea><button class="icon-btn" data-remove-item="${i}" aria-label="Remove item">${icon('x', 'icon-sm')}</button></div>`
            )
            .join('')}</div>
          <button class="add-item" data-add-item>${icon('plus', 'icon-sm')} Add item</button>${ports}${resize}</div>`;
      }
      case 'frame':
        return `<div class="node node-frame grip${sel}" data-id="${id}" style="${style}">
          <div class="frame-title">${icon('frame', 'icon-sm')}<span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span></div>${resize}</div>`;
      case 'text':
        return `<div class="node node-text${sel}" data-id="${id}" style="${style}">
          <div class="node-title grip" data-field="title" data-edit-title title="Double-click to edit" spellcheck="false">${esc(n.title)}</div>${ports}${resize}</div>`;
      case 'link': {
        const host = hostOf(n.url);
        return `<div class="node node-link${sel}${n.url ? '' : ' empty'}" data-id="${id}" style="${style}">
          <div class="link-card grip">
            <span class="link-ico">${icon(n.url ? 'link' : 'flag', 'icon-sm')}</span>
            <span class="link-text"><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title || host || 'Deliverable link')}</span>
              <span class="link-host">${n.url ? esc(host) : 'Add a link to the finished deliverable'}</span></span>
            ${n.url ? `<a class="link-open" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open link">${icon('external', 'icon-sm')}</a>` : `<button class="link-add" data-link-add>${icon('plus', 'icon-sm')} Add link</button>`}
          </div>${ports}${resize}</div>`;
      }
      default:
        return '';
    }
  }
  // Checklist items wrap onto several lines; size each box to its text.
  const autosize = (ta) => {
    ta.style.height = '0px';
    ta.style.height = ta.scrollHeight + 'px';
  };
  const autosizeIn = (root) => root.querySelectorAll('.item-text').forEach(autosize);
  const toEl = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };
  function insertNodeEl(n) {
    const el = toEl(nodeHtml(n));
    if (!el) return;
    if (n.type === 'frame') nodesEl.prepend(el);
    else nodesEl.appendChild(el);
    if (n.type === 'checklist') autosizeIn(el);
  }
  function render() {
    const frames = data.nodes.filter((n) => n.type === 'frame');
    const others = data.nodes.filter((n) => n.type !== 'frame');
    nodesEl.innerHTML = [...frames, ...others].map(nodeHtml).join('');
    autosizeIn(nodesEl);
    renderEdges();
    renderPins();
    emptyEl.hidden = data.nodes.length > 0;
    updateFmtBar();
  }
  function rerenderNode(id) {
    const n = byId(id);
    const el = elFor(id);
    if (n && el) {
      const fresh = toEl(nodeHtml(n));
      el.replaceWith(fresh);
      autosizeIn(fresh);
    }
    scheduleEdges();
  }
  function moveEl(n) {
    const el = elFor(n.id);
    if (el) {
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
    }
  }

  function anchors(a, b) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x;
    const dy = bc.y - ac.y;
    if (Math.abs(dx) >= Math.abs(dy) * 0.8) {
      const s = Math.sign(dx) || 1;
      return { p1: { x: s > 0 ? a.x + a.w : a.x, y: ac.y }, p2: { x: s > 0 ? b.x : b.x + b.w, y: bc.y }, axis: 'x', s };
    }
    const s = Math.sign(dy) || 1;
    return { p1: { x: ac.x, y: s > 0 ? a.y + a.h : a.y }, p2: { x: bc.x, y: s > 0 ? b.y : b.y + b.h }, axis: 'y', s };
  }
  function curve(p1, p2, axis, s) {
    const d = Math.max(30, Math.abs(axis === 'x' ? p2.x - p1.x : p2.y - p1.y) / 2);
    return axis === 'x'
      ? `M${p1.x},${p1.y} C${p1.x + d * s},${p1.y} ${p2.x - d * s},${p2.y} ${p2.x},${p2.y}`
      : `M${p1.x},${p1.y} C${p1.x},${p1.y + d * s} ${p2.x},${p2.y - d * s} ${p2.x},${p2.y}`;
  }
  let draftPath = null;
  function renderEdges() {
    let html = '';
    for (const e of data.edges) {
      const a = byId(e.from);
      const b = byId(e.to);
      if (!a || !b) continue;
      const { p1, p2, axis, s } = anchors(a, b);
      const d = curve(p1, p2, axis, s);
      html += `<g data-edge="${esc(e.id)}" class="${selectedEdge === e.id ? 'selected' : ''}"><path class="hit" d="${d}"/><path class="edge" d="${d}"/><circle cx="${p1.x}" cy="${p1.y}" r="3.5"/><circle cx="${p2.x}" cy="${p2.y}" r="3.5"/></g>`;
    }
    if (draftPath) html += `<path class="draft" d="${draftPath}"/>`;
    edgesSvg.innerHTML = html;
  }
  let edgeFrame = 0;
  function scheduleEdges() {
    if (edgeFrame) return;
    edgeFrame = requestAnimationFrame(() => {
      edgeFrame = 0;
      renderEdges();
    });
  }
  function renderPins() {
    pinsEl.innerHTML = pins
      .map((c) => `<div class="pin${c.resolved ? ' resolved' : ''}${c.id === activePin ? ' active' : ''}" data-pin="${c.id}" style="left:${c.x}px;top:${c.y}px" title="${esc(c.user.name)}: ${esc(c.body.slice(0, 80))}">${avatar(c.user, 'xs')}</div>`)
      .join('');
  }

  // ---------- Selection ----------
  let selFrame = 0;
  // Phones: a bar of big buttons for what's selected (no right-click or keyboard there).
  function updateSelBar() {
    const bar = stage.querySelector('.m-selbar');
    if (!bar) return;
    const typing = nodesEl.contains(document.activeElement) && document.activeElement !== nodesEl;
    const show = isPhone() && !typing && (selected.size > 0 || !!selectedEdge);
    bar.hidden = !show;
    if (!show) return;
    const one = selected.size === 1 ? byId([...selected][0]) : null;
    const el = one && elFor(one.id);
    bar.querySelector('[data-sel="edit"]').hidden = !(one && el && el.querySelector('textarea, .note-body, [data-item], .node-text [data-edit-title], .node-frame [data-edit-title]'));
    bar.querySelector('[data-sel="rename"]').hidden = !(one && el && !['text', 'frame', 'sticky', 'note'].includes(one.type) && el.querySelector('[data-edit-title]'));
    bar.querySelector('[data-sel="duplicate"]').hidden = !selected.size;
  }
  function paintSelection() {
    nodesEl.querySelectorAll('.node').forEach((el) => el.classList.toggle('selected', selected.has(el.dataset.id)));
    updateSelBar();
    if (opts.onSelectionChange && !selFrame)
      selFrame = requestAnimationFrame(() => {
        selFrame = 0;
        opts.onSelectionChange([...selected].map(byId).filter(Boolean));
      });
  }
  function select(id, additive = false) {
    const hadEdge = selectedEdge;
    selectedEdge = null;
    if (!additive) selected.clear();
    if (id) additive && selected.has(id) ? selected.delete(id) : selected.add(id);
    paintSelection();
    if (hadEdge) scheduleEdges();
    updateFmtBar();
  }
  function setSelection(ids) {
    selectedEdge = null;
    selected = new Set(ids);
    paintSelection();
    updateFmtBar();
  }
  function selectEdge(id) {
    selected.clear();
    selectedEdge = id;
    paintSelection();
    updateSelBar();
    scheduleEdges();
    updateFmtBar();
  }
  function removeNodes(ids) {
    data.nodes = data.nodes.filter((n) => !ids.has(n.id));
    data.edges = data.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
    ids.forEach((id) => elFor(id)?.remove());
  }
  function deleteSelection() {
    if (selectedEdge) {
      checkpoint();
      data.edges = data.edges.filter((e) => e.id !== selectedEdge);
      selectedEdge = null;
      scheduleEdges();
      markDirty();
      return;
    }
    if (!selected.size) return;
    checkpoint();
    removeNodes(new Set(selected));
    selected.clear();
    scheduleEdges();
    updateFmtBar();
    markDirty();
  }
  // Insert cloned nodes (with fresh ids) and the edges between them.
  function insertClones(nodes, edges, dx, dy) {
    const map = {};
    const copies = nodes.map((src) => {
      const n = structuredClone(src);
      map[src.id] = n.id = newId();
      n.x = Math.round(n.x + dx);
      n.y = Math.round(n.y + dy);
      return n;
    });
    const newEdges = edges.filter((e) => map[e.from] && map[e.to]).map((e) => ({ id: newId(), from: map[e.from], to: map[e.to] }));
    data.nodes.push(...copies);
    data.edges.push(...newEdges);
    copies.forEach(insertNodeEl);
    setSelection(copies.map((c) => c.id));
    scheduleEdges();
    markDirty();
    return copies;
  }
  function duplicateSelection() {
    if (!selected.size) return;
    checkpoint();
    const src = [...selected].map(byId).filter(Boolean);
    insertClones(src, data.edges, 24, 24);
  }
  function copySelection(cut = false) {
    if (!selected.size) return false;
    const nodes = [...selected].map(byId).filter(Boolean);
    const ids = new Set(nodes.map((n) => n.id));
    localStorage.setItem(CLIP_KEY, JSON.stringify({ nodes, edges: data.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }));
    pasteCount = 0;
    if (cut) deleteSelection();
    toast(cut ? `Cut ${nodes.length} item${nodes.length > 1 ? 's' : ''}` : `Copied ${nodes.length} item${nodes.length > 1 ? 's' : ''}`);
    return true;
  }
  function pasteClipboard() {
    let clip;
    try {
      clip = JSON.parse(localStorage.getItem(CLIP_KEY) || 'null');
    } catch {
      clip = null;
    }
    if (!clip || !clip.nodes || !clip.nodes.length) return false;
    checkpoint();
    pasteCount++;
    // Paste near the middle of the screen, nudged each time so pastes don't stack exactly.
    const b = bounds(clip.nodes);
    const c = centerPoint();
    const dx = c.x - (b.minX + b.maxX) / 2 + pasteCount * 20;
    const dy = c.y - (b.minY + b.maxY) / 2 + pasteCount * 20;
    insertClones(clip.nodes, clip.edges || [], dx, dy);
    return true;
  }

  // ---------- Adding nodes ----------
  function addNode(type, at = null, extra = {}) {
    checkpoint();
    const d = DEFAULTS[type];
    const c = at || centerPoint();
    const off = at ? 0 : (addOffset = (addOffset + 24) % 120);
    const n = {
      id: newId(),
      type,
      ...structuredClone(d),
      x: Math.round(c.x - d.w / 2 + off),
      y: Math.round(c.y - d.h / 2 + off),
      ...extra,
    };
    if (type === 'card' && !extra.title) n.title = `Process ${data.nodes.filter((x) => x.type === 'card').length + 1}`;
    if (type === 'note') n.author = opts.me.name;
    if (type === 'sticky' && !n.color) n.color = STICKY_COLORS[data.nodes.filter((x) => x.type === 'sticky').length % STICKY_COLORS.length];
    data.nodes.push(n);
    insertNodeEl(n);
    setSelection([n.id]);
    markDirty();
    if (type === 'link' && !n.url) opts.onLinkRequest && opts.onLinkRequest(n.id);
    else if (type !== 'image' && type !== 'frame') requestAnimationFrame(() => focusNode(n.id));
    return n;
  }
  function focusNode(id) {
    const el = elFor(id);
    if (!el) return;
    const title = el.matches('.node-text, .node-frame') && el.querySelector('[data-edit-title]');
    if (title) return editTitle(title);
    const t = el.querySelector('textarea, .note-body, [data-item]');
    if (t) {
      t.focus({ preventScroll: true });
      if (t.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(t);
        range.collapse(false);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(range);
      } else if (t.setSelectionRange) {
        t.setSelectionRange(t.value.length, t.value.length);
      }
    } else {
      const tt = el.querySelector('[data-edit-title]');
      if (tt) editTitle(tt);
    }
  }
  // Find empty space to the right of what's already on the canvas.
  function freeSpotFor(nodes) {
    const b = bounds(nodes);
    if (!data.nodes.length) {
      const c = centerPoint();
      return { dx: c.x - (b.minX + b.maxX) / 2, dy: c.y - (b.minY + b.maxY) / 2 };
    }
    const all = bounds(data.nodes);
    return { dx: all.maxX + 160 - b.minX, dy: all.minY - b.minY };
  }
  function insertTemplate(raw) {
    if (!raw || !raw.nodes || !raw.nodes.length) return;
    checkpoint();
    const { dx, dy } = freeSpotFor(raw.nodes);
    const copies = insertClones(
      raw.nodes.map((n) => (n.type === 'note' ? { ...n, author: opts.me.name } : n)),
      raw.edges || [],
      dx,
      dy
    );
    fitTo(copies, 1);
    return copies;
  }
  // Lay out a Storm workflow inside a frame:
  //   heading · overview note (approach, tools, what came from the reference, tips)
  //   then one column per part, chained left to right like the workflow template:
  //   process card → checklist of the step actions → how-to note with the full detail.
  // Selected references are linked to the overview.
  function insertWorkflow(wf, refIds = []) {
    const items = wf.items || [];
    if (!items.length) return [];
    checkpoint();
    const PAD = 44;
    const COL_W = 360;
    const COL = COL_W + 60;
    const CARD_H = 150;
    const TOP = PAD + 78;
    // Rough text height for a box of the given width (13px text, ~6.6px per character).
    const lines = (t, w, cw = 6.6) => Math.max(1, Math.ceil((String(t || '').length * cw) / Math.max(80, w)));
    const nodes = [];
    const edges = [];
    const listHtml = (arr) => `<ul>${arr.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
    const overview =
      (wf.summary ? `<p>${esc(wf.summary)}</p>` : '') +
      (wf.tools && wf.tools.length ? `<p><b>Tools:</b> ${esc(wf.tools.join(', '))}</p>` : '') +
      (wf.reference_notes ? `<p><b>From your reference:</b> ${esc(wf.reference_notes)}</p>` : '') +
      `<p><b>Parts</b></p><ol>${items.map((it) => `<li>${esc(it.name)}${it.time ? ` · ${esc(it.time)}` : ''}</li>`).join('')}</ol>` +
      (wf.tips && wf.tips.length ? `<p><b>Tips</b></p>${listHtml(wf.tips)}` : '');
    const ovText = overview.replace(/<[^>]+>/g, ' ');
    const heading = { id: newId(), type: 'text', x: PAD, y: PAD, w: 760, h: 48, title: wf.title || 'Storm workflow' };
    const noteH = Math.min(900, 90 + lines(ovText, 300) * 20 + (items.length + (wf.tips || []).length) * 8);
    const note = { id: newId(), type: 'note', x: PAD, y: TOP, w: 360, h: noteH, size: 's', body: overview || '<p>Workflow overview</p>', author: 'Storm' };
    nodes.push(heading, note);
    let prev = null;
    let maxY = TOP + noteH;
    items.forEach((it, i) => {
      const x = PAD + 360 + 70 + i * COL;
      const guide = it.guide && it.guide.length ? it.guide : (it.steps || []).map((t) => ({ title: t, detail: '', check: '' }));
      const card = {
        id: newId(),
        type: 'card',
        x,
        y: TOP,
        w: COL_W,
        h: CARD_H,
        title: `${i + 1}. ${it.name}`,
        body: [it.goal, it.time ? `Time: ${it.time} · ${guide.length} steps` : `${guide.length} steps`].filter(Boolean).join('\n\n'),
        placeholder: 'What this part should look like…',
      };
      const listY = TOP + CARD_H + 60;
      const listH = 62 + guide.reduce((sum, g) => sum + lines(g.title, COL_W - 70, 6.9) * 19 + 6, 0) + 34;
      const list = {
        id: newId(),
        type: 'checklist',
        x,
        y: listY,
        w: COL_W,
        h: listH,
        title: `Steps · ${it.name}`,
        items: guide.map((g) => ({ text: g.title, done: false })),
      };
      nodes.push(card, list);
      edges.push({ id: newId(), from: prev ? prev.id : note.id, to: card.id });
      edges.push({ id: newId(), from: card.id, to: list.id });
      let bottom = listY + listH;
      // The how-to note: every step with the exact how, and how to check it.
      if (guide.some((g) => g.detail || g.check)) {
        const html = `<p><b>How to: ${esc(it.name)}</b></p><ol>${guide
          .map(
            (g) =>
              `<li><b>${esc(g.title)}</b>${g.detail ? `<br>${esc(g.detail)}` : ''}${g.check ? `<br><i>✓ ${esc(g.check)}</i>` : ''}</li>`
          )
          .join('')}</ol>`;
        const textLen = guide.reduce((n, g) => n + lines(g.title, COL_W - 60, 7.2) + lines(g.detail, COL_W - 60) + (g.check ? lines('✓ ' + g.check, COL_W - 60) : 0), 0);
        const howH = 80 + textLen * 21 + guide.length * 10;
        const how = { id: newId(), type: 'note', x, y: bottom + 60, w: COL_W, h: howH, size: 's', body: html, author: 'Storm' };
        nodes.push(how);
        edges.push({ id: newId(), from: list.id, to: how.id });
        bottom = how.y + howH;
      }
      prev = card;
      maxY = Math.max(maxY, bottom);
    });
    const right = PAD + 360 + 70 + items.length * COL - 60;
    const frame = { id: newId(), type: 'frame', x: 0, y: 0, w: right + PAD, h: maxY + PAD, title: `Storm · ${wf.title || 'Workflow'}` };
    nodes.unshift(frame);

    // Place it beside the references if any are selected, otherwise in free space.
    const refs = refIds.map(byId).filter(Boolean);
    let dx;
    let dy;
    if (refs.length) {
      const b = bounds(refs);
      dx = b.maxX + 140;
      dy = b.minY;
    } else {
      ({ dx, dy } = freeSpotFor(nodes));
    }
    const copies = insertClones(nodes, edges, Math.round(dx), Math.round(dy));
    fitWorkflowHeights(copies);
    // Link each reference to the overview note.
    const noteCopy = copies[2];
    refs.forEach((r) => {
      if (r.type !== 'frame') data.edges.push({ id: newId(), from: r.id, to: noteCopy.id });
    });
    scheduleEdges();
    markDirty();
    // Land on the start: heading, overview and the first two parts, at a readable size.
    const firstCols = [...new Set(copies.filter((n) => n.type === 'card').map((n) => n.x))].slice(0, 2);
    const start = copies.filter((n) => n.type !== 'frame' && (n === copies[1] || n === copies[2] || (firstCols.includes(n.x) && n.y < copies[2].y + 700)));
    fitTo(start, 1);
    setSelection([]);
    return copies;
  }

  // Estimates can't know exact text wrapping, so measure the real boxes, grow them
  // to fit their content, re-stack each column and resize the frame.
  function measuredHeight(n) {
    const el = elFor(n.id);
    if (!el) return n.h;
    const prev = el.style.height;
    el.style.height = 'auto';
    const h = el.offsetHeight;
    el.style.height = prev;
    return h;
  }
  function setBox(n) {
    const el = elFor(n.id);
    if (!el) return;
    el.style.top = n.y + 'px';
    el.style.height = n.h + 'px';
  }
  function fitWorkflowHeights(copies) {
    const frame = copies[0];
    const overview = copies[2];
    overview.h = Math.max(160, measuredHeight(overview) + 6);
    setBox(overview);
    let bottom = overview.y + overview.h;
    // Columns: card, checklist, optional how-to note, grouped by x.
    const cols = new Map();
    copies.slice(3).forEach((n) => {
      if (!cols.has(n.x)) cols.set(n.x, []);
      cols.get(n.x).push(n);
    });
    for (const col of cols.values()) {
      col.sort((a, b) => a.y - b.y);
      let y = col[0].y;
      col.forEach((n, i) => {
        if (i > 0) n.y = y + 60;
        if (n.type !== 'card') n.h = Math.max(MIN_SIZE[n.type][1], measuredHeight(n) + 6);
        setBox(n);
        y = n.y + n.h;
      });
      bottom = Math.max(bottom, y);
    }
    frame.h = bottom - frame.y + 44;
    setBox(frame);
    scheduleEdges();
  }

  function addImages(files, at = null) {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    const c = at || centerPoint();
    toast(list.length > 1 ? `Uploading ${list.length} images…` : 'Uploading image…');
    list.forEach(async (f, i) => {
      try {
        const { url } = await api.upload(f);
        const col = i % 3;
        const row = Math.floor(i / 3);
        addNode('image', { x: c.x - 340 + col * 240, y: c.y - 100 + row * 210 }, { url, title: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
      } catch (err) {
        handleError(err);
      }
    });
  }

  function setTool(t) {
    tool = t;
    cv.classList.remove('tool-select', 'tool-hand', 'tool-connect', 'tool-comment');
    cv.classList.add('tool-' + t);
    stage.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  }

  // ---------- Pointer interactions ----------
  let gesture = null;
  let lastMove = null;
  let moveFrame = 0;
  const CONTROL = 'button, a, label, select, input[type="checkbox"], input[type="file"]';
  const EDITABLE = 'textarea, input[type="text"], [contenteditable="true"], [contenteditable="plaintext-only"]';
  const blurInside = () => {
    const a = document.activeElement;
    if (a && a !== document.body && cv.contains(a) && a.blur) a.blur();
  };

  function startDrag(e, id, pt) {
    // Moving a frame also moves what sits inside it.
    const moving = new Set(selected.has(id) ? selected : [id]);
    for (const sid of [...moving]) {
      const f = byId(sid);
      if (f && f.type === 'frame') {
        data.nodes.forEach((m) => {
          if (m.id !== f.id && m.x >= f.x && m.y >= f.y && m.x + m.w <= f.x + f.w && m.y + m.h <= f.y + f.h) moving.add(m.id);
        });
      }
    }
    return {
      kind: 'drag',
      sx: pt.x,
      sy: pt.y,
      cx: e.clientX,
      cy: e.clientY,
      start: [...moving].map((mid) => ({ id: mid, x: byId(mid).x, y: byId(mid).y })),
      before: snapshot(),
      moved: false,
    };
  }

  // ---------- Touch (phones and tablets) ----------
  // One finger on empty space pans (with a little momentum), two fingers pinch to zoom,
  // a double tap zooms in. Mouse and pen work exactly as before.
  const isPhone = () => matchMedia('(max-width: 760px)').matches;
  const touchPts = new Map();
  let inertia = 0;
  let lastTap = null;
  function stopInertia() {
    cancelAnimationFrame(inertia);
    inertia = 0;
  }
  function glide(vx, vy) {
    stopInertia();
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(32, now - last);
      last = now;
      view.x += vx * dt;
      view.y += vy * dt;
      const decay = Math.pow(0.94, dt / 16);
      vx *= decay;
      vy *= decay;
      applyView();
      inertia = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    inertia = requestAnimationFrame(step);
  }
  function animateZoom(to, px, py) {
    stopInertia();
    const from = { ...view };
    to = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, to));
    const wx = (px - from.x) / from.zoom;
    const wy = (py - from.y) / from.zoom;
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 260);
      const ease = 1 - Math.pow(1 - k, 3);
      view.zoom = from.zoom + (to - from.zoom) * ease;
      view.x = px - wx * view.zoom;
      view.y = py - wy * view.zoom;
      applyView();
      inertia = k < 1 ? requestAnimationFrame(step) : 0;
    };
    inertia = requestAnimationFrame(step);
  }
  function startPinch() {
    const g = gesture;
    if (g && (g.kind === 'drag' || g.kind === 'resize') && g.moved) {
      checkpoint(g.before);
      markDirty();
    }
    cv.classList.remove('dragging-nodes', 'connecting');
    nodesEl.querySelectorAll('.dragging, .connect-target').forEach((el) => el.classList.remove('dragging', 'connect-target'));
    marqueeEl.hidden = true;
    draftPath = null;
    blurInside();
    const [a, b] = [...touchPts.values()];
    const r = cv.getBoundingClientRect();
    const mx = (a.x + b.x) / 2 - r.left;
    const my = (a.y + b.y) / 2 - r.top;
    gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: view.zoom, wx: (mx - view.x) / view.zoom, wy: (my - view.y) / view.zoom };
    for (const id of touchPts.keys()) {
      try {
        cv.setPointerCapture(id);
      } catch {}
    }
    renderEdges();
  }

  cv.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    closeMenu();
    if (e.pointerType === 'touch') {
      touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stopInertia();
      if (touchPts.size === 2) {
        startPinch();
        e.preventDefault();
        return;
      }
      if (touchPts.size > 2) return;
    }
    const nodeEl = e.target.closest('.node');
    const id = nodeEl && nodeEl.dataset.id;
    const pt = toWorld(e.clientX, e.clientY);
    const edgeG = e.target.closest('[data-edge]');
    const emptyTarget = !nodeEl && !edgeG && !e.target.closest('.pin');

    // Pan: hand tool, Space, or middle button.
    if (tool === 'hand' || spaceDown || e.button === 1) {
      blurInside();
      gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, touch: e.pointerType === 'touch', samples: [], moved: false };
      cv.classList.add('panning');
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (tool === 'comment') {
      opts.onCommentPlace(pt);
      setTool('select');
      return;
    }
    if (edgeG) {
      blurInside();
      selectEdge(edgeG.dataset.edge);
      return;
    }
    // Empty canvas with the select tool: draw a selection box.
    if (emptyTarget && e.pointerType === 'touch' && tool === 'select') {
      blurInside();
      gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, touch: true, samples: [], moved: false, tapClear: true };
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (emptyTarget) {
      blurInside();
      if (!e.shiftKey) select(null);
      cv.focus({ preventScroll: true });
      gesture = { kind: 'marquee', sx: pt.x, sy: pt.y, cx: e.clientX, cy: e.clientY, base: new Set(e.shiftKey ? selected : []), moved: false };
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (!nodeEl) return;
    const n = byId(id);
    if (!n) return;

    if (e.target.closest('[data-port]') || (tool === 'connect' && n.type !== 'frame')) {
      gesture = { kind: 'connect', from: id };
      cv.classList.add('connecting');
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.target.closest('[data-resize]')) {
      if (!selected.has(id)) select(id);
      gesture = { kind: 'resize', id, sx: pt.x, sy: pt.y, w: n.w, h: n.h, before: snapshot(), moved: false };
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    // Buttons, links, checkboxes and upload labels work as normal.
    if (e.target.closest(CONTROL)) {
      if (!selected.has(id)) select(id);
      return;
    }
    const editable = e.target.closest(EDITABLE);
    if (editable) {
      // Already typing here: let the browser select text.
      if (editable === document.activeElement) return;
      // Otherwise a click places the caret, and a drag moves the node.
      if (!selected.has(id) || selected.size > 1) {
        if (!(e.shiftKey && selected.has(id))) select(id, e.shiftKey);
      }
      gesture = { ...startDrag(e, id, pt), pending: true, pointerId: e.pointerId };
      return;
    }
    blurInside();
    cv.focus({ preventScroll: true });
    if (e.shiftKey) select(id, true);
    else if (!selected.has(id)) select(id);
    gesture = startDrag(e, id, pt);
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  function processMove() {
    moveFrame = 0;
    const e = lastMove;
    if (!e || !gesture) return;
    const pt = toWorld(e.clientX, e.clientY);
    const g = gesture;
    if (g.kind === 'pinch') {
      const [a, b] = [...touchPts.values()];
      if (!b) return;
      const r = cv.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (g.z0 * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0));
      view.zoom = z;
      view.x = mx - g.wx * z;
      view.y = my - g.wy * z;
      applyView();
    } else if (g.kind === 'pan') {
      view.x = g.vx + (e.clientX - g.sx);
      view.y = g.vy + (e.clientY - g.sy);
      if (g.touch) {
        g.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp || performance.now() });
        if (g.samples.length > 6) g.samples.shift();
      }
      applyView();
    } else if (g.kind === 'drag') {
      const dx = pt.x - g.sx;
      const dy = pt.y - g.sy;
      for (const s of g.start) {
        const n = byId(s.id);
        if (!n) continue;
        n.x = Math.round(s.x + dx);
        n.y = Math.round(s.y + dy);
        moveEl(n);
      }
      renderEdges();
      positionFmtBar();
    } else if (g.kind === 'resize') {
      const n = byId(g.id);
      const min = MIN_SIZE[n.type] || [60, 40];
      n.w = Math.max(min[0], Math.round(g.w + pt.x - g.sx));
      n.h = Math.max(min[1], Math.round(g.h + pt.y - g.sy));
      const el = elFor(n.id);
      if (el) {
        el.style.width = n.w + 'px';
        el.style.height = n.h + 'px';
      }
      renderEdges();
      positionFmtBar();
    } else if (g.kind === 'connect') {
      const a = byId(g.from);
      const p1 = { x: a.x + a.w, y: a.y + a.h / 2 };
      draftPath = curve(p1, pt, 'x', pt.x >= p1.x ? 1 : -1);
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.node');
      nodesEl.querySelectorAll('.connect-target').forEach((x) => x !== over && x.classList.remove('connect-target'));
      if (over && over.dataset.id !== g.from && !over.classList.contains('node-frame')) over.classList.add('connect-target');
      renderEdges();
    } else if (g.kind === 'marquee') {
      const x1 = Math.min(g.sx, pt.x);
      const y1 = Math.min(g.sy, pt.y);
      const x2 = Math.max(g.sx, pt.x);
      const y2 = Math.max(g.sy, pt.y);
      const r = cv.getBoundingClientRect();
      Object.assign(marqueeEl.style, {
        left: Math.min(g.cx, e.clientX) - r.left + 'px',
        top: Math.min(g.cy, e.clientY) - r.top + 'px',
        width: Math.abs(e.clientX - g.cx) + 'px',
        height: Math.abs(e.clientY - g.cy) + 'px',
      });
      marqueeEl.hidden = false;
      const hit = data.nodes
        .filter((n) => n.x < x2 && n.x + n.w > x1 && n.y < y2 && n.y + n.h > y1)
        // A frame is only picked when the box covers it completely.
        .filter((n) => n.type !== 'frame' || (n.x >= x1 && n.y >= y1 && n.x + n.w <= x2 && n.y + n.h <= y2))
        .map((n) => n.id);
      selected = new Set([...g.base, ...hit]);
      paintSelection();
    }
  }

  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && touchPts.has(e.pointerId)) touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!gesture) return;
    const g = gesture;
    if (g.kind === 'pinch' || (g.kind === 'pan' && g.touch)) {
      if (g.kind === 'pan' && !g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6) g.moved = true;
      e.preventDefault();
      lastMove = e;
      if (!moveFrame) moveFrame = requestAnimationFrame(processMove);
      return;
    }
    // A press inside a text field turns into a move once the pointer travels a little.
    if (g.pending) {
      if (Math.hypot(e.clientX - g.cx, e.clientY - g.cy) < 5) return;
      g.pending = false;
      e.preventDefault();
      blurInside();
      getSelection()?.removeAllRanges();
      try {
        cv.setPointerCapture(g.pointerId);
      } catch {
        /* pointer already released */
      }
    }
    if ((g.kind === 'drag' || g.kind === 'marquee') && !g.moved) {
      if (Math.hypot(e.clientX - g.cx, e.clientY - g.cy) < 3) return;
      g.moved = true;
      if (g.kind === 'drag') {
        cv.classList.add('dragging-nodes');
        g.start.forEach((s) => elFor(s.id)?.classList.add('dragging'));
      }
    }
    lastMove = e;
    if (!moveFrame) moveFrame = requestAnimationFrame(processMove);
  });

  const endGesture = (e) => {
    // The same release reaches the canvas and the window; handle it once.
    if (e && e.__atelierEnd) return;
    if (e) e.__atelierEnd = true;
    if (e && e.pointerType === 'touch') {
      touchPts.delete(e.pointerId);
      if (gesture && gesture.kind === 'pinch') {
        // Lifting one finger of a pinch carries on as a pan with the other.
        const rest = [...touchPts.values()][0];
        gesture = rest ? { kind: 'pan', sx: rest.x, sy: rest.y, vx: view.x, vy: view.y, touch: true, samples: [], moved: true } : null;
        return;
      }
    }
    if (!gesture) return;
    if (gesture.kind === 'pan' && gesture.touch) {
      const g = gesture;
      gesture = null;
      lastMove = null;
      if (moveFrame) {
        cancelAnimationFrame(moveFrame);
        moveFrame = 0;
      }
      cv.classList.remove('panning');
      if (g.moved) {
        const s = g.samples;
        if (s.length >= 2) {
          const a = s[0];
          const b = s[s.length - 1];
          const dt = b.t - a.t;
          if (dt > 0 && performance.now() - b.t < 90 && dt < 160) glide((b.x - a.x) / dt, (b.y - a.y) / dt);
        }
        return;
      }
      if (g.tapClear) {
        const now = performance.now();
        const r = cv.getBoundingClientRect();
        const px = e.clientX - r.left;
        const py = e.clientY - r.top;
        if (lastTap && now - lastTap.t < 320 && Math.hypot(px - lastTap.x, py - lastTap.y) < 30) {
          lastTap = null;
          animateZoom(view.zoom < 0.9 ? Math.max(1, view.zoom * 2) : view.zoom * 1.6, px, py);
        } else {
          lastTap = { t: now, x: px, y: py };
          select(null);
        }
      }
      return;
    }
    if (moveFrame) {
      cancelAnimationFrame(moveFrame);
      processMove();
    }
    const g = gesture;
    gesture = null;
    lastMove = null;
    cv.classList.remove('panning', 'connecting', 'dragging-nodes');
    nodesEl.querySelectorAll('.dragging, .connect-target').forEach((el) => el.classList.remove('dragging', 'connect-target'));
    marqueeEl.hidden = true;
    if (g.pending) return; // a plain click in a text field: the browser places the caret
    if (g.kind === 'drag' && !g.moved && !e.shiftKey && selected.size > 1) {
      // Clicking one item of a group (without dragging) selects just that item.
      const nodeEl = e.target.closest && e.target.closest('.node');
      if (nodeEl) select(nodeEl.dataset.id);
    }
    if ((g.kind === 'drag' || g.kind === 'resize') && g.moved) {
      checkpoint(g.before);
      markDirty();
    }
    if (g.kind === 'marquee') updateFmtBar();
    if (g.kind === 'connect') {
      draftPath = null;
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const over = target && target.closest('.node');
      const to = over && over.dataset.id;
      if (to && to !== g.from && byId(to).type !== 'frame' && !data.edges.some((x) => (x.from === g.from && x.to === to) || (x.from === to && x.to === g.from))) {
        checkpoint();
        data.edges.push({ id: newId(), from: g.from, to });
        markDirty();
      }
      renderEdges();
    }
  };
  cv.addEventListener('pointerup', endGesture);
  cv.addEventListener('pointercancel', endGesture);
  // A press that started in a text field isn't captured yet; finish it wherever it ends.
  window.addEventListener('pointerup', endGesture);

  // Wheel: scroll pans, ⌘/Ctrl + scroll (and trackpad pinch in Chrome/Firefox) zooms.
  let wheelAcc = null;
  let wheelFrame = 0;
  let pinching = false;
  cv.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('textarea, .note-body, .check-items') && !e.ctrlKey && !e.metaKey) {
        const sc = e.target.closest('textarea, .note-body, .check-items');
        if (sc.scrollHeight > sc.clientHeight + 1) return; // let long text scroll
      }
      e.preventDefault();
      if (pinching) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? cv.clientHeight : 1;
      const r = cv.getBoundingClientRect();
      wheelAcc = wheelAcc || { dx: 0, dy: 0, zoom: 1, px: 0, py: 0 };
      if (e.ctrlKey || e.metaKey) {
        // Cap each step so a mouse-wheel notch zooms ~35% while trackpad pinches stay smooth.
        wheelAcc.zoom *= Math.exp(-Math.max(-40, Math.min(40, e.deltaY * unit)) * 0.0075);
        wheelAcc.px = e.clientX - r.left;
        wheelAcc.py = e.clientY - r.top;
      } else {
        wheelAcc.dx += (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit;
        wheelAcc.dy += (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit;
      }
      if (!wheelFrame)
        wheelFrame = requestAnimationFrame(() => {
          wheelFrame = 0;
          const a = wheelAcc;
          wheelAcc = null;
          if (!a) return;
          if (a.zoom !== 1) zoomAt(view.zoom * a.zoom, a.px, a.py);
          if (a.dx || a.dy) {
            view.x -= a.dx;
            view.y -= a.dy;
            applyView();
          }
        });
    },
    { passive: false }
  );
  // Safari trackpad pinch arrives as gesture events.
  let gestureZoom = 1;
  cv.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    pinching = true;
    gestureZoom = view.zoom;
  });
  cv.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    zoomAt(gestureZoom * e.scale, e.clientX - r.left, e.clientY - r.top);
  });
  cv.addEventListener('gestureend', (e) => {
    e.preventDefault();
    pinching = false;
  });

  cv.addEventListener('click', (e) => {
    const pin = e.target.closest('[data-pin]');
    if (pin) opts.onPinClick(+pin.dataset.pin);
  });

  // Double-click: rename a title, or start editing a node's text.
  cv.addEventListener('dblclick', (e) => {
    // Dragging captures the pointer on the canvas, so the double-click is reported on the canvas
    // itself; look at what's actually under the pointer instead.
    const hit = (e.target === cv && document.elementFromPoint(e.clientX, e.clientY)) || e.target;
    const t = hit.closest('[data-edit-title]');
    if (t) {
      e.stopPropagation();
      editTitle(t);
      return;
    }
    const nodeEl = hit.closest('.node');
    if (nodeEl && !hit.closest(EDITABLE) && !hit.closest(CONTROL)) focusNode(nodeEl.dataset.id);
  });

  // ---------- Editing inside nodes ----------
  let editBefore = null;
  nodesEl.addEventListener('focusin', (e) => {
    editBefore = snapshot();
    const nodeEl = e.target.closest('.node');
    if (nodeEl) {
      nodeEl.classList.add('editing');
      if (!selected.has(nodeEl.dataset.id) || selected.size > 1) select(nodeEl.dataset.id);
    }
    updateSelBar();
  });
  nodesEl.addEventListener('focusout', (e) => {
    e.target.closest('.node')?.classList.remove('editing');
    setTimeout(updateSelBar);
    if (editBefore && editBefore !== snapshot()) checkpoint(editBefore);
    editBefore = null;
  });
  nodesEl.addEventListener('input', (e) => {
    const el = e.target.closest('.node');
    if (!el) return;
    const n = byId(el.dataset.id);
    if (!n) return;
    const f = e.target.dataset.field;
    if (f === 'body') n.body = e.target.value;
    else if (f === 'title') n.title = e.target.textContent;
    else if (f === 'html') n.body = e.target.innerHTML;
    else if (e.target.dataset.item !== undefined) {
      n.items[+e.target.dataset.item].text = e.target.value;
      autosize(e.target);
    }
    markDirty();
  });
  // Pasting into text: keep the structure (bold, lists, paragraphs), drop the source's
  // colours, fonts and sizes so it matches the canvas and can be formatted here.
  nodesEl.addEventListener('paste', (e) => {
    const t = e.target.closest('[contenteditable="true"]');
    if (!t) return;
    const cd = e.clipboardData;
    if (!cd || [...(cd.files || [])].length) return;
    e.preventDefault();
    e.stopPropagation();
    const html = cd.getData('text/html');
    if (t.dataset.field === 'html' && html) {
      const clean = sanitize(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|meta|title|head)[\s\S]*?<\/\1>/gi, ''));
      document.execCommand('insertHTML', false, clean.replace(/class="[^"]*"/g, ''));
    } else {
      document.execCommand('insertText', false, cd.getData('text/plain'));
    }
  });
  nodesEl.addEventListener('keydown', (e) => {
    const nodeEl = e.target.closest('.node');
    if (e.target.dataset.field === 'title' && e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
    if (e.target.dataset.item !== undefined && e.key === 'Enter') {
      e.preventDefault();
      const n = byId(nodeEl.dataset.id);
      const at = +e.target.dataset.item + 1;
      n.items.splice(at, 0, { text: '', done: false });
      rerenderNode(n.id);
      markDirty();
      elFor(n.id)?.querySelector(`[data-item="${at}"]`)?.focus();
    }
    if (e.target.dataset.item !== undefined && e.key === 'Backspace' && !e.target.value) {
      const n = byId(nodeEl.dataset.id);
      const i = +e.target.dataset.item;
      if (n.items.length > 1) {
        e.preventDefault();
        n.items.splice(i, 1);
        rerenderNode(n.id);
        markDirty();
        const prev = elFor(n.id)?.querySelector(`[data-item="${Math.max(0, i - 1)}"]`);
        if (prev) {
          prev.focus();
          prev.setSelectionRange(prev.value.length, prev.value.length);
        }
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.target.blur();
      if (nodeEl) select(nodeEl.dataset.id);
      cv.focus({ preventScroll: true });
    }
  });
  nodesEl.addEventListener('change', async (e) => {
    const el = e.target.closest('.node');
    if (!el) return;
    const n = byId(el.dataset.id);
    if (e.target.dataset.check !== undefined) {
      checkpoint();
      n.items[+e.target.dataset.check].done = e.target.checked;
      el.querySelectorAll('.check-item')[+e.target.dataset.check]?.classList.toggle('done', e.target.checked);
      const prog = el.querySelector('.check-progress');
      if (prog) prog.textContent = `${n.items.filter((i) => i.done).length}/${n.items.length}`;
      markDirty();
    }
    if (e.target.matches('[data-upload]')) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        el.classList.add('uploading');
        const { url } = await api.upload(file);
        checkpoint();
        n.url = url;
        if (!n.title || n.title === 'Reference') n.title = file.name.replace(/\.[^.]+$/, '').slice(0, 40);
        rerenderNode(n.id);
        markDirty();
      } catch (err) {
        el.classList.remove('uploading');
        handleError(err);
      }
    }
  });
  nodesEl.addEventListener('click', (e) => {
    const el = e.target.closest('.node');
    if (!el) return;
    const n = byId(el.dataset.id);
    if (e.target.closest('[data-add-item]')) {
      checkpoint();
      n.items.push({ text: '', done: false });
      rerenderNode(n.id);
      markDirty();
      elFor(n.id)?.querySelector(`[data-item="${n.items.length - 1}"]`)?.focus();
    }
    const rm = e.target.closest('[data-remove-item]');
    if (rm) {
      checkpoint();
      n.items.splice(+rm.dataset.removeItem, 1);
      rerenderNode(n.id);
      markDirty();
    }
    if (e.target.closest('[data-link-add]')) opts.onLinkRequest && opts.onLinkRequest(n.id);
  });

  // Titles become editable on double-click so the label stays draggable.
  function editTitle(el) {
    el.contentEditable = 'plaintext-only';
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
    el.addEventListener('blur', () => el.removeAttribute('contenteditable'), { once: true });
  }

  // Drop images straight onto the canvas
  cv.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) {
      e.preventDefault();
      cv.classList.add('drop-over');
    }
  });
  cv.addEventListener('dragleave', (e) => {
    if (!cv.contains(e.relatedTarget)) cv.classList.remove('drop-over');
  });
  cv.addEventListener('drop', (e) => {
    e.preventDefault();
    cv.classList.remove('drop-over');
    const pt = toWorld(e.clientX, e.clientY);
    addImages(e.dataTransfer.files || [], { x: pt.x + 220, y: pt.y });
  });
  inspoInput.addEventListener('change', () => {
    addImages(inspoInput.files);
    inspoInput.value = '';
  });

  // ---------- Note format bar ----------
  function updateFmtBar() {
    const only = selected.size === 1 ? byId([...selected][0]) : null;
    if (!only || (only.type !== 'note' && only.type !== 'sticky')) {
      fmtBar && fmtBar.remove();
      fmtBar = null;
      return;
    }
    if (!fmtBar) {
      fmtBar = document.createElement('div');
      fmtBar.className = 'fmt-bar';
      stage.appendChild(fmtBar);
      fmtBar.addEventListener('mousedown', (e) => {
        if (!e.target.closest('select')) e.preventDefault();
      });
      fmtBar.addEventListener('click', (e) => {
        const pick = e.target.closest('[data-pick]');
        if (pick) return openFormatPicker(pick);
        const b = e.target.closest('[data-cmd], [data-color]');
        if (!b) return;
        const n = byId([...selected][0]);
        if (!n) return;
        if (b.dataset.cmd === 'delete') return deleteSelection();
        if (b.dataset.cmd === 'duplicate') return duplicateSelection();
        if (b.dataset.color) {
          checkpoint();
          n.color = b.dataset.color;
          elFor(n.id)?.style.setProperty('--sticky', n.color);
          markDirty();
          return updateFmtBar();
        }
        const body = elFor(n.id)?.querySelector('.note-body');
        if (!body) return;
        if (document.activeElement !== body) body.focus();
        document.execCommand(b.dataset.cmd, false, null);
        n.body = body.innerHTML;
        markDirty();
      });
      fmtBar.addEventListener('change', (e) => {
        const n = byId([...selected][0]);
        checkpoint();
        n.size = e.target.value;
        const body = elFor(n.id)?.querySelector('.note-body');
        if (body) body.className = `note-body size-${n.size}`;
        markDirty();
      });
    }
    fmtBar.innerHTML =
      only.type === 'note'
        ? `<select aria-label="Text size">${[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, l]) => `<option value="${k}" ${(only.size || 's') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span class="sep"></span>
      <button data-cmd="bold" aria-label="Bold">${icon('bold', 'icon-sm')}</button>
      <button data-cmd="italic" aria-label="Italic">${icon('italic', 'icon-sm')}</button>
      <button data-cmd="underline" aria-label="Underline" class="fmt-letter"><u>U</u></button>
      <button data-cmd="strikeThrough" aria-label="Strikethrough" class="fmt-letter"><s>S</s></button>
      <button data-pick="tc" aria-label="Text colour" class="fmt-letter fmt-tc">A</button>
      <button data-pick="hl" aria-label="Highlight" class="fmt-hl"><span></span></button>
      <span class="sep"></span>
      <button data-cmd="insertUnorderedList" aria-label="Bullet list">${icon('listBullet', 'icon-sm')}</button>
      <button data-cmd="insertOrderedList" aria-label="Numbered list">${icon('list', 'icon-sm')}</button>
      <button data-cmd="insertHorizontalRule" aria-label="Divider">${icon('minus', 'icon-sm')}</button>
      <span class="sep"></span>
      <button data-cmd="duplicate" aria-label="Duplicate">${icon('copy', 'icon-sm')}</button>
      <button data-cmd="delete" aria-label="Delete">${icon('trash', 'icon-sm')}</button>`
        : `${STICKY_COLORS.map((c) => `<button class="swatch${(only.color || STICKY_COLORS[0]) === c ? ' on' : ''}" data-color="${c}" style="--c:${c}" aria-label="Sticky colour"></button>`).join('')}
      <span class="sep"></span>
      <button data-cmd="duplicate" aria-label="Duplicate">${icon('copy', 'icon-sm')}</button>
      <button data-cmd="delete" aria-label="Delete">${icon('trash', 'icon-sm')}</button>`;
    positionFmtBar();
  }
  // Colour or highlight the selected text in a note, using the palette classes above.
  let savedRange = null;
  function noteSelection() {
    const n = byId([...selected][0]);
    const body = n && elFor(n.id)?.querySelector('.note-body');
    const sel = window.getSelection();
    if (!body || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    return body.contains(r.commonAncestorContainer) ? { n, body, r } : null;
  }
  function applyFormat(kind, value) {
    const ctx = noteSelection() || (savedRange && { ...savedRange });
    if (!ctx) return toast('Select some text in the note first.');
    const { n, body, r } = ctx;
    body.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    if (r.collapsed) return toast('Select some text in the note first.');
    checkpoint();
    // Work text node by text node, so a selection across paragraphs or list items keeps its
    // structure: split the first and last nodes at the selection edges, then wrap each piece.
    const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = r;
    const nodes = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) if (r.intersectsNode(t) && t.data.length) nodes.push(t);
    if (!nodes.length) return;
    const pieces = nodes.map((t) => {
      let node = t;
      if (t === ec && eo < t.data.length) t.splitText(eo);
      if (t === sc && so > 0) node = t.splitText(so);
      return node;
    }).filter((t) => t.data.length);
    const cls = (el) => [...el.classList].find((c) => c.startsWith(kind + '-'));
    if (!value) {
      // Remove: lift this kind of formatting off every span the selection touches.
      const spans = new Set();
      pieces.forEach((t) => {
        for (let el = t.parentElement; el && el !== body; el = el.parentElement) if (cls(el)) spans.add(el);
      });
      spans.forEach((el) => {
        el.classList.remove(cls(el));
        if (!el.classList.length) el.replaceWith(...el.childNodes);
      });
    } else {
      pieces.forEach((t) => {
        const own = t.parentElement !== body && t.parentElement.childNodes.length === 1 && cls(t.parentElement) ? t.parentElement : null;
        if (own) return own.classList.replace(cls(own), `${kind}-${value}`);
        const span = document.createElement('span');
        span.className = `${kind}-${value}`;
        t.replaceWith(span);
        span.appendChild(t);
      });
    }
    // Keep the same text selected so several formats can be applied in a row.
    const first = pieces[0];
    const last = pieces[pieces.length - 1];
    if (first.isConnected && last.isConnected) {
      const again = document.createRange();
      again.setStart(first, 0);
      again.setEnd(last, last.data.length);
      sel.removeAllRanges();
      sel.addRange(again);
    }
    n.body = body.innerHTML;
    markDirty();
  }
  function openFormatPicker(btn) {
    const kind = btn.dataset.pick;
    const ctx = noteSelection();
    savedRange = ctx ? { ...ctx, r: ctx.r.cloneRange() } : null;
    const list = kind === 'tc' ? TEXT_COLORS : HIGHLIGHTS;
    const menu = openMenu(
      btn,
      `<div class="fmt-pick" role="menu" aria-label="${kind === 'tc' ? 'Text colour' : 'Highlight'}">${list
        .map(
          ([v, label]) =>
            `<button type="button" class="fmt-sw ${kind}-sw${v ? ` ${kind}-${v}` : ' none'}" data-v="${v}" title="${label}" aria-label="${label}">${kind === 'tc' ? 'A' : ''}</button>`
        )
        .join('')}</div>`,
      { align: 'left' }
    );
    menu.addEventListener('mousedown', (ev) => ev.preventDefault());
    menu.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-v]');
      if (!b) return;
      applyFormat(kind, b.dataset.v);
      closeMenu();
    });
  }
  function positionFmtBar() {
    if (!fmtBar) return;
    const n = byId([...selected][0]);
    if (!n) return;
    const sr = stage.getBoundingClientRect();
    const cr = cv.getBoundingClientRect();
    const left = cr.left - sr.left + view.x + (n.x + n.w) * view.zoom - fmtBar.offsetWidth;
    const top = cr.top - sr.top + view.y + n.y * view.zoom - 48;
    fmtBar.style.left = Math.max(70, left) + 'px';
    fmtBar.style.top = Math.max(8, top) + 'px';
  }

  // ---------- Add panel: elements, templates, quick actions ----------
  function openAddPanel(anchor) {
    const tpls = opts.templates || [];
    const menu = openMenu(
      anchor,
      `<div class="ap-sec"><div class="ap-label">Elements</div><div class="ap-grid">${ELEMENTS.map(
        ([type, label, ic, key]) => `<button type="button" class="ap-item" data-ap-add="${type}">${icon(ic, 'icon-sm')}<span>${esc(label)}</span><span class="kbd">${key}</span></button>`
      ).join('')}</div></div>
      <div class="ap-sec"><div class="ap-label">Templates</div><div class="ap-tpls">${tpls
        .map(
          (t) => `<button type="button" class="ap-tpl" data-ap-tpl="${esc(t.key)}"><span class="ap-tpl-pv">${dossierPreviewSvg(toPreview(t.data))}</span><span class="ap-tpl-label"><i class="ap-dot tg-${esc(t.key)}"></i>${esc(t.label)}</span></button>`
        )
        .join('')}</div></div>
      <div class="ap-sec"><div class="ap-label">Quick actions</div><div class="ap-actions">
        <button type="button" class="ap-item" data-ap-act="inspo">${icon('target', 'icon-sm')}<span>Add inspo images</span></button>
        <button type="button" class="ap-item" data-ap-act="storm">${icon('zap', 'icon-sm')}<span>Storm a workflow</span></button>
        <button type="button" class="ap-item" data-ap-act="deliverable">${icon('flag', 'icon-sm')}<span>Add deliverable link</span></button>
      </div></div>`,
      { className: 'add-panel' }
    );
    // Open beside the toolbar rather than under the button; on phones, rise as a sheet.
    if (isPhone()) {
      menu.classList.add('as-sheet');
      menu.style.left = '';
      menu.style.top = '';
    } else {
      const r = anchor.getBoundingClientRect();
      menu.style.left = r.right + 12 + 'px';
      menu.style.top = Math.max(12, Math.min(innerHeight - menu.offsetHeight - 12, r.top - 10)) + 'px';
    }
    menu.addEventListener('click', (e) => {
      const add = e.target.closest('[data-ap-add]');
      const tpl = e.target.closest('[data-ap-tpl]');
      const act = e.target.closest('[data-ap-act]');
      if (!add && !tpl && !act) return;
      closeMenu();
      if (add) {
        if (add.dataset.apAdd === 'link') return opts.onLinkRequest ? opts.onLinkRequest(null) : addNode('link');
        return addNode(add.dataset.apAdd);
      }
      if (tpl) {
        const t = tpls.find((x) => x.key === tpl.dataset.apTpl);
        if (t) {
          insertTemplate(t.data);
          toast(`${t.label} added`);
        }
        return;
      }
      if (act.dataset.apAct === 'inspo') inspoInput.click();
      if (act.dataset.apAct === 'storm') opts.onStorm && opts.onStorm();
      if (act.dataset.apAct === 'deliverable') opts.onLinkRequest && opts.onLinkRequest(null);
    });
  }

  // ---------- Toolbar & zoom ----------
  stage.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  stage.querySelector('[data-tool-add]').addEventListener('click', (e) => openAddPanel(e.currentTarget));
  stage.querySelector('[data-add-direct="frame"]').addEventListener('click', () => addNode('frame'));
  stage.querySelector('.m-selbar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sel]');
    if (!b) return;
    const id = [...selected][0];
    const act = b.dataset.sel;
    if (act === 'edit' && id) focusNode(id);
    if (act === 'rename' && id) {
      const t = elFor(id)?.querySelector('[data-edit-title]');
      if (t) editTitle(t);
    }
    if (act === 'duplicate') duplicateSelection();
    if (act === 'delete') deleteSelection();
    navigator.vibrate?.(6);
  });
  stage.querySelector('[data-undo]').addEventListener('click', undo);
  stage.querySelector('[data-redo]').addEventListener('click', redo);
  stage.querySelector('[data-settings]').addEventListener('click', (e) =>
    openMenu(e.currentTarget, [
      { label: 'Fit to screen', icon: 'maximize', onClick: fit },
      { label: 'Reset zoom to 100%', icon: 'target', onClick: () => zoomCenter(1) },
      {
        label: showGrid ? 'Hide dot grid' : 'Show dot grid',
        icon: 'grid',
        onClick: () => {
          showGrid = !showGrid;
          localStorage.setItem('atelier.grid', showGrid ? '1' : '0');
          applyView();
        },
      },
      'sep',
      { label: 'Keyboard shortcuts', icon: 'keyboard', onClick: showShortcuts },
    ])
  );
  stage.querySelector('[data-zoom="in"]').addEventListener('click', () => zoomCenter(view.zoom * 1.2));
  stage.querySelector('[data-zoom="out"]').addEventListener('click', () => zoomCenter(view.zoom / 1.2));
  stage.querySelector('[data-zoom="fit"]').addEventListener('click', fit);
  stage.querySelector('[data-zoom="menu"]').addEventListener('click', (e) =>
    openMenu(
      e.currentTarget,
      [
        ...[0.5, 0.75, 1, 1.5, 2].map((z) => ({ label: `${z * 100}%`, checked: Math.abs(view.zoom - z) < 0.01, onClick: () => zoomCenter(z) })),
        'sep',
        { label: 'Fit to screen', onClick: fit },
      ],
      { align: 'right' }
    )
  );

  function showShortcuts() {
    const rows = [
      ['V', 'Select'], ['H / hold Space', 'Pan'], ['C', 'Connect'], ['M', 'Comment'],
      ['P · N · S · I · L · F · T · D', 'Add card, note, sticky, image, checklist, frame, heading, deliverable link'],
      ['Drag on empty canvas', 'Select several'], ['Double-click / Enter', 'Edit text'], ['Esc', 'Stop editing'],
      ['⌘Z / ⇧⌘Z', 'Undo / redo'], ['⌘C / ⌘X / ⌘V', 'Copy, cut, paste'], ['⌘D', 'Duplicate'], ['⌘A', 'Select all'],
      ['Delete', 'Remove selection'], ['Arrows (⇧ for 10)', 'Nudge'], ['⌘ + scroll or pinch', 'Zoom'], ['1 / 0', 'Fit / 100%'],
    ];
    openModal({
      title: 'Canvas shortcuts',
      confirm: 'Close',
      cancel: '',
      body: rows.map(([k, v]) => `<div class="row between small" style="gap:16px;padding:3px 0"><span>${v}</span><span class="kbd">${k}</span></div>`).join(''),
    });
  }

  // ---------- Keyboard ----------
  const typing = () => {
    const a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
  };
  let nudging = false;
  let nudgeTimer = null;
  const onKeyDown = (e) => {
    if (document.querySelector('.modal-backdrop')) return;
    if (e.target.closest && e.target.closest('.side, .menu')) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    if (mod && k === 's') {
      e.preventDefault();
      doSave();
      return;
    }
    if (typing()) return;
    if (mod && k === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
      return;
    }
    if (mod && k === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (mod && k === 'd') {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (mod && k === 'a') {
      e.preventDefault();
      setSelection(data.nodes.map((n) => n.id));
      return;
    }
    if (mod && (k === 'c' || k === 'x')) {
      if (copySelection(k === 'x')) e.preventDefault();
      return;
    }
    if (mod && k === 'v') {
      // Prefer the paste event (it carries images from the system clipboard). Some
      // browsers don't fire it without a text field focused, so fall back shortly after.
      pasteHandled = false;
      setTimeout(() => {
        if (!pasteHandled) pasteClipboard();
      }, 30);
      return;
    }
    if (mod) return;
    if (e.key === ' ') {
      if (!spaceDown) {
        spaceDown = true;
        cv.classList.add('space-pan');
      }
      e.preventDefault();
      return;
    }
    if (e.altKey) return;
    if (KEY_TOOL[k]) setTool(KEY_TOOL[k]);
    else if (KEY_ADD[k]) {
      e.preventDefault();
      if (KEY_ADD[k] === 'link' && opts.onLinkRequest) opts.onLinkRequest(null);
      else addNode(KEY_ADD[k]);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
    } else if (e.key === 'Enter' && selected.size === 1) {
      e.preventDefault();
      focusNode([...selected][0]);
    } else if (e.key === 'Escape') {
      closeMenu();
      select(null);
      setTool('select');
    } else if (e.key === '+' || e.key === '=') zoomCenter(view.zoom * 1.2);
    else if (e.key === '-') zoomCenter(view.zoom / 1.2);
    else if (e.key === '0') zoomCenter(1);
    else if (e.key === '1') fit();
    else if (e.key.startsWith('Arrow') && selected.size) {
      e.preventDefault();
      // One undo step per burst of nudges, not one per key press.
      if (!nudging) checkpoint();
      nudging = true;
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => (nudging = false), 600);
      const step = e.shiftKey ? 10 : 1;
      for (const id of selected) {
        const n = byId(id);
        if (!n) continue;
        if (e.key === 'ArrowLeft') n.x -= step;
        if (e.key === 'ArrowRight') n.x += step;
        if (e.key === 'ArrowUp') n.y -= step;
        if (e.key === 'ArrowDown') n.y += step;
        moveEl(n);
      }
      scheduleEdges();
      positionFmtBar();
      markDirty();
    }
  };
  const onKeyUp = (e) => {
    if (e.key === ' ') {
      spaceDown = false;
      cv.classList.remove('space-pan');
    }
  };
  let pasteHandled = true;
  const onPaste = (e) => {
    if (typing() || document.querySelector('.modal-backdrop')) return;
    pasteHandled = true;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      addImages(files);
      return;
    }
    if (pasteClipboard()) e.preventDefault();
  };
  const onBlurWindow = () => {
    spaceDown = false;
    cv.classList.remove('space-pan');
  };
  const onResize = () => positionFmtBar();
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  document.addEventListener('paste', onPaste);
  window.addEventListener('blur', onBlurWindow);
  window.addEventListener('resize', onResize);

  // ---------- Boot ----------
  setTool('select');
  render();
  updateUndoButtons();
  if (view && typeof view.zoom === 'number') applyView();
  else {
    view = { x: 0, y: 0, zoom: 1 };
    requestAnimationFrame(() => (isPhone() ? fitPhone() : fit()));
  }

  return {
    destroy() {
      clearTimeout(saveTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('paste', onPaste);
      window.removeEventListener('blur', onBlurWindow);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointerup', endGesture);
      fmtBar && fmtBar.remove();
    },
    flush: () => doSave(),
    isDirty: () => dirty,
    // A clean copy of the board for exporting: no selection, handles, buttons or comment pins.
    // Bounds come from the drawn boxes, which can be taller than the saved size (checklists grow).
    snapshot() {
      const live = cv.querySelector('.world');
      const world = live.cloneNode(true);
      world.style.transform = '';
      world.style.willChange = 'auto';
      world.querySelector('.pins')?.remove();
      world.querySelectorAll('.port, .resize, .upload, .add-item, .link-add, [data-remove-item], .note-grip, .sticky-grip').forEach((el) => el.remove());
      world.querySelectorAll('.selected').forEach((el) => el.classList.remove('selected'));
      world.querySelectorAll('[contenteditable]').forEach((el) => el.removeAttribute('contenteditable'));
      world.querySelectorAll('[title]').forEach((el) => el.removeAttribute('title'));
      world.querySelectorAll('.edges path.hit, .edges path.draft').forEach((el) => el.remove());
      // Typed text lives in the textarea's value, which a copy doesn't carry over.
      const liveAreas = live.querySelectorAll('textarea');
      world.querySelectorAll('textarea').forEach((ta, i) => {
        ta.textContent = liveAreas[i] ? liveAreas[i].value : ta.value;
        ta.removeAttribute('placeholder');
        if (liveAreas[i] && liveAreas[i].style.height) ta.style.height = liveAreas[i].style.height;
      });
      world.querySelectorAll('input[type=checkbox]').forEach((cb) => cb.toggleAttribute('checked', cb.checked));
      let b = null;
      for (const el of nodesEl.children) {
        const n = byId(el.dataset.id);
        if (!n) continue;
        const top = n.type === 'frame' || n.type === 'card' || n.type === 'image' ? 30 : 0;
        const box = { minX: n.x, minY: n.y - top, maxX: n.x + Math.max(n.w, el.offsetWidth), maxY: n.y + Math.max(n.h, el.offsetHeight) };
        b = b ? { minX: Math.min(b.minX, box.minX), minY: Math.min(b.minY, box.minY), maxX: Math.max(b.maxX, box.maxX), maxY: Math.max(b.maxY, box.maxY) } : box;
      }
      return { world, bounds: b, empty: !b };
    },
    setTool,
    centerPoint,
    fit,
    insertTemplate,
    openInspo: () => inspoInput.click(),
    getSelected: () => [...selected].map(byId).filter(Boolean).map((n) => structuredClone(n)),
    insertWorkflow,
    emptyLinkId: () => (data.nodes.find((n) => n.type === 'link' && !n.url) || {}).id || null,
    addImages,
    setPins(list) {
      pins = list;
      renderPins();
    },
    setActivePin(id) {
      activePin = id;
      renderPins();
    },
    focusPoint(x, y) {
      view.x = cv.clientWidth / 2 - x * view.zoom;
      view.y = cv.clientHeight / 2 - y * view.zoom;
      applyView();
    },
    // Fill an existing link card, or drop a new one in the middle of the screen.
    setLink(nodeId, { title, url, deliverable }) {
      let n = nodeId && byId(nodeId);
      if (n) {
        checkpoint();
        Object.assign(n, { title, url, deliverable });
        rerenderNode(n.id);
        setSelection([n.id]);
        markDirty();
      } else {
        n = addNode('link', null, { title, url, deliverable });
      }
      return n;
    },
    // Fill empty image slots first (e.g. a moodboard), then add new images.
    fillImages(urls) {
      if (!urls.length) return;
      checkpoint();
      const slots = data.nodes.filter((n) => n.type === 'image' && !n.url);
      const rest = [];
      urls.forEach((u, i) => {
        const s = slots[i];
        if (s) {
          s.url = u.url;
          if (u.title) s.title = u.title;
          rerenderNode(s.id);
        } else rest.push(u);
      });
      const c = centerPoint();
      rest.forEach((u, i) => {
        const n = { id: newId(), type: 'image', ...structuredClone(DEFAULTS.image), x: Math.round(c.x - 340 + (i % 3) * 240), y: Math.round(c.y - 100 + Math.floor(i / 3) * 210), url: u.url, title: u.title || 'Reference' };
        data.nodes.push(n);
        insertNodeEl(n);
      });
      markDirty();
    },
    addStickies(texts) {
      const c = centerPoint();
      checkpoint();
      const made = texts.map((body, i) => ({
        id: newId(),
        type: 'sticky',
        ...structuredClone(DEFAULTS.sticky),
        w: 200,
        h: 150,
        body,
        color: STICKY_COLORS[i % STICKY_COLORS.length],
        x: Math.round(c.x - 330 + (i % 3) * 220),
        y: Math.round(c.y - 170 + Math.floor(i / 3) * 170),
      }));
      data.nodes.push(...made);
      made.forEach(insertNodeEl);
      setSelection(made.map((m) => m.id));
      markDirty();
    },
  };
}
