import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { CITY, MAP, examRoads } from '../../js/core/map.js';
import { featureOrder, worldKey } from '../../js/core/world-format.js';
import { gridTown } from '../helpers/world.js';

test('a street crossing a seam carries all turns and signals at both ends', () => {
  const graph = gridTown();
  const { world, records, props } = bakeWorld(graph);
  assert.ok(world.keys.length > 4);
  assert.ok(props.signs.length && props.lights.length);
  assert.ok(!world.graph.nodes && !world.graph.edges);
  const edge = MAP.edgeList.find((e) => e.na.x < 512 && e.nb.x > 512 && e.nb.type === 'light');
  for (const n of [edge.na, edge.nb]) {
    const key = worldKey(n.x, n.z);
    const rows = cellText(records, key)
      .split('\n')
      .map((line) => JSON.parse(line));
    assert.equal(rows.at(-1).end, key);
    assert.equal(rows.find((q) => q.id === edge.nb.id).sigOff, edge.nb.sigOff);
    assert.equal(rows.find((q) => q.id === edge.id).pk, edge.pk);
    for (const arm of edge.nb.arms) assert.ok(rows.some((q) => q.id === arm.e.id));
  }
  const texts = world.keys.map((k) => cellText(records, k));
  const again = bakeWorld(graph);
  assert.deepEqual(world, again.world);
  assert.deepEqual(
    texts,
    world.keys.map((k) => cellText(again.records, k)),
  );
});

test('other road heights on the same graph give another revision, so a page never mixes old and new cells', () => {
  const graph = gridTown();
  const { world } = bakeWorld(graph);
  const rising = (top) => (M) => new Map([[M.edgeList[0], { levels: [[20, 60, top]], spans: [], over: [] }]]);
  const revisions = [undefined, rising(1), rising(2)].map((heights) => bakeWorld(graph, { heights }).world.revision);
  assert.equal(revisions[0], world.revision);
  assert.equal(new Set(revisions).size, 3);
});

test('adding or reordering candidates preserves a street’s random rank against its neighbours', () => {
  const streets = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  const order = (list) => featureOrder(7, 'works', list);
  assert.deepEqual(
    order(streets),
    order([...streets, { id: 'x' }].reverse()).filter((e) => e.id !== 'x'),
  );
});

test('the connected exam planner can choose public roads beyond the legacy town radius', () => {
  const start = { x: 0, z: 0 };
  const road = { kind: 'land', len: 90, poly: { at: () => ({ x: CITY.examReach * 2, z: 0 }) } };
  const edgeList = [
    road,
    { ...road, private: true },
    { ...road, cut: true },
    { ...road, kind: 'ramp' },
    { ...road, kind: 'motorway' },
  ];
  const allowed = (info) => Array.from(examRoads({ info, edgeList }, start, false));
  assert.deepEqual(allowed({}), [0, 0, 0, 0, 0]);
  assert.deepEqual(allowed({ worldBake: true, testArea: CITY.examReach * 1.5 }), [0, 0, 0, 0, 0]);
  assert.deepEqual(allowed({ worldBake: true, testArea: CITY.examReach * 3 }), [1, 0, 0, 0, 0]);
  assert.deepEqual(allowed({ worldBake: true }), [1, 0, 0, 0, 0]);
});
