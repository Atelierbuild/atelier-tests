import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, esc, handleError, attachMic } from '../ui.js';
import { FIELD_ICON } from '../spring-shared.js';
import { motionCards } from '../spring-motion.js';

await mountShell({ active: 'spring', publicPage: true, search: true });

$('#content').innerHTML = `
  <section class="spring-hero">
    <div class="tiles" aria-hidden="true">${motionCards()}</div>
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

$('#field-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#field-q').value.trim();
  if (!name) return $('#field-q').focus();
  if (!currentUser) return (location.href = `/login.html?mode=signup&next=${encodeURIComponent('/spring.html')}`);
  const btn = $('#field-go');
  btn.disabled = true;
  btn.innerHTML = `${icon('sparkles', 'icon-sm')} Building…`;
  try {
    const { field } = await api.post('/spring/fields', { name });
    location.href = `/spring-field.html?f=${encodeURIComponent(field.slug)}`;
  } catch (err) {
    handleError(err);
    btn.disabled = false;
    btn.innerHTML = `${icon('sparkles', 'icon-sm')} Build my path`;
  }
});
document.addEventListener('click', (e) => {
  const c = e.target.closest('.field-card');
  if (c && currentUser) api.post(`/spring/fields/${c.dataset.slug}/select`).catch(() => {});
});
