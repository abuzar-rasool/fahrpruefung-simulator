import test from 'node:test';
import assert from 'node:assert/strict';
import { AGREED, analyticsSuite, FAKE, named, keys, ONE_TEST } from '../helpers/analytics.js';
import { POLL, browser, publicAddress, serve } from '../helpers/browser.js';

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
  if (s.turns) assert.ok(s.shoulder_checks_per_turn >= 0);
  assert.equal(s.mirror_checks_per_turn, null, 'only the camera can see a look into the mirror');
  const ended = await named(g, 'drive_ended');
  assert.equal(ended.length, 1);
  await g.page.context().close();
});

const failedLoad = async (choice, prepare) => {
  const srv = await serve();
  const br = await browser();
  try {
    const page = await (await br.newContext({ locale: 'de-DE' })).newPage();
    await page.route(/posthog\.com/, (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE }));
    await page.addInitScript((c) => localStorage.setItem('fahrsimConsent', c), choice);
    await prepare(page);
    await page.goto(publicAddress(srv.url) + 'drive.html?nointro&town=frankfurt&city=1&seed=7&mute');
    await page.waitForSelector('html.boot-fail', { timeout: 90000 });
    await page.waitForFunction(() => window.posthog?.calls.some((c) => c.e === '$pageview'), null, POLL);
    await page.evaluate(() => Promise.reject(new Error('rejected boom')) && null);
    await page.waitForTimeout(300);
    return await page.evaluate(() => ({
      failures: window.posthog.calls.filter((c) => c.e === 'load_failed').map((c) => c.p),
      errors: window.posthog.errors.map((e) => e.m),
    }));
  } finally {
    await br.close();
    srv.close();
  }
};
const withoutGraphics = (refusal) => (page) =>
  page.addInitScript((statusMessage) => {
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => ({ requestAdapter: async () => null }) });
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
      if (!/webgl/.test(kind)) return real.call(this, kind, ...rest);
      this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror', { statusMessage }));
      return null;
    };
  }, refusal);
const withoutCity = (page) => page.route(/graph\.json/, (r) => r.abort());

test(
  'analytics: a failed start says why, and missing graphics are not also reported as an error',
  ONE_TEST,
  async () => {
    const seen = async (prepare) => await failedLoad(AGREED, prepare);
    assert.deepEqual(await seen(withoutGraphics('Could not create a WebGL context')), {
      failures: [{ reason: 'graphics' }],
      errors: ['rejected boom'],
    });
    assert.deepEqual((await seen(withoutGraphics('Web page caused context loss and was blocked'))).failures, [
      { reason: 'graphics_blocked' },
    ]);
    assert.deepEqual((await seen(withoutCity)).failures, [{ reason: 'download' }]);
  },
);

test('analytics: a failed start is not sent without consent', ONE_TEST, async () => {
  assert.deepEqual(await failedLoad('no', withoutCity), { failures: [], errors: [] });
});

test('analytics: a visit from the own computer sends nothing, whatever was answered', ONE_TEST, async () => {
  const srv = await serve();
  const br = await browser({ picture: false });
  try {
    for (const host of ['127.0.0.1', 'localhost'])
      for (const choice of [AGREED, 'no']) {
        const page = await (await br.newContext({ locale: 'de-DE' })).newPage();
        const sent = [];
        await page.route(/posthog\.com/, (r) => {
          sent.push(r.request().url());
          return r.fulfill({ contentType: 'text/javascript', body: FAKE });
        });
        await page.addInitScript((c) => localStorage.setItem('fahrsimConsent', c), choice);
        await page.goto(srv.url.replace('127.0.0.1', host) + 'drive.html?nointro&seed=7&mute');
        await page.waitForFunction(() => document.documentElement.dataset.boot === 'ready', null, POLL);
        await page.evaluate(() => Promise.reject(new Error('rejected boom')) && null);
        await page.waitForTimeout(300);
        assert.deepEqual(sent, [], host + ' ' + choice);
        await page.context().close();
      }
  } finally {
    await br.close();
    srv.close();
  }
});
