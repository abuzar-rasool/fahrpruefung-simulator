import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, named, keys, ONE_TEST } from '../helpers/analytics.js';
import { POLL } from '../helpers/browser.js';

const { game } = analyticsSuite();

test(
  'analytics: errors are sent as exceptions with fingerprint and version, only after consent',
  ONE_TEST,
  async () => {
    const g = await game(null);
    await g.page.evaluate(() =>
      setTimeout(() => {
        throw new Error('before consent');
      }),
    );
    await g.page.waitForTimeout(300);
    await g.page.locator('#consentYes').dispatchEvent('click');
    await g.page.waitForFunction(() => window.posthog && window.posthog.options, null, POLL);
    await g.page.evaluate(() => {
      setTimeout(() => {
        throw new Error('uncaught boom');
      });
      Promise.reject(new Error('rejected boom'));
    });
    await g.page.waitForFunction(() => window.posthog.errors.length >= 2, null, POLL);
    const errors = await g.page.evaluate(() => window.posthog.errors);
    assert.deepEqual(errors.map((e) => e.m).sort(), ['rejected boom', 'uncaught boom']);
    assert.match(errors[0].p.$exception_fingerprint, /^Error: (uncaught|rejected) boom$/);
    assert.equal(errors[0].p.app_version, await g.page.evaluate(() => APP_VERSION));
    await g.page.context().close();
  },
);

test('analytics: the survey trigger is sent only for finished non-demo drives', ONE_TEST, async () => {
  const g = await game('yes');
  const ev = await g.page.evaluate(() => {
    startDrive('demo');
    busEmit('examEnd');
    startDrive('exam');
    busEmit('menu');
    startDrive('train');
    busEmit('examEnd');
    return window.posthog.calls.filter((c) => c.e === 'drive_finished').map((c) => c.p.mode);
  });
  assert.deepEqual(ev, ['train']);
  await g.page.context().close();
});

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

test('analytics: drive_summary once per drive, with plausible numbers for a demo drive', ONE_TEST, async () => {
  const g = await game('yes');
  const t = await g.page.evaluate(() => {
    startDrive('demo');
    for (let i = 0; i < 60 * 180; i++) step(DT);
    const t = EX.t;
    toMenu();
    toMenu();
    return t;
  });
  const all = await named(g, 'drive_summary');
  assert.equal(all.length, 1);
  const s = all[0].p;
  assert.deepEqual(keys(s), [
    'avg_speed_ratio',
    'crashes',
    'drive_number',
    'hard_brakes',
    'head_tracking_on',
    'input_device',
    'kerb_touches',
    'lane_swerves',
    'max_over_limit_kmh',
    'minutes',
    'mirror_checks_per_turn',
    'mode',
    'reason',
    'seconds_over_limit',
    'seconds_stationary',
    'shoulder_checks_per_turn',
    'stalls',
    'steering_reversals_per_min',
    'stops',
    'turns',
  ]);
  assert.equal(s.reason, 'left');
  assert.equal(s.drive_number, 1);
  assert.ok(s.avg_speed_ratio > 0.2 && s.avg_speed_ratio < 1.3, 'speed ratio ' + s.avg_speed_ratio);
  assert.ok(s.seconds_over_limit < t * 0.2, 'over limit ' + s.seconds_over_limit);
  assert.ok(s.max_over_limit_kmh < 25, 'max over ' + s.max_over_limit_kmh);
  assert.ok(s.hard_brakes < 10, 'hard brakes ' + s.hard_brakes);
  assert.equal(s.crashes, 0);
  assert.equal(s.stalls, 0);
  assert.ok(s.lane_swerves < 10, 'swerves ' + s.lane_swerves);
  assert.ok(
    s.steering_reversals_per_min >= 0 && s.steering_reversals_per_min < 60,
    'rev ' + s.steering_reversals_per_min,
  );
  assert.ok(s.seconds_stationary >= 0 && s.seconds_stationary < t, 'stationary ' + s.seconds_stationary);
  assert.ok(s.turns >= 0 && s.stops >= 0);
  if (s.turns) assert.ok(s.mirror_checks_per_turn >= 0 && s.shoulder_checks_per_turn >= 0);
  const ended = await named(g, 'drive_ended');
  assert.equal(ended.length, 1);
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
