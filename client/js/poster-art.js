// Generative poster artwork for feature cards (used until a project has a real cover image).
// Each category gets its own composition; the project's palette and id vary the details.

const PALETTES = {
  indigo: ['#141938', '#3b41a3', '#f3b4d3', '#0a0d22', '#ffd9a8'],
  sunset: ['#3a1106', '#e2592a', '#ffd27a', '#1a0904', '#fff0c2'],
  teal: ['#0a272b', '#2d8888', '#c4f0e2', '#051416', '#fff4d1'],
  plum: ['#1c0f28', '#6a3e8e', '#f1b4d8', '#0e0716', '#ffe1f0'],
  rose: ['#38111f', '#c2566f', '#ffcfc0', '#1b070f', '#fff1e6'],
  ember: ['#130905', '#7a3a16', '#ffb36b', '#070302', '#ffe3c2'],
  forest: ['#0a1611', '#2d5944', '#d6f0c2', '#040a07', '#fff6d6'],
};

function rng(seed) {
  let s = (seed * 2654435761) % 4294967296;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function film(p, r, id) {
  const sunX = 62 + r() * 24;
  const sunY = 30 + r() * 12;
  const ridge = (base, amp, color, n = 7) => {
    let d = `M0,${base}`;
    for (let i = 1; i <= n; i++) d += ` L${(i / n) * 160},${base - r() * amp}`;
    return `<path d="${d} L160,90 L0,90 Z" fill="${color}"/>`;
  };
  let city = '';
  for (let x = 0; x < 160; x += 6 + r() * 8) {
    const h = 8 + r() * 26;
    city += `<rect x="${x.toFixed(1)}" y="${(90 - h).toFixed(1)}" width="${(4 + r() * 6).toFixed(1)}" height="${h.toFixed(1)}" fill="${p[3]}"/>`;
    if (r() > 0.6) city += `<rect x="${(x + 1.5).toFixed(1)}" y="${(92 - h + r() * 6).toFixed(1)}" width="1" height="1" fill="${p[4]}" opacity=".8"/>`;
  }
  return `
    <linearGradient id="sky${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient>
    <radialGradient id="glow${id}"><stop offset="0" stop-color="${p[4]}"/><stop offset=".35" stop-color="${p[2]}" stop-opacity=".9"/><stop offset="1" stop-color="${p[2]}" stop-opacity="0"/></radialGradient>
    <rect width="160" height="90" fill="url(#sky${id})"/>
    <circle cx="${sunX}" cy="${sunY}" r="34" fill="url(#glow${id})"/>
    <circle cx="${sunX}" cy="${sunY}" r="9" fill="${p[4]}"/>
    ${ridge(70, 14, p[1] + 'aa')}${ridge(78, 10, p[0])}
    ${city}
    <path d="M${40 + r() * 30},90 L${120 + r() * 40},0" stroke="#ff4fa0" stroke-width=".7" opacity=".9"/>
    <path d="M${70 + r() * 30},90 L160,${10 + r() * 30}" stroke="#ff4fa0" stroke-width=".5" opacity=".6"/>`;
}

function art(p, r, id) {
  let shapes = '';
  for (let i = 0; i < 5; i++) {
    const c = [p[1], p[2], p[4], p[0]][i % 4];
    shapes += `<circle cx="${(r() * 160).toFixed(1)}" cy="${(r() * 90).toFixed(1)}" r="${(14 + r() * 34).toFixed(1)}" fill="${c}" opacity="${(0.55 + r() * 0.4).toFixed(2)}"/>`;
  }
  const ax = 90 + r() * 40;
  return `
    <linearGradient id="bg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p[1]}"/><stop offset="1" stop-color="${p[0]}"/></linearGradient>
    <rect width="160" height="90" fill="url(#bg${id})"/>
    <g style="mix-blend-mode:screen">${shapes}</g>
    <path d="M${ax - 40},90 A40,40 0 0 1 ${ax + 40},90" fill="none" stroke="${p[4]}" stroke-width="1.2"/>
    <rect x="${20 + r() * 30}" y="${18 + r() * 20}" width="26" height="26" fill="none" stroke="${p[4]}" stroke-width=".8" transform="rotate(${(r() * 40 - 20).toFixed(0)} 60 40)"/>`;
}

function tech(p, r, id) {
  let grid = '';
  for (let i = -8; i <= 8; i++) grid += `<line x1="${80 + i * 4}" y1="52" x2="${80 + i * 22}" y2="90" stroke="${p[2]}" stroke-width=".25" opacity=".55"/>`;
  for (let j = 0; j < 7; j++) {
    const y = 52 + Math.pow(j / 6, 1.8) * 38;
    grid += `<line x1="0" y1="${y.toFixed(1)}" x2="160" y2="${y.toFixed(1)}" stroke="${p[2]}" stroke-width=".25" opacity=".55"/>`;
  }
  const nodes = Array.from({ length: 7 }, () => [20 + r() * 120, 8 + r() * 38]);
  const links = nodes.slice(1).map(([x, y], i) => `<line x1="${nodes[i][0].toFixed(1)}" y1="${nodes[i][1].toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${p[4]}" stroke-width=".3" opacity=".6"/>`).join('');
  const dots = nodes.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.3" fill="${p[4]}"/>`).join('');
  return `
    <linearGradient id="bg${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[3]}"/><stop offset=".6" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient>
    <radialGradient id="orb${id}"><stop offset="0" stop-color="${p[4]}"/><stop offset=".4" stop-color="${p[2]}" stop-opacity=".7"/><stop offset="1" stop-color="${p[2]}" stop-opacity="0"/></radialGradient>
    <rect width="160" height="90" fill="url(#bg${id})"/>
    <circle cx="${110 + r() * 30}" cy="40" r="30" fill="url(#orb${id})"/>
    ${grid}${links}${dots}`;
}

export function posterSvg(seed, gradient = 'indigo', kind = 'Film') {
  const p = PALETTES[gradient] || PALETTES.indigo;
  const r = rng(seed + 7);
  const id = `p${seed}${Math.floor(r() * 1e6)}`;
  const body = kind === 'Technology' ? tech(p, r, id) : kind === 'Film' ? film(p, r, id) : art(p, r, id);
  return `<svg class="poster" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><filter id="grain${id}"><feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .16 0"/></filter></defs>
    ${body}
    <rect width="160" height="90" filter="url(#grain${id})"/>
  </svg>`;
}
