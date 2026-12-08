import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, toast } from '../ui.js';

await mountShell({ publicPage: true, crumbs: '<span class="current">Pricing</span>' });

// Mirrors server/plans.js. The project lead's plan sets how big each team can be.
const PLANS = [
  { id: 'free', name: 'Starter', monthly: 0, desc: 'For trying Atelier on a passion project.', features: ['3 active projects', 'Teams of up to 4 people', 'Unlimited tasks and dossiers', 'Gallery, Explore and Spring', 'Storm step-by-step guides'] },
  { id: 'studio', name: 'Studio', monthly: 5, desc: 'For creators running several projects.', features: ['Unlimited projects', 'Up to 20 people per project', 'Everything in Starter'], featured: true },
  { id: 'plus', name: 'Atelier+', monthly: 10, desc: 'The full app, for big productions.', features: ['Unlimited projects', 'Unlimited people per project', 'Everything in Studio'] },
];

function render() {
  const mine = currentUser ? currentUser.plan || 'free' : '';
  $('#content').innerHTML = `
  <div class="narrow" style="max-width:1000px;text-align:center">
    <p class="eyebrow">Pricing</p>
    <h1 class="display mt-8" style="font-size:44px">Simple plans for creative teams</h1>
    <p class="muted mt-8">One price per account, not per person. Finished projects never count towards your limit.</p>
    <div class="plans" style="text-align:left">${PLANS.map((p) => {
      const current = mine === p.id;
      const cta = current ? 'Your plan' : p.monthly ? `Upgrade to ${p.name}` : currentUser ? 'Included' : 'Join free';
      return `<div class="plan${p.featured ? ' featured' : ''}">
        ${p.featured ? '<span class="tag" style="align-self:flex-start;background:var(--pink-soft);color:var(--pink)">Most popular</span>' : ''}
        <h2 class="h2">${p.name}</h2><p class="small muted">${p.desc}</p>
        <div class="price">$${p.monthly}<span> / month</span></div>
        <ul>${p.features.map((f) => `<li>${icon('check')}${f}</li>`).join('')}</ul>
        <button class="btn ${p.featured && !current ? 'btn-dark' : 'btn-light'} btn-block mt-auto" data-plan="${p.id}" style="margin-top:auto" ${current ? 'disabled' : ''}>${cta}</button></div>`;
    }).join('')}</div>
    <p class="placeholder-note" style="display:inline-block;margin-top:24px">Paid plans are coming soon. Starter is free to use today.</p>
  </div>`;
  $$('[data-plan]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!currentUser) return (location.href = '/login.html?mode=signup');
      if (b.dataset.plan === 'free') return;
      toast('Paid plans are coming soon. Thanks for your interest!');
    })
  );
}
render();
