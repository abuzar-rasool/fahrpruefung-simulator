import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWNS } from '../../js/data/towns.js';
import { Net, clusterClose, tidy } from '../../tools/build_towns.js';
import { cityAttrs, clipPoint, laneEnds, regionGraph } from '../../tools/build_city.js';
import { cityEdges, readCity } from '../helpers/fidelity.js';

const city = readCity();

test('the whole-city graph uses the same map frame as the Offenbach test-centre town', () => {
  const box = TOWNS.find((t) => t.id === 'offenbach');
  assert.deepEqual(city.geo.slice(0, 2), box.geo.slice(0, 2));
  for (const k of [2, 3]) assert.ok(Math.abs(city.geo[k] - box.geo[k]) < 0.05, `shift ${city.geo[k]} vs ${box.geo[k]}`);
  assert.equal(city.attribution, '© OpenStreetMap contributors, ODbL');
});

test('the whole-city graph has the street tuples the real-town layout reads', () => {
  assert.ok(city.nodes.length > 2000, `${city.nodes.length} junctions`);
  assert.ok(city.edges.length > 2500, `${city.edges.length} streets`);
  for (const [x, z, f] of city.nodes) assert.ok(Number.isFinite(x) && Number.isFinite(z) && f >= 0 && f < 8);
  for (const e of city.edges) {
    assert.equal(e.length, 7);
    const [a, b, kind, , limit, name, shape] = e;
    assert.ok(city.nodes[a] && city.nodes[b], 'both ends exist');
    assert.match(kind, /^(zone|town|main|land|ramp|motorway)$/);
    assert.ok(limit >= 0 && limit <= 130);
    assert.equal(typeof city.names[name], 'string');
    assert.equal(shape.length % 2, 0);
  }
});

test('the whole city keeps the test-centre yard and its start bay', () => {
  const box = TOWNS.find((t) => t.id === 'offenbach');
  assert.deepEqual(city.start, box.start);
  assert.deepEqual(city.gate, box.gate);
  assert.equal(city.edges.filter((e) => e[3] & 32).length, 1);
});

test('both A 3 carriageways between AS 52 and AS 53 are one-way Autobahn streets', () => {
  const a3 = cityEdges(city).filter((e) => e.kind === 'motorway' && e.p.some((p) => p.x > 0 && p.x < 4000));
  assert.ok(a3.length >= 2);
  assert.ok(a3.every((e) => e.oneway));
  const east = a3.filter((e) => e.p.at(-1).x > e.p[0].x);
  const west = a3.filter((e) => e.p.at(-1).x < e.p[0].x);
  assert.ok(east.length && west.length, 'one carriageway each way');
  assert.deepEqual(Object.keys(city.exits).sort(), ['52', '53', '54']);
});

test('the A 3 goes on to AS 54 Hanau and its B 45 turning loop, so a missed AS 53 has a real way back', () => {
  const [x54, z54] = city.exits['54'];
  const near = (e, r) => e.p.some((p) => Math.hypot(p.x - x54, p.z - z54) < r);
  const a3 = cityEdges(city).filter((e) => e.kind === 'motorway' && near(e, 800));
  assert.ok(a3.some((e) => e.p.at(-1).x > e.p[0].x) && a3.some((e) => e.p.at(-1).x < e.p[0].x), 'both ways');
  const ramps = cityEdges(city).filter((e) => e.kind === 'ramp' && near(e, 700));
  assert.ok(ramps.length >= 6, `${ramps.length} ramps at AS 54`);
  const b45 = cityEdges(city).filter((e) => e.kind === 'land' && near(e, 700));
  assert.ok(b45.length >= 10, `${b45.length} pieces of the B 45 and its links`);
});

test('a Kraftfahrstraße without a town speed limit is a country road: 100 on its links, no limit where the sign says so', () => {
  assert.deepEqual(
    [
      cityAttrs({ highway: 'trunk_link', motorroad: 'yes' }).kind,
      cityAttrs({ highway: 'trunk_link', motorroad: 'yes' }).limit,
    ],
    ['land', 100],
  );
  assert.equal(cityAttrs({ highway: 'trunk', motorroad: 'yes', maxspeed: 'none' }).kind, 'land');
  assert.equal(cityAttrs({ highway: 'trunk', motorroad: 'yes', maxspeed: 'none' }).limit, 0);
  assert.equal(cityAttrs({ highway: 'trunk_link', motorroad: 'yes', maxspeed: '50' }).kind, 'main');
  assert.equal(cityAttrs({ highway: 'trunk_link', maxspeed: '50' }).kind, 'main');
});

test('ramps and bridges keep their lanes, destinations and levels', () => {
  const ramps = city.ways.filter((w) => w.c === 'motorway_link');
  assert.ok(ramps.length > 20);
  assert.ok(ramps.some((w) => w.dest));
  assert.ok(city.ways.some((w) => w.bridge && w.layer > 0));
  assert.ok(city.ways.filter((w) => w.c === 'motorway').every((w) => w.ow === 1));
});

test('a roundabout and a motorway are one-way even without an oneway tag', () => {
  assert.equal(cityAttrs({ highway: 'residential', junction: 'roundabout' }).ow, 1);
  assert.equal(cityAttrs({ highway: 'motorway' }).ow, 1);
  assert.equal(cityAttrs({ highway: 'motorway_link', oneway: 'no' }).ow, 0);
  assert.equal(cityAttrs({ highway: 'motorway', maxspeed: 'none' }).limit, 0);
  assert.equal(cityAttrs({ highway: 'secondary', maxspeed: 'DE:rural' }).kind, 'land');
  assert.equal(cityAttrs({ highway: 'residential', access: 'private' }).acc, 'no');
});

