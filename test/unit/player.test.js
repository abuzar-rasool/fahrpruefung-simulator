import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, P, WHEEL_MAX, playerAction, playerReset, playerStep } from '../../js/sim/player.js';

const DT = 1 / 60;
const OPT = { trans: 'auto' };
function car(state = {}) {
  playerReset(0, 0, 0, 0);
  Object.assign(P, { hand: false, gear: 'D' }, state);
  P.sv = P.v;
}
const drive = (seconds, ctl = {}, opt = OPT) => {
  for (let i = 0; i < Math.round(seconds / DT); i++) playerStep(DT, opt, ctl);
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

const MANUAL = { trans: 'manual' };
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

function cruise(seconds, speed, ctl = {}, opt = OPT, each = () => {}) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    P.sv = P.v = speed;
    playerStep(DT, opt, ctl);
    each(i * DT);
  }
}
const lateral = () => Math.abs(P.v * P.yawRate);
const degrees = (rad) => (rad * 180) / Math.PI;

test('a held steer key never corners harder than 4.1 m/s2 between 20 and 140 km/h, so steering alone cannot cause the cornering-speed fault', () => {
  for (let speed = 20; speed <= 140; speed += 10) {
    car({ v: speed / 3.6 });
    let worst = 0;
    cruise(4, speed / 3.6, { right: true }, OPT, () => (worst = Math.max(worst, lateral())));
    assert.ok(worst <= 4.1, `${speed} km/h: ${worst.toFixed(2)} m/s2`);
    assert.ok(worst >= 3.6, `${speed} km/h: only ${worst.toFixed(2)} m/s2`);
  }
});

test('a held steer key with the brake key added never corners harder than 4.1 m/s2 up to 140 km/h', () => {
  const brakings = [];
  for (const from of [0.3, 1, 2]) for (const kick of [false, true]) brakings.push({ from, kick });
  for (let speed = 20; speed <= 140; speed += 10)
    for (const { from, kick } of brakings)
      for (const held of [false, true]) {
        car({ v: speed / 3.6 });
        let worst = 0;
        for (let i = 0; i < Math.round(4 / DT) && P.v > 0.5; i++) {
          if (held) P.sv = P.v = speed / 3.6;
          const braking = i * DT >= from;
          playerStep(DT, OPT, { right: true, brake: braking, kick: kick && braking });
          worst = Math.max(worst, lateral());
        }
        const how = `${speed} km/h, ${kick ? 'Shift-' : ''}brake from ${from} s${held ? ', speed held' : ''}`;
        assert.ok(worst <= 4.1, `${how}: ${worst.toFixed(2)} m/s2`);
      }
});

test('from straight ahead, a held steer key reaches full lock in under 1.2 s at 10 km/h', () => {
  car({ v: 10 / 3.6 });
  cruise(1.2, 10 / 3.6, { left: true });
  assert.ok(P.wheel <= -WHEEL_MAX + 1e-6, `wheel at ${(P.wheel / -WHEEL_MAX).toFixed(2)} of full lock`);
});

test('at 10 km/h full lock turns the car inside an 11 m kerb-to-kerb circle', () => {
  car({ v: 10 / 3.6 });
  cruise(4, 10 / 3.6, { right: true });
  const rearAxleRadius = P.v / P.yawRate;
  const circle = 2 * Math.hypot(rearAxleRadius + 0.78, CAR.L);
  assert.ok(circle < 11 && circle > 10, `${circle.toFixed(2)} m`);
});

test('a 0.1 s tap at 50 km/h changes the heading by less than 0.3 degrees and the wheel is centred again within 0.5 s', () => {
  car({ v: 50 / 3.6 });
  cruise(0.1, 50 / 3.6, { right: true });
  cruise(0.5, 50 / 3.6);
  assert.equal(P.wheel, 0);
  cruise(2, 50 / 3.6);
  assert.ok(P.h > 0.0005 && degrees(P.h) < 0.3, `${degrees(P.h).toFixed(2)} degrees`);
});

