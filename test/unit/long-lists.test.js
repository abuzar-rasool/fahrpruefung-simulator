import test from 'node:test';
import assert from 'node:assert/strict';
import { gridNear, listGrid, listNear } from '../../js/core/grid.js';
import { addAll, boundsOf } from '../../js/core/util.js';
import { cityGround } from '../../js/render/tunnel-ground.js';
import { closeTurns, rings } from '../../tools/build_city.js';
import { graphBox } from '../../tools/street_index.js';

const MANY = 400000;
const each = (make) => Array.from({ length: MANY }, (_, i) => make(i));

test('a list with more items than a call may have arguments is added in order, also to itself', () => {
  assert.throws(() => [].push(...each((i) => i)), RangeError);
  const list = addAll(
    ['first'],
    each((i) => i),
  );
  assert.deepEqual([list.length, list[0], list[1], list.at(-1)], [MANY + 1, 'first', 0, MANY - 1]);
  assert.deepEqual(addAll(list.slice(0, 2), []), ['first', 0]);
  const pair = [1, 2];
  assert.deepEqual(addAll(pair, pair), [1, 2, 1, 2]);
});

test('the box, the ground and the loose cars of a map larger than Munich are found', () => {
  const points = each((i) => ({ x: i - 1000, z: 7 - i }));
  assert.deepEqual(boundsOf(points, 5), { x0: -1005, x1: MANY - 996, z0: 3 - MANY, z1: 12 });
  const near = each((i) => ({ x: i % 900, z: -(i % 700) }));
  const ground = (list) =>
    cityGround(
      list.map((p) => ({ pts: [p] })),
      [],
    );
  assert.deepEqual(ground(near), ground([near[0], { x: 899, z: 0 }, { x: 0, z: -699 }]));
  const grid = listGrid(near, 64, null, () => true);
  assert.deepEqual([gridNear(grid, 0, 0, 50).length, listNear(grid, 0, 0, 50).length], [0, MANY]);
});

test('the tools join a border, close turns and find the box of a very large city', () => {
  const half = MANY / 2;
  const at = (i) => ({ lat: i < half ? 0 : 1, lon: i < half ? i : MANY - i });
  const way = (from, to) => ({
    type: 'way',
    role: 'outer',
    geometry: Array.from({ length: to - from + 1 }, (_, k) => at((from + k) % MANY)),
  });
  const border = { members: [way(0, half), way(half, MANY)] };
  const [ring] = rings(border, (lat, lon) => ({ x: lon, z: lat }));
  assert.equal(ring.length, MANY + 1);
  const { kept, cutting } = closeTurns(
    each((i) => [i]),
    () => true,
  );
  assert.deepEqual([kept.length, kept.at(-1), cutting], [MANY, MANY - 1, 0]);
  const box = graphBox({ geo: [50, 8, 0, 0], nodes: each((i) => [i % 1000, i % 500]) });
  assert.ok(box.s < 50 && box.n > 50 && box.w < 8 && box.e > 8);
});
