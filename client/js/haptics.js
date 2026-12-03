// Haptic feedback for touch devices.
// Uses the Vibration API where it exists (Android browsers). On devices without it
// (desktop, iOS Safari) these calls do nothing; visual press states carry the feedback there.
// Respects "reduce motion" and a user toggle saved in Settings.

const PATTERNS = {
  tap: 6, // buttons, chips, toggles
  select: 10, // picking an item, switching tabs
  impact: 18, // dropping a node, completing a drag
  success: [12, 60, 18], // saved, approved, created
  warning: [20, 80, 20],
  error: [30, 60, 30, 60, 30],
};

const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
const reduce = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const hapticsEnabled = () => localStorage.getItem('atelier.haptics') !== '0';
export const setHaptics = (on) => localStorage.setItem('atelier.haptics', on ? '1' : '0');
export const hapticsSupported = () => canVibrate;

let lastTouch = 0;
export function haptic(kind = 'tap') {
  if (!canVibrate || !hapticsEnabled() || reduce()) return;
  // Only vibrate in response to touch; mouse users shouldn't get buzzes.
  if (Date.now() - lastTouch > 1500 && kind !== 'success' && kind !== 'error') return;
  try {
    navigator.vibrate(PATTERNS[kind] ?? PATTERNS.tap);
  } catch {
    /* ignore */
  }
}

// Global light tap on interactive controls when touched.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch') return;
      lastTouch = Date.now();
      const el = e.target.closest('.btn, .icon-btn, .chip, .tab, .sb-link, .menu-item, .task-card, .avatar-add, [data-haptic]');
      if (!el) return;
      haptic(el.matches('.tab, .menu-item, .sb-link') ? 'select' : 'tap');
    },
    { passive: true, capture: true }
  );
}
