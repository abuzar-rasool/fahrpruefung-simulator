import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { analyticsSuite, named, keys, ONE_TEST } from '../helpers/analytics.js';

const { game } = analyticsSuite();

test('analytics: one performance sample per drive after 60 s', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => startDrive('demo'));
  const first = await g.page.evaluate(() => SIM.frame);
  await g.page.waitForFunction((from) => SIM.frame >= from + 6, first, POLL);
  await g.page.evaluate(() => {
    for (let i = 0; i < 60 * 140; i++) step(DT);
  });
  const s = await named(g, 'perf_sample');
  assert.equal(s.length, 1);
  assert.deepEqual(keys(s[0].p), [
    'fps',
    'frame_ms',
    'frames',
    'freezes',
    'gpu',
    'load_ms',
    'longest_frame_ms',
    'mode',
    'picture_graphics_step',
    'picture_half_rate',
    'picture_low',
    'picture_script_step',
    'renderer',
    'slow_frames_pct',
    'town_style',
  ]);
  assert.ok(s[0].p.frames > 0 && s[0].p.fps > 0);
  assert.ok(s[0].p.longest_frame_ms >= Math.floor(s[0].p.frame_ms));
  assert.match(s[0].p.renderer, /^web(gpu|gl)$/);
  assert.equal(typeof s[0].p.gpu, 'string');
  await g.page.context().close();
});

test(
  'analytics: a short drive also sends its performance sample, without the time in the pause',
  ONE_TEST,
  async () => {
    const g = await game('yes');
    const drawn = async (n) => {
      const from = await g.page.evaluate(() => SIM.frame);
      await g.page.waitForFunction((to) => SIM.frame >= to, from + n, POLL);
    };
    await g.page.evaluate(() => startDrive('free'));
    await drawn(70);
    await g.page.evaluate(() => togglePause());
    await g.page.waitForTimeout(3000);
    await g.page.evaluate(() => togglePause());
    await drawn(5);
    await g.page.evaluate(() => toMenu());
    const s = await named(g, 'perf_sample');
    assert.equal(s.length, 1);
    assert.ok(s[0].p.frames >= 60);
    assert.ok(s[0].p.longest_frame_ms < 3000, 'pause counted as a freeze: ' + s[0].p.longest_frame_ms);
    await g.page.context().close();
  },
);
