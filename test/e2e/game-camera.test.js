import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL } from '../helpers/browser.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('camera blocked: the setup explains how to allow it and shows the keys as keys', ONE_TEST, async () => {
  const g = await game();
  await g.page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
    document.getElementById('bHtCta').click();
  });
  await g.page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find(
      (x) => /Kamera erlauben/.test(x.textContent) && x.offsetParent,
    );
    b.click();
  });
  await g.page.waitForFunction(
    () => document.getElementById('obErrK') && document.getElementById('obErrK').querySelector('kbd'),
    null,
    POLL,
  );
  const r = await g.page.evaluate(() => ({
    keys: document.getElementById('obErrK').querySelectorAll('kbd').length,
    text: document.getElementById('obErrK').textContent,
    consentHidden: getComputedStyle(document.getElementById('consent')).display === 'none',
  }));
  assert.ok(r.keys >= 6, 'keys shown as <kbd>: ' + r.keys);
  assert.doesNotMatch(r.text, /<kbd>/);
  assert.ok(r.consentHidden, 'the consent banner does not cover the setup card');
  assert.deepEqual(g.errors, []);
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
      let yellow = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 1] > 150 && d[i] < 120) green++;
        if (d[i] > 200 && d[i + 1] > 170 && d[i + 2] < 80) yellow++;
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
      return { green, yellow, corners, visible, hiddenAfter: document.getElementById('camBox').hidden };
    });
    assert.ok(r.visible, 'the webcam box shows while driving with the setting on');
    assert.ok(r.green > 200, 'face points drawn: ' + r.green);
    assert.ok(r.yellow > 20, 'head direction drawn: ' + r.yellow);
    assert.deepEqual([...r.corners].sort(), ['lb', 'lt', 'rb', 'rt']);
    assert.ok(r.hiddenAfter, 'the box goes away when the setting is turned off');
    assert.deepEqual(g.errors, []);
  },
);
