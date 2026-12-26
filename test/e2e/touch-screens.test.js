import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME, POLL } from '../helpers/browser.js';
import { phoneSuite } from '../helpers/phone.js';

const ONE_TEST = { timeout: 240000 };
const { phone, desktop, address } = phoneSuite();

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
  assert.equal(await page.locator('#bHomeCam').isVisible(), false, 'the camera is an extra for computers');
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await rotateShown(page), true, 'drive on an upright tablet');
});

test('touch: a desktop with a mouse shows no touch controls', ONE_TEST, async () => {
  const ctx = await desktop();
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.goto(address(GAME + '?nointro&seed=7'));
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  await page.evaluate(() => startDrive('train'));
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains('touch')), false);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('touch')).display), 'none');
});

test('a computer that opens a drive link stays there and starts the game', ONE_TEST, async () => {
  const ctx = await desktop();
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  const drive = address(GAME + '?nointro&seed=7&mute');
  await page.goto(drive);
  await page.waitForFunction(() => !!window.renderer, null, { ...POLL, timeout: 120000 });
  assert.equal(page.url(), drive);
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
  const ctx = await desktop();
  const page = await ctx.newPage();
  page.setDefaultTimeout(POLL.timeout);
  await page.addInitScript(() => localStorage.setItem('fahrsimConsent', 'no'));
  await page.goto(address('?nointro&seed=7&mute'));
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
