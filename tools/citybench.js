import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { openGame, serve } from '../test/helpers/browser.js';

const ROOT = path.join(import.meta.dirname, '..');
const DEV = path.join(ROOT, 'dist-dev');
const OUT = process.env.GLOWLANE_CITY || path.join(os.homedir(), '.cache', 'glowlane', 'city');
const CHROME = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
].find((p) => fs.existsSync(p));

const USAGE = `node tools/citybench.js <command>
  build              build the city dev page into dist-dev/ (vite.city.config.js)
  bench [runs] [frames] [starts…]  drive the city route at 60 km/h (default: from 0, 2.5 and 5 km, 3600 frames)
  shots              compare the box town (npm run build first) with the streamed city at the same poses
                     and take one view outside the box; PNGs in ${OUT}
  game-shots         the real game (npm run build first): box mode and city mode at the same poses (0: the start,
                     1: a street, 2: the start pose turned round, 3: the start pose looking towards the flags)
  game-bench [secs]  the real game in city mode and box mode: the demonstration driver drives the exam route
                     with traffic, cockpit, mirrors and sky; calls and triangles of the main view and each mirror,
                     frame times with GPU sync`;

function launch() {
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
      '--js-flags=--expose-gc',
      '--enable-precise-memory-info',
    ],
  });
}

async function cityPage(chrome, url, query, size = { width: 1280, height: 800 }) {
  const page = await (await chrome.newContext({ viewport: size })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && !/favicon/.test(r.url()) && errors.push(r.status() + ' ' + r.url()));
  await page.goto(url + 'dev/city.html?' + query);
  await page.waitForFunction(() => window.CITY && (window.CITY.done || window.CITY.error), null, {
    timeout: 900000,
    polling: 500,
  });
  const err = await page.evaluate(() => window.CITY.error);
  if (err || errors.length) throw new Error((err || '') + errors.join('\n'));
  return page;
}

