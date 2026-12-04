// Read-only thumbnail of a dossier canvas: the real nodes, colours, text and
// connectors, scaled to fit. Uses theme variables so it follows light/dark.
const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STICKY = '#fde68a';

// Rough text wrap for SVG (no native wrapping): ~0.55em per character.
function wrap(text, width, size, maxLines) {
  const per = Math.max(4, Math.floor(width / (size * 0.55)));
  const words = String(text || '').split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > per) {
      if (line) lines.push(line);
      line = w.slice(0, per);
      if (lines.length >= maxLines) break;
    } else line = (line + ' ' + w).trim();
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '…');
  return lines;
}

function textBlock(x, y, w, h, text, { size = 13, color = 'var(--text-2)', weight = 400, lh = 1.4 } = {}) {
  const max = Math.max(1, Math.floor(h / (size * lh)));
  return wrap(text, w, size, max)
    .map((l, i) => `<text x="${x}" y="${y + size + i * size * lh}" font-size="${size}" font-weight="${weight}" style="fill:${color}">${esc(l)}</text>`)
    .join('');
}

function node(n, clip) {
  const { x, y, w, h } = n;
  const wrapClip = (inner) => `<clipPath id="${clip}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/></clipPath><g clip-path="url(#${clip})">${inner}</g>`;
  switch (n.type) {
    case 'frame':
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" style="fill:var(--pv-frame);stroke:var(--border)" stroke-width="1.5"/>
        <text x="${x + 4}" y="${y - 8}" font-size="13" font-weight="600" style="fill:var(--text-muted)">${esc(n.title || 'Frame')}</text>`;
    case 'card':
      return `<text x="${x + 2}" y="${y + 14}" font-size="13" font-weight="600" style="fill:var(--text)">${esc(n.title || '')}</text>
        <rect x="${x}" y="${y + 24}" width="${w}" height="${Math.max(20, h - 24)}" rx="12" style="fill:var(--surface);stroke:var(--border)" stroke-width="1" vector-effect="non-scaling-stroke"/>
        ${textBlock(x + 12, y + 32, w - 24, h - 44, n.text, { color: n.faint ? 'var(--text-faint)' : 'var(--text-2)' })}`;
    case 'note':
      return wrapClip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" style="fill:var(--surface);stroke:var(--border)" stroke-width="1" vector-effect="non-scaling-stroke"/>
        ${textBlock(x + 14, y + 14, w - 28, h - 40, n.text, { color: n.faint ? 'var(--text-faint)' : 'var(--text-2)' })}`);
    case 'sticky':
      return wrapClip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${esc(n.color || STICKY)}"/>
        ${textBlock(x + 12, y + 18, w - 24, h - 26, n.text, { size: 14, color: n.faint ? 'rgba(59,50,32,.45)' : '#3b3220' })}`);
    case 'image':
      return `${n.title ? `<text x="${x + 2}" y="${y + 12}" font-size="12" style="fill:var(--text-muted)">${esc(n.title)}</text>` : ''}
        ${
          n.url
            ? `<clipPath id="${clip}"><rect x="${x}" y="${y + 20}" width="${w}" height="${h - 20}" rx="12"/></clipPath><image href="${esc(n.url)}" x="${x}" y="${y + 20}" width="${w}" height="${h - 20}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clip})"/>`
            : `<rect x="${x}" y="${y + 20}" width="${w}" height="${h - 20}" rx="12" style="fill:var(--surface);stroke:var(--border-strong)" stroke-width="1.5" stroke-dasharray="6 5"/>`
        }`;
    case 'checklist': {
      const items = n.items || [];
      const rows = items
        .slice(0, Math.max(0, Math.floor((h - 50) / 26)))
        .map(
          (it, k) => `<rect x="${x + 14}" y="${y + 46 + k * 26}" width="14" height="14" rx="4" style="fill:${it.d ? 'var(--pink)' : 'none'};stroke:${it.d ? 'var(--pink)' : 'var(--border-strong)'}" stroke-width="1.5"/>
            <text x="${x + 36}" y="${y + 58 + k * 26}" font-size="13" style="fill:${it.d ? 'var(--text-faint)' : 'var(--text-2)'}">${esc(it.t || 'List item')}</text>`
        )
        .join('');
      return wrapClip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" style="fill:var(--surface);stroke:var(--border)" stroke-width="1" vector-effect="non-scaling-stroke"/>
        <text x="${x + 14}" y="${y + 26}" font-size="14" font-weight="600" style="fill:var(--text)">${esc(n.title || 'Checklist')}</text>${rows}`);
    }
    case 'link':
      return wrapClip(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" style="fill:var(--surface);stroke:var(--border)" stroke-width="1" vector-effect="non-scaling-stroke"/>
        <rect x="${x + 14}" y="${y + 16}" width="30" height="30" rx="8" style="fill:var(--pink-soft)"/>
        <path d="M${x + 25} ${y + 33}l8-8m-6-1h6v6" style="stroke:var(--pink)" stroke-width="2" fill="none" stroke-linecap="round"/>
        <text x="${x + 54}" y="${y + 28}" font-size="14" font-weight="600" style="fill:var(--text)">${esc(n.title || (n.host ? n.host : 'Deliverable link'))}</text>
        <text x="${x + 54}" y="${y + 46}" font-size="12" style="fill:var(--text-muted)">${esc(n.host || 'Add a link to the deliverable')}</text>`);
    case 'text':
      return `<text x="${x}" y="${y + h * 0.7}" font-size="${Math.min(34, Math.max(16, h * 0.6))}" font-weight="700" style="fill:var(--text)">${esc(n.title || '')}</text>`;
    default:
      return '';
  }
}

// Same anchor/curve maths as the live canvas so connectors match.
function edge(a, b) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = bc.x - ac.x;
  const dy = bc.y - ac.y;
  let p1, p2, d;
  if (Math.abs(dx) >= Math.abs(dy) * 0.8) {
    const s = Math.sign(dx) || 1;
    p1 = { x: s > 0 ? a.x + a.w : a.x, y: ac.y };
    p2 = { x: s > 0 ? b.x : b.x + b.w, y: bc.y };
    const k = Math.max(30, Math.abs(p2.x - p1.x) / 2);
    d = `M${p1.x},${p1.y} C${p1.x + k * s},${p1.y} ${p2.x - k * s},${p2.y} ${p2.x},${p2.y}`;
  } else {
    const s = Math.sign(dy) || 1;
    p1 = { x: ac.x, y: s > 0 ? a.y + a.h : a.y };
    p2 = { x: bc.x, y: s > 0 ? b.y : b.y + b.h };
    const k = Math.max(30, Math.abs(p2.y - p1.y) / 2);
    d = `M${p1.x},${p1.y} C${p1.x},${p1.y + k * s} ${p2.x},${p2.y - k * s} ${p2.x},${p2.y}`;
  }
  return `<path d="${d}" fill="none" stroke="#d7a1f3" stroke-width="1.1" vector-effect="non-scaling-stroke"/><circle cx="${p1.x}" cy="${p1.y}" r="4" style="fill:var(--surface)" stroke="#d7a1f3" stroke-width="1" vector-effect="non-scaling-stroke"/><circle cx="${p2.x}" cy="${p2.y}" r="4" style="fill:var(--surface)" stroke="#d7a1f3" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
}