test('after a full-lock turn at 12 km/h, releasing the key adds less than 20 degrees of heading', () => {
  car({ v: 12 / 3.6 });
  cruise(1.6, 12 / 3.6, { right: true });
  assert.ok(P.wheel > WHEEL_MAX - 0.01);
  const atRelease = P.h;
  cruise(4, 12 / 3.6);
  assert.equal(P.wheel, 0);
  assert.ok(degrees(P.h - atRelease) < 20, `${degrees(P.h - atRelease).toFixed(1)} degrees`);
});

test('at a standstill the steering wheel stays where the driver left it', () => {
  car({ hand: true });
  drive(1, { right: true });
  const left = P.wheel;
  assert.ok(left > 2);
  drive(3);
  assert.equal(P.wheel, left);
});

test('holding the brake key from 30 km/h stops the car without an emergency jolt (final deceleration under 4 m/s2) in under 10 m', () => {
  car({ v: 30 / 3.6 });
  let last = 0;
  let n = 0;
  while (P.v > 0 && n++ < 600) {
    last = -P.acc;
    drive(DT, { brake: true });
  }
  assert.equal(P.v, 0);
  assert.ok(last < 4, `stopped with ${last.toFixed(1)} m/s2`);
  assert.ok(P.x < 10, `stopped after ${P.x.toFixed(1)} m`);
});

test('brake key with Shift from 50 km/h still stops in 10 to 13 m', () => {
  car({ v: 50 / 3.6 });
  let n = 0;
  while (P.v > 0 && n++ < 600) drive(DT, { brake: true, kick: true });
  assert.ok(P.x >= 10 && P.x <= 13, `stopped after ${P.x.toFixed(1)} m`);
});

test('on the command for the emergency stop the plain brake key is a full stamp on the pedal', () => {
  car({ v: 30 / 3.6 });
  drive(0.3, { brake: true }, { ...OPT, emergencyStop: true });
  assert.ok(P.brakeIn >= 0.95, `pedal at ${P.brakeIn.toFixed(2)}`);
  let n = 0;
  while (P.v > 0 && n++ < 600) drive(DT, { brake: true }, { ...OPT, emergencyStop: true });
  assert.ok(P.x < 7, `stopped after ${P.x.toFixed(1)} m`);
  assert.equal(P.brakeIn, 1);
});

test('at 100 km/h a held steer key can follow a 250 m bend', () => {
  car({ v: 100 / 3.6 });
  cruise(3, 100 / 3.6, { right: true });
  assert.ok(P.v / P.yawRate < 250, `tightest radius ${(P.v / P.yawRate).toFixed(0)} m`);
});

test('a stick or touch pad at full deflection corners at 5 to 5.6 m/s2 in town, with room for a swerve but no spin', () => {
  for (const speed of [30, 50]) {
    car({ v: speed / 3.6 });
    cruise(3, speed / 3.6, { pad: { steer: 1 } });
    assert.ok(lateral() > 5 && lateral() < 5.6, `${speed} km/h: ${lateral().toFixed(2)} m/s2`);
  }
});

test('from 90 km/h a stick, touch pad or mouse at full deflection stays under 4.1 m/s2, also while braking, and gets gentler with speed', () => {
  const inputs = [
    { name: 'stick', opt: OPT, ctl: (brake) => ({ pad: { steer: 1, brake } }) },
    { name: 'mouse', opt: { ...OPT, mouse: true }, ctl: (brake) => ({ mouseX: 1, brake: brake > 0 }) },
  ];
  for (const { name, opt, ctl } of inputs) {
    let before = Infinity;
    for (const speed of [90, 100, 110, 120, 130, 140, 180]) {
      car({ v: speed / 3.6 });
      let worst = 0;
      cruise(4, speed / 3.6, ctl(0), opt, () => (worst = Math.max(worst, lateral())));
      const steady = lateral();
      cruise(2, speed / 3.6, ctl(1), opt, () => (worst = Math.max(worst, lateral())));
      assert.ok(worst <= 4.1, `${name} at ${speed} km/h: ${worst.toFixed(2)} m/s2`);
      assert.ok(steady < before, `${name} at ${speed} km/h: ${steady.toFixed(2)} m/s2, not gentler than below`);
      before = steady;
    }
  }
});

