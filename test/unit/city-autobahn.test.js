import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { realAutobahn } from '../../js/core/autobahn.js';
import { CITY, MAP, firstLight, setCityGraph } from '../../js/core/map.js';
import { joinRampMouths } from '../../tools/city_ramps.js';
import { drivableChoices } from '../../tools/build_districts.js';
import { putCar } from '../helpers/district.js';
import { AUTOBAHN_SEEDS, sameCity, useCity } from '../helpers/fingerprint.js';
import { EX, reroute } from '../../js/sim/examiner.js';

const close = () => Object.assign(MAP, { city: false, cityOnly: false, town: undefined, built: false });
after(close);

function mouths({ second = 1, side = 1, apart = 12 } = {}) {
  const at = { w: [-60, 0], a: [0, 0], b: [apart, 0], e: [80, 0], r1: [0, -50], r2: [apart, -50 * side] };
  const nodes = new Map(Object.entries(at).map(([id, [x, z]]) => [id, { id, x, z }]));
  const edge = (a, b, kind, ow) => ({ a, b, kind, ow, pts: [a, b].map((id) => ({ ...nodes.get(id) })) });
  const edges = [
    edge('w', 'a', 'land', 0),
    edge('a', 'b', 'land', 0),
    edge('b', 'e', 'land', 0),
    edge('a', 'r1', 'ramp', 1),
    edge('r2', 'b', 'ramp', second),
  ];
  const merged = [];
  return {
    nodes,
    edges,
    merged,
    merge: (pairs) => merged.push(...pairs),
    incidence() {
      const map = new Map([...nodes.keys()].map((id) => [id, []]));
      for (const e of edges) for (const id of [e.a, e.b]) map.get(id).push(e);
      return map;
    },
  };
}

test('the way onto the Autobahn and the way off beside it are one junction', () => {
  const net = mouths();
  assert.equal(joinRampMouths(net), 1);
  assert.deepEqual(net.merged, [['a', 'b']]);
});

test('two ways onto the Autobahn, ramps on both sides and ramps far apart stay two junctions', () => {
  for (const other of [{ second: -1 }, { side: -1 }, { apart: 40 }]) assert.equal(joinRampMouths(mouths(other)), 0);
});

test('a road that ends at the Autobahn is open to the driver, but other cars do not use it', () => {
  sameCity(1);
  const closed = MAP.edgeList.filter((e) => e.cut && [e.na, e.nb].some((n) => n.arms.some((a) => a.e.kind === 'ramp')));
  assert.deepEqual(
    closed.map((e) => e.id),
    [],
  );
  assert.ok(MAP.edgeList.some((e) => e.noAI && !e.cut && !e.dead && e.street === 'Taunusring'));
});

test('the first traffic light of a test is one that leads into the town, not only onto the Autobahn', () => {
  const nodes = {};
  const edges = [];
  const node = (id, x, z, type = 'prio') => (nodes[id] = { id, x, z, type });
  const road = (a, b, kind = 'main', oneway = false) => edges.push({ id: a + b, a, b, kind, oneway, shape: [] });
  node('start', 0, 0);
  node('fork', 100, 0);
  node('nearLight', 200, 0, 'light');
  node('ramp', 200, -100);
  node('townLight', 100, 400, 'light');
  road('start', 'fork');
  road('fork', 'nearLight');
  road('nearLight', 'ramp', 'ramp', true);
  road('fork', 'townLight');
  let last = 'townLight';
  for (let k = 0; k < CITY.leadsOn + 1; k++) {
    node('town' + k, 100, 500 + k * 100);
    road(last, 'town' + k);
    last = 'town' + k;
  }
  const inc = (id) => edges.filter((e) => e.a === id || e.b === id);
  Object.assign(MAP, { nodes, built: false });
  const found = firstLight(MAP, inc, edges[0], nodes.start);
  assert.equal(found.node, 'townLight');
  assert.deepEqual(Object.keys(found.out), ['ahead']);
});

test('the exits of the test can be driven from the higher number to the lower one', () => {
  useCity(1);
  const graph = CITY.graphs.offenbach;
  const [a, b] = [graph.exits[52], graph.exits[53]];
  const east = realAutobahn(MAP, { ...graph, exits: { 52: [...a, 0], 53: [...b, 1] } });
  const west = realAutobahn(MAP, { ...graph, exits: { 52: [...a, 1], 53: [...b, 0] } });
  assert.ok(MAP.nodes[east.abEntry].x < MAP.nodes[east.abExit].x);
  assert.ok(MAP.nodes[west.abEntry].x > MAP.nodes[west.abExit].x);
  close();
});

test('only exits that a test can reach and leave again are tried', () => {
  useCity(1);
  const [graph, facts] = [CITY.graphs.offenbach, CITY.facts.offenbach];
  const { exits, ...bare } = graph;
  const nowhere = { 52: exits[53], 53: [exits[53][0] + 1, exits[53][1]] };
  try {
    const choices = [
      { ref: 'A 3', exits: ['52', '53'], at: nowhere },
      { ref: 'A 3', exits: ['52', '53'], at: exits },
    ];
    const found = drivableChoices(bare, choices, ({ at }) => ({ 52: at[52], 53: at[53] }));
    assert.deepEqual(
      found.map(({ points }) => points[52]),
      [exits[52]],
    );
  } finally {
    setCityGraph(graph, facts);
    close();
  }
});

test('a new way is found on streets when the motorway exit is not loaded yet', () => {
  sameCity(AUTOBAHN_SEEDS[0], 'exam');
  const { abEntry, abEntryRamp, exitRamp } = MAP.role;
  assert.ok(abEntry && MAP.edges[exitRamp]);
  const ramp = MAP.edges[abEntryRamp];
  const exit = MAP.edges[exitRamp];
  putCar(ramp, 0, 60, 10, 'exam');
  const plan = [{ node: exit.nb.id, out: 'not on this way' }];
  try {
    delete MAP.edges[exitRamp];
    EX.plan = plan;
    assert.doesNotThrow(() => reroute(ramp, 0, null));
  } finally {
    MAP.edges[exitRamp] = exit;
  }
});
