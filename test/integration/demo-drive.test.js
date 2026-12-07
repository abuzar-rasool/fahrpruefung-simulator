import test from 'node:test';
import assert from 'node:assert/strict';
import { EX } from '../../js/sim/examiner.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { MAP } from '../../js/core/map.js';
import { busOn } from '../../js/core/events.js';
import { closuresOf } from '../../js/core/closures.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;
const signTraps = [];
busOn('signTrap', (d) => signTraps.push(d));
const runs = new Map();
function demoExam(seed, real = null) {
  const key = seed + '|' + real;
  if (!runs.has(key)) runs.set(key, driveDemo(seed, real));
  return runs.get(key);
}
function driveDemo(seed, real) {
  MAP.town = real;
  town(seed);
  startSimDrive('demo');
  signTraps.length = 0;
  const traps = Object.keys(closuresOf(MAP).traps).length;
  for (let i = 0; i < 60 * 2200 && EX.phase === 'drive' && !EX.crash && AP.on; i++) driveStep(DT, {}, null);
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

const DRIVES = [
  [7, null],
  [21, null],
  [43051, null],
  [7, 'offenbach'],
  [7, 'hanau'],
];
for (const [seed, real] of DRIVES) {
  test(`demonstration drive, ${real || 'town'} ${seed}: finishes the whole exam route without a serious fault or a crash`, () => {
    const r = demoExam(seed, real);
    assert.equal(r.crash, null, 'crash: ' + r.crash);
    assert.equal(r.phase, 'done', `route not finished after ${r.t} s (${r.left} steps left)`);
    assert.ok(r.km > 5, 'route too short: ' + r.km.toFixed(1) + ' km');
    assert.deepEqual(
      r.faults.filter((f) => /^[a-zA-Z]+[23]@/.test(f)),
      [],
      'serious faults: ' + r.faults.join(', '),
    );
    assert.ok(r.faults.length <= 1, 'more than one minor fault: ' + r.faults.join(', '));
  });
}

test('the demonstration driver passes every sign trap without entering the closed road', () => {
  let met = 0;
  for (const [seed, real] of DRIVES) {
    const r = demoExam(seed, real);
    assert.equal(r.signTraps.length, r.traps, (real || 'town') + ' ' + seed + ': every trap on the route was met');
    for (const t of r.signTraps) assert.equal(t.result, 'obeyed', (real || 'town') + ' ' + seed + ' ' + t.sign);
    met += r.signTraps.length;
  }
  assert.ok(met >= DRIVES.length, met + ' traps met');
});
