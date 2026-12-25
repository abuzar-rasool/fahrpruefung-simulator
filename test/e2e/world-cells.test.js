import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { cellFile, testFile, testNumber } from '../../js/core/world-format.js';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';
import { twoCentres } from '../helpers/world.js';

const { world, records, tests } = bakeWorld(twoCentres(), { testCount: 3 });
const base = '/worlds/two-centres/';
const files = new Map([
  [base + 'world.json', JSON.stringify(world)],
  ['/towns/' + world.graph.id + '/v1/index.json', JSON.stringify({ buildings: { tiles: [] } })],
  ...world.keys.map((key) => [base + cellFile(key), cellText(records, key)]),
  ...tests.map((t) => [base + testFile(t.id, t.number), JSON.stringify(t)]),
]);
const game = gameSuite(files);
const seed = 5;
const planned = tests.find((t) => t.id === 'east' && t.number === testNumber(world, 'east', seed));
const driving = () => window.SIM?.state === 'drive' && SIM.mode === 'exam' && MAP.route.length > 0;
const outs = () => MAP.route.map((st) => st.out);

test('a map in cells drives the same test again and from its shared link', { timeout: 180000 }, async () => {
  const { page, errors } = await game('?nointro&mute&world=two-centres&place=east&seed=' + seed);
  await page.click('#consentNo');
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(driving, null, POLL);
  const first = await page.evaluate(outs);
  assert.deepEqual(
    first,
    planned.route.map((st) => st.out),
  );
  await page.evaluate(() => {
    toMenu();
    keepSeedOnce();
    startDrive('exam');
  });
  await page.waitForFunction(driving, null, POLL);
  assert.deepEqual(await page.evaluate(outs), first);
  const link = await page.evaluate(() => routeLink());
  await page.goto(link);
  await page.waitForFunction(driving, null, POLL);
  assert.deepEqual(await page.evaluate(outs), first);
  assert.deepEqual(errors, []);
});

test('a drive that is still loading does not start after the way back to the menu', { timeout: 180000 }, async () => {
  const { page, errors } = await game('?nointro&mute&world=two-centres&place=east&seed=' + seed);
  await page.click('#consentNo');
  for (const mode of ['free', 'exam']) {
    await page.evaluate((m) => {
      startDrive(m);
      toMenu();
    }, mode);
    await page.waitForTimeout(3000);
    assert.equal(await page.evaluate(() => SIM.state), 'menu', mode);
    assert.ok(await page.locator('#menu').isVisible(), mode);
  }
  await page.evaluate(() => startDrive('exam'));
  await page.waitForFunction(driving, null, POLL);
  assert.deepEqual(errors, []);
});

test('a start without a test opens free roam from a link that asks for one', { timeout: 180000 }, async () => {
  const { page, errors } = await game('?nointro&mute&world=two-centres&place=other&go=exam&seed=1');
  await page.waitForFunction(() => window.SIM?.state === 'drive', null, POLL);
  assert.deepEqual(await page.evaluate(() => [SIM.mode, MAP.route.length, MAP.info.testAvailable]), ['free', 0, false]);
  assert.deepEqual(errors, []);
});

test('a start on a map in cells waits for no picture', { timeout: 180000 }, async () => {
  const { page, errors } = await game('?nointro&mute&world=two-centres&place=east&seed=' + seed);
  await page.click('#consentNo');
  await page.evaluate(() => {
    globalThis.requestAnimationFrame = () => 0;
  });
  for (const mode of ['exam', 'free']) {
    await page.evaluate((mode) => startDrive(mode), mode);
    await page.waitForFunction((mode) => SIM.state === 'drive' && SIM.mode === mode, mode, POLL);
    await page.evaluate(() => toMenu());
  }
  assert.deepEqual(errors, []);
});
