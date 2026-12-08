import test from 'node:test';
import assert from 'node:assert/strict';
import { gridAdd, gridAddSegment, gridNear, listGrid, listNear, makeGrid, mapGrids } from '../../js/core/grid.js';
import { MAP, locate } from '../../js/core/map.js';
import { mulberry32 } from '../../js/core/util.js';
import { town } from '../helpers/game.js';

function scanLocate(x, z) {
  let best = null;
  for (const e of MAP.edgeList) {
    const b = e.bb;
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
    const pr = e.poly.project(x, z);
    if (!best || pr.dist - e.hw < best.dist - best.e.hw) best = { e, s: pr.s, d: pr.d, dist: pr.dist };
  }
  return best;
}

test('a grid query returns every point in the square once, in the order they were added', () => {
  const rnd = mulberry32(5);
  const g = makeGrid();
  const pts = Array.from({ length: 400 }, () => ({ x: rnd() * 600 - 300, z: rnd() * 600 - 300 }));
  for (const p of pts) gridAdd(g, p, p.x, p.z);
  for (let k = 0; k < 50; k++) {
    const x = rnd() * 600 - 300;
    const z = rnd() * 600 - 300;
    const r = rnd() * 90;
    const got = gridNear(g, x, z, r).filter((i) => Math.abs(pts[i].x - x) <= r && Math.abs(pts[i].z - z) <= r);
    const want = pts.flatMap((p, i) => (Math.abs(p.x - x) <= r && Math.abs(p.z - z) <= r ? [i] : []));
    assert.deepEqual(got, want);
  }
});

test('a road segment is found from every cell it crosses', () => {
  const g = makeGrid();
  gridAddSegment(g, 'seg', { x: -50, z: 10 }, { x: 70, z: 40 });
  for (const [x, z] of [
    [-50, 10],
    [10, 25],
    [70, 40],
  ])
    assert.deepEqual(gridNear(g, x, z, 0), [0]);
  assert.deepEqual(gridNear(g, 200, 200, 5), []);
});

test('locate through the grid finds exactly the street a full scan finds, in a generated town and in Offenbach', () => {
  for (const id of [undefined, 'offenbach', 'hanau']) {
    MAP.town = id;
    town(3);
    MAP.town = undefined;
    const rnd = mulberry32(11);
    const xs = MAP.nodeList.map((n) => n.x);
    const zs = MAP.nodeList.map((n) => n.z);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    for (let k = 0; k < 3000; k++) {
      const x = x0 - 50 + rnd() * (x1 - x0 + 100);
      const z = z0 - 50 + rnd() * (z1 - z0 + 100);
      assert.deepEqual(locate(x, z), scanLocate(x, z), `${id || 'generated'} at ${x}, ${z}`);
    }
  }
});

test('locate leaves out streets on another level, such as a bridge over the street', () => {
  town(3);
  const e = MAP.edgeList[5];
  const q = e.poly.at(e.len / 2);
  assert.equal(locate(q.x, q.z).e, e);
  e.level = 1;
  try {
    assert.notEqual(locate(q.x, q.z)?.e, e);
    assert.equal(locate(q.x, q.z, 1).e, e);
  } finally {
    delete e.level;
  }
});

test('the zebra list of the grid has every zebra crossing of the town at its place', () => {
  town(7);
  const want = MAP.edgeList.filter((e) => e.zebra != null);
  const got = mapGrids(MAP).zebras;
  assert.deepEqual(
    got.map((z) => z.e),
    want,
  );
  for (const z of got) assert.deepEqual([z.x, z.z], [z.e.poly.at(z.e.zebra).x, z.e.poly.at(z.e.zebra).z]);
});

test('a list grid is built again when the list is emptied and filled in place, and moving items are always returned', () => {
  const list = [
    { x: 0, z: 0 },
    { x: 500, z: 0 },
  ];
  const bus = list[1];
  assert.deepEqual(
    listNear(
      listGrid(list, 32, null, (o) => o === bus),
      0,
      0,
      5,
    ),
    [0, 1],
  );
  list.length = 0;
  list.push({ x: 300, z: 300 }, { x: 0, z: 0 });
  assert.deepEqual(listNear(listGrid(list), 300, 300, 5), [0]);
  const box = [{ x: 0, z: 0, hl: 30, hw: 2 }];
  assert.deepEqual(
    listNear(
      listGrid(box, 32, (o) => Math.hypot(o.hl, o.hw) + 1),
      29,
      0,
      1,
    ),
    [0],
  );
});
