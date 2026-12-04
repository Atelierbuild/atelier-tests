// Free-floating animated icons for the Spring header, one per craft: a camera aperture,
// a film strip, a drawing pen, an equaliser, typing code and a turning 3D cube.
// They draw in currentColor, so each one takes its own colour from the CSS.
const C = 'currentColor';

const cam = `<svg viewBox="0 0 64 64" class="mg-svg" aria-hidden="true">
  <circle cx="32" cy="32" r="26" fill="none" stroke="${C}" stroke-width="3"/>
  <g class="mg-spin" style="transform-origin:32px 32px">
    ${[0, 60, 120, 180, 240, 300].map((a) => `<path d="M32 10 L46 28 L30 30 Z" fill="${C}" fill-opacity=".8" transform="rotate(${a} 32 32)"/>`).join('')}
  </g>
  <circle cx="32" cy="32" r="7" fill="${C}" fill-opacity=".25"/>
</svg><span class="mg-rec"><i></i>REC</span>`;

const film = `<svg viewBox="0 0 96 64" class="mg-svg mg-wide" aria-hidden="true">
  <defs><clipPath id="mg-strip"><rect x="0" y="10" width="96" height="44" rx="6"/></clipPath></defs>
  <g clip-path="url(#mg-strip)"><rect x="0" y="10" width="96" height="44" fill="${C}" fill-opacity=".14"/>
    <g class="mg-scroll">${Array.from({ length: 10 }, (_, i) => `
      <rect x="${i * 24 + 3}" y="13" width="10" height="6" rx="1.5" fill="${C}"/>
      <rect x="${i * 24 + 3}" y="45" width="10" height="6" rx="1.5" fill="${C}"/>
      <rect x="${i * 24 + 2}" y="22" width="20" height="20" rx="3" fill="${C}" fill-opacity="${[0.35, 0.7, 0.5][i % 3]}"/>`).join('')}
    </g></g>
  <rect x="1" y="11" width="94" height="42" rx="6" fill="none" stroke="${C}" stroke-width="2"/>
</svg>`;

const pen = `<svg viewBox="0 0 96 64" class="mg-svg mg-wide" aria-hidden="true">
  <path class="mg-draw" d="M8 44 C 22 10, 34 58, 48 30 S 72 12, 88 36" fill="none" stroke="${C}" stroke-width="4" stroke-linecap="round"/>
  <g><path d="M-5 -14 L5 -14 L2 2 L0 7 L-2 2 Z" fill="${C}"/>
    <animateMotion dur="3.2s" repeatCount="indefinite" path="M8 44 C 22 10, 34 58, 48 30 S 72 12, 88 36"/></g>
</svg>`;

const eq = `<div class="mg-eq" aria-hidden="true">${[0.2, 0.55, 0.1, 0.8, 0.35, 0.65, 0.45].map((d) => `<i style="animation-delay:-${d}s"></i>`).join('')}</div>`;

const code = `<div class="mg-code" aria-hidden="true"><b>&lt;/&gt;</b>
  <span style="--w:80%"></span><span style="--w:54%;animation-delay:.5s"></span><span style="--w:68%;animation-delay:1s"></span><em></em></div>`;

const cube = `<div class="mg-cube-wrap" aria-hidden="true"><div class="mg-cube">${['f', 'b', 'l', 'r', 't', 'u'].map((s) => `<i class="${s}"></i>`).join('')}</div></div>`;

const ICONS = [
  { art: cam, c: '#f472b6', pos: 'left:6%;top:16%', r: -8, d: 0, label: 'Cinematography' },
  { art: film, c: '#2dd4bf', pos: 'left:19%;top:8%', r: 6, d: -2, label: 'Editing' },
  { art: pen, c: '#a78bfa', pos: 'left:10%;top:58%', r: -3, d: -4, label: 'Illustration' },
  { art: eq, c: '#fb923c', pos: 'right:7%;top:12%', r: 6, d: -1, label: 'Music' },
  { art: code, c: '#818cf8', pos: 'right:19%;top:50%', r: -5, d: -3, label: 'Development' },
  { art: cube, c: '#fbbf24', pos: 'right:6%;top:58%', r: 4, d: -5, label: '3D' },
];

export function motionCards() {
  return ICONS.map(
    (c) => `<span class="mg-float" style="${c.pos};--r:${c.r}deg;--c:${c.c};animation-delay:${c.d}s" title="${c.label}">
      <span class="mg-art">${c.art}</span><span class="mg-label">${c.label}</span></span>`
  ).join('');
}
