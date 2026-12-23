import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { POLL, browser, serve } from '../helpers/browser.js';
import { finished, result, visitor } from '../helpers/interruptions.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

const loseGraphics = (page) =>
  page.evaluate(() => {
    if (renderer.isWebGPURenderer) renderer.onDeviceLost({ api: 'WebGPU', message: 'test', reason: 'unknown' });
    else renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
  });
const place = (page) =>
  page.evaluate(() => ({ x: P.x, z: P.z, seed: MAP.seed, town: MAP.town, state: SIM.state, mode: SIM.mode, t: EX.t }));

for (const [name, query] of [
  ['WebGPU', '?nointro&town=offenbach&city=1&route=exam&mute'],
  ['WebGL', '?nointro&town=offenbach&city=1&route=exam&mute&webgpu=0'],
])
  test(
    'when the graphics stop (' + name + ') the drive stops, says so and goes on from the same place after a reload',
    ONE_TEST,
    async () => {
      const g = await game(query);
      await g.page.click('#consentNo');
      await g.page.evaluate(() => {
        startDrive('exam');
        const at = MAP.route.findIndex((st, i) => i > 2 && MAP.edges[st.out]?.len > 90);
        const step = MAP.route[at];
        const edge = MAP.edges[step.out];
        const dir = edge.na.id === step.node ? 0 : 1;
        jumpToSpot({ edgeId: edge.id, dir, s: edge.len / 2 });
        EX.plan = MAP.route.slice(at + 1).map((st) => ({ ...st }));
      });
      await loseGraphics(g.page);
      await g.page.waitForFunction(() => SIM.state === 'lost', null, POLL);
      const before = await place(g.page);
      const left = await g.page.evaluate(() => EX.plan.length);
      assert.match(
        await g.page.locator('#lost').innerText(),
        /Die Grafik ist ausgefallen[^]*Diese Probeprüfung zählt nicht/,
      );
      assert.equal(await g.page.locator('#lost button').count(), 1);
      await g.page.keyboard.press('Escape');
      await g.page.waitForTimeout(500);
      assert.deepEqual(await place(g.page), before, 'nothing goes on behind the message');

      await g.page.evaluate(() => (window.beforeReload = true));
      await g.page.click('#bLost');
      await g.page.waitForFunction(() => !window.beforeReload && window.SIM?.state === 'pause', null, POLL);
      const after = await place(g.page);
      assert.ok(Math.hypot(after.x - before.x, after.z - before.z) < 6, JSON.stringify([before, after]));
      assert.deepEqual([after.seed, after.town, after.mode], [before.seed, before.town, 'train']);
      assert.equal(await g.page.evaluate(() => EX.plan.length), left, 'the examiner knows the rest of the route');
      assert.equal(await g.page.locator('#lost').isVisible(), false);
      await g.page.click('#bResume');
      assert.equal(await g.page.evaluate(() => SIM.state), 'drive');
      assert.equal(await g.page.evaluate(() => sessionStorage.length), 0, 'a later reload starts at the menu');
    },
  );

test('a lesson that lost the graphics starts again after the reload', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute');
  await g.page.click('#consentNo');
  await g.page.evaluate(() => APP.startLesson('rvl'));
  await loseGraphics(g.page);
  assert.match(await g.page.locator('#lostAfter').innerText(), /beginnt die Übung von vorn/);
  await g.page.evaluate(() => (window.beforeReload = true));
  await g.page.click('#bLost');
  await g.page.waitForFunction(() => !window.beforeReload && window.SIM?.state === 'pause', null, POLL);
  assert.equal(await g.page.evaluate(() => SIM.lesson.id), 'rvl');
});

test('losing the graphics on the result page keeps the result readable', ONE_TEST, async () => {
  const g = await game('?nointro&seed=7&mute&webgpu=0');
  await g.page.click('#consentNo');
  await finished(g.page);
  await loseGraphics(g.page);
  assert.equal((await result(g.page)).verdict, 'pass');
  assert.equal(await g.page.locator('#lost').isVisible(), false);
  await g.page.click('#bMenu2');
  assert.equal(await g.page.locator('#lost').isVisible(), true);
  assert.equal(await g.page.locator('#lostAfter').isVisible(), false);
});

const noGraphics = (refusal) => {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => ({ requestAdapter: async () => null }) });
  const real = HTMLCanvasElement.prototype.getContext;
  window.refusal = refusal;
  window.allowGraphics = () => (HTMLCanvasElement.prototype.getContext = real);
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    if (!/webgl/.test(kind)) return real.call(this, kind, ...rest);
    this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror', { statusMessage: window.refusal }));
    return null;
  };
};
const failedStart = async (refusal, visit) => {
  const srv = await serve();
  const br = await browser();
  try {
    const page = await (await br.newContext({ locale: 'de-DE' })).newPage();
    const crashes = [];
    page.on('pageerror', (e) => crashes.push(String(e)));
    await page.addInitScript(visitor);
    await page.addInitScript(noGraphics, refusal);
    await page.goto(srv.url + 'drive.html?seed=7&town=hanau&mute');
    await page.waitForSelector('html.boot-fail', { timeout: 90000 });
    await visit(page);
    await page.waitForTimeout(500);
    assert.deepEqual(crashes, []);
  } finally {
    await br.close();
    srv.close();
  }
};
const said = (page) => page.locator('#bootSay .de').textContent();

test('a browser without 3D graphics is told so instead of being sent to check the connection', ONE_TEST, () =>
  failedStart('Could not create a WebGL context', async (page) => {
    assert.match(await said(page), /keine 3D-Grafik/);
    assert.match(await page.locator('#bootSay .en').textContent(), /cannot show 3D graphics/);
    assert.equal(await page.locator('#bBootReload').isVisible(), true);
  }),
);

test('a browser that blocked 3D after a graphics error is told how to go on, and when reloading helps', ONE_TEST, () =>
  failedStart('Web page caused context loss and was blocked', async (page) => {
    assert.match(await said(page), /etwa zwei Minuten.*Neu-laden-Taste deines Browsers/);
    assert.match(await page.locator('#bootSay .en').textContent(), /about two minutes.*own reload button/);
    assert.equal(await page.locator('#bBootReload').isVisible(), false, 'this button cannot help while 3D is blocked');
    await page.evaluate(() => allowGraphics());
    await page.waitForSelector('#bBootReload', POLL);
    assert.match(await said(page), /wieder freigegeben/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'bBootReload');
    await page.evaluate(() => (window.beforeReload = true));
    await page.click('#bBootReload');
    await page.waitForFunction(() => !window.beforeReload, null, POLL);
  }),
);
