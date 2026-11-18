import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, browser, openGame as open } from '../helpers/browser.js';

const pages = [];
async function openGame(...args) {
  const g = await open(...args);
  pages.push(g);
  return g;
}

const ONE_TEST = { timeout: 180000 };
let srv;
let br;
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

test('the menu loads with no errors and no missing files', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '');
  await g.page.waitForTimeout(1000);
  assert.equal(await g.page.evaluate(() => !document.getElementById('menu').hidden), true, 'menu not shown');
  assert.deepEqual(g.errors, []);
  assert.deepEqual(g.failed, []);
  await g.page.context().close();
});

test('every mode starts and runs: exam, practice, free driving, demonstration', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  for (const mode of ['exam', 'train', 'free', 'demo']) {
    const r = await g.page.evaluate((m) => {
      startDrive(m);
      for (let i = 0; i < 60 * 20 && SIM.state === 'drive'; i++) step(DT);
      return { state: SIM.state, t: EX.t };
    }, mode);
    await g.page.waitForTimeout(300);
    assert.equal(r.state, 'drive', mode);
    assert.ok(r.t > 19, mode);
    await g.page.evaluate(() => toMenu());
  }
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test(
  'signs: the official drawings are used, and almost no sign hides another one from the driver',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const st = await g.page.evaluate(() => W3.signStats);
    assert.ok(st.real >= 35, `only ${st.real} of ${st.kinds} kinds of sign use the official drawing`);
    assert.ok(st.blocked <= 6, `${st.blocked} sign posts still hide another sign`);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test(
  'the instruction card disappears once the instruction has been followed, and comes back on request',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const r = await g.page.evaluate(() => {
      startDrive('demo');
      for (let i = 0; i < 60 * 240 && !(EX.said && EX.said.until); i++) step(DT);
      const said = EX.said;
      for (let i = 0; i < 60 * 120 && said && said.until && EX.plan.includes(said.until); i++) step(DT);
      for (let i = 0; i < 30 && EX.said === said; i++) step(DT);
      return { text: said && said.de, followed: !!said && !EX.plan.includes(said.until) };
    });
    assert.ok(r.followed, 'no route instruction was said and followed');
    await g.page
      .waitForFunction(
        (text) =>
          document.getElementById('instr').classList.contains('gone') ||
          document.getElementById('instrDe').textContent !== text,
        r.text,
        { timeout: 15000 },
      )
      .catch(() => {});
    const card = await g.page.evaluate(() => ({
      gone: document.getElementById('instr').classList.contains('gone'),
      text: document.getElementById('instrDe').textContent,
    }));
    assert.ok(card.gone || card.text !== r.text, 'the followed instruction is still on the card: ' + r.text);
    await g.page.evaluate(() => repeatInstruction());
    await g.page.waitForTimeout(50);
    assert.equal(await g.page.evaluate(() => document.getElementById('instr').classList.contains('gone')), false);
    assert.deepEqual(g.errors, []);
    await g.page.context().close();
  },
);

test('analytics: nothing without consent; with consent, anonymous drive and fault events', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  const fake = `window.posthog = { events: [], init() {}, register() {}, opt_out_capturing() { this.out = true; },
    capture(e, p) { this.events.push([e, p]); } };`;
  await g.page.route('https://eu-assets.i.posthog.com/**', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: fake }),
  );
  assert.equal(g.requests.filter((u) => /posthog/.test(u)).length, 0, 'no key: nothing is loaded');
  const shown = await g.page.evaluate(() => {
    localStorage.removeItem('fahrsimConsent');
    ANALYTICS.key = 'phc_test';
    analyticsInit();
    return !document.getElementById('consent').hidden;
  });
  assert.equal(shown, true, 'the consent question is shown');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => startDrive('demo'));
  await g.page.waitForTimeout(300);
  assert.equal(g.requests.filter((u) => /posthog/.test(u)).length, 0, 'declined: nothing is loaded');
  await g.page.evaluate(() => setConsent(true));
  await g.page.waitForFunction(() => window.posthog && window.posthog.capture);
  const events = await g.page.evaluate(() => {
    startDrive('demo');
    for (let i = 0; i < 60 * 130; i++) step(DT);
    return window.posthog.events.map((e) => e[0]);
  });
  assert.ok(events.includes('drive_started') && events.includes('drive_progress'), 'events: ' + events);
  const props = await g.page.evaluate(() => JSON.stringify(window.posthog.events.map((e) => e[1])));
  assert.doesNotMatch(props, /@|name|email/i, 'no personal data in the events');
  await g.page.context().close();
});

const FAKE_POSTHOG = `window.posthog = { events: [], errors: [], init(k, o) { this.options = o; }, onFeatureFlags(cb) { cb(); }, props: {}, register(p) { Object.assign(this.props, p); },
  opt_out_capturing() { this.out = true; }, opt_in_capturing() { this.out = false; }, isFeatureEnabled(f) { return f === 'practice-lane-hints' ? false : undefined; },
  capture(e, p) { if (!this.out) this.events.push([e, p]); }, captureException(e, p) { this.errors.push(e.message); this.errorProps = p; } };`;

