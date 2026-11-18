import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser, openGame as open } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const FAKE = `window.posthog = {
  calls: [], options: null, props: {}, out: null, errors: [], configs: [], flagsReloaded: 0,
  init(k, o) { this.key = k; this.options = o; },
  register(p) { Object.assign(this.props, p); },
  opt_in_capturing(o) { this.out = false; this.optIn = o; },
  opt_out_capturing() { this.out = true; },
  set_config(c) { this.configs.push(c); },
  reloadFeatureFlags() { this.flagsReloaded++; },
  onFeatureFlags(cb) { cb(); },
  isFeatureEnabled(f) { return f === 'practice-lane-hints' ? false : undefined; },
  capture(e, p, o) { this.calls.push({ e, p: p || {}, o, out: this.out }); },
  captureException(e, p) { this.errors.push({ m: e.message, p }); },
};`;

let srv;
let br;
const pages = [];
async function openGame(...args) {
  const g = await open(...args);
  pages.push(g);
  return g;
}
test.before(async () => {
  srv = await serve();
  br = await browser();
});
test.afterEach(async () => {
  for (const g of pages.splice(0))
    await g.page
      .context()
      .close()
      .catch(() => {});
});
test.after(async () => {
  await br.close();
  srv.close();
});

async function game(choice) {
  const g = await openGame(br, srv.url);
  await g.page.route('https://eu-assets.i.posthog.com/**', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: FAKE }),
  );
  await g.page.evaluate(() => {
    localStorage.removeItem('fahrsimConsent');
    ANALYTICS.key = 'phc_test';
    analyticsInit();
  });
  if (choice) {
    await g.page.click(choice === 'yes' ? '#consentYes' : '#consentNo');
    await g.page.waitForFunction(() => window.posthog && window.posthog.options);
  }
  return g;
}
const calls = (g) => g.page.evaluate(() => window.posthog.calls);
const named = async (g, e) => (await calls(g)).filter((c) => c.e === e);
const keys = (o) => Object.keys(o).sort();

test('analytics: before a decision nothing is loaded and the consent question is shown', ONE_TEST, async () => {
  const g = await game(null);
  assert.equal(await g.page.evaluate(() => !document.getElementById('consent').hidden), true);
  assert.equal(await g.page.evaluate(() => document.documentElement.classList.contains('consent-open')), true);
  await g.page.evaluate(() => {
    startDrive('exam');
    for (let i = 0; i < 600; i++) step(DT);
  });
  assert.equal(g.requests.filter((u) => /posthog/.test(u)).length, 0);
  await g.page.context().close();
});

test('analytics: "no" counts anonymously (cookieless) and sends no game events', ONE_TEST, async () => {
  const g = await game('no');
  const o = await g.page.evaluate(() => window.posthog.options);
  assert.equal(o.cookieless_mode, 'on_reject');
  assert.equal(await g.page.evaluate(() => document.documentElement.classList.contains('consent-open')), false);
  assert.equal(o.autocapture, false);
  assert.equal(o.disable_session_recording, true);
  assert.equal(o.capture_performance, false);
  assert.equal(o.disable_surveys, true);
  assert.equal(o.advanced_disable_flags, true);
  assert.equal(await g.page.evaluate(() => window.posthog.out), true);
  await g.page.evaluate(() => {
    startDrive('demo');
    for (let i = 0; i < 60 * 70; i++) step(DT);
    togglePause();
    togglePause();
    busEmit('examEnd');
  });
  const c = await calls(g);
  assert.deepEqual(
    c.map((x) => x.e),
    ['consent_decided', '$pageview'],
  );
  assert.deepEqual(c[0].p, { choice: 'no', where: 'banner' });
  assert.equal(await g.page.evaluate(() => localStorage.getItem('fahrsimDrives')), null);
  assert.deepEqual(await g.page.evaluate(() => SIM.flags), {});
  await g.page.context().close();
});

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
    'head_tracking_on',
    'input_device',
    'town_style_choice',
  ]);
  assert.equal(props[0].app_version, props[1]);
  assert.equal(props[0].input_device, 'keyboard');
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
  await g.page.waitForFunction(() => window.posthog.calls.some((c) => c.e === 'webgl_context_lost'));
  assert.deepEqual((await named(g, 'webgl_context_lost'))[0].p, { mode: 'exam' });
  await g.page.context().close();
});

test('analytics: withdrawing consent stops game events, giving it again resumes them', ONE_TEST, async () => {
  const g = await game('yes');
  const r = await g.page.evaluate(() => {
    setConsent(false, 'settings');
    startDrive('exam');
    const off = window.posthog.calls.filter((c) => c.e === 'drive_started').length;
    const out = window.posthog.out;
    setConsent(true, 'settings');
    startDrive('exam');
    return [off, out, window.posthog.calls.filter((c) => c.e === 'drive_started').length];
  });
  assert.deepEqual(r, [0, true, 1]);
  assert.deepEqual(
    (await named(g, 'consent_decided')).map((c) => c.p),
    [
      { choice: 'yes', where: 'banner' },
      { choice: 'no', where: 'settings' },
      { choice: 'yes', where: 'settings' },
    ],
  );
  assert.equal(g.requests.filter((u) => /array\.js/.test(u)).length, 1, 'PostHog is loaded once');
  await g.page.context().close();
});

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
    await g.page.click('#consentYes');
    await g.page.waitForFunction(() => window.posthog && window.posthog.options);
    await g.page.evaluate(() => {
      setTimeout(() => {
        throw new Error('uncaught boom');
      });
      Promise.reject(new Error('rejected boom'));
    });
    await g.page.waitForFunction(() => window.posthog.errors.length >= 2);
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

test('analytics: a second init does not duplicate events', ONE_TEST, async () => {
  const g = await game('yes');
  const n = await g.page.evaluate(() => {
    analyticsInit();
    analyticsInit();
    startDrive('exam');
    return window.posthog.calls.filter((c) => c.e === 'drive_started').length;
  });
  assert.equal(n, 1);
  await g.page.context().close();
});

test('analytics: a blocked PostHog script changes nothing in the game', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.route('https://eu-assets.i.posthog.com/**', (r) => r.abort('blockedbyclient'));
  await g.page.evaluate(() => {
    localStorage.removeItem('fahrsimConsent');
    ANALYTICS.key = 'phc_test';
    analyticsInit();
  });
  await g.page.click('#consentYes');
  await g.page.waitForTimeout(500);
  const t = await g.page.evaluate(() => {
    startDrive('exam');
    for (let i = 0; i < 600; i++) step(DT);
    togglePause();
    togglePause();
    repeatInstruction();
    setConsent(true, 'settings');
    setConsent(false, 'settings');
    busEmit('examEnd');
    return EX.t;
  });
  await g.page.waitForTimeout(300);
  assert.ok(t > 9);
  assert.deepEqual(
    g.errors.filter((e) => !/posthog|ERR_BLOCKED|Failed to load resource/i.test(e)),
    [],
  );
  assert.equal(await g.page.evaluate(() => typeof window.posthog), 'undefined');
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
