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
