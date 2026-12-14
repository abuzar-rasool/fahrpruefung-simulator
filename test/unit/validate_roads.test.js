import test from 'node:test';
import assert from 'node:assert/strict';
import { projector } from '../../tools/build_city.js';
import { validateRoads } from '../../tools/validate_roads.js';

const graph = {
  id: 'sample',
  geo: [50, 8, 2, -1],
  outline: [[-50, -50, 50, -50, 50, 50, -50, 50, -50, -50]],
  nodes: [
    [-50, 0, 0],
    [50, 0, 0],
  ],
  edges: [[0, 1, 'town', 0, 50, 0, []]],
  names: ['Sample'],
};
const proj = projector(...graph.geo);
function way(id, z, highway = 'residential') {
  return {
    type: 'way',
    id,
    tags: { highway, name: 'Sample' },
    nodes: [2 * id, 2 * id + 1],
    geometry: [-65, 65].map((x) => proj.back(x - 2, z + 1)),
  };
}

test('the validation clips roads crossing both district boundaries and ignores footpaths', () => {
  const page = { elements: [way(1, 4), way(2, 0, 'footway')] };
  const { graphToOsm: a, osmToGraph: b } = validateRoads(graph, [page, page]);
  for (const result of [a, b]) {
    assert.equal(result.lengthM, 100);
    assert.equal(result.p95M, 4);
    assert.equal(result.within3Percent, 0);
    assert.equal(result.over3m, 100);
    assert.equal(result.over5m, 0);
  }
  assert.equal(a.review[0].nearest, 1);
  assert.equal(b.review[0].nearest, 0);
});

test('the reverse audit detects a missing parallel road even outside nearby grid cells', () => {
  const { graphToOsm, osmToGraph } = validateRoads(graph, [{ elements: [way(1, 0), way(2, -45)] }]);
  assert.equal(graphToOsm.maxM, 0);
  assert.equal(osmToGraph.p95M, 45);
  assert.equal(osmToGraph.within3Percent, 50);
  assert.equal(osmToGraph.review[0].id, 2);
  assert.throws(() => validateRoads(graph, [{ elements: [way(3, 60)] }]), /road segments/);
});
