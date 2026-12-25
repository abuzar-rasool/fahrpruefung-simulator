import test from 'node:test';
import assert from 'node:assert/strict';
import { POLL } from '../helpers/browser.js';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();

const colours = () => {
  render();
  const small = document.createElement('canvas');
  Object.assign(small, { width: 64, height: 40 });
  const pen = small.getContext('2d');
  pen.drawImage(document.getElementById('view'), 0, 0, small.width, small.height);
  const { data } = pen.getImageData(0, 0, small.width, small.height);
  const count = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const colour = [data[i] >> 4, data[i + 1] >> 4, data[i + 2] >> 4].join();
    count.set(colour, (count.get(colour) ?? 0) + 1);
  }
  return { different: count.size, mostOfOne: Math.max(...count.values()) / (small.width * small.height) };
};

test('a drive on the joined map shows a picture', { timeout: 180000 }, async () => {
  const { page, errors, failed } = await game('?nointro&mute&world=rhein-main&place=offenbach-start&go=roam');
  await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  assert.deepEqual(await page.evaluate(() => [MAP.world.id, P.e.street]), ['rhein-main', 'Luisenstraße']);
  const seen = await page.evaluate(colours);
  assert.ok(seen.different > 40 && seen.mostOfOne < 0.5, JSON.stringify(seen));
  assert.deepEqual([errors, failed], [[], []]);
});
