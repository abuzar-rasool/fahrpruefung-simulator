import test from 'node:test';
import assert from 'node:assert/strict';
import { D, HT, P, SIM, clock, ease, events, head, looks, reset, run, sh } from '../helpers/virtual-head.js';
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

const kmh = (speed) => speed / 3.6;
const FAST = kmh(15);
const SLOW = kmh(5);
const HEAD_TURNS_IN = 0.25;

function keepsHeadTurned(side, speedAt, { deg = 32, seconds = 4, back = Infinity } = {}) {
  driveWithHead(speedAt(0));
  const views = [];
  run(seconds, (t) => {
    const turned = ease(0, deg * D, HEAD_TURNS_IN)(t);
    head.yaw = side * (t < back ? turned : ease(deg * D, 0, 0.6)(t - back));
    car(speedAt(t));
    views.push((side * P.lookYaw) / D);
  });
  return views;
}

const swingsOut = (views) => views.filter((view, i) => view > HIDDEN / D && !(views[i - 1] > HIDDEN / D)).length;
const outAfter = (views, seconds) => views.slice(Math.round(seconds / DT)).every((view) => view > 100);
const aheadAfter = (views, seconds) => views.slice(Math.round(seconds / DT)).every((view) => Math.abs(view) < 10);
const brakesAt = (when, to = SLOW) => {
  return (t) => (t < when ? FAST : to);
};

test('camera: the car gets slow during the look: the view goes to that side again and stays as long as the head', () => {
  for (const side of [1, -1])
    for (const [what, speedAt, swings] of [
      ['slow after 0.4 s', brakesAt(0.4), 1],
      ['slow after 1 s', brakesAt(1), 2],
      ['stops after 1 s', brakesAt(1, 0), 2],
      ['slow all the time', () => SLOW, 1],
    ]) {
      const views = keepsHeadTurned(side, speedAt);
      assert.ok(outAfter(views, 1.5), `${what}: ${views.at(-1)}`);
      assert.equal(swingsOut(views), swings, what);
    }
});

test('camera: the longer look also works when the camera loses the turned face', (t) => {
  t.after(() => (SIM.opt.htGain = 4));
  for (const [gain, deg, slowAt] of [
    [4, 45, 1],
    [8, 14, 1.5],
  ])
    for (const side of [1, -1]) {
      driveWithHead(FAST);
      SIM.opt.htGain = gain;
      run(slowAt + 0.6, (seconds) => {
        head.yaw = side * ease(0, deg * D, HEAD_TURNS_IN)(seconds);
        if (seconds > 0.4) Object.assign(head, { loseL: 5 * D, loseR: -5 * D });
        car(brakesAt(slowAt)(seconds));
      });
      assert.ok((side * P.lookYaw) / D > 100, `sensitivity ${gain}: ${P.lookYaw / D}`);
    }
});

test('camera: rolling between 6 and 8 km/h the view does not go to and fro', () => {
  for (const side of [1, -1])
    for (const seconds of [1, 3, 5])
      for (const start of [0, 0.25, 0.5, 0.75]) {
        const rolls = (t) => kmh(7 + Math.cos(2 * Math.PI * (t / seconds + start)));
        const views = keepsHeadTurned(side, rolls, { seconds: 7.5 });
        const what = `${seconds} s from slow to slow, from ${start}`;
        assert.ok(swingsOut(views) <= 2, `${what}: once for the look, at most once more when the car is slow`);
        assert.ok(outAfter(views, seconds + 0.5), what);
      }
});

test('camera: driving off with the head still turned brings the view back after the short time', () => {
  for (const side of [1, -1]) {
    const views = keepsHeadTurned(side, (t) => (t > 1 && t < 2 ? SLOW : FAST));
    assert.ok(views[Math.round(2.4 / DT)] > 100);
    assert.ok(aheadAfter(views, 2.9));
  }
});

test('camera: a head that turns back, or was in the middle, does not bring the view to the side again', () => {
  for (const side of [1, -1])
    for (const slowAt of [1.35, 1.5, 1.7, 2, 3]) {
      const views = keepsHeadTurned(side, brakesAt(slowAt), { back: 1.2 });
      assert.equal(swingsOut(views), 1, `slow at ${slowAt} s`);
      assert.ok(aheadAfter(views, 1.1), `slow at ${slowAt} s`);
    }
});

