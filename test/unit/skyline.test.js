import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SKYLINE } from '../../js/data/skyline.js';
import { TOWER, lod2Set, meshPart, ROOF_COLOURS, WALL_COLOURS } from '../../js/render/lod2mesh.js';
import { skylineOf, towersOf } from '../../tools/build_skyline.js';
import { skylineHaze, skylineTowers, towerOnRim } from '../../js/render/skyline.js';

const geo = (id) => JSON.parse(fs.readFileSync(`public/towns/${id}/v1/graph.json`, 'utf8')).geo;

test('the Frankfurt towers stand west of the Offenbach exam town and are drawn small and near the rim', () => {
  const towers = skylineTowers(geo('offenbach'));
  assert.equal(towers.length, SKYLINE.length);
  const [lat0, lon0, dx, dz] = geo('offenbach');
  assert.ok(lat0 < 50.2 && lon0 > 8.7);
  for (const tower of towers) {
    const seen = towerOnRim(tower, dx, dz);
    if (!seen) continue;
    assert.ok(seen.x < 0, 'a Frankfurt tower lies to the west');
    assert.ok(Math.hypot(seen.x, seen.z) <= 1251);
    const real = tower.height / seen.distance;
    const drawn = (tower.height * seen.scale) / Math.hypot(seen.x, seen.z);
    assert.ok(Math.abs(real - drawn) < 1e-9, 'the tower keeps its true angle above the horizon');
  }
});

test('a tower near the car is left to the streamed buildings', () => {
  assert.equal(towerOnRim({ x: 300, z: 0 }, 0, 0), null);
  assert.equal(towerOnRim({ x: 40000, z: 0 }, 0, 0), null);
  assert.equal(towerOnRim({ x: 1000, z: 0 }, 0, 0).scale, 1);
});

test('a tower stays readable near and fades with distance without vanishing', () => {
  const haze = [900, 2000, 6000, 15000].map(skylineHaze);
  assert.deepEqual(
    haze,
    haze.toSorted((a, b) => a - b),
  );
  assert.ok(haze[0] < 0.35 && haze.at(-1) < 0.65);
});

function block(height, half) {
  const side = (x0, z0, x1, z1) => [x0, 0, z0, x1, 0, z1, x1, height * 10, z1, x0, height * 10, z0];
  const h = half * 10;
  const walls = [side(-h, h, h, h), side(h, h, h, -h), side(h, -h, -h, -h), side(-h, -h, -h, h)];
  const roof = [-h, height * 10, h, h, height * 10, h, h, height * 10, -h, -h, height * 10, -h];
  return ['w', [0, 0, half, half, 0], walls, [roof]];
}

test('only a high and wide building gets a glass front, an ordinary house keeps its plaster', () => {
  const build = (height, half) => {
    const G = lod2Set();
    meshPart(G, block(height, half), WALL_COLOURS, ROOF_COLOURS, { detail: true });
    return G;
  };
  assert.ok(build(TOWER.height + 30, 14).glass.n > 0);
  assert.equal(build(18, 14).glass.n, 0);
  assert.equal(build(TOWER.height + 30, 5).glass.n, 0);
});

test('a whole city brings its own towers and leaves the shared list of the other cities alone', () => {
  const place = [52.5174, 13.3951, 0, 0];
  const parts = [block(120, 14), block(100, 14), block(30, 14), block(120, 3)];
  const skyline = skylineOf(towersOf(parts, place));
  assert.deepEqual(skyline, [[52.5174, 13.3951, 120, 14, 14, 0, 0]]);
  const [tower, ...rest] = skylineTowers(place, skyline);
  assert.equal(rest.length, 0);
  assert.ok(Math.hypot(tower.x, tower.z) < 1);
  assert.equal(skylineTowers(place).length, SKYLINE.length);
});
