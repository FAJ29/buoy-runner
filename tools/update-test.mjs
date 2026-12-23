// Update test: puts one release on a (headless) phone, publishes the next one, and breaks things on the way.
//
// Run:  node tools/update-test.mjs                      this checkout updates to itself
//       node tools/update-test.mjs --old DIR            updates from the release in DIR (for example main)
//       node tools/update-test.mjs --old DIR --new DIR  tests DIR's own update path
//       node tools/update-test.mjs --webkit             the same in WebKitGTK (tools/webkit-page.mjs)
//       node tools/update-test.mjs --stress 200         updates again and again for 200 s and counts stalled switches
// Needs Playwright. CHROME=/path/to/chrome to use another browser. ONLY=name runs one case.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? path.resolve(process.argv[i + 1]) : HERE; };
const OLD = arg('--old'), NEW = arg('--new');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'buoy-update-'));

// A release: a copy of the game with its own number, changed by `edit`, then stamped like a real one.
function release(from, n, edit = () => {}) {
  const dir = path.join(TMP, `r${n}-${fs.readdirSync(TMP).length}`);
  for (const d of ['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', 'src', 'vendor', 'assets', 'tools']) fs.cpSync(path.join(from, d), path.join(dir, d), { recursive: true });
  const patch = (f, fn) => fs.writeFileSync(path.join(dir, f), fn(fs.readFileSync(path.join(dir, f), 'utf8')));
  patch('sw.js', (s) => s.replace(/buoy-runner-v\d+'/, `buoy-runner-v${n}'`));
  patch('src/config.js', (s) => s.replace(/APP_VERSION = 'v\d+'/, `APP_VERSION = 'v${n}'`).replace(/url: 'https:[^']*'/, "url: ''"));   // no leaderboard calls from a test
  edit(patch);
  if (fs.existsSync(path.join(dir, 'tools/stamp.mjs'))) execFileSync('node', [path.join(dir, 'tools/stamp.mjs'), `v${n}`]);
  return dir;
}
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', webmanifest: 'application/json', png: 'image/png', woff2: 'font/woff2', glb: 'model/gltf-binary' };
// Pages stand-in: `dir` is the live release; `fault(path)` may return 'hang' or another folder to serve from.
async function site(dir) {
  const s = { dir, fault: () => null };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = s.fault(p);
    if (f === 'hang') return;
    fs.readFile(path.join(f || s.dir, p), (err, data) => {
      res.writeHead(err ? 404 : 200, { 'Content-Type': MIME[p.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'max-age=600' });
      res.end(err ? '' : data);
    });
  });
  await new Promise((r) => server.listen(0, r));
  s.url = `http://localhost:${server.address().port}/`;
  s.close = () => { server.closeAllConnections(); server.close(); };
  return s;
}

const T = 40000;
const atMenu = (page, v) => page.waitForFunction((want) => document.getElementById('menu')?.classList.contains('show') || document.getElementById('welcome')?.classList.contains('show')
  ? import('./src/config.js').then((m) => m.APP_VERSION === want) : false, v, { timeout: T, polling: 250 });
const offered = (page) => page.waitForFunction(() => !document.getElementById('updateBar').classList.contains('hidden'), null, { timeout: T, polling: 250 });
const check = (page) => page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update().catch(() => {}); });
// Taps "Update now" and waits until the page has really been replaced.
async function tapUpdate(page) {
  await page.evaluate(() => { window.before = true; document.getElementById('updateBtn').click(); });
  await page.waitForFunction(() => !window.before, null, { timeout: T, polling: 100 });
}
const settled = (page) => page.waitForFunction(async () => !(await navigator.serviceWorker.getRegistration()).installing, null, { timeout: T, polling: 250 });
const cacheNames = (page) => page.evaluate(() => caches.keys());
async function install(page, s, v) {
  await page.goto(s.url);
  await atMenu(page, v);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', null, { timeout: T, polling: 250 });
  await page.evaluate(() => localStorage.setItem('test.save', 'kept'));
}
// The usual phone: the game was opened from its offline copy, minutes before the update. Every file of the
// old version is then still in the browser's memory, and none of it may end up in the new one.
async function reopen(page, v) { await page.reload(); await atMenu(page, v); }
// The player closes the game and opens it again. With no page left, a waiting worker takes over.
async function closeAndOpen(page, s, v) {
  await page.goto('about:blank');
  await page.waitForTimeout(1500);
  await page.goto(s.url);
  await atMenu(page, v);
}
const worker = (page) => page.evaluate(() => new Promise((r) => {
  const ch = new MessageChannel();
  ch.port1.onmessage = (e) => r(e.data);
  navigator.serviceWorker.controller.postMessage({ type: 'worker' }, [ch.port2]);
  setTimeout(() => r(null), 5000);
}));
const assert = (ok, m) => { if (!ok) throw new Error(m); };

