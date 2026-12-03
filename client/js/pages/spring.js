import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, esc, handleError, attachMic, toast } from '../ui.js';
import { FIELD_ICON } from '../spring-shared.js';

await mountShell({ active: 'spring', publicPage: true, search: true });

const tiles = [
  ['g-rose', 'left:3%;top:10%;transform:rotate(-12deg)'],
  ['g-teal', 'left:14%;top:2%;transform:rotate(8deg)'],
  ['g-plum', 'left:6%;top:52%;transform:rotate(-4deg)'],
  ['g-sunset', 'right:4%;top:8%;transform:rotate(10deg)'],
  ['g-indigo', 'right:14%;top:44%;transform:rotate(-8deg)'],
  ['g-rose', 'right:3%;top:60%;transform:rotate(6deg)'],
];

$('#content').innerHTML = `
  <section class="spring-hero">
    <div class="tiles" aria-hidden="true">${tiles.map(([g, s]) => `<span class="${g}" style="${s};opacity:.85"></span>`).join('')}</div>
    <div style="position:relative">
      <div class="eyebrow" style="margin-bottom:14px">Learn by making</div>
      <h1>Spring <em>Academy</em></h1>
      <p>Pick your field. Learn from short lessons, then practise on real projects with real teams.</p>
    </div>
  </section>
  <form class="composer field-search" id="field-form">
    <input id="field-q" placeholder="Enter field name" aria-label="Find your field" autocomplete="off">
    <div class="composer-actions"><button type="button" class="mic-btn" id="field-mic" aria-label="Say your field">${icon('mic', 'icon-sm')}</button><button class="icon-btn" aria-label="Go">${icon('send', 'icon-sm')}</button></div>
  </form>
  <div class="fields" id="fields"></div>`;

attachMic($('#field-mic'), $('#field-q'));
let fields = [];

try {
  ({ fields } = await api.get('/spring/fields'));
  $('#fields').innerHTML = fields
    .map(
      (f) => `<a class="field-card${f.selected ? ' selected' : ''}" href="/spring-field.html?f=${esc(f.slug)}" data-name="${esc(f.name.toLowerCase())}" data-slug="${esc(f.slug)}">
        <span class="thumb g-${esc(f.gradient)}">${icon(FIELD_ICON[f.icon] || 'sparkles', 'icon-lg')}</span>
        <div><strong>${esc(f.name)}</strong>${f.selected ? '<div class="tiny" style="color:var(--pink)">Your path</div>' : ''}</div></a>`
    )
    .join('');
} catch (e) {
  handleError(e);
}

$('#field-q').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  $$('.field-card').forEach((c) => c.classList.toggle('hidden', !!q && !c.dataset.name.includes(q)));
});
$('#field-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#field-q').value.trim().toLowerCase();
  const match = fields.find((f) => f.name.toLowerCase().includes(q));
  if (match) location.href = `/spring-field.html?f=${match.slug}`;
  else toast('No field matches that yet. Try “Cinematography”.', 'error');
});
$('#fields').addEventListener('click', (e) => {
  const c = e.target.closest('.field-card');
  if (c && currentUser) api.post(`/spring/fields/${c.dataset.slug}/select`).catch(() => {});
});
