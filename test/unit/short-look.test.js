import test from 'node:test';
import assert from 'node:assert/strict';
import { D, HT, P, SIM, clock, ease, events, head, reset, run, sh } from '../helpers/virtual-head.js';
import { INPUT } from '../../js/input/controls.js';
import { lookStep } from '../../js/input/look.js';

const DT = 1 / 60;
const TOWN_SPEED = 5;
const WALKING = 1;
const HIDDEN = 52 * D;
SIM.opt.htMode = 'direct';

function car(speed, gear = 'D') {
  Object.assign(P, { v: speed, sv: gear === 'R' ? -speed : speed, gear, lookBack: false });
}

function turnHead(side, { deg = 30, stay = 1, back = 0.3 } = {}) {
  const seen = { hidden: 0, farthest: 0, afterwards: 0 };
  let home = false;
  const watch = () => {
    const view = Math.abs(P.lookYaw);
    seen.farthest = Math.max(seen.farthest, view / D);
    if (view > HIDDEN) seen.hidden += DT;
    if (seen.hidden && view < 8 * D) home = true;
    if (home) seen.afterwards = Math.max(seen.afterwards, view / D);
  };
  const move = (from, to, seconds) =>
    run(seconds, (t) => {
      head.yaw = side * ease(from * D, to * D, seconds)(t);
      watch();
    });
  move(0, deg, 0.25);
  move(deg, deg, stay);
  seen.whileTurned = Math.abs(P.lookYaw) / D;
  move(deg, 0, back);
  move(0, 0, 0.8);
  return seen;
}

function driveWithHead(speed, gear) {
  car(WALKING);
  reset();
  INPUT.lookKeys = false;
  car(speed, gear);
}

test('camera: the view comes back by itself after a short look although the head stays turned', () => {
  for (const side of [1, -1])
    for (const deg of [30, 45])
      for (const stay of [1, 2.5]) {
        driveWithHead(TOWN_SPEED);
        const look = turnHead(side, { deg, stay });
        const what = `${side * deg}° for ${stay} s: ${JSON.stringify(look)}`;
        assert.ok(look.hidden > 0.4 && look.hidden < 0.9, what);
        assert.ok(look.whileTurned < 1, what);
        assert.ok(Math.abs(look.farthest - 105) < 2, what);
        assert.equal(sh().length, 1, what);
      }
});

test('camera: the view does not swing out a second time while the head turns back', () => {
  for (const side of [1, -1])
    for (const back of [0.2, 0.6, 1.5]) {
      driveWithHead(TOWN_SPEED);
      const look = turnHead(side, { back });
      assert.ok(look.afterwards < 10, `back in ${back} s: ${look.afterwards.toFixed(0)}°`);
    }
});

test('camera: right after a look, a second look to either side works and counts', () => {
  for (const second of [1, -1]) {
    driveWithHead(TOWN_SPEED);
    turnHead(1, { stay: 1 });
    const from = clock.now;
    const look = turnHead(second, { stay: 0.3 });
    assert.ok(look.farthest > 100, `${look.farthest}`);
    assert.deepEqual(
      sh().map((e) => e.look),
      ['shL', second > 0 ? 'shL' : 'shR'],
    );
    assert.ok(sh()[1].t > from);
  }
});

test('camera: after a look the mirrors work again as soon as the head was in the middle', () => {
  driveWithHead(TOWN_SPEED);
  turnHead(1);
  events.length = 0;
  run(0.8, (t) => {
    head.yaw = ease(0, 14 * D, 0.35)(t);
  });
  assert.equal(P.lookAt, 'mirrorL');
});

test('camera: a face that the camera loses during the look does not keep the view at the side', () => {
  driveWithHead(TOWN_SPEED);
  run(0.3, (t) => {
    head.yaw = ease(0, 28 * D, 0.25)(t);
  });
  head.loseL = 20 * D;
  run(1);
  assert.ok(Math.abs(P.lookYaw) < 5 * D, `${P.lookYaw / D}`);
  assert.equal(sh().length, 1);
});

test('camera: standing, at walking pace and in reverse the view stays as long as the head', () => {
  for (const [speed, gear] of [
    [0, 'D'],
    [WALKING, 'D'],
    [TOWN_SPEED, 'R'],
  ]) {
    driveWithHead(speed, gear);
    const look = turnHead(1, { stay: 2.5 });
    assert.ok(look.whileTurned > 115, `${speed} m/s in ${gear}: ${look.whileTurned}`);
  }
});

const INPUTS = { keyboard: () => INPUT.map.shL[0], touch: () => 'Touch:shL', gamepad: () => 'Pad:shL' };
const RIGHT = { keyboard: () => INPUT.map.shR[0], touch: () => 'Touch:shR', gamepad: () => 'Pad:shR' };

function driveWithButtons(speed, gear) {
  car(speed, gear);
  Object.assign(P, {
    lookYaw: 0,
    lookPitch: 0,
    lookKey: null,
    lookKeyT: 0,
    lookHeld: null,
    lookShown: 0,
    padLook: null,
  });
  INPUT.lookKeys = true;
  INPUT.tap = null;
  INPUT.held.clear();
  HT.on = false;
}

function hold(code, seconds) {
  const seen = { side: 0, farthest: 0, counted: 0 };
  if (code) INPUT.held.add(code);
  for (let t = 0; t < seconds; t += DT) {
    const looks = lookStep(DT, HT);
    if (looks.some((k) => k === 'shL' || k === 'shR')) seen.counted += DT;
    if (Math.abs(P.lookYaw) > 1.1) seen.side += DT;
    seen.farthest = Math.max(seen.farthest, Math.abs(P.lookYaw) / D);
  }
  if (code) INPUT.held.delete(code);
  return seen;
}

for (const name of Object.keys(INPUTS))
  test(`${name}: a held button gives one short look, a new press gives the next one`, (t) => {
    t.after(() => (HT.on = true));
    for (const code of [INPUTS[name](), RIGHT[name]()]) {
      driveWithButtons(TOWN_SPEED);
      const look = hold(code, 2);
      assert.ok(look.side > 0.4 && look.side < 0.7, `${look.side.toFixed(2)} s`);
      assert.ok(Math.abs(look.farthest - 105) < 2, `${look.farthest}`);
      assert.ok(Math.abs(P.lookYaw) < D);
      assert.ok(look.counted > 0.4);
      hold(null, DT);
      assert.ok(hold(code, 1).side > 0.4, 'the second press');
    }
  });

test('keyboard: standing, the view stays as long as the key', (t) => {
  t.after(() => (HT.on = true));
  driveWithButtons(0);
  assert.ok(hold(INPUTS.keyboard(), 2).side > 1.8);
});

test('keyboard: in reverse, the look over the left shoulder stays as long as the key', (t) => {
  t.after(() => (HT.on = true));
  driveWithButtons(WALKING, 'R');
  assert.ok(hold(INPUTS.keyboard(), 2).side > 1.8);
});
