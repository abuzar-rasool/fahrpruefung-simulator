import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.join(import.meta.dirname, '..', '..', 'dist');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

export const GAME = 'drive.html';
export const POLL = { polling: 100, timeout: 90000 };

export function serve(root = ROOT, cache = 'no-store') {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': cache,
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) =>
    server.listen(0, '127.0.0.1', () =>
      ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() }),
    ),
  );
}

export const publicAddress = (url) => url.replace('127.0.0.1', 'glowlane.localhost');

const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find((p) => fs.existsSync(p));

export async function browser({ ignoreDefaultArgs = [] } = {}) {
  return chromium.launch({
    headless: true,
    ignoreDefaultArgs,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
    ],
  });
}

export async function waitFor(page, fn, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn).catch(() => false)) return;
    await page.waitForTimeout(100);
  }
  throw new Error('timed out waiting for ' + fn);
}

export async function openGame(br, url, query = '?nointro&seed=7', init = null) {
  const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
  if (init) await page.addInitScript(init);
  page.setDefaultTimeout(POLL.timeout);
  const errors = [];
  const failed = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(r.status() + ' ' + r.url());
  });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + GAME + query);
  await waitFor(page, () => !!window.renderer && document.documentElement.dataset.boot === 'ready', 120000);
  return { page, errors, failed, requests };
}
