// Animated field cards for the Spring header. Each card is a small looping motion
// graphic for a craft: camera aperture, film strip, drawing pen, equaliser, code, 3D cube.
const cam = `<svg viewBox="0 0 64 64" class="mg-svg" aria-hidden="true">
  <circle cx="32" cy="32" r="22" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="2.5"/>
  <g class="mg-spin" style="transform-origin:32px 32px">
    ${[0, 60, 120, 180, 240, 300].map((a) => `<path d="M32 12 L44 28 L30 30 Z" fill="#fff" fill-opacity=".85" transform="rotate(${a} 32 32)"/>`).join('')}
  </g>
  <circle cx="32" cy="32" r="7" fill="rgba(0,0,0,.35)"/>
</svg><span class="mg-rec"><i></i>REC</span>`;

const film = `<svg viewBox="0 0 96 64" class="mg-svg mg-wide" aria-hidden="true">
  <defs><clipPath id="mg-strip"><rect x="0" y="10" width="96" height="44" rx="4"/></clipPath></defs>
  <g clip-path="url(#mg-strip)"><rect x="0" y="10" width="96" height="44" fill="rgba(0,0,0,.35)"/>
    <g class="mg-scroll">${Array.from({ length: 10 }, (_, i) => `
      <rect x="${i * 24 + 3}" y="13" width="10" height="6" rx="1.5" fill="#fff" fill-opacity=".85"/>
      <rect x="${i * 24 + 3}" y="45" width="10" height="6" rx="1.5" fill="#fff" fill-opacity=".85"/>
      <rect x="${i * 24 + 2}" y="22" width="20" height="20" rx="2" fill="#fff" fill-opacity="${[0.35, 0.6, 0.45][i % 3]}"/>`).join('')}
    </g></g>
</svg>`;

const pen = `<svg viewBox="0 0 96 64" class="mg-svg mg-wide" aria-hidden="true">
  <path class="mg-draw" d="M8 44 C 22 10, 34 58, 48 30 S 72 12, 88 36" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
  <circle class="mg-nib" r="4.5" fill="#fff"><animateMotion dur="3.2s" repeatCount="indefinite" path="M8 44 C 22 10, 34 58, 48 30 S 72 12, 88 36"/></circle>
</svg>`;

const eq = `<div class="mg-eq" aria-hidden="true">${[0.2, 0.55, 0.1, 0.8, 0.35, 0.65].map((d) => `<i style="animation-delay:-${d}s"></i>`).join('')}</div>`;

const code = `<div class="mg-code" aria-hidden="true"><b>&lt;/&gt;</b>
  <span style="--w:78%"></span><span style="--w:52%;animation-delay:.5s"></span><span style="--w:66%;animation-delay:1s"></span><em></em></div>`;

const cube = `<div class="mg-cube-wrap" aria-hidden="true"><div class="mg-cube">${['f', 'b', 'l', 'r', 't', 'u'].map((s) => `<i class="${s}"></i>`).join('')}</div></div>`;

const CARDS = [
  { art: cam, g: 'rose', pos: 'left:4%;top:12%', r: -10, d: 0, label: 'Cinematography' },
  { art: film, g: 'teal', pos: 'left:17%;top:4%', r: 7, d: -2, label: 'Editing' },
  { art: pen, g: 'plum', pos: 'left:8%;top:54%', r: -4, d: -4, label: 'Illustration' },
  { art: eq, g: 'sunset', pos: 'right:5%;top:8%', r: 9, d: -1, label: 'Music' },
  { art: code, g: 'indigo', pos: 'right:16%;top:46%', r: -7, d: -3, label: 'Development' },
  { art: cube, g: 'ember', pos: 'right:3%;top:58%', r: 5, d: -5, label: '3D' },
];

export function motionCards() {
  return CARDS.map(
    (c) => `<span class="mg-card g-${c.g}" style="${c.pos};--r:${c.r}deg;animation-delay:${c.d}s" title="${c.label}">
      <span class="mg-art">${c.art}</span><span class="mg-label">${c.label}</span></span>`
  ).join('');
}
