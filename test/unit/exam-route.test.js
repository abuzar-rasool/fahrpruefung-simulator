import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MAP, START, setCityGraph } from '../../js/core/map.js';
import { EXAM, autobahnSeconds, isCountryRoad, planSeconds, roadSeconds } from '../../js/core/exam-route.js';
import { CW } from '../../js/core/carriageway.js';
import { EX, EXAM_MAX_S, exInit, exStep } from '../../js/sim/examiner.js';
import { clockExit } from '../../js/sim/exam-clock.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { AUTOBAHN_SEEDS, CITY_GRAPH, useCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';
import { carAtStart, town } from '../helpers/game.js';

const inCity = (name, run) =>
  test(name, () => {
    try {
      run();
    } finally {
      closeCity();
    }
  });
const edgeOf = (st) => MAP.edges[st.out];
const tasksOf = (plan) => plan.filter((st) => st.task).map((st) => st.task);

function assertDrivable(from, plan, label) {
  let at = from;
  for (const st of plan) {
    const n = MAP.nodes[st.node];
    if (st.back) assert.equal(st.out, at.id, `${label}: turns round on ${at.id}`);
    else if (!st.ab)
      assert.ok(
        (n.connMap[at.id] || []).some((c) => c.out.id === st.out && !c.bike),
        `${label}: no way from ${at.id} over ${st.node} to ${st.out}`,
      );
    at = edgeOf(st);
  }
}

inCity(
  'every seed gets an exam of 30 minutes at most with a 30 zone, a country road, the emergency stop and a last task',
  () => {
    const routes = new Set();
    const orders = new Set();
    const finishes = new Set();
    for (let seed = 1; seed <= 12; seed++) {
      useCity(seed, seed % 4 ? 'exam' : 'city');
      const label = `seed ${seed}`;
      const { route, info } = MAP;
      assert.equal(info.attempt, 0, `${label}: the first town already has a route`);
      assertDrivable(MAP.edges[START.edge], route, label);
      const planned = planSeconds(MAP, MAP.edges[START.edge], 0, route, autobahnSeconds(CW));
      assert.ok(Math.abs(planned - info.route.min * 60) < 5, `${label}: ${planned} s against ${info.route.min} min`);
      assert.ok(planned <= EXAM.country.latest && planned >= EXAM.shortest, `${label}: ${planned} s`);
      const fast = route.map(edgeOf).filter(isCountryRoad);
      assert.ok(fast.reduce((sum, e) => sum + roadSeconds(e), 0) >= EXAM.fast.enough, `${label}: country road`);
      const zone = route.map(edgeOf).filter((e) => e.kind === 'zone');
      assert.ok(zone.reduce((sum, e) => sum + e.len, 0) >= EXAM.zone, `${label}: 30 zone`);
      const tasks = tasksOf(route);
      assert.ok(tasks.includes('gb') && ['rev', 'last'].includes(tasks.at(-1)), `${label}: ${tasks}`);
      assert.ok(route.at(-1).task, `${label}: ends with its last task`);
      const gb = route.find((st) => st.task === 'gb');
      assert.equal(gb.out, MAP.role.gb);
      if (tasks.at(-1) === 'last') assert.ok(MAP.edges[MAP.role.park].bay.gap && route.at(-1).out === MAP.role.park);
      routes.add(route.map((st) => st.out).join());
      orders.add(
        route
          .filter((st) => st.goal)
          .map((st) => st.kind)
          .join(),
      );
      finishes.add(route.at(-1).out);
    }
    assert.ok(routes.size >= 11, `${routes.size} different ways with 12 seeds`);
    assert.ok(orders.size >= 4, [...orders].join(' | '));
    assert.ok(finishes.size >= 6, `${finishes.size} places to finish`);
  },
);

inCity('every exam has a country road, some the Autobahn too, and two of them rarely share their streets', () => {
  const drives = Array.from({ length: 16 }, (_, k) => {
    useCity(k + 1, 'exam');
    const { route, info } = MAP;
    assert.ok(info.route.tags.includes('landstrasse'));
    const autobahn = route.filter((st) => st.ab).length;
    assert.equal(autobahn, info.route.tags.includes('autobahn') ? 1 : 0);
    return { seed: k + 1, autobahn, streets: new Map(route.map((st) => [st.out, edgeOf(st).len])) };
  });
  const withAutobahn = drives.filter((drive) => drive.autobahn).map(({ seed }) => seed);
  assert.ok(withAutobahn.length >= 3 && withAutobahn.length <= 10, `Autobahn with the seeds ${withAutobahn}`);
  for (const seed of AUTOBAHN_SEEDS) assert.ok(withAutobahn.includes(seed), `seed ${seed} is used by other tests`);
  const total = (streets) => [...streets.values()].reduce((sum, len) => sum + len, 0);
  const shared = [];
  for (const [k, { streets: a }] of drives.entries())
    for (const { streets: b } of drives.slice(k + 1)) {
      const common = [...a].reduce((sum, [id, len]) => sum + (b.has(id) ? len : 0), 0);
      shared.push(common / Math.min(total(a), total(b)));
    }
  shared.sort((a, b) => a - b);
  const median = shared[Math.floor(shared.length / 2)];
  assert.ok(median < 0.5, `half of all pairs share ${Math.round(median * 100)} % or more`);
});

function useOtherCity() {
  const PARKING_LOT = 32;
  const graph = JSON.parse(fs.readFileSync(CITY_GRAPH, 'utf8'));
  Object.assign(graph, { id: 'elsewhere', site: undefined, gate: undefined });
  for (const e of graph.edges) e[3] &= ~PARKING_LOT;
  setCityGraph(graph);
  Object.assign(MAP, { town: graph.id, city: true, cityOnly: true, built: false, route: [] });
}

