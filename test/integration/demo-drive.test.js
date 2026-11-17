// Integration: the demonstration driver (js/sim/autopilot.js) drives complete exams with real traffic and the full
// examiner (js/sim/examiner.js). A careful driver must finish the route with no serious fault and no crash. This
// exercises the route guidance, every junction type, the Autobahn, the special scenarios and the parking task.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;
// The same simulation as a demonstration drive in the page (app/main.js startDrive + step), without drawing
function demoExam(seed) {
  town(seed); startSimDrive('demo');
  for (let i = 0; i < 60 * 1600 && EX.phase === 'drive' && !EX.crash && AP.on; i++) driveStep(DT, {}, null);
  return { phase: EX.phase, t: Math.round(EX.t), km: EX.dist / 1000, crash: EX.crash && EX.crash.en, left: EX.plan.length,
    faults: EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev + '@' + Math.round(f.t) + ' ' + f.en) };
}

for (const seed of [7, 21, 43051]) {
  test(`demonstration drive, town ${seed}: finishes the whole exam route without a serious fault or a crash`, () => {
    const r = demoExam(seed);
    assert.equal(r.crash, null, 'crash: ' + r.crash);
    assert.equal(r.phase, 'done', `route not finished after ${r.t} s (${r.left} steps left)`);
    assert.ok(r.km > 5, 'route too short: ' + r.km.toFixed(1) + ' km');
    assert.deepEqual(r.faults.filter((f) => /^[a-zA-Z]+[23]@/.test(f)), [], 'serious faults: ' + r.faults.join(', '));
    assert.ok(r.faults.length <= 1, 'more than one minor fault: ' + r.faults.join(', '));
  });
}
