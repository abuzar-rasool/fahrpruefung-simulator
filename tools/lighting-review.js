import fs from 'node:fs/promises';
import path from 'node:path';
import { serve, browser, openGame } from '../test/helpers/browser.js';

const label = process.argv[2] || 'after';
const root = process.argv[3] && path.resolve(process.argv[3]);
const srv = await serve(root);
const br = await browser();
const results = [];
const capture = process.argv[4] !== '--timings-only';
await fs.mkdir('logs/lighting', { recursive: true });
try {
  for (const [name, time, weather] of [
    ['day', 'tag', 'klar'],
    ['night', 'nacht', 'klar'],
    ['rain', 'tag', 'regen'],
    ['fog', 'tag', 'nebel'],
  ]) {
    const g = await openGame(br, srv.url, `?debug&nointro&seed=7&time=${time}&weather=${weather}`);
    await g.page.evaluate(() => {
      document.getElementById('consentNo').click();
      SIM.opt.time = SIM.cond.time;
      SIM.opt.weather = SIM.cond.weather;
      startDrive('free');
      SIM.state = 'pause';
    });
    await g.page.waitForTimeout(2500);
    if (capture && label !== 'before') {
      for (const [tone, value] of [
        ['aces', 4],
        ['agx', 6],
        ['neutral', 7],
      ]) {
        await g.page.evaluate((v) => {
          renderer.toneMapping = v;
          render();
        }, value);
        await g.page.screenshot({
          animations: 'disabled',
          timeout: 60000,
          path: `logs/lighting/${label}-${name}-${tone}.png`,
        });
      }
      await g.page.evaluate(() => {
        renderer.toneMapping = 4;
      });
    } else if (capture)
      await g.page.screenshot({ animations: 'disabled', timeout: 60000, path: `logs/lighting/before-${name}.png` });
    console.log(label, name, 'captured');
    const samples = await g.page.evaluate(async () => {
      const samples = [];
      for (let batch = 0; batch < 7; batch++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const start = performance.now();
        for (let frame = 0; frame < 100; frame++) render();
        renderer.getContext().finish();
        if (batch > 1) samples.push((performance.now() - start) / 100);
      }
      return samples;
    });
    console.log(label, name, samples);
    results.push({ name, samples, errors: g.errors, failed: g.failed });
    await fs.writeFile(`logs/lighting/${label}.json`, JSON.stringify(results, null, 2) + '\n');
    await g.page.context().close();
  }
  await fs.writeFile(`logs/lighting/${label}.json`, JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results));
} finally {
  await br.close();
  srv.close();
}