test('a street cut by the city edge ends exactly on the edge', () => {
  const inside = (x) => x < 100;
  const p = clipPoint(inside, { x: 0, z: 0 }, { x: 300, z: 0 }, 'c0');
  assert.ok(Math.abs(p.x - 100) < 1e-6 && p.edge);
});

test('a one-way street that leaves the map is kept, not pruned, when the map edge is a way out', () => {
  const ow = { kind: 'zone', limit: 30, vb: false, name: 'A', ow: 1, nl: [1, 0] };
  const tw = { ...ow, name: 'B', ow: 0, nl: [1, 1] };
  const pt = (id, x, z) => ({ id, x, z, sig: false });
  const ways = [
    { nodes: [pt('b', 0, 0), pt('c', 200, 0)], attr: ow },
    { nodes: [pt('d', 0, -200), pt('b', 0, 0), pt('e', 0, 200)], attr: tw },
  ];
  const run = (portals) => {
    const g = regionGraph(ways, (x, z) => x < 150 && z > -150);
    const nodes = new Map([...g.nodes.values()].map((n) => [n.id, { id: n.id, x: n.x, z: n.z, edge: !!n.edge }]));
    const segs = g.segs.map((s) => ({ a: s.a.id, b: s.b.id, pts: [s.a, s.b], ...s.attr }));
    const net = new Net(nodes, segs, [], { portals });
    clusterClose(net, 18);
    tidy(net);
    return net.edges.filter((e) => e.name === 'A').length;
  };
  assert.equal(run(false), 0);
  assert.ok(run(true) > 0);
});

test('the test-centre gate joins the real Rowentastraße, with no dead copy of the street', () => {
  const rowenta = city.edges.filter((e) => city.names[e[5]] === 'Rowentastraße');
  assert.ok(rowenta.length >= 2);
  assert.ok(
    rowenta.every((e) => !(e[3] & 8)),
    'no dead-end copy',
  );
  const lot = city.edges.find((e) => e[3] & 32);
  const gate = lot[1];
  assert.equal(rowenta.filter((e) => e[0] === gate || e[1] === gate).length, 2, 'the street is split at the gate');
});

test('a branch that turns off keeps its own line when another street goes straight on', () => {
  const at = (x, z) => ({ x, z });
  const nodes = new Map(
    [
      ['j', at(0, 0)],
      ['s', at(0, 60)],
      ['n', at(0, -25)],
      ['w', at(-40, -30)],
    ].map(([id, p]) => [id, { id, ...p }]),
  );
  const street = { kind: 'town', limit: 50, name: 'Ring' };
  const branch = [at(0, 0), at(-10, -8), at(-40, -30)];
  const edges = [
    { ...street, a: 's', b: 'j', ow: 0, nl: [1, 1], pts: [at(0, 60), at(0, 0)] },
    { ...street, a: 'j', b: 'n', ow: 1, nl: [1, 0], pts: [at(0, 0), at(0, -25)] },
    { ...street, a: 'j', b: 'w', ow: 1, nl: [1, 0], pts: branch },
  ];
  const net = new Net(nodes, edges, []);
  laneEnds(net);
  assert.deepEqual(net.edges.find((e) => e.b === 'w').pts, branch);
});

const streetNet = (streets, opts) => {
  const nodes = new Map();
  const edges = streets.map(({ from, to, pts, limit = 50, ow = 0 }) => {
    const line = pts.map(([x, z]) => ({ x, z }));
    nodes.set(from, { id: from, ...line[0] }).set(to, { id: to, ...line.at(-1) });
    return { kind: 'town', limit, name: 'Ring', a: from, b: to, ow, nl: ow ? [1, 0] : [1, 1], pts: line };
  });
  return new Net(nodes, edges, [], opts);
};

test('a turning place at the end of a street is no loop, a ring of houses is one', () => {
  const loopOf = (side) =>
    streetNet(
      [
        {
          from: 's',
          to: 'j',
          pts: [
            [0, 90],
            [0, 0],
          ],
        },
        {
          from: 'j',
          to: 'j',
          pts: [
            [0, 0],
            [-40, 0],
            [-40, -side],
            [0, -side],
            [0, 0],
          ],
        },
      ],
      { loops: 40 },
    );
  for (const [side, loops] of [
    [1, 0],
    [30, 1],
  ]) {
    const net = loopOf(side);
    net.merge([]);
    assert.equal(net.edges.filter((e) => e.a === e.b).length, loops, `${side} m deep`);
  }
});

test('a speck of street with another speed limit takes the limit of the street around it', () => {
  const limitsWith = (length) => {
    const net = streetNet(
      [
        {
          from: 'a',
          to: 'b',
          limit: 70,
          pts: [
            [0, 0],
            [200, 0],
          ],
        },
        {
          from: 'b',
          to: 'c',
          limit: 30,
          pts: [
            [200, 0],
            [200 + length, 0],
          ],
        },
      ],
      { strictLimits: true },
    );
    net.joinPasses();
    return net.edges.map((e) => e.limit);
  };
  assert.deepEqual(limitsWith(5), [70]);
  assert.deepEqual(limitsWith(40), [70, 30]);
});
