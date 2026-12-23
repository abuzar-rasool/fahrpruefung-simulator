import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();
const ROUTE = '?town=offenbach&city=1&nointro&seed=7';
const ROW = '#spotList [data-item="lesson:junction-bleichstrasse"]';

const demoDrives = () => {
  P.hand = false;
  apStart();
  AP.mode = 'road';
  AP.g = Object.assign(mkVeh('car'), { isGhost: true, aggr: false, v0f: 0.93, T: 2.1 });
  placeOnLane(AP.g, P.e, P.dir, P.e.lane[P.dir].project(P.x, P.z).s);
};

test(
  'at a real junction the list tells the facts, the cyclist comes, and the result says how it went',
  { timeout: 300000 },
  async () => {
    const g = await game(ROUTE);
    const { page } = g;
    await page.click('#consentNo');
    await page.waitForFunction(() => document.documentElement.classList.contains('boot-ready') && window.cityFacts?.());
    await page.evaluate(() => APP.openFreePicker({ practise: true }));
    assert.match(
      await page.locator(ROW).innerText(),
      /16 Unfälle mit Verletzten, davon 11 mit einem Rad von der Seite/,
    );
    await page.click(ROW);
    await page.click('#spotGoBtn');
    await page.waitForFunction(() => SIM.state === 'drive');
    assert.deepEqual(await page.evaluate(() => [SIM.lesson.id, SCENE.now.actors.map((v) => v.type)]), [
      'junction-bleichstrasse',
      ['bike'],
    ]);
    await page.evaluate(demoDrives);
    for (let i = 0; i < 60; i++) {
      const over = await page.evaluate(() => {
        for (let k = 0; k < 120 && SIM.state === 'drive'; k++) step(DT);
        return SIM.state !== 'drive' || !!SCENE.now?.result;
      });
      if (over) break;
    }
    await page.waitForFunction(() => SIM.state === 'report');
    assert.match(
      await page.locator('#repSummary').innerText(),
      /Geschafft\s+Du hast das Rad gesehen und vorgelassen\./,
    );
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('fahrsimLearn')).skills);
    assert.equal(kept['junction-bleichstrasse'].attempts, 1);
    assert.deepEqual(g.errors, []);
  },
);
