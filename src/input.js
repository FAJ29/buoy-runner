// Keyboard (arrows / WASD / space), swipe and tap input, mapped to
// left, right, up, down, tap, pause and confirm actions.
const KEYS = {
  arrowleft: 'left', a: 'left',
  arrowright: 'right', d: 'right',
  arrowup: 'up', w: 'up', ' ': 'up',
  arrowdown: 'down', s: 'down',
  p: 'pause', escape: 'pause',
  enter: 'confirm',
  e: 'tap', f: 'tap',
};

export function bindInput(handlers) {
  window.addEventListener('keydown', (e) => {
    const action = KEYS[e.key.toLowerCase()];
    if (!action) return;
    if (e.target.closest && e.target.closest('button') && (action === 'confirm' || e.key === ' ')) return;
    e.preventDefault();
    if (e.repeat) return;
    handlers(action, 'key');
  });

  // Swipes fire as soon as the finger has moved far enough, not on release.
  // A tap is a touch that ends within TAP_MS without moving TAP_MOVE pixels. A swipe has already fired
  // (and switched the touch off) long before its finger lifts, so one touch is never both.
  let sx = 0, sy = 0, active = false, t0 = 0, moved = 0, lastTouch = -1e9;
  const MIN = 28, TAP_MS = 260, TAP_MOVE = 12;
  window.addEventListener('touchstart', (e) => {
    // A touch on a menu panel must scroll it, not steer: swipes only count on the game itself.
    if (e.target.closest('button, a, input, select, label, textarea, .screen')) { active = false; return; }
    const t = e.changedTouches[0];
    sx = t.clientX; sy = t.clientY; active = true; t0 = e.timeStamp; moved = 0; lastTouch = e.timeStamp;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!active) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    moved = Math.max(moved, Math.abs(dx), Math.abs(dy));
    if (moved < MIN) return;
    active = false;
    if (Math.abs(dx) > Math.abs(dy)) handlers(dx < 0 ? 'left' : 'right', 'swipe');
    else handlers(dy < 0 ? 'up' : 'down', 'swipe');
  }, { passive: false });
  window.addEventListener('touchend', (e) => {
    if (active && moved < TAP_MOVE && e.timeStamp - t0 < TAP_MS) handlers('tap', 'tap', sx, sy);
    active = false;
  }, { passive: true });
  window.addEventListener('touchcancel', () => { active = false; }, { passive: true });
  // Mouse: a click on the game itself.
  window.addEventListener('mousedown', (e) => {
    if (e.timeStamp - lastTouch < 1000) return;          // the mouse event a phone sends after a touch
    if (e.button !== 0 || e.target.closest('button, a, input, select, label, textarea, .screen')) return;
    handlers('tap', 'mouse', e.clientX, e.clientY);
  });
}
