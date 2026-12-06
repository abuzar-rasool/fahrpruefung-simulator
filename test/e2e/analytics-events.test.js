import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, calls, named, keys, ONE_TEST } from '../helpers/analytics.js';

const { game } = analyticsSuite();

test('analytics: "yes" sets super properties, person properties and drive events', ONE_TEST, async () => {
  const g = await game('yes');
  const o = await g.page.evaluate(() => window.posthog.options);
  assert.deepEqual(o.capture_performance, { web_vitals: true, network_timing: false });
  assert.equal(o.disable_surveys, false);
  assert.equal(o.capture_heatmaps, false);
  assert.equal(o.enable_recording_console_log, false);
  const props = await g.page.evaluate(() => [window.posthog.props, APP_VERSION]);
  assert.deepEqual(keys(props[0]), [
    'app_lang',
    'app_version',
    'device_type',
    'head_tracking_on',
    'input_device',
    'town_style_choice',
  ]);
  assert.equal(props[0].app_version, props[1]);
  assert.equal(props[0].input_device, 'keyboard');
  assert.equal(props[0].device_type, 'desktop');
  assert.deepEqual((await named(g, 'consent_decided'))[0].p, { choice: 'yes', where: 'banner' });
  assert.equal(o.disable_session_recording, true);
  assert.equal(o.session_recording, undefined);
  await g.page.evaluate(() => {
    const start = document.getElementById('bContinue');
    start.dataset.mode = 'demo';
    start.click();
    for (let i = 0; i < 60 * 130; i++) step(DT);
  });
  assert.deepEqual(
    (await named(g, 'mode_selected')).map((c) => c.p),
    [{ mode: 'demo' }],
  );
  const start = (await named(g, 'drive_started'))[0].p;
  assert.deepEqual(start.$set, { drives_total: 1, head_tracking_used: false });
  assert.deepEqual(keys(start.$set_once), ['first_drive_at', 'first_seen_version']);
  const moved = await named(g, 'car_moved');
  assert.equal(moved.length, 1);
  assert.ok(moved[0].p.seconds_to_first_move >= 0);
  const jx = (await named(g, 'junction_reached')).map((c) => c.p.index);
  assert.ok(jx.length >= 1 && jx.length <= 3, 'junctions: ' + jx);
  assert.deepEqual(
    jx,
    jx.map((_, k) => k + 1),
  );
  assert.equal((await named(g, 'perf_sample')).length, 1);
  assert.equal((await named(g, 'drive_progress')).length, 1);
  assert.ok(
    (await calls(g)).every((c) => c.out === false),
    'all captured while opted in',
  );
  await g.page.context().close();
});

test('analytics: drive_ended fires exactly once per drive for every way a drive ends', ONE_TEST, async () => {
  const g = await game('yes');
  const reasons = await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'Überschreiten', 'Over the speed limit', 1);
    for (let i = 0; i < 300; i++) step(DT);
    busEmit('examEnd');
    busEmit('examEnd');
    toMenu();
    startDrive('train');
    toMenu();
    toMenu();
    startDrive('free');
    startDrive('exam');
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pagehide'));
    return window.posthog.calls.filter((c) => c.e === 'drive_ended').map((c) => c.p.reason);
  });
  assert.deepEqual(reasons, ['finished', 'left', 'restarted', 'closed']);
  const first = (await named(g, 'drive_ended'))[0].p;
  assert.equal(first.last_fault_code, 'speed1');
  assert.equal(typeof first.seconds_since_last_fault, 'number');
  assert.equal(first.instructions_repeated, 0);
  assert.deepEqual(keys(first.$set), ['best_verdict', 'exams_finished', 'exams_passed']);
  assert.equal(first.$set.exams_finished, 1);
  await g.page.context().close();
});

test('analytics: head tracking events, face found once, loss rate-limited', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => {
    busEmit('htStart', 'denied');
    busEmit('htStart', 'granted');
    busEmit('htFace', true);
    busEmit('htFace', false);
    busEmit('htFace', true);
    busEmit('htSetupDone', { guided_looks_completed: 4, head_tracking_mode: 'direct' });
    startDrive('exam');
    busEmit('htFace', false);
  });
  await g.page.waitForTimeout(2100);
  await g.page.evaluate(() => {
    busEmit('htFace', true);
    busEmit('htFace', false);
  });
  await g.page.waitForTimeout(2100);
  await g.page.evaluate(() => busEmit('htFace', true));
  const pick = async (e) => (await named(g, e)).map((x) => x.p);
  assert.deepEqual(await pick('head_tracking_started'), [{ result: 'denied' }, { result: 'granted' }]);
  const face = await pick('face_found');
  assert.equal(face.length, 1);
  assert.equal(typeof face[0].seconds, 'number');
  assert.deepEqual(await pick('head_tracking_setup_completed'), [
    { guided_looks_completed: 4, head_tracking_mode: 'direct' },
  ]);
  const lost = await pick('head_tracking_lost');
  assert.equal(lost.length, 1, 'rate-limited: ' + JSON.stringify(lost));
  assert.ok(lost[0].seconds >= 2);
  await g.page.context().close();
});
