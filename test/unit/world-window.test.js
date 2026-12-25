import test from 'node:test';
import assert from 'node:assert/strict';
import { bakeWorld, cellText } from '../../tools/split_world.js';
import { gridTown, twoCentres } from '../helpers/world.js';
import { MAP, START } from '../../js/core/map.js';
import { testFile, testNumber } from '../../js/core/world-format.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { DT, SIM } from '../../js/core/state.js';
import { streamDrive } from '../../js/sim/world-drive.js';
import { startSimDrive, driveStep } from '../../js/sim/drive.js';
import { P } from '../../js/sim/player.js';
import { TR, endNode, mkVeh, navInfo, placeOnLane, setPose, stepVeh, trafficInit } from '../../js/sim/traffic.js';
import { EX } from '../../js/sim/examiner.js';
import { STREET } from '../../js/sim/street-events.js';
import { JAM } from '../../js/sim/jam.js';
import { WINDOW, workTime, worldWindow } from '../../js/core/world-window.js';

const settle = async (drive, p) => {
  for (let i = 0; i < 5000; i++) {
    await Promise.resolve();
    drive.work(() => true);
    if (drive.error) throw drive.error;
    if (drive.ready(p)) return;
  }
  assert.fail('Window never arrived');
};

test('a car drives on towards a junction at the edge of the loaded map', async () => {
  const { world, records } = bakeWorld(gridTown(24, 3));
  const drive = streamDrive(world, (key) => cellText(records, key));
  drive.jump();
  await settle(drive, drive.centre);
  startSimDrive('free', true);
  const towardsEdge = MAP.nodeList
    .flatMap((n) => n.conns)
    .filter((c) => !c.bike && !c.out.noAI && endNode(c.out, c.outIdx).rim);
  assert.ok(towardsEdge.some((c) => endNode(c.out, c.outIdx).type === 'prio'));
  for (const c of towardsEdge) {
    trafficInit(P);
    const v = mkVeh('car');
    const lane = c.appr || c.lead || c.in.lane[c.inIdx];
    placeOnLane(v, c.in, c.inIdx, lane.len - 20);
    Object.assign(v, { next: c, after: null, poly: lane, v: 7 });
    setPose(v);
    TR.veh = [v];
    const from = v.s;
    for (let i = 0; i < 30; i++) {
      navInfo(v);
      stepVeh(v, DT);
    }
    assert.ok(v.s > from, c.id);
  }
});

test('a late network holds the same simulation step and a jump leaves the old drive intact until arrival', async () => {
  const graph = gridTown(24, 3);
  const { world, records } = bakeWorld(graph);
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const run = async (delayed) => {
    const gate = [];
    const requests = [];
    const drive = streamDrive(world, (key) => {
      requests.push(key);
      if (!delayed) return files.get(key);
      return new Promise((resolve) => gate.push(() => resolve(files.get(key))));
    });
    const advance = async () => {
      for (let i = 0; i < 1000; i++) {
        await Promise.resolve();
        while (gate.length) gate.pop()();
        drive.work(() => true);
        if (drive.error) throw drive.error;
        if (!drive.pending) return;
      }
      assert.fail('World did not load');
    };
    drive.jump();
    await advance();
    assert.ok(drive.ready(drive.centre));
    assert.ok(MAP.world.cells.size < world.keys.length);
    assert.equal(MAP.info.testAvailable, false);
    assert.ok(requests.length);
    SIM.cond.dens = '0.6';
    setRng(mulberry32(9));
    STREET.drives = JAM.drives = 0;
    const edge = MAP.edgeList.find((e) => e.na.x === 240 && e.nb.x === 390 && e.na.z === 125);
    startSimDrive('free', true, { edgeId: edge.id, dir: 0, s: 25, roam: true, v: 15 });
    const states = [];
    let late = 0;
    for (let i = 0; i < 1200; i++) {
      if (!drive.ready(P)) {
        late++;
        const before = [P.x, P.z, TR.time, EX.t];
        await advance();
        assert.deepEqual(before, [P.x, P.z, TR.time, EX.t]);
        assert.ok(drive.ready(P));
      }
      if (!delayed) await advance();
      driveStep(DT, { gas: true }, null);
      if (i % 30 === 0)
        states.push([
          P.x,
          P.z,
          P.v,
          P.e?.id,
          EX.t,
          [...MAP.world.cells.keys()],
          TR.veh.map((v) => [v.id, v.x, v.z, v.e.id]),
        ]);
      assert.equal(MAP.edges[P.e.id], P.e);
    }
    assert.ok(P.x > edge.na.x + WINDOW.step);
    assert.equal(late > 0, delayed);
    const previous = MAP.edgeList;
    const far = { x: 3200, z: 100, h: 0 };
    drive.jump(far);
    assert.equal(drive.ready(far), false);
    assert.equal(MAP.edgeList, previous);
    await advance();
    assert.ok(drive.ready(far));
    assert.ok(!MAP.edges[edge.id]);
    return states;
  };
  assert.deepEqual(await run(false), await run(true));
  assert.deepEqual(world.tests, {});
  assert.equal(testNumber(world, graph.id, 1), null);
  assert.equal(world.route, undefined);
  assert.equal(world.exam, undefined);
  assert.equal(world.info.openExam, undefined);
  assert.equal(world.info.routeDrafts, undefined);
  assert.equal(MAP.route.length, 0);
});

