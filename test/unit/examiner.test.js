import test from 'node:test';
import assert from 'node:assert/strict';
import { ms } from '../../js/core/util.js';
import {
  EX,
  EXAM_MAX_S,
  LOOK_WIN,
  exFault,
  exStep,
  exSummary,
  mirrorOk,
  rowCheck,
  speedCheck,
  shJudge,
} from '../../js/sim/examiner.js';
import { SURPRISE } from '../../js/sim/surprises.js';
import { TR, mkVeh, placeOnLane, updatePlayerNav } from '../../js/sim/traffic.js';
import { exam, onTheRoad } from '../helpers/game.js';
import { MAP, START, limitNow, yieldsTo } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { busOn } from '../../js/core/events.js';
import { faultLabel, faultTitle } from '../../js/ui/faulttitles.js';

const DT = 1 / 60;
const codes = () => EX.faults.map((f) => f.code);

test('a fault is recorded once, then the same fault is quiet for its cooldown', () => {
  exam();
  assert.ok(exFault('speed1', 1, 'GA', 'de', 'en', 12));
  assert.equal(exFault('speed1', 1, 'GA', 'de', 'en', 12), null);
  EX.t = 12.01;
  assert.ok(exFault('speed1', 1, 'GA', 'de', 'en', 12));
  assert.deepEqual(codes(), ['speed1', 'speed1']);
});

test('no faults are recorded once the exam is over', () => {
  exam();
  EX.phase = 'done';
  assert.equal(exFault('red', 3, 'VB', 'de', 'en'), null);
  assert.equal(codes().length, 0);
});

function speeding(limit, kmhDriven, seconds, kind = 'town') {
  exam();
  Object.assign(EX.P, {
    e: { limit, kind, hw: 3, zone: false },
    loc: { dist: 1 },
    jx: null,
    v: ms(kmhDriven),
    yawRate: 0,
  });
  EX.curLim = limit;
  EX.limGrace = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    EX.t += DT;
    speedCheck(DT, null);
  }
  return codes().filter((c) => /^speed/.test(c));
}

test('speeding: a few km/h over is tolerated, then minor, serious and test-ending faults', () => {
  assert.deepEqual(speeding(50, 54, 5), []);
  assert.deepEqual(speeding(50, 56, 3), ['speed1']);
  assert.deepEqual(speeding(50, 56, 1.5), [], 'a short peak (under 2 s) is not yet a fault');
  assert.deepEqual(speeding(50, 62, 1.5), ['speed2']);
  assert.deepEqual(speeding(50, 73, 1.5), ['speed2']);
});

test('outside towns sustained excess above ten ends the test even at rural 50', () => {
  assert.deepEqual(speeding(100, 125, 1.5), ['speed2']);
  assert.deepEqual(speeding(100, 132, 1.5, 'land'), ['speed2']);
});

test('a lower speed limit gives 3 s to slow down before it counts', () => {
  exam();
  Object.assign(EX.P, { e: { limit: 30, hw: 3 }, loc: { dist: 1 }, jx: null, v: ms(45), yawRate: 0 });
  EX.curLim = 50;
  for (let i = 0; i < Math.round(2.9 / DT); i++) {
    EX.t += DT;
    speedCheck(DT, null);
  }
  assert.deepEqual(codes(), [], 'still inside the grace time');
  for (let i = 0; i < Math.round(1.5 / DT); i++) {
    EX.t += DT;
    speedCheck(DT, null);
  }
  assert.deepEqual(codes(), ['speed3']);
});

