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
      const want = scanLocate(x, z);
      assert.deepEqual(locate(x, z), want, `${id || 'generated'} at ${x}, ${z}`);
      const hint = k % 2 && want ? want.e : MAP.edgeList[Math.floor(rnd() * MAP.edgeList.length)];
      assert.deepEqual(locate(x, z, 0, hint), want, `${id || 'generated'} at ${x}, ${z} from ${hint.id}`);
    }
  }
});

test('locate leaves out streets on another level, such as a bridge over the street', () => {
  town(3);
  const e = MAP.edgeList[5];
  const q = e.poly.at(e.len / 2);
  assert.equal(locate(q.x, q.z).e, e);
  e.levels = [[0, e.len, 1]];
  try {
    assert.notEqual(locate(q.x, q.z)?.e, e);
    assert.equal(locate(q.x, q.z, 1).e, e);
  } finally {
    delete e.levels;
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

test('around a long bent street the bound from the current street finds the same street as a full scan', () => {
  for (const id of ['hanau', 'offenbach', undefined]) {
    MAP.town = id;
    town(1);
    MAP.town = undefined;
    const bent = [...MAP.edgeList]
      .filter((e) => e.len > 150)
      .sort((a, b) => Math.abs(b.poly.turn(0, b.len)) - Math.abs(a.poly.turn(0, a.len)))
      .slice(0, 4);
    assert.ok(Math.abs(bent[0].poly.turn(0, bent[0].len)) > 1, 'no bent street');
    for (const e of bent)
      for (let s = 0; s <= e.len; s += 3)
        for (const off of [-12, -6, -2, 0, 2, 6, 12, 25]) {
          const p = e.poly.at(s);
          const x = p.x - p.dz * off;
          const z = p.z + p.dx * off;
          const want = scanLocate(x, z);
          for (const hint of [e, want && want.e, MAP.edgeList[0]])
            assert.deepEqual(locate(x, z, 0, hint), want, `${e.id} s ${s} off ${off}`);
        }
  }
});

test('a street of an earlier town is not used as the bound', () => {
  town(2);
  const old = MAP.edgeList[3];
  town(4);
  const e = MAP.edgeList[3];
  const q = e.poly.at(e.len / 2);
  assert.deepEqual(locate(q.x, q.z, 0, old), scanLocate(q.x, q.z));
});

test('a point exactly on the centre line of a straight street is found with that street as the bound', () => {
  town(1);
  let checked = 0;
  for (const e of MAP.edgeList)
    for (let s = 0; s <= e.len; s += 7) {
      const p = e.poly.at(s);
      assert.deepEqual(locate(p.x, p.z, 0, e), scanLocate(p.x, p.z), `${e.id} s ${s}`);
      checked++;
    }
  assert.ok(checked > 500);
});

test('beside the widest straight street the bound still holds that street, whatever the rounding', () => {
  town(7);
  const widest = Math.max(...MAP.edgeList.map((e) => e.hw));
  let checked = 0;
  for (const e of MAP.edgeList.filter((q) => q.hw === widest))
    for (let s = 1; s < e.len; s += 5)
      for (const off of [0.3, 1.1, 2.7195439346101407, 4.9, -2.7195439346101407]) {
        const p = e.poly.at(s);
        const x = p.x - p.dz * off;
        const z = p.z + p.dx * off;
        assert.deepEqual(locate(x, z, 0, e), scanLocate(x, z), `${e.id} s ${s} off ${off}`);
        checked++;
      }
  assert.ok(checked > 100, `only ${checked} points`);
});