test('two tests from each centre load every street and junction on the same cells before starting', async () => {
  const graph = twoCentres();
  const { world, records, tests } = bakeWorld(graph, { testCount: 2 });
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const testsByName = new Map(tests.map((t) => [testFile(t.id, t.number), JSON.stringify(t)]));
  assert.deepEqual(world.tests, { west: 2, east: 2 });
  assert.equal(testNumber(world, 'other', 1), null);
  assert.equal(testNumber({ tests: { west: 1 } }, 'west', 2), 1);
  const free = streamDrive(world, (key) => files.get(key), null, 'other');
  free.jump();
  await settle(free, free.centre);
  assert.equal(MAP.info.testAvailable, false);
  assert.deepEqual(START, world.centres.other.start);
  assert.equal(world.route, undefined);
  assert.equal(world.role, undefined);
  const drive = streamDrive(world, (key) => files.get(key));
  drive.jump();
  await settle(drive, drive.centre);
  assert.equal(MAP.route.length, 0);
  assert.equal(MAP.info.testAvailable, true);
  assert.throws(() => drive.jump(drive.centre, { ...tests[0], revision: 'stale' }), /Unsupported world test/);
  for (const { id, exits } of graph.starts.filter((s) => s.exam)) {
    const routes = new Set();
    let street;
    for (const seed of [1, 1, 2, 4]) {
      const exam = JSON.parse(testsByName.get(testFile(id, testNumber(world, id, seed))));
      drive.jump(exam.centre, exam, seed);
      await settle(drive, exam.centre);
      assert.ok(exam.exam.length && exam.exam.every((key) => MAP.world.cells.has(key)));
      assert.ok(MAP.route.length);
      assert.ok(MAP.route.every((st) => MAP.edges[st.out] && !MAP.nodes[st.node].rim));
      assert.deepEqual(MAP.world.graph.exits, exits);
      assert.deepEqual(START, world.centres[id].start);
      street ??= MAP.edges[START.edge];
      assert.equal(MAP.edges[START.edge], street);
      assert.deepEqual(
        Object.values(MAP.world.closures.traps)
          .map((q) => q.id)
          .sort(),
        exam.traps.map((q) => q.id).sort(),
      );
      startSimDrive('exam', true);
      assert.equal(MAP.seed, seed);
      assert.deepEqual(EX.plan, exam.route);
      const first = EX.plan[0];
      assert.ok(MAP.nodes[first.node].connMap[START.edge].some((c) => !c.bike && !c.closed && c.out.id === first.out));
      routes.add(EX.plan.map((st) => st.out).join());
    }
    assert.equal(routes.size, 2);
    const direct = streamDrive(world, (key) => files.get(key), null, id);
    const exam = tests.find((t) => t.id === id && t.number === 1);
    direct.jump(exam.centre, exam, 1);
    await settle(direct, exam.centre);
    startSimDrive('exam', true);
    assert.equal(EX.plan.map((st) => st.out).join(), [...routes][0]);
  }
  drive.jump();
  await settle(drive, drive.centre);
  assert.deepEqual(MAP.route, []);
  assert.deepEqual(MAP.world.closures.traps, {});
});