test('a speed limit with a condition plate applies only while the condition holds ("bei Nässe", "22-6 h")', () => {
  const drive = (env, cond, kmhDriven) => {
    exam();
    SIM.env = env;
    Object.assign(EX.P, {
      e: { limit: 100, cond, hw: 3, zone: false },
      loc: { dist: 1 },
      jx: null,
      v: ms(kmhDriven),
      yawRate: 0,
    });
    EX.curLim = limitNow(EX.P.e, env);
    EX.limGrace = 0;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      EX.t += DT;
      speedCheck(DT, null);
    }
    return EX.faults.filter((f) => /^speed/.test(f.code));
  };
  const wet = { v: 70, when: 'wet' };
  assert.deepEqual(drive({ wet: false, time: 'tag' }, wet, 95), [], 'dry road: 100 applies');
  const f = drive({ wet: true, time: 'tag' }, wet, 95);
  assert.deepEqual(
    f.map((x) => x.code),
    ['speed2'],
    'wet road: 70 applies',
  );
  assert.match(f[0].de, /bei Nässe/);
  assert.equal(limitNow({ limit: 50, cond: { v: 30, when: 'night' } }, { time: 'nacht' }), 30);
  assert.equal(limitNow({ limit: 50, cond: { v: 30, when: 'night' } }, { time: 'abend' }), 50);
  assert.equal(
    limitNow({ limit: 50, cond: { v: 30, when: 'night' } }, undefined),
    50,
    'no weather set (tests, before the first frame): the plain limit',
  );
  SIM.env = undefined;
});

function judge({ own = [], other = [], from = 20, until = from + LOOK_WIN.shAfter, side = 1, speed = () => 3 }) {
  exam();
  const odo = [];
  let d = 0;
  for (let t = 0; t <= until + 5; t += 0.1) {
    odo.push([+t.toFixed(1), d]);
    d += speed(t) * 0.1;
  }
  const distAt = (t) => odo[Math.min(odo.length - 1, Math.round(t / 0.1))][1];
  EX.odo = odo;
  EX.t = until + 5;
  EX.dist = d;
  const glances = (list) => list.map(([a, b]) => [a, b, distAt(b)]);
  EX.lookHist = side < 0 ? { shL: glances(own), shR: glances(other) } : { shR: glances(own), shL: glances(other) };
  return shJudge(side, from, until);
}
const crawl = (t) => (t < 16 ? 0 : 1.2);

test('shoulder check: a look just before turning is right', () => assert.equal(judge({ own: [[18.5, 19.2]] }), null));
test('shoulder check: none at all', () => assert.equal(judge({}), 'none'));
test('shoulder check: only over the other shoulder', () => assert.equal(judge({ other: [[18.5, 19]] }), 'wrong'));
test('shoulder check: a look made before the indicator went on still counts when it is just before the turn', () =>
  assert.equal(judge({ own: [[18, 18.5]] }), null));
test('shoulder check: a look 35 m back while rolling at 30 km/h is too early', () =>
  assert.equal(judge({ own: [[15, 15.6]], speed: () => 8.3 }), 'early'));
test('shoulder check: a look only after the car has turned well into the junction is too late', () =>
  assert.equal(judge({ own: [[21.2, 21.6]], until: 21 }), 'late'));
test('shoulder check (owner, seed 17657 t=35.7): looking 0.6 s after the car began to turn, before 26 degrees, counts', () =>
  assert.equal(judge({ own: [[20.6, 21.4]], until: 21 }), null));
test('shoulder check (owner, seed 17657 t=106.8): a look while creeping 7 m before the turn counts', () =>
  assert.equal(judge({ own: [[15.4, 16.4]], speed: crawl }), null));
test('shoulder check (owner, seed 50675 t=325.9): a look 5 s before the turn at 6 km/h, 8 m back, counts', () =>
  assert.equal(judge({ own: [[14.4, 14.8]], speed: () => 1.7 }), null));
test('shoulder check: a look while waiting at the line, then moving off 5.4 s later, counts', () =>
  assert.equal(judge({ own: [[14, 14.6]], speed: (t) => (t < 19.5 ? 0 : 2) }), null));
test('shoulder check: a look while waiting at the line more than 7 s before moving off is too early', () =>
  assert.equal(judge({ own: [[12, 12.6]], speed: (t) => (t < 19.5 ? 0 : 2) }), 'early'));
test('shoulder check (owner, seed 50675 t=62.8): pulling out, a look while standing just before moving off counts', () =>
  assert.equal(
    judge({
      side: -1,
      own: [[57.8, 58.4]],
      from: 58.6,
      until: 62.8 + LOOK_WIN.shAfter,
      speed: (t) => (t < 58.6 ? 0 : 2),
    }),
    null,
  ));

