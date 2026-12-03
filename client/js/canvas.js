// Freeform canvas engine for dossiers: dot grid, pan/zoom, nodes, connectors, comment pins, undo/redo, autosave.
import { icon } from './icons.js';
import { esc, avatar, openMenu, openModal, toast, handleError } from './ui.js';
import { api } from './api.js';
import { haptic } from './haptics.js';

const GRID = 22;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 2.5;
const STICKY_COLORS = ['#fbe7a6', '#f6d3c4', '#d2e3d8', '#d9dfec', '#e6d8ec', '#f3dcc0'];
const DEFAULTS = {
  card: { w: 200, h: 140, title: 'Process', body: '', placeholder: 'Describe this step…' },
  note: { w: 300, h: 180, body: '', size: 's' },
  sticky: { w: 170, h: 130, body: '' },
  image: { w: 220, h: 180, title: 'Reference', url: '' },
  checklist: { w: 280, h: 220, title: 'Checklist', items: [{ text: '', done: false }] },
  frame: { w: 480, h: 320, title: 'Frame' },
  text: { w: 320, h: 48, title: 'Heading' },
};
const ADD_ITEMS = [
  ['card', 'Process card', 'square', 'P'],
  ['note', 'Note', 'note', 'N'],
  ['sticky', 'Sticky note', 'sticky', 'S'],
  ['image', 'Image', 'image', 'I'],
  ['checklist', 'Checklist', 'checklist', 'L'],
  ['frame', 'Frame', 'frame', 'F'],
  ['text', 'Text', 'type', 'T'],
];

// Allow only simple formatting in notes so collaborators can't inject markup.
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'UL', 'OL', 'LI', 'BR', 'DIV', 'P', 'HR', 'SPAN']);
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
        [...child.attributes].forEach((a) => child.removeAttribute(a.name));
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

