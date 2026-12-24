import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';

const game = gameSuite();

test('the link from a replay opens the route that was driven', { timeout: 180000 }, async () => {
  const town = CITIES.find((c) => c.mockTest);
  const { page, errors } = await game('?nointro&mute&seed=2&town=' + town.id + '&city=1&route=exam');
  await page.click('#consentNo');
  const { first, second, link } = await page.evaluate(() => {
    startDrive('free');
    toMenu();
    startDrive('exam');
    const first = MAP.route.map((st) => st.out);
    toMenu();
    keepSeedOnce();
    startDrive('exam');
    return { first, second: MAP.route.map((st) => st.out), link: routeLink() };
  });
  assert.ok(first.length);
  assert.deepEqual(second, first);
  const asked = new URL(link).searchParams;
  assert.deepEqual([asked.get('seed'), asked.get('town'), asked.get('world')], ['2', town.id, null]);
  await page.goto(link);
  await page.waitForFunction(() => window.SIM?.state === 'drive' && SIM.mode === 'exam', null, POLL);
  assert.deepEqual(await page.evaluate(() => MAP.route.map((st) => st.out)), second);
  assert.deepEqual(errors, []);
});