function mirrorJudge({ mirror, from, now, indOn = null, side = -1 }) {
  exam();
  EX.t = now;
  EX.look.mirror = mirror;
  EX.indOnAt = side < 0 ? [indOn, null] : [null, indOn];
  return mirrorOk(side, from);
}
test('mirror check: a mirror look 9 s before the car began to move over counts, though it is 12 s before the line', () =>
  assert.equal(mirrorJudge({ mirror: 11, from: 20, now: 23 }), true));
test('mirror check: mirror, indicator, then a long wait for a gap still counts', () =>
  assert.equal(mirrorJudge({ mirror: 8, indOn: 10, from: 22, now: 25 }), true));
test('mirror check: a look 25 s before the lane change does not count', () =>
  assert.equal(mirrorJudge({ mirror: 0, indOn: 10, from: 22, now: 25 }), false));
test('mirror check: no mirror look at all is a fault', () =>
  assert.equal(mirrorJudge({ mirror: -99, indOn: 10, from: 22, now: 25 }), false));

test('kerb: a light touch is a minor fault, driving over the high kerb fails the test, half a metre away is fine', async () => {
  const { MAP } = await import('../../js/core/map.js');
  const { loweredFree } = await import('../../js/core/kerbs.js');
  const { P, playerReset } = await import('../../js/sim/player.js');
  const { updatePlayerNav } = await import('../../js/sim/traffic.js');
  const { roadChecks } = await import('../../js/sim/examiner.js');
  const kerbFaults = (overlap, v = 3, spawn = false) => {
    exam();
    const e = MAP.edgeList.find(
      (x) =>
        x.kind === 'zone' &&
        x.sw &&
        !x.bay &&
        !x.narrow &&
        x.core.len > 60 &&
        loweredFree(x, x.trimA + x.lane[0].len / 2, 1, 4),
    );
    const q = e.lane[0].at(e.lane[0].len / 2);
    const right = e.hw - P.wid / 2 + overlap - e.lw / 2;
    playerReset(q.x - q.dz * right, q.z + q.dx * right, Math.atan2(q.dz, q.dx), Math.abs(v));
    updatePlayerNav(P);
    if (spawn) {
      P.v = 0;
      roadChecks(DT);
      P.v = Math.abs(v);
    }
    P.sv = v;
    roadChecks(DT);
    return EX.faults.filter((f) => /^kerb/.test(f.code)).map((f) => f.code + f.sev);
  };
  assert.deepEqual(kerbFaults(-0.5), []);
  assert.deepEqual(kerbFaults(0.3), ['kerbTouch1']);
  assert.deepEqual(kerbFaults(0.8), ['kerb3']);
  for (const v of [0.4, -0.4]) {
    assert.deepEqual(kerbFaults(0.8, v), ['kerb3']);
    assert.deepEqual(kerbFaults(0.8, v, true), []);
  }
  assert.deepEqual(kerbFaults(0.3, 0.4), []);
});

let slowEvents = [];
busOn('slowJudged', (d) => slowEvents.push(d));

function slowDrive({ limit = 50, kmhDriven, seconds, mode = 'exam', edge = {}, env, setup, tick }) {
  exam();
  EX.mode = mode;
  SIM.env = env;
  TR.peds.length = 0;
  Object.assign(EX.P, {
    e: Object.assign({ id: 'test', limit, hw: 3, zone: false }, edge),
    loc: { dist: 1 },
    jx: null,
    apDist: 500,
    v: ms(kmhDriven),
    yawRate: 0,
  });
  Object.assign(EX, { started: true, curLim: limit, limGrace: 0, stopT: -99, calmT: -99, task: null });
  if (setup) setup();
  const events = (slowEvents = []);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    EX.t += DT;
    if (tick) tick(EX.t);
    speedCheck(DT, null);
  }
  SIM.env = undefined;
  return { codes: codes().filter((c) => c === 'slow'), events };
}

