import { api } from '../api.js';
import { icon } from '../icons.js';
import { mountShell } from '../layout.js';
import { $, esc, avatar, toast, handleError, openModal } from '../ui.js';
import { pushState, enablePush, disablePush, isIOS, isStandalone, showIOSGuide, canInstallNow, installNow } from '../pwa.js';

let user = await mountShell({ crumbs: '<span class="current">Settings</span>' });
// The form needs your latest details, not the copy remembered for drawing the sidebar.
user = (await api.get('/auth/me')).user || user;
const { fields } = await api.get('/spring/fields').catch(() => ({ fields: [] }));
// Suggestions only: people can type any field they like.
const COMMON_FIELDS = ['Film & TV', 'Directing', 'Screenwriting', 'Cinematography', 'Editing', 'Animation', 'Illustration', 'Digital art', 'Painting', 'Photography', 'Graphic design', 'UI/UX design', 'Product design', '3D & motion', 'Music production', 'Sound design', 'Songwriting', 'Writing', 'Fashion', 'Game design', 'Architecture', 'Theatre', 'Dance', 'Software development'];
const fieldSuggestions = () => [...new Set([...fields.map((f) => f.name), ...COMMON_FIELDS])];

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
            <label class="field"><span class="label">Creative field</span><input class="input" name="role_field" list="field-suggestions" maxlength="60" value="${esc(user.role_field || '')}" placeholder="e.g. Film, Illustration, Music production" autocomplete="off">
              <datalist id="field-suggestions">${fieldSuggestions().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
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
      <section class="panel" id="notifications">
        <h2 class="h3">Notifications</h2>
        <p class="tiny muted" style="margin:-6px 0 14px">Messages, calls and project updates on this device, even when Atelier is closed.</p>
        <div id="push-device" class="push-device"><div class="skeleton" style="height:56px"></div></div>
        <form id="notify-form" class="stack gap-8 mt-16">
          <label class="row gap-8 small"><input type="checkbox" name="notify_messages" ${user.notify_messages !== false ? 'checked' : ''}> Messages in your chats and projects</label>
          <label class="row gap-8 small"><input type="checkbox" name="notify_activity" ${user.notify_activity !== false ? 'checked' : ''}> Project updates: invites, tasks and approvals</label>
          <p class="tiny muted">Calls always ring. You won’t be notified about a chat you have open.</p>
        </form>
        <div id="app-install" class="mt-16"></div>
      </section>
      <section class="panel" id="privacy">
        <h2 class="h3">Privacy</h2>
        <p class="tiny muted" style="margin:-6px 0 14px">Keep strangers from flooding your messages. People you work with on a project can always reach you.</p>
        <form id="privacy-form" class="stack gap-16">
          <fieldset class="priv-set"><legend class="label">Who can message you</legend>
            ${[
              ['requests', 'Anyone, through message requests', 'People you haven’t worked with land in Requests. They can’t call or send photos until you accept.'],
              ['connections', 'Only people I work with', 'People on your projects, and people you’ve added to your network.'],
            ]
              .map(([v, l, h]) => `<label class="priv-opt"><input type="radio" name="dm_policy" value="${v}" ${user.dm_policy === v ? 'checked' : ''}><span><strong>${l}</strong><span class="hint">${h}</span></span></label>`)
              .join('')}
          </fieldset>
          <fieldset class="priv-set"><legend class="label">Who can call you</legend>
            ${[
              ['chats', 'Anyone in a chat I’ve accepted', 'Strangers can never call you before you accept their request.'],
              ['connections', 'Only people I work with', 'People on your projects, and people you’ve added to your network.'],
              ['off', 'No one', 'Calls to you won’t ring. You can still call others.'],
            ]
              .map(([v, l, h]) => `<label class="priv-opt"><input type="radio" name="call_policy" value="${v}" ${user.call_policy === v ? 'checked' : ''}><span><strong>${l}</strong><span class="hint">${h}</span></span></label>`)
              .join('')}
          </fieldset>
        </form>
        <h3 class="label mt-16">Blocked</h3>
        <div id="blocked-list" class="mt-8"><div class="skeleton" style="height:40px"></div></div>
      </section>
      <section class="panel" id="plan-panel">
        <div class="row between gap-12"><h2 class="h3" style="margin:0">Plan</h2><a class="btn btn-light btn-sm" href="/pricing.html">See plans</a></div>
        <div id="plan-body" class="mt-12"><div class="skeleton" style="height:64px"></div></div>
      </section>
      <section class="panel">
        <h2 class="h3">Password</h2>
        <form id="pw-form" class="form-grid">
          <label class="field"><span class="label">Current password</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
          <label class="field"><span class="label">New password</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="8" required>
            <span class="hint">At least 8 characters. Changing it signs you out on your other devices.</span></label>
          <div class="full"><button class="btn btn-light">Change password</button></div>
        </form>
      </section>
      <section class="panel">
        <h2 class="h3">Email</h2>
        <form id="email-form" class="form-grid">
          <label class="field"><span class="label">Email you sign in with</span><input class="input" type="email" name="email" autocomplete="email" value="${esc(user.email)}" required></label>
          <label class="field"><span class="label">Current password</span><input class="input" type="password" name="password" autocomplete="current-password" required></label>
          <div class="full"><button class="btn btn-light">Change email</button></div>
        </form>
      </section>
      <section class="panel">
        <h2 class="h3">Where you’re signed in</h2>
        <div class="row between gap-12 wrap">
          <div><strong class="small" id="sess-count">Signed in on this browser</strong><p class="tiny muted">You stay signed in for 30 days after you last use Atelier on a device.</p></div>
          <div class="row gap-8"><button class="btn btn-light btn-sm" id="revoke">Sign out other devices</button><button class="btn btn-dark btn-sm" id="logout">${icon('logout', 'icon-sm')} Sign out</button></div>
        </div>
      </section>
      <section class="panel danger-zone">
        <h2 class="h3">Delete account</h2>
        <p class="small muted">Deletes your profile, your work and the projects you lead, for good. You’ll be removed from other teams.</p>
        <button class="btn btn-danger btn-sm mt-12" id="delete-account">${icon('trash', 'icon-sm')} Delete my account</button>
      </section>
    </div>
  </div>`;
  bind();
}

async function loadBlocked() {
  const box = $('#blocked-list');
  if (!box) return;
  try {
    const { blocked } = await api.get('/blocks');
    box.innerHTML = blocked.length
      ? blocked
          .map(
            (u) => `<div class="row between gap-12 blocked-row">${avatar(u, 'sm')}<span class="grow small"><strong>${esc(u.name)}</strong> <span class="muted">@${esc(u.handle)}</span></span>
              <button class="btn btn-light btn-sm" data-unblock="${u.id}">Unblock</button></div>`
          )
          .join('')
      : '<p class="tiny muted">You haven’t blocked anyone. Block someone from a chat’s details.</p>';
    box.querySelectorAll('[data-unblock]').forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          await api.del(`/users/${b.dataset.unblock}/block`);
          toast('Unblocked');
          loadBlocked();
        } catch (e) {
          handleError(e);
        }
      })
    );
  } catch (e) {
    box.innerHTML = '';
  }
}

// This device: notifications on or off, and installing the app.
async function renderPush() {
  const box = $('#push-device');
  if (!box) return;
  const state = await pushState();
  const row = (title, text, btn) => `<div class="push-row"><span class="push-ic${state === 'on' ? ' on' : ''}">${icon('bell')}</span><span class="grow"><strong>${title}</strong><span>${text}</span></span>${btn}</div>`;
  box.innerHTML =
    state === 'on'
      ? row('On for this device', 'Messages and calls will reach you here.', `<button type="button" class="btn btn-light btn-sm" id="push-test">Send a test</button><button type="button" class="btn btn-ghost btn-sm" id="push-off">Turn off</button>`)
      : state === 'off'
        ? row('Off on this device', 'Turn on to get messages and calls when Atelier is closed.', `<button type="button" class="btn btn-dark btn-sm" id="push-on">Turn on</button>`)
        : state === 'blocked'
          ? row('Blocked', 'Notifications are blocked for Atelier. Allow them in your browser’s site settings (or your phone’s Settings), then come back.', '')
          : state === 'ios-install-first'
            ? row('Add Atelier to your Home Screen first', 'On iPhone, notifications work once Atelier is on your Home Screen.', `<button type="button" class="btn btn-dark btn-sm" id="push-ios">Show me how</button>`)
            : row('Not available here', 'This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.', '');
  $('#push-on')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      await enablePush();
      toast('Notifications are on');
    } catch (err) {
      toast(err.message);
    }
    renderPush();
  });
  $('#push-off')?.addEventListener('click', async () => {
    await disablePush();
    toast('Notifications are off on this device');
    renderPush();
  });
  $('#push-test')?.addEventListener('click', async () => {
    try {
      const { sent } = await api.post('/push/test');
      toast(sent ? 'Test sent. It should appear in a moment.' : 'Couldn’t reach this device. Try turning notifications off and on.');
    } catch (err) {
      handleError(err);
    }
  });
  $('#push-ios')?.addEventListener('click', showIOSGuide);

  const app = $('#app-install');
  if (!app) return;
  const onMac = /Macintosh|Mac OS X/.test(navigator.userAgent) && navigator.maxTouchPoints < 2;
  const macRow = onMac && !window.atelierDesktop
    ? `<div class="push-row mt-8"><span class="push-ic">${icon('download')}</span><span class="grow"><strong>Atelier for Mac</strong><span>Its own app with a Dock badge, a menu bar icon and ⌥⌘A to open it from anywhere.</span></span><a class="btn btn-dark btn-sm" href="/download/mac">Download</a></div>
       <p class="tiny muted mt-8">First time you open it, macOS may say it can’t verify the app: go to System Settings → Privacy &amp; Security and click <strong>Open Anyway</strong>. You only do this once.</p>`
    : '';
  if (window.atelierDesktop) {
    const info = await window.atelierDesktop.info().catch(() => ({}));
    app.innerHTML = `<p class="tiny muted">${icon('check', 'icon-sm')} You’re using Atelier for Mac${info.version ? ` (version ${esc(info.version)})` : ''}. Press ${esc(info.shortcut || '⌥⌘A')} to open it from anywhere.</p>`;
    return;
  }
  if (isStandalone()) app.innerHTML = `<p class="tiny muted">${icon('check', 'icon-sm')} You’re using the Atelier app.</p>`;
  else if (isIOS) app.innerHTML = `<button type="button" class="btn btn-light btn-sm" id="install-ios">${icon('download', 'icon-sm')} Add Atelier to your Home Screen</button>`;
  else if (canInstallNow()) app.innerHTML = `<button type="button" class="btn btn-light btn-sm" id="install-app">${icon('download', 'icon-sm')} Install the Atelier app</button>`;
  else app.innerHTML = '';
  app.insertAdjacentHTML('beforeend', macRow);
  $('#install-ios')?.addEventListener('click', showIOSGuide);
  $('#install-app')?.addEventListener('click', async () => (await installNow()) && renderPush());
}
window.addEventListener('atelier:installable', () => renderPush());

function bind() {
  loadBlocked();
  renderPush();
  $('#notify-form').addEventListener('change', async (e) => {
    try {
      ({ user } = await api.patch('/auth/me', { [e.target.name]: e.target.checked }));
      toast('Saved');
    } catch (err) {
      handleError(err);
    }
  });
  if (location.hash === '#notifications') setTimeout(() => $('#notifications').scrollIntoView({ block: 'start' }), 50);
  $('#privacy-form').addEventListener('change', async (e) => {
    try {
      ({ user } = await api.patch('/auth/me', { [e.target.name]: e.target.value }));
      toast('Privacy updated');
    } catch (err) {
      handleError(err);
    }
  });
  if (location.hash === '#privacy') setTimeout(() => $('#privacy').scrollIntoView({ block: 'start' }), 50);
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
    sessionStorage.removeItem('atelier.me');
    await (await import('../offline-store.js')).clearOffline();
    await api.post('/auth/logout');
    location.href = '/';
  });
  $('#email-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      ({ user } = await api.post('/auth/email', { email: f.email.value.trim(), password: f.password.value }));
      toast('Email changed');
      render();
    } catch (err) {
      handleError(err);
    }
  });
  $('#revoke').addEventListener('click', async () => {
    try {
      const { signed_out } = await api.post('/auth/sessions/revoke-others');
      toast(signed_out ? `Signed out of ${signed_out} other device${signed_out === 1 ? '' : 's'}` : 'You weren’t signed in anywhere else');
      loadSessions();
    } catch (err) {
      handleError(err);
    }
  });
  $('#delete-account').addEventListener('click', () =>
    openModal({
      title: 'Delete your account?',
      subtitle: 'This can’t be undone. Your profile, your work and the projects you lead are deleted, and you’re removed from other teams.',
      confirm: 'Delete my account',
      danger: true,
      body: `<label class="field"><span class="label">Your password</span><input class="input" type="password" name="password" autocomplete="current-password" required></label>
        <label class="field mt-12"><span class="label">Type DELETE to confirm</span><input class="input" name="confirm" autocomplete="off" required></label>`,
      onConfirm: async (_m, f) => {
        await api.del('/auth/me', { password: f.password.value, confirm: f.confirm.value });
        location.href = '/';
      },
    })
  );
  loadPlan();
  loadSessions();
}

async function loadSessions() {
  try {
    const { count } = await api.get('/auth/sessions');
    $('#sess-count').textContent = count > 1 ? `Signed in on ${count} devices or browsers` : 'Signed in on this browser only';
  } catch {
    /* optional */
  }
}

// Plan, limits and usage: projects against the cap, and each project's team against the team cap.
async function loadPlan() {
  const box = $('#plan-body');
  try {
    const u = await api.get('/auth/plan');
    const cap = (v) => (v === 'unlimited' ? Infinity : Number(v));
    const bar = (used, max) => {
      const pct = max === Infinity ? Math.min(100, used * 4) : Math.min(100, (used / max) * 100);
      return `<i class="plan-bar${max !== Infinity && used >= max ? ' full' : ''}"><i style="width:${pct}%"></i></i>`;
    };
    const pMax = cap(u.plan.projects);
    const mMax = cap(u.plan.members);
    box.innerHTML = `
      <p><strong>${esc(u.plan.name)}</strong> <span class="muted small">· ${u.plan.price ? `$${u.plan.price}/month` : 'Free'}</span></p>
      <div class="plan-row"><span class="small">Active projects you lead</span><span class="small muted">${u.active_projects} of ${esc(u.plan.projects)}</span></div>${bar(u.active_projects, pMax)}
      ${u.projects
        .map((p) => `<div class="plan-row"><span class="small">${esc(p.name)} team</span><span class="small muted">${p.members} of ${esc(u.plan.members)} people</span></div>${bar(p.members, mMax)}`)
        .join('')}
      <p class="tiny muted mt-12">Finished projects don’t count towards your project limit.${u.plan.id !== 'plus' ? ' Paid plans are coming soon.' : ''}</p>`;
  } catch (err) {
    box.innerHTML = '';
  }
}

render();
