import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, handleError, attachMic, openModal } from '../ui.js';
import { FIELD_ICON } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, search: true });

// Spring blossoms: petals drifting down across the lava, and a few flowers slowly turning
// at the edges. Petals take a tint from the lava's rim colour, so they change with it.
const PETAL = '<svg viewBox="0 0 20 24"><path d="M10 23C4 19 1 13 2 7c1-4 4-6 6-5l2 3 2-3c2-1 5 1 6 5 1 6-2 12-8 16z"/></svg>';
const BLOSSOM = `<svg viewBox="-50 -50 100 100">${[0, 72, 144, 216, 288]
  .map((a) => `<path transform="rotate(${a})" d="M0 -6C-14 -14 -18 -34 -8 -44c4-3 6 0 8 4 2-4 4-7 8-4 10 10 6 30-8 38z"/>`)
  .join('')}<circle r="7" class="core"/>${[0, 60, 120, 180, 240, 300].map((a) => `<circle r="1.8" class="dot" transform="rotate(${a}) translate(0 -11)"/>`).join('')}</svg>`;
function flora() {
  const rnd = (a, b) => a + Math.random() * (b - a);
  const petals = Array.from({ length: 18 }, () => {
    const size = rnd(10, 22).toFixed(0);
    return `<span class="petal" style="left:${rnd(-5, 100).toFixed(1)}%;--s:${size}px;--fall:${rnd(9, 17).toFixed(1)}s;--delay:-${rnd(0, 17).toFixed(1)}s;--drift:${rnd(-80, 80).toFixed(0)}px;--spin:${rnd(-1, 1) > 0 ? 1 : -1};--o:${rnd(0.55, 0.95).toFixed(2)}"><i>${PETAL}</i></span>`;
  }).join('');
  const blooms = [
    ['left:-46px;top:-40px', 150, 0],
    ['right:-36px;bottom:-56px', 180, -20],
    ['left:9%;bottom:-62px', 96, -8],
    ['right:14%;top:-44px', 84, -30],
  ]
    .map(([pos, size, d]) => `<span class="bloom" style="${pos};--b:${size}px;animation-delay:${d}s">${BLOSSOM}</span>`)
    .join('');
  return blooms + petals;
}

$('#content').innerHTML = `
  <section class="spring-hero g-crimson" id="spring-hero">
    <div class="spring-flora" aria-hidden="true">${flora()}</div>
    <div class="spring-hero-copy">
      <div class="crumb">Spring / <strong>Atelier</strong></div>
      <h1>Spring<br>by<br>Atelier</h1>
      <p>Pick a path and use the Atelier ecosystem to build your career in your field</p>
    </div>
  </section>
  <form class="composer field-search" id="field-form">
    <div class="field-search-label">${icon('sparkles', 'icon-sm')} Don’t see your field? Type it and Spring builds a learning path for it.</div>
    <input id="field-q" placeholder="e.g. Motion design, Fashion styling, Game audio…" aria-label="Add your own field" autocomplete="off" maxlength="60">
    <div class="composer-actions"><button type="button" class="mic-btn" id="field-mic" aria-label="Say your field">${icon('mic', 'icon-sm')}</button>
      <button class="btn btn-dark btn-sm" id="field-go">${icon('sparkles', 'icon-sm')} Build my path</button></div>
  </form>
  <div class="section-head mt-8"><h2 class="h3">Paths</h2><span class="small muted" id="field-count"></span></div>
  <div class="fields" id="fields"></div>`;

attachMic($('#field-mic'), $('#field-q'));

// The header's lava starts in Crimson, then drifts to a new colour every few seconds.
// The colour change is a smooth fade (the palette variables are animatable, see spring.css).
const HERO_LAVA = ['crimson', 'indigo', 'lagoon', 'sunset', 'plum', 'teal', 'rose', 'ember', 'forest'];
let heroLava = 'crimson';
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(() => {
    const hero = $('#spring-hero');
    if (!hero || document.hidden) return;
    const next = HERO_LAVA.filter((x) => x !== heroLava)[Math.floor(Math.random() * (HERO_LAVA.length - 1))];
    hero.classList.replace(`g-${heroLava}`, `g-${next}`);
    heroLava = next;
  }, 9000);
}

