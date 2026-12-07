import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { P } from '../../js/sim/player.js';
import { TR, exitFull } from '../../js/sim/traffic.js';
import { JAM, JAM_SAY, jamSteps } from '../../js/sim/jam.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;

function demoToQueue(seed, real) {
  MAP.town = real;
  town(seed);
  startSimDrive('demo');
  const help = SIM.help;
  SIM.help = true;
  const said = [];
  EX.onSay = (de) => said.push(de);
  const fit = jamSteps(EX.plan);
  const pick = fit.find((f) => MAP.nodes[f.st.node].type === 'light') || fit[0];
  JAM.step = pick.st;
  const n = MAP.nodes[pick.st.node];
  const r = { node: n, stagedAt: null, waited: false, passed: false, explained: false, t: 0 };
  for (let i = 0; i < 60 * 1500 && EX.phase === 'drive' && !EX.crash && AP.on && !r.passed; i++) {
    const before = JAM.on;
    driveStep(DT, {}, null);
    if (!before && JAM.on && JAM.on.node === n && r.stagedAt == null) {
      const tail = JAM.on.cars[0];
      r.stagedAt = Math.hypot(tail.x - P.x, tail.z - P.z);
    }
    if (!P.jx && P.apNode === n && P.v < 0.5 && P.apDist > -1 && exitFull(P, P.apConn)) r.waited = true;
    if (r.stagedAt != null && EX.lastExit && EX.lastExit.node === n) r.passed = true;
    r.t = TR.time;
  }
  r.faults = EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev + ' ' + f.en);
  r.praised = EX.faults.some((f) => f.code === 'jamok');
  MAP.town = null;
  SIM.help = help;
  EX.onSay = null;
  r.explained = said.includes(JAM_SAY.de);
  return r;
}

for (const [seed, real] of [
  [7, null],
  [7, 'offenbach'],
  [7, 'hanau'],
]) {
  test(`the demonstration driver waits before the junction for room beyond the queue and then drives through without a fault, and with help on the examiner explains the rule, ${real || 'town'} ${seed}`, () => {
    const r = demoToQueue(seed, real);
    assert.ok(r.stagedAt != null, 'the queue was never placed');
    assert.ok(r.stagedAt >= 55, `the queue appeared only ${r.stagedAt.toFixed(0)} m from the car`);
    assert.ok(r.waited, 'the car never stood before the junction waiting for room');
    assert.ok(r.passed, `the car did not get through the junction (${r.t.toFixed(0)} s)`);
    assert.deepEqual(
      r.faults.filter((f) => /^jam/.test(f)),
      [],
    );
    assert.ok(r.praised, 'no praise for waiting before the junction');
    assert.ok(r.explained, 'with help on, the examiner did not explain the queue after the junction');
  });
}