test('too slow: 25 km/h for 30 s on a free 50 km/h road is a fault', () => {
  const r = slowDrive({ kmhDriven: 25, seconds: 30 });
  assert.deepEqual(r.codes, ['slow']);
  assert.equal(r.events[0].outcome, 'fault');
  assert.equal(r.events[0].limit_kmh, 50);
});

test('too slow: 15 km/h for 30 s on a free 30 km/h road is a fault', () =>
  assert.deepEqual(slowDrive({ limit: 30, kmhDriven: 15, seconds: 30 }).codes, ['slow']));

test('too slow: a short slow stretch (under 15 s) is not a fault', () =>
  assert.deepEqual(slowDrive({ kmhDriven: 25, seconds: 14 }).codes, []));

test('too slow: 35 km/h on a 50 km/h road is not too slow', () =>
  assert.deepEqual(slowDrive({ kmhDriven: 35, seconds: 40 }).codes, []));

test('too slow: driving slowly behind a cyclist is not a fault', () =>
  assert.deepEqual(
    slowDrive({
      kmhDriven: 20,
      seconds: 30,
      setup: () => TR.veh.push({ type: 'bike', x: EX.P.x + 10, z: EX.P.z, v: ms(20) }),
    }).codes,
    [],
  ));

test('too slow: driving slowly in fog, in the rain or at night is not a fault', () => {
  for (const env of [{ fog: true }, { rain: true }, { dark: true }])
    assert.deepEqual(slowDrive({ kmhDriven: 20, seconds: 30, env }).codes, [], JSON.stringify(env));
});

test('too slow: driving slowly in a narrow road is not a fault', () =>
  assert.deepEqual(slowDrive({ kmhDriven: 20, seconds: 30, edge: { narrow: true } }).codes, []));

test('too slow: a junction pauses the window instead of starting it again', () =>
  assert.deepEqual(
    slowDrive({
      kmhDriven: 25,
      seconds: 40,
      tick: (t) => (EX.P.apDist = Math.floor(t / 5) % 2 ? 20 : 500),
    }).codes,
    ['slow'],
  ));

test('too slow: in practice the examiner first says "you can drive faster", then gives the fault', () => {
  const r = slowDrive({ kmhDriven: 25, seconds: 30, mode: 'train' });
  assert.deepEqual(
    r.events.map((e) => e.outcome),
    ['hint', 'fault'],
  );
  assert.deepEqual(r.codes, ['slow']);
  assert.deepEqual(slowDrive({ kmhDriven: 25, seconds: 15, mode: 'train' }).codes, [], 'hint only so far');
});

test('too slow: after a stop the car has time to speed up again', () => {
  const r = slowDrive({ kmhDriven: 25, seconds: 18, tick: (t) => (EX.P.v = t < 10 ? 0 : ms(25)) });
  assert.deepEqual(r.codes, []);
  assert.ok(EX.slowWhy.stop > 7, 'the time after the stop is excused');
});

function rowScene() {
  const ex = exam(7);
  for (const n of MAP.nodeList) {
    if (n.type !== 'prio') continue;
    for (const pc of Object.values(n.connMap).flat()) {
      if (pc.bike || n.prio.includes(pc.in.id)) continue;
      const wc = Object.values(n.connMap)
        .flat()
        .find((x) => !x.bike && n.prio.includes(x.in.id) && n.cr[pc.id + '|' + x.id] && yieldsTo(pc, x));
      if (!wc) continue;
      const r = n.cr[pc.id + '|' + wc.id];
      const sx = (r[0] + r[1]) / 2;
      if (sx < 6) continue;
      const q = wc.poly.at(sx);
      const qp = pc.poly.at(pc.poly.project(q.x, q.z).s);
      Object.assign(ex.P, { x: q.x, z: q.z, h: Math.atan2(qp.dz, qp.dx), v: 0, yawRate: 0 });
      Object.assign(ex.P, { jx: { node: n, inEdge: pc.in }, conn: pc, s: pc.poly.project(q.x, q.z).s, apNode: null });
      const W = mkVeh('car');
      Object.assign(W, { jn: n, conn: wc, poly: wc.poly, s: sx - 4, v: 0, apNode: null });
      TR.veh.push(W);
      return { P: ex.P, W };
    }
  }
  throw new Error('no priority junction found');
}
const rowFaults = () => EX.faults.filter((f) => /^row/.test(f.code));