let uid = 0;
const newId = () => 'n' + Date.now().toString(36) + (uid++).toString(36) + Math.random().toString(36).slice(2, 5);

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
  let saveTimer = null;
  let savePromise = Promise.resolve();
  let pins = [];
  let activePin = null;
  let spaceDown = false;
  let showGrid = localStorage.getItem('atelier.grid') !== '0';
  let addOffset = 0;

  // ---------- DOM ----------
  stage.insertAdjacentHTML(
    'beforeend',
    `<div class="canvas" tabindex="0" aria-label="Dossier canvas">
       <div class="world"><svg class="edges"></svg><div class="nodes"></div><div class="pins"></div></div>
     </div>
     <div class="canvas-empty" hidden><strong>Your canvas is empty</strong>Double-click anywhere to drop a sticky, or use + on the left.</div>
     <nav class="toolbar" aria-label="Canvas tools">
       <button class="icon-btn" data-tool-add aria-label="Add" data-tip="Add (P, N, S…)">${icon('plus')}</button>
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
     <div class="bottom-left"></div>
     <div class="bottom-right">
       <span class="hint-chip">Double-click to add a sticky</span>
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
  const emptyEl = stage.querySelector('.canvas-empty');
  const zoomVal = stage.querySelector('.zoom-val');
  let fmtBar = null;

  const byId = (id) => data.nodes.find((n) => n.id === id);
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
    if (undoStack.length > 80) undoStack.shift();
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
    stage.querySelector('[data-undo]').disabled = !undoStack.length;
    stage.querySelector('[data-redo]').disabled = !redoStack.length;
    stage.querySelector('[data-undo]').style.opacity = undoStack.length ? 1 : 0.4;
    stage.querySelector('[data-redo]').style.opacity = redoStack.length ? 1 : 0.4;
  }

  // ---------- Saving ----------
  function markDirty() {
    dirty = true;
    opts.onSaveState('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(doSave, 900);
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
      .then(() => opts.onSaveState('saved', new Date().toISOString()))
      .catch(() => {
        dirty = true;
        opts.onSaveState('error');
        saveTimer = setTimeout(doSave, 4000);
      });
    return savePromise;
  }

  // ---------- View ----------
  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`;
    cv.style.setProperty('--grid', GRID * view.zoom + 'px');
    cv.style.setProperty('--gx', view.x + 'px');
    cv.style.setProperty('--gy', view.y + 'px');
    cv.style.backgroundImage = showGrid ? '' : 'none';
    zoomVal.textContent = Math.round(view.zoom * 100) + '%';
    positionFmtBar();
    clearTimeout(applyView.t);
    applyView.t = setTimeout(() => localStorage.setItem(opts.viewKey, JSON.stringify(view)), 300);
  }
  function zoomAt(nz, px, py) {
    nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nz));
    view.x = px - ((px - view.x) * nz) / view.zoom;
    view.y = py - ((py - view.y) * nz) / view.zoom;
    view.zoom = nz;
    applyView();
  }
  function fit() {
    const r = cv.getBoundingClientRect();
    if (!data.nodes.length) {
      view = { x: r.width / 2 - 300, y: r.height / 2 - 200, zoom: 1 };
      return applyView();
    }
    const xs = data.nodes.flatMap((n) => [n.x, n.x + n.w]);
    const ys = data.nodes.flatMap((n) => [n.y - 30, n.y + n.h]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 100;
    const zoom = Math.min(1.1, Math.max(MIN_ZOOM, Math.min((r.width - pad * 2) / (maxX - minX || 1), (r.height - pad * 2) / (maxY - minY || 1))));
    view = { zoom, x: (r.width - (maxX - minX) * zoom) / 2 - minX * zoom, y: (r.height - (maxY - minY) * zoom) / 2 - minY * zoom };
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
    switch (n.type) {
      case 'card':
        return `<div class="node node-card${sel}" data-id="${n.id}" style="${style}">
          <div class="node-label grip"><span class="t-icon">T</span><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span></div>
          <div class="node-box grip"><textarea data-field="body" placeholder="${esc(n.placeholder || 'Write something…')}">${esc(n.body || '')}</textarea></div>${ports}${resize}</div>`;
      case 'note':
        return `<div class="node node-note${sel}" data-id="${n.id}" style="${style}">
          <div class="note-grip grip"></div>
          <div class="note-body size-${n.size || 's'}" contenteditable="true" data-field="html" data-ph="${esc(n.placeholder || 'Write a note…')}">${sanitize(n.body)}</div>
          <div class="note-author grip">${esc(n.author || '')}</div>${ports}${resize}</div>`;
      case 'sticky':
        return `<div class="node node-sticky${sel}" data-id="${n.id}" style="${style};--sticky:${esc(n.color || STICKY_COLORS[0])}">
          <div class="sticky-grip grip"></div><textarea data-field="body" placeholder="${esc(n.placeholder || 'Idea…')}">${esc(n.body || '')}</textarea>${ports}${resize}</div>`;
      case 'image':
        return `<div class="node node-image${sel}" data-id="${n.id}" style="${style}">
          <div class="img-label" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title || '')}</div>
          <div class="img-box grip${n.url ? ' has-img' : ''}" ${n.url ? `style="background-image:url('${esc(n.url)}')"` : ''}>
            ${n.url ? '' : `<label class="upload">${icon('upload')}<span>Upload image</span><input type="file" accept="image/*" class="sr-only" data-upload></label>`}
          </div>${ports}${resize}</div>`;
      case 'checklist': {
        const items = n.items || [];
        const done = items.filter((i) => i.done).length;
        return `<div class="node node-checklist${sel}" data-id="${n.id}" style="${style}">
          <div class="check-head grip"><span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span><span class="check-progress">${done}/${items.length}</span></div>
          <div class="check-items">${items
            .map(
              (it, i) => `<div class="check-item${it.done ? ' done' : ''}"><input type="checkbox" data-check="${i}" ${it.done ? 'checked' : ''} aria-label="Done">
                <input type="text" data-item="${i}" value="${esc(it.text)}" placeholder="List item"><button class="icon-btn" data-remove-item="${i}" aria-label="Remove item">${icon('x', 'icon-sm')}</button></div>`
            )
            .join('')}</div>
          <button class="add-item" data-add-item>${icon('plus', 'icon-sm')} Add item</button>${ports}${resize}</div>`;
      }
      case 'frame':
        return `<div class="node node-frame grip${sel}" data-id="${n.id}" style="${style}">
          <div class="frame-title">${icon('frame', 'icon-sm')}<span class="node-title" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</span></div>${resize}</div>`;
      case 'text':
        return `<div class="node node-text${sel}" data-id="${n.id}" style="${style}">
          <div class="node-title grip" data-field="title" data-edit-title title="Double-click to rename" spellcheck="false">${esc(n.title)}</div>${ports}${resize}</div>`;
      default:
        return '';
    }
  }

  function render() {
    const frames = data.nodes.filter((n) => n.type === 'frame');
    const others = data.nodes.filter((n) => n.type !== 'frame');
    nodesEl.innerHTML = [...frames, ...others].map(nodeHtml).join('');
    renderEdges();
    renderPins();
    emptyEl.hidden = data.nodes.length > 0;
    updateFmtBar();
  }
  function rerenderNode(id) {
    const n = byId(id);
    const el = nodesEl.querySelector(`[data-id="${id}"]`);
    if (n && el) el.outerHTML = nodeHtml(n);
    renderEdges();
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
  function renderEdges(draft = null) {
    let html = '';
    for (const e of data.edges) {
      const a = byId(e.from);
      const b = byId(e.to);
      if (!a || !b) continue;
      const { p1, p2, axis, s } = anchors(a, b);
      const d = curve(p1, p2, axis, s);
      html += `<g data-edge="${e.id}" class="${selectedEdge === e.id ? 'selected' : ''}"><path class="hit" d="${d}"/><path class="edge" d="${d}"/><circle cx="${p1.x}" cy="${p1.y}" r="3.5"/><circle cx="${p2.x}" cy="${p2.y}" r="3.5"/></g>`;
    }
    if (draft) html += `<path class="draft" d="${draft}"/>`;
    edgesSvg.innerHTML = html;
  }
  function renderPins() {
    pinsEl.innerHTML = pins
      .map((c) => `<div class="pin${c.resolved ? ' resolved' : ''}${c.id === activePin ? ' active' : ''}" data-pin="${c.id}" style="left:${c.x}px;top:${c.y}px" title="${esc(c.user.name)}: ${esc(c.body.slice(0, 80))}">${avatar(c.user, 'xs')}</div>`)
      .join('');
  }

  // ---------- Selection ----------
  function select(id, additive = false) {
    selectedEdge = null;
    if (!additive) selected.clear();
    if (id) additive && selected.has(id) ? selected.delete(id) : selected.add(id);
    nodesEl.querySelectorAll('.node').forEach((el) => el.classList.toggle('selected', selected.has(el.dataset.id)));
    renderEdges();
    updateFmtBar();
  }
  function selectEdge(id) {
    selected.clear();
    selectedEdge = id;
    nodesEl.querySelectorAll('.node.selected').forEach((el) => el.classList.remove('selected'));
    renderEdges();
    updateFmtBar();
  }
  function deleteSelection() {
    if (selectedEdge) {
      checkpoint();
      data.edges = data.edges.filter((e) => e.id !== selectedEdge);
      selectedEdge = null;
      renderEdges();
      markDirty();
      return;
    }
    if (!selected.size) return;
    checkpoint();
    haptic('warning');
    data.nodes = data.nodes.filter((n) => !selected.has(n.id));
    data.edges = data.edges.filter((e) => !selected.has(e.from) && !selected.has(e.to));
    selected.clear();
    render();
    markDirty();
  }
  function duplicateSelection() {
    if (!selected.size) return;
    checkpoint();
    const map = {};
    const copies = [...selected].map((id) => {
      const n = structuredClone(byId(id));
      map[id] = n.id = newId();
      n.x += 24;
      n.y += 24;
      return n;
    });
    data.nodes.push(...copies);
    data.edges.push(...data.edges.filter((e) => map[e.from] && map[e.to]).map((e) => ({ id: newId(), from: map[e.from], to: map[e.to] })));
    selected = new Set(copies.map((c) => c.id));
    render();
    markDirty();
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
    if (type === 'card') n.title = `Process ${data.nodes.filter((x) => x.type === 'card').length + 1}`;
    if (type === 'note') n.author = opts.me.name;
    if (type === 'sticky' && !n.color) n.color = STICKY_COLORS[data.nodes.filter((x) => x.type === 'sticky').length % STICKY_COLORS.length];
    data.nodes.push(n);
    selected = new Set([n.id]);
    render();
    markDirty();
    haptic('impact');
    focusNode(n.id);
    return n;
  }
  function focusNode(id) {
    const el = nodesEl.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    const title = el.matches('.node-text') && el.querySelector('[data-edit-title]');
    if (title) return editTitle(title);
    const t = el.querySelector('textarea, .note-body, [data-item]');
    if (t) {
      t.focus();
      if (t.isContentEditable) {
        const range = document.createRange();
        range.selectNodeContents(t);
        range.collapse(false);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(range);
      }
    }
  }

  function setTool(t) {
    tool = t;
    cv.className = 'canvas tool-' + t;
    stage.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  }

  // ---------- Pointer interactions ----------
  let gesture = null;
  const isEditable = (el) => el.closest('textarea, input, button, label, [contenteditable="true"], [contenteditable="plaintext-only"]');

  cv.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    const nodeEl = e.target.closest('.node');
    const id = nodeEl && nodeEl.dataset.id;
    const pt = toWorld(e.clientX, e.clientY);

    // Panning: hand tool, space, middle button, or empty canvas with select tool
    const emptyTarget = !nodeEl && !e.target.closest('[data-edge]') && !e.target.closest('.pin');
    if (tool === 'hand' || spaceDown || e.button === 1 || (emptyTarget && tool === 'select')) {
      if (emptyTarget && tool === 'select') select(null);
      if (document.activeElement && document.activeElement.blur && cv.contains(document.activeElement)) document.activeElement.blur();
      gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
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
    const edgeG = e.target.closest('[data-edge]');
    if (edgeG) {
      selectEdge(edgeG.dataset.edge);
      return;
    }
    if (!nodeEl) return;
    const n = byId(id);

    if (e.target.closest('[data-port]') || (tool === 'connect' && n.type !== 'frame')) {
      gesture = { kind: 'connect', from: id };
      cv.classList.add('connecting');
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.target.closest('[data-resize]')) {
      gesture = { kind: 'resize', id, sx: pt.x, sy: pt.y, w: n.w, h: n.h, before: snapshot(), moved: false };
      cv.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (isEditable(e.target)) {
      if (!selected.has(id) || selected.size > 1) select(id);
      return;
    }
    if (!selected.has(id)) select(id, e.shiftKey);
    else if (e.shiftKey) select(id, true);
    // Moving a frame also moves what sits inside it.
    const moving = new Set(selected);
    for (const sid of selected) {
      const f = byId(sid);
      if (f && f.type === 'frame') {
        data.nodes.forEach((m) => {
          if (m.id !== f.id && m.x >= f.x && m.y >= f.y && m.x + m.w <= f.x + f.w && m.y + m.h <= f.y + f.h) moving.add(m.id);
        });
      }
    }
    gesture = {
      kind: 'drag',
      sx: pt.x,
      sy: pt.y,
      start: [...moving].map((mid) => ({ id: mid, x: byId(mid).x, y: byId(mid).y })),
      before: snapshot(),
      moved: false,
    };
    nodeEl.classList.add('dragging');
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  cv.addEventListener('pointermove', (e) => {
    if (!gesture) return;
    const pt = toWorld(e.clientX, e.clientY);
    if (gesture.kind === 'pan') {
      view.x = gesture.vx + (e.clientX - gesture.sx);
      view.y = gesture.vy + (e.clientY - gesture.sy);
      applyView();
    } else if (gesture.kind === 'drag') {
      const dx = pt.x - gesture.sx;
      const dy = pt.y - gesture.sy;
      if (!gesture.moved && Math.hypot(dx, dy) < 2) return;
      gesture.moved = true;
      for (const s of gesture.start) {
        const n = byId(s.id);
        n.x = Math.round(s.x + dx);
        n.y = Math.round(s.y + dy);
        const el = nodesEl.querySelector(`[data-id="${s.id}"]`);
        if (el) {
          el.style.left = n.x + 'px';
          el.style.top = n.y + 'px';
        }
      }
      renderEdges();
      positionFmtBar();
    } else if (gesture.kind === 'resize') {
      const n = byId(gesture.id);
      const min = { card: [140, 70], note: [180, 90], sticky: [110, 80], image: [100, 80], checklist: [200, 120], frame: [160, 120], text: [80, 34] }[n.type];
      n.w = Math.max(min[0], Math.round(gesture.w + pt.x - gesture.sx));
      n.h = Math.max(min[1], Math.round(gesture.h + pt.y - gesture.sy));
      gesture.moved = true;
      const el = nodesEl.querySelector(`[data-id="${n.id}"]`);
      el.style.width = n.w + 'px';
      el.style.height = n.h + 'px';
      renderEdges();
      positionFmtBar();
    } else if (gesture.kind === 'connect') {
      const a = byId(gesture.from);
      const p1 = { x: a.x + a.w, y: a.y + a.h / 2 };
      renderEdges(curve(p1, pt, 'x', pt.x >= p1.x ? 1 : -1));
    }
  });

  const endGesture = (e) => {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    cv.classList.remove('panning', 'connecting');
    nodesEl.querySelectorAll('.dragging').forEach((el) => el.classList.remove('dragging'));
    if ((g.kind === 'drag' || g.kind === 'resize') && g.moved) {
      checkpoint(g.before);
      markDirty();
      haptic('select');
    }
    if (g.kind === 'connect') {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const toEl = target && target.closest('.node');
      const to = toEl && toEl.dataset.id;
      if (to && to !== g.from && byId(to).type !== 'frame' && !data.edges.some((x) => (x.from === g.from && x.to === to) || (x.from === to && x.to === g.from))) {
        checkpoint();
        data.edges.push({ id: newId(), from: g.from, to });
        markDirty();
        haptic('impact');
      }
      renderEdges();
    }
  };
  cv.addEventListener('pointerup', endGesture);
  cv.addEventListener('pointercancel', endGesture);

  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(view.zoom * Math.exp(-e.deltaY * 0.0045), e.clientX - r.left, e.clientY - r.top);
      } else {
        view.x -= e.deltaX;
        view.y -= e.deltaY;
        applyView();
      }
    },
    { passive: false }
  );

  cv.addEventListener('dblclick', (e) => {
    if (e.target.closest('.node') || e.target.closest('.pin')) return;
    const pt = toWorld(e.clientX, e.clientY);
    addNode('sticky', { x: pt.x, y: pt.y });
  });

  cv.addEventListener('click', (e) => {
    const pin = e.target.closest('[data-pin]');
    if (pin) opts.onPinClick(+pin.dataset.pin);
  });

  // ---------- Editing inside nodes ----------
  let editBefore = null;
  nodesEl.addEventListener('focusin', (e) => {
    editBefore = snapshot();
    const note = e.target.closest('.node-note');
    if (note) note.classList.add('editing');
  });
  nodesEl.addEventListener('focusout', (e) => {
    const note = e.target.closest('.node-note');
    if (note) note.classList.remove('editing');
    if (editBefore && editBefore !== snapshot()) checkpoint(editBefore);
    editBefore = null;
  });
  nodesEl.addEventListener('input', (e) => {
    const el = e.target.closest('.node');
    if (!el) return;
    const n = byId(el.dataset.id);
    const f = e.target.dataset.field;
    if (f === 'body') n.body = e.target.value;
    else if (f === 'title') n.title = e.target.textContent;
    else if (f === 'html') n.body = e.target.innerHTML;
    else if (e.target.dataset.item !== undefined) n.items[+e.target.dataset.item].text = e.target.value;
    markDirty();
  });
  nodesEl.addEventListener('keydown', (e) => {
    if (e.target.dataset.field === 'title' && e.key === 'Enter' && !e.target.closest('.node-text')) {
      e.preventDefault();
      e.target.blur();
    }
    if (e.target.dataset.item !== undefined && e.key === 'Enter') {
      e.preventDefault();
      const n = byId(e.target.closest('.node').dataset.id);
      n.items.splice(+e.target.dataset.item + 1, 0, { text: '', done: false });
      rerenderNode(n.id);
      markDirty();
      nodesEl.querySelector(`[data-id="${n.id}"] [data-item="${+e.target.dataset.item + 1}"]`)?.focus();
    }
    if (e.key === 'Escape') e.target.blur();
  });
  nodesEl.addEventListener('change', async (e) => {
    const el = e.target.closest('.node');
    if (!el) return;
    const n = byId(el.dataset.id);
    if (e.target.dataset.check !== undefined) {
      checkpoint();
      n.items[+e.target.dataset.check].done = e.target.checked;
      rerenderNode(n.id);
      markDirty();
    }
    if (e.target.matches('[data-upload]')) {
      const file = e.target.files[0];
      if (!file) return;
      try {
        toast('Uploading…');
        const { url } = await api.upload(file);
        checkpoint();
        n.url = url;
        rerenderNode(n.id);
        markDirty();
      } catch (err) {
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
      nodesEl.querySelector(`[data-id="${n.id}"] [data-item="${n.items.length - 1}"]`)?.focus();
    }
    const rm = e.target.closest('[data-remove-item]');
    if (rm) {
      checkpoint();
      n.items.splice(+rm.dataset.removeItem, 1);
      rerenderNode(n.id);
      markDirty();
    }
  });

  // Titles become editable on double-click so the label stays draggable.
  function editTitle(el) {
    el.contentEditable = 'plaintext-only';
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
    el.addEventListener('blur', () => el.removeAttribute('contenteditable'), { once: true });
  }
  nodesEl.addEventListener('dblclick', (e) => {
    const t = e.target.closest('[data-edit-title]');
    if (t) {
      e.stopPropagation();
      editTitle(t);
    }
  });

  // Drop images straight onto the canvas
  cv.addEventListener('dragover', (e) => e.preventDefault());
  cv.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const pt = toWorld(e.clientX, e.clientY);
    for (const [i, f] of files.entries()) {
      try {
        const { url } = await api.upload(f);
        addNode('image', { x: pt.x + i * 30, y: pt.y + i * 30 }, { url, title: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
      } catch (err) {
        handleError(err);
      }
    }
  });

  // ---------- Note format bar ----------
  function updateFmtBar() {
    const only = selected.size === 1 ? byId([...selected][0]) : null;
    if (!only || only.type !== 'note') {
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
        const b = e.target.closest('[data-cmd]');
        if (!b) return;
        const n = byId([...selected][0]);
        const body = nodesEl.querySelector(`[data-id="${n.id}"] .note-body`);
        if (b.dataset.cmd === 'delete') return deleteSelection();
        if (b.dataset.cmd === 'duplicate') return duplicateSelection();
        if (document.activeElement !== body) body.focus();
        document.execCommand(b.dataset.cmd, false, null);
        n.body = body.innerHTML;
        markDirty();
      });
      fmtBar.addEventListener('change', (e) => {
        const n = byId([...selected][0]);
        checkpoint();
        n.size = e.target.value;
        rerenderNode(n.id);
        select(n.id);
        markDirty();
      });
    }
    fmtBar.innerHTML = `
      <select aria-label="Text size">${[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']].map(([k, l]) => `<option value="${k}" ${(only.size || 's') === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <span class="sep"></span>
      <button data-cmd="bold" aria-label="Bold">${icon('bold', 'icon-sm')}</button>
      <button data-cmd="italic" aria-label="Italic">${icon('italic', 'icon-sm')}</button>
      <button data-cmd="insertUnorderedList" aria-label="Bullet list">${icon('listBullet', 'icon-sm')}</button>
      <button data-cmd="insertOrderedList" aria-label="Numbered list">${icon('list', 'icon-sm')}</button>
      <button data-cmd="insertHorizontalRule" aria-label="Divider">${icon('minus', 'icon-sm')}</button>
      <span class="sep"></span>
      <button data-cmd="duplicate" aria-label="Duplicate">${icon('copy', 'icon-sm')}</button>
      <button data-cmd="delete" aria-label="Delete note">${icon('trash', 'icon-sm')}</button>`;
    positionFmtBar();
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

  // ---------- Toolbar & zoom ----------
  stage.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  stage.querySelector('[data-tool-add]').addEventListener('click', (e) =>
    openMenu(
      e.currentTarget,
      ADD_ITEMS.map(([type, label, ic, key]) => ({
        html: `${esc(label)}<span class="kbd" style="margin-left:auto">${key}</span>`,
        icon: ic,
        onClick: () => addNode(type),
      }))
    )
  );
  stage.querySelector('[data-add-direct="frame"]').addEventListener('click', () => addNode('frame'));
  stage.querySelector('[data-undo]').addEventListener('click', undo);
  stage.querySelector('[data-redo]').addEventListener('click', redo);
  stage.querySelector('[data-settings]').addEventListener('click', (e) =>
    openMenu(e.currentTarget, [
      { label: 'Fit to screen', icon: 'maximize', onClick: fit },
      { label: 'Reset zoom to 100%', icon: 'target', onClick: () => zoomAt(1, cv.clientWidth / 2, cv.clientHeight / 2) },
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
  stage.querySelector('[data-zoom="in"]').addEventListener('click', () => zoomAt(view.zoom * 1.2, cv.clientWidth / 2, cv.clientHeight / 2));
  stage.querySelector('[data-zoom="out"]').addEventListener('click', () => zoomAt(view.zoom / 1.2, cv.clientWidth / 2, cv.clientHeight / 2));
  stage.querySelector('[data-zoom="fit"]').addEventListener('click', fit);
  stage.querySelector('[data-zoom="menu"]').addEventListener('click', (e) =>
    openMenu(e.currentTarget, [
      ...[0.5, 0.75, 1, 1.5, 2].map((z) => ({ label: `${z * 100}%`, checked: Math.abs(view.zoom - z) < 0.01, onClick: () => zoomAt(z, cv.clientWidth / 2, cv.clientHeight / 2) })),
      'sep',
      { label: 'Fit to screen', onClick: fit },
    ], { align: 'right' })
  );

  function showShortcuts() {
    const rows = [
      ['V', 'Select'], ['H / hold Space', 'Pan'], ['C', 'Connect'], ['M', 'Comment'],
      ['P / N / S / I / L / F / T', 'Add card, note, sticky, image, checklist, frame, text'],
      ['Double-click', 'Add a sticky'], ['⌘Z / ⇧⌘Z', 'Undo / redo'], ['⌘D', 'Duplicate'],
      ['Delete', 'Remove selection'], ['⌘ + scroll, + / −', 'Zoom'], ['1', 'Fit to screen'], ['0', 'Zoom to 100%'],
    ];
    openModal({
      title: 'Canvas shortcuts',
      confirm: 'Close',
      cancel: '',
      body: rows.map(([k, v]) => `<div class="row between small"><span>${v}</span><span class="kbd">${k}</span></div>`).join(''),
    });
  }

  // ---------- Keyboard ----------
  const typing = () => {
    const a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
  };
  const onKeyDown = (e) => {
    if (document.querySelector('.modal-backdrop')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && !typing()) {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
      return;
    }
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      doSave();
      return;
    }
    if (typing()) return;
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateSelection();
      return;
    }
    if (mod) return;
    if (e.key === ' ' && !spaceDown) {
      spaceDown = true;
      cv.classList.add('tool-hand');
      e.preventDefault();
      return;
    }
    const map = { v: 'select', h: 'hand', c: 'connect', m: 'comment' };
    const add = { p: 'card', n: 'note', s: 'sticky', i: 'image', l: 'checklist', f: 'frame', t: 'text' };
    const k = e.key.toLowerCase();
    if (map[k]) setTool(map[k]);
    else if (add[k]) {
      e.preventDefault();
      addNode(add[k]);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deleteSelection();
    } else if (e.key === 'Escape') {
      select(null);
      setTool('select');
    } else if (e.key === '+' || e.key === '=') zoomAt(view.zoom * 1.2, cv.clientWidth / 2, cv.clientHeight / 2);
    else if (e.key === '-') zoomAt(view.zoom / 1.2, cv.clientWidth / 2, cv.clientHeight / 2);
    else if (e.key === '0') zoomAt(1, cv.clientWidth / 2, cv.clientHeight / 2);
    else if (e.key === '1') fit();
    else if (e.key.startsWith('Arrow') && selected.size) {
      e.preventDefault();
      checkpoint();
      const step = e.shiftKey ? 10 : 1;
      for (const id of selected) {
        const n = byId(id);
        if (e.key === 'ArrowLeft') n.x -= step;
        if (e.key === 'ArrowRight') n.x += step;
        if (e.key === 'ArrowUp') n.y -= step;
        if (e.key === 'ArrowDown') n.y += step;
      }
      render();
      markDirty();
    }
  };
  const onKeyUp = (e) => {
    if (e.key === ' ') {
      spaceDown = false;
      cv.classList.toggle('tool-hand', tool === 'hand');
    }
  };
  const onResize = () => positionFmtBar();
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', onResize);

  // ---------- Boot ----------
  setTool('select');
  render();
  updateUndoButtons();
  if (view && typeof view.zoom === 'number') applyView();
  else {
    view = { x: 0, y: 0, zoom: 1 };
    requestAnimationFrame(fit);
  }

  return {
    destroy() {
      clearTimeout(saveTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
    },
    flush: () => doSave(),
    isDirty: () => dirty,
    setTool,
    centerPoint,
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
      selected = new Set(made.map((m) => m.id));
      render();
      markDirty();
    },
  };
}
