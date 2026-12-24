import test from 'node:test';
import assert from 'node:assert/strict';
import { districtRegion, mergeData, osmPart, takeOver } from '../../tools/build_districts.js';

test('district bounds use metres and ids stay in the local preview directory', () => {
  const area = { lat: 50.1, lon: 8.75, id: 'offenbach-zentrum', radius: 500 };
  const region = districtRegion(area);
  assert.ok(region.inside(-500, 500));
  assert.ok(!region.inside(501, 0));
  assert.throws(() => districtRegion({ ...area, id: '../unsafe' }));
  assert.throws(() => districtRegion({ ...area, radius: Infinity }));
});

test('overlapping districts deduplicate ways and preserve tagged nodes', () => {
  const way = {
    type: 'way',
    id: 1,
    nodes: [1, 2],
    geometry: [
      { lat: 50, lon: 8 },
      { lat: 50.1, lon: 8 },
    ],
  };
  const node = { type: 'node', id: 1, lat: 50, lon: 8, tags: { shop: 'florist' } };
  const data = mergeData([{ elements: [way] }, { elements: [way, node] }]);
  assert.equal(data.elements.length, 3);
  assert.equal(data.elements.find((e) => e.type === 'node' && e.id === 1).tags.shop, 'florist');
  assert.throws(() => mergeData([{ elements: [{ ...way, geometry: [] }] }]), /Incomplete/);
  assert.throws(() => mergeData([{ remark: 'timeout', elements: [] }]), /timeout/);
});

test('OSM extrusion prioritises surveyed height and reports estimates', () => {
  const tags = { building: 'yes', height: '12 m', 'building:levels': 3 };
  const way = {
    type: 'way',
    id: 7,
    tags,
    nodes: [1, 2, 3, 4, 1],
    geometry: [
      [0, 0],
      [10, 0],
      [10, 7],
      [0, 7],
      [0, 0],
    ].map(([lat, lon]) => ({ lat, lon })),
  };
  const to = (x, z) => ({ x, z });
  const part = osmPart(way, to);
  assert.equal(part.heightSource, 'height');
  assert.equal(part.foot.length, 4);
  delete tags.height;
  assert.equal(osmPart(way, to).heightSource, 'levels');
  delete tags['building:levels'];
  assert.equal(osmPart(way, to).heightSource, 'estimated');
  way.nodes.pop();
  assert.equal(osmPart(way, to), null);
});

test('overlapping extracts produce the same sorted features in either arrival order', () => {
  const a = { type: 'node', id: 10, lat: 50.11, lon: 8.7 };
  const b = { type: 'node', id: 4, lat: 50.12, lon: 8.7 };
  const pages = [{ elements: [a, b] }, { elements: [{ ...a, tags: { shop: 'shoes' } }, b] }];
  const data = mergeData(pages);
  assert.deepEqual(mergeData(pages.reverse()), data);
  assert.equal(data.elements[0].id, 4);
  assert.equal(data.elements[1].tags.shop, 'shoes');
});
test('a coordinate pair has a stable district id without a manually written manifest', async () => {
  const { fromCenter } = await import('../../tools/build_districts.js');
  const a = fromCenter('50.1046,8.7645');
  assert.equal(a.id, fromCenter('50.10460, 8.7645', { radius: '700' }).id);
  assert.notEqual(a.id, fromCenter('50.1046,8.7645', { radius: '800' }).id);
  assert.throws(() => fromCenter('50.1,'));
  assert.throws(() => fromCenter('50.1,8.75', { id: '../oops' }));
});

test('a graph made again keeps what the buildings gave it, names what is new, and never fits other streets', () => {
  const streets = { id: 'x', geo: [50, 8], nodes: [[0, 0, 0]], edges: [[0, 0]], lights: [[1, 2]] };
  const old = { ...streets, attribution: 'OSM and LoD2', walkBlocks: [3], skyline: [4] };
  const { graph, added, changed } = takeOver(old, {
    ...streets,
    attribution: 'OSM',
    lights: [],
    signalCrossings: [[5, 6]],
  });
  assert.deepEqual([added, changed], [['signalCrossings'], ['lights']]);
  assert.deepEqual(graph, { ...old, lights: [], signalCrossings: [[5, 6]] });
  assert.throws(() => takeOver(old, { ...streets, nodes: [[1, 0, 0]] }), /streets of x changed \(nodes\)/);
});
