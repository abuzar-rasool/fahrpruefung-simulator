import test from 'node:test';
import assert from 'node:assert/strict';
import { P, playerReset, playerStep } from '../../js/sim/player.js';

const DT = 1 / 60;
const OPT = { trans: 'auto', isa: 0 };
function car(state = {}) {
  playerReset(0, 0, 0, 0);
  Object.assign(P, { hand: false, gear: 'D' }, state);
  P.sv = P.v;
}
const drive = (seconds, ctl = {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) playerStep(DT, OPT, ctl);
};
const kmh = () => P.v * 3.6;

test('full throttle: 0 to 50 km/h in a realistic time for a compact car (4 to 10 s)', () => {
  car();
  let t = 0;
  while (kmh() < 50 && t < 30) {
    drive(0.1, { gas: true });
    t += 0.1;
  }
  assert.ok(t >= 4 && t <= 10, `took ${t.toFixed(1)} s`);
});

test('full brake from 50 km/h stops in 10 to 25 m (dry road)', () => {
  car({ v: 50 / 3.6 });
  let n = 0;
  while (kmh() > 0.1 && n++ < 600) drive(DT, { brake: true, kick: true });
  assert.ok(P.x >= 10 && P.x <= 25, `stopped after ${P.x.toFixed(1)} m`);
});

test('steering right at speed turns the car to the right (heading increases), left to the left', () => {
  for (const [ctl, sign] of [
    [{ right: true }, 1],
    [{ left: true }, -1],
  ]) {
    car({ v: 30 / 3.6 });
    drive(1.5, { gas: true, ...ctl });
    assert.ok(sign * P.h > 0.1, `heading ${P.h.toFixed(2)}`);
  }
});

test('automatic gearbox: with no pedal pressed the car creeps forward at walking pace', () => {
  car();
  drive(8);
  assert.ok(kmh() > 3 && kmh() < 10, `creep ${kmh().toFixed(1)} km/h`);
});

test('the handbrake holds the car', () => {
  car({ hand: true });
  drive(4);
  assert.ok(kmh() < 0.5, `moved at ${kmh().toFixed(1)} km/h`);
});

test('reverse gear drives the car backwards', () => {
  car({ gear: 'R' });
  drive(2, { gas: true });
  assert.ok(P.x < -0.5, 'did not move backwards');
});

const MANUAL = { trans: 'manual', isa: 0 };
function manualCar(clutch) {
  car();
  Object.assign(P, { gear: '1', mg: 1, clutch, rpm: 880, stalled: false });
}
const driveManual = (seconds, ctl = {}) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) playerStep(DT, MANUAL, ctl);
};

test('manual gearbox: dropping the clutch in first gear without gas stalls the engine', () => {
  manualCar(0);
  driveManual(2);
  assert.equal(P.stalled, true);
  assert.ok(kmh() < 3, 'the car must not drive off');
});

test('manual gearbox: revving first, then letting the clutch come up, moves off without stalling', () => {
  manualCar(1);
  driveManual(1, { gas: true, clutch: true });
  driveManual(3, { gas: true });
  assert.equal(P.stalled, false);
  assert.ok(kmh() > 10, `only ${kmh().toFixed(1)} km/h`);
});

test('manual gearbox: after a stall, the clutch fully down restarts the engine', () => {
  manualCar(0);
  driveManual(2);
  assert.equal(P.stalled, true);
  driveManual(1, { clutch: true });
  assert.equal(P.stalled, false);
});

test('a light brake holds automatic creep, and a light accelerator adds to pull-away', () => {
  for (const gear of ['D', 'R']) {
    car({ gear });
    drive(3, { pad: { brake: 0.2 } });
    assert.equal(P.sv, 0);
    drive(1);
    const creep = P.v;
    car({ gear });
    drive(1, { pad: { gas: 0.2 } });
    assert.ok(P.v > creep);
  }
});

test('hard braking in a wet bend shares tire grip with steering', () => {
  car({ v: 70 / 3.6, gearNo: 5 });
  let absInTurn = false;
  for (let i = 0; i < 90; i++) {
    playerStep(DT, { ...OPT, wet: true }, { pad: { wheel: true, steer: 0.65, brake: 1 } });
    const lateral = Math.abs(P.yawRate * P.v);
    assert.ok(Math.hypot(P.brakeDec, lateral) <= 6.61);
    if (P.abs && lateral > 2) absInTurn = true;
  }
  assert.equal(absInTurn, true);
});

test('wet emergency stops take more distance and stay stopped with the pedal held', () => {
  const distances = [false, true].map((wet) => {
    car({ v: 50 / 3.6, gearNo: 4 });
    for (let i = 0; i < 240; i++) playerStep(DT, { ...OPT, wet }, { brake: true, kick: true });
    assert.equal(P.sv, 0);
    return P.x;
  });
  assert.ok(distances[1] > distances[0] * 1.25);
});

test('the body leans out of a bend: a right-hand bend rolls the car to the left, a left-hand bend to the right', () => {
  for (const [ctl, sign] of [
    [{ right: true }, 1],
    [{ left: true }, -1],
  ]) {
    car({ v: 40 / 3.6 });
    drive(1.2, { gas: true, ...ctl });
    assert.ok(P.roll * sign > 0.005, `roll ${P.roll.toFixed(4)} rad`);
    assert.ok(Math.abs(P.roll) <= 0.035, 'roll stays within a few degrees');
  }
  car({ v: 40 / 3.6 });
  drive(2, { gas: true });
  assert.ok(Math.abs(P.roll) < 1e-3, 'no lean on a straight road');
});

test('weight moves to the front wheels when braking, so a braking car turns in more sharply than one on the gas', () => {
  const heading = (pedal) => {
    car({ v: 45 / 3.6 });
    drive(0.3, { right: true });
    const h0 = P.h;
    drive(0.5, { right: true, ...pedal });
    return P.h - h0;
  };
  assert.ok(heading({ brake: true }) > heading({ gas: true }));
});

const steerTo = (deg, seconds) => {
  for (let i = 0; i < Math.round(seconds / DT); i++)
    playerStep(DT, { ...OPT, wheelDeg: 900 }, { pad: { wheel: true, steer: deg / 450 } });
};
function indicating(side) {
  car({ v: 30 / 3.6 });
  P.ind = side;
}

test('a lane change keeps the indicator on: the wheel goes 75 degrees right, 75 degrees left, then back to centre', () => {
  indicating(1);
  steerTo(75, 0.6);
  steerTo(-75, 0.6);
  steerTo(0, 0.6);
  assert.equal(P.ind, 1);
});

test('small steering corrections keep the indicator on, also a 70 degree steer that the old 63 degree limit cancelled', () => {
  indicating(-1);
  for (const deg of [-20, 10, -30, 0, -70, 0]) steerTo(deg, 0.4);
  assert.equal(P.ind, -1);
});

test('a 90 degree turn turns the indicator off when the wheel comes back near the centre', () => {
  indicating(1);
  steerTo(90, 0.8);
  assert.equal(P.ind, 1, 'the indicator stays on while the wheel is still turned');
  steerTo(5, 0.6);
  assert.equal(P.ind, 0);
  indicating(-1);
  steerTo(-120, 0.8);
  steerTo(0, 0.6);
  assert.equal(P.ind, 0);
});

test('steering away from the indicated side does not turn the indicator off', () => {
  indicating(1);
  steerTo(-180, 0.8);
  steerTo(0, 0.6);
  assert.equal(P.ind, 1);
});
