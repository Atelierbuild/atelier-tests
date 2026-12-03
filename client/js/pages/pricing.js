import { icon } from '../icons.js';
import { mountShell, currentUser } from '../layout.js';
import { $, $$, toast } from '../ui.js';

await mountShell({ publicPage: true, crumbs: '<span class="current">Pricing</span>' });

const PLANS = [
  { name: 'Starter', monthly: 0, desc: 'For trying Atelier on a passion project.', features: ['2 projects', 'Up to 5 collaborators', 'Unlimited dossiers', 'Spring academy'], cta: 'Current plan' },
  { name: 'Studio', monthly: 12, desc: 'For small teams shipping real work.', features: ['Unlimited projects', 'Up to 25 collaborators', 'Approvals workflow', 'Public previews & open roles', 'Priority support'], cta: 'Upgrade to Studio', featured: true },
  { name: 'Atelier+', monthly: 29, desc: 'For studios running many productions.', features: ['Everything in Studio', 'Unlimited collaborators', 'Run dossiers in your agent', 'Advanced permissions', 'Dedicated onboarding'], cta: 'Talk to us' },
];
let yearly = true;

function render() {
  $('#content').innerHTML = `
  <div class="narrow" style="max-width:1000px;text-align:center">
    <p class="eyebrow">Pricing</p>
    <h1 class="display mt-8" style="font-size:44px">Simple plans for creative teams</h1>
    <p class="muted mt-8">Annual offer: get 1 month free, same plans, billed once a year.</p>
    <div class="billing-toggle" role="radiogroup"><button class="${yearly ? '' : 'active'}" data-bill="m">Monthly</button><button class="${yearly ? 'active' : ''}" data-bill="y">Yearly · 1 month free</button></div>
    <div class="plans" style="text-align:left">${PLANS.map((p) => {
      const price = yearly ? Math.round((p.monthly * 11) / 12) : p.monthly;
      return `<div class="plan${p.featured ? ' featured' : ''}">
        ${p.featured ? '<span class="tag" style="align-self:flex-start;background:var(--pink-soft);color:var(--pink)">Most popular</span>' : ''}
        <h2 class="h2">${p.name}</h2><p class="small muted">${p.desc}</p>
        <div class="price">$${price}<span> / person / month</span></div>
        <ul>${p.features.map((f) => `<li>${icon('check')}${f}</li>`).join('')}</ul>
        <button class="btn ${p.featured ? 'btn-dark' : 'btn-light'} btn-block mt-auto" data-plan="${p.name}" style="margin-top:auto">${p.cta}</button></div>`;
    }).join('')}</div>
    <p class="placeholder-note" style="display:inline-block;margin-top:24px">Billing isn’t connected in this build. Plans are shown for design and testing.</p>
  </div>`;
  $$('[data-bill]').forEach((b) => b.addEventListener('click', () => ((yearly = b.dataset.bill === 'y'), render())));
  $$('[data-plan]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!currentUser) return (location.href = '/login.html?mode=signup');
      toast('Billing is coming soon. Thanks for your interest!');
    })
  );
}
render();
