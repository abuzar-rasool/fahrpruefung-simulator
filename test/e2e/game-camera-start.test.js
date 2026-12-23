import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';
import { visibleIds } from '../helpers/visible-texts.js';

const ONE_TEST = { timeout: 180000 };
const FULL_START = { timeout: 420000 };
const game = gameSuite();

const refusedCamera = () => {
  window.cameraRequests = 0;
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput' }];
  navigator.mediaDevices.getUserMedia = () => {
    window.cameraRequests++;
    return Promise.reject(new DOMException('denied', 'NotAllowedError'));
  };
};

test('a first visit is asked about the camera once and goes on with the keys into the intro', FULL_START, async () => {
  const { page, errors } = await game('?onboard=1&mute', refusedCamera);
  const focus = (id) => page.waitForFunction((want) => document.activeElement.id === want, id, POLL);
  const setup = () => visibleIds(page, '#ob button');
  const requests = () => page.evaluate(() => window.cameraRequests);
  await page.waitForFunction(() => document.documentElement.classList.contains('boot-ready'), null, POLL);
  assert.deepEqual(await setup(), [], 'the question about statistics comes first');
  await page.locator('#consentNo').click();
  await focus('bObAllow');
  assert.deepEqual(await setup(), ['bObAllow', 'bObNoCam']);
  assert.equal(await requests(), 0, 'the browser asks for the camera only after a click');

  await page.locator('#bObNoCam').click();
  await focus('bContinue');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.fahrsim).htSetup), 'skip');
  await page.locator('#bHomeCam').click();
  assert.deepEqual(await setup(), ['bObBack', 'bObAllow', 'bObNoCam']);
  await page.locator('#bObAllow').click();
  await focus('bObRetry');
  assert.equal(await requests(), 1);
  await page.locator('#bObNoCam2').click();
  await page.locator('#bHomeCam').click();
  assert.deepEqual(await setup(), ['bObBack', 'bObRetry', 'bObNoCam2'], 'after a refusal the way leads to the help');
  await page.keyboard.press('Escape');

  await focus('bContinue');
  await page.keyboard.press('Enter');
  const drive = await page.evaluate(() => ({
    state: SIM.state,
    lesson: SIM.lesson?.id,
    lookKeys: INPUT.lookKeys,
    camOnly: document.documentElement.classList.contains('camOnly'),
  }));
  assert.deepEqual(drive, { state: 'drive', lesson: 'first-drive', lookKeys: true, camOnly: false });
  assert.deepEqual(errors, []);
});

test('with a camera that is set up, the head does the looking and the look keys rest', FULL_START, async () => {
  const g = await game('?onboard=1&mute', () => {
    navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput' }];
    localStorage.setItem('fahrsim', JSON.stringify({ lang: 'de', cam: true, htSetup: 'done' }));
  });
  const at = () =>
    g.page.evaluate(() => ({
      lookKeys: INPUT.lookKeys,
      camOnly: document.documentElement.classList.contains('camOnly'),
      recommended: !document.getElementById('bHomeCam').hidden,
    }));
  assert.deepEqual(await at(), { lookKeys: false, camOnly: true, recommended: false });
  await g.page.evaluate(() => {
    const box = document.getElementById('oCam');
    box.checked = false;
    box.dispatchEvent(new Event('change'));
  });
  assert.deepEqual(await at(), { lookKeys: true, camOnly: false, recommended: true });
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
