import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 420000 };
const game = gameSuite();

const player = () => {
  const KEY = {
    gas: 'gas',
    left: 'left',
    right: 'right',
    stop: 'brake',
    slow: 'brake',
    indL: 'indL',
    offL: 'indL',
    cancel: 'indL',
    indR: 'indR',
    offR: 'indR',
    shL: 'shL',
    shR: 'shR',
  };
  const hold = (action, on) => {
    const code = INPUT.map[action][0];
    if (INPUT.held.has(code) === on) return;
    document.body.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
  };
  let until = 0;
  let next = 0;
  let pressed = null;
  window.driveUntilNextTask = () => {
    const I = INTRO.now;
    const { task } = I;
    for (let k = 0; k < 60 * 40 && I.task === task && !I.done && SIM.state === 'drive'; k++) {
      const aim = I.points[Math.min(I.points.length - 1, Math.round((I.at + Math.max(7, P.v * 2)) * 2))];
      const side = -(aim.x - P.x) * Math.sin(P.h) + (aim.z - P.z) * Math.cos(P.h);
      const action = KEY[I.cue];
      if (action && !['gas', 'brake'].includes(action) && EX.t >= next)
        [pressed, until, next] = [action, EX.t + 0.25, EX.t + 1.2];
      if (EX.t >= until && pressed) {
        hold(pressed, false);
        pressed = null;
      }
      const free = !pressed && P.v > 1;
      hold('gas', action === 'gas' || (action !== 'brake' && INPUT.held.has(INPUT.map.gas[0])));
      hold('brake', action === 'brake');
      hold('left', pressed === 'left' || (free && side < -0.5));
      hold('right', pressed === 'right' || (free && side > 0.5));
      if (pressed) hold(pressed, true);
      step(DT);
    }
    return I.done ? 'done' : I.task;
  };
};

test(
  'the first visit leads through the intro one thing at a time and ends with free roam and the mock test',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&mute', () => {
      localStorage.setItem('fahrsimConsent', 'no');
      localStorage.setItem('fahrsimLearn', localStorage.getItem('fahrsimLearn') || '{"v":1}');
    });
    const { page } = g;
    await page.evaluate(player);
    await page.click('#bContinue');
    await page.waitForFunction(() => SIM.state === 'drive' && INTRO.now);
    const seen = [];
    for (let k = 0; k < 40; k++) {
      await page.waitForFunction((n) => SIM.frame > n, await page.evaluate(() => SIM.frame + 1));
      seen.push(
        await page.evaluate(() => ({
          task: INTRO.now.task,
          card: document.querySelector('#instr .lines').innerText,
          keys: [...document.querySelectorAll('#hint:not([hidden]) kbd')].length,
          faults: EX.faults.length,
        })),
      );
      if ((await page.evaluate(() => driveUntilNextTask())) === 'done') break;
    }
    const tasks = seen.map(({ task }) => task);
    assert.equal(tasks.at(-1), 'turn');
    assert.deepEqual([...new Set(tasks)].length, 13, tasks.join());
    assert.match(seen[0].card, /Auf Tempo 20 beschleunigen\s+Schritt 1 von 6/);
    assert.match(seen.at(-1).card, /Schritt 6 von 6/);
    assert.ok(seen.every(({ keys, faults }) => keys <= 2 && !faults));

    await page.waitForFunction(() => SIM.state === 'report');
    const next = page.locator('#repNext .choice');
    await next.first().waitFor();
    assert.deepEqual(
      (await next.allInnerTexts()).map((text) => text.split('\n')[0]),
      ['Frei fahren', 'Probeprüfung'],
    );
    const [roam, exam] = [await next.first().boundingBox(), await next.last().boundingBox()];
    assert.deepEqual([roam.width, roam.height, roam.y], [exam.width, exam.height, exam.y], 'two equal choices');

    await next.first().click();
    assert.equal(await page.locator('#spotList').isVisible(), false);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => SIM.state === 'drive');
    assert.deepEqual(
      await page.evaluate(() => [INTRO.now, EX.roam, EX.quiet, TR.veh.length > 0]),
      [null, true, false, true],
      'a normal free drive with traffic',
    );

    await page.reload();
    await page.waitForFunction(() => window.renderer && document.documentElement.dataset.boot === 'ready');
    assert.equal(await page.locator('#bRoam').isVisible(), true);
    assert.equal(await page.locator('#bContinue').isVisible(), false, 'the intro is not offered as the start again');
    assert.deepEqual(g.errors, []);
  },
);

test('leaving the intro early offers it again and free roam', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  const { page } = g;
  await page.click('#consentNo');
  await page.click('#bContinue');
  await page.waitForFunction(() => SIM.state === 'drive' && INTRO.now);
  await page.evaluate(() => {
    for (let k = 0; k < 120; k++) step(DT);
    togglePause();
    document.getElementById('bEnd').click();
  });
  await page.waitForFunction(() => SIM.state === 'report');
  assert.equal(await page.locator('#bAgain').innerText(), 'Nochmal üben');
  assert.equal(await page.locator('#bRepAlt').innerText(), 'Frei fahren');
  await page.click('#bAgain');
  assert.deepEqual(await page.evaluate(() => [SIM.state, SIM.lesson.id, INTRO.now.task]), [
    'drive',
    'first-drive',
    'gas',
  ]);
  assert.deepEqual(g.errors, []);
});