test('priority: driving in front of a moving car with right of way is a fault', () => {
  const { P, W } = rowScene();
  W.v = 6;
  P.v = 1;
  rowCheck();
  assert.deepEqual(
    rowFaults().map((f) => [f.code, f.sev, f.simCaused]),
    [['row', 3, false]],
  );
});

test('priority: a car that stood still when the learner moved off gives no fault when it starts later', () => {
  const { P, W } = rowScene();
  rowCheck();
  W.v = 6;
  P.v = 1;
  rowCheck();
  assert.deepEqual(rowFaults(), []);
});

test('priority: a fault right after the other car stood still is marked as caused by the simulator', () => {
  const { P, W } = rowScene();
  W.stillAt = TR.time - 3;
  W.v = 6;
  P.v = 1;
  rowCheck();
  assert.deepEqual(
    rowFaults().map((f) => [f.code, f.simCaused]),
    [['row', true]],
  );
});

test('priority: a car that stood until just now and has to brake for the learner gives no fault either', () => {
  const braked = (waitedAt, stillAt, now = {}) => {
    const { P, W } = rowScene();
    Object.assign(W, { s: -8, v: 3.2, acc: -5, brakesFor: P, waitedAt, stillAt, ...now });
    P.v = 1;
    for (let t = 0; t < 0.2; t += DT) {
      TR.time += DT;
      exStep(DT);
    }
    return rowFaults().map((f) => f.code);
  };
  const [longAgo, justNow] = [TR.time - 60, TR.time - 2];
  assert.deepEqual(braked(longAgo, longAgo), ['rowH']);
  assert.deepEqual(braked(justNow, justNow), []);
  assert.deepEqual(braked(justNow, longAgo), ['rowH'], 'rolling towards a red light is not standing');
  const slow = { v: 1.8, waiting: true };
  assert.deepEqual(braked(TR.time, longAgo, slow), [], 'it still waits for somebody else');
  assert.deepEqual(braked(TR.time, longAgo, { ...slow, waitsForLearner: true, acc: -6 }), ['rowH']);
});

test('priority: a car that brakes hard while the learner still stops at its line gives no fault when the learner goes', () => {
  const drivesIn = (speed) => {
    const { P, W } = rowScene();
    const { jx, conn, s } = P;
    Object.assign(P, { jx: null, conn: null });
    Object.assign(W, { s: -8, v: 5, acc: -6, brakesFor: P });
    placeBefore(jx.node.id, conn.in, 3, speed);
    P.apConn = conn;
    exStep(DT);
    Object.assign(W, { v: 0.5, acc: -1 });
    Object.assign(P, { jx, conn, s, apNode: null, v: 2 });
    exStep(DT);
    return rowFaults().map((f) => f.code);
  };
  assert.deepEqual(drivesIn(3), [], 'it could stop at its line');
  assert.deepEqual(drivesIn(10), ['rowH'], 'it was too fast to stop at its line');
});

function placeBefore(node, e, distance, v) {
  const P = EX.P;
  const dir = e.nb.id === node ? 0 : 1;
  const q = e.lane[dir].at(e.lane[dir].len - distance - P.len / 2);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v });
  updatePlayerNav(P);
}
function approach(node, edge, distance, speed, indicator = 0) {
  EX.P.ind = indicator;
  placeBefore(node, MAP.edges[edge], distance, ms(speed));
  exStep(DT);
}

for (const [speed, distance] of [
  [10, 40],
  [30, 87],
  [50, 145],
  [80, 251],
]) {
  test(`at ${speed} km/h the examiner calls the turn about ${distance} metres before the junction`, () => {
    exam();
    EX.plan = [{ node: 'A0', out: 'n2' }];
    EX.dist = 10;
    approach('A0', 'l1', distance + 2, speed);
    assert.equal(EX.said, null);
    approach('A0', 'l1', distance - 1, speed);
    assert.match(EX.said.en, /turn left/i);
  });
}

