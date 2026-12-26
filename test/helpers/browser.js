import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { followPages } from './page-code.js';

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

export const mapDrawn = () =>
  new Promise((done) => {
    let frames = 0;
    const next = () => (++frames > 4 ? done(frames) : requestAnimationFrame(next));
    requestAnimationFrame(next);
  });

export function serve(root = ROOT, cache = 'no-store', made = new Map(), port = 0) {
  const asked = [];
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    asked.push(rel);
    if (made.has(rel)) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': cache });
      res.end(made.get(rel));
      return;
    }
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
  return new Promise((ok, failed) => {
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () =>
      ok({ url: `http://127.0.0.1:${server.address().port}/`, asked, close: () => server.close() }),
    );
  });
}

export const publicAddress = (url) => url.replace('127.0.0.1', 'glowlane.localhost');

const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => fs.existsSync(p));

export const LOOK_AT_THE_PICTURE = [
  'graphics-loss.test.js',
  'joined-map-picture.test.js',
  'lighting-clear.test.js',
  'lighting-weather.test.js',
  'sign-plates.test.js',
  'webgpu.test.js',
];

function drawNothing() {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });
  for (const name of Object.getOwnPropertyNames(WebGL2RenderingContext.prototype))
    if (/^(draw(Arrays|Elements|Range)|clear$)/.test(name)) WebGL2RenderingContext.prototype[name] = () => {};
}

function withoutPictures(br) {
  const newContext = br.newContext.bind(br);
  br.newContext = async (options) => {
    const context = await newContext(options);
    await context.addInitScript(drawNothing);
    return context;
  };
  return br;
}

const ANGLE = { darwin: 'metal', win32: 'd3d11-warp' };

export async function browser({ ignoreDefaultArgs = [], picture = true, visible = false } = {}) {
  const br = await chromium.launch({
    headless: !visible,
    ignoreDefaultArgs,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (ANGLE[process.platform] || 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
    ],
  });
  followPages(br);
  const newContext = br.newContext.bind(br);
  br.newContext = (options) => newContext({ serviceWorkers: 'block', ...options });
  const plain = process.env.NO_PICTURE && !LOOK_AT_THE_PICTURE.includes(path.basename(process.argv[1] || ''));
  return plain || !picture ? withoutPictures(br) : br;
}

export async function waitFor(page, fn, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn).catch(() => false)) return;
    await page.waitForTimeout(100);
  }
  throw new Error('timed out waiting for ' + fn);
}

const GRAPHICS_FAULT = /THREE\.(WebGPURenderer|TSL)(?!.*WebGPU is not available)|WGSL|ShaderModule|RenderPipeline/;

export async function openGame(br, url, query = '?nointro&seed=7', init = null) {
  const page = await (await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' })).newPage();
  if (init) await page.addInitScript(init);
  page.setDefaultTimeout(POLL.timeout);
  const errors = [];
  const failed = [];
  const requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && GRAPHICS_FAULT.test(m.text())))
      errors.push(m.text().startsWith('Failed to load resource') ? `${m.text()}: ${m.location().url}` : m.text());
  });
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(r.status() + ' ' + r.url());
  });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + GAME + query);
  await waitFor(page, () => !!window.renderer && document.documentElement.dataset.boot === 'ready', 120000);
  await waitFor(page, () => document.documentElement.dataset.street === 'complete', 120000);
  return { page, errors, failed, requests };
}
