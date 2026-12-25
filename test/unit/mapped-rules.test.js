import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CITIES } from '../../js/data/cities.js';
import { MAP, buildPieceMap, setCityGraph } from '../../js/core/map.js';
import { areaFile } from '../../js/core/facts.js';
import { levelAt } from '../../js/core/levels.js';
import { trapOptions } from '../../js/sim/signtrap.js';
import {
  buildCityNet,
  cityAttrs,
  cityLimit,
  cityOut,
  closeTurns,
  cutsNothing,
  projector,
  readCity,
} from '../../tools/build_city.js';
import { Net } from '../../tools/build_towns.js';
import { close } from '../helpers/city-edge.js';
import { useCity } from '../helpers/fingerprint.js';
import { giveWaySigns } from '../../tools/city_signs.js';
import { turnRules } from '../../tools/city_turns.js';

const pack = (id, file) =>
  JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../public/towns', id, 'v1', file), 'utf8'));
const graphs = new Map(CITIES.map(({ id }) => [id, pack(id, 'graph.json')]));

function open(id, seed = 1) {
  setCityGraph(graphs.get(id));
  Object.assign(MAP, { town: id, city: true, cityOnly: true, built: false });
  return buildPieceMap(seed);
}
const streets = (M, name) => M.edgeList.filter((e) => e.street === name);

for (const { id } of CITIES)
  test(`${id}: every mapped zebra of the street facts is a crossing of the published map`, () => {
    const { crossings, areas } = pack(id, 'facts.json');
    const all = [
      crossings.rows,
      ...(areas?.files || []).map(([i, j]) => pack(id, areaFile({ i, j })).crossings),
    ].flat();
    const at = Object.fromEntries(crossings.fields.map((name, i) => [name, i]));
    const { x = 0, z = 1, kind = 4 } = at;
    const zebras = all.filter((r) => crossings.kinds[r[kind]] === 'zebra');
    const drawn = graphs.get(id).streetPoints.filter((p) => p[0] === 'crossing');
    const missing = zebras.filter((r) => !drawn.some((p) => Math.hypot(p[1] - r[x], p[2] - r[z]) < 12));
    assert.ok(zebras.length > 0);
    assert.deepEqual(missing, []);
  });

for (const { id } of CITIES)
  test(`${id}: every mapped turn ban closes its turn, and nobody can enter a lane without an open way on`, () => {
    const M = open(id);
    const { bans } = graphs.get(id);
    assert.ok(bans.length > 5, `${bans.length} bans`);
    let left = 0;
    for (const [n, from, to] of bans) {
      const turns = M.nodes['Q' + n].connMap['q' + from] || [];
      if (turns.some((c) => c.out.id === 'q' + to && !c.closed)) left++;
    }
    assert.ok(left <= 3, `${left} mapped turn bans are open`);
    for (const n of M.nodeList)
      for (const { e } of n.arms) {
        const turns = n.connMap[e.id] || [];
        if (turns.some((c) => !c.closed) || !turns.length) continue;
        assert.equal(e.noThrough, e.nb === n ? 0 : 1, `${n.id} has no way on from ${e.id}`);
      }
    for (const ban of M.turnBans) {
      const turns = M.nodes[ban.node].connMap[ban.inEdge];
      assert.ok(turns.some((c) => c.closed && c.turn === ban.side));
      assert.ok(!turns.some((c) => !c.closed && c.turn === ban.side), `${ban.id} stands against an open turn`);
    }
  });

test('a turn ban at AS 54 never takes the way back to the A 3 westbound', () => {
  const M = useCity(1, 'full');
  const { detour, back } = M.ab.list;
  const queue = [[M.edges[detour.roles.exitRamp], 0, 0]];
  const seen = new Set();
  let steps = null;
  while (queue.length && steps == null) {
    const [e, idx, n] = queue.shift();
    if (e.id === back.roles.abEntryRamp) steps = n;
    const node = idx === 0 ? e.nb : e.na;
    for (const c of node.connMap[e.id] || []) {
      if (c.closed || seen.has(c.out.id + c.outIdx)) continue;
      seen.add(c.out.id + c.outIdx);
      queue.push([c.out, c.outIdx, n + 1]);
    }
  }
  close();
  assert.ok(steps && steps < 20, `${steps} streets`);
});

