import test from 'node:test';
import assert from 'node:assert/strict';
import { ms } from '../../js/core/util.js';
import { EX, exFault, exStep, exSummary, speedCheck, shJudge } from '../../js/sim/examiner.js';
import { exam } from '../helpers/game.js';
import { updatePlayerNav } from '../../js/sim/traffic.js';
import { MAP, limitNow } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';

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

test('the verdict follows the official scheme: one serious fault fails, minor faults only when they pile up', () => {
  const verdict = (sevs) => {
    exam();
    EX.faults = sevs.map((s) => ({ sev: s, cat: 'VB' }));
    return exSummary().verdict;
  };
  assert.equal(verdict([]), 'pass');
  assert.equal(verdict([0, 0, 1, 1, 1]), 'pass');
  assert.equal(verdict([1, 1, 1, 1, 1, 1, 1]), 'fail');
  assert.equal(verdict([2]), 'border');
  assert.equal(verdict([2, 2]), 'fail');
  assert.equal(verdict([3]), 'fail');
});

function speeding(limit, kmhDriven, seconds) {
  exam();
  Object.assign(EX.P, { e: { limit, hw: 3, zone: false }, loc: { dist: 1 }, jx: null, v: ms(kmhDriven), yawRate: 0 });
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
  assert.deepEqual(speeding(50, 73, 1.5), ['speed3']);
});

test('speeding outside towns: more than 30 km/h over ends the test, 25 over is a serious fault', () => {
  assert.deepEqual(speeding(100, 125, 1.5), ['speed2']);
  assert.deepEqual(speeding(100, 132, 1.5), ['speed3']);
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
  assert.deepEqual(codes(), ['speed2']);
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

function judge({ own = [], other = [], indOn = 0, tAct = 20, side = 1 }) {
  exam();
  EX.lookHist = side < 0 ? { shL: own, shR: other } : { shR: own, shL: other };
  EX.indOnAt = side < 0 ? [indOn, null] : [null, indOn];
  return shJudge(side, tAct, 2.5);
}

test('shoulder check: a look just before turning, after indicating, is right', () =>
  assert.equal(judge({ own: [[18.5, 19.2, 4, 3]], indOn: 15 }), null));
test('shoulder check: none at all', () => assert.equal(judge({}), 'none'));
test('shoulder check: only over the other shoulder', () => assert.equal(judge({ other: [[18.5, 19, 4, 3]] }), 'wrong'));
test('shoulder check: before the indicator was switched on (wrong order)', () =>
  assert.equal(judge({ own: [[14, 14.5, 4, 8]], indOn: 16 }), 'preInd'));
test('shoulder check: too early while rolling towards the junction', () =>
  assert.equal(judge({ own: [[15, 16, 3, 7.7]], indOn: 10 }), 'early'));
test('shoulder check: only after the turn began', () =>
  assert.equal(judge({ own: [[21, 21.6, 3, 0]], indOn: 10 }), 'late'));
test('shoulder check: made while waiting at the line, then moving off within 4.5 s, counts', () =>
  assert.equal(judge({ own: [[16, 16.6, 0, 1.5]], indOn: 10 }), null));
test('shoulder check: made while standing 7.7 m back from the junction does not count as "just before"', () =>
  assert.equal(judge({ own: [[16, 16.6, 0, 7.7]], indOn: 10 }), 'early'));
test('shoulder check: made at the line but more than 4.5 s before moving off is too early', () =>
  assert.equal(judge({ own: [[14, 14.6, 0, 1.5]], indOn: 10 }), 'early'));

test('kerb: a light touch is a minor fault, driving clearly over it a serious one, half a metre away is fine', async () => {
  const { MAP } = await import('../../js/core/map.js');
  const { P, playerReset } = await import('../../js/sim/player.js');
  const { updatePlayerNav } = await import('../../js/sim/traffic.js');
  const { roadChecks } = await import('../../js/sim/examiner.js');
  const kerbFaults = (overlap) => {
    exam();
    const e = MAP.edgeList.find((x) => x.kind === 'zone' && x.sw && !x.bay && !x.narrow && x.core.len > 60);
    const q = e.lane[0].at(e.lane[0].len / 2);
    const right = e.hw - P.wid / 2 + overlap - e.lw / 2;
    playerReset(q.x - q.dz * right, q.z + q.dx * right, Math.atan2(q.dz, q.dx), 3);
    updatePlayerNav(P);
    roadChecks(DT);
    return EX.faults.filter((f) => /^kerb/.test(f.code)).map((f) => f.code + f.sev);
  };
  assert.deepEqual(kerbFaults(-0.5), []);
  assert.deepEqual(kerbFaults(0.3), ['kerbTouch1']);
  assert.deepEqual(kerbFaults(0.8), ['kerb2']);
});

function approach(node, edge, distance, speed, indicator = 0) {
  const P = EX.P;
  const e = MAP.edges[edge];
  const dir = e.nb.id === node ? 0 : 1;
  const q = e.lane[dir].at(e.lane[dir].len - distance - P.len / 2);
  Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: ms(speed), ind: indicator });
  updatePlayerNav(P);
  exStep(DT);
}

for (const [speed, distance] of [
  [30, 120],
  [50, 125],
  [100, 250],
]) {
  test(`at ${speed} km/h the examiner calls the turn ${distance} metres before the junction`, () => {
    exam();
    EX.plan = [{ node: 'A0', out: 'n2' }];
    EX.dist = 10;
    approach('A0', 'l1', distance + 1, speed);
    assert.equal(EX.said, null);
    approach('A0', 'l1', distance - 0.1, speed);
    assert.match(EX.said.en, /turn left/i);
  });
}

test('the examiner repeats a turn once near the junction unless the correct indicator is on', () => {
  for (const indicator of [0, 1, -1]) {
    exam();
    EX.plan = [{ node: 'A0', out: 'n2' }];
    EX.dist = 10;
    approach('A0', 'l1', 120, 50);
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

test('two close turns share a bilingual instruction that lasts until the second turn', () => {
  exam();
  const second = { node: 'K23', out: 'h23' };
  EX.plan = [{ node: 'K22', out: 'v22' }, second];
  EX.dist = 10;
  approach('K22', 'h12', 90, 30);
  const call = EX.said;
  assert.match(call.en, /\. Then .*turn /);
  assert.match(call.de, /\. Danach biegen Sie/);
  assert.equal(call.until, second);
  approach('K23', 'v22', 65, 30);
  assert.equal(EX.plan[0], second);
  assert.equal(EX.said, call);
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
