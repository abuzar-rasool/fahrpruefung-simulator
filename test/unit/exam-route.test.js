import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { EXAM, planSeconds, roadSeconds } from '../../js/core/exam-route.js';
import { EX, EXAM_MAX_S, exInit, exStep } from '../../js/sim/examiner.js';
import { clockExit } from '../../js/sim/exam-clock.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';
import { closeCity } from '../helpers/exam-drive.js';
import { carAtStart } from '../helpers/game.js';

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
const isFast = (e) => e.kind === 'land' && e.limit >= EXAM.fast.limit;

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

inCity('every seed gets a 20-minute exam with a 30 zone, a country road, the emergency stop and a last task', () => {
  const routes = new Set();
  const orders = new Set();
  const finishes = new Set();
  for (let seed = 9; seed <= 20; seed++) {
    useCity(seed, seed % 4 ? 'exam' : 'city');
    const label = `seed ${seed}`;
    const { route, info } = MAP;
    assert.equal(info.attempt, 0, `${label}: the first town already has a route`);
    assertDrivable(MAP.edges[START.edge], route, label);
    const planned = planSeconds(MAP, MAP.edges[START.edge], 0, route, 0);
    assert.ok(Math.abs(planned - info.route.min * 60) < 5, `${label}: ${planned} s against ${info.route.min} min`);
    assert.ok(planned <= EXAM.short.latest && planned >= EXAM.short.shortest, `${label}: ${planned} s`);
    const fast = route.map(edgeOf).filter(isFast);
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
  assert.equal(routes.size, 12, 'every seed drives another way');
  assert.ok(orders.size >= 4, [...orders].join(' | '));
  assert.ok(finishes.size >= 6, `${finishes.size} places to finish`);
});

inCity('the full-length exam takes the Autobahn and has its own time limit', () => {
  useCity(2, 'full');
  assert.equal(MAP.route.filter((st) => st.ab).length, 1);
  assert.ok(MAP.info.route.min * 60 >= EXAM.full.shortest && MAP.info.route.min * 60 <= EXAM.full.latest);
  exInit('exam', P);
  assert.equal(EX.maxT, EXAM.full.max);
  useCity(2, 'exam');
  exInit('exam', P);
  assert.equal(EX.maxT, EXAM_MAX_S);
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
    const seed = [1, 2, 3, 4, 5, 6, 7, 8].find((s) => {
      useCity(s, 'exam');
      return tasksOf(MAP.route).includes('turn');
    });
    assert.ok(seed, 'a route with turning round');
    const planned = MAP.info.route.min * 60;
    const drive = lateDrive(seed, EXAM_MAX_S - planned + 60);
    for (let k = 0; k < 2; k++) drive.cross();
    assert.ok(drive.left() < planned - 40, 'a shorter way');
    assert.ok(drive.kinds().includes('gb') && drive.kinds().includes('fast'));
    EX.t = 700;
    EX.clock.driven = 700;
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
  const e = MAP.edgeList.find((x) => isFast(x) && x.core.len > 400);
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
