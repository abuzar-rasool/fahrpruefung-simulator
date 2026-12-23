import test from 'node:test';
import assert from 'node:assert/strict';
import { HT, P, SIM, clock, head, run, reset, ease, D, events } from '../helpers/virtual-head.js';
import { mulberry32 } from '../../js/core/util.js';

SIM.opt.htMode = 'direct';
HT.video = {
  readyState: 4,
  get currentTime() {
    return Math.floor((clock.now * 30) / 1000) / 30;
  },
};
const STILL = 0.0005;
const seconds = 60;
const drift = (random, peak) => {
  const waves = Array.from({ length: 6 }, () => ({
    hz: 0.015 * Math.pow(8, random()),
    phase: random() * 2 * Math.PI,
    size: 0.4 + random(),
  }));
  const sum = (t) => waves.reduce((s, w) => s + w.size * Math.sin(2 * Math.PI * w.hz * t + w.phase), 0);
  const start = sum(0);
  let top = 0;
  for (let t = 0; t < seconds; t += 0.1) top = Math.max(top, Math.abs(sum(t) - start));
  return (t) => (peak * (sum(t) - start)) / top;
};
function sitting({ turnDeg, nodDeg, swayCm }, random) {
  const yaw = drift(random, turnDeg * D);
  const pitch = drift(random, nodDeg * D);
  const x = drift(random, swayCm);
  const z = drift(random, swayCm);
  const breathPhase = random() * 6;
  let glance = { h: 0, v: 0, until: 0 };
  let blinkAt = 2 + random() * 3;
  return (t) => {
    const breath = Math.sin(2 * Math.PI * 0.25 * t + breathPhase);
    head.yaw = yaw(t);
    head.pitch = pitch(t) + 0.3 * D * breath;
    head.x = x(t) + (random() - 0.5) * 0.16;
    head.z = 60 + z(t) + 0.35 * breath + (random() - 0.5) * 0.7;
    if (t > glance.until) {
      const far = random() < 0.35;
      glance = {
        h: (random() * 2 - 1) * (far ? 0.6 : 0.22),
        v: far ? random() * 0.75 - 0.25 : (random() * 2 - 1) * 0.2,
        until: t + 0.3 + random() * 1.4,
      };
    }
    head.eyeH = glance.h;
    head.eyeV = glance.v;
    if (t > blinkAt) blinkAt = t + 2 + random() * 4;
    head.blink = blinkAt - t < 0.15 ? 1 : 0;
  };
}
function sitDown() {
  reset();
  HT.auto = true;
}
const NORMAL = { turnDeg: 3.5, nodDeg: 3, swayCm: 2.5 };
const PEOPLE = [
  { who: 'a calm head (2 degrees, 1 cm)', seat: { turnDeg: 2, nodDeg: 2, swayCm: 1 }, unrest: 0, falseLooks: 0 },
  { who: 'a normal head (3.5 degrees, 2.5 cm)', seat: NORMAL, unrest: 0, falseLooks: 0 },
  { who: 'a restless head (5 degrees, 4 cm)', seat: { turnDeg: 5, nodDeg: 3, swayCm: 4 }, unrest: 2, falseLooks: 1 },
];
const MINUTES = 20;
function minuteAhead(seat, seed) {
  sitDown();
  const move = sitting(seat, mulberry32(seed * 101));
  const most = { turnDeg: 0, nodDeg: 0, sidewaysCm: 0, forwardCm: 0 };
  run(seconds, (t) => {
    move(t);
    most.turnDeg = Math.max(most.turnDeg, Math.abs(P.lookYaw) / D);
    most.nodDeg = Math.max(most.nodDeg, Math.abs(P.lookPitch) / D);
    most.sidewaysCm = Math.max(most.sidewaysCm, Math.abs(HT.leanX) * 100);
    most.forwardCm = Math.max(most.forwardCm, Math.abs(HT.leanF) * 100);
  });
  return { ...most, looks: events.length };
}
for (const { who, seat, unrest, falseLooks } of PEOPLE)
  test(`${who} looks ahead: the view stands still in at least ${MINUTES - unrest} of ${MINUTES} minutes`, () => {
    const minutes = Array.from({ length: MINUTES }, (_, i) => minuteAhead(seat, i + 1));
    const moved = minutes.filter((m) => Math.max(m.turnDeg, m.nodDeg, m.sidewaysCm, m.forwardCm) > STILL);
    assert.ok(moved.length <= unrest, JSON.stringify(moved));
    assert.ok(minutes.filter((m) => m.looks).length <= falseLooks, 'a look is counted although nobody looked');
  });

