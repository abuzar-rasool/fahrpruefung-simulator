import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeBuildingTile, facadeFlags, groupFlags } from '../../js/core/tiles.js';
import { cityLook, describeLook } from '../../tools/city_look.js';

function pack(t, { frontages, attribution } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowlane-look-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const wall = [[0, 0, 0, 100, 0, 0, 100, 60, 0]];
  const part = (x, z, size = 5) => ['r', [x, z, size, size, 0], wall, []];
  const parts = [part(100, 120), part(110, 120), part(200, 120), part(300, 120), part(320, 120, 2), part(300, 400)];
  const flags = [groupFlags(7) + facadeFlags(3), groupFlags(7), facadeFlags(0, 0xffffff), 0, 0, facadeFlags(2)];
  const ground = { trees: [50, 110, 60, 300], lamps: [70, 105], shops: [100, 115, 0, 100, 400, 0] };
  fs.writeFileSync(path.join(dir, 't_0_0.bin'), encodeBuildingTile(0, 0, parts, flags, ground));
  const write = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  write('graph.json', {
    nodes: [
      [0, 100],
      [500, 100],
      [500, 400],
    ],
    edges: [
      [0, 1, 'town', 1, 50, 0, []],
      [1, 2, 'motorway', 1, 0, 0, []],
    ],
    msigns: { attribution, types: ['stop'], list: [[0], [0]] },
  });
  write('index.json', { buildings: { tiles: [[0, 0]] }, frontages });
  return dir;
}

test('the look counts what stands along town streets, for each km', (t) => {
  const look = cityLook(pack(t));
  assert.equal(look.km, 0.5);
  assert.deepEqual([look.signs, look.trees, look.lamps, look.shops], [4, 2, 2, 2]);
  assert.equal(look.green, null);
});

test('parts of one house count once, sheds and houses away from the street not at all', (t) => {
  const look = cityLook(pack(t, { frontages: { '300,120': { rows: 4 } } }));
  assert.equal(look.houses, 3);
  assert.deepEqual([look.floors, look.colour, look.front], [1 / 3, 1 / 3, 1 / 3]);
});

test('the report says where the signs come from', (t) => {
  assert.match(describeLook(cityLook(pack(t))).join('\n'), /4\.0 signs \(OpenStreetMap only\)/);
  assert.match(
    describeLook(cityLook(pack(t, { attribution: 'M' }))).join('\n'),
    /4\.0 signs \(from street photographs\)/,
  );
});
