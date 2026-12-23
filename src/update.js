// Getting a new version onto the phone. sw.js does the storing and checking; this is the page's side.
//
// The home-screen app checks for a new version when it opens and whenever it comes back to the front.
// A new version downloads in the background and waits; the player gets an "Update ready" button, or it
// applies on the next launch. Saves live in localStorage, which updates never touch.
//
// "Update now" does not swap the workers: the one that runs serves the new version's files from then on, and
// the page loads again. The new worker takes over once the game has been closed (sw.js says why).
import { APP_VERSION } from './config.js';

const $ = (id) => document.getElementById(id);
const boot = window.buoyBoot;                 // launch notes, kept by the script at the top of index.html
const sw = navigator.serviceWorker;
const SWITCH_WAIT = 20000;
let waiting = null, waitingName = '', reloading = false, bootTimer = 0, onOffer = () => {}, retries = 0;

boot?.step('code', APP_VERSION);

export function showBar(calm) { $('updateBar').classList.toggle('hidden', !(waiting && calm)); }

function ask(worker, message, ms = 5000) {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data);
    worker.postMessage(message, [ch.port2]);
    setTimeout(() => resolve(null), ms);
  });
}
// True once the worker has taken over. False if it still waits after SWITCH_WAIT: a reload would then meet
// the switch half way, and Chrome can leave the page blank.
function activated(worker) {
  return new Promise((resolve) => {
    const look = () => { if (worker.state === 'activated') resolve(true); };
    worker.addEventListener('statechange', look);
    look();
    setTimeout(() => resolve(worker.state !== 'installed'), SWITCH_WAIT);
  });
}
function reload() {
  if (reloading) return;
  reloading = true;
  location.reload();
}

async function apply() {
  const worker = waiting, btn = $('updateBtn');
  if (!worker || btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Updating…';
  if (await ask(worker, { type: 'ready' }) !== true) {      // files missing, or the worker does not answer
    btn.disabled = false;
    btn.textContent = 'Try again';
    return;
  }
  clearTimeout(bootTimer);
  boot?.tapped();
  if (await ask(sw.controller, { type: 'use', name: waitingName }) === true) { reload(); return; }
  // A worker that does not know 'use': swap.
  worker.postMessage({ type: 'skipWaiting' });
  if (await activated(worker)) reload();
  else btn.textContent = 'Close and reopen the game';
}

// Not the version that already runs (its worker waits until the game is closed), nor one the player went back from.
async function offer(worker) {
  const name = await ask(worker, { type: 'offer' });
  if (name === '' || name === `buoy-runner-${APP_VERSION}`) return;
  waiting = worker; waitingName = name || '';
  onOffer();
}

export function start(onUpdate) {
  onOffer = onUpdate;
  $('updateBtn').onclick = apply;
  if (!sw) return;
  const hadController = !!sw.controller;
  // Another open copy of the game switched the version: follow it.
  sw.addEventListener('controllerchange', async () => {
    if (!hadController || !sw.controller) return;           // first install: nothing to reload
    await activated(sw.controller);
    if (await ask(sw.controller, { type: 'serves' }) !== `buoy-runner-${APP_VERSION}`) reload();
  });
  // updateViaCache 'none': sw.js itself never comes from the browser's HTTP cache.
  sw.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => { /* offline: try again later */ });
    const watch = (worker) => worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && sw.controller) offer(worker);
      // Thrown away while installing: the server was still handing out old files. Look again soon.
      if (worker.state === 'redundant' && worker !== waiting && retries < 3) setTimeout(check, 60000 * ++retries);
    });
    if (reg.waiting && sw.controller) offer(reg.waiting);
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    check();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch((err) => console.warn('Service worker not registered', err));
}

// The menu is up. A few seconds later the version counts as good, and sw.js drops the older copy.
export function booted() {
  boot?.step('menu', APP_VERSION);
  bootTimer = setTimeout(() => {
    if (!boot || boot.log.now.step === 'menu') sw?.controller?.postMessage({ type: 'booted', version: APP_VERSION });
  }, 3000);
}

// Version line in Settings: the code that runs, the offline copy the service worker holds, how long the
// last update took to open, and the last launch that never reached the menu.
const STEPS = { page: 'before the styles loaded', styles: 'before the game code ran', code: 'while the game was loading' };
export async function showVersion() {
  const parts = [`Version ${APP_VERSION}`];
  const line = $('versionLine'), log = boot?.log || {};
  if (log.update) parts.push(`last update opened in ${(log.update.ms / 1000).toFixed(1)} s`);
  if (log.failed) {
    const when = new Date(log.failed.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    parts.push(`launch on ${when} stopped ${STEPS[log.failed.step] || ''}${log.failed.error ? `: ${log.failed.error}` : ''}`);
  }
  line.textContent = parts.join(' · ');
  if (!sw?.controller) return;
  const onMsg = (e) => {
    if (e.data?.type !== 'version') return;
    sw.removeEventListener('message', onMsg);
    parts.splice(1, 0, `offline copy ${String(e.data.version).replace('buoy-runner-', '')}`);
    line.textContent = parts.join(' · ');
  };
  sw.addEventListener('message', onMsg);
  sw.controller.postMessage('version');
}
