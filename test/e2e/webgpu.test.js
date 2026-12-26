import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';
import { GAME, POLL, browser, serve } from '../helpers/browser.js';
import { visitor } from '../helpers/interruptions.js';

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

const standOnAStraightStreet = () => {
  startDrive('free');
  const straight = (e) => Math.abs(e.poly.turn(0, e.len)) < 0.05;
  const plain = (e) => e.kind === 'town' && e.center && e.sw > 1 && !e.mid && !e.levels && !e.bike && !e.bay && !e.cs;
  const near = (e) => e.poly.project(P.x, P.z).dist;
  const street = MAP.edgeList
    .filter((e) => plain(e) && e.core.len > 60 && straight(e))
    .sort((a, b) => near(a) - near(b))[0];
  startSimDrive('free', true, { edgeId: street.id, dir: 0, s: 15, hold: true });
  return street.id;
};

const readPictures = () => {
  window.setWeather = (time, weather) => {
    Object.assign(SIM.opt, { time, weather });
    Object.assign(SIM.cond, { time, weather });
    envApply();
  };
  window.drawOnly = async (wanted) => {
    const draw = () => {
      scene.traverse((o) => {
        if (o.geometry && !wanted(o)) o.visible = false;
      });
      render();
    };
    for (let k = 0; k < 5; k++) {
      draw();
      await new Promise((next) => setTimeout(next, 50));
    }
    draw();
    const shown = renderer.domElement;
    const copy = document.createElement('canvas');
    Object.assign(copy, { width: shown.width, height: shown.height });
    const picture = copy.getContext('2d', { willReadFrequently: true });
    picture.drawImage(shown, 0, 0);
    const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return (x, y, z) => {
      const at = camera.position.clone().set(x, y, z).project(camera);
      const pixel = picture.getImageData(((at.x + 1) / 2) * copy.width, ((1 - at.y) / 2) * copy.height, 1, 1).data;
      return 0.2126 * linear(pixel[0]) + 0.7152 * linear(pixel[1]) + 0.0722 * linear(pixel[2]);
    };
  };
};

const lightOfTheRoad = async ([id, weather, time = 'tag']) => {
  setWeather(time, weather);
  const lightAt = await drawOnly((o) => o.name.startsWith('sheet_'));
  const { poly, hw } = MAP.edges[id];
  const from = poly.project(P.x, P.z).s;
  const share = (part, off, y) => {
    const lights = Array.from({ length: 41 }, (_, k) => {
      const q = poly.at(from + 8 + k / 4);
      return lightAt(q.x - q.dz * off, y, q.z + q.dx * off);
    }).sort((a, b) => a - b);
    return lights[Math.floor(part * 40)];
  };
  return {
    road: share(0.5, hw / 2, 0),
    pavement: share(0.5, hw + 0.7, 0.13),
    kerb: share(0.5, hw + 0.09, 0.135),
    line: share(0.95, 0, 0.02),
  };
};

const standBeforeAPaleSign = () => {
  startDrive('free');
  const near = (s) => Math.hypot(s.x - P.x, s.z - P.z);
  const places = W3.signLog
    .filter((s) => s.type === 'z30end')
    .sort((a, b) => near(a) - near(b))
    .flatMap((sign) =>
      MAP.edgeList
        .filter((e) => !e.levels && e.len > 40)
        .flatMap((e) => {
          const { s, dist } = e.poly.project(sign.x, sign.z);
          const q = e.poly.at(s);
          const along = q.dx * Math.cos(sign.h) + q.dz * Math.sin(sign.h);
          const from = along > 0 ? s - 15 : e.len - s - 15;
          return dist < 8 && Math.abs(along) > 0.95 && from > 5
            ? [{ sign, id: e.id, dir: along > 0 ? 0 : 1, from }]
            : [];
        }),
    );
  const { sign, id, dir, from } = places[0];
  startSimDrive('free', true, { edgeId: id, dir, s: from, hold: true });
  P.lights = true;
  return sign;
};

const lightOfTheSign = async ([sign, time, weather]) => {
  setWeather(time, weather);
  envStreamLamps([{ x: sign.x - Math.cos(sign.h), y: 7, z: sign.z - Math.sin(sign.h), kind: 0 }]);
  const lightAt = await drawOnly((o) => o.material?.alphaTest === 0.5);
  const lights = [];
  for (let across = -0.4; across <= 0.4; across += 0.02)
    for (let up = -0.4; up <= 0.4; up += 0.02)
      lights.push(
        lightAt(
          sign.x - Math.sin(sign.h) * across * sign.w,
          sign.height + up * sign.w,
          sign.z + Math.cos(sign.h) * across * sign.w,
        ),
      );
  lights.sort((a, b) => a - b);
  const [print, plate] = [0.1, 0.9].map((part) => lights[Math.floor(part * lights.length)]);
  return { plate, contrast: plate / print };
};