test('Innenstadt: left from Gartenstraße into Schweizer Straße and from Berliner Straße into Hasengasse is signed as forbidden', () => {
  const M = open('frankfurt');
  for (const [from, to] of [
    ['Gartenstraße', 'Schweizer Straße'],
    ['Berliner Straße', 'Hasengasse'],
  ]) {
    const ban = M.turnBans.find((b) => M.edges[b.inEdge].street === from && M.edges[b.edge].street === to);
    assert.equal(ban?.side, 'left', `${from} into ${to}`);
    assert.equal(ban.sign, 'mustSR');
  }
});

const P = projector(50.1, 8.68);
const street = (id, nodes, tags = {}) => ({
  type: 'way',
  id,
  nodes,
  tags: { highway: 'secondary', maxspeed: '50', name: 'Weg ' + id, ...tags },
});
const spot = (id, x, z, tags) => ({ type: 'node', id, ...P.back(x, z), tags });
const rule = (restriction, from, via, to, more = {}) => ({
  type: 'relation',
  id: 900,
  tags: { type: 'restriction', restriction, ...more },
  members: [
    { type: 'way', ref: from, role: 'from' },
    { type: 'node', ref: via, role: 'via' },
    { type: 'way', ref: to, role: 'to' },
  ],
});
const RING_ROAD = [
  spot(1, 0, 0),
  spot(2, -200, 0),
  spot(3, 200, 0),
  spot(4, 0, 200),
  spot(5, 0, -200),
  street(10, [2, 1]),
  street(11, [1, 3]),
  street(12, [1, 4]),
  street(13, [5, 1]),
  street(14, [2, 5, 3, 4, 2], { highway: 'tertiary' }),
];
function cityOf(elements) {
  const data = { elements };
  const read = readCity(data, P.to);
  const start = P.back(-100, 0);
  const town = { lat: 50.1, lon: 8.68, start, id: 'x', shift: { dx: 0, dz: 0 }, exit: null };
  const region = { inside: () => true, outer: [], exits: {} };
  return { read, town, region, ...buildCityNet(read, region.inside, town, data) };
}
const named = ({ from, to }) => [from.name, to.name];

test('an OSM turn restriction becomes a closed turn of the junction it stands at', () => {
  const plain = cityOf(RING_ROAD);
  assert.deepEqual(plain.bans, []);
  const no = cityOf([...RING_ROAD, rule('no_left_turn', 10, 1, 13)]);
  assert.deepEqual(no.bans.map(named), [['Weg 10', 'Weg 13']]);
  const only = cityOf([...RING_ROAD, rule('only_straight_on', 10, 1, 11)]);
  assert.deepEqual(only.bans.map(named).sort(), [
    ['Weg 10', 'Weg 12'],
    ['Weg 10', 'Weg 13'],
  ]);
});

const lanesOf = (lanes) => {
  const tags = { oneway: 'yes', lanes: String(lanes.split('|').length), 'turn:lanes': lanes };
  const { read, region, net, site, lone, bans, town } = cityOf(
    RING_ROAD.map((el) => (el.id === 10 ? street(10, [2, 1], tags) : el)),
  );
  const out = cityOut(town, read, region, net, site, lone, bans);
  const i = out.edges.findIndex((e) => out.names[e[5]] === 'Weg 10');
  const painted = out.markings.find((row) => row[0] === i);
  return [out.turns.find((row) => row[0] === i)?.[1], painted?.[5], out.lefts.some((row) => row[0] === i)];
};

test('a lane without a known arrow is not painted and may be used for each way its place allows', () => {
  assert.deepEqual(lanesOf('|through|right'), ['LS|S|R', '-|S|R', false]);
  assert.deepEqual(lanesOf('left|none|'), ['L|S|SR', 'L|-|-', true]);
  assert.deepEqual(lanesOf('through|through|right'), ['S|S|R', 'S|S|R', false]);
  assert.equal(lanesOf('none|none')[0], undefined);
});