test('at Autobahn speed a stick at full deflection turns the wheel no further than the old stick target did', () => {
  const oldTarget = (speed) => Math.min(WHEEL_MAX, CAR.ratio * Math.atan((CAR.L * 7) / (speed * speed)) * 1.3);
  for (const speed of [100, 120, 130, 140, 160, 180]) {
    car({ v: speed / 3.6 });
    cruise(4, speed / 3.6, { pad: { steer: 1 } });
    assert.ok(P.wheel <= oldTarget(speed / 3.6), `${speed} km/h: ${P.wheel.toFixed(3)} rad`);
  }
});

const LANE = { ...OPT, laneHeading: 0 };

test('with no key pressed at 50 km/h a 1 degree heading error fades and the car stays within 0.3 m of its line for 10 s', () => {
  car({ v: 50 / 3.6, h: Math.PI / 180 });
  let widest = 0;
  cruise(10, 50 / 3.6, {}, LANE, () => (widest = Math.max(widest, Math.abs(P.z))));
  assert.ok(Math.abs(degrees(P.h)) < 0.02, `still ${degrees(P.h).toFixed(3)} degrees off`);
  assert.ok(widest < 0.3, `drifted ${widest.toFixed(2)} m`);
  car({ v: 50 / 3.6, h: Math.PI / 180 });
  cruise(10, 50 / 3.6);
  assert.ok(Math.abs(P.z) > 2, 'without a lane to follow the car keeps its heading');
});

test('the stabiliser never moves the car towards the lane centre', () => {
  car({ v: 50 / 3.6, z: 1.2 });
  cruise(10, 50 / 3.6, {}, LANE);
  assert.ok(Math.abs(P.z - 1.2) < 0.005, `moved to ${P.z.toFixed(3)} m`);
  assert.equal(P.wheel, 0);
});

test('the stabiliser leaves a car alone that points more than 0.1 rad away from the lane, so drifting out of the lane stays a fault', () => {
  car({ v: 50 / 3.6, h: 0.12 });
  cruise(3, 50 / 3.6, {}, LANE);
  assert.equal(P.wheel, 0);
  assert.ok(Math.abs(P.h - 0.12) < 1e-9);
});

test('the stabiliser gives way to the driver: a held key steers as far with a lane to follow as without', () => {
  const heading = (opt) => {
    car({ v: 50 / 3.6 });
    cruise(1, 50 / 3.6, { right: true }, opt);
    return P.h;
  };
  assert.equal(heading(LANE), heading(OPT));
});