async function gameWithFakePosthog() {
  const g = await openGame(br, srv.url);
  await g.page.route('https://eu-assets.i.posthog.com/**', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: FAKE_POSTHOG }),
  );
  await g.page.evaluate(() => {
    localStorage.removeItem('fahrsimConsent');
    ANALYTICS.key = 'phc_test';
  });
  return g;
}

test('analytics: errors are sent as exceptions only after consent', ONE_TEST, async () => {
  const g = await gameWithFakePosthog();
  await g.page.evaluate(() => {
    analyticsInit();
    setTimeout(() => {
      throw new Error('before consent');
    });
  });
  await g.page.waitForTimeout(300);
  assert.equal(await g.page.evaluate(() => !!window.posthog), false, 'nothing is loaded before consent');
  assert.deepEqual(await g.page.evaluate(() => SIM.flags), {}, 'no flags without consent');
  await g.page.evaluate(() => setConsent(true));
  await g.page.waitForFunction(() => window.posthog && window.posthog.captureException);
  await g.page.evaluate(() => {
    setTimeout(() => {
      throw new Error('uncaught boom');
    });
    Promise.reject(new Error('rejected boom'));
  });
  await g.page.waitForFunction(() => window.posthog.errors.length >= 2);
  const errors = await g.page.evaluate(() => window.posthog.errors);
  assert.ok(errors.includes('uncaught boom') && errors.includes('rejected boom'), 'errors: ' + errors);
  assert.ok(!errors.includes('before consent'));
  assert.deepEqual(await g.page.evaluate(() => SIM.flags), { 'practice-lane-hints': false }, 'flag from PostHog');
  const opts = await g.page.evaluate(() => window.posthog.options);
  assert.equal(opts.disable_session_recording, true);
  assert.equal(opts.autocapture, false);
  assert.equal(opts.capture_heatmaps, false);
  assert.deepEqual(opts.capture_performance, { web_vitals: true, network_timing: false });
  const extra = await g.page.evaluate(() => [window.posthog.props.app_version, window.posthog.errorProps, APP_VERSION]);
  assert.equal(extra[0], extra[2]);
  assert.match(extra[1].$exception_fingerprint, /^Error: (uncaught|rejected) boom$/);
  await g.page.context().close();
});

test('analytics: the survey trigger is sent only after consent and only for finished drives', ONE_TEST, async () => {
  const g = await gameWithFakePosthog();
  await g.page.evaluate(() => {
    analyticsInit();
    startDrive('exam');
    busEmit('examEnd');
  });
  await g.page.waitForTimeout(300);
  assert.equal(g.requests.filter((u) => /posthog/.test(u)).length, 0, 'no consent: nothing is loaded');
  await g.page.evaluate(() => setConsent(true));
  await g.page.waitForFunction(() => window.posthog && window.posthog.capture);
  const events = await g.page.evaluate(() => {
    startDrive('demo');
    busEmit('examEnd');
    startDrive('exam');
    busEmit('menu');
    startDrive('exam');
    busEmit('examEnd');
    return window.posthog.events.map((e) => e[0] + ':' + (e[1] && e[1].reason ? e[1].reason : e[1] && e[1].mode));
  });
  assert.deepEqual(
    events.filter((e) => e.startsWith('drive_finished')),
    ['drive_finished:exam'],
    'events: ' + events,
  );
  assert.equal(await g.page.evaluate(() => window.posthog.options.disable_surveys), false);
  await g.page.context().close();
});

test('analytics: one performance sample per drive after 60 s, only after consent', ONE_TEST, async () => {
  const g = await gameWithFakePosthog();
  await g.page.evaluate(() => {
    analyticsInit();
    setConsent(true);
  });
  await g.page.waitForFunction(() => window.posthog && window.posthog.capture);
  await g.page.evaluate(() => startDrive('demo'));
  await g.page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))),
  );
  const samples = await g.page.evaluate(() => {
    for (let i = 0; i < 60 * 70; i++) step(DT);
    for (let i = 0; i < 60 * 70; i++) step(DT);
    return window.posthog.events.filter((e) => e[0] === 'perf_sample').map((e) => e[1]);
  });
  assert.equal(samples.length, 1, 'one sample: ' + JSON.stringify(samples));
  const s = samples[0];
  assert.deepEqual(Object.keys(s).sort(), ['fps', 'frame_ms', 'frames', 'gpu', 'mode', 'town_style']);
  assert.ok(s.frames > 0 && s.frame_ms > 0 && s.fps > 0, JSON.stringify(s));
  assert.equal(typeof s.gpu, 'string');
  await g.page.context().close();
});