test('a turn restriction over a short street inside a junction closes the turn', () => {
  const light = { highway: 'traffic_signals' };
  const oneWay = (id, nodes, name) => street(id, nodes, { name, oneway: 'yes' });
  const crossing = [
    spot(1, -6, 6, light),
    spot(2, 6, 6, light),
    spot(3, 6, -6, light),
    spot(4, -6, -6, light),
    spot(5, -200, 6),
    spot(6, 200, 6),
    spot(7, 200, -6),
    spot(8, -200, -6),
    spot(9, -6, -200),
    spot(10, 6, -200),
    spot(11, -6, 200),
    spot(12, 6, 200),
    oneWay(20, [5, 1], 'Allee Ost'),
    oneWay(21, [1, 2], 'Allee Ost'),
    oneWay(22, [2, 6], 'Allee Ost'),
    oneWay(23, [7, 3], 'Allee West'),
    oneWay(24, [3, 4], 'Allee West'),
    oneWay(25, [4, 8], 'Allee West'),
    oneWay(26, [9, 4], 'Damm Süd'),
    oneWay(27, [4, 1], 'Damm Süd'),
    oneWay(28, [1, 11], 'Damm Süd'),
    oneWay(29, [12, 2], 'Damm Nord'),
    oneWay(30, [2, 3], 'Damm Nord'),
    oneWay(31, [3, 10], 'Damm Nord'),
    street(32, [8, 9, 10, 7, 6, 12, 11, 5, 8], { highway: 'tertiary' }),
  ];
  const over = (more) => {
    const relation = rule('no_left_turn', 20, 21, 30, more);
    relation.members[1].type = 'way';
    return relation;
  };
  assert.deepEqual(cityOf(crossing).bans, []);
  const closed = cityOf([...crossing, over()]).bans.map(named);
  assert.ok(closed.some(([from, to]) => from === 'Allee Ost' && to === 'Damm Nord'));
  assert.ok(closed.every(([from]) => from === 'Allee Ost'));
  assert.ok(!closed.some(([, to]) => to === 'Damm Süd'));
  assert.deepEqual(cityOf([...crossing, over({ except: 'motorcar' })]).bans, []);
});

test('a turn that only residents may use is closed', () => {
  const residents = { 'restriction:conditional': 'none @ destination' };
  assert.equal(turnRules([rule('no_left_turn', 10, 1, 13, residents)]).length, 1);
  assert.deepEqual(
    turnRules([rule('no_left_turn', 10, 1, 13, { 'restriction:conditional': 'none @ (22:00-06:00)' })]),
    [],
  );
});

test('two one-way streets on one line become one street with both directions, a real pair stays apart', () => {
  const pair = (off) => [
    ...RING_ROAD.filter((el) => el.id !== 11),
    spot(20, 100, off),
    street(11, [1, 3], { name: 'Allee', oneway: 'yes', lanes: '2' }),
    street(21, [3, 20, 1], { name: 'Allee', oneway: 'yes', lanes: '1' }),
  ];
  const allee = (off) => cityOf(pair(off)).net.edges.filter((e) => e.name === 'Allee');
  const [one, ...more] = allee(0.4);
  assert.equal(more.length, 0);
  assert.equal(one.ow, 0);
  assert.deepEqual(one.pts[0].x < one.pts.at(-1).x ? one.nl : one.nl.toReversed(), [2, 1]);
  assert.deepEqual([...one.ways].sort(), [11, 21]);
  const apart = allee(9);
  assert.ok(apart.length > 1 && apart.every((e) => e.ow));
});

test('turn rules for other hours or other vehicles close nothing', () => {
  const ignored = [
    rule('no_left_turn', 10, 1, 13, { except: 'psv;motorcar' }),
    rule('no_left_turn', 10, 1, 13, { hour_on: '07:00', hour_off: '09:00' }),
    rule('no_u_turn', 10, 1, 10),
  ];
  assert.deepEqual(turnRules(ignored), []);
  assert.equal(turnRules([rule('no_left_turn', 10, 1, 13, { except: 'psv' })]).length, 1);
});

