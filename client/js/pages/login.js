import { api } from '../api.js';
import { icon, LOGO_SVG } from '../icons.js';
import { $, params, esc } from '../ui.js';

const { mode: startMode, next } = params();
const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
let mode = startMode === 'signup' ? 'signup' : 'signin';

// Already signed in? Go straight in.
api.get('/auth/me').then(({ user }) => user && location.replace(safeNext)).catch(() => {});

function render(error = '') {
  const signup = mode === 'signup';
  $('#root').innerHTML = `
  <main class="auth">
    <section class="auth-art" aria-hidden="true">
      <span class="brand">${LOGO_SVG}<strong>Atelier</strong></span>
      <div class="frames"><span></span><span></span><span></span></div>
      <blockquote><p>Where creative teams <em>make things</em> together.</p></blockquote>
      <div class="credits"><span>Plan · Dossier · Approve</span><span>Est. 2026</span></div>
    </section>
    <section class="auth-form-side">
      <div class="auth-box reveal">
        <div>
          <div class="eyebrow">${signup ? 'New to Atelier' : 'Welcome back'}</div>
          <h1 class="mt-8">${signup ? 'Start your studio' : 'Sign in to Atelier'}</h1>
        </div>
        <div class="tabs auth-tabs" role="tablist">
          <button type="button" class="tab ${signup ? '' : 'active'}" role="tab" data-mode="signin" aria-selected="${!signup}">Sign in</button>
          <button type="button" class="tab ${signup ? 'active' : ''}" role="tab" data-mode="signup" aria-selected="${signup}">Create account</button>
        </div>
        <form class="auth-form" novalidate>
          ${signup ? `<label class="field"><span class="label">Full name</span><input class="input" name="name" autocomplete="name" required placeholder="Emmanuel Adams"></label>` : ''}
          <label class="field"><span class="label">Email</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="you@studio.com"></label>
          <label class="field"><span class="label">Password</span>
            <span class="pw-wrap"><input class="input" type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" placeholder="${signup ? 'At least 8 characters' : 'Your password'}">
            <button type="button" class="icon-btn" id="pw-toggle" aria-label="Show password">${icon('eye', 'icon-sm')}</button></span>
          </label>
          ${error ? `<p class="error-text" role="alert">${esc(error)}</p>` : ''}
          <button class="btn btn-dark btn-lg btn-block mt-8" type="submit">${signup ? 'Create account' : 'Sign in'} ${icon('arrowRight', 'icon-sm')}</button>
        </form>
        ${
          signup
            ? '<p class="auth-legal">Free while in preview. No card required.</p>'
            : `<div class="demo-hint"><div class="grow"><strong>Exploring?</strong><div class="tiny muted mt-8" style="margin-top:2px"><code>demo@atelier.app</code> · <code>atelier123</code></div></div><button class="btn btn-light btn-sm" id="use-demo" type="button">Use demo</button></div>`
        }
      </div>
    </section>
  </main>`;
  bind();
}

function bind() {
  document.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      mode = b.dataset.mode;
      history.replaceState(null, '', mode === 'signup' ? '?mode=signup' : location.pathname);
      render();
    })
  );
  const form = $('.auth-form');
  const pw = form.querySelector('[name=password]');
  $('#pw-toggle').addEventListener('click', () => {
    pw.type = pw.type === 'password' ? 'text' : 'password';
  });
  const demo = $('#use-demo');
  demo &&
    demo.addEventListener('click', () => {
      form.email.value = 'demo@atelier.app';
      pw.value = 'atelier123';
      form.querySelector('[type=submit]').focus();
    });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    btn.textContent = mode === 'signup' ? 'Creating account…' : 'Signing in…';
    const body = Object.fromEntries(new FormData(form));
    try {
      if (mode === 'signup') {
        await api.post('/auth/signup', body);
        location.href = '/new-project.html?first=1';
      } else {
        await api.post('/auth/login', body);
        location.href = safeNext;
      }
    } catch (err) {
      const values = body;
      render(err.message);
      for (const [k, v] of Object.entries(values)) if (form.elements[k] && k !== 'password') $('.auth-form').elements[k].value = v;
    }
  });
  form.querySelector('input').focus();
}

render();
