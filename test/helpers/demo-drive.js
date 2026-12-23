import assert from 'node:assert/strict';
import { busOn } from '../../js/core/events.js';
import { closuresOf } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { town } from './game.js';

export const DT = 1 / 60;
const signTraps = [];
busOn('signTrap', (d) => signTraps.push(d));

export function demoExam(seed, each = () => {}) {
  MAP.town = null;
  town(seed);
  startSimDrive('demo');
  signTraps.length = 0;
  const traps = Object.keys(closuresOf(MAP).traps).length;
  for (let i = 0; i < 60 * 2200 && EX.phase === 'drive' && !EX.crash && AP.on; i++) {
    driveStep(DT, {}, null);
    each();
  }
  return {
    phase: EX.phase,
    t: Math.round(EX.t),
    km: EX.dist / 1000,
    crash: EX.crash && EX.crash.en,
    left: EX.plan.length,
    faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev + '@' + Math.round(f.t) + ' ' + f.en),
    traps,
    signTraps: signTraps.slice(),
  };
}

export function finishesWell(r) {
  assert.equal(r.crash, null, 'crash: ' + r.crash);
  assert.equal(r.phase, 'done', `route not finished after ${r.t} s (${r.left} steps left)`);
  assert.ok(r.km > 5, 'route too short: ' + r.km.toFixed(1) + ' km');
  assert.deepEqual(
    r.faults.filter((f) => /^[a-zA-Z]+[23]@/.test(f)),
    [],
    'serious faults: ' + r.faults.join(', '),
  );
  assert.ok(r.faults.length <= 1, 'more than one minor fault: ' + r.faults.join(', '));
  for (const t of r.signTraps) assert.equal(t.result, 'obeyed', t.sign);
}
