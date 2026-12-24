import test from 'node:test';
import assert from 'node:assert/strict';
import { hazardsNear, stopsNear, trafficOf } from '../../js/core/facts.js';
import { gridAt, mapGrids, prepareMapGrids } from '../../js/core/grid.js';
import { MAP, sigState } from '../../js/core/map.js';
import { junctionLines } from '../../js/core/junction-lines.js';
import { cornerFits } from '../../js/core/kerbs.js';
import { waysOn, stepsBack } from '../../js/core/open-roads.js';
import { roadLines, solidLines } from '../../js/core/road-lines.js';
import { decodeCell, prepareView, retainCells, runSlice } from '../../js/core/world-cells.js';
import { WORLD_VERSION, worldKey } from '../../js/core/world-format.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown } from '../helpers/world.js';

const geometry = (e) => [
  e.id,
  e.poly,
  e.hw,
  e.band,
  e.mid,
  e.bb,
  e.vcap,
  e.core,
  e.lane,
  e.lanes,
  e.blane,
  e.lowered,
  e.trimA,
  e.trimB,
  e.pk,
  e.noAI,
  e.cut,
  e.levels,
  e.tl,
  e.closure,
];
const turns = (n) => [
  n.id,
  n.type,
  n.prio,
  n.stop,
  n.cr,
  n.sigOff,
  n.sigCycle,
  cornerFits(n),
  n.arms.map((a) => [a.e.id, a.ang, a.trim, a.appr, a.leads]),
  n.conns.map((c) => [
    c.id,
    c.in.id,
    c.out.id,
    c.turn,
    c.sigTurn,
    c.poly,
    c.appr,
    c.lead,
    c.vmax,
    c.rmin,
    c.closed,
    c.closure,
  ]),
];

test('cell order, overlap and eviction preserve exact lanes, signal phases, signs and live turns', () => {
  const { world, records, props } = bakeWorld(gridTown());
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const slices = (job) => {
    let result = runSlice(job, () => false);
    assert.ok(!result.done);
    while (!result.done) result = runSlice(job, () => false);
    return result.value;
  };
  let view = null;
  function change(keys) {
    const cells = new Map(keys.map((k) => [k, view?.world.cells.get(k) || slices(decodeCell(k, files.get(k)))]));
    const publish = slices(prepareView(world, view, cells));
    const last = view;
    view = publish();
    for (const e of view.edgeList) {
      if (last?.edges[e.id]) assert.equal(e, last.edges[e.id]);
      assert.deepEqual(geometry(e), geometry(MAP.edges[e.id]));
      for (const i of [0, 1]) {
        assert.equal(stepsBack(view, e, i), stepsBack(MAP, MAP.edges[e.id], i));
        if ((i ? e.na : e.nb).rim) continue;
        assert.deepEqual(
          waysOn(view, e, i).map((c) => c.id),
          waysOn(MAP, MAP.edges[e.id], i).map((c) => c.id),
        );
      }
    }
    for (const n of view.nodeList) {
      const full = MAP.nodes[n.id];
      assert.equal(n.type, full.type);
      if (n.rim) {
        assert.equal(n.conns.length, 0);
        continue;
      }
      assert.deepEqual(turns(n), turns(full));
      for (const c of n.conns) {
        assert.equal(c.node, n);
        assert.equal(c.in, view.edges[c.in.id]);
        assert.equal(c.out, view.edges[c.out.id]);
        assert.equal(c.ai, n.armOf[c.in.id]);
        if (n.type === 'light')
          for (let t = 0; t < 55; t += 0.5)
            assert.equal(sigState(n, c.in.id, t, c.turn), sigState(full, c.in.id, t, c.turn));
      }
    }
    const inside = (q) => cells.has(worldKey(q.x, q.z));
    for (const kind of ['signs', 'poles']) assert.deepEqual(view.world.props[kind], props[kind].filter(inside));
    if (cells.size === world.keys.length) {
      assert.equal(view.edgeList.length, MAP.edgeList.length);
      assert.equal(view.nodeList.length, MAP.nodeList.length);
    }
  }
  const a = '0,0';
  const b = '1,0';
  change([a]);
  const signal = view.nodeList.find((n) => n.type === 'light');
  const held = signal.conns[0];
  const before = signal.arms;
  const keep = retainCells(view, [held.in.id]);
  change([...keep]);
  assert.equal(view.edges[held.in.id], held.in);
  change([...keep, b]);
  assert.equal(signal.arms, before);
  change([b]);
  assert.equal(view.nodes[signal.id].conns[0], held);
  change([...world.keys].reverse());
  change([a]);
  change(world.keys);
  change(['-1,-1']);
  change([b, a]);
  change(world.keys.slice(1).concat(world.keys[0]));
});

