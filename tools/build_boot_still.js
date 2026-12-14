import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { browser as launchBrowser, serve, waitFor } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const BRAND = path.join(ROOT, 'public', 'brand');
const VIEW = { width: 1920, height: 1080 };
const OUT = { width: 1920, height: 1080 };
const LIMITS = { webp: 160000, jpeg: 220000 };
const SETTLE_MS = 3000;
const CLEAR_RADIUS = 60;
const RANDOM_SEED = 1;

const BLUE_HOUR = {
  zenith: [0.012, 0.03, 0.085],
  horizon: [0.09, 0.16, 0.27],
  fog: [0.05, 0.085, 0.15],
};
const GRADE = { gain: [0.88, 0.96, 1.1], leftFloor: 0.6, leftEnd: 0.45 };

const SHOTS = {
  offenbach: { cam: [-7.8, -3.2, 1.38], aim: [0.2, 0, 0.9], fov: 34, shift: 0.175 },
  kerb: { cam: [-6, -3, 1], aim: [10, 7, 2.6], fov: 50, shift: 0.1 },
  kerbWide: { cam: [-9, -4.6, 0.9], aim: [10, 4, 2.4], fov: 52, shift: 0 },
  street: { cam: [-14, -4.2, 1.8], aim: [12, 1.2, 1.4], fov: 38, shift: 0.12 },
  rise: { cam: [-18, -4.5, 3.2], aim: [10, 1, 1], fov: 34, shift: 0.1 },
};
const CHOSEN = { seed: 7, time: 'tag', weather: 'klar', shot: 'offenbach' };
const EXPLORE_SEEDS = [7, 21, 101, 1234, 4711];

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : process.argv[i + 1];
}

function distDir() {
  const dir = path.resolve(argValue('--dist') || path.join(ROOT, 'dist'));
  if (!fs.existsSync(path.join(dir, 'index.html'))) execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  return dir;
}

