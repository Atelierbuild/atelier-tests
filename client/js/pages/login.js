import { api } from '../api.js';
import { icon, LOGO_SVG } from '../icons.js';
import { $, params, esc, isDev } from '../ui.js';

const { mode: startMode, next } = params();
const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
let mode = startMode === 'signup' ? 'signup' : 'signin';

// Already signed in? Go straight in.
api.get('/auth/me').then(({ user }) => user && location.replace(safeNext)).catch(() => {});

function render(error = '') {
  const signup = mode === 'signup';
  $('#root').innerHTML = `
  <div class="ambient">
    <div class="float-card">
      <div class="float-head"><a class="brand" href="/" aria-label="Back to Atelier">${LOGO_SVG}Atelier</a><a class="back-link" href="/">${icon('arrowLeft', 'icon-sm')} Back</a></div>
      <div class="auth-tabs" role="tablist">
        <button type="button" role="tab" data-mode="signin" class="${signup ? '' : 'active'}" aria-selected="${!signup}">Sign in</button>
        <button type="button" role="tab" data-mode="signup" class="${signup ? 'active' : ''}" aria-selected="${signup}">Create account</button>
      </div>
      <form class="auth-form" novalidate>
        <div>
          <h1 class="auth-title">${signup ? 'Start creating together' : 'Welcome back'}</h1>
          <p class="muted small mt-8">${signup ? 'Create an account to start a project and invite your team.' : 'Sign in to pick up where your team left off.'}</p>
        </div>
        ${signup ? `<label class="field"><span class="label">Full name</span><input class="input" name="name" autocomplete="name" required placeholder="Emmanuel Adams"></label>` : ''}
        <label class="field"><span class="label">Email</span><input class="input" type="email" name="email" autocomplete="email" required placeholder="you@studio.com"></label>
        <label class="field"><span class="label">Password</span>
          <span class="pw-wrap"><input class="input" type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" required minlength="8" placeholder="${signup ? 'At least 8 characters' : 'Your password'}">
          <button type="button" class="icon-btn" id="pw-toggle" aria-label="Show password">${icon('eye', 'icon-sm')}</button></span>
        </label>
        ${error ? `<p class="error-text" role="alert">${esc(error)}</p>` : ''}
        <button class="btn btn-dark btn-lg btn-block" type="submit">${signup ? 'Create account' : 'Sign in'}</button>
      </form>
      ${
        signup || !isDev
          ? ''
          : `<div class="demo-hint">Trying it out? Use the demo account: <code>demo@atelier.app</code> / <code>atelier123</code>
             <button class="btn btn-light btn-sm mt-8" id="use-demo" type="button">Fill in demo account</button></div>`
      }
    </div>
  </div>`;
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
      sessionStorage.removeItem('atelier.me');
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
