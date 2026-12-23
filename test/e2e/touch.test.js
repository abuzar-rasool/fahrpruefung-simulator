import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneSuite } from '../helpers/phone.js';
import { POLL } from '../helpers/browser.js';

const ONE_TEST = { timeout: 240000 };
const { phone } = phoneSuite();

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
