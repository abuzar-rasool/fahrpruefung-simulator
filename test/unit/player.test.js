// Car physics (js/sim/player.js playerStep): the car must feel like a real compact car with automatic gearbox.
// playerStep gets a controls snapshot, so the tests press pedals and steer directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { P, playerReset, playerStep } from '../../js/sim/player.js';

const DT = 1 / 60;
const OPT = { trans: 'auto', isa: 0 };
function car(state = {}) { playerReset(0, 0, 0, 0); Object.assign(P, { hand: false, gear: 'D' }, state); P.sv = P.v; }
const drive = (seconds, ctl = {}) => { for (let i = 0; i < Math.round(seconds / DT); i++) playerStep(DT, OPT, ctl); };
const kmh = () => P.v * 3.6;

test('full throttle: 0 to 50 km/h in a realistic time for a compact car (4 to 10 s)', () => {
  car(); let t = 0; while (kmh() < 50 && t < 30) { drive(0.1, { gas: true }); t += 0.1; }
  assert.ok(t >= 4 && t <= 10, `took ${t.toFixed(1)} s`);
});

test('full brake from 50 km/h stops in 10 to 25 m (dry road)', () => {
  car({ v: 50 / 3.6 }); let n = 0; while (kmh() > 0.1 && n++ < 600) drive(DT, { brake: true, kick: true });
  assert.ok(P.x >= 10 && P.x <= 25, `stopped after ${P.x.toFixed(1)} m`);
});

test('steering right at speed turns the car to the right (heading increases), left to the left', () => {
  for (const [ctl, sign] of [[{ right: true }, 1], [{ left: true }, -1]]) {
    car({ v: 30 / 3.6 }); drive(1.5, { gas: true, ...ctl });
    assert.ok(sign * P.h > 0.1, `heading ${P.h.toFixed(2)}`);
  }
});

test('automatic gearbox: with no pedal pressed the car creeps forward at walking pace', () => {
  car(); drive(8);
  assert.ok(kmh() > 3 && kmh() < 10, `creep ${kmh().toFixed(1)} km/h`);
});

test('the handbrake holds the car', () => {
  car({ hand: true }); drive(4);
  assert.ok(kmh() < 0.5, `moved at ${kmh().toFixed(1)} km/h`);
});

test('reverse gear drives the car backwards', () => {
  car({ gear: 'R' }); drive(2, { gas: true });
  assert.ok(P.x < -0.5, 'did not move backwards');
});

// Manual gearbox: first gear, engine at idle
const MANUAL = { trans: 'manual', isa: 0 };
function manualCar(clutch) { car(); Object.assign(P, { gear: '1', mg: 1, clutch, rpm: 880, stalled: false }); }
const driveManual = (seconds, ctl = {}) => { for (let i = 0; i < Math.round(seconds / DT); i++) playerStep(DT, MANUAL, ctl); };

test('manual gearbox: dropping the clutch in first gear without gas stalls the engine', () => {
  manualCar(0); driveManual(2);
  assert.equal(P.stalled, true);
  assert.ok(kmh() < 3, 'the car must not drive off');
});

test('manual gearbox: revving first, then letting the clutch come up, moves off without stalling', () => {
  manualCar(1); driveManual(1, { gas: true, clutch: true });   // clutch down, revs up to about 3000 rpm
  driveManual(3, { gas: true });                                // let go of the clutch key: the pedal comes up steadily
  assert.equal(P.stalled, false);
  assert.ok(kmh() > 10, `only ${kmh().toFixed(1)} km/h`);
});

test('manual gearbox: after a stall, the clutch fully down restarts the engine', () => {
  manualCar(0); driveManual(2); assert.equal(P.stalled, true);
  driveManual(1, { clutch: true });
  assert.equal(P.stalled, false);
});
