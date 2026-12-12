// Keyboard (arrows / WASD / space) and swipe input, mapped to
// left, right, up, down, pause and confirm actions.
const KEYS = {
  arrowleft: 'left', a: 'left',
  arrowright: 'right', d: 'right',
  arrowup: 'up', w: 'up', ' ': 'up',
  arrowdown: 'down', s: 'down',
  p: 'pause', escape: 'pause',
  enter: 'confirm',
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
  let sx = 0, sy = 0, active = false;
  const MIN = 28;
  window.addEventListener('touchstart', (e) => {
    // A touch on a menu panel must scroll it, not steer: swipes only count on the game itself.
    if (e.target.closest('button, a, input, select, label, textarea, .screen')) { active = false; return; }
    const t = e.changedTouches[0];
    sx = t.clientX; sy = t.clientY; active = true;
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (!active) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < MIN) return;
    active = false;
    if (Math.abs(dx) > Math.abs(dy)) handlers(dx < 0 ? 'left' : 'right', 'swipe');
    else handlers(dy < 0 ? 'up' : 'down', 'swipe');
  }, { passive: false });
  window.addEventListener('touchend', () => { active = false; }, { passive: true });
}
