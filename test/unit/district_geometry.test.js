import test from 'node:test';
import assert from 'node:assert/strict';
import { combineBuildings, roadSurvey, fitBuildings } from '../../tools/district_geometry.js';
import { osmPart } from '../../tools/build_districts.js';
import { Poly } from '../../js/core/util.js';
import { footpaths } from '../../js/render/walkers.js';
import { meshPart, lod2Set, WALL_COLOURS, ROOF_COLOURS } from '../../js/render/lod2mesh.js';

function building(id, x, z, depth, h) {
  return osmPart(
    {
      type: 'way',
      id,
      tags: { building: 'yes', ...(h ? { height: String(h) } : {}) },
      nodes: [1, 2, 3, 4, 1],
      geometry: [
        [x, z],
        [x + 10, z],
        [x + 10, z + depth],
        [x, z + depth],
        [x, z],
      ].map(([lat, lon]) => ({ lat, lon })),
    },
    (x, z) => ({ x, z }),
  );
}
const edge = {
  id: 'road',
  poly: new Poly([
    { x: 0, z: 0 },
    { x: 120, z: 0 },
  ]),
  hw: 3,
  sw: 2,
  len: 120,
  trimA: 0,
  trimB: 0,
};
const survey = roadSurvey([edge]);

test('merging retains official roofs and fills gaps without duplicate or partially covered buildings', () => {
  const existing = building(1, 20, 20, 10, 16);
  const a = building(2, 20, 20, 10);
  const b = building(3, 29, 20, 10);
  const c = building(4, 30, 20, 10);
  const { parts, summary } = combineBuildings([a, b, c], [existing]);
  assert.deepEqual(parts, [existing, c]);
  assert.equal(summary.partial, 1);
  assert.equal(summary.matched, 1);
  assert.equal(summary.heightDifferences.estimated.medianMetres, 6.7);
});

test('a passage clears both directions at ground level and keeps the upper storeys and ceiling', () => {
  const source = building(1, 20, -12, 24, 16);
  const result = fitBuildings([source], survey);
  assert.equal(result.report.before, 1);
  assert.equal(result.report.remaining.length, 0);
  assert.equal(result.parts.length, 2);
  assert.deepEqual(result.parts[0].rec[3], source.rec[3]);
  const G = lod2Set();
  for (const g of result.parts) meshPart(G, g.rec, WALL_COLOURS, ROOF_COLOURS);
  assert.ok(G.plain.pos.some((v, i) => i % 3 === 1 && v === 4.8));
  for (const mesh of Object.values(G)) assert.ok(mesh.pos.every(Number.isFinite));
});

test('pavement-only overlap blocks walkers on just the affected side and preserves buildings', () => {
  const source = building(1, 40, 3.8, 12, 16);
  const { report, blocks, parts } = fitBuildings([source], survey);
  assert.equal(report.before, 0);
  assert.equal(report.pavementOnly, 1);
  assert.deepEqual(parts, [source]);
  const paths = footpaths({ ...edge, walkBlocks: blocks.road }, [], 77);
  assert.ok(paths.some((p) => p.offset < 0 && p.s < 45 && p.s + p.length > 45));
  assert.ok(paths.filter((p) => p.offset > 0).every((p) => p.s >= 50 || p.s + p.length <= 40));
});
