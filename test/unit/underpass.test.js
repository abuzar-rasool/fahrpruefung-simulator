import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { LEVEL, UNDERPASS, heightAt } from '../../js/core/levels.js';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { embankments } from '../../js/render/bridges.js';
import { profileLine, roadProfiles } from '../../js/render/road-height.js';
import { openPack } from '../../tools/city_check.js';

const usual = LEVEL.height / LEVEL.grade;
const shortest = (level) => (-level * LEVEL.height) / UNDERPASS.grade / (1 - UNDERPASS.round);

function crossroads(levels, under = 100) {
  const node = (x, z) => ({ x, z, arms: [] });
  const middle = node(0, 0);
  const road = (id, na, nb, more = {}) => {
    const poly = new Poly([na, nb].map(({ x, z }) => ({ x, z })));
    const e = { id, na, nb, poly, len: poly.len, hw: 3, sw: 2, trimA: 0, trimB: 0, ...more };
    na.arms.push({ e, end: 0 });
    nb.arms.push({ e, end: 1 });
    return e;
  };
  const down = road('q1', middle, node(300, 0), { levels, trimA: 10 });
  const west = road('q2', node(-300, 0), middle);
  const north = road('q3', node(0, -300), middle);
  const over = road('q4', node(under, -60), node(under, 60));
  return { down, west, north, over, map: { info: { city: true }, edgeList: [down, west, north, over] } };
}

function steepest(e, profile) {
  const line = profileLine(e, profile);
  let most = 0;
  for (let k = 1; k < line.p.length; k++) {
    const length = line.cum[k] - line.cum[k - 1];
    if (length < 0.5) continue;
    most = Math.max(most, Math.abs(heightAt(profile, line.cum[k]) - heightAt(profile, line.cum[k - 1])) / length);
  }
  return most;
}

test('the ramp of an underpass ends before the first junction', () => {
  const { down, west, map } = crossroads([[90, 110, -1]]);
  const profiles = roadProfiles(map);
  const profile = profiles.get(down);
  assert.equal(heightAt(profile, 100), -LEVEL.height);
  assert.equal(heightAt(profile, 0), 0);
  assert.equal(heightAt(profile, down.trimA), 0);
  assert.equal(heightAt(profiles.get(west), west.len), 0);
  assert.ok(steepest(down, profile) <= UNDERPASS.grade + 0.001);
  assert.ok(profile.levels.every((line) => line.length === 3 || line.slice(3).every(Number.isFinite)));
  assert.equal(profile.levels[0][4], usual);
});

test('a junction too close to an underpass is lower only by the missing part, and all its roads meet', () => {
  const { down, west, north, map } = crossroads([[50, 110, -1]]);
  const profiles = roadProfiles(map);
  const low = heightAt(profiles.get(down), 0);
  assert.ok(low < -UNDERPASS.low && low > -LEVEL.height * (1 - 50 / usual), `${low}`);
  assert.equal(heightAt(profiles.get(west), west.len), low);
  assert.equal(heightAt(profiles.get(north), north.len), low);
  assert.ok(steepest(down, profiles.get(down)) <= UNDERPASS.grade + 0.001);
});

test('an underpass far from every junction keeps its long ramps', () => {
  const { down, map } = crossroads([[140, 160, -1]], 150);
  assert.deepEqual(roadProfiles(map).get(down).levels, [[140, 160, -1]]);
});

test('a junction that lies lower has a wall where its edge meets the grass, and none across a street', () => {
  const y = -2;
  const arm = (ring, startA) => ({
    len: 100,
    trimA: 10,
    trimB: 10,
    pts: [],
    sections: [{ s0: 0, s1: 10, kind: 'cut', junction: true, startA, endB: false, ring, wl: [0, 0], wr: [0, 0] }],
  });
  const east = arm(
    [
      [0, y, -4],
      [10, y, -4],
      [10, y, 4],
      [0, y, 4],
    ],
    true,
  );
  const west = arm(
    [
      [0, y, 4],
      [-10, y, 4],
      [-10, y, -4],
      [0, y, -4],
    ],
    true,
  );
  const south = arm(
    [
      [4, y, 0],
      [4, y, 10],
      [-4, y, 10],
      [-4, y, 0],
    ],
    true,
  );
  const arms = [0, 1, 2].map((r) => ({ r, end: 0 }));
  embankments([east, west, south], [{ arms }], new Map(), 64);
  const walls = [east, west, south].flatMap((road) => road.sections[0].open);
  const wall = (x, z) =>
    walls.some(([p, q]) => {
      const L = Math.hypot(q[0] - p[0], q[2] - p[2]);
      return Math.hypot(x - p[0], z - p[2]) + Math.hypot(x - q[0], z - q[2]) < L + 0.01;
    });
  for (const x of [-9, -5, 0, 5, 9]) assert.ok(wall(x, -4), `far side at ${x}`);
  for (const x of [-9, 9]) assert.ok(wall(x, 4), `near side at ${x}`);
  for (const z of [5, 9]) assert.ok(wall(4, z) && wall(-4, z), `side street at ${z}`);
  for (const x of [-3, 0, 3]) assert.ok(!wall(x, 4) && !wall(x, 0), `open for cars at ${x}`);
  for (const z of [-3, 0, 3]) assert.ok(!wall(0, z), `open for cars at ${z}`);
});

test('no junction of a city lies low beside an underpass while its ramp could be shorter', () => {
  try {
    for (const city of CITIES) {
      const pack = openPack(path.join('public', 'towns', city.id, `v${city.version || 1}`));
      setCityGraph(pack.graph, pack.facts);
      Object.assign(MAP, { town: city.id, city: true, cityOnly: true, seed: 7, built: false, route: [] });
      buildPieceMap(7);
      const profiles = roadProfiles(MAP);
      for (const n of MAP.nodeList) {
        if (n.arms.length < 3) continue;
        for (const { e, end } of n.arms) {
          const profile = profiles.get(e);
          const s = end ? e.len : 0;
          const inTunnel = (e.levels || []).some(([a, b, level]) => level < 0 && a - 3 <= s && b + 3 >= s);
          if (!profile || inTunnel || heightAt(profile, s) >= -UNDERPASS.low) continue;
          for (const line of profile.levels) {
            const [, , level, before = usual] = line;
            if (heightAt({ levels: [line] }, s) >= -UNDERPASS.low || shortest(level) >= usual) continue;
            assert.ok(Math.min(before, line[4] ?? usual) <= shortest(level) + 0.01, `${city.id} ${n.id} ${e.street}`);
          }
        }
      }
    }
  } finally {
    Object.assign(MAP, { city: false, cityOnly: false, town: undefined, built: false });
  }
});
