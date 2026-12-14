import test from 'node:test';
import assert from 'node:assert/strict';
import { beginSweep, contactTime, crossingDuringStep, stopAtImpact } from '../../js/sim/contact.js';
const body = (x, z, h = 0) => ({ x, z, h, len: 4.3, wid: 1.8, v: 5, sv: 5 });
const traffic = (...veh) => ({ veh, ab: [], peds: [] });

test('bumper contact stops the vehicle at the first contact point, including in reverse', () => {
  for (const sign of [-1, 1]) {
    const p = body(0, 0);
    const parked = body(4.5 * sign, 0);
    const frame = beginSweep(p, traffic());
    p.x = 0.65 * sign;
    const t = contactTime(p, parked, frame);
    assert.ok(t > 0 && t < 1);
    stopAtImpact(p, frame, t);
    assert.ok(Math.abs(p.x * sign - 0.245) < 1e-6);
    assert.equal(p.v, 0);
    assert.equal(p.sv, 0);
  }
});
test('side clearance, a glancing corner, perpendicular contact and stacked roads are distinct', () => {
  const p = body(0, 0);
  assert.equal(contactTime(p, body(1.2, 1.81)), Infinity);
  assert.equal(contactTime(p, body(4.24, 1.74)), Infinity);
  assert.equal(contactTime(p, body(1.7, 1.68)), 0);
  assert.equal(contactTime(p, body(2.94, 0, Math.PI / 2)), 0);
  assert.equal(contactTime(p, { ...body(0, 0), lv: 1 }), Infinity);
  assert.equal(contactTime(p, { x: 2.17, z: 0, hl: 0.03, hw: 2, c: 1, s: 0 }), Infinity);
});
test('sweeping both vehicles catches a crossing between disjoint frames without connecting teleports', () => {
  const p = body(0, 0);
  const b = { ...body(0, -2, Math.PI / 2), len: 1.8, wid: 0.6, type: 'bike' };
  const f = beginSweep(p, traffic(b));
  b.z = 2;
  assert.equal(contactTime(p, b), Infinity);
  assert.ok(contactTime(p, b, f) < 0.2);
  b.z = 6;
  assert.equal(contactTime(p, b, f), Infinity);
});
test('a moving pedestrian and a rotated thin barrier use the same sweep', () => {
  const p = body(0, 0);
  const person = { type: 'ped', x: 2.6, z: 0 };
  const frame = beginSweep(p, traffic(person));
  p.x = 0.6;
  const barrier = { x: 2.55, z: 0, hl: 2, hw: 0.03, c: 0, s: 1 };
  assert.ok(contactTime(p, person, frame) < contactTime(p, barrier, frame));
  assert.ok(contactTime(p, barrier, frame) < 1);
});

test('both moving cars are shown at the same instant of bumper contact', () => {
  const p = body(0, 0);
  const other = body(4.5, 0, Math.PI);
  const frame = beginSweep(p, traffic(other));
  p.x += 0.3;
  other.x -= 0.2;
  const t = contactTime(p, other, frame);
  stopAtImpact(p, frame, t, other);
  assert.ok(Math.abs(other.x - p.x - 4.255) < 1e-6);
  assert.ok(other.x > 4.3 && other.x < 4.5);
});

test('the last crossing tick still counts when a pedestrian steps onto the pavement', () => {
  const p = body(0, 0);
  const person = { type: 'ped', x: 2.45, z: 0, onRoad: true };
  const actors = { ...traffic(), peds: [person] };
  const frame = beginSweep(p, actors);
  p.x += 0.2;
  person.z += 0.025;
  person.onRoad = false;
  assert.ok(crossingDuringStep(person, frame));
  const t = contactTime(p, person, frame);
  stopAtImpact(p, frame, t, person);
  assert.ok(person.z > 0 && person.z < 0.025);
  assert.equal(crossingDuringStep(person, beginSweep(p, actors)), false);
  assert.equal(crossingDuringStep({ ball: true, onRoad: true }, frame), false);
});