test('a cell loaded alone has the same road lines as the whole town', () => {
  const graph = gridTown();
  const between = (from, to) => graph.edges.findIndex(([a, b]) => a === from && b === to);
  const [before, after] = [between(21, 22), between(22, 23)];
  graph.lanes = [before, after].map((i) => [i, 2, 2]);
  graph.markings = [[after, 0, 0, 10000, '', '', '', '|', '|']];
  graph.signalCrossings = [[526, 270]];
  const { world, records } = bakeWorld(graph);
  const finish = (job) => runSlice(job, () => true).value;
  const seen = new Set();
  for (const key of world.keys) {
    const cell = finish(decodeCell(key, cellText(records, key)));
    const view = finish(prepareView(world, null, new Map([[key, cell]])))();
    for (const e of view.edgeList) {
      const full = MAP.edges[e.id];
      assert.deepEqual(roadLines(e), roadLines(full), `${key} ${e.id}`);
      assert.deepEqual(solidLines(e), solidLines(full), `${key} ${e.id}`);
      if (e.gaps) seen.add('gap for a way');
      if (e.solids?.some((side) => side?.lane)) seen.add('solid lane line');
    }
    for (const n of view.nodeList) {
      if (n.rim) continue;
      const lines = junctionLines(n);
      assert.deepEqual(lines, junctionLines(MAP.nodes[n.id]), `${key} ${n.id}`);
      if (n.crossings) for (const { kind } of lines) seen.add(kind);
    }
  }
  assert.deepEqual([...seen].sort(), ['crossing', 'gap for a way', 'lane', 'solid lane line']);
});

test('a cell has the same streets and turns as the whole town where a short street ends at the map edge', () => {
  const graph = gridTown();
  const last = graph.nodes.length;
  graph.nodes.push([-66, -21, 0], [1146, 565, 0]);
  graph.edges.push([0, last, 'town', 0, 50, 0, [-63, -19]], [last + 1, 44, 'town', 0, 50, 0, [1143, 562]]);
  const { world, records } = bakeWorld(graph);
  const finish = (job) => runSlice(job, () => true).value;
  const lengthened = new Set();
  for (const key of world.keys) {
    const cell = finish(decodeCell(key, cellText(records, key)));
    const view = finish(prepareView(world, null, new Map([[key, cell]])))();
    for (const e of view.edgeList) {
      assert.deepEqual(geometry(e), geometry(MAP.edges[e.id]), `${key} ${e.id}`);
      if (e.short) lengthened.add(e.id);
    }
    for (const n of view.nodeList) if (!n.rim) assert.deepEqual(turns(n), turns(MAP.nodes[n.id]), `${key} ${n.id}`);
  }
  const added = MAP.edgeList.slice(-2);
  assert.deepEqual([...lengthened].sort(), added.map((e) => e.id).sort());
  for (const e of added) assert.ok(e.len > 10, `${e.id} is ${e.len} m long`);
});

test('a late or truncated download cannot publish half a junction', () => {
  assert.throws(
    () =>
      runSlice(decodeCell('0,0', JSON.stringify({ key: '0,0', version: WORLD_VERSION, revision: 'test' })), () => true),
    /Incomplete/,
  );
  assert.throws(() => runSlice(decodeCell('0,0', '{"key":"1,0"}'), () => true), /Wrong/);
});

test('street counts follow their roads while nearby stops and hazards follow their positions', () => {
  const counts = { level: 2, perDay: 700, counted: true };
  const facts = {
    sources: ['test'],
    hazards: [{ x: 504, z: 70 }],
    stops: [{ x: 530, z: 65 }],
    traffic: new Map([['q0', counts]]),
  };
  const { world, records } = bakeWorld(gridTown(), { facts });
  const read = (k) => runSlice(decodeCell(k, cellText(records, k)), () => true).value;
  const view = (keys) =>
    runSlice(prepareView(world, null, new Map(keys.map((k) => [k, read(k)]))), () => true).value().world.facts;
  const west = view(['0,0']);
  assert.deepEqual(hazardsNear(west, 512, 70), [{ ...facts.hazards[0], dist: 8 }]);
  assert.deepEqual(stopsNear(west, 512, 70), []);
  assert.deepEqual(trafficOf(west, 'q0'), counts);
  const east = view(['1,0']);
  assert.deepEqual(stopsNear(east, 512, 70), [{ ...facts.stops[0], dist: Math.hypot(18, 5) }]);
  assert.deepEqual(hazardsNear(east, 512, 70), []);
  assert.equal(trafficOf(east, 'q0'), null);
});

test('indexing a long diagonal road yields inside the road and covers both ends', () => {
  const edgeList = [
    {
      bb: [-4096, 4096, -4096, 4096],
      hw: 4,
      poly: {
        p: [
          { x: -4096, z: -4096 },
          { x: 4096, z: 4096 },
        ],
      },
    },
  ];
  const job = prepareMapGrids(edgeList);
  let n = 0;
  while (!job.next().done) n++;
  assert.ok(n > 100);
  const { boxes, segs } = mapGrids({ edgeList });
  for (const g of [boxes, segs]) {
    assert.equal(g.items.length, 1);
    for (const x of [-4096, 0, 4096]) assert.deepEqual(gridAt(g, x, x), [0]);
  }
});
