import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, avatar, toast, handleError } from '../ui.js';

let user = await mountShell({ crumbs: '<span class="current">Settings</span>' });
const { fields } = await api.get('/spring/fields').catch(() => ({ fields: [] }));

function render() {
  $('#content').innerHTML = `
  <div class="narrow">
    <h1 class="h1">Settings</h1>
    <p class="muted mt-8">Your profile is what collaborators see in galleries, chats and project pages.</p>
    <div class="settings-grid">
      <section class="panel">
        <h2 class="h3">Profile</h2>
        <form id="profile-form" class="stack gap-16">
          <div class="avatar-edit">${avatar(user, 'lg')}
            <div class="row gap-8"><label class="btn btn-light btn-sm">${icon('upload', 'icon-sm')} Upload photo<input type="file" accept="image/*" class="sr-only" id="avatar-file"></label>
              ${user.avatar_url ? '<button type="button" class="btn btn-ghost btn-sm" id="avatar-clear">Remove</button>' : ''}</div></div>
          <div class="form-grid">
            <label class="field"><span class="label">Full name</span><input class="input" name="name" value="${esc(user.name)}" required maxlength="80"></label>
            <label class="field"><span class="label">Title</span><input class="input" name="title" value="${esc(user.title)}" placeholder="e.g. Film Director"></label>
            <label class="field full"><span class="label">Bio</span><textarea class="textarea" name="bio" rows="3" placeholder="A line or two about you and your work">${esc(user.bio)}</textarea></label>
            <label class="field"><span class="label">Creative field</span><select class="select" name="role_field"><option value="">Choose a field</option>${fields.map((f) => `<option ${f.name === user.role_field ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
              <span class="hint">Used to show matching open roles first in Discovery.</span></label>
            <label class="field"><span class="label">Handle</span><input class="input input-soft" value="@${esc(user.handle)}" readonly></label>
          </div>
          <div><button class="btn btn-dark">Save profile</button> <a class="btn btn-ghost" href="/profile.html?u=${esc(user.handle)}">View profile</a></div>
        </form>
      </section>
      <section class="panel">
        <h2 class="h3">Appearance</h2>
        <p class="tiny muted" style="margin:-6px 0 14px">Choose how Atelier looks on this device.</p>
        <div class="theme-picker" role="radiogroup" aria-label="Theme">
          ${[
            ['light', 'Light'],
            ['dark', 'Dark'],
            ['system', 'Match system'],
          ]
            .map(([v, l]) => `<label class="theme-opt"><input type="radio" name="theme" value="${v}" ${window.AtelierTheme?.get() === v ? 'checked' : ''}>
              <span class="theme-swatch ${v}" aria-hidden="true"><i></i><i></i><i></i></span><span class="theme-label">${l}</span></label>`)
            .join('')}
        </div>
      </section>
      <section class="panel">
        <h2 class="h3">Password</h2>
        <form id="pw-form" class="form-grid">
          <label class="field"><span class="label">Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
          <label class="field"><span class="label">New password</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="8" required></label>
          <div class="full"><button class="btn btn-light">Change password</button></div>
        </form>
      </section>
      <section class="panel">
        <h2 class="h3">Account</h2>
        <div class="row between gap-12"><div><strong class="small">${esc(user.email)}</strong><p class="tiny muted">Signed in on this browser</p></div><button class="btn btn-danger btn-sm" id="logout">${icon('logout', 'icon-sm')} Sign out</button></div>
      </section>
    </div>
  </div>`;
  bind();
}

function bind() {
  document.querySelectorAll('input[name="theme"]').forEach((r) => r.addEventListener('change', () => window.AtelierTheme?.set(r.value)));
  window.addEventListener('themechange', () =>
    document.querySelectorAll('input[name="theme"]').forEach((r) => (r.checked = r.value === window.AtelierTheme?.get()))
  );
  $('#profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      ({ user } = await api.patch('/auth/me', { name: f.name.value, title: f.title.value, bio: f.bio.value, role_field: f.role_field.value }));
      toast('Profile saved');
      render();
    } catch (err) {
      handleError(err);
    }
  });
  $('#avatar-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const { url } = await api.upload(file);
      ({ user } = await api.patch('/auth/me', { avatar_url: url }));
      toast('Photo updated');
      render();
    } catch (err) {
      handleError(err);
    }
  });
  const clear = $('#avatar-clear');
  clear &&
    clear.addEventListener('click', async () => {
      ({ user } = await api.patch('/auth/me', { avatar_url: '' }));
      render();
    });
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await api.post('/auth/password', { current: f.current.value, next: f.next.value });
      f.reset();
      toast('Password changed');
    } catch (err) {
      handleError(err);
    }
  });
  $('#logout').addEventListener('click', async () => {
    await api.post('/auth/logout');
    location.href = '/login.html';
  });
}

render();
