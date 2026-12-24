import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('pause, tip and crash screens take the focus, keep it and give the drive back clean', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const at = () =>
    g.page.evaluate(() => ({
      state: SIM.state,
      focus: document.activeElement.id,
      inert: document.getElementById('drive').inert,
      held: INPUT.held.size,
    }));
  await g.page.evaluate(() => {
    startDrive('free');
    for (let i = 0; i < 30; i++) step(DT);
  });

  await g.page.keyboard.press('Escape');
  assert.deepEqual(await at(), { state: 'pause', focus: 'bResume', inert: true, held: 0 });
  await g.page.keyboard.press('ArrowDown');
  assert.equal((await at()).focus, 'bPauseRestart');
  await g.page.keyboard.press('Escape');
  assert.deepEqual(await at(), { state: 'drive', focus: '', inert: false, held: 0 });
  const quick = await g.page.evaluate(async () => {
    for (const code of ['Escape', 'ArrowDown'])
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true }));
    const chosen = document.activeElement.id;
    for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
    return [chosen, document.activeElement.id];
  });
  assert.deepEqual(quick, ['bPauseRestart', 'bPauseRestart'], 'a quick choice stays');
  await g.page.keyboard.press('Escape');

  const tip = () =>
    g.page.evaluate(() => tipOpen({ code: 'speed1', sev: 1, cat: 'GA', de: 'Zu schnell (§ 3 StVO)', en: 'Too fast' }));
  await g.page.keyboard.down('ArrowUp');
  for (const key of ['Enter', 'Escape']) {
    await tip();
    assert.deepEqual(await at(), { state: 'tip', focus: 'tipT', inert: true, held: 0 });
    assert.equal(await g.page.locator('#tipDe').textContent(), 'Zu schnell (§ 3 StVO)');
    await g.page.keyboard.press(key);
    assert.equal((await at()).state, 'drive', key);
  }
  await g.page.keyboard.up('ArrowUp');
  await tip();
  await g.page.keyboard.press('Tab');
  await g.page.keyboard.press('Tab');
  assert.equal((await at()).focus, 'bTipOff');
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, SIM.opt.fb]), ['drive', 'subtle']);

  const crash = (mode) =>
    g.page.evaluate((m) => {
      startDrive(m);
      EX.crash = { de: 'Zusammenstoß', en: 'Collision' };
      step(DT);
      return [...document.querySelectorAll('#crash .row button')].filter((b) => !b.hidden).map((b) => b.id);
    }, mode);
  assert.deepEqual(await crash('free'), ['bRecover', 'bCrashEnd']);
  assert.equal((await at()).focus, 'crashT');
  for (const key of ['Escape', 'Space']) await g.page.keyboard.press(key);
  assert.equal((await at()).state, 'crash');
  await g.page.keyboard.press('Enter');
  assert.equal((await at()).state, 'drive');
  assert.deepEqual(await crash('exam'), ['bCrashEnd']);
  await g.page.keyboard.press('Enter');
  assert.deepEqual(await g.page.evaluate(() => [SIM.state, document.activeElement.id]), ['report', 'repH']);
  assert.deepEqual(g.errors, []);
});

test(
  'a button chosen in the pause stays, also when the menu wanted the focus one picture before',
  ONE_TEST,
  async () => {
    const g = await game();
    const focus = await g.page.evaluate(async () => {
      document.getElementById('consentNo').click();
      startDrive('free');
      for (const code of ['Escape', 'ArrowDown'])
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: code, code, bubbles: true }));
      const chosen = document.activeElement.id;
      for (let i = 0; i < 3; i++) await new Promise((ok) => requestAnimationFrame(ok));
      return [SIM.state, chosen, document.activeElement.id];
    });
    assert.deepEqual(focus, ['pause', 'bPauseRestart', 'bPauseRestart']);
    assert.deepEqual(g.errors, []);
  },
);

const hit = (page, type) =>
  page.evaluate((kind) => {
    startDrive('free');
    SIM.speed = 0;
    const seen = [];
    const other = { type: kind, len: 4.3, wid: 1.8, v: 0, h: P.h, parked: true, color: 0x2f6d9a, level: P.level };
    TR.veh = [];
    TR.peds = [];
    P.hand = false;
    P.v = P.sv = 50 / 3.6;
    other.x = P.x + Math.cos(P.h) * 7;
    other.z = P.z + Math.sin(P.h) * 7;
    TR.parked.push(other);
    for (let i = 0; i < 400 && SIM.state !== 'crash'; i++) {
      step(DT);
      if (seen.at(-1) !== SIM.state) seen.push(SIM.state);
      if (i % 6 === 0) render();
    }
    render();
    const dents = ACC.now.bodies.map((b) => b.dents.length);
    return { seen, dents, dark: !$('accidentDark').hidden, text: $('crashFacts').innerText };
  }, type);

test(
  'a collision shows the accident first, then the page with the speed, and driving on gives a whole car',
  ONE_TEST,
  async () => {
    const g = await game();
    await g.page.click('#consentNo');
    const car = await hit(g.page, 'car');
    assert.deepEqual(car.seen, ['drive', 'accident', 'crash']);
    assert.deepEqual(car.dents, [1, 1]);
    assert.equal(car.dark, false);
    assert.match(car.text, /\d\d km\/h.*%/);
    await g.page.keyboard.press('Enter');
    assert.deepEqual(await g.page.evaluate(() => (render(), [SIM.state, ACC.now, !!P.wreck])), ['drive', null, false]);
    assert.deepEqual(g.errors, []);
  },
);

test('a collision with a cyclist is dark and shows no accident, and driving on ends the dark', ONE_TEST, async () => {
  const g = await game();
  await g.page.click('#consentNo');
  const rider = await hit(g.page, 'bike');
  assert.deepEqual([rider.seen.at(-1), rider.dark, rider.dents], ['crash', true, []]);
  await g.page.keyboard.press('Enter');
  assert.equal(await g.page.locator('#accidentDark').isHidden(), true);
  assert.deepEqual(g.errors, []);
});
