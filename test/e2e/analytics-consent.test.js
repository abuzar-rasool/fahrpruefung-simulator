import test from 'node:test';
import assert from 'node:assert/strict';
import { AGREED, FAKE, analyticsSuite, calls, named, ONE_TEST } from '../helpers/analytics.js';
import { POLL } from '../helpers/browser.js';

const { game, openGame } = analyticsSuite();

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

test(
  'analytics: the consent answers look the same, neither has focus, and Enter gives no consent',
  ONE_TEST,
  async () => {
    const g = await game(null);
    const r = await g.page.evaluate(() => ({
      open: !document.getElementById('consent').hidden,
      active: document.activeElement ? document.activeElement.id : '',
      yes: document.getElementById('consentYes').className,
      no: document.getElementById('consentNo').className,
      text: document.getElementById('consentD').textContent,
    }));
    assert.equal(r.open, true);
    assert.ok(!['consentYes', 'consentNo'].includes(r.active), 'focused: ' + r.active);
    assert.equal(r.yes, r.no);
    assert.match(r.text, /Einstellungen/);
    assert.match(r.text, /Settings/);
    assert.match(r.text, /„Ja“ senden wir Fahrzeit, Fehler und Ladezeit, gespeichert in der EU/);
    assert.match(r.text, /“Yes” we send drive time, faults and load time, stored in the EU/);
    assert.match(r.text, /Auch dein ungefährer Ort wird dann gespeichert/);
    assert.match(r.text, /Your approximate place is then stored too/);
    await g.page.keyboard.press('Enter');
    await g.page.keyboard.press('Enter');
    await g.page.keyboard.press('Space');
    assert.equal(await g.page.evaluate(() => localStorage.getItem('fahrsimConsent')), null);
    assert.equal(g.requests.filter((u) => /posthog/.test(u)).length, 0);
    await g.page.context().close();
  },
);

test(
  'analytics: the consent panel keeps the keyboard inside, offers both languages and closes only by an answer',
  ONE_TEST,
  async () => {
    const g = await game(null);
    const active = () =>
      g.page.evaluate(() => ({
        inside: document.getElementById('consent').contains(document.activeElement),
        id: document.activeElement.id || document.activeElement.dataset.langPick || document.activeElement.tagName,
      }));
    assert.deepEqual(await active(), { inside: true, id: 'consentCard' });
    const order = [];
    for (let i = 0; i < 7; i++) {
      await g.page.keyboard.press('Tab');
      const at = await active();
      assert.ok(at.inside, 'Tab ' + (i + 1) + ' left the panel: ' + at.id);
      order.push(at.id);
    }
    assert.deepEqual(order.slice(0, 5), ['de', 'en', 'A', 'consentYes', 'consentNo']);
    for (let i = 0; i < 7; i++) {
      await g.page.keyboard.press('Shift+Tab');
      assert.ok((await active()).inside);
    }
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.locator('#consent').isVisible(), true);
    await g.page.click('#consent [data-lang-pick="en"]');
    assert.match(await g.page.locator('#consentT').innerText(), /^Allow anonymous usage statistics\?$/);
    assert.equal(await g.page.evaluate(() => localStorage.getItem('fahrsimConsent')), null);
    await g.page.click('#consentNo');
    await g.page.waitForFunction(() => document.activeElement.id === 'bContinue');
    await g.page.context().close();
  },
);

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

test('analytics: the box in the settings follows the first answer and an answer in another tab', ONE_TEST, async () => {
  const g = await game('yes');
  const box = g.page.locator('#oStats');
  assert.equal(await box.isChecked(), true);
  const row = await g.page.locator('#oStatsRow').textContent();
  assert.match(row, /dein ungefährer Ort.*your approximate place/, 'the switch says what a yes stores');
  await g.page.evaluate(() => startDrive('exam'));
  const other = await g.page.context().newPage();
  await other.goto(new URL('/privacy.html', g.page.url()).href);
  await other.evaluate(() => localStorage.setItem('fahrsimConsent', 'no'));
  await g.page.waitForFunction(() => window.posthog.out === true, null, POLL);
  assert.equal(await box.isChecked(), false);
  await g.page.evaluate(() => busEmit('examEnd'));
  assert.deepEqual(await named(g, 'drive_ended'), []);
  assert.equal(await g.page.evaluate(() => localStorage.getItem('fahrsimDrives')), null);
  await other.evaluate((value) => localStorage.setItem('fahrsimConsent', value), AGREED);
  await g.page.waitForFunction(() => window.posthog.out === false, null, POLL);
  assert.equal(await box.isChecked(), true);
  await g.page.context().close();
});

