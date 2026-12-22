import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const FULL_START = { timeout: 420000 };
const game = gameSuite();

test('a normal start turns the look keys off; only the automated tests keep them', FULL_START, async () => {
  const g = await game('?onboard=1');
  const real = await g.page.evaluate(() => ({
    camFree: CAM_FREE,
    lookKeys: INPUT.lookKeys,
    camOnly: document.documentElement.classList.contains('camOnly'),
  }));
  assert.deepEqual(real, { camFree: false, lookKeys: false, camOnly: true });
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
  const bot = await game();
  const free = await bot.page.evaluate(() => ({
    lookKeys: INPUT.lookKeys,
    camOnly: document.documentElement.classList.contains('camOnly'),
  }));
  assert.deepEqual(free, { lookKeys: true, camOnly: false });
  assert.deepEqual(bot.errors, []);
});

test('the setup opens at start-up, and a drive asked for during it waits for it', FULL_START, async () => {
  const g = await game('?onboard=1');
  await g.page.waitForFunction(() => OB.open && SIM.state === 'onboard', null, POLL);
  const r = await g.page.evaluate(() => {
    APP.startDrive('exam');
    return {
      dest: OB.dest,
      state: SIM.state,
      open: OB.open,
      setup: !document.getElementById('ob').hidden,
      drive: !document.getElementById('drive').hidden,
    };
  });
  assert.deepEqual(r, { dest: 'exam', state: 'onboard', open: true, setup: true, drive: false });
  assert.deepEqual(g.errors, []);
});

test('the end of loading does not open the setup over a drive that has already started', ONE_TEST, async () => {
  const g = await game('?onboard=1');
  await g.page.waitForFunction(() => OB.open, null, POLL);
  const r = await g.page.evaluate(() => {
    OB.open = false;
    document.getElementById('ob').hidden = true;
    startDrive('exam');
    busEmit('bootDone', { quick: true, skip: false });
    const inDrive = { state: SIM.state, open: OB.open, setup: !document.getElementById('ob').hidden };
    SIM.state = 'menu';
    busEmit('bootDone', { quick: true, skip: false });
    return { inDrive, inMenu: { state: SIM.state, open: OB.open } };
  });
  assert.deepEqual(r.inDrive, { state: 'drive', open: false, setup: false });
  assert.deepEqual(r.inMenu, { state: 'onboard', open: true });
  assert.deepEqual(g.errors, []);
});

test(
  'in the test, losing the face pauses the drive with a notice and finding it again resumes it',
  ONE_TEST,
  async () => {
    const g = await game('?onboard=1');
    await g.page.waitForFunction(() => OB.open, null, POLL);
    const r = await g.page.evaluate(() => {
      const saved = { ht: { on: HT.on, face: HT.face, seen: HT.seen, starting: HT.starting }, cam: SIM.opt.cam };
      const wait = () => !document.getElementById('faceWait').hidden;
      OB.open = false;
      document.getElementById('ob').hidden = true;
      startDrive('exam');
      SIM.opt.cam = true;
      Object.assign(HT, { on: true, face: true, starting: false, seen: performance.now() });
      const seen = { paused: faceGuardStep(), state: SIM.state, wait: wait() };
      Object.assign(HT, { face: false, seen: performance.now() - 5000 });
      const lost = { paused: faceGuardStep(), state: SIM.state, wait: wait() };
      const still = { paused: faceGuardStep(), state: SIM.state, wait: wait() };
      HT.face = true;
      const back = { paused: faceGuardStep(), state: SIM.state, wait: wait() };
      Object.assign(HT, saved.ht);
      SIM.opt.cam = saved.cam;
      return { seen, lost, still, back };
    });
    assert.deepEqual(r.seen, { paused: false, state: 'drive', wait: false });
    assert.deepEqual(r.lost, { paused: true, state: 'look', wait: true });
    assert.deepEqual(r.still, { paused: true, state: 'look', wait: true });
    assert.deepEqual(r.back, { paused: false, state: 'drive', wait: false });
    assert.deepEqual(g.errors, []);
  },
);
