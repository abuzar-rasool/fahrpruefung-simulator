import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const FULL_START = { timeout: 420000 };
const game = gameSuite();

test(
  'a first visit is one click away from driving, with the look keys and without the camera',
  FULL_START,
  async () => {
    const g = await game('?onboard=1&mute');
    await g.page.waitForFunction(() => document.documentElement.classList.contains('boot-ready'), null, POLL);
    await g.page.locator('#consentNo').click();
    await g.page.waitForFunction(() => document.activeElement.id === 'bContinue', null, POLL);
    await g.page.keyboard.press('Enter');
    const r = await g.page.evaluate(() => ({
      camFree: CAM_FREE,
      state: SIM.state,
      lesson: SIM.lesson?.id,
      setup: !document.getElementById('ob').hidden,
      lookKeys: INPUT.lookKeys,
      camOnly: document.documentElement.classList.contains('camOnly'),
    }));
    assert.deepEqual(r, {
      camFree: false,
      state: 'drive',
      lesson: 'first-drive',
      setup: false,
      lookKeys: true,
      camOnly: false,
    });
    assert.deepEqual(g.errors, []);
  },
);

test('with a camera that is set up, the head does the looking and the look keys rest', FULL_START, async () => {
  const g = await game('?onboard=1&mute', () =>
    localStorage.setItem('fahrsim', JSON.stringify({ lang: 'de', cam: true, htSetup: 'done' })),
  );
  const at = () =>
    g.page.evaluate(() => ({
      lookKeys: INPUT.lookKeys,
      camOnly: document.documentElement.classList.contains('camOnly'),
    }));
  assert.deepEqual(await at(), { lookKeys: false, camOnly: true });
  await g.page.evaluate(() => {
    const box = document.getElementById('oCam');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
  });
  assert.deepEqual(await at(), { lookKeys: true, camOnly: false });
});

test(
  'in the test, losing the face pauses the drive with a notice and finding it again resumes it',
  ONE_TEST,
  async () => {
    const g = await game('?onboard=1');
    const r = await g.page.evaluate(() => {
      const saved = { ht: { on: HT.on, face: HT.face, seen: HT.seen, starting: HT.starting }, cam: SIM.opt.cam };
      const wait = () => !document.getElementById('faceWait').hidden;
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