test('the stabiliser is weak: it never steers harder than 0.7 m/s2 and stays off below 14 km/h and in reverse', () => {
  car({ v: 50 / 3.6, h: 0.09 });
  let worst = 0;
  cruise(3, 50 / 3.6, {}, LANE, () => (worst = Math.max(worst, lateral())));
  assert.ok(worst > 0.3 && worst < 0.7, `${worst.toFixed(2)} m/s2`);
  car({ v: 3.5, h: 0.05 });
  cruise(3, 3.5, {}, LANE);
  assert.ok(Math.abs(P.h - 0.05) < 1e-9);
  car({ v: 5, h: 0.05, gear: 'R' });
  cruise(2, -5, {}, LANE);
  assert.equal(P.wheel, 0);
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

test('after a real turn the indicator goes off when the wheel comes back near the centre', () => {
  indicating(1);
  steerTo(90, 2);
  assert.equal(P.ind, 1, 'the indicator stays on while the wheel is still turned');
  steerTo(5, 0.6);
  assert.equal(P.ind, 0);
  indicating(-1);
  steerTo(-120, 1.6);
  steerTo(0, 0.6);
  assert.equal(P.ind, 0);
});

test('holding the gas key in reverse stays at walking pace, below the 8.5 km/h that the examiner calls too fast', () => {
  const top = (ctl) => {
    playerReset(0, 0, 0, 0);
    Object.assign(P, { gear: 'R', hand: false });
    let fastest = 0;
    for (let i = 0; i < 12 / DT; i++) {
      playerStep(DT, { trans: 'auto' }, ctl);
      fastest = Math.max(fastest, -P.sv * 3.6);
    }
    return fastest;
  };
  const key = top({ gas: true });
  assert.ok(key > 6 && key < 8, key.toFixed(1) + ' km/h with the key');
  assert.ok(top({ gas: true, kick: true }) > 12, 'full throttle is still faster');
});

test('steering away from the indicated side does not turn the indicator off', () => {
  indicating(1);
  steerTo(-180, 0.8);
  steerTo(0, 0.6);
  assert.equal(P.ind, 1);
});

test('automatic shifts progressively unload and restore torque', () => {
  car();
  let last = 0;
  let jerk = 0;
  for (let i = 0; i < 420; i++) {
    drive(DT, { gas: true });
    jerk = Math.max(jerk, Math.abs(P.acc - last) / DT);
    last = P.acc;
  }
  assert.ok(P.gearNo > 1);
  assert.ok(jerk < 24, 'peak jerk ' + jerk);
});
test('normal brake eases to a hold and overrides the accelerator', () => {
  car({ v: 50 / 3.6 });
  let before = Infinity;
  for (let i = 0; i < 240; i++) {
    drive(DT, { gas: true, brake: true });
    if (P.v < 1.5) {
      assert.ok(P.brakeDec <= before + 0.01);
      before = P.brakeDec;
    }
  }
  assert.equal(P.v, 0);
  assert.equal(P.throttle, 0);
  assert.ok(P.brakeDec > 0 && P.brakeDec < 1.3);
});

test('holding W softens the pedal near the sign and keeps accelerating past it without Shift', () => {
  for (const speedLimit of [10, 30, 50, 70, 100, 130]) {
    const opt = { ...OPT, speedLimit };
    car({ v: (speedLimit - 10) / 3.6 });
    let peak = 0;
    for (let i = 0; i < 900 && kmh() < speedLimit; i++) {
      drive(DT, { gas: true }, opt);
      peak = Math.max(peak, P.throttle);
      assert.equal(P.brakeIn, 0);
    }
    assert.ok(kmh() >= speedLimit, 'stuck below ' + speedLimit);
    if (speedLimit === 30 || speedLimit === 50) assert.ok(P.throttle < peak * 0.55);
    const atSign = kmh();
    drive(2, { gas: true }, opt);
    assert.ok(kmh() > atSign + 0.8 && kmh() < atSign + 4.5, 'speed after passing ' + speedLimit + ' was ' + kmh());
    assert.equal(P.brakeIn, 0);
    const after = kmh();
    drive(1, {}, opt);
    assert.ok(kmh() < after);
  }
});

test('a lower posted limit changes pedal pressure smoothly and leaves braking to the driver', () => {
  car({ v: 35 / 3.6 });
  drive(1.5, { gas: true }, { ...OPT, speedLimit: 70 });
  const pedal = P.throttle;
  const before = kmh();
  drive(DT, { gas: true }, { ...OPT, speedLimit: 30 });
  assert.ok(P.throttle < pedal && P.throttle > pedal - 0.05);
  drive(1, { gas: true }, { ...OPT, speedLimit: 30 });
  assert.ok(kmh() > before && P.throttle > 0 && P.throttle < pedal);
  assert.equal(P.brakeIn, 0);
  drive(1, { gas: true }, { ...OPT, speedLimit: 70 });
  assert.ok(P.throttle > 0.4);
});

test('Shift, analog pedals, reverse and unrestricted roads keep normal throttle response', () => {
  for (const ctl of [{ gas: true, kick: true }, { pad: { gas: 0.8 } }, { gas: true }]) {
    const sample = (speedLimit, gear) => {
      car({ gear });
      drive(6, ctl, { ...OPT, speedLimit });
      return P.sv;
    };
    const reference = sample(null, 'D');
    assert.equal(sample(Infinity, 'D'), reference);
    assert.equal(sample(10, 'R'), sample(null, 'R'));
    if (ctl.kick || ctl.pad) assert.equal(sample(10, 'D'), reference);
    else assert.ok(sample(10, 'D') < reference);
  }
});
test('a normal key press brings in power smoothly and braking cuts drive promptly', () => {
  car();
  drive(0.2, { gas: true });
  assert.ok(P.acc < 1 && P.acc > 0);
  drive(1.8, { gas: true });
  drive(0.1, { gas: true, brake: true });
  assert.ok(P.acc < -1.5 && P.driveForce === 0);
  car({ v: 50 / 3.6 });
  drive(3, { brake: true });
  assert.equal(P.v, 0);
  assert.ok(P.x > 14 && P.x < 16.5);
});

test('at forward walking pace releasing full lock centres the wheel within 1.8 s, while slow reverse keeps steering lock', () => {
  car({ gear: 'D', v: 1 });
  P.sv = 1;
  P.wheel = WHEEL_MAX;
  cruise(1.8, 1, {});
  assert.equal(P.wheel, 0, `D still at ${P.wheel.toFixed(2)} rad`);
  car({ gear: 'R', v: 0.5 });
  P.sv = -0.5;
  P.wheel = WHEEL_MAX;
  cruise(1.0, -0.5, {});
  assert.ok(P.wheel > WHEEL_MAX * 0.65, `reverse lock unwound too fast to ${P.wheel.toFixed(2)} rad`);
});

test('pressing the opposite steering key unwinds full lock back past centre faster than releasing alone', () => {
  car({ v: 10 / 3.6 });
  P.wheel = WHEEL_MAX;
  cruise(1.2, 10 / 3.6, { left: true });
  assert.ok(P.wheel <= 0.1, `wheel still ${P.wheel.toFixed(2)} rad`);
  assert.ok(P.wheel > -3, `overshot to ${P.wheel.toFixed(2)} rad`);
});

test('keyboard braking to a stop in automatic engages auto-hold until gas, gear change, handbrake or manual', () => {
  car({ v: 15 / 3.6 });
  drive(2.5, { brake: true });
  assert.equal(P.v, 0);
  assert.equal(P.autoHold, true);
  drive(3, {});
  assert.equal(P.v, 0);
  assert.equal(P.autoHold, true);
  P.gear = 'R';
  drive(0.1, {});
  assert.equal(P.autoHold, false);
  car({ v: 15 / 3.6 });
  drive(2.5, { brake: true });
  assert.equal(P.autoHold, true);
  drive(1, { gas: true });
  assert.equal(P.autoHold, false);
  assert.ok(P.v > 0.5);
  car({ v: 15 / 3.6 });
  drive(2.5, { pad: { brake: 0.6 } });
  assert.equal(P.autoHold, false);
  car({ gear: 'R', v: 2 });
  P.sv = -2;
  drive(2, { brake: true });
  assert.equal(P.v, 0);
  assert.equal(P.autoHold, false);
  car({ gear: 'D', v: 2 });
  drive(2, { brake: true }, { ...OPT, inTask: true });
  assert.equal(P.v, 0);
  assert.equal(P.autoHold, false);
});

test('reverse automatic creep stays calmer than forward creep', () => {
  car({ gear: 'D' });
  drive(6);
  const forward = kmh();
  car({ gear: 'R' });
  drive(6);
  const reverse = kmh();
  assert.ok(reverse > 2 && reverse < 5.5, `reverse creep ${reverse.toFixed(1)} km/h`);
  assert.ok(reverse < forward, `reverse ${reverse.toFixed(1)} not calmer than forward ${forward.toFixed(1)}`);
});

test('an idle gamepad does not cancel keyboard corner throttle easing and kerb contact does not jump to full throttle', () => {
  const idlePad = { steer: null, gas: null, brake: null, clutch: null, wheel: false, look: null };
  car({ v: 6 });
  drive(1.2, { gas: true, pad: idlePad }, { ...OPT, turnLoad: 3 });
  const withIdlePad = P.throttle;
  car({ v: 6 });
  drive(1.2, { gas: true }, { ...OPT, turnLoad: 3 });
  assert.equal(withIdlePad, P.throttle);
  car({ v: 1 });
  drive(0.8, { gas: true }, { ...OPT, speedLimit: 30, kerb: 0.3 });
  assert.ok(P.throttle < 0.7, `kerb surge to ${P.throttle.toFixed(2)}`);
});

test('pressing gas in automatic releases the handbrake outside basic tasks, while idle handbrake still holds', () => {
  car({ hand: true });
  drive(0.5, { gas: true });
  assert.equal(P.hand, false);
  assert.ok(P.v > 0.2);
  car({ hand: true });
  drive(0.5, { gas: true }, { ...OPT, inTask: true });
  assert.equal(P.hand, true);
  assert.equal(P.v, 0);
});

test('optional cruise control holds the speed limit hands-free, yields to gas, and cancels on brake', () => {
  car({ v: 30 / 3.6 });
  playerAction('cruise');
  assert.equal(P.cruise, true);
  drive(4, {}, { ...OPT, speedLimit: 30 });
  assert.ok(kmh() > 29 && kmh() < 31, `cruise drifted to ${kmh().toFixed(1)}`);
  const beforeGas = kmh();
  drive(1.5, { gas: true }, { ...OPT, speedLimit: 30 });
  assert.ok(kmh() > beforeGas + 0.5, 'gas did not accelerate past cruise');
  drive(0.2, { brake: true }, { ...OPT, speedLimit: 30 });
  assert.equal(P.cruise, false);
});

test('in a town corner at 10 km/h a held steer key reaches 90% of its turn rate within 0.9 s, so the car answers the key', () => {
  car({ v: 10 / 3.6 });
  cruise(3, 10 / 3.6, { right: true });
  const settled = P.yawRate;
  car({ v: 10 / 3.6 });
  let t = 0;
  while (P.yawRate < settled * 0.9 && t < 3) {
    cruise(DT, 10 / 3.6, { right: true });
    t += DT;
  }
  assert.ok(t < 0.9, `took ${t.toFixed(2)} s`);
});

test('a firm stop dips the nose and rocks back once, a stop with the brake eased off barely moves the car', () => {
  const rock = (ease) => {
    car({ v: 30 / 3.6 });
    let dip = 0;
    let back = 0;
    for (let i = 0; i < 600; i++) {
      const pedal = ease && P.v < 1.2 ? 0.16 : 0.55;
      playerStep(DT, OPT, { pad: { brake: pedal } });
      dip = Math.min(dip, P.pitch);
      if (!P.v) back = Math.max(back, P.pitch);
    }
    assert.equal(P.v, 0);
    assert.ok(Math.abs(P.pitch) < 1e-4, 'the car settles level');
    return { dip, back };
  };
  const firm = rock(false);
  const eased = rock(true);
  assert.ok(firm.dip < -0.008 && firm.dip > -0.04, `dip ${firm.dip}`);
  assert.ok(firm.back > 0.001 && firm.back < 0.012, `rocks back ${firm.back}`);
  assert.ok(eased.back < firm.back * 0.5, `eased ${eased.back} against ${firm.back}`);
});
