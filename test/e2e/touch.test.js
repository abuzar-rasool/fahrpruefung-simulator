import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME, serve, browser, POLL } from '../helpers/browser.js';
import { FAKE } from '../helpers/analytics.js';

const ONE_TEST = { timeout: 240000 };
let srv;
let br;
const contexts = [];
test.before(async () => {
  srv = await serve();
  br = await browser();
});
test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.close().catch(() => {});
});
test.after(async () => {
  await br.close();
  srv.close();
});

async function phone(width, height) {
  const ctx = await br.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, locale: 'de-DE' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('fahrsimConsent', 'no'));
  await page.goto(srv.url + GAME + '?nointro&seed=7&phone');
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  return { page, errors };
}

const centre = async (page, sel) => {
  const b = await page.locator(sel).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

test('touch: wheel, pedals, handbrake, mirror and pause drive the car on a phone', ONE_TEST, async () => {
  const { page, errors } = await phone(844, 390);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('touch')), true);
  await page.evaluate(() => startDrive('train'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tWheel')).display), 'block');

  const hand = await centre(page, '#lpHand');
  await page.mouse.click(hand.x, hand.y);
  assert.equal(await page.evaluate(() => P.hand), false);

  const gas = await centre(page, '#tGas');
  await page.mouse.move(gas.x, gas.y);
  await page.mouse.down();
  await page.waitForFunction(() => P.v * 3.6 > 5, null, POLL);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => INPUT.held.has('Touch:gas')), false);

  const wheel = await centre(page, '#tWheel');
  await page.mouse.move(wheel.x, wheel.y);
  await page.mouse.down();
  await page.mouse.move(wheel.x + 45, wheel.y, { steps: 4 });
  assert.ok((await page.evaluate(() => INPUT.touchSteer)) > 0.3);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => INPUT.touchSteer), null);

  const mirror = await centre(page, '#lkM');
  await page.mouse.move(mirror.x, mirror.y);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => INPUT.held.has('Touch:mirror')), true);
  await page.mouse.up();

  await page.locator('#tPause').dispatchEvent('click');
  assert.equal(await page.evaluate(() => SIM.state), 'pause');
  assert.deepEqual(errors, []);
});

for (const [device, width, height] of [
  ['phone', 844, 390],
  ['tablet', 1180, 820],
])
  test(
    `touch: a drive on a ${device} shows no keyboard key, big buttons and nothing over the direction card`,
    ONE_TEST,
    async () => {
      const { page } = await phone(width, height);
      await page.evaluate(() => startDrive('train'));
      await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
      await page.waitForFunction(() => !document.getElementById('hint').hidden, null, POLL);
      const r = await page.evaluate(() => {
        exFault('yellow', 2, 'VB', 'Nichtbeachten des Gelblichts', 'Entered on amber');
        const box = (id) => document.getElementById(id).getBoundingClientRect();
        const keys = [...document.querySelectorAll('#drive kbd')].filter((k) => k.getClientRects().length).length;
        const small = ['indL', 'indR', 'lpHand', 'lpLight', 'lpWip', 'gearbox', 'lkL', 'lkM', 'lkR'].filter(
          (id) => Math.min(box(id).width, box(id).height) < 44,
        );
        const card = box('instr');
        return {
          keys,
          small,
          fault: document.querySelector('#toasts button')?.textContent || '',
          clear: box('tTop').right < card.left && card.right < box('toasts').left,
          inside: box('low').left >= box('tWheel').right && box('low').right <= box('tPedals').left,
        };
      });
      assert.equal(r.keys, 0, 'keys on ' + width);
      assert.deepEqual(r.small, [], 'targets on ' + width);
      assert.match(r.fault, /Erklärung ansehen/);
      assert.equal(r.clear, true, 'top row on ' + width);
      assert.equal(r.inside, true, 'bottom row on ' + width);
    },
  );

const rotateShown = (page) =>
  page.evaluate(() => {
    const el = document.getElementById('tRotate');
    const box = el.getBoundingClientRect();
    return (
      getComputedStyle(el).display === 'grid' &&
      box.width > 100 &&
      document.elementFromPoint(box.width / 2, box.height / 2)?.closest('#tRotate') === el
    );
  });

test('touch: an upright phone asks to turn it sideways on every screen, a sideways one plays', ONE_TEST, async () => {
  const { page } = await phone(390, 844);
  assert.equal(await rotateShown(page), true, 'menu on an upright phone');
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await rotateShown(page), true, 'drive on an upright phone');
  await page.setViewportSize({ width: 844, height: 390 });
  assert.equal(await rotateShown(page), false, 'drive on a sideways phone');
});

