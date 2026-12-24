import test from 'node:test';
import assert from 'node:assert/strict';
import { headTurn, ownLean, trafficLean } from '../../js/render/car-lean.js';
import { newBody } from '../../js/sim/suspension.js';

const DT = 1 / 60;

function watch(v, seconds, change, dist2 = 100) {
  const seen = [];
  for (let i = 0; i < seconds / DT; i++) {
    change(v, i * DT);
    seen.push({ ...trafficLean(v, i * DT, 0, dist2) });
  }
  return seen;
}
const braking = (v) => (v.v = Math.max(0, v.v - 6 * DT));

test('a car near you dips its nose when it brakes, rocks back and stands level, a bus dips less', () => {
  const car = watch({ type: 'car', v: 10, h: 0 }, 6, braking);
  const bus = watch({ type: 'bus', v: 10, h: 0 }, 6, braking);
  const dip = (seen) => -Math.min(...seen.map((b) => b.pitch));
  assert.ok(dip(car) > 0.015 && dip(car) < 0.04, `car ${dip(car)}`);
  assert.ok(dip(bus) > 0.004 && dip(bus) < dip(car), `bus ${dip(bus)}`);
  assert.ok(Math.max(...car.map((b) => b.pitch)) > 0.003);
  assert.ok(Math.abs(car.at(-1).pitch) < 1e-3);
});

test('a car near you leans out of a bend', () => {
  const right = watch({ type: 'car', v: 8, h: 0 }, 2, (v) => (v.h += 0.4 * DT));
  assert.ok(right.at(-1).roll > 0.01, 'a right-hand bend leans it to the left');
});

test('far cars, parked cars, cyclists and people do not move on springs', () => {
  for (const [v, dist2] of [
    [{ type: 'car', v: 10, h: 0 }, 80 * 80],
    [{ type: 'car', v: 10, h: 0, parked: true }, 100],
    [{ type: 'bike', v: 5, h: 0 }, 100],
    [{ type: 'ped', v: 1, h: 0 }, 100],
  ])
    assert.ok(watch(v, 1, braking, dist2).every((b) => !b.pitch && !b.roll && !b.heave));
});

test('a car that is put somewhere else or comes back into view starts level', () => {
  const v = { type: 'car', v: 10, h: 0 };
  watch(v, 1, braking);
  const later = trafficLean(v, 30, 0, 100);
  assert.equal(later.pitch, 0);
});

test('the driver sees less than half of the movement of the car, and a level horizon in the calm view', () => {
  const body = Object.assign(newBody(), { pitch: -0.03, roll: 0.02 });
  for (const yaw of [0, 0.8, -1.2]) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const horizon = (calm) => {
      const { pitch, roll } = ownLean(body, 0, calm);
      const head = headTurn({ pitch, roll }, yaw, calm);
      return [pitch * c - roll * s + head.x, roll * c + pitch * s + head.z].map(Math.abs);
    };
    const whole = [body.pitch * c - body.roll * s, body.roll * c + body.pitch * s].map(Math.abs);
    horizon(false).forEach((a, k) => assert.ok(a > 0 && a < whole[k] / 2));
    horizon(true).forEach((a) => assert.ok(a < 1e-9));
  }
  assert.ok(Math.abs(ownLean(body, 0, true).pitch) < 0.01, 'the car itself moves less, too');
});
