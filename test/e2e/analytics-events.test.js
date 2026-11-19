import test from 'node:test';
import assert from 'node:assert/strict';
import { analyticsSuite, calls, named, keys, ONE_TEST } from '../helpers/analytics.js';
import { POLL } from '../helpers/browser.js';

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
  assert.deepEqual(await g.page.evaluate(() => SIM.flags), { 'practice-lane-hints': false });
  await g.page.evaluate(() => {
    document.querySelector('.mode[data-mode="demo"]').click();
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

test('analytics: pause, instructions, tips, report, intro, settings and town style events', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => {
    startDrive('exam');
    exSay('Bitte geradeaus.', 'Go straight on.', '↑');
    repeatInstruction();
    repeatInstruction();
    togglePause();
    togglePause();
    tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'x', en: 'y' });
    tipClose();
  });
  await g.page.evaluate(() => {
    showReport();
    toMenu();
    SIM.introOpen();
  });
  await g.page.click('#bIntroNext');
  await g.page.click('#bIntroSkip');
  await g.page.evaluate(() => {
    const sel = document.getElementById('oTrans');
    sel.selectedIndex = (sel.selectedIndex + 1) % sel.options.length;
    sel.dispatchEvent(new Event('change'));
  });
  await g.page.evaluate(() => busEmit('townStyleChanged', 'altstadt'));
  const c = await calls(g);
  const pick = (e) => c.filter((x) => x.e === e).map((x) => x.p);
  assert.deepEqual(pick('drive_paused').map(keys), [['minutes', 'mode']]);
  assert.equal(pick('drive_resumed').length, 1);
  assert.deepEqual(pick('instruction_repeated'), [{ mode: 'exam' }, { mode: 'exam' }]);
  assert.equal(pick('drive_ended')[0].instructions_repeated, 2);
  assert.deepEqual(pick('tip_opened'), [{ code: 'speed1', mode: 'exam' }]);
  assert.deepEqual(keys(pick('report_viewed')[0]), [
    'ended_early',
    'minor_faults',
    'mode',
    'serious_faults',
    'verdict',
  ]);
  const intro = pick('intro_viewed')[0];
  assert.equal(intro.page, 2);
  assert.equal(intro.skipped, true);
  const set = pick('setting_changed')[0];
  assert.equal(set.setting, 'trans');
  assert.equal(typeof set.value, 'string');
  assert.deepEqual(pick('town_style_changed'), [{ value: 'altstadt' }]);
  assert.equal(c.find((x) => x.e === 'town_style_changed').o.send_instantly, true);
  assert.equal(await g.page.evaluate(() => window.posthog.props.town_style_choice), 'altstadt');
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

test('analytics: WebGL context loss is reported', ONE_TEST, async () => {
  const g = await game('yes');
  await g.page.evaluate(() => {
    startDrive('exam');
    const ext = renderer.getContext().getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    else busEmit('webglLost');
  });
  await g.page.waitForFunction(() => window.posthog.calls.some((c) => c.e === 'webgl_context_lost'), null, POLL);
  assert.deepEqual((await named(g, 'webgl_context_lost'))[0].p, { mode: 'exam' });
  await g.page.context().close();
});