const cases = {
  async 'normal update'(page) {
    const mark = (n, dir) => (patch) => { for (const f of fs.readdirSync(path.join(dir, 'src'))) if (f !== 'update.js') patch(`src/${f}`, (t) => `${t}\n(window.ran = window.ran || {})['${f}'] = ${n};\n`); };
    const s = await site(release(OLD, 901, mark(901, OLD)));
    await install(page, s, 'v901');
    await reopen(page, 'v901');
    s.dir = release(NEW, 902, mark(902, NEW));
    await check(page); await offered(page); await tapUpdate(page);
    await page.waitForFunction(() => document.getElementById('welcome')?.classList.contains('show') || document.getElementById('menu')?.classList.contains('show'), null, { timeout: T, polling: 250 });
    const stale = await page.evaluate(() => Object.keys(window.ran).filter((f) => window.ran[f] !== 902));
    assert(!stale.length, `files of the old version still running: ${stale.join(' ')}`);
    assert(await page.evaluate(() => localStorage.getItem('test.save')) === 'kept', 'save lost');
    await closeAndOpen(page, s, 'v902');
    assert(await worker(page) === 'buoy-runner-v902', `the worker is still ${await worker(page)}`);
    assert(await page.evaluate(() => document.getElementById('updateBar').classList.contains('hidden')), 'the version that runs is offered again');
    await page.waitForTimeout(4500);
    const names = await cacheNames(page);
    assert(names.join() === 'buoy-runner-v902', `copies left: ${names}`);
    return s;
  },
  // Pages can serve the new sw.js while a file next to it is still the old one.
  async 'half-published release'(page) {
    const old = release(OLD, 901);
    const s = await site(old);
    await install(page, s, 'v901');
    s.dir = release(NEW, 902, (patch) => {
      patch('src/config.js', (t) => t + '\nexport const ADDED = 1;\n');
      patch('src/main.js', (t) => `import { ADDED } from './config.js';\n${t}\nwindow.added = ADDED;\n`);
    });
    s.fault = (p) => (p === '/src/config.js' ? old : null);
    await check(page);
    await settled(page);
    await page.waitForTimeout(500);
    if (await page.evaluate(() => !document.getElementById('updateBar').classList.contains('hidden'))) await tapUpdate(page);
    else await page.reload();
    await atMenu(page, 'v901');
    s.fault = () => null;
    await check(page); await offered(page); await tapUpdate(page);
    await atMenu(page, 'v902');
    return s;
  },
  // The page talks to the old worker during the tap. That once stalled the swap of the workers, and every page
  // stayed blank after it. Two updates in a row, with the game open all the time.
  async 'old worker is busy at the tap'(page) {
    const s = await site(release(OLD, 901));
    await install(page, s, 'v901');
    for (const v of [902, 903]) {
      s.dir = release(NEW, v);
      await check(page); await offered(page);
      await page.evaluate(() => {
        const w = navigator.serviceWorker.controller, end = performance.now() + 1500;
        document.getElementById('updateBtn').addEventListener('click', function talk() { w.postMessage('version'); if (performance.now() < end) setTimeout(talk, 4); });
      });
      await tapUpdate(page);
      await atMenu(page, `v${v}`);
    }
    await closeAndOpen(page, s, 'v903');
    return s;
  },
  // A slow phone: the player opens the game again during the switch. The old worker answers for the page, and the
  // new one takes over before the scripts load.
  async 'new version takes over mid-load'(page) {
    const s = await site(release(OLD, 901, (patch) => patch('index.html', (t) => t.replace('<script type="module" src="src/main.js"></script>',
      `<script>setTimeout(() => { const m = document.createElement('script'); m.type = 'module'; m.src = 'src/main.js'; document.body.append(m); }, 3000);</script>`))));
    await install(page, s, 'v901');
    // The new worker waits with the switch until the page of the old version is loading again.
    s.dir = release(NEW, 902, (patch) => patch('sw.js', (t) => {
      const out = t.replace(/  if \(type === 'skipWaiting'\).*\n/, `  if (type === 'skipWaiting') event.waitUntil((async () => {
        for (let i = 0; i < 100; i++) { await wait(100); const c = await self.clients.matchAll({ includeUncontrolled: true }); if (c.length && c.every((x) => x.id !== event.source.id)) break; }
        await wait(300); self.skipWaiting();
      })());\n`);
      assert(out !== t, 'sw.js has no skipWaiting line to change');
      return out;
    }));
    await check(page); await offered(page);
    // As a page up to v72 does it: the new worker has to take over at once.
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).waiting.postMessage({ type: 'skipWaiting' }));
    await page.reload();
    await atMenu(page, 'v902');
    assert(await page.evaluate(() => document.documentElement.dataset.version) === 'v902', 'new code runs on the old page');
    return s;
  },
  async 'broken release: go back, then get the fix'(page) {
    const s = await site(release(OLD, 901));
    await install(page, s, 'v901');
    s.dir = release(NEW, 902, (patch) => patch('src/main.js', (t) => `throw new Error('broken on purpose');\n${t}`));
    await check(page); await offered(page); await tapUpdate(page);
    await page.waitForSelector('#backBtn2', { timeout: 30000 });
    await page.click('#backBtn2');
    await atMenu(page, 'v901');
    await page.reload();                                   // and it stays there
    await atMenu(page, 'v901');
    await closeAndOpen(page, s, 'v901');                   // also under the new version's own worker
    await page.waitForTimeout(3000);
    assert(await page.evaluate(() => document.getElementById('updateBar').classList.contains('hidden')), 'the broken version is offered again');
    s.dir = release(NEW, 903);
    await check(page); await offered(page); await tapUpdate(page);
    await atMenu(page, 'v903');
    await closeAndOpen(page, s, 'v903');
    return s;
  },
  async 'stylesheet never arrives'(page) {
    const s = await site(release(NEW, 902));
    s.fault = (p) => (p === '/styles.css' ? 'hang' : null);
    await page.goto(s.url, { waitUntil: 'commit' });
    await page.waitForSelector('#repairBtn', { timeout: T });
    await page.waitForFunction(() => performance.getEntriesByType('paint').length > 0, null, { timeout: 5000, polling: 250 });
    await page.waitForTimeout(5000);
    assert(await page.evaluate(() => !!document.getElementById('repairBtn')), 'the card left before the styles came');
    return s;
  },
  async 'stylesheet is only slow'(page) {
    const s = await site(release(NEW, 902));
    let asked = 0;
    s.fault = (p) => (p === '/styles.css' && !asked++ ? 'hang' : null);     // the second request is answered
    await page.goto(s.url, { waitUntil: 'commit' });
    await atMenu(page, 'v902');
    await page.waitForFunction(() => !document.getElementById('rescue') && getComputedStyle(document.getElementById('game')).position === 'fixed', null, { timeout: 15000, polling: 250 });
    return s;
  },
  // Stands in for a phone whose storage stops answering: every cache lookup of the worker hangs.
  async 'offline copy stops answering'(page) {
    const s = await site(release(NEW, 902, (patch) => patch('sw.js', (t) => t +
      "\nself.addEventListener('message', (e) => { if (e.data === 'hang') CacheStorage.prototype.open = () => new Promise(() => {}); });\n")));
    await install(page, s, 'v902');
    await page.evaluate(() => navigator.serviceWorker.controller.postMessage('hang'));
    await page.waitForTimeout(300);
    await page.reload();
    await atMenu(page, 'v902');
    assert(await page.evaluate(() => performance.now()) > 4000, 'the lookups did not hang');
    return s;
  },
  // Storage that wakes up slowly, and no network: the first lookup takes 6 s and the others 1.5 s, each longer than
  // the worker waits for it. The slow copy must still open.
  async 'offline copy is slow and no network'(page) {
    const s = await site(release(NEW, 902, (patch) => patch('sw.js', (t) => t +
      "\nself.addEventListener('message', (e) => { if (e.data !== 'slow') return; const open = CacheStorage.prototype.open; let ms = 6000;" +
      " CacheStorage.prototype.open = async function (n) { const t = ms; ms = 1500; await wait(t); return open.call(this, n); }; self.fetch = async () => { throw new TypeError('no network'); }; });\n")));
    await install(page, s, 'v902');
    await page.evaluate(() => navigator.serviceWorker.controller.postMessage('slow'));
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: 'commit', timeout: 60000 });
    await atMenu(page, 'v902');
    return s;
  },
  async 'offline copy gone and no network'(page) {
    const s = await site(release(NEW, 902));
    await install(page, s, 'v902');
    await page.evaluate(async () => { for (const k of await caches.keys()) await caches.delete(k); });
    s.fault = () => 'hang';
    await page.reload({ waitUntil: 'commit', timeout: 45000 });
    await page.waitForSelector('#repair', { timeout: 5000 });
    return s;
  },
};