test('analytics: consent withdrawn and given again in one visit captures again', ONE_TEST, async () => {
  const g = await gameWithFakePosthog();
  await g.page.evaluate(() => {
    analyticsInit();
    setConsent(true);
  });
  await g.page.waitForFunction(() => window.posthog && window.posthog.capture);
  const counts = await g.page.evaluate(() => {
    setConsent(false);
    startDrive('exam');
    const off = window.posthog.events.filter((e) => e[0] === 'drive_started').length;
    setConsent(true);
    startDrive('exam');
    const on = window.posthog.events.filter((e) => e[0] === 'drive_started').length;
    return [off, on];
  });
  assert.deepEqual(counts, [0, 1]);
  assert.equal(g.requests.filter((u) => /array\.js/.test(u)).length, 1, 'PostHog is loaded once');
  await g.page.context().close();
});

test('the exam report opens with the faults of the drive', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  const text = await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'Überschreiten', 'Over the speed limit', 1);
    showReport();
    return document.getElementById('repBody').textContent;
  });
  assert.match(text, /Over the speed limit/);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('the demonstration drive turns smoothly (no view jumps of more than 3 degrees per frame)', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?nointro&seed=43051');
  const maxStep = await g.page.evaluate(() => {
    startDrive('demo');
    let prev = P.h;
    let max = 0;
    for (let i = 0; i < 1500; i++) {
      step(DT);
      max = Math.max(max, Math.abs(wrapPi(P.h - prev)));
      prev = P.h;
    }
    return max;
  });
  assert.ok(maxStep < 3 / 57.3, `largest heading step ${(maxStep * 57.3).toFixed(1)} deg`);
  await g.page.context().close();
});

test('the demonstration shows its looks: the view turns for mirror and shoulder checks', ONE_TEST, async () => {
  const g = await openGame(br, srv.url, '?nointro&seed=43051');
  const maxYaw = await g.page.evaluate(() => {
    startDrive('demo');
    let max = 0;
    for (let i = 0; i < 3600; i++) {
      step(DT);
      max = Math.max(max, Math.abs(P.lookYaw));
    }
    return max;
  });
  assert.ok(maxYaw > 1.2, `the view never turned to a shoulder check (max ${maxYaw.toFixed(2)} rad)`);
  const glances = await g.page.evaluate(() => {
    startDrive('demo');
    const seen = new Set();
    for (let i = 0; i < 60 * 30; i++) {
      step(DT);
      if (P.lookAt) seen.add(P.lookAt);
    }
    return [...seen].sort();
  });
  for (const k of ['mirror', 'mirrorL', 'shL'])
    assert.ok(glances.includes(k), `pulling out, the demo never looked at ${k} (saw ${glances})`);
  await g.page.context().close();
});

test('without ?live the page sends nothing to the developer log server', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'x', 'x', 1);
  });
  await g.page.waitForTimeout(500);
  assert.equal(g.requests.filter((u) => u.includes(':8766')).length, 0);
  assert.equal(await g.page.evaluate(() => typeof window.LIVELOG), 'undefined');
  await g.page.context().close();
});

test('security: crafted saved settings cannot change object prototypes or break the page', ONE_TEST, async () => {
  const g = await openGame(br, srv.url);
  await g.page.evaluate(() =>
    localStorage.setItem(
      'fahrsim',
      '{"__proto__":{"polluted":1},"constructor":{"x":1},"keys":{"gas":[1,"<img src=x onerror=alert(1)>"],"brake":"KeyS"},"fov":70}',
    ),
  );
  await g.page.reload();
  const r = await g.page.evaluate(async () => {
    for (let i = 0; i < 600 && !(typeof renderer !== 'undefined' && renderer); i++)
      await new Promise((ok) => setTimeout(ok, 100));
    return {
      polluted: {}.polluted,
      optPolluted: SIM.opt.polluted,
      gas: INPUT.map.gas,
      brake: INPUT.map.brake,
      fov: SIM.opt.fov,
    };
  });
  assert.equal(r.polluted, undefined);
  assert.equal(r.optPolluted, undefined);
  assert.deepEqual(r.gas, ['ArrowUp', 'KeyW', 'Pad:gas'], 'invalid key list falls back to the default');
  assert.deepEqual(r.brake, ['ArrowDown', 'KeyS', 'Pad:brake']);
  assert.equal(r.fov, 70, 'valid settings are still loaded');
  assert.deepEqual(g.errors, []);
  await g.page.evaluate(() => localStorage.removeItem('fahrsim'));
  await g.page.context().close();
});

test(
  'security: the page has a Content Security Policy that only allows its own scripts, the face-tracking CDN and EU analytics',
  ONE_TEST,
  async () => {
    const g = await openGame(br, srv.url);
    const csp = await g.page.evaluate(
      () => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
    );
    assert.match(
      csp,
      /script-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/eu-assets\.i\.posthog\.com 'wasm-unsafe-eval';/,
    );
    assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /'unsafe-eval'/, 'no general eval');
    await g.page.context().close();
  },
);
