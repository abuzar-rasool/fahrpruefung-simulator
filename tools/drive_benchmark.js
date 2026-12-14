import assert from 'node:assert/strict';
import { serve, browser, openGame } from '../test/helpers/browser.js';

const server = await serve();
const br = await browser();
try {
  const { page, errors, failed } = await openGame(
    br,
    server.url,
    '?town=offenbach&city=1&time=tag&weather=klar&nointro&seed=7&webgpu',
  );
  await page.waitForTimeout(1400);
  await page.evaluate(() => globalThis.startDrive('free'));
  await page.waitForFunction(() => globalThis.SIM.state === 'drive' && globalThis.SIM.frame > 25);
  await page.waitForTimeout(1800);
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.down('w');
  const result = await page.evaluate(async () => {
    const { SIM, P, renderer } = globalThis;
    const intervals = [];
    const first = SIM.frame;
    const start = performance.now();
    const x = P.x;
    const z = P.z;
    let last = start;
    while (last - start < 5000) {
      await new Promise((resolve) => globalThis.requestAnimationFrame(resolve));
      const t = performance.now();
      intervals.push(t - last);
      last = t;
    }
    intervals.sort((a, b) => a - b);
    const quantile = (q) => intervals[Math.floor(intervals.length * q)];
    return {
      renderer: renderer.domElement.dataset.renderer,
      ratio: renderer.getPixelRatio(),
      metres: Math.hypot(P.x - x, P.z - z),
      fps: ((SIM.frame - first) * 1000) / (last - start),
      medianMs: quantile(0.5),
      p95Ms: quantile(0.95),
      lastDrawCalls: renderer.info.render.drawCalls,
      lastTriangles: renderer.info.render.triangles,
    };
  });
  await page.keyboard.up('w');
  console.log(result);
  assert.ok(result.metres > 5, 'Drive did not start');
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
} finally {
  await br.close();
  server.close();
}
