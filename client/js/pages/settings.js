import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, avatar, toast, handleError } from '../ui.js';
import { hapticsEnabled, setHaptics, hapticsSupported, haptic } from '../haptics.js';

let user = await mountShell({ crumbs: '<span class="current">Settings</span>' });
const { fields } = await api.get('/spring/fields').catch(() => ({ fields: [] }));

function render() {
  $('#content').innerHTML = `
  <div class="narrow">
    <div class="eyebrow">Account</div>
    <h1 class="h1 mt-8">Settings</h1>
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
        <h2 class="h3">Password</h2>
        <form id="pw-form" class="form-grid">
          <label class="field"><span class="label">Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
          <label class="field"><span class="label">New password</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="8" required></label>
          <div class="full"><button class="btn btn-light">Change password</button></div>
        </form>
      </section>
      <section class="panel">
        <h2 class="h3">Preferences</h2>
        <label class="row between gap-12" style="cursor:pointer">
          <div><strong class="small">Haptic feedback</strong><p class="tiny muted">Gentle vibrations when you tap, complete or drop things on phones that support it${hapticsSupported() ? '' : ' (not available on this device)'}.</p></div>
          <input type="checkbox" id="haptics-toggle" class="switch" ${hapticsEnabled() ? 'checked' : ''}>
        </label>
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
  $('#haptics-toggle').addEventListener('change', (e) => {
    setHaptics(e.target.checked);
    if (e.target.checked) haptic('success');
    toast(e.target.checked ? 'Haptics on' : 'Haptics off');
  });
  $('#logout').addEventListener('click', async () => {
    await api.post('/auth/logout');
    location.href = '/login.html';
  });
}

render();
