import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { GAME, serve, POLL } from '../test/helpers/browser.js';
import { streetComplete } from './cityload.js';

if (!process.argv[2]) throw new Error('Pass the built baseline directory as the first argument');
const before = await serve(path.resolve(process.argv[2]));
const after = await serve();
const executablePath =
  process.env.CHROME_PATH ||
  [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ].find(existsSync);
const br = await chromium.launch({
  headless: false,
  executablePath,
  args: [...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--mute-audio'],
});
const selected = process.argv[3];
if (selected && !['day', 'night', 'rain', 'fog'].includes(selected)) throw new Error('Unknown condition: ' + selected);
const previous = selected ? JSON.parse(await fs.readFile('logs/lighting/paired-benchmark.json', 'utf8')) : [];
const results = previous.filter((result) => result.name !== selected);
try {
  for (const [name, time, weather] of [
    ['day', 'tag', 'klar'],
    ['night', 'nacht', 'klar'],
    ['rain', 'tag', 'regen'],
    ['fog', 'tag', 'nebel'],
  ]) {
    if (selected && selected !== name) continue;
    const runs = [...(previous.find((result) => result.name === name)?.runs || [])];
    for (const variant of ['before', 'after', 'after', 'before']) {
      const context = await br.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
      await context.addInitScript(() => {
        let seed = 7;
        Math.random = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          return (seed >>> 0) / 4294967296;
        };
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => {
        if (message.type() === 'error' && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text());
      });
      const server = variant === 'before' ? before : after;
      await page.goto(`${server.url}${GAME}?debug&nointro&seed=7&time=${time}&weather=${weather}`);
      await page.waitForFunction(() => document.documentElement.dataset.boot === 'ready', null, POLL);
      await page.waitForFunction(streetComplete, null, POLL);
      await page.bringToFront();
      const gpu = await page.evaluate(() => {
        const gl = renderer.getContext();
        const extension = gl.getExtension('WEBGL_debug_renderer_info');
        return extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : '';
      });
      if (!gpu || /swiftshader|llvmpipe|software/i.test(gpu)) throw new Error('Hardware GPU required: ' + gpu);
      await page.evaluate(
        ([time, weather]) => {
          document.getElementById('consentNo').click();
          Object.assign(SIM.opt, { time, weather, dens: '1', sound: false, voice: false });
          Math.random = mulberry32(7);
          startDrive('free');
          window.lightingContextLost = false;
          renderer.domElement.addEventListener('webglcontextlost', () => {
            window.lightingContextLost = true;
          });
        },
        [time, weather],
      );
      await page.waitForTimeout(4000);
      const measurement = await page.evaluate(
        () =>
          new Promise((resolve, reject) => {
            const intervals = [];
            let start;
            let last;
            const sample = (now) => {
              if (document.visibilityState !== 'visible' || SIM.state !== 'drive' || window.lightingContextLost) {
                reject(new Error('Frame-rate run lost visibility, driving state or GPU context'));
                return;
              }
              if (start === undefined) start = now;
              if (last !== undefined) intervals.push(now - last);
              last = now;
              if (now - start < 10000) requestAnimationFrame(sample);
              else resolve({ intervals, simulatedSeconds: EX.t, drawCalls: renderer.info.render.calls });
            };
            requestAnimationFrame(sample);
          }),
      );
      if (errors.length) throw new Error(errors.join('\n'));
      const fps = (1000 * measurement.intervals.length) / measurement.intervals.reduce((sum, value) => sum + value, 0);
      runs.push({ variant, gpu, fps, ...measurement });
      console.log(name, variant, fps.toFixed(2) + ' fps');
      await context.close();
    }
    const average = (variant) => {
      const values = runs.filter((run) => run.variant === variant);
      return values.reduce((sum, run) => sum + run.fps, 0) / values.length;
    };
    const frameRateChange = (average('after') / average('before') - 1) * 100;
    results.push({ name, frameRateChange, runs });
    await fs.mkdir('logs/lighting', { recursive: true });
    await fs.writeFile('logs/lighting/paired-benchmark.json', JSON.stringify(results, null, 2) + '\n');
    console.log(name, frameRateChange.toFixed(2) + '%');
    if (frameRateChange < -10) process.exitCode = 1;
  }
} finally {
  await br.close();
  before.close();
  after.close();
}