const card = (f) => `<a class="field-card${f.selected ? ' selected' : ''}" href="/spring-field.html?f=${esc(f.slug)}" data-slug="${esc(f.slug)}">
    <span class="thumb g-${esc(f.gradient)}">${icon(FIELD_ICON[f.icon] || 'sparkles', 'icon-lg')}</span>
    <div class="grow"><strong>${esc(f.name)}</strong>
      ${f.selected ? '<div class="tiny" style="color:var(--pink)">Your path</div>' : f.custom ? `<div class="tiny muted">${f.status === 'generating' ? 'Being written…' : 'Added by the community'}</div>` : ''}</div></a>`;

try {
  const { fields } = await api.get('/spring/fields');
  const core = fields.filter((f) => !f.custom);
  const added = fields.filter((f) => f.custom);
  $('#fields').innerHTML = core.map(card).join('');
  if (added.length) $('#fields').insertAdjacentHTML('afterend', `<div class="section-head mt-24"><h2 class="h3">Added by learners</h2></div><div class="fields">${added.map(card).join('')}</div>`);
  $('#field-count').textContent = `${fields.length} fields`;
} catch (e) {
  handleError(e);
}

// Before building anything: if the field already exists under another name, offer to join
// it (so "fashion designer" ends up with the "Fashion" learners); otherwise confirm the build.
$('#field-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#field-q').value.trim();
  if (!name) return $('#field-q').focus();
  if (!currentUser) return (location.href = `/login.html?mode=signup&next=${encodeURIComponent('/spring.html')}`);
  let similar = [];
  let aiOn = true;
  try {
    ({ similar, ai: aiOn } = await api.get(`/spring/fields/similar?name=${encodeURIComponent(name)}`));
  } catch {
    /* fall through to building */
  }
  const go = (slug) => (location.href = `/spring-field.html?f=${encodeURIComponent(slug)}`);
  const build = async (separate) => {
    const { field } = await api.post('/spring/fields', { name, separate });
    go(field.slug);
  };
  const join = async (f) => {
    await api.post(`/spring/fields/${f.slug}/select`, { focus: name });
    go(f.slug);
  };
  if (similar.length) {
    openModal({
      title: similar.length > 1 ? 'There are paths for this already' : `There’s a path for this: ${similar[0].name}`,
      subtitle: 'Joining an existing path puts you in groups with people learning the same thing.',
      confirm: `Join ${similar[0].name}`,
      body: `<div class="choice-list">${similar
        .map(
          (f, i) => `<label class="choice"><input type="radio" name="pick" value="${i}" ${i ? '' : 'checked'}>
            <span class="thumb g-${esc(f.gradient)}">${icon(FIELD_ICON[f.icon] || 'sparkles')}</span>
            <span class="grow"><strong>${esc(f.name)}</strong><span class="tiny muted">${f.learners} learner${f.learners === 1 ? '' : 's'}${f.custom ? ' · added by a learner' : ''}</span></span></label>`
        )
        .join('')}</div>
        <button type="button" class="btn btn-ghost btn-sm mt-16" id="separate">${icon('sparkles', 'icon-sm')} No, “${esc(name)}” is different: build a new path</button>`,
      onOpen: (el, close) => {
        el.querySelectorAll('input[name=pick]').forEach((r) =>
          r.addEventListener('change', () => (el.querySelector('[type=submit]').textContent = `Join ${similar[+r.value].name}`))
        );
        el.querySelector('#separate').addEventListener('click', async () => {
          close();
          confirmBuild(name, aiOn, () => build(true));
        });
      },
      onConfirm: async (_el, f) => join(similar[+f.querySelector('input[name=pick]:checked').value]),
    });
  } else confirmBuild(name, aiOn, () => build(false));
});

function confirmBuild(name, aiOn, run) {
  openModal({
    title: `Build a path for “${name}”?`,
    subtitle: aiOn
      ? 'Spring’s AI writes a full path for it: Beginner, Intermediate and Expert stages with lessons, free videos and three deliverables per stage. It takes up to a minute.'
      : 'No AI is set up on this server, so Spring starts you with a general path you can rebuild later.',
    confirm: 'Build my path',
    body: `<ul class="confirm-points">
      <li>${icon('check', 'icon-sm')} It becomes your path and other learners can find it.</li>
      <li>${icon('check', 'icon-sm')} You’ll be grouped with up to 19 people learning the same thing.</li>
      <li>${icon('check', 'icon-sm')} Hand in each stage’s deliverables to level up.</li></ul>`,
    onConfirm: async () => {
      await run();
    },
  });
}