test('camera: the look that comes again is the same look, for the examiner and for the lessons', () => {
  for (const side of [1, -1])
    for (const back of [5, 2.5, 2.45]) {
      const from = clock.now;
      keepsHeadTurned(side, brakesAt(2.5), { back, seconds: 7 });
      assert.equal(sh().length, 1);
      const at = looks.filter(({ k, t }) => k[0] === 's' && t > from).map(({ t }) => t);
      assert.ok(
        at.every((t, i) => !i || t - at[i - 1] < 20),
        'no gap, so no second look',
      );
    }
});

test('camera: the longer look ends for the view and for the examiner 8 s after the head turned', () => {
  const views = keepsHeadTurned(1, brakesAt(2), { seconds: 12 });
  assert.ok(outAfter(views.slice(0, 7.9 / DT), 2.5));
  assert.ok(aheadAfter(views, 8.5));
  assert.ok(looks.at(-1).t < clock.now - 3000);
  const late = keepsHeadTurned(1, brakesAt(9), { seconds: 12 });
  assert.equal(swingsOut(late), 1, 'slow only after 9 s');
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

function hold(code, seconds, { release = true } = {}) {
  const seen = { side: 0, farthest: 0, counted: 0 };
  if (code) INPUT.held.add(code);
  for (let t = 0; t < seconds; t += DT) {
    const looks = lookStep(DT, HT);
    if (looks.some((k) => k === 'shL' || k === 'shR')) seen.counted += DT;
    if (Math.abs(P.lookYaw) > 1.1) seen.side += DT;
    seen.farthest = Math.max(seen.farthest, Math.abs(P.lookYaw) / D);
  }
  if (code && release) INPUT.held.delete(code);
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

for (const name of Object.keys(INPUTS))
  test(`${name}: the car gets slow while the button is held: the view goes to that side again, driving off ends it`, (t) => {
    t.after(() => (HT.on = true));
    for (const code of [INPUTS[name](), RIGHT[name]()]) {
      driveWithButtons(FAST);
      hold(code, 1, { release: false });
      assert.ok(Math.abs(P.lookYaw) < D);
      for (const speed of [SLOW, 0, SLOW, kmh(8), kmh(6)]) {
        car(speed);
        const look = hold(code, 1.5, { release: false });
        assert.ok(look.side > 1.3, `${speed} m/s: ${look.side.toFixed(2)} s`);
        assert.ok(look.farthest < 107);
      }
      car(FAST);
      const drivesOff = hold(code, 2, { release: false });
      assert.ok(drivesOff.side > 0.4 && drivesOff.side < 0.8, `${drivesOff.side.toFixed(2)} s`);
      hold(code, DT);
      car(SLOW);
      assert.equal(hold(null, 1).counted, 0, 'released');
      assert.ok(Math.abs(P.lookYaw) < D);
      assert.ok(hold(code, 1).side > 0.8, 'the next press');
    }
  });

test('keyboard: the look that comes again is one look for the lessons, a new press is the next one', (t) => {
  t.after(() => (HT.on = true));
  const code = INPUTS.keyboard();
  const press = () => {
    INPUT.held.add(code);
    run(3, (seconds) => car(brakesAt(2)(seconds)));
    assert.ok(P.lookYaw > 100 * D);
    INPUT.held.delete(code);
    run(1.5);
  };
  driveWithButtons(FAST);
  run(1.5);
  events.length = 0;
  press();
  assert.equal(sh().length, 1);
  press();
  assert.equal(sh().length, 2);
});

test('keyboard: a button held for more than 8 s of driving gives no new look when the car gets slow', (t) => {
  t.after(() => (HT.on = true));
  driveWithButtons(FAST);
  const code = INPUTS.keyboard();
  hold(code, 9, { release: false });
  car(SLOW);
  const late = hold(code, 2);
  assert.equal(late.side, 0);
  assert.equal(late.counted, 0);
});

test('keyboard: reverse gear does not bring back a look that is over', (t) => {
  t.after(() => (HT.on = true));
  for (const code of [INPUTS.keyboard(), RIGHT.keyboard()]) {
    driveWithButtons(FAST);
    hold(code, 1, { release: false });
    car(WALKING, 'R');
    assert.equal(hold(code, 1).side, 0);
  }
});
