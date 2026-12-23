// First import of main.js: does this code belong to the page it runs in?
//
// During an update the worker of the old version can still answer the page request while the new worker
// answers for the scripts. New code would then look for buttons that the old page does not have. The page
// carries its version (data-version, set by tools/stamp.mjs); pages before v70 carry none. When the two
// differ, load the page again: by now one worker answers for everything.
import { APP_VERSION } from './config.js';

const KEY = 'buoyRunner.mismatch', MAX = 2, WINDOW = 60000;

function mayReload() {
  try {
    const recent = JSON.parse(sessionStorage.getItem(KEY) || '[]').filter((t) => Date.now() - t < WINDOW);
    if (recent.length >= MAX) return false;           // reloading does not help: start anyway
    sessionStorage.setItem(KEY, JSON.stringify([...recent, Date.now()]));
    return true;
  } catch { return false; }                           // no storage: could not stop a loop
}

if (document.documentElement.dataset.version !== APP_VERSION && mayReload()) {
  location.reload();
  await new Promise(() => {});                        // main.js never starts on the wrong page
}
