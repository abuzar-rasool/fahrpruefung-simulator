import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';
import { finished, result } from '../helpers/interruptions.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test(
  'a finished mock test keeps its result when the learner pauses or reads a tip right after the end',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    await finished(g.page);
    await g.page.keyboard.press('Escape');
    assert.equal(await g.page.evaluate(() => SIM.state), 'pause');
    assert.equal(await g.page.locator('#bEndNote').isVisible(), false, 'the finished test counts');
    await g.page.waitForTimeout(2200);
    await g.page.click('#bResume');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 1 });

    await finished(g.page);
    await g.page.keyboard.press('Escape');
    await g.page.click('#bEnd');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 2 });

    await finished(g.page);
    await g.page.evaluate(() => tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'Zu schnell', en: 'Too fast' }));
    await g.page.waitForTimeout(2200);
    await g.page.click('#bTip');
    assert.deepEqual(await result(g.page), { verdict: 'pass', early: false, counted: 3 });

    await g.page.evaluate(() => {
      startDrive('exam');
      EX.dist = 6000;
      togglePause();
    });
    await g.page.click('#bEnd');
    assert.equal((await result(g.page)).early, true, 'a test that was really left early still does not count');
    assert.deepEqual(g.errors, []);
  },
);

test(
  'another exercise chosen right after the end of a practice drive starts instead of showing the old result',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    await g.page.evaluate(() => {
      APP.startLesson('rvl');
      exFinish();
    });
    await g.page.keyboard.press('Escape');
    await g.page.click('#bPauseSpot');
    await g.page.click('#spotList [data-item^="spot:"]');
    await g.page.click('#spotGoBtn');
    await g.page.waitForTimeout(2500);
    assert.deepEqual(await g.page.evaluate(() => [SIM.state, EX.phase]), ['drive', 'drive']);
    assert.deepEqual(g.errors, []);
  },
);

test('a hidden tab pauses the drive and is silent until it is shown again', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => startDrive('free'));
  await g.page.waitForFunction(() => audio?.ctx.state === 'running', null, POLL);
  const hide = (hidden) =>
    g.page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { value: h, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await g.page.waitForFunction(() => audio.ctx.state === 'suspended', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.state), 'pause');
  await hide(false);
  await g.page.waitForFunction(() => audio.ctx.state === 'running', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.state), 'pause', 'the learner decides when to go on');
  const late = await g.page.evaluate(async () => {
    const { ctx } = audio;
    await ctx.suspend();
    ctx.resume();
    for (const from = performance.now(); performance.now() - from < 200;);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((done) => setTimeout(done, 1000));
    return ctx.state;
  });
  assert.equal(late, 'suspended', 'sound that was still starting stays silent, too');
  assert.deepEqual(g.errors, []);
});

const twoFrames = (page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test('a gamepad pauses the drive and goes on without pulling the handbrake', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const pad = { id: 'pad', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    navigator.getGamepads = () => [pad];
    window.press = (i, on) => (buttons[i] = { pressed: on, value: on ? 1 : 0 });
  });
  await g.page.click('#consentNo');
  const press = async (i) => {
    for (const on of [true, false]) {
      await g.page.evaluate(([button, down]) => press(button, down), [i, on]);
      await twoFrames(g.page);
    }
  };
  const at = () => g.page.evaluate(() => [SIM.state, P.hand]);
  await g.page.evaluate(() => {
    startDrive('free');
    P.hand = false;
  });
  await g.page.waitForTimeout(200);
  await press(8);
  assert.deepEqual(await at(), ['pause', false]);
  await press(0);
  assert.deepEqual(await at(), ['drive', false], 'A continues and does nothing else');
  await press(0);
  assert.deepEqual(await at(), ['drive', true], 'A in the drive is the handbrake');
  assert.deepEqual(g.errors, []);
});

test('a steering wheel is set up in the settings and then drives with the right pedals', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute', () => {
    const axes = [0, 0, 1, 1, 0, 0, 1, 0, 0, 1.2857];
    const buttons = Array.from({ length: 25 }, () => ({ pressed: false, value: 0 }));
    window.wheel = {
      id: 'Wheel <b>X</b> (Vendor: 1234 Product: 5678)',
      index: 0,
      connected: false,
      mapping: '',
      axes,
      buttons,
    };
    navigator.getGamepads = () => [window.wheel];
  });
  await g.page.click('#consentNo');
  await g.page.click('#bSettings');
  await twoFrames(g.page);
  assert.equal(await g.page.locator('#wheelRow').isVisible(), false, 'no wheel, no set-up');
  await g.page.evaluate(() => (window.wheel.connected = true));
  await twoFrames(g.page);
  assert.equal(await g.page.locator('#wheelName').innerText(), 'Wheel <b>X</b>');
  await g.page.selectOption('#oTrans', 'manual');
  await g.page.click('#bWheel');
  const says = (text) =>
    g.page.waitForFunction((t) => document.getElementById('wheelSay').textContent.includes(t), text, POLL);
  const pedal = (axis, value) => g.page.evaluate(([i, v]) => (window.wheel.axes[i] = v), [axis, value]);
  const shown = (name) => g.page.evaluate((n) => document.querySelector(`[data-pedal="${n}"] progress`).value, name);
  for (const [name, text, axis] of [
    ['gas', 'Press the gas', 6],
    ['brake', 'Press the brake', 2],
    ['clutch', 'Press the clutch', 3],
  ]) {
    await says(text);
    await pedal(axis, -1);
    await says('Now let go');
    assert.equal(await shown(name), 1);
    await pedal(axis, 1);
  }
  await says('Done');
  assert.ok(await g.page.evaluate(() => JSON.parse(localStorage.getItem('fahrsim')).pedals[window.wheel.id].clutch));
  await g.page.click('#bWheelClose');
  await g.page.evaluate(() => startDrive('free', true));
  const car = (expected) =>
    g.page.waitForFunction(
      (e) => [P.throttle, P.brakeIn, P.clutch].map((v) => Math.round(v)).join() === e,
      expected,
      POLL,
    );
  for (const [axis, expected] of [
    [3, '0,0,1'],
    [6, '1,0,0'],
    [2, '0,1,0'],
  ]) {
    await pedal(axis, -1);
    await car(expected);
    await pedal(axis, 1);
    await car('0,0,0');
  }
  assert.deepEqual(g.errors, []);
});

test(
  'the pause draws the standing picture only a few times a second and the result page not at all',
  ONE_TEST,
  async () => {
    const g = await game('?nointro&seed=7&mute');
    await g.page.click('#consentNo');
    const drawsAgain = async () => {
      const from = await g.page.evaluate(() => SIM.frame);
      await g.page.waitForFunction((k) => SIM.frame > k, from, POLL);
    };
    const framesPerSecond = async () => {
      await g.page.waitForTimeout(300);
      await twoFrames(g.page);
      const from = await g.page.evaluate(() => [SIM.frame, performance.now()]);
      await g.page.waitForTimeout(1500);
      const to = await g.page.evaluate(() => [SIM.frame, performance.now()]);
      return ((to[0] - from[0]) * 1000) / (to[1] - from[1]);
    };
    await g.page.evaluate(() => {
      startDrive('free');
      togglePause();
    });
    await drawsAgain();
    const paused = await framesPerSecond();
    assert.ok(paused < 7, 'pause ' + paused);
    await g.page.evaluate(() => showReport({ endedEarly: true }));
    assert.equal(await framesPerSecond(), 0);
    await g.page.click('#bMenu2');
    await drawsAgain();
    assert.deepEqual(g.errors, []);
  },
);
