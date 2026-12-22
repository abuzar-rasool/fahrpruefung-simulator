import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const game = gameSuite();
const route = '?town=offenbach&city=1&time=nacht&weather=regen&nointro&seed=7';
test(
  'the main canvas renders the city and rainy cockpit with native WebGPU on capable devices',
  { timeout: 180000 },
  async (t) => {
    if (!(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
    const g = await game(route);
    await g.page.evaluate(() => startDrive('free'));
    await g.page.waitForFunction(() => window.SIM?.state === 'drive' && SIM.frame > 3);
    const state = await g.page.evaluate(() => {
      const canvas = document.getElementById('view');
      return [
        canvas.dataset.renderer,
        renderer.backend?.isWebGPUBackend,
        renderer.domElement === canvas,
        !!canvas.getContext('webgpu'),
        SIM.sky.material.isNodeMaterial,
        VR.flash.material.isNodeMaterial,
      ];
    });
    assert.deepEqual(state, ['webgpu', true, true, true, true, true]);
    assert.deepEqual(g.errors, []);
  },
);
test('WebGL mode renders the same rainy city without the native module', { timeout: 300000 }, async () => {
  const g = await game(route + '&webgpu=0');
  const drawn = await g.page.evaluate(() => {
    startDrive('free');
    render();
    return {
      renderer: renderer.domElement.dataset.renderer,
      webgl: renderer.isWebGLRenderer,
      state: SIM.state,
      city: MAP.city,
      weather: SIM.cond.weather,
      time: SIM.cond.time,
      lost: renderer.getContext().isContextLost(),
      triangles: renderer.info.render.triangles,
    };
  });
  assert.ok(drawn.triangles > 1000, `only ${drawn.triangles} triangles drawn`);
  delete drawn.triangles;
  assert.deepEqual(drawn, {
    renderer: 'webgl',
    webgl: true,
    state: 'drive',
    city: true,
    weather: 'regen',
    time: 'nacht',
    lost: false,
  });
  assert.ok(!g.requests.some((url) => url.includes('/three-gpu-')));
  assert.deepEqual(g.errors, []);
});

const firstCanvasFails = () => {
  Object.defineProperty(Navigator.prototype, 'gpu', { get: () => ({ requestAdapter: async () => null }) });
  const real = HTMLCanvasElement.prototype.getContext;
  let failed = false;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    if (kind !== 'webgl2' || failed) return real.call(this, kind, ...rest);
    failed = true;
    return null;
  };
};
test('when WebGPU cannot start the game goes on with WebGL and without an error', { timeout: 300000 }, async () => {
  const g = await game('?nointro&seed=7&mute', firstCanvasFails);
  await g.page.evaluate(() => startDrive('free'));
  await g.page.waitForFunction(() => window.SIM?.state === 'drive' && SIM.frame > 3);
  assert.deepEqual(await g.page.evaluate(() => [renderer.isWebGLRenderer, renderer.getContext().isContextLost()]), [
    true,
    false,
  ]);
  assert.deepEqual(g.errors, []);
});