for (const [name, option] of [
  ['WebGL', '&webgpu=0'],
  ['WebGPU', ''],
]) {
  test(
    `${name}: road, pavement, kerb and white line differ in brightness, dry and wet`,
    { timeout: 300000 },
    async (t) => {
      if (!option && !(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
      const g = await game('?town=offenbach&city=1&route=exam&time=tag&weather=klar&nointro&seed=7&mute' + option);
      await g.page.evaluate(readPictures);
      const street = await g.page.evaluate(standOnAStraightStreet);
      for (const weather of ['klar', 'regen']) {
        const light = await g.page.evaluate(lightOfTheRoad, [street, weather]);
        const seen = `${weather}: ${JSON.stringify(light)}`;
        assert.ok(light.pavement > 1.4 * light.road, `the pavement looks like the road, ${seen}`);
        assert.ok(light.kerb > 1.1 * light.pavement, `the kerb is lost beside the pavement, ${seen}`);
        assert.ok(light.line > 1.2 * light.pavement, `the pavement is as bright as a white line, ${seen}`);
      }
      assert.deepEqual(g.errors, []);
    },
  );

  test(`${name}: at night the street lamps light the pavement`, { timeout: 300000 }, async (t) => {
    if (!option && !(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
    const g = await game('?town=offenbach&city=1&route=exam&time=nacht&weather=klar&nointro&seed=7&mute' + option);
    await g.page.evaluate(readPictures);
    const street = await g.page.evaluate(standOnAStraightStreet);
    await g.page.waitForFunction((from) => SIM.frame > from + 120, await g.page.evaluate(() => SIM.frame));
    const lit = await g.page.evaluate(lightOfTheRoad, [street, 'klar', 'nacht']);
    await g.page.evaluate(() => envStreamLamps([]));
    await g.page.waitForFunction((from) => SIM.frame > from + 120, await g.page.evaluate(() => SIM.frame));
    const dark = await g.page.evaluate(lightOfTheRoad, [street, 'klar', 'nacht']);
    const seen = JSON.stringify({ lit: lit.pavement, dark: dark.pavement });
    assert.ok(lit.pavement > 2 * dark.pavement, `the lamps do not light the pavement, ${seen}`);
    assert.deepEqual(g.errors, []);
  });

  test(
    `${name}: a pale sign under a lamp and in the headlights is as easy to read as by day`,
    { timeout: 300000 },
    async (t) => {
      if (!option && !(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
      const g = await game('?town=offenbach&city=1&route=exam&time=tag&weather=klar&nointro&seed=7&mute' + option);
      await g.page.evaluate(readPictures);
      const sign = await g.page.evaluate(standBeforeAPaleSign);
      const lightAt = (time, weather) => g.page.evaluate(lightOfTheSign, [sign, time, weather]);
      const day = await lightAt('tag', 'klar');
      for (const [time, weather] of [
        ['daemmerung', 'klar'],
        ['nacht', 'klar'],
        ['nacht', 'regen'],
      ]) {
        const light = await lightAt(time, weather);
        const seen = `${time} ${weather}: ${JSON.stringify(light)}, by day: ${JSON.stringify(day)}`;
        assert.ok(light.contrast > 0.9 * day.contrast, `the print fades on the bright sign, ${seen}`);
        assert.ok(light.plate > 0.7 * day.plate, `the lit sign is dark, ${seen}`);
      }
      assert.deepEqual(g.errors, []);
    },
  );
}

const AFTER = 20;
const everybodyAt = (seconds) => {
  while (TR.time < seconds) step(DT);
  return { time: TR.time, places: [P, ...TR.veh, ...TR.peds].map(({ x, z }) => [x, z]) };
};
const onlyMissing = () => {
  const drawn = new Set();
  const { draw } = renderer.backend;
  renderer.backend.draw = function (wanted, ...how) {
    drawn.add(wanted.object);
    return draw.call(this, wanted, ...how);
  };
  TR.peds.push({ id: 1, type: 'ped', x: P.x + Math.cos(P.h) * 9, z: P.z + Math.sin(P.h) * 9, h: 0, v: 0 });
  render();
  TR.peds.pop();
  renderer.backend.draw = draw;
  return {
    simple: VR.parts.coat.every(({ m }) => m.count > 0),
    missing: VR.list.filter((m) => m.visible && !m.frustumCulled && !drawn.has(m)).map(({ name }) => name),
  };
};

test(
  'an early drive has everybody on the road from the first picture, and goes the same way as a late one',
  { timeout: 240000 },
  async (t) => {
    if (!(await game.hasWebGPU())) return t.skip('No WebGPU adapter on this device');
    const srv = await serve();
    const br = await browser();
    const complete = () => document.documentElement.dataset.street === 'complete';
    async function drive(early) {
      const page = await br.newPage();
      const errors = [];
      let release;
      const held = new Promise((ok) => (release = ok));
      page.on('pageerror', (error) => errors.push(String(error)));
      await page.addInitScript(visitor);
      await page.route(/lara-[^/]+\.glb/, async (route) => {
        if (early) await held;
        await route.continue();
      });
      await page.goto(srv.url + GAME + '?world=rhein-main&place=offenbach-start&seed=7&mute&debug');
      await page.waitForFunction(() => document.documentElement.dataset.boot === 'ready', null, POLL);
      if (!early) await page.waitForFunction(complete, null, POLL);
      await page.evaluate(() => startDrive('free'));
      await page.waitForFunction(() => SIM.state === 'drive', null, POLL);
      const everybody = await page.evaluate(everybodyAt, AFTER);
      const first = await page.evaluate(onlyMissing);
      assert.equal(await page.evaluate(complete), !early);
      assert.deepEqual(first, { simple: early, missing: [] });
      release();
      await page.waitForFunction(complete, null, POLL);
      assert.deepEqual(errors, []);
      await page.close();
      return everybody;
    }
    try {
      assert.deepEqual(await drive(true), await drive(false));
    } finally {
      await br.close();
      srv.close();
    }
  },
);