test('a turn rule that would cut a street off the map is left open', () => {
  const branch = [spot(7, 60, 200), spot(8, 60, 300), spot(9, -60, 300), spot(10, -60, 200)];
  const loop = [
    ...RING_ROAD.map((el) => (el.id === 14 ? { ...el, nodes: [2, 5, 3] } : el)),
    ...branch,
    street(15, [4, 7, 8, 9, 10, 4], { highway: 'tertiary' }),
  ];
  const both = [rule('no_left_turn', 10, 1, 12), { ...rule('no_right_turn', 11, 1, 12), id: 901 }];
  const third = { ...rule('no_straight_on', 13, 1, 12), id: 902 };
  assert.equal(cityOf([...loop, ...both]).bans.length, 2);
  const { net, bans } = cityOf([...loop, ...both, third]);
  assert.equal(bans.length, 2);
  assert.ok(net.edges.some((e) => e.name === 'Weg 12'));
});

test('closing many turns at once leaves the same turns open as closing them one after the other', () => {
  for (const id of ['frankfurt', 'offenbach']) {
    const M = open(id);
    const edges = M.edgeList.map((e) => ({ id: e.id, a: e.a, b: e.b, kind: e.kind, lot: e.lot, ow: e.oneway ? 1 : 0 }));
    const at = new Map(edges.map((e) => [e.id, e]));
    const net = new Net(new Map(M.nodeList.map((n) => [n.id, { id: n.id, x: n.x, z: n.z }])), edges);
    const real = M.turnBans.slice(0, 60).map((b) => [{ node: b.node, from: at.get(b.inEdge), to: at.get(b.edge) }]);
    const sealed = M.nodeList
      .filter((n) => n.arms.length === 3)
      .slice(0, 40)
      .flatMap((n) => {
        const [to, ...others] = n.arms.map(({ e }) => at.get(e.id));
        return others.map((from) => [{ node: n.id, from, to }]);
      });
    const approaches = [...real, ...sealed];
    const fits = cutsNothing(net);
    let kept = [];
    for (const list of approaches) if (fits(kept.concat(list))) kept = kept.concat(list);
    const all = closeTurns(approaches, fits);
    assert.deepEqual(all.kept, kept, id);
    assert.equal(all.cutting, approaches.length - kept.length);
    assert.ok(all.cutting > 0 && kept.length > 20, `${id}: ${kept.length} closed, ${all.cutting} left open`);
  }
});

test('Innenstadt: only the Theatertunnel lies below, Weißfrauenstraße above it stays at street level', () => {
  const M = open('frankfurt');
  const above = streets(M, 'Weißfrauenstraße');
  assert.ok(above.length > 3);
  for (const e of above) for (let s = 0; s <= e.poly.len; s += 4) assert.equal(levelAt(e, s), 0, e.id);
  const tunnel = M.edgeList.filter((e) => (e.levels || []).some(([a, b, level]) => level === -2 && b - a > 300));
  assert.equal(tunnel.length, 1);
});

test('the mapped town limit wins over the motorroad rule, a mapped rural limit is 100 and a zone stays 30', () => {
  const urban = { highway: 'primary', motorroad: 'yes', 'maxspeed:type': 'DE:urban' };
  assert.equal(cityLimit(urban, 'main'), 50);
  assert.deepEqual([cityAttrs(urban).kind, cityAttrs(urban).limit], ['main', 50]);
  assert.equal(cityLimit({ highway: 'residential', 'source:maxspeed': 'DE:urban' }, 'zone'), 50);
  assert.equal(cityLimit({ highway: 'tertiary', 'maxspeed:type': 'DE:rural' }, 'town'), 100);
  assert.equal(cityLimit({ highway: 'residential', 'maxspeed:type': 'DE:zone30' }, 'zone'), 30);
  assert.equal(cityLimit({ highway: 'primary', maxspeed: '40', 'maxspeed:type': 'DE:urban' }, 'main'), 40);
  const slow = (maxspeed) => cityLimit({ highway: 'residential', maxspeed }, 'zone');
  assert.deepEqual(['5', '6', '7', '10', '15', '20', '25'].map(slow), [5, 5, 7, 10, 10, 20, 20]);
});

test('a limit without a German sign becomes the nearest limit with one, the lower of two', () => {
  const limit = (tags) => cityLimit({ highway: 'service', ...tags }, 'zone');
  const wanted = { 25: 20, 26: 30, 33: 30, 45: 40, 75: 70, 200: 130, 120: 120 };
  for (const [maxspeed, sign] of Object.entries(wanted)) assert.equal(limit({ maxspeed }), sign, maxspeed);
  assert.equal(limit({ 'maxspeed:forward': '25', 'maxspeed:backward': '50' }), 20);
});

