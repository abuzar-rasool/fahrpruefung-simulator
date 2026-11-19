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

test(
  'analytics: session replay runs only during drives, only after consent, with camera views blocked',
  ONE_TEST,
  async () => {
    const g = await game('yes');
    const o = await g.page.evaluate(() => window.posthog.options);
    assert.equal(o.disable_session_recording, true, 'never starts on its own');
    assert.equal(o.session_recording.maskAllInputs, true);
    assert.match(o.session_recording.blockSelector, /#cam/);
    assert.match(o.session_recording.blockSelector, /#obCv/);
    assert.deepEqual(o.session_recording.captureCanvas, { recordCanvas: true, canvasFps: 2, canvasQuality: '0.4' });
    const states = await g.page.evaluate(() => {
      const r = [!!window.posthog.recording];
      startDrive('exam');
      r.push(window.posthog.recording);
      toMenu();
      r.push(window.posthog.recording);
      setConsent(false, 'settings');
      startDrive('exam');
      r.push(window.posthog.recording, window.posthog.recStarts);
      return r;
    });
    assert.deepEqual(states, [false, true, false, false, 1]);
    assert.equal(
      await g.page.evaluate(() =>
        ['cam', 'obCv'].every((id) => document.getElementById(id).classList.contains('ph-no-capture')),
      ),
      true,
    );
  },
);
