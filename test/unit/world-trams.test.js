import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, cityFacts } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { keepsTramsMoving, tramways, zonesOn } from '../../js/core/tramways.js';
import { hyp, mulberry32, setRng } from '../../js/core/util.js';
import { decodeCell, prepareView, runSlice } from '../../js/core/world-cells.js';
import { roadsForSquare } from '../../js/render/world-squares.js';
import { startSimDrive, driveStep } from '../../js/sim/drive.js';
import { JAM } from '../../js/sim/jam.js';
import { P } from '../../js/sim/player.js';
import { STREET } from '../../js/sim/street-events.js';
import { TR } from '../../js/sim/traffic.js';
import { TRAMS } from '../../js/sim/trams.js';
import { streamDrive } from '../../js/sim/world-drive.js';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown } from '../helpers/world.js';

const finish = (job) => runSlice(job, () => true).value;
const EAST = 24 * 150 - 210;
function tramTown() {
  const graph = gridTown(24, 3);
  const track = (z, way) => {
    const line = Array.from({ length: 24 }, (_, i) => [i * 150 - 60, z]);
    return (way > 0 ? line : line.reverse()).flat();
  };
  graph.tram = [track(271.6, 1), track(268.4, -1), [1200, 271.6, 1225, 271.6, 1240, 262, 1240, 60]];
  graph.tramPoints = [
    ['cross', 1240, 125],
    ['street', 800, 271],
  ];
  return graph;
}
const stop = { name: 'Weg', x: 800, z: 271, tram: true };
const facts = () => ({ sources: ['test'], hazards: [], stops: [{ ...stop }], traffic: new Map() });
function pack() {
  const { world, records } = bakeWorld(tramTown(), { facts: facts() });
  return { world, files: new Map(world.keys.map((k) => [k, cellText(records, k)])) };
}
const viewOf = (world, files, keys, last = null) =>
  finish(
    prepareView(
      world,
      last,
      new Map(keys.map((k) => [k, last?.world.cells.get(k) || finish(decodeCell(k, files.get(k)))])),
    ),
  )();

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a} instead of ${b}`);
const describe = (m) => [
  m.conn?.id,
  m.e?.id,
  m.idx ?? null,
  m.rule,
  m.node?.id,
  m.ways.size,
  m.signals.map((c) => c.id),
];
const idsOf = (lines) => lines.map((line) => line.id);

test('trams from cells meet the same lanes, turns, lights, stops and crosses as on the whole map', () => {
  const { world, files } = pack();
  const whole = tramways(MAP, cityFacts());
  const crosses = whole.lines.flatMap((line) => zonesOn(MAP, whole, line).flatMap((z) => z.meets)).map((m) => m.rule);
  assert.ok(crosses.includes('cross') && crosses.includes('turn'), [...new Set(crosses)].join());
  assert.ok(whole.lines.some((line) => line.stops.some((q) => q.inStreet)));
  const full = whole.lines.map((line) => ({
    ...line,
    zones: line.zones.map((z) => ({ ...z, meets: [...z.meets] })),
    street: line.stops.map((q) => q.e?.id),
  }));
  const parked = [
    [800, 273.5],
    [1000, 273.5],
    [1000, 285],
  ];
  const kept = parked.map(([x, z]) => keepsTramsMoving(whole, x, z));
  assert.ok(kept.includes(true) && kept.includes(false));

  Object.assign(MAP, viewOf(world, files, world.keys));
  const net = tramways(MAP, cityFacts());
  assert.equal(world.trams, true);
  assert.deepEqual(idsOf(net.lines), idsOf(full));
  net.lines.forEach((line, i) => {
    const q = full[i];
    assert.deepEqual(idsOf(line.next), idsOf(q.next));
    assert.deepEqual(idsOf(line.before), idsOf(q.before));
    near(line.poly.len, q.poly.len, 'length');
    assert.deepEqual(
      line.stops.map((s) => [s.name, s.inStreet, s.e?.id]),
      q.stops.map((s, k) => [s.name, s.inStreet, q.street[k]]),
    );
    const zones = zonesOn(MAP, net, line);
    assert.equal(zones.length, q.zones.length);
    zones.forEach((zone, k) => {
      for (const at of ['s0', 's1', 'hold']) near(zone[at], q.zones[k][at], at);
      assert.deepEqual(zone.meets.map(describe), q.zones[k].meets.map(describe));
      for (const [n, m] of zone.meets.entries()) {
        for (const at of ['p0', 'p1', 's0', 's1']) near(m[at], q.zones[k].meets[n][at], at);
        const way = m.conn ? MAP.nodes[m.node.id].conns.find((c) => c === m.conn).poly : MAP.edges[m.e.id].lane[m.idx];
        assert.equal(zone.byPath.get(way), m);
      }
    });
  });
  assert.equal(net.crosses.length, 2);
  assert.deepEqual(
    parked.map(([x, z]) => keepsTramsMoving(net, x, z)),
    kept,
  );
});

test('a new part of the map keeps the lines that trams run on and links them to the new ones', () => {
  const { world, files } = pack();
  const first = viewOf(world, files, ['0,0', '1,0', '2,0']);
  const second = viewOf(world, files, ['1,0', '2,0', '3,0'], first);
  const shared = second.world.trams.lines.filter((line) => first.world.trams.lines.includes(line));
  assert.ok(shared.length > 2);
  const all = new Set(second.world.trams.lines);
  for (const line of all) for (const other of [...line.next, ...line.before]) assert.ok(all.has(other));
  const alone = viewOf(world, files, ['1,0', '2,0', '3,0']);
  assert.deepEqual(
    second.world.trams.lines.map((line) => [line.id, idsOf(line.next)]),
    alone.world.trams.lines.map((line) => [line.id, idsOf(line.next)]),
  );
});

test('rails lie in every square that a line passes', () => {
  const { world, files } = pack();
  const M = viewOf(world, files, world.keys);
  M.info = world.info;
  for (const [key, rails] of [
    ['3,1', true],
    ['3,-1', false],
  ]) {
    const roads = roadsForSquare(M, key);
    const names = roads.has(key) ? finish(roads.build(key)).map((layer) => layer.name) : [];
    assert.equal(names.includes('steel'), rails, key);
  }
});

test('trams run on while the map loads around the car, also when the network is slow', async () => {
  const { world, files } = pack();
  const run = async (delayed) => {
    const gate = [];
    const drive = streamDrive(world, (key) =>
      delayed ? new Promise((resolve) => gate.push(() => resolve(files.get(key)))) : files.get(key),
    );
    const advance = async () => {
      for (let i = 0; i < 1000 && drive.pending; i++) {
        await Promise.resolve();
        while (gate.length) gate.pop()();
        drive.work(() => true);
        if (drive.error) throw drive.error;
      }
    };
    const start = { x: 200, z: 125, h: 0 };
    drive.jump(start);
    await advance();
    assert.ok(drive.ready(start));
    SIM.cond.dens = '0.6';
    setRng(mulberry32(9));
    STREET.drives = JAM.drives = TRAMS.drives = 0;
    const edge = MAP.edgeList.find((e) => e.na.x === 240 && e.nb.x === 390 && e.na.z === 125);
    startSimDrive('free', true, { edgeId: edge.id, dir: 0, s: 25, roam: true, v: 12 });
    TR.density = 0.6;
    const states = [];
    const views = new Set();
    let known = new Map();
    for (let i = 0; i < 60 * 150 && P.x < EAST - 900; i++) {
      if (!drive.ready(P)) {
        await advance();
        assert.ok(drive.ready(P));
      }
      if (!delayed) await advance();
      views.add(MAP.edgeList);
      Object.assign(P, { v: 12 });
      driveStep(DT, { gas: true }, null);
      const now = new Map(TRAMS.list.map((t) => [t, t.mods[0].x]));
      for (const [t, x] of known) {
        const close = hyp(t.mods[0].x - P.x, t.mods[0].z - P.z) < 200;
        if (close) assert.ok(now.has(t), `tram ${t.id} vanished at ${x.toFixed(0)}`);
        if (now.has(t)) assert.ok(Math.abs(now.get(t) - x) < 1, `tram ${t.id} jumped`);
      }
      known = now;
      if (i % 60 === 0) states.push(TRAMS.list.map((t) => [t.id, t.u, t.v]));
    }
    return { states, views: views.size, trams: TRAMS.nextId };
  };
  TRAMS.nextId = 0;
  const quick = await run(false);
  assert.ok(quick.views > 5, `${quick.views} parts of the map`);
  assert.ok(quick.states.flat().length > 100);
  TRAMS.nextId = 0;
  assert.deepEqual(await run(true), quick);
});

test('a map without tracks has no trams in its cells', () => {
  const { world, records } = bakeWorld(gridTown());
  assert.equal(world.trams, undefined);
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  assert.deepEqual(viewOf(world, files, world.keys).world.trams.lines, []);
});