test('the examiner repeats a turn once near the junction unless the correct indicator is on', () => {
  for (const indicator of [0, 1, -1]) {
    exam();
    EX.plan = [{ node: 'A0', out: 'n2' }];
    EX.dist = 10;
    approach('A0', 'l1', 100, 50);
    const first = EX.said;
    EX.t += 7;
    approach('A0', 'l1', 30, 50, indicator);
    const reminder = EX.said;
    assert.equal(reminder === first, indicator === -1);
    assert.equal(reminder.en, first.en);
    approach('A0', 'l1', 20, 50, indicator);
    assert.equal(EX.said, reminder);
  }
});

test('two close turns are announced separately as the driver reaches each approach', () => {
  exam();
  const second = { node: 'K23', out: 'h23' };
  EX.plan = [{ node: 'K22', out: 'v22' }, second];
  EX.dist = 10;
  approach('K22', 'h12', 60, 30);
  const call = EX.said;
  assert.match(call.en, /turn /);
  assert.doesNotMatch(call.en, /Then |second road/);
  assert.doesNotMatch(call.de, /Danach |zweite Straße/);
  assert.equal(call.until, EX.plan[0]);
  assert.ok(!second.said);
  EX.t += 6;
  approach('K23', 'v22', 62, 30);
  assert.equal(EX.said, call, 'the car has just left the first junction');
  EX.t += 1;
  approach('K23', 'v22', 60, 30);
  assert.equal(EX.plan[0], second);
  assert.notEqual(EX.said, call);
  assert.equal(EX.said.until, second);
  assert.match(EX.said.en, /turn /);
  assert.doesNotMatch(EX.said.en, /Then |second road/);
});

test('a turn is called across an earlier side road only when that one is closed and time is short', () => {
  for (const [restricted, speed] of [
    [true, 80],
    [true, 50],
    [false, 80],
  ]) {
    exam(1);
    const earlier = MAP.nodes.K22.connMap.h12.find((c) => c.turn === 'left' && !c.bike);
    earlier.closed = restricted;
    if (restricted) earlier.closure = { kind: 'turnban' };
    const second = { node: 'K32', out: 'v31' };
    EX.plan = [{ node: 'K22', out: 'h22' }, second];
    EX.dist = 10;
    approach('K22', 'h12', 12, speed);
    if (restricted && speed > 50) {
      assert.equal(EX.said.en, 'Take the next available left turn.');
      assert.equal(EX.said.de, 'Bitte biegen Sie bei der nächsten Möglichkeit links ab.');
      assert.equal(EX.said.until, second);
      assert.equal(EX.plan[0].out, 'h22');
    } else {
      assert.ok(!second.said);
      assert.equal(EX.said, null);
      approach('K32', 'h22', 80, 50);
      EX.t += 2;
      approach('K32', 'h22', 70, 50);
      assert.match(EX.said.en, /turn left/i);
    }
  }
});

test('the examiner calls the turn before a long turn pocket opens', () => {
  exam(1);
  const approachLane = MAP.edges.h02.tl[0];
  approachLane.len = 56;
  approachLane.taper = 24;
  EX.plan = [{ node: 'K12', out: 'v11' }];
  EX.dist = 10;
  approach('K12', 'h02', 121, 30);
  assert.ok(EX.P.apDist > 120);
  assert.match(EX.said.en, /turn left/i);
});

test('leaving the Autobahn gives the homeward turn as soon as the exit ramp is reached', () => {
  exam();
  EX.plan = [
    { node: 'RE1', out: 'r2', ab: true },
    { node: 'A2', out: 'l4' },
  ];
  EX.dist = 1000;
  approach('A2', 'r2', 210, 60);
  assert.equal(EX.P.e.id, 'r2');
  assert.ok(EX.P.apDist > 200);
  assert.match(EX.said.en, /turn right/i);
  assert.equal(EX.said.until, EX.plan[0]);
});