test('a late live reference delays eviction and a failed fetch can retry without a partial swap', async () => {
  const { world, records } = bakeWorld(gridTown(24, 2));
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  let held = [];
  let fail = true;
  const drive = worldWindow(
    world,
    (key) => {
      if (fail) throw new Error('test outage');
      return files.get(key);
    },
    { pins: () => held },
  );
  drive.jump();
  for (let i = 0; i < 12; i++) await Promise.resolve();
  assert.match(drive.error.message, /outage/);
  assert.equal(drive.view, null);
  fail = false;
  drive.retry();
  await settle(drive, drive.centre);
  const old = drive.view.edges.q0;
  const before = old.nb.conns[0];
  const there = { x: 3000, z: 30, h: 0 };
  assert.ok(drive.ready(there));
  for (let i = 0; i < 1000 && drive.pending; i++) {
    await Promise.resolve();
    drive.work(() => true);
  }
  assert.ok(!drive.pending);
  held = [old.id];
  const further = { ...there, x: 3100 };
  assert.equal(drive.ready(further), false);
  await settle(drive, further);
  assert.equal(drive.view.edges.q0, old);
  assert.equal(old.nb.conns[0], before);
  held = [];
  assert.ok(drive.ready(further));
  await settle(drive, { ...there, x: 3200 });
  assert.equal(drive.view.edges.q0, undefined);
});

test('free motorway traffic uses through lanes across cells and respects zero density', async () => {
  const graph = gridTown();
  const z = 1500;
  const from = graph.nodes.length;
  const first = 'q' + graph.edges.length;
  for (let i = 0; i < 11; i++) {
    graph.nodes.push([i * 500, z, 0]);
    if (i) graph.edges.push([from + i - 1, from + i, 'motorway', 1, 130, 0, []]);
  }
  const { world, records } = bakeWorld(graph);
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  const drive = streamDrive(world, (k) => files.get(k));
  const start = { x: 400, z, h: 0 };
  drive.jump(start);
  await settle(drive, start);
  const spot = { edgeId: first, dir: 0, s: 400, roam: true, v: 30 };
  setRng(mulberry32(9));
  SIM.cond.dens = '0';
  startSimDrive('free', true, spot);
  assert.equal(TR.veh.length, 0);
  SIM.cond.dens = '0.6';
  startSimDrive('free', true, spot);
  const cars = TR.veh.filter((v) => v.type === 'car');
  assert.ok(cars.length >= 2);
  for (const v of cars) {
    assert.equal(v.e.kind, 'motorway');
    assert.equal(v.next.out.kind, 'motorway');
  }
  for (let i = 0; i < 1200; i++) {
    await settle(drive, P);
    driveStep(DT, { gas: true }, null);
  }
  assert.ok(cars.some((v) => v.lastConn && !v.dead));
});

test('a stale response cannot advance the car beyond the checkpoint and retries bypass the cache', async () => {
  const { world, records } = bakeWorld(gridTown(32, 2));
  const files = new Map(world.keys.map((k) => [k, cellText(records, k)]));
  let stale = false;
  let retried = false;
  const drive = worldWindow(world, (k, signal, retry) => {
    assert.ok(!signal.aborted);
    if (retry) retried = true;
    const text = files.get(k);
    return stale && !retry ? text.replace(world.revision, 'old') : text;
  });
  drive.jump();
  await settle(drive, drive.centre);
  const view = drive.view;
  stale = true;
  const anchor = { x: 1700, z: 100, h: 0 };
  assert.ok(drive.ready(anchor));
  for (let i = 0; i < 100 && !drive.error; i++) {
    await Promise.resolve();
    drive.work(() => true);
  }
  assert.match(drive.error.message, /version/);
  const at = { ...anchor, x: anchor.x + WINDOW.step };
  assert.equal(drive.ready(at), false);
  assert.equal(drive.view, view);
  drive.retry();
  await settle(drive, at);
  assert.ok(retried);
  assert.notEqual(drive.view, view);
});

test('the map gets more time when pictures are slow, and long steps while nobody drives', () => {
  assert.equal(workTime(20, false), 2);
  assert.equal(workTime(1000 / 240, false), 1.5);
  assert.equal(workTime(300, false), 30);
  assert.equal(workTime(60000, false), 40, 'no long stop after the page was hidden');
  assert.equal(workTime(1000 / 60, true), 40);
});
