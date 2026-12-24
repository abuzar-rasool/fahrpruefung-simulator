import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { decodeBuildingTile, encodeBuildingTile } from '../../js/core/tiles.js';
import { cityRecord, packDir, sourcesOf } from '../../tools/city_sources.js';
import { BRIDGES, bridgesIn, withoutBridges } from '../../tools/remove_bridges.js';

const known = JSON.parse(fs.readFileSync(BRIDGES, 'utf8'));
const tileOnDisk = (dir, [i, j]) => new Uint8Array(fs.readFileSync(path.join(dir, `t_${i}_${j}.bin`)));

for (const { id } of CITIES)
  test(`${id}: no official bridge stands in the city as a house`, (t) => {
    if (!sourcesOf(cityRecord(id)).buildings) return t.skip('no official houses');
    assert.ok(known[id], `Run: node tools/remove_bridges.js ${id}`);
    const { tiles } = JSON.parse(fs.readFileSync(path.join(packDir(id), 'index.json'), 'utf8')).buildings;
    const left = tiles.flatMap((row) => {
      const { parts } = decodeBuildingTile(tileOnDisk(packDir(id), row), { looks: false });
      const isBridge = bridgesIn({ parts }, known[id].boxes);
      return parts.filter((_, k) => isBridge[k]).map(([, [x, z]]) => [x, z]);
    });
    assert.deepEqual(left, []);
  });

test('taking a bridge out of a tile leaves the other houses and the ground as they are', () => {
  const house = (x) => ['r', [x, 20, 5, 4, 0.5], [[0, 0, 0, 10, 0, 0, 10, 30, 0]], [[0, 30, 0, 10, 30, 0, 10, 30, 10]]];
  const parts = [house(10), house(40), house(70)];
  const ground = { trees: [15, 25] };
  const before = encodeBuildingTile(0, 0, parts, [0, 1, 0], ground);
  const after = withoutBridges(before, [[40, 20, 5, 4]]);
  assert.deepEqual([after.parts, after.gone, after.onRoad], [2, 1, 1]);
  assert.deepEqual(after.bytes, encodeBuildingTile(0, 0, [parts[0], parts[2]], [0, 0], ground));
  assert.equal(withoutBridges(before, [[40, 20, 9, 4]]).gone, 0);
});
