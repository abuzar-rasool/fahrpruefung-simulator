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

test('without ?live the page sends nothing to the developer log server', ONE_TEST, async () => {
  const g = await game();
  await g.page.evaluate(() => {
    startDrive('exam');
    exFault('speed1', 1, 'GA', 'x', 'x', 1);
  });
  await g.page.waitForTimeout(500);
  assert.equal(g.requests.filter((u) => u.includes(':8766')).length, 0);
  assert.equal(await g.page.evaluate(() => typeof window.LIVELOG), 'undefined');
  await g.page.context().close();
});

test('security: crafted saved settings cannot change object prototypes or break the page', ONE_TEST, async () => {
  const g = await game();
  await g.page.evaluate(() =>
    localStorage.setItem(
      'fahrsim',
      '{"__proto__":{"polluted":1},"constructor":{"x":1},"keys":{"gas":[1,"<img src=x onerror=alert(1)>"],"brake":"KeyS"},"fov":70}',
    ),
  );
  await g.page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  const r = await g.page.evaluate(async () => {
    for (let i = 0; i < 600 && !(typeof renderer !== 'undefined' && renderer); i++)
      await new Promise((ok) => setTimeout(ok, 100));
    return {
      polluted: {}.polluted,
      optPolluted: SIM.opt.polluted,
      gas: INPUT.map.gas,
      brake: INPUT.map.brake,
      fov: SIM.opt.fov,
    };
  });
  assert.equal(r.polluted, undefined);
  assert.equal(r.optPolluted, undefined);
  assert.deepEqual(r.gas, ['ArrowUp', 'KeyW', 'Pad:gas', 'Touch:gas'], 'invalid key list falls back to the default');
  assert.deepEqual(r.brake, ['ArrowDown', 'KeyS', 'Pad:brake', 'Touch:brake']);
  assert.equal(r.fov, 70, 'valid settings are still loaded');
  assert.deepEqual(g.errors, []);
  await g.page.evaluate(() => localStorage.removeItem('fahrsim'));
  await g.page.context().close();
});

test(
  'security: the page has a Content Security Policy that only allows its own scripts, the face-tracking CDN and EU analytics',
  ONE_TEST,
  async () => {
    const g = await game();
    const csp = await g.page.evaluate(
      () => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content,
    );
    assert.match(
      csp,
      /script-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/eu-assets\.i\.posthog\.com 'wasm-unsafe-eval';/,
    );
    assert.match(csp, /object-src 'none'/);
    assert.doesNotMatch(csp, /'unsafe-eval'/, 'no general eval');
    await g.page.context().close();
  },
);
