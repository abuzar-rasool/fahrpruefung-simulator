import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { GAME, POLL } from '../helpers/browser.js';
import { phoneSuite } from '../helpers/phone.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();
const { desktop, address } = phoneSuite();

const button = (g, screen) => g.page.locator(`#${screen} [data-fullscreen]`);
const shown = (g, screen) =>
  button(g, screen).evaluate((el) => ({
    full: !!document.fullscreenElement,
    pressed: el.getAttribute('aria-pressed'),
    icon: el.querySelector('use').getAttribute('href'),
    name: el.getAttribute('aria-label'),
  }));
const becomes = (g, full) =>
  g.page.waitForSelector(`[data-fullscreen][aria-pressed="${full}"]`, { state: 'attached', timeout: 30000 });
const OFF = { full: false, pressed: 'false', icon: '#i-fullscreen' };
const ON = { full: true, pressed: 'true', icon: '#i-fullscreen-exit' };

test('the button on the home screen switches full screen on and off, by mouse and by keyboard', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await g.page.click('#menu [data-lang-pick="de"]');
  assert.deepEqual(await shown(g, 'menu'), { ...OFF, name: 'Vollbild' });
  await button(g, 'menu').click();
  await becomes(g, true);
  assert.deepEqual(await shown(g, 'menu'), { ...ON, name: 'Vollbild' });
  await g.page.click('#menu [data-lang-pick="en"]');
  await button(g, 'menu').focus();
  await g.page.keyboard.press('Enter');
  await becomes(g, false);
  assert.deepEqual(await shown(g, 'menu'), { ...OFF, name: 'Full screen' });
  assert.deepEqual(g.errors, []);
});

test('leaving full screen during a drive pauses it, and the pause can switch it on again', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  await button(g, 'menu').click();
  await becomes(g, true);
  await g.page.evaluate(() => startDrive('train'));
  await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  await g.page.evaluate(() => document.exitFullscreen());
  await g.page.waitForFunction(() => SIM.state === 'pause', null, POLL);
  assert.equal((await shown(g, 'pause')).pressed, 'false');
  await button(g, 'pause').click();
  await becomes(g, true);
  assert.equal(await g.page.evaluate(() => SIM.state), 'pause', 'only the player goes on');
  await g.page.click('#bResume');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, !!document.fullscreenElement]), ['drive', true]);
  assert.deepEqual(g.errors, []);
});

test('a drive starts in full screen until the player leaves it, also on the next visit', ONE_TEST, async () => {
  const g = await game();
  const driving = () => g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  const full = () => g.page.evaluate(() => !!document.fullscreenElement);
  await g.page.click('#consentNo');
  await g.page.click('#bContinue');
  await becomes(g, true);
  await driving();
  await g.page.evaluate(() => document.exitFullscreen());
  await g.page.click('#bResume');
  await driving();
  assert.equal(await full(), false, 'going on does not bring it back');
  await g.page.reload();
  await g.page.click('#bContinue');
  await driving();
  assert.equal(await full(), false, 'the choice is still there after a new visit');
  assert.deepEqual(g.errors, []);
});

function leavesOnEscapeWithoutKeyboardLock() {
  let locked = false;
  navigator.keyboard.lock = async (keys) => {
    locked = keys.includes('Escape');
  };
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.code !== 'Escape' || !document.fullscreenElement || locked) return;
      ev.stopImmediatePropagation();
      document.exitFullscreen();
    },
    true,
  );
}

function leavesOnEscapeWithoutTheStandardOption() {
  Object.defineProperty(Navigator.prototype, 'keyboard', { get: () => undefined });
  const enter = Element.prototype.requestFullscreen;
  let option;
  Element.prototype.requestFullscreen = function (options) {
    option = options?.keyboardLock;
    return enter.call(this, options);
  };
  window.addEventListener(
    'keydown',
    (ev) => {
      if (ev.code !== 'Escape' || !document.fullscreenElement) return;
      if (option !== 'browser') ev.stopImmediatePropagation();
      setTimeout(() => (option !== 'browser' || !ev.defaultPrevented) && document.exitFullscreen());
    },
    true,
  );
}

for (const [name, rules] of Object.entries({
  'Chrome and Edge': leavesOnEscapeWithoutKeyboardLock,
  'Firefox and Safari': leavesOnEscapeWithoutTheStandardOption,
}))
  test(`Esc in full screen only pauses, and the next drive is in full screen again: ${name}`, ONE_TEST, async () => {
    const g = await game(undefined, rules);
    const start = async () => {
      await g.page.click('#bContinue');
      await becomes(g, true);
      await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
    };
    const now = () => g.page.evaluate(() => [SIM.state, !!document.fullscreenElement]);
    await g.page.click('#consentNo');
    await start();
    await g.page.keyboard.down('Escape');
    await g.page.keyboard.down('Escape');
    await g.page.keyboard.up('Escape');
    await g.page.waitForTimeout(500);
    assert.deepEqual(await now(), ['pause', true], 'a key that is held counts once');
    await g.page.keyboard.press('Escape');
    assert.deepEqual(await now(), ['drive', true]);
    await g.page.reload();
    await start();
    assert.deepEqual(g.errors, []);
  });

test('a link that starts a drive without a click starts it in the window', ONE_TEST, async () => {
  const page = await (await desktop()).newPage();
  await page.addInitScript(() => {
    localStorage.setItem('fahrsimConsent', 'no');
    const look = setInterval(() => {
      if (document.getElementById('drive')?.hidden !== false) return;
      clearInterval(look);
      setTimeout(() => console.log('full screen: ' + !!document.fullscreenElement), 1000);
    }, 100);
  });
  const told = page.waitForEvent('console', { predicate: (m) => m.text().startsWith('full screen'), ...POLL });
  await page.goto(address(GAME + '?nointro&seed=7&go=train&mute'));
  assert.equal((await told).text(), 'full screen: false');
});

test('when the browser says no, the drive starts as always, without a message', ONE_TEST, async () => {
  const g = await game(undefined, () => {
    Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('not allowed'));
  });
  await g.page.click('#consentNo');
  await g.page.click('#bContinue');
  await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.deepEqual(g.errors, []);
});

test('a browser without full screen shows no button', ONE_TEST, async () => {
  const g = await game(undefined, () => {
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false });
  });
  await g.page.click('#consentNo');
  assert.equal(await button(g, 'menu').isVisible(), false);
});
