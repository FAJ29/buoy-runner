// A small stand-in for a Playwright page on WebKitGTK, the closest thing to Safari on Linux:
//   apt install webkit2gtk-driver xvfb
// Only what tools/update-test.mjs needs.
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSER = process.env.MINIBROWSER || '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser';
let next = 0;

export async function webkitPage() {
  const n = next++, port = 4500 + n, display = `:${90 + n}`;
  const env = { ...process.env, DISPLAY: display, GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1' };
  if (!fs.existsSync(BROWSER)) throw new Error(`no ${BROWSER}`);
  const x = spawn('Xvfb', [display, '-screen', '0', '500x900x24'], { stdio: 'ignore' });
  await sleep(800);
  const driver = spawn('WebKitWebDriver', [`--port=${port}`], { env, stdio: 'ignore' });
  await sleep(800);
  const call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body) });
    const { value } = await res.json();
    if (value?.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  };
  const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: {
    pageLoadStrategy: 'none', 'webkitgtk:browserOptions': { binary: BROWSER, args: ['--automation'] } } } });
  const at = `/session/${sessionId}`;
  await call('POST', `${at}/timeouts`, { script: 30000 });

  const page = {
    evaluate: async (fn, arg) => {
      const r = await call('POST', `${at}/execute/async`, { args: [arg ?? null],
        script: `const done = arguments[1]; Promise.resolve().then(() => (${fn})(arguments[0])).then((v) => done({ v }), (e) => done({ e: String(e) }));` });
      if (r?.e) throw new Error(r.e);
      return r?.v;
    },
    waitForTimeout: sleep,
    waitForFunction: async (fn, arg, { timeout = 30000, polling = 250 } = {}) => {
      const end = Date.now() + timeout;
      for (;;) {
        // The page may be between two documents: a failed look is a "not yet".
        if (await Promise.race([page.evaluate(fn, arg).catch(() => false), sleep(5000)])) return;
        if (Date.now() > end) throw new Error(`waitForFunction: Timeout ${timeout}ms exceeded.`);
        await sleep(polling);
      }
    },
    waitForSelector: (sel, o) => page.waitForFunction((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.width > 0; }, sel, o),
    click: (sel) => page.evaluate((s) => { document.querySelector(s).click(); }, sel),
    goto: (url) => call('POST', `${at}/url`, { url }),
    reload: async () => {
      await page.evaluate(() => { window.leaving = true; });
      await call('POST', `${at}/refresh`, {});
      await page.waitForFunction(() => !window.leaving && !!document.body, null, { timeout: 45000 });
    },
    screenshot: async ({ path }) => fs.writeFileSync(path, Buffer.from(await call('GET', `${at}/screenshot`), 'base64')),
    close: async () => { await Promise.race([call('DELETE', at).catch(() => {}), sleep(3000)]); driver.kill(); x.kill(); },
  };
  return page;
}
