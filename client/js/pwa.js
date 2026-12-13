// Atelier as an app on your phone: installing it, and push notifications.
//
// - Android (and Chrome/Edge on computers) can install straight from a button.
// - iPhones install from Safari's Share menu (Add to Home Screen); we show how, step by step.
//   iPhones only allow notifications once Atelier is on the Home Screen.
// - Notifications are turned on from a button (browsers only ask after a tap).
import { api } from './api.js';
import { icon } from './icons.js';
import { toast } from './ui.js';

const ua = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isPhone = () => matchMedia('(max-width: 760px)').matches;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  window.dispatchEvent(new Event('atelier:installable'));
});
window.addEventListener('appinstalled', () => {
  installEvent = null;
  hideBanner();
  toast('Atelier is on your home screen');
});

let swReady = null;
export function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  if (!swReady) {
    swReady = navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(() => navigator.serviceWorker.ready).catch(() => null);
  }
  return swReady;
}

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const deviceName = () =>
  (isIOS ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Browser') + (isStandalone() ? ' app' : '');

/** 'unsupported' | 'ios-install-first' | 'blocked' | 'off' | 'on' */
export async function pushState() {
  if (isIOS && !isStandalone()) return 'ios-install-first';
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await registerSW();
  const sub = reg && (await reg.pushManager.getSubscription());
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

export async function enablePush() {
  if (!pushSupported()) throw new Error('This browser can’t show notifications.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Notifications are blocked. Allow them in your browser or phone settings, then try again.' : 'Notifications weren’t turned on.');
  const reg = await registerSW();
  if (!reg) throw new Error('Couldn’t set up notifications on this device.');
  const { key } = await api.get('/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  await api.post('/push/subscribe', { subscription: sub.toJSON(), device: deviceName() });
  return true;
}

export async function disablePush() {
  const reg = await registerSW();
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) {
    await api.post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}

// Already allowed on this device: make sure the server still knows where to deliver.
async function syncPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted' || sessionStorage.getItem('atelier.pushSynced')) return;
    const reg = await registerSW();
    const sub = reg && (await reg.pushManager.getSubscription());
    if (sub) {
      await api.post('/push/subscribe', { subscription: sub.toJSON(), device: deviceName() });
      sessionStorage.setItem('atelier.pushSynced', '1');
    }
  } catch {}
}

export function canInstallNow() {
  return !!installEvent;
}
export async function installNow() {
  if (!installEvent) return false;
  installEvent.prompt();
  const { outcome } = await installEvent.userChoice.catch(() => ({ outcome: 'dismissed' }));
  installEvent = null;
  return outcome === 'accepted';
}

// ---------- Gentle prompts (phones) ----------
const SNOOZE_DAYS = 10;
const snoozed = (k) => {
  try {
    const t = Number(localStorage.getItem(k) || 0);
    return t && Date.now() - t < SNOOZE_DAYS * 864e5;
  } catch {
    return true;
  }
};
const snooze = (k) => {
  try {
    localStorage.setItem(k, String(Date.now()));
  } catch {}
};

let bannerEl = null;
function hideBanner() {
  if (!bannerEl) return;
  const el = bannerEl;
  bannerEl = null;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 300);
}
function banner({ ic, title, text, cta, onCta, snoozeKey }) {
  hideBanner();
  const el = document.createElement('div');
  el.className = 'app-banner';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', title);
  el.innerHTML = `<span class="ab-ic">${ic}</span>
    <span class="ab-text"><strong>${title}</strong><span>${text}</span></span>
    <button type="button" class="ab-cta">${cta}</button>
    <button type="button" class="ab-x" aria-label="Not now">${icon('x', 'icon-sm')}</button>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  bannerEl = el;
  el.querySelector('.ab-x').addEventListener('click', () => {
    snooze(snoozeKey);
    hideBanner();
  });
  el.querySelector('.ab-cta').addEventListener('click', async () => {
    try {
      await onCta();
    } catch (e) {
      toast(e.message || 'Something went wrong');
    }
  });
}

export function showIOSGuide() {
  hideBanner();
  const back = document.createElement('div');
  back.className = 'ios-guide-back';
  back.innerHTML = `<div class="ios-guide" role="dialog" aria-label="Add Atelier to your Home Screen">
    <img src="/assets/app/icon-192.png" alt="" class="ig-icon">
    <h2>Add Atelier to your Home Screen</h2>
    <p>It opens full screen like an app, and can notify you about messages and calls.</p>
    <ol>
      <li><span class="ig-n">1</span><span>Tap the <strong>Share</strong> button ${icon('iosShare', 'icon-sm')} at the bottom of Safari. (Using Chrome? It's at the top, next to the address.)</span></li>
      <li><span class="ig-n">2</span><span>Scroll down and tap <strong>Add to Home Screen</strong>.</span></li>
      <li><span class="ig-n">3</span><span>Tap <strong>Add</strong>, then open Atelier from your Home Screen.</span></li>
      <li><span class="ig-n">4</span><span>Turn on notifications when Atelier asks.</span></li>
    </ol>
    <button type="button" class="btn btn-dark ig-done">Got it</button>
  </div>`;
  document.body.appendChild(back);
  requestAnimationFrame(() => back.classList.add('in'));
  const close = () => {
    back.classList.remove('in');
    setTimeout(() => back.remove(), 300);
  };
  back.addEventListener('click', (e) => (e.target === back || e.target.closest('.ig-done')) && close());
}

async function maybePrompt() {
  if (!isPhone() || document.querySelector('.app-banner, .modal-backdrop')) return;
  // 1. Not installed yet: suggest it (after a couple of visits, and not too often).
  if (!isStandalone()) {
    const visits = Number(localStorage.getItem('atelier.visits') || 0);
    if (visits < 2 || snoozed('atelier.installSnooze')) return;
    if (isIOS) {
      return banner({
        ic: `<img src="/assets/app/icon-192.png" alt="">`,
        title: 'Get the Atelier app',
        text: 'Add it to your Home Screen for full screen and notifications.',
        cta: 'Show me',
        snoozeKey: 'atelier.installSnooze',
        onCta: showIOSGuide,
      });
    }
    if (canInstallNow()) {
      return banner({
        ic: `<img src="/assets/app/icon-192.png" alt="">`,
        title: 'Get the Atelier app',
        text: 'Install it for full screen, faster opening and notifications.',
        cta: 'Install',
        snoozeKey: 'atelier.installSnooze',
        onCta: async () => {
          if (await installNow()) hideBanner();
        },
      });
    }
  }
  // 2. Notifications not on yet: ask with a button (browsers only ask after a tap).
  const state = await pushState();
  if (state !== 'off' || snoozed('atelier.pushSnooze')) return;
  banner({
    ic: icon('bell'),
    title: 'Turn on notifications',
    text: 'Get messages and calls even when Atelier is closed.',
    cta: 'Turn on',
    snoozeKey: 'atelier.pushSnooze',
    onCta: async () => {
      await enablePush();
      hideBanner();
      toast('Notifications are on');
    },
  });
}

export function initPWA(user) {
  registerSW();
  if (!user) return;
  try {
    if (!sessionStorage.getItem('atelier.visitCounted')) {
      sessionStorage.setItem('atelier.visitCounted', '1');
      localStorage.setItem('atelier.visits', String(Number(localStorage.getItem('atelier.visits') || 0) + 1));
    }
  } catch {}
  syncPush();
  if (!window.__pwaPrompted) {
    window.__pwaPrompted = true;
    setTimeout(maybePrompt, 2500);
  }
  window.addEventListener('atelier:installable', () => setTimeout(maybePrompt, 800), { once: true });
}
