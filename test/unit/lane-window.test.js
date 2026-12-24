import test from 'node:test';
import assert from 'node:assert/strict';
import { Poly } from '../../js/core/util.js';
import { laneWindow } from '../../js/sim/lane-window.js';

const left = { turn: 'left' };
function approach(dir = 0) {
  const e = {
    len: 120,
    trimA: 10,
    trimB: 10,
    core: new Poly([
      { x: 0, z: 0 },
      { x: 100, z: 0 },
    ]),
    town: true,
    center: true,
    cs: 0,
    lw: 3,
    band: 6,
    nl: [2, 2],
    lanes: [
      [{}, {}],
      [{}, {}],
    ],
    turns: [
      ['SR', 'L'],
      ['SR', 'L'],
    ],
  };
  return { e, dir, ln: 0, v: 10, apDist: 35 };
}

test('solid lines at either end of a trimmed street leave only the earlier dashed section to change lanes', () => {
  for (const dir of [0, 1]) {
    const p = approach(dir);
    p.e.markings = [{ start: dir ? 0 : 0.75, end: dir ? 0.25 : 1, dividers: ['|', '|'] }];
    assert.ok(laneWindow(p, left).late);
    p.apDist = 45;
    assert.ok(!laneWindow(p, left).late);
    p.ln = 1;
    assert.equal(laneWindow(p, left), null);
  }
});
test('a later opening permits the move, shared arrows require no move and two lanes need extra time', () => {
  const p = approach();
  p.apDist = 55;
  p.e.markings = [{ start: 0, end: 0.65, dividers: ['|', '|'] }];
  assert.ok(!laneWindow(p, left).late);
  p.e.turns[0] = ['LS', 'L'];
  assert.equal(laneWindow(p, left), null);
  p.e.turns[0] = ['R', 'S', 'L'];
  p.e.lanes[0].push({});
  p.e.nl[0] = 3;
  p.apDist = 35;
  assert.ok(laneWindow(p, left).late);
  p.v = 6;
  assert.ok(!laneWindow(p, left).late);
});