test('touch: an upright tablet keeps the menu and asks to turn only for the drive', ONE_TEST, async () => {
  const { page } = await phone(820, 1180);
  assert.equal(await rotateShown(page), false, 'menu on an upright tablet');
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await rotateShown(page), true, 'drive on an upright tablet');
});

test('touch: a desktop with a mouse shows no touch controls', ONE_TEST, async () => {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.goto(srv.url + GAME + '?nointro&seed=7');
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  await page.evaluate(() => startDrive('train'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('touch')), false);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('touch')).display), 'none');
});

test('phone gate: a phone sees "Please open Glowlane on a computer" and cannot start a drive', ONE_TEST, async () => {
  const ctx = await br.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'de-DE',
  });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.route('https://eu-assets.i.posthog.com/**', (r) =>
    r.fulfill({ contentType: 'text/javascript', body: FAKE }),
  );
  await page.goto(srv.url + GAME + '?nointro&seed=7');
  await page.waitForFunction(() => window.posthog && window.posthog.calls, null, POLL);
  await page.waitForFunction(() => window.posthog.calls.some((c) => c.e === 'unsupported_device_shown'), null, POLL);
  const shown = await page.evaluate(() => ({
    gate: !document.getElementById('phoneGate').hidden,
    menu: document.getElementById('menu').hidden,
    consent: document.getElementById('consent').hidden,
    text: document.getElementById('phoneGateT').textContent,
    renderer: !!window.renderer,
    event: window.posthog.calls.find((c) => c.e === 'unsupported_device_shown'),
    deviceType: window.posthog.props.device_type,
    cookieless: window.posthog.options.cookieless_mode,
  }));
  assert.equal(shown.gate, true);
  assert.equal(shown.menu, true);
  assert.equal(shown.consent, true);
  assert.match(shown.text, /Please open Glowlane on a computer\./);
  assert.match(shown.text, /Bitte öffne Glowlane auf einem Computer\./);
  assert.equal(shown.renderer, false);
  assert.deepEqual(shown.event.p, { device_type: 'mobile' });
  assert.equal(shown.deviceType, 'mobile');
  assert.equal(shown.cookieless, 'always');
  assert.equal(await page.locator('#phoneCopy').isVisible(), true);
});

test('phone gate: a desktop starts the game as before', ONE_TEST, async () => {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.goto(srv.url + GAME + '?nointro&seed=7');
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  assert.equal(await page.evaluate(() => document.getElementById('phoneGate').hidden), true);
  await page.evaluate(() => startDrive('train'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
});

test('touch: turning a tablet upright in the drive pauses it, turning it back shows the pause', ONE_TEST, async () => {
  const { page, errors } = await phone(1180, 820);
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.waitForFunction(() => SIM.state === 'pause', null, POLL);
  assert.equal(await rotateShown(page), true);
  assert.match(await page.locator('#tRotate').innerText(), /Bitte das Gerät quer halten/);
  await page.setViewportSize({ width: 1180, height: 820 });
  assert.equal(await rotateShown(page), false);
  await page.click('#bResume');
  assert.equal(await page.evaluate(() => SIM.state), 'drive');
  assert.deepEqual(errors, []);
});

test('touch: one tap on a laptop with a touch screen does not hide the keys for good', ONE_TEST, async () => {
  const ctx = await br.newContext({ viewport: { width: 1280, height: 800 }, locale: 'de-DE' });
  contexts.push(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.addInitScript(() => localStorage.setItem('fahrsimConsent', 'no'));
  await page.goto(srv.url + '?nointro&seed=7&mute');
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  const touched = () => page.evaluate(() => document.documentElement.classList.contains('touch'));
  const finger = await ctx.newCDPSession(page);
  await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 900, y: 300 }] });
  await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await touched(), true);
  await page.click('#bSettings');
  await page.click('#tab-keys');
  const empty = await page.evaluate(
    () => [...document.querySelectorAll('#keys .keyBtn')].filter((b) => !b.innerText.trim()).length,
  );
  assert.equal(empty, 0, 'the key list is readable on a touch screen');
  await page.evaluate(() => {
    toMenu();
    startDrive('free');
    INPUT.touchSteer = 0.5;
    INPUT.held.add('Touch:gas');
  });
  await page.keyboard.press('KeyW');
  assert.equal(await touched(), false);
  assert.deepEqual(await page.evaluate(() => [INPUT.touchSteer, INPUT.held.has('Touch:gas')]), [null, false]);
});