async function returning(answer) {
  const g = await openGame();
  await g.page
    .context()
    .route('https://eu-assets.i.posthog.com/**', (r) => r.fulfill({ contentType: 'text/javascript', body: FAKE }));
  await g.page.evaluate((value) => {
    if (!document.getElementById('consent').hidden) document.getElementById('consentNo').click();
    localStorage.setItem('fahrsimConsent', value);
    localStorage.setItem('fahrsimDrives', '7');
    localStorage.setItem('fahrsimStats', '{"examsFinished":2}');
    ANALYTICS.key = 'phc_test';
    analyticsInit();
  }, answer);
  return {
    g,
    asked: () => g.page.locator('#consent').isVisible(),
    loaded: () => g.requests.filter((url) => /posthog/.test(url)).length,
    kept: () =>
      g.page.evaluate(() => ['fahrsimConsent', 'fahrsimDrives', 'fahrsimStats'].map((k) => localStorage.getItem(k))),
    driven: async () => {
      await g.page.evaluate(() => startDrive('exam'));
      return (await named(g, 'drive_started')).map((c) => c.p.drive_number);
    },
  };
}
const libraryReady = (page) => page.waitForFunction(() => window.posthog?.options, null, POLL);

test(
  'analytics: a "yes" to the text without the place is asked for once more, and nothing is sent before',
  ONE_TEST,
  async () => {
    const { g, asked, loaded, kept, driven } = await returning('yes');
    const box = g.page.locator('#oStats');
    assert.deepEqual([await asked(), await box.isChecked()], [true, false]);
    await g.page.evaluate(() => {
      startDrive('exam');
      for (let i = 0; i < 600; i++) step(DT);
      toMenu();
    });
    assert.equal(loaded(), 0);
    assert.deepEqual(await kept(), ['yes', '7', '{"examsFinished":2}'], 'the counters wait for the answer too');
    await g.page.locator('#consentYes').dispatchEvent('click');
    await libraryReady(g.page);
    assert.deepEqual([await asked(), await box.isChecked()], [false, true]);
    assert.deepEqual(await driven(), [8], 'the count goes on');
    await g.page.evaluate(() => analyticsInit());
    assert.equal(await asked(), false, 'the new answer stays');
  },
);

test('analytics: who now says "no" loses the old counters', ONE_TEST, async () => {
  const { g, kept } = await returning('yes');
  await g.page.locator('#consentNo').dispatchEvent('click');
  await libraryReady(g.page);
  assert.deepEqual(await kept(), ['no', null, null]);
  assert.equal(await g.page.evaluate(() => window.posthog.out), true);
});

test('analytics: who said "no" before is not asked again', ONE_TEST, async () => {
  const { g, asked, kept } = await returning('no');
  await libraryReady(g.page);
  assert.equal(await asked(), false);
  assert.equal(await g.page.locator('#oStats').isChecked(), false);
  assert.equal((await kept())[0], 'no');
});

test('analytics: an answer in another tab closes the question here and counts here too', ONE_TEST, async () => {
  for (const [answer, out] of [
    [AGREED, false],
    ['no', true],
  ]) {
    const { g, asked } = await returning('yes');
    const other = await g.page.context().newPage();
    await other.goto(new URL('/privacy.html', g.page.url()).href);
    await other.evaluate((value) => localStorage.setItem('fahrsimConsent', value), answer);
    await libraryReady(g.page);
    assert.equal(await asked(), false);
    assert.equal(await g.page.evaluate(() => document.documentElement.classList.contains('consent-open')), false);
    assert.equal(await g.page.locator('#oStats').isChecked(), !out);
    assert.equal(await g.page.evaluate(() => window.posthog.out), out);
    await g.page.context().close();
  }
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
  const g = await openGame();
  await g.page.route('https://eu-assets.i.posthog.com/**', (r) => r.abort('blockedbyclient'));
  await g.page.evaluate(() => {
    localStorage.removeItem('fahrsimConsent');
    ANALYTICS.key = 'phc_test';
    analyticsInit();
  });
  await g.page.locator('#consentYes').dispatchEvent('click');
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