inCity('a city without a test-centre yard gets exams that start in one of its streets', () => {
  useOtherCity();
  const routes = new Set();
  for (const seed of [1, 2, 3]) {
    town(seed);
    assert.ok(MAP.route.length > 10, `seed ${seed}: ${MAP.route.length} steps`);
    assert.ok(!MAP.edges[START.edge].lot);
    assertDrivable(MAP.edges[START.edge], MAP.route, `seed ${seed}`);
    assert.ok(tasksOf(MAP.route).includes('gb'));
    routes.add(MAP.route.map((st) => st.out).join());
  }
  assert.equal(routes.size, 3);
});

inCity('the city-only drive never plans the Autobahn', () => {
  useCity(AUTOBAHN_SEEDS[0], 'city');
  assert.ok(MAP.route.length && !MAP.route.some((st) => st.ab));
});

function lateDrive(seed, seconds) {
  useCity(seed, 'exam');
  carAtStart();
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  EX.started = true;
  EX.t = seconds;
  EX.clock.driven = seconds;
  let at = MAP.edges[START.edge];
  const kinds = () => EX.plan.filter((st) => st.goal).map((st) => st.kind);
  const cross = () => {
    const st = EX.plan.shift();
    const n = MAP.nodes[st.node];
    const out = edgeOf(st);
    clockExit(n, at, out);
    at = out;
    assertDrivable(at, EX.plan, `${Math.round(seconds)} s late`);
  };
  return { cross, kinds, left: () => planSeconds(MAP, at, 0, EX.plan, 0) };
}

inCity('a driver in good time keeps the whole route', () => {
  const drive = lateDrive(5, 60);
  const before = drive.kinds();
  for (let k = 0; k < 3; k++) drive.cross();
  assert.deepEqual(drive.kinds(), before.slice(-drive.kinds().length));
  assert.ok(before.length - drive.kinds().length <= 1, 'only the goal just passed is gone');
  assert.deepEqual(EX.clock.dropped, []);
});

inCity(
  'a late driver first gets a nearer finish, then loses turning round, then the emergency stop, never the end',
  () => {
    const seed = [12, 13, 15, 16].find((s) => {
      useCity(s, 'exam');
      return tasksOf(MAP.route).includes('turn');
    });
    assert.ok(seed, 'a route with turning round');
    const planned = MAP.info.route.min * 60;
    const drive = lateDrive(seed, EXAM_MAX_S - planned + 60);
    for (let k = 0; k < 2; k++) drive.cross();
    assert.ok(drive.left() < planned - 40, 'a shorter way');
    assert.ok(drive.kinds().includes('gb') && drive.kinds().includes('fast'));
    EX.t = EXAM_MAX_S - 500;
    EX.clock.driven = EX.t;
    for (let k = 0; k < 2; k++) drive.cross();
    assert.ok(EX.clock.dropped.includes('turn'), 'left out: ' + EX.clock.dropped);
    assert.equal(drive.kinds().at(-1), 'last');
    assert.ok(EX.plan.at(-1).task, 'still ends with a task');
  },
);

inCity(
  'when the last task is out of reach the examiner asks for a safe stop, ends at a standstill and names what is missing',
  () => {
    useCity(2, 'exam');
    const e = MAP.edgeList.find(
      (x) => x.kind === 'town' && x.sw && !x.oneway && !x.narrow && !x.bay && x.core.len > 200,
    );
    const q = e.lane[0].at(30);
    playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
    trafficInit(P);
    exInit('exam', P);
    TR.veh.length = 0;
    EX.started = true;
    updatePlayerNav(P);
    P.navEv.length = 0;
    const said = [];
    EX.onSay = (de) => said.push(de);
    EX.t = EXAM_MAX_S - 30;
    exStep(1 / 60, null);
    assert.equal(EX.task?.type, 'halt');
    assert.match(said.at(-1), /^Die Prüfungszeit ist um\. Bitte halten Sie/);
    assert.equal(EX.phase, 'drive', 'no end while the car is moving');
    P.v = 0;
    P.sv = 0;
    for (let k = 0; k < 90 && EX.phase === 'drive'; k++) exStep(1 / 60, null);
    EX.onSay = null;
    assert.equal(EX.phase, 'done');
    const note = EX.faults.find((f) => f.code === 'timeout');
    assert.equal(note.sev, 0);
    assert.match(note.de, /Landstraße/);
    assert.match(note.en, /emergency stop/);
  },
);

inCity(
  'a late driver who already had a country road on a way of their own does not have to take the planned one',
  () => {
    let shorter = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const drive = lateDrive(seed, EXAM_MAX_S - 700);
      assert.ok(drive.kinds().includes('fast'));
      EX.clock.fast = 200;
      drive.cross();
      if (!drive.kinds().includes('fast')) shorter++;
      assert.ok(!EX.clock.dropped.includes('fast'), `seed ${seed}: nothing is missing`);
      assert.equal(drive.kinds().at(-1), 'last');
    }
    assert.ok(shorter > 0, 'no route got shorter without its country road');
  },
);

inCity('when the time runs out on a country road the exam goes on to a safe place instead of ending at speed', () => {
  useCity(2, 'exam');
  const e = MAP.edgeList.find((x) => isCountryRoad(x) && x.core.len > 400);
  const q = e.lane[0].at(60);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 20);
  trafficInit(P);
  exInit('exam', P);
  TR.veh.length = 0;
  EX.started = true;
  updatePlayerNav(P);
  P.navEv.length = 0;
  for (const late of [1, 60, 110]) {
    EX.t = EXAM_MAX_S + late;
    exStep(1 / 60, null);
    assert.equal(EX.phase, 'drive', `${late} s after the end of the time`);
    assert.equal(EX.task, null, 'no stop on a country road');
  }
});
