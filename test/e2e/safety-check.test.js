import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();
const QUERY = '?nointro&seed=7&mute&safety';
const state = (page) =>
  page.evaluate(() => ({
    state: SIM.state,
    open: !document.getElementById('safety').hidden,
    home: !document.getElementById('menu').hidden,
    faults: EX.faults.length,
  }));

test('the mock test starts with two safety questions that never count, wrong answers included', ONE_TEST, async () => {
  const { page, errors } = await game(QUERY);
  await page.locator('#consentNo').click();
  await page.evaluate(() => startDrive('exam'));
  assert.deepEqual(await state(page), { state: 'menu', open: true, home: false, faults: 0 });
  for (const question of [1, 2]) {
    const rows = page.locator('#safetyList .listRow');
    assert.equal(await rows.count(), 3);
    assert.equal(await page.locator('#bSafetyNext').isVisible(), false);
    await rows.first().click();
    assert.equal(await page.locator('#safetyList [data-result="right"]').count(), 1, `question ${question}`);
    assert.ok((await page.locator('#safetyWhy').innerText()).trim());
    assert.equal(await page.evaluate(() => document.activeElement.id), 'bSafetyNext');
    await page.keyboard.press('Enter');
  }
  assert.deepEqual(await state(page), { state: 'drive', open: false, home: false, faults: 0 });
  assert.equal(await page.evaluate(() => SIM.mode), 'exam');
  assert.deepEqual(errors, []);
});

test('the safety check can be skipped, and going back starts no drive', ONE_TEST, async () => {
  const { page, errors } = await game(QUERY);
  await page.locator('#consentNo').click();
  await page.evaluate(() => startDrive('exam'));
  await page.keyboard.press('Escape');
  assert.deepEqual(await state(page), { state: 'menu', open: false, home: true, faults: 0 });
  await page.evaluate(() => startDrive('exam'));
  await page.locator('#bSafetySkip').click();
  assert.deepEqual(await state(page), { state: 'drive', open: false, home: false, faults: 0 });
  assert.deepEqual(errors, []);
});

test('a practice drive has no safety check', ONE_TEST, async () => {
  const { page } = await game(QUERY);
  await page.evaluate(() => startDrive('free'));
  assert.deepEqual(await state(page), { state: 'drive', open: false, home: false, faults: 0 });
});
