import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 420000 };
const game = gameSuite();

const LONGEST_TASK_S = 60;
const onScreen = (page) =>
  page.evaluate(() => ['instr', 'hint'].map((id) => document.getElementById(id).innerText).join(' | '));
const learner = (seconds) => {
  const [gas, brake, left, right] = ['gas', 'brake', 'left', 'right'].map((action) => INPUT.map[action][0]);
  const codes = Object.values(INPUT.map).flat();
  const hint = document.getElementById('hint');
  const keyInPrompt = () => {
    const cap = hint.checkVisibility() && !hint.classList.contains('ok') && hint.querySelector('kbd');
    return cap ? codes.find((code) => !/^(Pad|Touch):/.test(code) && keyLabel(code) === cap.textContent) : null;
  };
  const hold = (code, on) => {
    if (INPUT.held.has(code) === on) return;
    document.body.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
  };
  const sideOfTheLine = (I) => {
    const aim = I.points[Math.min(I.points.length - 1, Math.round((I.at + Math.max(7, P.v * 2)) * 2))];
    return -(aim.x - P.x) * Math.sin(P.h) + (aim.z - P.z) * Math.cos(P.h);
  };
  const tap = { code: null, until: 0, next: 0 };
  const doWhatThePromptSays = (I) => {
    const asked = keyInPrompt();
    if (asked && asked !== gas && asked !== brake && EX.t >= tap.next)
      Object.assign(tap, { code: asked, until: EX.t + 0.25, next: EX.t + 1.2 });
    if (tap.code && EX.t >= tap.until) {
      hold(tap.code, false);
      tap.code = null;
    }
    const side = !tap.code && P.v > 1 ? sideOfTheLine(I) : 0;
    hold(gas, asked === gas || (asked !== brake && INPUT.held.has(gas)));
    hold(brake, asked === brake);
    hold(left, tap.code === left || side < -0.5);
    hold(right, tap.code === right || side > 0.5);
    if (tap.code) hold(tap.code, true);
  };
  let clock = 0;
  window.driveUntilNextTask = () => {
    const I = INTRO.now;
    const { task } = I;
    clock = Math.max(clock, performance.now());
    performance.now = () => clock;
    for (let t = 0; t < seconds && I.task === task && !I.done && SIM.state === 'drive'; t += DT) {
      doWhatThePromptSays(I);
      step(DT);
      clock += DT * 1000;
      hudUpdate();
    }
    delete performance.now;
    return I.done ? 'done' : I.task;
  };
};

test(
  'the visible prompts lead through the first visit one thing at a time, up to free roam and the mock test',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&mute', () => {
      localStorage.setItem('fahrsimConsent', 'no');
      localStorage.setItem('fahrsimLearn', localStorage.getItem('fahrsimLearn') || '{"v":1}');
    });
    const { page } = g;
    await page.evaluate(learner, LONGEST_TASK_S);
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
      const next = await page.evaluate(() => driveUntilNextTask());
      if (next === 'done') break;
      assert.notEqual(next, seen.at(-1).task, 'the prompts do not lead on: ' + (await onScreen(page)));
    }
    const tasks = seen.map(({ task }) => task);
    assert.equal(tasks.at(-1), 'turn');
    assert.deepEqual([...new Set(tasks)].length, 13, tasks.join());
    assert.match(seen[0].card, /Auf Tempo 20 beschleunigen\s+Schritt 1 von 6/);
    assert.match(seen.at(-1).card, /Schritt 6 von 6/);
    assert.ok(seen.every(({ keys, faults }) => keys <= 1 && !faults));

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

test('another street picked in the pause of the intro is a normal free drive', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  const { page } = g;
  await page.click('#consentNo');
  await page.click('#bContinue');
  await page.waitForFunction(() => SIM.state === 'drive' && INTRO.now);
  await page.evaluate(() => {
    for (let k = 0; k < 120; k++) step(DT);
    togglePause();
  });
  await page.click('#bPauseSpot');
  await page.click('#spotList [data-item="spot:roam"]');
  await page.click('#spotGoBtn');
  const drive = await page.evaluate(() => ({
    state: SIM.state,
    hud: document.getElementById('drive').dataset.hud,
    intro: INTRO.now,
    examinerSpeaks: !EX.quiet && typeof EX.onSay === 'function',
    traffic: TR.veh.length > 0 && Number.isFinite(TR.abGapE) && Number.isFinite(TR.abGapW),
    street: STREET.vansLeft > 0 && STREET.hurriesLeft > 0,
  }));
  assert.deepEqual(drive, {
    state: 'drive',
    hud: 'city',
    intro: null,
    examinerSpeaks: true,
    traffic: true,
    street: true,
  });
  assert.deepEqual(g.errors, []);
});

test('in a town whose streets are too short for the intro the player drives freely right away', ONE_TEST, async () => {
  const g = await game('?nointro&mute&seed=7');
  const { page } = g;
  await page.click('#consentNo');
  await page.evaluate(() => {
    const last = (lane, metres) =>
      new Poly(Array.from({ length: 21 }, (_, k) => lane.at(lane.len - metres * (1 - k / 20))));
    for (const { lane } of MAP.edgeList) if (lane[0].len > 75) lane[0] = last(lane[0], 75);
    MAP.nodeList = MAP.nodeList.filter(({ type }) => !['prio', 'rvl'].includes(type));
  });
  const drive = () =>
    page.evaluate(() => ({
      state: SIM.state,
      hud: document.getElementById('drive').dataset.hud,
      started: [SIM.lesson, INTRO.now],
      roam: EX.roam,
      examinerSpeaks: !EX.quiet && typeof EX.onSay === 'function',
    }));
  const free = { state: 'drive', hud: 'city', started: [null, null], roam: true, examinerSpeaks: true };
  await page.click('#bContinue');
  assert.deepEqual(await drive(), free);
  await page.locator('#instr', { hasText: 'Fahr, wohin du möchtest' }).waitFor();
  await page.evaluate(() => togglePause());
  await page.click('#bPauseRestart');
  assert.deepEqual(await drive(), free, 'starting again from the pause');
  assert.deepEqual(g.errors, []);
});
