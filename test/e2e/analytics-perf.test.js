import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { analyticsSuite, named, keys, ONE_TEST } from '../helpers/analytics.js';

const { game } = analyticsSuite();
const PAUSE_MS = 10000;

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
    'freezes',
    'gpu',
    'load_download_ms',
    'load_graphics_ms',
    'load_hidden_ms',
    'load_ms',
    'load_street_ms',
    'load_town_ms',
    'longest_freeze_ms',
    'picture_changes',
    'picture_graphics_ms',
    'picture_graphics_step',
    'picture_half_rate',
    'picture_low',
    'picture_script_ms',
    'picture_script_step',
    'renderer',
    'slow_frames_pct',
  ]);
  assert.ok(s[0].p.fps > 0);
  assert.equal(s[0].p.longest_freeze_ms === null, s[0].p.freezes === 0);
  assert.match(s[0].p.renderer, /^web(gpu|gl)$/);
  assert.equal(typeof s[0].p.gpu, 'string');
  await g.page.context().close();
});

test(
  'analytics: a short drive also sends its performance sample, without the time in the pause',
  { timeout: 420000 },
  async () => {
    const g = await game('yes');
    const drawn = async (n) => {
      const from = await g.page.evaluate(() => SIM.frame);
      await g.page.waitForFunction((to) => SIM.frame >= to, from + n, POLL);
    };
    await g.page.evaluate(() => startDrive('free'));
    await drawn(70);
    await g.page.evaluate(() => togglePause());
    await g.page.waitForTimeout(PAUSE_MS);
    await g.page.evaluate(() => togglePause());
    await drawn(5);
    await g.page.evaluate(() => toMenu());
    const s = await named(g, 'perf_sample');
    assert.equal(s.length, 1);
    assert.ok(s[0].p.fps > 0);
    assert.ok((s[0].p.longest_freeze_ms ?? 0) < PAUSE_MS, 'pause counted as a freeze: ' + s[0].p.longest_freeze_ms);
    await g.page.context().close();
  },
);
