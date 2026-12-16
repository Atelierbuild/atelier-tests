// The living logo: Atelier's three bars keep turning into a different art style.
//
//   Spring → Cyber sigilism → Fauvism → Renaissance → Pointillism → Impressionism
//
// The mark itself becomes each style: blossom, liquid chrome with thorns, Matisse cut paper,
// engraved gold, a halftone of colour dots, Van Gogh swirls (tools/logo-art/marks.py draws them).
// Each bar changes on its own, big to small, so the new style ripples across the mark.
// People who ask for less motion see one style, still.
//
//   import { livingLogo } from './logo-art.js';
//   el.innerHTML = livingLogo({ size: 160 });

const ART = [
  ['spring', 'Spring'],
  ['cyber', 'Cyber sigilism'],
  ['fauvism', 'Fauvism'],
  ['renaissance', 'Renaissance'],
  ['pointillism', 'Pointillism'],
  ['impressionism', 'Impressionism'],
];
export const STYLES = ART.map((a) => a[1]);
export const HOLD = 3.4; // seconds each style is on show
const STAGGER = 0.16; // seconds between bars as a style ripples in
const FADE = 0.55; // seconds for one bar to change

const url = (name, bar, small) => new URL(`../assets/logo-art/${name}-${bar}${small ? '-s' : ''}.webp`, import.meta.url).href;
const f2 = (n) => Math.round(n * 100) / 100;

let counter = 0;
/**
 * @param {object} [o]
 * @param {number} [o.size=120]  width in px (height follows the mark's shape)
 * @param {string} [o.label]     accessible name; leave empty when it sits next to the word "Atelier"
 * @param {number} [o.start=0]   which style to start on
 * @param {number} [o.skip=0]    seconds to start into it (e.g. so a short loading screen still shows a change)
 */
export function livingLogo({ size = 120, label = 'Atelier', start = 0, skip = 0 } = {}) {
  const p = `ll${++counter}-`;
  const n = ART.length;
  const cycle = n * HOLD;
  const small = size <= 160;
  const pct = (s) => f2((s / cycle) * 100);
  // A bar grows in from slightly small while the old style swells a touch and melts away, so the
  // two cross over (the styles have different outlines, so one can't simply cover the other).
  const show = `@keyframes ${p}show{0%{opacity:0;transform:scale(.9)}${pct(FADE)}%{opacity:1;transform:scale(1.02)}${pct(FADE + 0.25)}%{transform:scale(1)}${pct(HOLD)}%{opacity:1;transform:scale(1)}${pct(HOLD + FADE)}%{opacity:0;transform:scale(1.06)}100%{opacity:0;transform:scale(1.06)}}`;
  const css = `
.${p}root{display:inline-block;line-height:0}
.${p}b{opacity:0;transform-box:fill-box;transform-origin:50% 50%;animation:${p}show ${cycle}s cubic-bezier(.3,.7,.3,1) infinite both}
${show}
.${p}still{display:none}
@media (prefers-reduced-motion: reduce){.${p}art{display:none}.${p}still{display:inline}}`;
  const img = (k, bar, cls = '', style = '') =>
    `<image${cls ? ` class="${cls}"` : ''}${style ? ` style="${style}"` : ''} href="${url(ART[k][0], bar, small)}" x="-40" y="-40" width="406" height="387"/>`;
  let layers = '';
  for (let bar = 0; bar < 3; bar++) {
    for (let k = 0; k < n; k++) {
      const order = (k - start + n) % n;
      const delay = f2(order * HOLD + bar * STAGGER - FADE - skip);
      layers += img(k, bar, `${p}b`, `animation-delay:${delay}s`);
    }
  }
  const h = Math.round((size * 307) / 326);
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  const still = [0, 1, 2].map((bar) => img(start % n, bar)).join('');
  return `<span class="${p}root" ${a11y}><style>${css}</style>` +
    `<svg class="${p}art" width="${size}" height="${h}" viewBox="0 0 326 307" overflow="visible">${layers}</svg>` +
    `<svg class="${p}still" width="${size}" height="${h}" viewBox="0 0 326 307" overflow="visible">${still}</svg>` +
    `</span>`;
}

/**
 * The mark in one style, still: a drop-in for the plain logo (same box, same class), e.g. the
 * Spring mark on Spring pages and the Cyber sigilism one on Storm.
 * @param {'spring'|'cyber'|'fauvism'|'renaissance'|'pointillism'|'impressionism'} style
 */
export function styledMark(style, cls = 'logo-mark') {
  const src = new URL(`../assets/logo-art/${style}-s.webp`, import.meta.url).href;
  return `<svg class="${cls}" viewBox="0 0 326 307" overflow="visible" aria-hidden="true"><image href="${src}" x="-40" y="-40" width="406" height="387"/></svg>`;
}

/** Fetch the styles ahead of time so the first change doesn't show an empty bar. */
export function preloadLogoArt(small = false) {
  const all = [];
  for (const [name] of ART) for (let bar = 0; bar < 3; bar++) all.push(url(name, bar, small));
  return Promise.all(all.map((src) => new Promise((done) => {
    const i = new Image();
    i.onload = i.onerror = done;
    i.src = src;
  })));
}
