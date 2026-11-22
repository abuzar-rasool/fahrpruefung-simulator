import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, named, keys, ONE_TEST } from '../helpers/analytics.js';

const { game } = analyticsSuite();

test('analytics: one performance sample per drive after 60 s', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => startDrive('demo'));
  await g.page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))),
  );
  await g.page.evaluate(() => {
    for (let i = 0; i < 60 * 140; i++) step(DT);
  });
  const s = await named(g, 'perf_sample');
  assert.equal(s.length, 1);
  assert.deepEqual(keys(s[0].p), ['fps', 'frame_ms', 'frames', 'gpu', 'mode', 'town_style']);
  assert.ok(s[0].p.frames > 0 && s[0].p.fps > 0);
  assert.equal(typeof s[0].p.gpu, 'string');
  await g.page.context().close();
});
