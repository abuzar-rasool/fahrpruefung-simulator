import fs from 'node:fs/promises';
import path from 'node:path';
import { serve, browser, POLL } from '../test/helpers/browser.js';

if (!process.argv[2]) throw new Error('Pass the built baseline directory as the first argument');
const before = await serve(path.resolve(process.argv[2]));
const after = await serve();
const br = await browser();
const results = [];
try {
  for (const [name, time, weather] of [
    ['day', 'tag', 'klar'],
    ['night', 'nacht', 'klar'],
    ['rain', 'tag', 'regen'],
    ['fog', 'tag', 'nebel'],
  ]) {
    const pages = [];
    const errors = [];
    for (const server of [before, after]) {
      const context = await br.newContext({ viewport: { width: 1280, height: 800 } });
      await context.addInitScript(() => {
        window.requestAnimationFrame = () => 0;
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.goto(`${server.url}?debug&nointro&seed=7&time=${time}&weather=${weather}`);
      await page.waitForFunction(() => !!window.renderer, null, POLL);
      await page.evaluate(() => {
        document.getElementById('consentNo').click();
        SIM.opt.time = SIM.cond.time;
        SIM.opt.weather = SIM.cond.weather;
        startDrive('free');
        SIM.state = 'pause';
      });
      await page.waitForTimeout(2500);
      await page.evaluate(() => {
        for (let frame = 0; frame < 100; frame++) render();
        renderer.getContext().finish();
      });
      pages.push(page);
    }
    const samples = [[], []];
    for (let batch = 0; batch < 8; batch++) {
      for (const index of batch % 2 ? [1, 0] : [0, 1]) {
        const elapsed = await pages[index].evaluate(() => {
          const start = performance.now();
          for (let frame = 0; frame < 100; frame++) render();
          renderer.getContext().finish();
          return (performance.now() - start) / 100;
        });
        samples[index].push(elapsed);
      }
    }
    const median = (values) => {
      const sorted = [...values].sort((a, b) => a - b);
      return (sorted[3] + sorted[4]) / 2;
    };
    const frameRateChange = (median(samples[0]) / median(samples[1]) - 1) * 100;
    results.push({ name, before: samples[0], after: samples[1], frameRateChange, errors });
    console.log(name, frameRateChange.toFixed(2) + '%');
    await fs.writeFile('docs/lighting-78/paired-benchmark.json', JSON.stringify(results, null, 2) + '\n');
    for (const page of pages) await page.context().close();
  }
} finally {
  await br.close();
  before.close();
  after.close();
}
