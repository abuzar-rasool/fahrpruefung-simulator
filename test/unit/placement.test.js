import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START, buildMap } from '../../js/core/map.js';
import { mulberry32 } from '../../js/core/util.js';
import { TOWNS } from '../../js/data/towns.js';
import {
  boxesOverlap,
  clipLine,
  discGrid,
  insidePolygon,
  lotBox,
  parkLots,
  partBoxes,
  roadsClear,
  yardLamps,
} from '../../js/render/placement.js';

function realTown(id, seed) {
  MAP.town = id;
  MAP.seed = seed;
  buildMap();
}

const buildings = (id) => import(`../../js/data/buildings_${id}.js`).then((m) => m.BUILDINGS);

const lines = (flats) =>
  (flats || []).map((a) => {
    const out = [];
    for (let i = 0; i + 1 < a.length; i += 2) out.push([a[i], a[i + 1]]);
    return out;
  });

test.after(() => {
  MAP.town = null;
});

test('the building lookup that keeps trees and houses apart finds the same buildings as a search through all of them', () => {
  const r = mulberry32(5);
  const grid = discGrid();
  const all = [];
  for (let i = 0; i < 400; i++) {
    const o = { x: r() * 600 - 300, z: r() * 600 - 300, r: r() < 0.1 ? 20 + r() * 60 : 2 + r() * 8 };
    grid.push(o);
    all.push(o);
  }
  for (let i = 0; i < 3000; i++) {
    const x = r() * 700 - 350;
    const z = r() * 700 - 350;
    const pad = [0, 2.5, 9][i % 3];
    const k = [0.6, 1, 1][i % 3];
    const near = (o) => Math.hypot(o.x - x, o.z - z) < o.r * k + pad;
    assert.equal(grid.some(x, z, pad, near), all.some(near), `${x.toFixed(1)},${z.toFixed(1)} pad ${pad}`);
  }
});

for (const T of TOWNS)
  test(`${T.de}: the town park and its trees stay clear of the real houses`, async () => {
    const B = await buildings(T.id);
    const parts = partBoxes(B.parts);
    for (const seed of [1, 2, 3, 4]) {
      realTown(T.id, seed);
      const parks = parkLots(MAP, B);
      assert.equal(parks.length, 1, `seed ${seed}: the town still has a park`);
      for (const lot of parks) {
        const hit = parts.filter((q) => boxesOverlap(lotBox(lot), q));
        assert.deepEqual(
          hit.map((q) => `${q.x.toFixed(1)},${q.z.toFixed(1)}`),
          [],
          `seed ${seed}: the park at ${lot.x.toFixed(1)},${lot.z.toFixed(1)} covers real houses`,
        );
      }
    }
  });

test('Offenbach keeps its park beside Buchhügelallee, where no house stands', async () => {
  const B = await buildings('offenbach');
  realTown('offenbach', 1);
  const [lot] = parkLots(MAP, B);
  assert.deepEqual([Math.round(lot.x), Math.round(lot.z)], [1613, 358]);
});

for (const T of TOWNS)
  test(`${T.de}: no fence, wall or hedge from the map stands on a road or a pavement`, async () => {
    const B = await buildings(T.id);
    realTown(T.id, 1);
    for (const [kind, width] of [
      ['fence', 0.05],
      ['wall', 0.25],
      ['hedge', 0.8],
    ]) {
      const onWay = roadsClear(MAP, width / 2);
      const clear = roadsClear(MAP, width / 2 + 0.15);
      let raw = 0;
      let kept = 0;
      const bad = [];
      for (const line of lines(B.ground[kind])) {
        for (let i = 1; i < line.length; i++)
          raw += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
        for (const [a, b] of clipLine(line, clear)) {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          kept += L;
          for (let s = 0; s <= L; s += 0.25) {
            const x = a[0] + ((b[0] - a[0]) * s) / L;
            const z = a[1] + ((b[1] - a[1]) * s) / L;
            if (!onWay(x, z)) bad.push(`${x.toFixed(1)},${z.toFixed(1)}`);
          }
        }
      }
      assert.deepEqual(bad.slice(0, 5), [], `${kind} on a road or pavement`);
      assert.ok(kept >= raw * 0.9, `${kind}: ${kept.toFixed(0)} of ${raw.toFixed(0)} m kept`);
    }
  });

test('Offenbach: the hedges along Hessenring stop at the pavement', async () => {
  const B = await buildings('offenbach');
  realTown('offenbach', 1);
  const clear = roadsClear(MAP, 0.55);
  const hedges = lines(B.ground.hedge);
  const pierce = (x, z) => hedges.some((line) => clipLine(line, clear).some(([a, b]) => near(a, b, x, z) < 1));
  const raw = (x, z) => hedges.some((line) => line.some((p, i) => i > 0 && near(line[i - 1], p, x, z) < 1));
  for (const [x, z] of [
    [981.8, 44.5],
    [887.7, -41.9],
  ]) {
    assert.ok(raw(x, z), `the map has a hedge at ${x},${z}`);
    assert.ok(!pierce(x, z), `no hedge is drawn at ${x},${z}`);
  }
});

function near(a, b, x, z) {
  const L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / L2));
  return Math.hypot(x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t);
}

for (const T of TOWNS)
  test(`${T.de}: at night the test centre yard has lamps by the start bay`, async () => {
    const B = await buildings(T.id);
    const parts = partBoxes(B.parts);
    realTown(T.id, 1);
    const lot = MAP.edges[START.edge];
    const lamps = yardLamps(MAP, lot, T.site, parts);
    const start = lot.poly.at(START.s);
    assert.ok(lamps.length >= 2, `${lamps.length} lamps in the yard`);
    assert.ok(
      lamps.some((q) => Math.hypot(q.x - start.x, q.z - start.z) < 15),
      'a lamp stands within 15 m of the start bay',
    );
    const otherRoads = roadsClear(MAP, 0.3, lot);
    for (const q of lamps) {
      const where = `${q.x.toFixed(1)},${q.z.toFixed(1)}`;
      assert.ok(lot.poly.project(q.x, q.z).dist > lot.hw + 0.5, `the lamp at ${where} stands on the yard lane`);
      assert.ok(otherRoads(q.x, q.z), `the lamp at ${where} stands on a street`);
      for (const b of T.site.blocks || [])
        assert.ok(!insidePolygon(q.x, q.z, b.pts), `the lamp at ${where} stands in the test centre building`);
      assert.ok(
        !parts.some((p) => boxesOverlap({ x: q.x, z: q.z, ux: 1, uz: 0, ha: 0.3, hb: 0.3 }, p)),
        `the lamp at ${where} stands in a house`,
      );
    }
  });