function build() {
  execFileSync('npx', ['vite', 'build', '--config', 'vite.city.config.js', '--logLevel', 'warn'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

async function bench(runs, frames = 3600, starts = [0, 2500, 5000]) {
  if (!fs.existsSync(DEV)) build();
  const server = await serve(DEV);
  const chrome = await launch();
  try {
    for (let r = 0; r < runs; r++)
      for (const s of starts) {
        const page = await cityPage(chrome, server.url, `bench&s=${s}&frames=${frames}`);
        const out = await page.evaluate(() => window.CITY.bench);
        console.log(JSON.stringify({ run: r + 1, start: s, ...out }));
        await page.context().close();
      }
  } finally {
    await chrome.close();
    server.close();
  }
}

async function boxPoses(chrome, url) {
  const game = await openGame(chrome, url, '?debug&nointro&time=tag&weather=klar&seed=7&town=offenbach');
  const poses = await game.page.evaluate(() => {
    const { MAP, P, startDrive } = globalThis;
    document.getElementById('consentNo')?.click();
    startDrive('free');
    const out = [{ x: P.x, z: P.z, h: P.h }];
    const steps = MAP.route.filter((st) => MAP.edges[st.out] && MAP.nodes[st.node]);
    const st = steps[Math.floor(steps.length / 6)];
    const e = MAP.edges[st.out];
    const lane = e.lane[e.na.id === st.node ? 0 : 1];
    const at = lane.at(Math.min(30, lane.len * 0.4));
    out.push({ x: at.x, z: at.z, h: Math.atan2(at.dz, at.dx) });
    return out;
  });
  await game.page.context().close();
  return poses;
}

async function shots() {
  if (!fs.existsSync(DEV)) build();
  fs.mkdirSync(OUT, { recursive: true });
  const dev = await serve(DEV);
  const dist = await serve();
  const chrome = await launch();
  try {
    const poses = await boxPoses(chrome, dist.url);
    for (const [k, p] of poses.entries()) {
      const game = await openGame(chrome, dist.url, '?debug&nointro&time=tag&weather=klar&seed=7&town=offenbach');
      await game.page.evaluate((p) => {
        const { P, playerReset, render, startDrive, SIM, TR } = globalThis;
        document.getElementById('consentNo')?.click();
        startDrive('free');
        SIM.state = 'pause';
        TR.veh.length = 0;
        TR.peds.length = 0;
        playerReset(p.x, p.z, p.h, 0);
        P.lookYaw = 0;
        P.lookPitch = 0;
        for (let f = 0; f < 4; f++) render();
      }, p);
      await game.page.screenshot({ path: path.join(OUT, `box-${k}.png`) });
      await game.page.context().close();
      const page = await cityPage(chrome, dev.url, `at=${p.x.toFixed(2)},${p.z.toFixed(2)},${p.h.toFixed(4)}`);
      await page.screenshot({ path: path.join(OUT, `city-${k}.png`) });
      console.log(
        `view ${k} (${p.x.toFixed(0)}, ${p.z.toFixed(0)}):`,
        JSON.stringify(await page.evaluate(() => window.CITY.view)),
      );
      await page.context().close();
    }
    const page = await cityPage(chrome, dev.url, 's=4200');
    await page.screenshot({ path: path.join(OUT, 'city-outside.png') });
    console.log('outside the box:', JSON.stringify(await page.evaluate(() => window.CITY.view)));
    await page.context().close();
  } finally {
    await chrome.close();
    dev.close();
    dist.close();
  }
  console.log('PNGs in', OUT);
}

const GAME = '?debug&nointro&mute&time=tag&weather=klar&seed=7&town=offenbach';

async function gamePage(chrome, url, city) {
  const game = await openGame(chrome, url, GAME + (city ? '&city=1' : ''));
  const { page } = game;
  await page.evaluate(() => document.getElementById('consentNo')?.click());
  if (city)
    await page.waitForFunction(() => globalThis.STREAM && globalThis.STREAM.on && globalThis.streamIdle(), null, {
      timeout: 300000,
      polling: 500,
    });
  return game;
}

async function placeAndShoot(page, pose, file) {
  const out = await page.evaluate(async (p) => {
    const { P, playerReset, render, startDrive, SIM, TR, cityReady } = globalThis;
    if (!globalThis.STARTED) {
      startDrive('free');
      globalThis.STARTED = true;
    }
    SIM.state = 'pause';
    TR.veh.length = 0;
    TR.peds.length = 0;
    if (p) playerReset(p.x, p.z, p.h, 0);
    P.lookYaw = (p && p.look) || 0;
    P.lookPitch = 0;
    if (cityReady) await cityReady(120000);
    for (let f = 0; f < 6; f++) render();
    return { x: P.x, z: P.z, h: P.h };
  }, pose);
  await page.screenshot({ path: file });
  return out;
}

async function gameShots() {
  fs.mkdirSync(OUT, { recursive: true });
  const dist = await serve();
  const chrome = await launch();
  try {
    const box = await gamePage(chrome, dist.url, false);
    const start = await placeAndShoot(box.page, null, path.join(OUT, 'game-box-0.png'));
    const street = { x: 293.99, z: -13.4, h: 0 };
    street.h = await box.page.evaluate(() => {
      const { MAP } = globalThis;
      const e = MAP.edges.q121;
      return e ? Math.atan2(e.lane[1].at(30).dz, e.lane[1].at(30).dx) : 0;
    });
    const p1 = await placeAndShoot(box.page, street, path.join(OUT, 'game-box-1.png'));
    const back = { ...start, h: start.h + Math.PI };
    await placeAndShoot(box.page, back, path.join(OUT, 'game-box-2.png'));
    const flags = { ...start, look: Number(process.env.LOOK || 1) };
    await placeAndShoot(box.page, flags, path.join(OUT, 'game-box-3.png'));
    await box.page.context().close();
    const city = await gamePage(chrome, dist.url, true);
    await placeAndShoot(city.page, start, path.join(OUT, 'game-city-0.png'));
    await placeAndShoot(city.page, p1, path.join(OUT, 'game-city-1.png'));
    await placeAndShoot(city.page, back, path.join(OUT, 'game-city-2.png'));
    await placeAndShoot(city.page, flags, path.join(OUT, 'game-city-3.png'));
    console.log('errors', JSON.stringify(city.errors.slice(0, 5)));
    await city.page.context().close();
  } finally {
    await chrome.close();
    dist.close();
  }
  console.log('PNGs in', OUT, '(game-box-0…3, game-city-0…3)');
}

async function gameBench(secs, range = {}) {
  const dist = await serve();
  const chrome = await launch();
  try {
    for (const city of [true, false]) {
      const game = await gamePage(chrome, dist.url, city);
      const out = await game.page.evaluate(
        async ([secs, range]) => {
          const S = globalThis.STREAM;
          const { off, ...ranges } = range;
          if (globalThis.STREAM_RANGE) Object.assign(globalThis.STREAM_RANGE, ranges);
          if (S && off === 1) S.on = false;
          if (S && off === 2) S.group.visible = false;
          if (S && off === 3) for (const st of S.statics.values()) st.group.parent.remove(st.group);
          if (S && off === 3) S.statics.clear();
          const { SIM, renderer, render, startDrive, apStart, step, camera, AP, P, cityReady } = globalThis;
          startDrive('exam');
          apStart();
          P.hand = false;
          SIM.state = 'drive';
          if (cityReady) await cityReady(120000);
          const gl = renderer.getContext();
          const pixel = new Uint8Array(4);
          const info = renderer.info;
          info.autoReset = false;
          const orig = renderer.render.bind(renderer);
          let pass = null;
          renderer.render = (s, c) => {
            const c0 = info.render.calls;
            const t0 = info.render.triangles;
            const m0 = performance.now();
            orig(s, c);
            if (pass) {
              const k = c === camera ? 'main' : 'mirror';
              pass[k].push([info.render.calls - c0, info.render.triangles - t0, performance.now() - m0]);
            }
          };
          const rows = [];
          const heapNow = async () => {
            if (!globalThis.gc) return null;
            globalThis.gc();
            await new Promise((r) => setTimeout(r, 200));
            globalThis.gc();
            return +(performance.memory.usedJSHeapSize / 1e6).toFixed(0);
          };
          const heapStartMB = await heapNow();
          const frames = Math.round(secs * 60);
          const uploads0 = S ? S.stats.uploads : 0;
          let metres = 0;
          let vmax = 0;
          let tile = '';
          let crossings = -1;
          for (let f = 0; f < frames && AP.on; f++) {
            pass = { main: [], mirror: [] };
            const t0 = performance.now();
            step(1 / 60);
            const t1 = performance.now();
            metres += Math.abs(P.v) / 60;
            vmax = Math.max(vmax, Math.abs(P.v));
            const here = Math.floor(P.x / 256) + ',' + Math.floor(P.z / 256);
            if (here !== tile) {
              tile = here;
              crossings++;
            }
            render();
            const t2 = performance.now();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
            rows.push({
              f,
              ms: performance.now() - t0,
              syncMs: performance.now() - t2,
              stepMs: t1 - t0,
              upd: globalThis.STREAM ? globalThis.STREAM.stats.updateMs : 0,
              ...pass,
            });
            if (f % 120 === 0) await new Promise((r) => setTimeout(r, 0));
          }
          renderer.render = orig;
          info.autoReset = true;
          const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
          const q = (p) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(2);
          const mid = (v) => v.sort((x, y) => x - y)[v.length >> 1];
          const main = rows.flatMap((r) => r.main);
          const mirror = rows.flatMap((r) => r.mirror);
          return {
            frames: rows.length,
            medianMs: q(0.5),
            p95Ms: q(0.95),
            p99Ms: q(0.99),
            worstMs: +ms[ms.length - 1].toFixed(2),
            stepMedianMs: +mid(rows.map((r) => r.stepMs)).toFixed(2),
            syncMedianMs: +mid(rows.map((r) => r.syncMs)).toFixed(2),
            km: +(metres / 1000).toFixed(2),
            maxKmh: Math.round(vmax * 3.6),
            tileCrossings: crossings,
            uploadsDuring: S ? S.stats.uploads - uploads0 : 0,
            mainCpuMs: +mid(main.map((m) => m[2])).toFixed(2),
            mirrorCpuMs: +mid(mirror.map((m) => m[2])).toFixed(2),
            streamMs: +mid(rows.map((r) => r.upd || 0)).toFixed(2),
            mainCallsMedian: mid(main.map((m) => m[0])),
            over25: rows.filter((r) => r.ms > 25).length,
            mainCalls: Math.max(...main.map((m) => m[0])),
            mainTris: Math.max(...main.map((m) => m[1])),
            mirrorCalls: Math.max(...mirror.map((m) => m[0])),
            worstFrames: [...rows]
              .sort((a, b) => b.ms - a.ms)
              .slice(0, 6)
              .map((r) => ({
                f: r.f,
                ms: +r.ms.toFixed(1),
                step: +r.stepMs.toFixed(1),
                sync: +r.syncMs.toFixed(1),
                stream: +(r.upd || 0).toFixed(1),
                main: +r.main.reduce((a, m) => a + m[2], 0).toFixed(1),
                mirror: +r.mirror.reduce((a, m) => a + m[2], 0).toFixed(1),
              })),
            heapStartMB,
            heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(0) : null,
            geometries: renderer.info.memory.geometries,
            textures: renderer.info.memory.textures,
            stream: globalThis.streamStats ? globalThis.streamStats() : null,
            heapAfterGcMB: await heapNow(),
          };
        },
        [secs, range],
      );
      console.log(JSON.stringify({ mode: city ? 'city' : 'box', ...out, errors: game.errors.slice(0, 3) }));
      await game.page.context().close();
    }
  } finally {
    await chrome.close();
    dist.close();
  }
}

const [command, arg, ...more] = process.argv.slice(2);
if (command === 'build') build();
else if (command === 'bench')
  await bench(Number(arg) || 1, Number(more[0]) || 3600, more.length > 1 ? more.slice(1).map(Number) : undefined);
else if (command === 'shots') await shots();
else if (command === 'game-shots') await gameShots();
else if (command === 'game-bench')
  await gameBench(
    Number(arg) || 60,
    Object.fromEntries(more.map((kv) => kv.split('=')).map(([k, v]) => [k, Number(v)])),
  );
else {
  console.log(USAGE);
  process.exitCode = 2;
}
