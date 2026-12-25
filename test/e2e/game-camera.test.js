import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';
import { visibleIds } from '../helpers/visible-texts.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('camera blocked: the setup explains how to allow it and offers to drive without it', ONE_TEST, async () => {
  const g = await game();
  await g.page.locator('#consentNo').click();
  await g.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    document.getElementById('bHelpHt').click();
  });
  await g.page.locator('#bObAllow').click();
  await g.page.waitForFunction(() => !document.querySelector('#ob [data-pg="err"]').hidden, null, POLL);
  const r = await g.page.evaluate(() => ({
    title: document.querySelector('#obErrH .de').textContent,
    why: document.querySelector('#obErrB .de').textContent,
    steps: document.querySelectorAll('#obErrB .de li').length,
  }));
  assert.equal(r.title, 'Die Kamera ist nicht erreichbar');
  assert.match(r.why, /blockiert/);
  assert.equal(r.steps, 3);
  assert.deepEqual(await visibleIds(g.page, '#ob button'), ['bObBack', 'bObRetry', 'bObNoCam2']);
  assert.deepEqual(g.errors, []);
});

test('no camera: the home screen stays quiet, and the setup goes on with the look keys', ONE_TEST, async () => {
  const g = await game('?onboard=1&mute', () => {
    navigator.mediaDevices.enumerateDevices = async () => [{ kind: 'audioinput' }];
  });
  await g.page.waitForFunction(() => document.documentElement.classList.contains('boot-ready'), null, POLL);
  await g.page.locator('#consentNo').click();
  await g.page.waitForFunction(() => document.activeElement.id === 'bContinue', null, POLL);
  assert.deepEqual(await visibleIds(g.page, '#bHomeCam, #ob'), []);
  await g.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'));
    document.getElementById('bHelpHt').click();
  });
  await g.page.locator('#bObAllow').click();
  await g.page.waitForFunction(() => OB.pg === 'err', null, POLL);
  await g.page.locator('#bObNoCam2').click();
  const menu = await g.page.evaluate(() => ({
    state: SIM.state,
    open: OB.open,
    home: !document.getElementById('menu').hidden,
  }));
  await g.page.evaluate(() => APP.startDrive('exam'));
  await g.page.waitForFunction(() => SIM.state === 'drive', null, POLL);
  const r = await g.page.evaluate(() => {
    for (let i = 0; i < 120; i++) step(DT);
    return {
      state: SIM.state,
      lookKeys: INPUT.lookKeys,
      camOnly: document.documentElement.classList.contains('camOnly'),
      cam: SIM.opt.cam,
    };
  });
  assert.deepEqual(menu, { state: 'menu', open: false, home: true });
  assert.deepEqual(r, {
    state: 'drive',
    lookKeys: true,
    camOnly: false,
    cam: false,
  });
  assert.deepEqual(
    g.errors.filter((e) => !/getUserMedia|NotFound|Failed to load resource/.test(e)),
    [],
  );
});

test(
  'show webcam: the box draws the camera picture with the face points and moves to every corner',
  ONE_TEST,
  async () => {
    const g = await game();
    const r = await g.page.evaluate(() => {
      startDrive('free');
      const lm = [];
      for (let i = 0; i < 478; i++) lm.push({ x: 0.4 + (i % 20) * 0.01, y: 0.35 + Math.floor(i / 20) * 0.01, z: 0 });
      Object.assign(lm[1], { x: 0.45, y: 0.5 });
      Object.assign(lm[234], { x: 0.38, y: 0.5 });
      Object.assign(lm[454], { x: 0.62, y: 0.5 });
      Object.assign(lm[10], { x: 0.5, y: 0.3 });
      Object.assign(lm[152], { x: 0.5, y: 0.72 });
      Object.assign(HT, { on: true, face: true, video: { readyState: 0 }, lm, last: 1 });
      SIM.opt.cam = true;
      SIM.opt.selfView = true;
      SIM.opt.camCorner = 'br';
      camViewShow(true);
      camViewDraw();
      const g2 = document.getElementById('camCv').getContext('2d');
      const d = g2.getImageData(0, 0, 400, 300).data;
      let green = 0;
      let accent = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 1] > 150 && d[i] < 120) green++;
        if (d[i] > 110 && d[i] < 190 && d[i + 1] > 170 && d[i + 2] > 220) accent++;
      }
      const corners = [];
      for (let i = 0; i < 4; i++) {
        const b = document.getElementById('camBox').getBoundingClientRect();
        corners.push((b.left < innerWidth / 2 ? 'l' : 'r') + (b.top < innerHeight / 2 ? 't' : 'b'));
        document.getElementById('bCamCorner').click();
      }
      const visible = !document.getElementById('camBox').hidden;
      SIM.opt.selfView = false;
      camApply();
      Object.assign(HT, { on: false, face: false, video: null, lm: null });
      return { green, accent, corners, visible, hiddenAfter: document.getElementById('camBox').hidden };
    });
    assert.ok(r.visible, 'the webcam box shows while driving with the setting on');
    assert.ok(r.green > 200, 'face points drawn: ' + r.green);
    assert.ok(r.accent > 20, 'head direction drawn: ' + r.accent);
    assert.deepEqual([...r.corners].sort(), ['lb', 'lt', 'rb', 'rt']);
    assert.ok(r.hiddenAfter, 'the box goes away when the setting is turned off');
    assert.deepEqual(g.errors, []);
  },
);