export function dossierPreviewSvg(preview) {
  const nodes = (preview && preview.nodes) || [];
  if (!nodes.length) return '<span class="pv-empty">Empty canvas</span>';
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y - (n.type === 'frame' ? 24 : 0));
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  const pad = Math.max(24, Math.max(maxX - minX, maxY - minY) * 0.04);
  const vx = minX - pad, vy = minY - pad, vw = maxX - minX + pad * 2, vh = maxY - minY + pad * 2;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ordered = [...nodes.filter((n) => n.type === 'frame'), ...nodes.filter((n) => n.type !== 'frame')];
  const uid = 'pv' + Math.random().toString(36).slice(2, 8);
  const edges = (preview.edges || []).map(([f, t]) => (byId.has(f) && byId.has(t) ? edge(byId.get(f), byId.get(t)) : '')).join('');
  return `<svg class="pv" viewBox="${vx} ${vy} ${vw} ${vh}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" font-family="Inter, system-ui, sans-serif">
    ${ordered.map((n, i) => (n.type === 'frame' ? node(n, `${uid}-${i}`) : '')).join('')}${edges}${ordered.map((n, i) => (n.type !== 'frame' ? node(n, `${uid}-${i}`) : '')).join('')}</svg>`;
}

// Turn raw canvas data (as saved) into the compact preview shape. Empty boxes
// show their placeholder text faintly, so templates read as what they are.
const strip = (v) => String(v || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
function host(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
export function toPreview(raw) {
  const nodes = ((raw && raw.nodes) || []).map((n) => {
    const body = strip(n.body);
    return {
      id: n.id,
      type: n.type,
      x: n.x,
      y: n.y,
      w: n.w,
      h: n.h,
      color: n.color,
      title: n.title,
      text: body || strip(n.placeholder),
      faint: !body,
      url: n.type === 'image' ? n.url : undefined,
      host: n.type === 'link' && n.url ? host(n.url) : undefined,
      items: n.type === 'checklist' ? (n.items || []).map((i) => ({ t: i.text, d: !!i.done })) : undefined,
    };
  });
  return { nodes, edges: ((raw && raw.edges) || []).map((e) => [e.from, e.to]) };
}
