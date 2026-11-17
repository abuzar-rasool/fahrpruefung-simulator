'use strict';
// The examiner's rules (js/examiner.js): fault book-keeping, verdict, speed limits and the shoulder-check timing.
const test = require('node:test');
const assert = require('node:assert/strict');
const { town } = require('../helpers/sim');

const DT = 1 / 60;
// A started exam with a stub player car; returns the sim and a helper that runs code in it
function exam() {
  const sim = town(7);
  sim.run(`const P0 = { len: 4.3, wid: 1.8, isPlayer: true, navEv: [], x: 0, z: 0, h: 0, v: 0, ind: 0 };
    trafficInit(P0); exInit('exam', P0); TR.veh.length = 0;`);
  return sim;
}
const codes = (sim) => [...sim.run('EX.faults.map((f) => f.code)')];

test('a fault is recorded once, then the same fault is quiet for its cooldown', () => {
  const sim = exam();
  assert.ok(sim.run(`exFault('speed1', 1, 'GA', 'de', 'en', 12)`));
  assert.equal(sim.run(`exFault('speed1', 1, 'GA', 'de', 'en', 12)`), null);
  sim.run('EX.t = 12.01');
  assert.ok(sim.run(`exFault('speed1', 1, 'GA', 'de', 'en', 12)`));
  assert.deepEqual(codes(sim), ['speed1', 'speed1']);
});

test('no faults are recorded once the exam is over', () => {
  const sim = exam();
  sim.run(`EX.phase = 'done'`);
  assert.equal(sim.run(`exFault('red', 3, 'VB', 'de', 'en')`), null);
  assert.equal(codes(sim).length, 0);
});

test('the verdict follows the official scheme: one serious fault fails, minor faults only when they pile up', () => {
  const verdict = (sevs) => { const sim = exam(); sim.run(`EX.faults = ${JSON.stringify(sevs.map((s) => ({ sev: s, cat: 'VB' })))}`); return sim.run('exSummary().verdict'); };
  assert.equal(verdict([]), 'pass');
  assert.equal(verdict([0, 0, 1, 1, 1]), 'pass');
  assert.equal(verdict([1, 1, 1, 1, 1, 1, 1]), 'fail');
  assert.equal(verdict([2]), 'border');
  assert.equal(verdict([2, 2]), 'fail');
  assert.equal(verdict([3]), 'fail');
});

// Drives at a constant speed on a road with this limit for some seconds and returns the speed faults
function speeding(limit, kmhDriven, seconds, town = true) {
  const sim = exam();
  sim.run(`EX.P.e = { limit: ${limit}, hw: 3, zone: false }; EX.P.loc = { dist: 1 }; EX.P.jx = null;
    EX.curLim = ${limit}; EX.limGrace = 0; EX.P.v = ms(${kmhDriven}); EX.P.yawRate = 0;`);
  sim.run(`for (let i = 0; i < ${Math.round(seconds / DT)}; i++) { EX.t += ${DT}; speedCheck(${DT}, null); }`);
  return codes(sim).filter((c) => /^speed/.test(c));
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
  const sim = exam();
  sim.run(`EX.curLim = 50; EX.P.e = { limit: 30, hw: 3 }; EX.P.loc = { dist: 1 }; EX.P.jx = null; EX.P.v = ms(45); EX.P.yawRate = 0;`);
  sim.run(`for (let i = 0; i < ${Math.round(2.9 / DT)}; i++) { EX.t += ${DT}; speedCheck(${DT}, null); }`);
  assert.deepEqual(codes(sim), [], 'still inside the grace time');
  sim.run(`for (let i = 0; i < ${Math.round(1.5 / DT)}; i++) { EX.t += ${DT}; speedCheck(${DT}, null); }`);
  assert.deepEqual(codes(sim), ['speed2']);
});

// Shoulder-check timing (shJudge). Glances are [start, end, speed at end, distance to the junction at end].
function judge({ own = [], other = [], indOn = 0, tAct = 20, side = 1 }) {
  const sim = exam(), k = side < 0 ? 'shL' : 'shR', o = side < 0 ? 'shR' : 'shL';
  sim.run(`EX.lookHist = { ${k}: ${JSON.stringify(own)}, ${o}: ${JSON.stringify(other)} }; EX.indOnAt = ${side < 0 ? `[${indOn}, null]` : `[null, ${indOn}]`};`);
  return sim.run(`shJudge(${side}, ${tAct}, 2.5)`);
}

test('shoulder check: a look just before turning, after indicating, is right', () => {
  assert.equal(judge({ own: [[18.5, 19.2, 4, 3]], indOn: 15 }), null);
});
test('shoulder check: none at all', () => {
  assert.equal(judge({}), 'none');
});
test('shoulder check: only over the other shoulder', () => {
  assert.equal(judge({ other: [[18.5, 19, 4, 3]] }), 'wrong');
});
test('shoulder check: before the indicator was switched on (wrong order)', () => {
  assert.equal(judge({ own: [[14, 14.5, 4, 8]], indOn: 16 }), 'preInd');
});
test('shoulder check: too early while rolling towards the junction', () => {
  assert.equal(judge({ own: [[15, 16, 3, 7.7]], indOn: 10 }), 'early');
});
test('shoulder check: only after the turn began', () => {
  assert.equal(judge({ own: [[21, 21.6, 3, 0]], indOn: 10 }), 'late');
});
test('shoulder check: made while waiting at the line, then moving off within 4.5 s, counts', () => {
  assert.equal(judge({ own: [[16, 16.6, 0, 1.5]], indOn: 10 }), null);
});
test('shoulder check: made while standing 7.7 m back from the junction does not count as "just before"', () => {
  assert.equal(judge({ own: [[16, 16.6, 0, 7.7]], indOn: 10 }), 'early');
});
test('shoulder check: made at the line but more than 4.5 s before moving off is too early', () => {
  assert.equal(judge({ own: [[14, 14.6, 0, 1.5]], indOn: 10 }), 'early');
});