test('Innenstadt has no street at 100 and the Theatertunnel allows 50', () => {
  const M = open('frankfurt');
  assert.deepEqual(
    M.edgeList.filter((e) => e.limit > 70).map((e) => e.street),
    [],
  );
  const tunnel = M.edgeList.find((e) => (e.levels || []).some(([, , level]) => level === -2));
  assert.equal(tunnel.limit, 50);
});

test('a two-way street that leads nowhere one way stays two-way and only its lane to nowhere is closed', () => {
  const M = open('frankfurt');
  for (const name of ['Barckhausstraße', 'Niddastraße']) {
    const half = streets(M, name).filter((e) => e.noThrough != null);
    assert.ok(half.length, name);
    for (const e of half) {
      assert.equal(!!e.oneway, false, name);
      const into = (e.noThrough === 0 ? e.na : e.nb).conns.filter((c) => c.out === e);
      assert.ok(into.every((c) => c.closed));
    }
  }
});

for (const { id } of CITIES)
  test(`${id}: a mapped stop or give-way sign is the rule of its junction, and no stop sign is invented`, () => {
    const { msigns } = graphs.get(id);
    const stops = [1, 2, 3].map((seed) => {
      const M = open(id, seed);
      return M.nodeList.flatMap((n) => n.stop.map((e) => n.id + e)).sort();
    });
    assert.deepEqual(stops[1], stops[0]);
    assert.deepEqual(stops[2], stops[0]);
    const M = open(id);
    const mapped = msigns.list.filter((r) => r[7]);
    assert.ok(mapped.length >= 3, `${mapped.length} mapped signs`);
    for (const [type, , , , , node, arm] of mapped) {
      const n = M.nodes['Q' + node];
      if (n.type === 'light') continue;
      const edge = 'q' + arm;
      assert.equal(n.type, 'prio', n.id);
      assert.ok(!n.prio.includes(edge), `${n.id} gives priority to ${edge}`);
      if (msigns.types[type] === 'stop') assert.ok(n.stop.includes(edge), `${n.id} has no stop line for ${edge}`);
    }
  });

test('a stop sign without a direction tag faces the nearer junction', () => {
  const elements = [...RING_ROAD, spot(6, -12, 0, { highway: 'stop' })].map((el) =>
    el.id === 10 ? { ...el, nodes: [2, 6, 1] } : el,
  );
  const [sign, ...others] = readCity({ elements }, P.to).giveWay;
  assert.equal(others.length, 0);
  assert.match(sign.object_value, /--stop--/);
  assert.ok(sign.heading.x > 0.9);
  assert.equal(giveWaySigns([], [], new Map()).length, 0);
});

test('a mapped roundabout is a ring with priority over every street that joins it', () => {
  for (const { id } of CITIES) {
    const M = open(id);
    const ring = M.edgeList.filter((e) => e.ring);
    assert.ok(ring.length >= 4, `${id} ${ring.length}`);
    assert.ok(ring.every((e) => e.oneway));
    for (const n of M.nodeList) {
      const arms = n.arms.filter((a) => a.e.ring);
      if (arms.length !== 2 || n.arms.length < 3 || n.type === 'light') continue;
      assert.equal(n.type, 'prio', n.id);
      assert.deepEqual([...n.prio].sort(), arms.map((a) => a.e.id).sort());
    }
  }
});

test('the examiner sets a sign trap only where a sign forbids the turn', () => {
  let traps = 0;
  for (const { id } of CITIES) {
    const M = open(id);
    for (const n of M.nodeList)
      for (const c of n.conns) {
        if (c.bike || c.closed) continue;
        for (const trap of trapOptions(n, c.in, c.out.id)) {
          if (trap.kind !== 'turnban') continue;
          const shut = n.connMap[c.in.id].find((q) => q.out.id === trap.edge);
          assert.ok(shut.closure.sign);
          assert.notEqual(trap.side, 'straight');
          traps++;
        }
      }
  }
  assert.ok(traps > 50, `${traps} traps`);
});