async function openTown(br, url, { seed, time, weather }) {
  const context = await br.newContext({ viewport: VIEW, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(120000);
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
  page.on('requestfailed', (r) => console.warn('request failed:', r.url()));
  const city = seed === CHOSEN.seed ? 'town=offenbach&city=1&route=exam&' : '';
  await page.goto(`${url}?${city}seed=${seed}&time=${time}&weather=${weather}&debug`);
  await waitFor(
    page,
    () => !!(globalThis.ATTRACT && globalThis.ATTRACT.on && globalThis.SIM && globalThis.SIM.sky),
    120000,
  );
  await page.evaluate(
    (look) => {
      if (look) {
        const sky = globalThis.SIM.sky.material.uniforms;
        sky.uZen.value.fromArray(look.zenith);
        sky.uHor.value.fromArray(look.horizon);
        globalThis.SIM.sky.userData.bake();
        globalThis.scene.fog.color.setRGB(...look.fog, 'srgb');
        globalThis.scene.background.copy(globalThis.scene.fog.color);
      }
      const attract = globalThis.ATTRACT;
      attract.seconds = 1e6;
      globalThis.attractJump(0);
      attract.t = attract.seconds * 0.6;
    },
    city ? null : BLUE_HOUR,
  );
  await page.waitForTimeout(SETTLE_MS);
  return { page, context };
}

async function frameShot(page, shot) {
  const url = await page.evaluate(
    ({ shot, radius }) => {
      const { P, TR, camera, renderer, scene } = globalThis;
      const c = Math.cos(P.h);
      const s = Math.sin(P.h);
      const at = (along, right) => [P.x + c * along - s * right, P.z + s * along + c * right];
      const [px, pz] = at(shot.cam[0], shot.cam[1]);
      const [tx, tz] = at(shot.aim[0], shot.aim[1]);
      const far = (o) => Math.hypot(o.x - px, o.z - pz) > radius;
      TR.veh = TR.veh.filter(far);
      if (TR.peds) TR.peds = TR.peds.filter(far);
      globalThis.render();
      camera.position.set(px, shot.cam[2], pz);
      camera.up.set(0, 1, 0);
      camera.lookAt(tx, shot.aim[2], tz);
      camera.fov = shot.fov;
      camera.clearViewOffset();
      if (shot.shift) camera.setViewOffset(camera.aspect, 1, -shot.shift * camera.aspect, 0, camera.aspect, 1);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL('image/png');
    },
    { shot, radius: CLEAR_RADIUS },
  );
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

async function encode(page, png, type, limit) {
  return page.evaluate(
    async ({ src, type, limit, out, grade }) => {
      const img = new globalThis.Image();
      img.src = src;
      await img.decode();
      const canvas = globalThis.document.createElement('canvas');
      canvas.width = out.width;
      canvas.height = out.height;
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, out.width, out.height);
      const pixels = g.getImageData(0, 0, out.width, out.height);
      const linear = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2);
      const toByte = (v) => 255 * Math.min(1, v) ** (1 / 2.2);
      const d = pixels.data;
      for (let x = 0; x < out.width; x++) {
        const u = Math.min(1, x / (out.width * grade.leftEnd));
        const fall = grade.leftFloor + (1 - grade.leftFloor) * u * u * (3 - 2 * u);
        const k = grade.gain.map((gain) => gain * fall);
        for (let i = x * 4; i < d.length; i += out.width * 4) {
          d[i] = toByte(linear[d[i]] * k[0]);
          d[i + 1] = toByte(linear[d[i + 1]] * k[1]);
          d[i + 2] = toByte(linear[d[i + 2]] * k[2]);
        }
      }
      g.putImageData(pixels, 0, 0);
      const blobAt = (q) => new Promise((ok) => canvas.toBlob(ok, type, q));
      let lo = 0.3;
      let hi = 0.95;
      let best = await blobAt(lo);
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const blob = await blobAt(q);
        if (blob.size <= limit) {
          best = blob;
          lo = q;
        } else hi = q;
      }
      if (best.size > limit) throw new Error(`${type} stays above ${limit} bytes even at quality ${lo}`);
      const bytes = new Uint8Array(await best.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { data: btoa(bin), quality: Math.round(lo * 100) };
    },
    { src: 'data:image/png;base64,' + png.toString('base64'), type, limit, out: OUT, grade: GRADE },
  );
}

async function explore(br, url, dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const seed of EXPLORE_SEEDS) {
    const { page, context } = await openTown(br, url, { ...CHOSEN, seed });
    for (const [name, shot] of Object.entries(SHOTS)) {
      const file = path.join(dir, `s${seed}-${CHOSEN.time}-${name}.png`);
      fs.writeFileSync(file, await frameShot(page, shot));
      console.log(file);
    }
    await context.close();
  }
}

async function build(br, url) {
  const { page, context } = await openTown(br, url, CHOSEN);
  const png = await frameShot(page, SHOTS[CHOSEN.shot]);
  const raw = argValue('--raw');
  if (raw) fs.writeFileSync(path.resolve(raw), png);
  fs.mkdirSync(BRAND, { recursive: true });
  for (const [type, ext, limit] of [
    ['image/webp', 'webp', LIMITS.webp],
    ['image/jpeg', 'jpg', LIMITS.jpeg],
  ]) {
    const { data, quality } = await encode(page, png, type, limit);
    const file = path.join(BRAND, `glowlane-boot.${ext}`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(
      path.relative(ROOT, file),
      `${OUT.width}x${OUT.height}`,
      `q${quality}`,
      fs.statSync(file).size,
      'bytes',
    );
  }
  await context.close();
}

const server = await serve(distDir());
const br = await launchBrowser();
try {
  const dir = argValue('--explore');
  if (dir) await explore(br, server.url, path.resolve(dir));
  else await build(br, server.url);
} finally {
  await br.close();
  server.close();
}
