import test from 'node:test';
import assert from 'node:assert/strict';
import { osmPart } from '../../tools/build_districts.js';
import { combineBuildings } from '../../tools/district_geometry.js';
import { lod2Set, meshPart, WALL_COLOURS, ROOF_COLOURS } from '../../js/render/lod2mesh.js';
import {
  facadeFlags,
  groupFlags,
  facadeGroup,
  facadeLevels,
  facadeColour,
  ON_ROAD,
  encodeBuildingTile,
  decodeBuildingTile,
} from '../../js/core/tiles.js';

function part(tags, x = 0) {
  return osmPart(
    {
      type: 'way',
      id: 10,
      tags: { building: 'apartments', ...tags },
      nodes: [1, 2, 3, 4, 1],
      geometry: [
        [x, 0],
        [x + 10, 0],
        [x + 10, 10],
        [x, 10],
        [x, 0],
      ].map(([lat, lon]) => ({ lat, lon })),
    },
    (x, z) => ({ x, z }),
  );
}
const render = (p) => meshPart(lod2Set(), p.rec, WALL_COLOURS, ROOF_COLOURS, null, p.facade);

test('building flags retain observed storeys and facade colours across a tile round trip', () => {
  const p = part({ height: '12' });
  for (const colour of [null, 0, 0xdeadbe, 0xffffff]) {
    const flag = facadeFlags(6, colour) + ON_ROAD;
    const { flags } = decodeBuildingTile(encodeBuildingTile(0, 0, [p.rec], [flag]));
    assert.equal(flags[0] & ON_ROAD, ON_ROAD);
    assert.equal(facadeLevels(flags[0]), 6);
    assert.equal(facadeColour(flags[0]), colour);
  }
  assert.equal(facadeLevels(ON_ROAD), 0);
  assert.equal(facadeColour(ON_ROAD), null);
});

test('mapped rows drive windows and sills without replacing the official roof or footprint', () => {
  const measured = part({ height: '12.3' });
  const mapped = part({ 'building:levels': '3', 'building:colour': '#efb697' });
  const [combined] = combineBuildings([mapped], [measured]).parts;
  assert.equal(combined.rec, measured.rec);
  assert.equal(render(measured).fronts[0].floors, 4);
  const front = render(combined);
  assert.equal(front.wc, 0xefb697);
  assert.equal(front.fronts.length, 4);
  assert.ok(front.fronts.every((f) => f.floors === 3 && f.fh === 4));
});

test('ambiguous and partial matches, incompatible floor heights and invalid tags use defaults', () => {
  const measured = part({ height: '12.3' });
  const mapped = part({ 'building:levels': '3', 'building:colour': 'white' });
  const partial = part({ 'building:levels': '3' }, 2.5);
  assert.equal(combineBuildings([mapped, mapped], [measured]).parts[0], measured);
  assert.equal(combineBuildings([partial], [measured]).parts[0], measured);
  const unsuitable = part({ 'building:levels': '9', 'building:colour': 'notacolour' });
  assert.equal(render(combineBuildings([unsuitable], [measured]).parts[0]).fronts[0].floors, 4);
  assert.equal(facadeColour(unsuitable.facade), null);
  assert.equal(facadeColour(mapped.facade), 0xffffff);
  assert.equal(facadeLevels(part({ 'building:levels': '5;4' }).facade), 0);
});

test('multipart buildings keep the same wall palette across tiles and preserve full tag precision', () => {
  const a = part({ height: '12' });
  const b = part({ height: '12' }, 520);
  for (const colour of [null, 0, 0xffffff]) {
    const value = groupFlags(65536) + facadeFlags(4, colour) + ON_ROAD;
    const { flags } = decodeBuildingTile(encodeBuildingTile(0, 0, [a.rec], [value]));
    assert.equal(facadeGroup(flags[0]), 65536);
    assert.equal(facadeColour(flags[0]), colour);
    assert.equal(facadeLevels(flags[0]), 4);
    assert.equal(flags[0] & ON_ROAD, ON_ROAD);
    assert.equal(render({ ...a, facade: value }).wc, render({ ...b, facade: value }).wc);
  }
});
