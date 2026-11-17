'use strict';
// Browser test helpers: a tiny static file server for the project folder and a headless Chrome/Chromium page
// that records page errors and failed requests. Uses installed Google Chrome when present, else Playwright's Chromium.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./sim');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.m4a': 'audio/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };

function serve(root = ROOT) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((p) => fs.existsSync(p));

async function browser() {
  const { chromium } = require('playwright');
  return chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || CHROME, args: ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}

// Polls a condition in the page with evaluate(). (page.waitForFunction needs 'unsafe-eval', which the game's
// Content Security Policy forbids; polling keeps the policy switched on during the tests.)
async function waitFor(page, fn, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await page.evaluate(fn).catch(() => false)) return; await page.waitForTimeout(100); }
  throw new Error('timed out waiting for ' + fn);
}

// A page that collects errors; wait until the 3D view is ready
async function openGame(br, url, query = '?nointro') {
  const page = await (await br.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errors = [], failed = [], requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(url + query);
  await waitFor(page, () => typeof renderer !== 'undefined' && !!renderer, 120000);
  return { page, errors, failed, requests };
}

module.exports = { serve, browser, openGame, waitFor };
