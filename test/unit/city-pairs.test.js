import test from 'node:test';
import assert from 'node:assert/strict';
import { drivableExits, lastCorners, withoutJogs } from '../../tools/build_city.js';
import { Net } from '../../tools/build_towns.js';
import { spreadPairs } from '../../tools/city_pairs.js';

function netOf(edges, nodes) {
  return {
    edges,
    nodes: new Map(nodes.map((n) => [n.id, n])),
    incidence() {
      const map = new Map(nodes.map((n) => [n.id, []]));
      for (const e of edges) for (const id of [e.a, e.b]) map.get(id).push(e);
      return map;
    },
  };
}
const node = (id, x, z) => ({ id, x, z });

test('two carriageways that lie on each other move apart, each to its right, and still meet at both ends', () => {
  const east = { a: 'a', b: 'b', ow: 1, name: 'Ring', pts: [node('', 0, 0), node('', 100, 0)] };
  const west1 = { a: 'b', b: 'm', ow: 1, name: 'Ring', pts: [node('', 100, 0), node('', 50, -1)] };
  const west2 = { a: 'a', b: 'm', ow: -1, name: 'Ring', pts: [node('', 0, 0), node('', 50, -1)] };
  const road = (id, x) => ({ a: id, b: id + 'far', ow: 0, name: 'Weg', pts: [node('', x, 0), node('', x, 90)] });
  const ends = [node('afar', 0, 90), node('bfar', 100, 90)];
  const net = netOf(
    [east, west1, west2, road('a', 0), road('b', 100)],
    [node('a', 0, 0), node('b', 100, 0), node('m', 50, -1), ...ends],
  );
  assert.equal(spreadPairs(net), 3);
  const middle = east.pts.find((p) => Math.abs(p.x - 50) < 3);
  const m = net.nodes.get('m');
  assert.ok(middle.z > 1 && m.z < -2, `${middle.z} ${m.z}`);
  assert.ok(middle.z - m.z > 3.5);
  assert.deepEqual(
    [west1.pts.at(-1), west2.pts.at(-1)].map(({ x, z }) => [x, z]),
    [
      [m.x, m.z],
      [m.x, m.z],
    ],
  );
  assert.deepEqual([east.pts[0].z, east.pts.at(-1).z, west2.pts[0].z], [0, 0, 0]);
});

test('carriageways with room between them and streets with another name stay as they are', () => {
  const one = (name, z, turn) => ({
    a: name + z,
    b: name + z + 'e',
    ow: turn,
    name,
    pts: [node('', 0, z), node('', 100, z)],
  });
  const edges = [one('Ring', 0, 1), one('Ring', -5, -1), one('Weg', 0.5, -1)];
  const nodes = edges.flatMap((e) => [node(e.a, 0, 0), node(e.b, 100, 0)]);
  const before = JSON.stringify(edges);
  assert.equal(spreadPairs(netOf(edges, nodes)), 0);
  assert.equal(JSON.stringify(edges), before);
});

test('the corner without a light of its own belongs to the crossing of two divided roads', () => {
  const link = (a, b, long = 11) => ({ a, b, kind: 'main', ow: 1, pts: [node('', 0, 0), node('', long, 0)] });
  const joined = [link('a', 'b'), link('b', 'c')];
  const square = [...joined, link('c', 'd'), link('d', 'a')];
  assert.deepEqual(lastCorners({ edges: square }, joined), square.slice(2));
  assert.deepEqual(lastCorners({ edges: square.slice(0, 3) }, joined), [], 'a side road is no corner');
  assert.deepEqual(lastCorners({ edges: [...joined, link('c', 'd', 30), link('d', 'a')] }, joined), [], 'too far away');
});

test('a small roundabout stays a ring', () => {
  const at = [
    [7, 0],
    [0, 7],
    [-7, 0],
    [0, -7],
  ].map(([x, z], k) => ({ id: 'r' + k, x, z, sig: false, edge: false }));
  const far = at.map((n, k) => ({ id: 'f' + k, x: n.x * 15, z: n.z * 15, sig: false, edge: true }));
  const road = (a, b, more) => ({ a: a.id, b: b.id, kind: 'town', ow: 0, nl: [1, 1], pts: [a, b], ...more });
  const nodes = new Map([...at, ...far].map((n) => [n.id, n]));
  const kept = (ring) => {
    const edges = at.flatMap((n, k) => [road(n, at[(k + 1) % 4], { ow: 1, ring }), road(n, far[k])]);
    const net = new Net(new Map(nodes), edges, undefined, { apart: true, portals: true });
    while (net.contractShort(-5));
    return net.edges.filter((e) => e.ow).length;
  };
  assert.equal(kept(true), 4);
  assert.ok(kept(undefined) < 4);
});

test('a step of two metres in a street becomes one point, a real bend and a hairpin stay', () => {
  const line = (list) => list.map(([x, z]) => ({ x, z }));
  const jog = line([
    [0, 0],
    [10.5, -7.7],
    [11, -8.8],
    [10.1, -9.9],
    [76, -60],
  ]);
  const smooth = withoutJogs(jog);
  assert.equal(smooth.length, 3);
  assert.ok(Math.abs(smooth[1].x - 10.3) < 0.01 && Math.abs(smooth[1].z + 8.8) < 0.01);
  for (const list of [
    [
      [0, 0],
      [20, 0],
      [21, 1],
      [21, 20],
    ],
    [
      [0, 0],
      [20, 0],
      [21, 2],
      [20, 4],
      [0, 4],
    ],
    [
      [0, 0],
      [20, 0],
      [20, 6],
      [40, 6],
    ],
  ])
    assert.deepEqual(withoutJogs(line(list)), line(list));
});

test('an exit on a carriageway that the map cuts off is left out when its other side is on the map', () => {
  const motorway = [
    {
      pts: [
        { x: 0, z: 0 },
        { x: 0, z: 100 },
      ],
    },
  ];
  const here = { ref: '24', name: 'Sennelager', x: 0, z: 100 };
  const cut = { ref: '24', name: 'Sennelager', x: -12, z: 50 };
  const lost = { ref: '25', name: 'Neuhaus', x: 400, z: 0 };
  assert.deepEqual(drivableExits([here, cut, lost], motorway), [here, lost]);
});