function leadAhead(gap, kind) {
  exam();
  const P = onTheRoad(12);
  const L = mkVeh('car');
  placeOnLane(L, P.e, P.dir, 5);
  const d = gap + (L.len + P.len) / 2;
  Object.assign(L, { x: P.x + d * Math.cos(P.h), z: P.z + d * Math.sin(P.h), h: P.h, v: 12 }, kind);
  TR.veh.push(L);
  EX.started = true;
  Object.assign(SURPRISE, { left: 1, order: ['braking'], from: 0 });
  return L;
}
function driveBehind(seconds, L) {
  const sb = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    exStep(DT);
    sb.push(L.sb > 0);
  }
  return sb;
}

test('sudden braking ahead: never by an emergency vehicle or a car pulling out', () => {
  for (const kind of [{ siren: true }, { pull: { t: 9, wait: 0 } }]) {
    const L = leadAhead(20, kind);
    assert.ok(!driveBehind(6, L).some(Boolean), JSON.stringify(Object.keys(kind)));
  }
});

test('sudden braking ahead: only by a car the learner has followed for a while', () => {
  const L = leadAhead(20, {});
  const sb = driveBehind(6, L);
  const first = sb.indexOf(true);
  assert.ok(first * DT > 3, 'the car braked hard ' + (first * DT).toFixed(1) + ' s after it became the lead');
});

test('an emergency vehicle that pulls in just ahead is not "following too closely" while the learner drops back', () => {
  leadAhead(8, { siren: true });
  EX.faults.length = 0;
  for (let i = 0; i < Math.round(3 / DT); i++) exStep(DT);
  assert.ok(!codes().some((c) => c.startsWith('follow')), codes().join(','));
});

test('exam switches to an open exit before repeating an unreachable turn, with no lane coaching', () => {
  exam(1);
  const old = SIM.help;
  try {
    SIM.help = false;
    EX.plan = [
      { node: 'K12', out: 'v11' },
      { node: 'K11', out: 'h11' },
    ];
    EX.dist = 10;
    approach('K12', 'h02', 90, 40);
    assert.match(EX.said.en, /turn left/i);
    EX.t += 6;
    approach('K12', 'h02', 27, 40);
    assert.equal(EX.plan[0].out, 'h12');
    assert.match(EX.said.en, /straight on/i);
    assert.doesNotMatch(EX.said.en, /lane|late/i);
    assert.equal(EX.said.icon, '');
    assert.equal(EX.said.until, EX.plan[0]);
    const call = EX.said;
    approach('K12', 'h02', 12, 20);
    assert.equal(EX.said, call);
    assert.equal(EX.wrongTurns, 0);
    assert.equal(EX.plan.at(-1).out, 'h11');
  } finally {
    SIM.help = old;
  }
});

test('exam reroute rejects a closed straight exit even when starting inside the solid line', () => {
  exam(1);
  MAP.nodes.K12.connMap.h02.find((q) => q.turn === 'straight').closed = true;
  EX.plan = [{ node: 'K12', out: 'v11' }];
  EX.dist = 10;
  approach('K12', 'h02', 14, 20);
  assert.equal(EX.plan[0].out, 'v12');
  assert.match(EX.said.en, /turn right/i);
});

test('mock exams plan turns dynamically when a city has no fixed route and finish cleanly when the time is up', () => {
  exam(1);
  const oldRoute = MAP.route;
  try {
    MAP.route = [];
    EX.plan = [];
    EX.dist = 20;
    approach('K12', 'h02', 80, 30);
    assert.ok(EX.plan.length > 0, 'open-route exam should plan upcoming turns');
    assert.equal(EX.phase, 'drive');
    EX.t = EXAM_MAX_S;
    EX.task = null;
    EX.P.jx = null;
    exStep(DT, {});
    assert.equal(EX.phase, 'done');
  } finally {
    MAP.route = oldRoute;
  }
});

