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

// One small clock moves every living logo on the page. Between changes nothing is animating at all,
// so the page costs nothing; each change is a short fade the graphics chip runs on its own. The
// clock rests while the window is in the background.
const CSS = `
.living-logo{display:inline-block;position:relative;aspect-ratio:326/307;line-height:0;vertical-align:middle}
.living-logo img{position:absolute;left:-12.27%;top:-13.03%;width:124.54%;height:126.06%;max-width:none;pointer-events:none;user-select:none;opacity:0;transform:scale(.9);transition:opacity ${FADE}s ease,transform ${FADE + 0.15}s cubic-bezier(.3,.7,.3,1)}
.living-logo img.on{opacity:1;transform:scale(1)}
.living-logo img.gone{opacity:0;transform:scale(1.06)}
.living-logo.fresh img{transition:none}
@media (prefers-reduced-motion: reduce){.living-logo img{transition:none}}`;
let clock = null;
function step(root) {
  const n = Number(root.dataset.n);
  const next = (Number(root.dataset.i) + 1) % n;
  root.dataset.i = next;
  if (root.dataset.keep) {
    try {
      sessionStorage.setItem('logo-' + root.dataset.keep, JSON.stringify({ i: next, at: Date.now() }));
    } catch {}
  }
  root.querySelectorAll('img').forEach((im) => {
    const k = Number(im.dataset.k);
    if (k === next) {
      im.classList.remove('gone');
      im.classList.add('on');
    } else if (im.classList.contains('on')) {
      im.classList.remove('on');
      im.classList.add('gone');
    } else im.classList.remove('gone');
  });
}
function tick() {
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
  const now = performance.now();
  document.querySelectorAll('.living-logo').forEach((root) => {
    root.classList.remove('fresh');
    const hold = Number(root.dataset.hold || HOLD);
    const due = Number(root.dataset.due || 0);
    if (!due) root.dataset.due = now + (hold - Number(root.dataset.skip || 0)) * 1000;
    else if (now >= due) {
      step(root);
      root.dataset.due = now + hold * 1000;
    }
  });
}
function startClock() {
  if (clock || typeof document === 'undefined') return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!document.getElementById('living-logo-css')) {
    const st = document.createElement('style');
    st.id = 'living-logo-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  clock = setInterval(tick, 250);
}

/**
 * @param {object} [o]
 * @param {number} [o.size]      width in px (height follows the mark's shape); leave out to size it with CSS
 * @param {string} [o.label]     accessible name; leave empty when it sits next to the word "Atelier"
 * @param {number} [o.start=0]   which style to start on
 * @param {number} [o.skip=0]    seconds into the first style (e.g. so a short loading screen still shows a change)
 * @param {string} [o.cls]       extra class for the box (e.g. "logo-mark" to take the plain logo's place)
 * @param {number} [o.hold]      seconds each style stays (default HOLD)
 * @param {string[]} [o.only]   just these styles, e.g. ['spring', 'pointillism', 'impressionism']
 * @param {string} [o.keep]      remember the style under this name for the visit, so the logo carries
 *                               on from page to page instead of starting over (e.g. the sidebar's)
 */
export function livingLogo({ size, label = 'Atelier', start = 0, skip = 0, cls = '', hold = HOLD, keep = '', only = null } = {}) {
  if (typeof document !== 'undefined' && !document.getElementById('living-logo-css')) {
    const st = document.createElement('style');
    st.id = 'living-logo-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  startClock();
  const set = only ? ART.filter(([name]) => only.includes(name)) : ART;
  const n = set.length;
  const small = !size || size <= 160;
  let first = ((start % n) + n) % n;
  if (keep) {
    try {
      const saved = JSON.parse(sessionStorage.getItem('logo-' + keep) || 'null');
      if (saved) {
        first = saved.i % n;
        skip = Math.min(hold - 0.5, (Date.now() - saved.at) / 1000); // pick up where the last page left off
      }
    } catch {}
  }
  let imgs = '';
  for (let bar = 0; bar < 3; bar++) {
    for (let k = 0; k < n; k++) {
      // each bar changes a beat after the one before, so a new style ripples across the mark
      imgs += `<img data-k="${k}"${k === first ? ' class="on"' : ''} style="transition-delay:${f2(bar * STAGGER)}s" src="${url(set[k][0], bar, small)}" alt="" decoding="async" draggable="false">`;
    }
  }
  const box = size ? ` style="width:${size}px;height:${Math.round((size * 307) / 326)}px"` : '';
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<span class="living-logo fresh${cls ? ' ' + cls : ''}" data-i="${first}" data-n="${n}" data-skip="${skip}" data-hold="${hold}"${keep ? ` data-keep="${keep}"` : ''}${box} ${a11y}>${imgs}</span>`;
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
