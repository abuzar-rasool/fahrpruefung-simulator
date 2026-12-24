import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP } from '../../js/core/map.js';
import { decodeBuildingTile } from '../../js/core/tiles.js';
import { Poly } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { BRIDGE, heightLine } from '../../js/render/bridges.js';
import { LAMP_TOPS, PROP_FIELDS } from '../../js/render/stream-detail.js';
import { propsLoad } from '../../js/render/props.js';
import { buildingTilesFor, mapRoads, meshTile, roadIndex } from '../../js/render/stream-mesh.js';
import { streetProps } from '../../js/render/streetprops.js';
import { realTown, townDir } from '../helpers/real-town.js';
import '../helpers/models.js';

test('the rule knows the full height of each lamp', () => {
  const models = propsLoad();
  for (const [name, top] of Object.entries(LAMP_TOPS)) {
    models[name].computeBoundingBox();
    const { max } = models[name].boundingBox;
    assert.ok(top >= max.y && top < max.y + 0.5, `${name}: ${top} m in the rule, ${max.y.toFixed(2)} m in the model`);
  }
});

for (const { id } of CITIES)
  test(`${id}: no street lamp comes up through a road above it`, () => {
    realTown(id);
    const { roads, nodes } = mapRoads(MAP);
    const index = roadIndex(roads, nodes);
    const worldLamps = streetProps(MAP, { lampProps: true })
      .poles.filter((p) => p.lamp != null)
      .map((p) => ({ x: p.x, z: p.z, y: p.y, h: p.lamp }));
    const tile = ([a, b]) => {
      const file = path.join(townDir(id), `t_${a}_${b}.bin`);
      return fs.existsSync(file) ? decodeBuildingTile(new Uint8Array(fs.readFileSync(file))) : { parts: [], flags: [] };
    };
    const through = [];
    let lamps = 0;
    for (const [key, keys] of index) {
      const near = [...keys.roads].map((ri) => roads[ri]);
      if (!near.some((r) => r.sections?.length)) continue;
      const lines = near.map((r) => ({ r, poly: new Poly(r.pts), y: heightLine(r) }));
      const [i, j] = key.split(',').map(Number);
      const decoded = buildingTilesFor(i, j).map(tile);
      const { props } = meshTile({ i, j, parts: [], roads, nodes, keys, detail: true, decoded, worldLamps });
      for (const name of Object.keys(LAMP_TOPS))
        for (let k = 0; k < (props[name] || []).length; k += PROP_FIELDS) {
          const [x, z, , foot] = props[name].slice(k, k + PROP_FIELDS);
          lamps++;
          for (const { r, poly, y } of lines) {
            const at = poly.project(x, z);
            const above = y(at.s);
            if (at.dist < r.hw + r.sw && above > foot + 2 && above - BRIDGE.deck < foot + LAMP_TOPS[name])
              through.push(`${name} ${Math.round(x)},${Math.round(z)}`);
          }
        }
    }
    assert.ok(lamps > 50, `${lamps} lamps near bridges`);
    assert.deepEqual(through, []);
  });