// A clean phone for each case.
let newPage;
if (process.argv.includes('--webkit')) newPage = (await import('./webkit-page.mjs')).webkitPage;
else {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
  newPage = async () => (await browser.newContext({ viewport: { width: 200, height: 432 } })).newPage();
}
// A stalled switch depends on hundredths of a second, so one update proves nothing. Half of these go from OLD to
// NEW, half from NEW to NEW. Before v71 about 1 in 5 stalled when two of these ran at once on 4 cores.
if (process.argv.includes('--stress')) {
  const end = Date.now() + Number(process.argv[process.argv.indexOf('--stress') + 1]) * 1000;
  let done = 0, stalled = 0;
  await Promise.all([1, 2, 3].map(async () => {
    while (Date.now() < end) {
      const page = await newPage(), s = await site(release(OLD, 901));
      let at = 'first install';
      try {
        await install(page, s, 'v901');
        for (const v of [902, 903]) {
          s.dir = release(NEW, v);
          at = `v${v}: offer`; await check(page); await offered(page);
          at = `v${v}: switch`; await tapUpdate(page);
          at = `v${v}: menu`; await atMenu(page, `v${v}`);
          done++;
        }
      } catch (e) { stalled++; console.log(`FAIL  ${at}: ${e.message.split('\n')[0]}`); }
      s.close();
      await Promise.race([page.close(), new Promise((r) => setTimeout(r, 3000))]);      // a blank page may not close
    }
  }));
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${done} updates, ${stalled} stalled`);
  process.exit(stalled ? 1 : 0);
}
let bad = 0;
const todo = Object.entries(cases).filter(([n]) => !process.env.ONLY || n.includes(process.env.ONLY));
async function runCase([name, run]) {
  const page = await newPage();
  const t = Date.now();
  let s;
  try { s = await run(page); console.log(`ok    ${name} (${((Date.now() - t) / 1000).toFixed(0)} s)`); }
  catch (e) {
    bad++;
    const at = e.stack.match(/update-test\.mjs:(\d+)/g)?.join(' ') || '';
    const seen = await Promise.race([page.evaluate(() => document.documentElement.innerText.slice(0, 200)).catch(() => ''), new Promise((r) => setTimeout(r, 3000, 'no answer'))]);
    console.log(`FAIL  ${name}: ${e.message.split('\n')[0]} ${at}\n      on screen: ${seen}`);
  }
  s?.close();
  await page.close();
}
// Three at a time: the 3D scene is drawn in software here, and more would only slow each other down.
await Promise.all([1, 2, 3].map(async () => { while (todo.length) await runCase(todo.shift()); }));
fs.rmSync(TMP, { recursive: true, force: true });
console.log(bad ? `\n${bad} case(s) failed` : '\nall updates safe');
process.exit(bad ? 1 : 0);
