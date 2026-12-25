import test from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from '../../js/data/cities.js';
import { P, WHEEL_MAX, playerReset, playerStep } from '../../js/sim/player.js';
import { driveAllMoves, openTownForKeys } from '../helpers/key-moves.js';

const DT = 1 / 60;
const LEFT = { left: true, keySteer: true };
const RIGHT = { right: true, keySteer: true };
const KEEPS_HEADING = { keySteer: true };

function carAt(kmh, gear = 'D') {
  playerReset(0, 0, 0, kmh / 3.6);
  Object.assign(P, { hand: false, gear });
}

function steer(frames, kmh, ctl, opt = {}) {
  for (let i = 0; i < frames; i++) {
    P.v = kmh / 3.6;
    P.sv = P.gear === 'R' ? -P.v : P.v;
    playerStep(DT, { trans: 'auto', ...opt }, ctl);
  }
}

function framesToStraight(kmh, share, ctl, opt) {
  carAt(kmh);
  steer(200, kmh, RIGHT, opt);
  P.wheel *= share;
  let frames = 0;
  while (P.wheel > 0.04 && frames < 600) {
    steer(1, kmh, ctl, opt);
    frames++;
  }
  return frames;
}

function shortPress(kmh, seconds, opt) {
  carAt(kmh);
  steer(Math.round(seconds / DT), kmh, RIGHT, opt);
  steer(180, kmh, KEEPS_HEADING, { ...opt, laneHeading: 0 });
  return P.z;
}

test('the opposite key straightens the wheel never slower than letting go, at every speed and steering strength', () => {
  for (const sens of [0.5, 1, 1.6])
    for (let kmh = 3; kmh <= 130; kmh += kmh < 50 ? 1 : 10)
      for (const share of [0.25, 0.5, 0.75, 1]) {
        const alone = framesToStraight(kmh, share, {}, { sens });
        const opposite = framesToStraight(kmh, share, LEFT, { sens });
        assert.ok(
          opposite <= alone + 1,
          `${kmh} km/h, strength ${sens}, ${share} of the turn: ${opposite} frames, letting go ${alone}`,
        );
      }
});

test('from 10 to 17 km/h the opposite key does not throw the wheel far past the middle', () => {
  for (let kmh = 10; kmh <= 17; kmh++) {
    carAt(kmh);
    steer(200, kmh, RIGHT);
    const lock = P.wheel;
    steer(72, kmh, LEFT);
    assert.ok(P.wheel <= 0.1, `${kmh} km/h: still ${P.wheel.toFixed(2)} rad`);
    assert.ok(P.wheel > -3, `${kmh} km/h: from ${lock.toFixed(1)} to ${P.wheel.toFixed(2)} rad`);
  }
});

test('parking and reversing keep the lock when the player lets go, and the opposite key steers at its old pace', () => {
  for (const [gear, opt] of [
    ['R', {}],
    ['D', { inTask: true }],
  ]) {
    carAt(5, gear);
    P.wheel = WHEEL_MAX;
    steer(30, 5, {}, opt);
    assert.ok(P.wheel > WHEEL_MAX * 0.6, `${gear}: let go, ${P.wheel.toFixed(2)} rad`);
    P.wheel = WHEEL_MAX;
    steer(30, 5, LEFT, opt);
    assert.ok(P.wheel > 3 && P.wheel < 5, `${gear}: opposite key, ${P.wheel.toFixed(2)} rad`);
  }
});

test('the steering changes gently with the speed: 1 km/h more never feels like another car', () => {
  const wheelAfterShortPress = (kmh) => {
    carAt(kmh);
    steer(9, kmh, RIGHT);
    return P.wheel;
  };
  for (let kmh = 8; kmh < 130; kmh++) {
    const slower = wheelAfterShortPress(kmh);
    const faster = wheelAfterShortPress(kmh + 1);
    assert.ok(Math.abs(faster / slower - 1) < 0.12, `${kmh} km/h: ${slower.toFixed(2)}, then ${faster.toFixed(2)} rad`);
    const back = framesToStraight(kmh, 1, {}) - framesToStraight(kmh + 1, 1, {});
    assert.ok(Math.abs(back) <= 5, `${kmh} km/h: straight ${back} frames sooner at 1 km/h more`);
  }
});

test('one short press corrects the place in the lane and stays calm on the Autobahn, dry and wet', () => {
  for (const wet of [false, true])
    for (const kmh of [30, 50, 80, 100, 130]) {
      const tap = shortPress(kmh, 0.1, { wet });
      const press = shortPress(kmh, 0.2, { wet });
      assert.ok(tap > 0.02 && tap < 0.1, `${kmh} km/h: a tap moves the car ${tap.toFixed(3)} m`);
      assert.ok(press > 0.12 && press < 0.35, `${kmh} km/h: a short press moves the car ${press.toFixed(3)} m`);
      if (kmh >= 100) assert.ok(press < 0.18, `${kmh} km/h: ${press.toFixed(3)} m is nervous`);
    }
});

test('the wheel turns alike with the automatic and the manual gearbox', () => {
  const wheelsWith = (trans) => {
    carAt(30);
    const wheels = [];
    for (const ctl of [RIGHT, LEFT, {}, RIGHT, {}]) {
      steer(12, 30, ctl, { trans });
      wheels.push(P.wheel);
    }
    return wheels;
  };
  assert.deepEqual(wheelsWith('manual'), wheelsWith('auto'));
});

for (const { id } of CITIES)
  test(`${id}: learners with keys hold the lane, drive bends and pass a parked car, and seldom touch the kerb`, () => {
    openTownForKeys(id);
    const { moves, kerbTouchesPerMinute, shareOutsideTheLane } = driveAllMoves();
    assert.ok(moves > 100, `${moves} moves`);
    assert.ok(kerbTouchesPerMinute < 4.5, `${kerbTouchesPerMinute.toFixed(1)} kerb touches a minute`);
    assert.ok(shareOutsideTheLane < 0.05, `${(100 * shareOutsideTheLane).toFixed(1)} % of the time outside the lane`);
  });

for (const [sens, touches, outside] of [
  [0.5, 5, 0.08],
  [1.6, 4, 0.04],
])
  test(`the same moves stay easy with the steering strength at ${sens}`, () => {
    openTownForKeys(CITIES[0].id);
    const run = driveAllMoves(sens);
    assert.ok(run.kerbTouchesPerMinute < touches, `${run.kerbTouchesPerMinute.toFixed(1)} kerb touches a minute`);
    assert.ok(run.shareOutsideTheLane < outside, `${(100 * run.shareOutsideTheLane).toFixed(1)} % outside the lane`);
  });