test('speeding uses locality and one three-second clock per incident', async () => {
  const { promptFor } = await import('../../js/ui/prompts.js');
  for (const [kind, limit, threshold] of [
    ['town', 60, 5],
    ['land', 50, 10],
  ]) {
    assert.deepEqual(speeding(limit, limit + threshold - 0.1, 4, kind), ['speed1']);
    assert.deepEqual(speeding(limit, limit + threshold + 0.1, 3.1, kind), ['speed3']);
    assert.equal(EX.phase, 'done');
    speeding(limit, limit + threshold + 0.1, 2.9, kind);
    EX.P.v = ms(limit);
    speedCheck(DT, null);
    assert.deepEqual(codes(), [kind === 'town' ? 'speed1' : 'speed2']);
  }
  assert.deepEqual(speeding(30, 33.1, 1), []);
  for (const help of [false, true]) assert.equal(promptFor({ help, speedWarning: EX.speedWarning }).id, 'speed');
});
test('walking pace advice starts above seven and separate excursions do not accumulate', () => {
  for (const [k, sev] of [
    [7, undefined],
    [10, undefined],
    [12, 1],
    [21, 2],
  ]) {
    exam();
    Object.assign(EX.P, { e: { vb: true, limit: 7, hw: 3 }, loc: { dist: 0 }, v: ms(k) });
    const run = (n) => {
      for (let i = 0; i < n; i++) speedCheck(DT, null);
    };
    run(42);
    EX.P.e.vb = false;
    run(1);
    EX.P.e.vb = true;
    run(42);
    assert.deepEqual(codes(), []);
    run(36);
    assert.equal(EX.speedWarning, k > 7);
    assert.equal(EX.faults[0]?.sev, sev);
  }
});
test('cooldown upgrades danger immediately and preserves distinct encounters', () => {
  exam();
  const record = (sev, incident) => exFault('narrow', sev, 'VB', '', '', 6, { incident });
  record(2, 1);
  EX.t += 5;
  record(3, 1);
  record(1, 1);
  record(2, 2);
  assert.deepEqual(
    EX.faults.map((f) => f.sev),
    [3, 2],
  );
  assert.equal(exSummary().verdict, 'fail');
});

test('a signal shown for less than a second before pulling out is late, only one that is off is missing', () => {
  const leavesAt = 8;
  const card = (from, until = 0) => {
    exam();
    const { P } = EX;
    const step = () => {
      updatePlayerNav(P);
      exStep(DT);
    };
    while (EX.t < leavesAt) {
      P.ind = EX.t > leavesAt - from && EX.t <= leavesAt - until ? -1 : 0;
      step();
    }
    const road = MAP.edges[START.edge];
    const { x, z } = road.lane[0].at(road.lane[0].project(P.x, P.z).s);
    Object.assign(P, { x, z });
    step();
    const fault = EX.faults.find((f) => f.code === 'pullInd');
    assert.equal(EX.started, true);
    return fault && [faultLabel(fault).en, faultTitle(fault).en, faultTitle(fault).de];
  };
  const missing = ['Minor fault', 'Pulled out, no indicator', 'Anfahren ohne Blinker'];
  const late = ['Minor fault', 'Indicated too late', 'Zu spät geblinkt'];
  assert.deepEqual(card(0), missing);
  assert.deepEqual(card(0.9), late);
  assert.equal(card(1.1), undefined);
  assert.deepEqual(card(1.8, 1), late, 'on for 0.8 s, off a second before leaving');
  assert.equal(card(2.5, 1), undefined, 'on for 1.5 s, off a second before leaving');
  assert.deepEqual(card(6, 4.5), missing, 'off for so long that it no longer counts');
});

test('at night the examiner names the dark when the dipped headlights stay off, and says nothing when they are on', () => {
  const env = SIM.env;
  try {
    for (const lights of [false, true]) {
      exam();
      onTheRoad();
      SIM.env = { dark: true };
      EX.started = true;
      EX.P.lights = lights;
      for (let i = 0; i < 13 / DT; i++) exStep(DT);
      const faults = EX.faults.filter((f) => f.code === 'lights');
      assert.equal(faults.length, lights ? 0 : 1);
      if (!lights) assert.match(faults[0].de + faults[0].en, /Dunkelheit.*in the dark/);
    }
  } finally {
    SIM.env = env;
  }
});
