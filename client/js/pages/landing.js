import { livingLogo } from '../logo-art.js';
// Landing page: nav, hero rotator, product tour, roles marquee and live works from the gallery.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

$('#lp-year').textContent = new Date().getFullYear();

// Signed-in visitors get a way straight back into the app
fetch('/api/auth/me')
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (d && d.user) $('#lp-auth').innerHTML = '<a class="lp-btn lp-btn-light" href="/">Open Atelier →</a>';
  })
  .catch(() => {});

// Nav turns solid once the hero scrolls away
const nav = $('#lp-nav');
const onScroll = () => nav.classList.toggle('solid', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---- Hero: cycle through what crews build; the lava takes each project's colours ----
const hero = $('#lp-hero');
const items = $$('#lp-rotator li');
let cur = 0;
let heroTimer = null;
function pick(i) {
  items[cur].classList.remove('on');
  hero.classList.replace('g-' + items[cur].dataset.g, 'g-' + items[i].dataset.g);
  cur = i;
  items[cur].classList.add('on');
}
function heroAuto() {
  clearInterval(heroTimer);
  if (!calm) heroTimer = setInterval(() => pick((cur + 1) % items.length), 2800);
}
items.forEach((li, i) =>
  li.addEventListener('click', () => {
    pick(i);
    heroAuto();
  })
);
heroAuto();

// ---- Roles marquee (the list is doubled so the loop is seamless) ----
const ROLES = [
  'Director', 'Screenwriter', 'Cinematographer', 'Editor', 'Producer', 'Composer', 'Sound designer',
  'Illustrator', 'Animator', '3D artist', 'Colourist', 'Fashion designer', 'Stylist', 'Photographer',
  'Game developer', 'Front-end developer', 'UX designer', 'Copywriter', 'Actor', 'Vocalist',
  'Music producer', 'Set designer', 'Creative director', 'VFX artist',
];
const chips = ROLES.map((r) => `<span>${r}</span>`).join('');
$('#lp-marquee').innerHTML = chips + chips.replace(/<span>/g, '<span aria-hidden="true">');

// ---- Product tour: steps advance on their own until someone picks one ----
const STEP_MS = 6000;
const steps = $$('#lp-steps li');
const shot = $('#lp-shot');
const ALT = {
  roles: "A project's public page on Atelier, listing its open roles",
  explore: 'Explore: open projects and the roles they need, by field and level',
  timeline: "A project's timeline, with tasks grouped into phases",
  approvals: 'Approvals: deliverables waiting for review, with approve and request-changes buttons',
  messages: 'Messages: team chats and direct messages',
};
// warm the cache so switching is instant
Object.keys(ALT).forEach((k) => (new Image().src = `/assets/landing/${k}.webp`));
let step = 0;
let stepTimer = null;
let auto = !calm;
function showStep(i) {
  steps[step].classList.remove('on', 'run');
  step = i;
  const li = steps[step];
  li.classList.add('on');
  if (auto) {
    void li.offsetWidth; // restart the progress bar
    li.classList.add('run');
  }
  const k = li.dataset.shot;
  shot.classList.add('fade');
  setTimeout(() => {
    shot.src = `/assets/landing/${k}.webp`;
    shot.alt = ALT[k];
    shot.classList.remove('fade');
  }, 180);
}
const tour = $('.lp-tour');
document.documentElement.style.setProperty('--step', STEP_MS / 1000 + 's');
function startTour() {
  clearInterval(stepTimer);
  if (!auto) return;
  steps[step].classList.add('run');
  stepTimer = setInterval(() => showStep((step + 1) % steps.length), STEP_MS);
}
steps.forEach((li, i) =>
  $('button', li).addEventListener('click', () => {
    auto = false;
    clearInterval(stepTimer);
    showStep(i);
  })
);
// only run while the tour is on screen
new IntersectionObserver(([e]) => (e.isIntersecting ? startTour() : clearInterval(stepTimer)), { threshold: 0.3 }).observe(tour);

// Storm card animates its answer when it scrolls in
const storm = $('.lp-storm');
new IntersectionObserver(([e], o) => {
  if (e.isIntersecting) {
    storm.classList.add('go');
    o.disconnect();
  }
}, { threshold: 0.5 }).observe(storm);

// ---- Made on Atelier: live public works, most viewed first ----
const GRADS = ['indigo', 'sunset', 'teal', 'plum', 'rose', 'ember', 'forest', 'aurora', 'crimson', 'lagoon'];
fetch('/api/works?sort=popular')
  .then((r) => (r.ok ? r.json() : { works: [] }))
  .then(({ works = [] }) => {
    const list = works.slice(0, 12);
    if (list.length < 3) return;
    $('#lp-rail').innerHTML = list
      .map((w) => {
        const g = GRADS.includes(w.gradient) ? w.gradient : 'plum';
        const cover = w.cover_url
          ? `<div class="lp-work-cover" style="background-image:url('${encodeURI(w.cover_url)}')">`
          : `<div class="lp-work-cover g-${g}">`;
        const by = w.owner ? w.owner.name : '';
        return `<a class="lp-work" href="/work.html?id=${w.id}">${cover}<span class="k">${esc(w.kind)}</span></div>
          <h3>${esc(w.title)}</h3><p>${esc(by)}${w.role ? ' · ' + esc(w.role) : ''}</p></a>`;
      })
      .join('');
    $('#lp-made').hidden = false;
  })
  .catch(() => {});
$$('[data-rail]').forEach((b) =>
  b.addEventListener('click', () => $('#lp-rail').scrollBy({ left: Number(b.dataset.rail) * 640, behavior: 'smooth' }))
);

// ---- Hero: the living logo, turning through its softer styles ----
const mark = document.getElementById('lp-mark');
if (mark) mark.innerHTML = livingLogo({ size: 104, label: 'Atelier', only: ['spring', 'pointillism', 'impressionism'] });
