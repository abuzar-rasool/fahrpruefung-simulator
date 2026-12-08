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
                     and take one view outside the box; PNGs in ${OUT}`;

function launch() {
  return chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || CHROME,
    args: [
      '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'),
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--mute-audio',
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

const [command, arg, ...more] = process.argv.slice(2);
if (command === 'build') build();
else if (command === 'bench')
  await bench(Number(arg) || 1, Number(more[0]) || 3600, more.length > 1 ? more.slice(1).map(Number) : undefined);
else if (command === 'shots') await shots();
else {
  console.log(USAGE);
  process.exitCode = 2;
}
