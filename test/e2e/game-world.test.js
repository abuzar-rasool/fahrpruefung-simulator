import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSuite } from '../helpers/suite.js';

const ONE_TEST = { timeout: 180000 };
const game = gameSuite();

test('buildings never stand inside each other (seeds 33105 and 1 had 32 and 28 overlaps)', ONE_TEST, async () => {
  for (const seed of [33105, 1]) {
    const g = await game(`?seed=${seed}&nointro`);
    const overlaps = await g.page.evaluate(() => {
      const R = window.fahrsim.sim_examiner.OBST.filter((o) => o.hl > 3).map((o) => ({
        x: o.x,
        z: o.z,
        ax: o.c,
        az: o.s,
        hw: o.hl,
        hd: o.hw,
      }));
      const reach = (f, lx, lz) => f.hw * Math.abs(f.ax * lx + f.az * lz) + f.hd * Math.abs(-f.az * lx + f.ax * lz);
      const axes = (a, b) => [
        [a.ax, a.az],
        [-a.az, a.ax],
        [b.ax, b.az],
        [-b.az, b.ax],
      ];
      const hit = (a, b) =>
        !axes(a, b).some(
          ([lx, lz]) => Math.abs((b.x - a.x) * lx + (b.z - a.z) * lz) > reach(a, lx, lz) + reach(b, lx, lz),
        );
      let n = 0;
      for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) if (hit(R[i], R[j])) n++;
      return n;
    });
    assert.equal(overlaps, 0, `seed ${seed}: ${overlaps} buildings overlap`);
    await g.page.context().close();
  }
});

test('wet starts keep textured asphalt and junctions face the daylight', ONE_TEST, async () => {
  const g = await game('?seed=7&weather=regen&time=abend&nointro');
  await g.page.waitForFunction(() =>
    scene.children.some((o) => o.material?.map?.macro === 0.16 && o.material.normalMap && o.material.vertexColors),
  );
  const wrongSide = await g.page.evaluate(() => {
    const roads = scene.children.filter((o) => o.material?.map?.macro === 0.16 && o.material.vertexColors);
    let inverted = 0;
    for (const road of roads) {
      const p = road.geometry.attributes.position;
      const index = road.geometry.index.array;
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i];
        const b = index[i + 1];
        const c = index[i + 2];
        const normalY =
          (p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a));
        if (normalY < -0.001) inverted++;
      }
    }
    return inverted;
  });
  assert.equal(wrongSide, 0);
  assert.deepEqual(g.errors, []);
  await g.page.context().close();
});

test('timber trim leaves windowed gable walls exposed', ONE_TEST, async () => {
  const g = await game('?seed=1&nointro');
  const result = await g.page.evaluate(() => {
    const facades = new Set();
    const solidFaces = new Set();
    for (const mesh of scene.children) {
      const geometry = mesh.geometry;
      if (!geometry?.index || !geometry.attributes.color || mesh.isInstancedMesh) continue;
      const windows = mesh.material.userData.envWin === 'win';
      if (!windows && mesh.material.map) continue;
      const position = geometry.attributes.position;
      const indices = geometry.index.array;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
        if (position.getY(b) !== position.getY(c) || position.getY(b) - position.getY(a) < 2.5) continue;
        const end = (v) => [position.getX(v), position.getZ(v)].join(',');
        if (end(a) !== end(b) && end(a) !== end(c)) continue;
        if (Math.hypot(position.getX(b) - position.getX(c), position.getZ(b) - position.getZ(c)) < 3) continue;
        const topEdge = [end(b), end(c)].sort().join('|') + '|' + position.getY(b);
        (windows ? facades : solidFaces).add(topEdge);
      }
    }
    return { walls: facades.size, covered: [...facades].filter((edge) => solidFaces.has(edge)).length };
  });
  assert.ok(result.walls > 0);
  assert.equal(result.covered, 0, 'wall-sized solid panels share the window surface');
});

test(
  'the priority road plate under priority, give-way and stop signs is clear from 30 m by day, at night and in rain',
  { timeout: 600000 },
  async () => {
    const g = await game('?seed=7&time=tag&weather=klar&nointro');
    for (const [time, weather] of [
      ['tag', 'klar'],
      ['nacht', 'klar'],
      ['tag', 'regen'],
    ]) {
      const plates = await g.page.evaluate(
        ([time, weather]) => {
          SIM.opt.time = time;
          SIM.opt.weather = weather;
          startDrive('free');
          const gl = renderer.getContext();
          renderer.setRenderTarget(null);
          return W3.signLog
            .filter((s) => s.type.startsWith('zz1002:'))
            .map((s) => {
              const tx = Math.cos(s.h);
              const tz = Math.sin(s.h);
              const cam = camera.clone();
              cam.fov = 4;
              cam.near = 0.1;
              cam.aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
              cam.position.set(s.x - tx * 30 + tz * 2.6, 1.25, s.z - tz * 30 - tx * 2.6);
              cam.lookAt(s.x, s.height, s.z);
              cam.updateProjectionMatrix();
              renderer.render(scene, cam);
              const light = (right, up) => {
                const p = cam.position
                  .clone()
                  .set(s.x - tz * right * s.w, s.height + up * s.w, s.z + tx * right * s.w)
                  .project(cam);
                if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return NaN;
                const px = new Uint8Array(4);
                gl.readPixels(
                  Math.round(((p.x + 1) / 2) * gl.drawingBufferWidth),
                  Math.round(((p.y + 1) / 2) * gl.drawingBufferHeight),
                  1,
                  1,
                  gl.RGBA,
                  gl.UNSIGNED_BYTE,
                  px,
                );
                return (px[0] + px[1] + px[2]) / 3;
              };
              const sign = W3.signLog.find((o) => o.pole && o.x === s.x && o.z === s.z);
              return {
                sign: sign && sign.type,
                line: light(0, 0),
                frame: Math.max(light(0.3, 0.353), light(0.3, -0.353)),
                plate: Math.min(light(-0.21, 0.17), light(0.21, 0.17), light(-0.21, -0.17), light(0.21, -0.17)),
              };
            });
        },
        [time, weather],
      );
      assert.ok(plates.length > 0, 'seed 7 has no junction where the priority road turns');
      for (const p of plates) {
        assert.ok(['prio', 'yield', 'stop'].includes(p.sign), `plate hangs under ${p.sign}`);
        assert.ok(p.plate - p.line > 50, `${time} ${weather}: the plate under ${p.sign} is hidden or blurred`);
        assert.ok(p.plate - p.frame > 50, `${time} ${weather}: the plate under ${p.sign} is cut at the top or bottom`);
      }
      assert.deepEqual(g.errors, []);
    }
  },
);
