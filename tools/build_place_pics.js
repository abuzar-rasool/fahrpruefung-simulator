import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { GAME, browser as launchBrowser, serve, waitFor } from '../test/helpers/browser.js';
import { CITIES } from '../js/data/cities.js';
import { REAL_TOWNS, TOWN_STYLES } from '../js/core/map.js';

const ROOT = path.join(import.meta.dirname, '..');
const BRAND = path.join(ROOT, 'public', 'brand');
const VIEW = { width: 1920, height: 1080 };
const OUT = { width: 1600, height: 900 };
const MAX_BYTES = 110000;
const SETTLE_MS = 6000;
const RANDOM_SEED = 1;
const SEED = 7;

const styleSeed = (index) => {
  const count = Object.keys(TOWN_STYLES).length;
  for (let seed = SEED; ; seed++) if ((Math.imul(seed, 2654435761) >>> 0) % count === index) return seed;
};
const PLACES = {
  ...Object.fromEntries(REAL_TOWNS.map((t) => [t.id, `town=${t.id}&seed=${SEED}`])),
  ...Object.fromEntries(CITIES.map((c) => [c.id, `town=${c.id}&city=1&seed=${SEED}`])),
  ...Object.fromEntries(Object.keys(TOWN_STYLES).map((id, i) => [id, `seed=${styleSeed(i)}`])),
};

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : process.argv[i + 1];
}

function distDir() {
  const dir = path.resolve(argValue('--dist') || path.join(ROOT, 'dist'));
  if (!fs.existsSync(path.join(dir, 'index.html'))) execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  return dir;
}

async function openPlace(br, url, query) {
  const context = await br.newContext({ viewport: VIEW, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(240000);
  await page.addInitScript((start) => {
    let a = start;
    Math.random = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, RANDOM_SEED);
  page.on('pageerror', (e) => console.warn('page error:', String(e)));
  await page.goto(`${url}${GAME}?${query}&time=tag&weather=klar&mute&debug`);
  await waitFor(
    page,
    () => globalThis.document.documentElement.dataset.boot === 'ready' && !!globalThis.ATTRACT?.on,
    240000,
  );
  await page.waitForTimeout(SETTLE_MS);
  return { page, context };
}

async function openingShot(page) {
  const url = await page.evaluate(() => {
    const { ATTRACT, SIM, render, renderer, startSimDrive } = globalThis;
    startSimDrive('demo', true);
    SIM.state = 'menu';
    Object.assign(ATTRACT, { seconds: 1e6, t: 5e4, shot: 0 });
    render();
    render();
    return renderer.domElement.toDataURL('image/png');
  });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

async function encode(page, png) {
  const { data, quality } = await page.evaluate(
    async ({ src, limit, out }) => {
      const img = new globalThis.Image();
      img.src = src;
      await img.decode();
      const canvas = globalThis.document.createElement('canvas');
      canvas.width = out.width;
      canvas.height = out.height;
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, out.width, out.height);
      const blobAt = (q) => new Promise((ok) => canvas.toBlob(ok, 'image/webp', q));
      let lo = 0.3;
      let hi = 0.9;
      let best = await blobAt(lo);
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const blob = await blobAt(q);
        if (blob.size <= limit) {
          best = blob;
          lo = q;
        } else hi = q;
      }
      if (best.size > limit) throw new Error(`the picture stays above ${limit} bytes even at quality ${lo}`);
      const bytes = new Uint8Array(await best.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { data: btoa(bin), quality: Math.round(lo * 100) };
    },
    { src: 'data:image/png;base64,' + png.toString('base64'), limit: MAX_BYTES, out: OUT },
  );
  return { bytes: Buffer.from(data, 'base64'), quality };
}

const only = argValue('--only')?.split(',') || Object.keys(PLACES);
const server = await serve(distDir());
const br = await launchBrowser();
try {
  for (const id of only) {
    const { page, context } = await openPlace(br, server.url, PLACES[id]);
    const { bytes, quality } = await encode(page, await openingShot(page));
    const file = path.join(BRAND, `place-${id}.webp`);
    fs.writeFileSync(file, bytes);
    console.log(path.relative(ROOT, file), `${OUT.width}x${OUT.height}`, `q${quality}`, bytes.length, 'bytes');
    await context.close();
  }
} finally {
  await br.close();
  server.close();
}
