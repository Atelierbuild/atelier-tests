import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, handleError, attachMic, openModal } from '../ui.js';
import { FIELD_ICON } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, search: true });

$('#content').innerHTML = `
  <section class="spring-hero g-crimson" id="spring-hero">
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
