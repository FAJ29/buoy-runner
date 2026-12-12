// App features from the browser platform: install, screen wake lock, fullscreen, protected
// storage, the icon badge, game controllers and the shareable score card.
// Every feature checks for support first, so a browser without it just skips it.

export const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);   // iPadOS reports itself as a Mac
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;

// ---------- haptics ----------
// Android vibrates through navigator.vibrate. iPhone has no vibrate, but toggling a switch-style
// checkbox makes a light tap (iOS 17.4 and later), so a hidden one is toggled instead.
let hapticLabel = null;
export function haptic(ms) {
  if (navigator.vibrate) { try { navigator.vibrate(ms); } catch { /* not allowed */ } return; }
  if (!isIOS) return;
  if (!hapticLabel) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = 'hapticSwitch';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    hapticLabel = document.createElement('label');
    hapticLabel.htmlFor = 'hapticSwitch';
    hapticLabel.setAttribute('aria-hidden', 'true');
    hapticLabel.style.cssText = 'position:fixed;left:-99px;top:-99px;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
    hapticLabel.appendChild(input);
    document.body.appendChild(hapticLabel);
  }
  hapticLabel.click();
}

// ---------- sound and the iPhone silent switch ----------
// 'ambient' mixes with the player's own music and obeys the silent switch; 'playback' is heard
// even with the switch on.
export function setAudioMode(loud) {
  try { if (navigator.audioSession) navigator.audioSession.type = loud ? 'playback' : 'ambient'; } catch { /* not supported */ }
}
export const hasAudioMode = () => !!navigator.audioSession;

// ---------- install ----------
let deferredPrompt = null;
export function initInstall(onChange) {
  window.addEventListener('beforeinstallprompt', (e) => {   // Android / desktop Chrome
    e.preventDefault();
    deferredPrompt = e;
    onChange();
  });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; onChange(); });
}
// 'prompt': one-tap install. 'ios': show the Add to Home Screen steps. null: nothing to offer.
export function installMode() {
  if (isStandalone()) return null;
  if (deferredPrompt) return 'prompt';
  if (isIOS) return 'ios';
  return null;
}
export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferredPrompt = null;
  return outcome === 'accepted';
}

// ---------- keep the screen awake during a run ----------
let lock = null, wantLock = false;
export async function keepAwake(on) {
  wantLock = on;
  if (!('wakeLock' in navigator)) return;
  if (on && !lock && document.visibilityState === 'visible') {
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } catch { lock = null; }
  } else if (!on && lock) {
    lock.release().catch(() => {});
    lock = null;
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wantLock) keepAwake(true); });

// ---------- fullscreen when playing from the browser on a phone (Android) ----------
export function goFullscreen() {
  if (isStandalone() || document.fullscreenElement || !document.fullscreenEnabled) return;
  if (!matchMedia('(pointer: coarse)').matches) return;     // desktop players keep their window
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

// ---------- protect saves from storage clean-up ----------
export async function protectStorage() {
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) return true;
    return (await navigator.storage?.persist?.()) || false;
  } catch { return false; }
}

// ---------- icon badge: "1" while today's Daily Run is waiting ----------
export function setDailyBadge(waiting) {
  if (!('setAppBadge' in navigator)) return;
  (waiting ? navigator.setAppBadge(1) : navigator.clearAppBadge()).catch(() => {});
}
// Tells the service worker which day's Daily Run was played, so a background check
// (Android, installed app) can put the badge back the next day.
export async function shareDailyWithWorker(date, played) {
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  reg?.active?.postMessage({ type: 'daily', date, played });
  if (reg && 'periodicSync' in reg) {
    try { await reg.periodicSync.register('daily-badge', { minInterval: 12 * 60 * 60 * 1000 }); } catch { /* not allowed */ }
  }
}
export const badgeNeedsPermission = () => isIOS && 'setAppBadge' in navigator && typeof Notification !== 'undefined';
export async function askBadgePermission() {
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission().catch(() => 'denied')) === 'granted';
}

// ---------- game controllers ----------
// Edge-triggered: one action per press. D-pad or left stick to move, A jump, B slide, Start pause.
const prev = new Map();
export function pollGamepads(send) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;
    const b = (i) => !!pad.buttons[i]?.pressed;
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    const now = {
      left: b(14) || ax < -0.55, right: b(15) || ax > 0.55,
      up: b(12) || b(0) || ay < -0.65, down: b(13) || b(1) || ay > 0.65,
      pause: b(9), confirm: b(0),
    };
    const was = prev.get(pad.index) || {};
    for (const k of ['left', 'right', 'up', 'down', 'pause', 'confirm']) if (now[k] && !was[k]) send(k);
    prev.set(pad.index, now);
  }
}

// ---------- score card ----------
// Draws a 1080x1350 picture: a snapshot of the game plus the score, for sharing to chats.
export async function scoreCard(glCanvas, renderNow, info) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#9fd8f2'); grad.addColorStop(1, '#2b8fb8');
  x.fillStyle = grad; x.fillRect(0, 0, W, H);
  renderNow();                                   // draw a fresh frame so the snapshot is not blank
  const sw = glCanvas.width, sh = glCanvas.height;
  const box = { w: W - 120, h: 760 };
  const s = Math.max(box.w / sw, box.h / sh);
  const cw = box.w / s, ch = box.h / s;
  x.save();
  x.beginPath();
  if (x.roundRect) x.roundRect(60, 200, box.w, box.h, 36); else x.rect(60, 200, box.w, box.h);
  x.clip();
  x.drawImage(glCanvas, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 60, 200, box.w, box.h);
  x.restore();
  x.textAlign = 'center';
  x.fillStyle = '#ff6a00';
  x.font = '900 96px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  x.fillText('Buoy Runner', W / 2, 140);
  x.fillStyle = '#ffffff';
  x.font = '900 150px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  x.fillText(String(info.score), W / 2, 1110);
  x.font = '700 48px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  x.fillText(`${info.distance} m · ${info.coins} coins · ${info.label}`, W / 2, 1190);
  x.font = '600 40px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  x.fillStyle = '#e8f7ff';
  x.fillText('Can you beat it?', W / 2, 1270);
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}