const LOOKS = [
  { name: 'the left mirror', look: 'mirrorL', turn: 14, inS: 0.35, seenMs: 500, viewDeg: 45 },
  { name: 'the left mirror with a small turn', look: 'mirrorL', turn: 11, inS: 0.3, seenMs: 500, viewDeg: 33 },
  { name: 'the inside mirror', look: 'mirror', turn: -10, nod: 6, inS: 0.35, seenMs: 535, viewDeg: 34 },
  { name: 'the right mirror', look: 'mirrorR', turn: -17, inS: 0.45, seenMs: 670, viewDeg: 56 },
  { name: 'the left shoulder', look: 'shL', turn: 28, inS: 0.3, seenMs: 470, viewDeg: 119 },
  { name: 'the right shoulder', look: 'shR', turn: -28, inS: 0.3, seenMs: 455, viewDeg: 125 },
];
const HOLD_S = 0.5;
const median = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1];
function lookFromRest({ look, turn, nod = 0, inS, eyeH = 0, eyeV = 0 }, seed) {
  sitDown();
  const random = mulberry32(5000 + seed * 17);
  const move = sitting(NORMAL, random);
  const before = 4 + random() * 4;
  run(before, move);
  events.length = 0;
  const from = clock.now;
  let farthest = 0;
  run(2 * inS + HOLD_S + 1, (t) => {
    move(before + t);
    const u = t < inS + HOLD_S ? ease(0, 1, inS)(t) : ease(1, 0, inS)(t - inS - HOLD_S);
    head.yaw += turn * D * u;
    head.pitch += nod * D * u;
    head.eyeH = eyeH * u;
    head.eyeV = eyeV * u;
    farthest = Math.max(farthest, (Math.sign(turn) * P.lookYaw) / D);
  });
  const seen = events.find((e) => e.look === look);
  return { seenMs: seen ? seen.t - from : null, farthest, back: Math.abs(P.lookYaw) / D };
}
for (const wanted of LOOKS)
  test(`from rest, a look to ${wanted.name} counts every time, as soon and as far as without the rest zone`, () => {
    const tries = Array.from({ length: 20 }, (_, seed) => lookFromRest(wanted, seed));
    assert.equal(tries.filter((r) => r.seenMs === null).length, 0);
    const got = { seenMs: median(tries.map((r) => r.seenMs)), viewDeg: median(tries.map((r) => r.farthest)) };
    assert.ok(got.seenMs <= wanted.seenMs && got.viewDeg >= wanted.viewDeg, JSON.stringify(got));
    assert.ok(
      tries.every((r) => r.back < 1),
      'the view is ahead again afterwards',
    );
  });
test('from rest, a small look to the inside mirror counts at least 4 times out of 5', () => {
  const small = [
    { look: 'mirror', turn: -8, nod: 3, inS: 0.3 },
    { look: 'mirror', turn: -6, nod: 2, inS: 0.3, eyeH: -0.45, eyeV: 0.55 },
  ];
  for (const wanted of small) {
    const seen = Array.from({ length: 30 }, (_, seed) => lookFromRest(wanted, seed)).filter((r) => r.seenMs !== null);
    assert.ok(seen.length >= 24, `${seen.length} of 30 at ${wanted.turn} degrees`);
  }
});

test('a head that turns slowly out of the rest zone takes the view along without a jump', () => {
  for (const degPerS of [2, 5, 10])
    for (const side of [1, -1]) {
      sitDown();
      HT.auto = false;
      head.noise = 0;
      let last = P.lookYaw;
      let step = 0;
      run(14 / degPerS + 0.5, (t) => {
        head.yaw = side * Math.min(14, degPerS * t) * D;
        step = Math.max(step, Math.abs(P.lookYaw - last) / D);
        last = P.lookYaw;
      });
      assert.ok(side * P.lookYaw > 40 * D, `${P.lookYaw / D}`);
      assert.ok(step < 2, `${step.toFixed(2)} degrees in one picture at ${degPerS} degrees per second`);
    }
});

test('somebody who sits differently by 5 degrees and 3 cm keeps a still view and is centred again in half a minute', () => {
  sitDown();
  let most = 0;
  run(30, (t) => {
    head.yaw = ease(0, 5 * D, 2)(t);
    head.x = ease(0, 3, 2)(t);
    most = Math.max(most, Math.abs(P.lookYaw), Math.abs(HT.leanX));
  });
  assert.ok(most < STILL, `${most}`);
  assert.ok(Math.abs(HT.zero.yaw - 5 * D) < 0.5 * D, `centre at ${HT.zero.yaw / D} degrees`);
});

test('a glance of 4 degrees to the side for 6 seconds does not move the centre', () => {
  for (const side of [1, -1]) {
    sitDown();
    run(6, (t) => {
      head.yaw = side * ease(0, 4 * D, 0.4)(t);
    });
    assert.ok(Math.abs(P.lookYaw) < STILL, `${P.lookYaw}`);
    assert.ok(Math.abs(HT.zero.yaw) < 0.5 * D, `centre at ${HT.zero.yaw / D} degrees`);
  }
});

test('swaying 4 cm leaves the seat where it is, leaning 12 cm moves it', () => {
  sitDown();
  HT.auto = false;
  const lean = (sideways, forward) => {
    head.x = sideways;
    head.z = 60 - forward;
    run(1);
    return { x: HT.leanX, f: HT.leanF };
  };
  for (const s of [1, -1]) {
    const sway = lean(4 * s, 4 * s);
    assert.ok(Math.abs(sway.x) < STILL && Math.abs(sway.f) < STILL, JSON.stringify(sway));
    const clear = lean(12 * s, 12 * s);
    assert.ok(s * clear.x > 0.03 && s * clear.f > 0.03, JSON.stringify(clear));
  }
});

test('a head the camera has lost in a look and finds again: the view is where the head is, at once', () => {
  sitDown();
  run(0.8, (t) => {
    head.yaw = ease(0, 14 * D, 0.35)(t);
  });
  assert.ok(P.lookYaw > 40 * D);
  head.loseL = -1;
  run(1.2, () => {
    head.yaw = 0;
  });
  head.loseL = 9;
  let most = 0;
  run(1, () => {
    most = Math.max(most, Math.abs(P.lookYaw) / D);
  });
  assert.ok(most < 1, `the view turned to ${most.toFixed(1)} degrees although the head looks ahead`);
  head.loseL = -1;
  run(1.2, () => {
    head.yaw = 14 * D;
  });
  head.loseL = 9;
  run(0.3);
  assert.ok(P.lookYaw > 40 * D, `only ${(P.lookYaw / D).toFixed(1)} degrees`);
});
