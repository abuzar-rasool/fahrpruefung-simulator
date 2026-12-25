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
test(
  'shaders made in the background stay whole when pictures are drawn and things go away meanwhile',
  { timeout: 180000 },
  async (t) => {
    if (!(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
    const g = await game('?town=offenbach&city=1&route=exam&nointro&seed=7&mute');
    const made = await g.page.evaluate(async () => {
      const classes = new Map();
      let photo = null;
      scene.traverse((object) => {
        classes.set(object.type, object.constructor);
        if (object.material?.map?.isTexture) photo ??= object.material.map;
      });
      const Mesh = classes.get('Mesh');
      const Camera = SIM.sun.shadow.camera.constructor;
      const Material = renderer.library.materialNodes.get('MeshStandardMaterial');
      const NEAREST = 1003;
      const LINEAR = 1006;
      const plane = SIM.sky.geometry;
      const thing = (filter) => {
        const roughnessMap = photo.clone();
        roughnessMap.minFilter = roughnessMap.magFilter = filter;
        roughnessMap.needsUpdate = true;
        const mesh = new Mesh(plane, new Material());
        mesh.material.roughnessMap = roughnessMap;
        mesh.frustumCulled = false;
        return mesh;
      };
      const place = (...meshes) => new scene.constructor().add(...meshes);
      const eye = new Camera(-1, 1, 1, -1, 0, 10);
      const tram = thing(NEAREST);
      const street = place(tram);
      const bench = thing(LINEAR);
      const goesAway = thing(LINEAR);
      goesAway.material.metalnessMap = goesAway.material.roughnessMap;
      const corner = place(goesAway, bench);
      renderer.render(street, eye);
      const thrown = [];
      const drawMeanwhile = () => {
        goesAway.dispatchEvent({ type: 'dispose' });
        try {
          renderer.render(street, eye);
        } catch (error) {
          thrown.push(String(error));
        }
        const nextTram = thing(NEAREST);
        renderer.render(place(nextTram), eye);
        nextTram.dispatchEvent({ type: 'dispose' });
      };
      const clock = performance.now;
      const nextFrame = window.requestAnimationFrame;
      let hurry = 0;
      performance.now = () => clock.call(performance) + (hurry += 20);
      window.requestAnimationFrame = (callback) =>
        setTimeout(() => {
          callback(performance.now());
          drawMeanwhile();
        });
      try {
        await renderer.compileAsync(corner, eye);
      } finally {
        performance.now = clock;
        window.requestAnimationFrame = nextFrame;
      }
      const { fragmentShader } = await renderer.debug.getShaderAsync(corner, eye, bench);
      renderer.render(corner, eye);
      await renderer.backend.device.queue.onSubmittedWorkDone();
      return { thrown, benchIsSmooth: !fragmentShader.includes('textureLoad') };
    });
    assert.deepEqual(made, { thrown: [], benchIsSmooth: true });
    assert.deepEqual(g.errors, []);
  },
);
test('WebGL mode renders the same rainy city without the native module', { timeout: 300000 }, async () => {
  const g = await game(route + '&webgpu=0');
  const drawn = await g.page.evaluate(() => {
    startDrive('free');
    render();
    const unlit = [];
    scene.traverse(({ material: m }) => {
      if (m?.userData?.roadKind >= 4 && !m.customProgramCacheKey().startsWith('env:')) unlit.push(m.userData.roadKind);
    });
    return {
      renderer: renderer.domElement.dataset.renderer,
      webgl: renderer.isWebGLRenderer,
      state: SIM.state,
      city: MAP.city,
      weather: SIM.cond.weather,
      time: SIM.cond.time,
      lost: renderer.getContext().isContextLost(),
      triangles: renderer.info.render.triangles,
      unlitStones: unlit.sort().join(),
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
    unlitStones: '',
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
