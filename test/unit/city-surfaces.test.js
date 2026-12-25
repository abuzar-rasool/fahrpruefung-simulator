import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { readCity } from '../../tools/build_city.js';
import { describeSurfaces } from '../../tools/city_check.js';
import { packDir } from '../../tools/city_sources.js';
import { edgeLights, edgeSurfaces, speedBumps, surfaceName } from '../../tools/city_surfaces.js';
import { wantedNode } from '../../tools/osm_pbf.js';

const line = (...xs) => xs.map((x) => ({ id: 'o' + x, x, z: 0 }));

test('a surface gets its name from the map only when the map says it', () => {
  assert.equal(surfaceName({ surface: 'asphalt', smoothness: 'good' }), 'asphalt');
  assert.equal(surfaceName({ surface: 'asphalt', smoothness: 'bad' }), 'poor');
  assert.equal(surfaceName({ smoothness: 'very_bad' }), 'poor');
  assert.equal(surfaceName({ surface: 'paving_stones' }), 'paving');
  assert.equal(surfaceName({ surface: 'sett', smoothness: 'bad' }), 'cobbles');
  assert.equal(surfaceName({ surface: 'unhewn_cobblestone' }), 'cobbles');
  for (const tags of [{}, { surface: 'paved' }, { surface: 'constructor' }, { smoothness: 'good' }])
    assert.equal(surfaceName(tags), undefined);
});

test('a street takes the surface of more than half of its length, and none when most of it is asphalt or unknown', () => {
  const ways = [
    { id: 1, nodes: line(0, 70), tags: { surface: 'sett' } },
    { id: 2, nodes: line(70, 100), tags: { surface: 'asphalt' } },
    { id: 3, nodes: line(100, 200), tags: {} },
  ];
  const edges = [
    { ways: [1, 2], pts: line(100, 0) },
    { ways: [2, 3], pts: line(70, 200) },
    { ways: [2], pts: line(70, 100) },
    { pts: line(0, 100) },
  ];
  assert.deepEqual(edgeSurfaces(ways, edges), { cobbles: [0] });
});

test('a street knows if it is lit only when the map says it for more than half of its length', () => {
  const ways = [
    { id: 1, nodes: line(0, 70), tags: { lit: 'yes' } },
    { id: 2, nodes: line(70, 100), tags: { lit: 'no' } },
    { id: 3, nodes: line(100, 200), tags: { lit: 'unknown' } },
  ];
  const edges = [
    { ways: [1, 2], pts: line(0, 100) },
    { ways: [2], pts: line(70, 100) },
    { ways: [2, 3], pts: line(70, 200) },
    { ways: [3], pts: line(100, 200) },
  ];
  assert.deepEqual(edgeLights(ways, edges), { yes: [0], no: [1] });
});

test('speed bumps come from points on the road and from short raised stretches, each once', () => {
  assert.ok(wantedNode({ traffic_calming: 'cushion' }));
  const node = (id, lon, tags) => ({ type: 'node', id, lat: 0, lon, ...(tags ? { tags } : {}) });
  const way = (id, nodes, tags) => ({ type: 'way', id, nodes, tags: { highway: 'residential', ...tags } });
  const read = readCity(
    {
      elements: [
        node(1, 0),
        node(2, 40, { traffic_calming: 'hump' }),
        node(3, 100, { traffic_calming: 'island' }),
        node(4, 110, { highway: 'crossing', traffic_calming: 'table' }),
        node(5, 116),
        node(6, 300),
        node(7, 50, { traffic_calming: 'bump' }),
        way(1, [1, 2, 3]),
        way(2, [3, 4, 5], { traffic_calming: 'table' }),
        way(3, [5, 6], { traffic_calming: 'hump' }),
      ],
    },
    (lat, lon) => ({ x: lon, z: lat }),
  );
  const edges = [
    { ways: [1, 2], pts: line(0, 116) },
    { ways: [3], pts: line(116, 300) },
  ];
  assert.deepEqual(speedBumps(read.ways, edges), [
    [0, 'hump', 40, 0],
    [0, 'table', 108, 0],
  ]);
});

test('streets carry their surface and their bumps, and a map without them stays as it was', () => {
  const old = JSON.parse(fs.readFileSync(path.join(packDir('frankfurt-kalbach'), 'graph.json'), 'utf8'));
  delete old.surfaces;
  delete old.bumps;
  const build = (g) => {
    setCityGraph(g);
    Object.assign(MAP, { town: g.id, city: true, cityOnly: true, built: false, builtKey: null, route: [] });
    buildPieceMap(7);
    return new Map(MAP.edgeList.map((e) => [e.id, { len: e.len, res: e.res, e }]));
  };
  const strip = (edges) => [...edges].map(([id, { len, res }]) => [id, len, res]);
  const plain = build(old);
  assert.ok([...plain.values()].every(({ e }) => e.surface === undefined && e.bumps === undefined));
  assert.match(describeSurfaces(MAP), /^road surface: asphalt or no data [\d.]+ km; 0 speed bumps/);
  const i = old.edges.findIndex((e) => e[6].length > 4);
  const [x, z] = old.edges[i][6].slice(2, 4);
  const marked = build({ ...old, surfaces: { cobbles: [i] }, bumps: [[i, 'table', x, z]] });
  const { e } = marked.get('q' + i);
  assert.equal(e.surface, 'cobbles');
  assert.equal(e.bumps[0].kind, 'table');
  const at = e.poly.at(e.bumps[0].s);
  assert.ok(Math.hypot(at.x - x, at.z - z) < 3);
  assert.deepEqual(strip(marked), strip(plain));
  assert.match(describeSurfaces(MAP), /cobbles [\d.]+ km; 1 speed bumps and raised crossings \(1 table\)/);
});
