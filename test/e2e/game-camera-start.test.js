import test from 'node:test';
import assert from 'node:assert/strict';
import { FONTS, useFont } from '../helpers/fonts.js';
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

const cameraToAnswer = () => {
  localStorage.setItem('fahrsimConsent', 'no');
  window.cameraAsked = [];
  const newPicture = () => {
    const canvas = document.createElement('canvas');
    const paint = canvas.getContext('2d');
    setInterval(() => paint.fillRect(0, 0, canvas.width, canvas.height), 50);
    return canvas.captureStream();
  };
  navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'videoinput' }];
  navigator.mediaDevices.getUserMedia = () =>
    new Promise((resolve, reject) => {
      const request = {
        allow: () => resolve((request.stream = newPicture())),
        refuse: () => reject(new DOMException('denied', 'NotAllowedError')),
      };
      window.cameraAsked.push(request);
    });
};
const faceInPicture = () => {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  Object.assign(lm[234], { x: 0.38 });
  Object.assign(lm[454], { x: 0.62 });
  Object.assign(lm[10], { y: 0.3 });
  Object.assign(lm[152], { y: 0.72 });
  const straightAhead = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -60, 1];
  const found = { faceLandmarks: [lm], facialTransformationMatrixes: [{ data: straightAhead }] };
  HT.fl = { detectForVideo: () => found };
};
const INTO_FIRST_DRIVE = { state: 'drive', lesson: 'first-drive', lookKeys: true, camOnly: false };
const setupPage = (page, name) => page.waitForFunction((pg) => OB.pg === pg, name, POLL);

test(
  'a new player comes to the first drive without the camera question, and is asked once after a drive',
  FULL_START,
  async () => {
    const { page, errors } = await game('?onboard=1&mute', refusedCamera);
    const focus = (id) => page.waitForFunction((want) => document.activeElement.id === want, id, POLL);
    const setup = () => visibleIds(page, '#ob button');
    const requests = () => page.evaluate(() => window.cameraRequests);
    const driving = () =>
      page.evaluate(() => ({
        state: SIM.state,
        lesson: SIM.lesson?.id,
        lookKeys: INPUT.lookKeys,
        camOnly: document.documentElement.classList.contains('camOnly'),
      }));
    await page.waitForFunction(() => document.documentElement.classList.contains('boot-ready'), null, POLL);
    assert.deepEqual(await setup(), [], 'the question about statistics comes first');
    await page.locator('#consentNo').click();
    await focus('bContinue');
    assert.deepEqual(await setup(), [], 'one question at a time');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
    assert.deepEqual(await driving(), INTO_FIRST_DRIVE);
    await page.evaluate(() => {
      EX.dist = 600;
      toMenu();
    });
    await focus('bObAllow');
    assert.deepEqual(await setup(), ['bObAllow', 'bObNoCam']);
    assert.equal(await requests(), 0, 'the browser asks for the camera only after a click');

    await page.locator('#bObNoCam').click();
    await focus('bRoam');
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

    await page.evaluate(() => {
      startDrive('free');
      toMenu();
    });
    await focus('bRoam');
    assert.deepEqual(await setup(), [], 'nobody is asked twice');
    assert.deepEqual(errors, []);
  },
);

test(
  'every page of the camera setup keeps its buttons in reach in a low window, in both languages',
  FULL_START,
  async () => {
    const { page, errors } = await game('?onboard=1&mute', cameraToAnswer);
    const inReach = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#ob button')]
          .filter((button) => {
            const { left, right, top, bottom } = button.getBoundingClientRect();
            const inside = left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight;
            return inside && button.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
          })
          .map((button) => button.id),
      );
    const missing = [];
    const check = async (name, buttons) => {
      await setupPage(page, name);
      for (const font of FONTS)
        for (const lang of ['de', 'en']) {
          await useFont(page, font);
          await page.evaluate((to) => document.querySelector(`#menu [data-lang-pick="${to}"]`).click(), lang);
          for (const [width, height] of [
            [1366, 650],
            [1280, 600],
            [1024, 400],
            [910, 433],
          ]) {
            await page.setViewportSize({ width, height });
            const there = await inReach();
            for (const id of buttons)
              if (!there.includes(id)) missing.push([name, lang, width, height, font, id].join(' '));
          }
        }
    };
    await page.locator('#bHomeCam').waitFor();
    await page.evaluate(faceInPicture);
    await page.locator('#bHomeCam').click();
    await check('why', ['bObBack', 'bObAllow', 'bObNoCam']);
    await page.locator('#bObAllow').click();
    await check('load', ['bObBack', 'bObLoadNoCam']);
    await page.evaluate(() => cameraAsked[0].refuse());
    await check('err', ['bObBack', 'bObRetry', 'bObNoCam2']);
    await page.locator('#bObRetry').click();
    await page.evaluate(() => cameraAsked[1].allow());
    await check('prev', ['bObBack', 'bObCal', 'bObFast', 'bObPrevNoCam']);
    await page.locator('#bObCal').click();
    await check('try', ['bObRecenter', 'bObSkipTry']);
    assert.deepEqual(missing, []);
    assert.deepEqual(errors, []);
  },
);

test('a camera request that was given up stops its own picture and leaves the next try alone', FULL_START, async () => {
  const { page, errors } = await game('?onboard=1&mute', cameraToAnswer);
  const giveUpAndTryAgain = async () => {
    await page.locator('#bObAllow').click();
    await page.locator('#bObLoadNoCam').click();
    await page.locator('#bHomeCam').click();
    await page.locator('#bObAllow').click();
  };
  const allow = (n) => page.evaluate((i) => cameraAsked[i].allow(), n);
  const stopped = (n) =>
    page.waitForFunction((i) => cameraAsked[i].stream.getTracks()[0].readyState === 'ended', n, POLL);
  const now = () =>
    page.evaluate(() => ({
      pictures: cameraAsked.map(({ stream }) => stream?.getTracks()[0].readyState),
      on: HT.on,
      saved: SIM.opt.cam,
      page: OB.pg,
    }));
  await page.locator('#bHomeCam').waitFor();
  await page.evaluate(faceInPicture);

  await page.locator('#bHomeCam').click();
  await giveUpAndTryAgain();
  await allow(0);
  await stopped(0);
  await allow(1);
  await page.waitForFunction(() => OB.pg !== 'load', null, POLL);
  assert.deepEqual(await now(), { pictures: ['ended', 'live'], on: true, saved: true, page: 'prev' });
  await page.locator('#bObPrevNoCam').click();
  assert.deepEqual(await now(), { pictures: ['ended', 'ended'], on: false, saved: false, page: '' });

  await page.locator('#bHomeCam').click();
  await giveUpAndTryAgain();
  await allow(3);
  await setupPage(page, 'prev');
  await allow(2);
  await stopped(2);
  assert.deepEqual((await now()).pictures, ['ended', 'ended', 'ended', 'live'], 'the given up one answers last');
  await page.locator('#bObFast:enabled').waitFor();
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
    await g.page.evaluate(() => startDrive('exam'));
    await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
    const r = await g.page.evaluate(() => {
      const saved = { ht: { on: HT.on, face: HT.face, seen: HT.seen, starting: HT.starting }, cam: SIM.opt.cam };
      const wait = () => !document.getElementById('faceWait').hidden;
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
