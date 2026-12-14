import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { kerbGuardFor, turnCurvatureFor } from '../../js/sim/keyassist.js';
import { kerbState, TYRE } from '../../js/sim/kerb.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';

const DT = 1 / 60;
const KEYS = { keySteer: true };

function straightRoad() {
  return MAP.edgeList.find((e) => {
    if (e.oneway || e.kind !== 'town' || e.len < 120 || e.bay || e.bus) return false;
    const a = e.poly.heading(e.trimA + 5);
    const b = e.poly.heading(e.len - e.trimB - 5);
    return Math.abs(wrapPi(a - b)) < 0.02;
  });
}

function freshDrive() {
  SIM.opt.keyAssist = true;
  SIM.opt.steer = 'keys';
  startSimDrive('free');
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  EX.task = null;
  EX.inBay = false;
  SIM.offroad = false;
}

function driftingCar(speed, drift) {
  const e = straightRoad();
  const s = e.trimA + 20;
  const q = e.lane[0].at(s);
  const h = Math.atan2(q.dz, q.dx);
  playerReset(q.x, q.z, h + drift, speed);
  P.gear = 'D';
  P.hand = false;
  P.ind = 0;
  P.steerT = 0;
  P.steerDir = 0;
  P.lastEdge = e;
  updatePlayerNav(P);
  return e;
}

function rightGap(e) {
  const along = e.poly.at(P.loc.s);
  const h = Math.atan2(along.dz, along.dx);
  const right = (P.x - along.x) * -Math.sin(h) + (P.z - along.z) * Math.cos(h);
  return e.hw - right - P.wid / 2;
}

function hold(ctl, seconds, each) {
  for (let i = 0; i < seconds / DT; i++) {
    P.throttle = 0.25;
    driveStep(DT, ctl, null);
    if (each) each();
  }
}

test('a car drifting toward the kerb on keys is steered back before a tyre touches it', () => {
  freshDrive();
  const e = driftingCar(9, 0.13);
  let touched = false;
  hold(KEYS, 4, () => {
    touched ||= kerbState(P, null).worst.overlap > TYRE.touch;
  });
  assert.equal(touched, false);
  assert.ok(rightGap(e) > 0.2, `gap ${rightGap(e).toFixed(2)} m`);
});

test('with the keyboard steering help off the same drift reaches the kerb as before', () => {
  freshDrive();
  SIM.opt.keyAssist = false;
  const e = driftingCar(9, 0.13);
  let least = Infinity;
  hold(KEYS, 4, () => {
    least = Math.min(least, rightGap(e));
  });
  SIM.opt.keyAssist = true;
  assert.ok(least < 0, `least gap ${least.toFixed(2)} m`);
});

test('a steer key held toward the kerb for more than half a second is not blocked', () => {
  freshDrive();
  const e = driftingCar(6, 0.04);
  let least = Infinity;
  hold({ ...KEYS, right: true }, 2.5, () => {
    least = Math.min(least, rightGap(e));
  });
  assert.ok(least < 0, `least gap ${least.toFixed(2)} m`);
});

test('the kerb guard stays off at walking pace, with the indicator toward the kerb, and in a basic task', () => {
  freshDrive();
  driftingCar(9, 0.08);
  const e = P.e;
  const along = e.poly.at(P.loc.s);
  const h = Math.atan2(along.dz, along.dx);
  P.x += -Math.sin(h) * 1.2;
  P.z += Math.cos(h) * 1.2;
  updatePlayerNav(P);
  assert.ok(kerbGuardFor(KEYS), 'guard on near the kerb');
  P.sv = 2;
  assert.equal(kerbGuardFor(KEYS), null, 'slow');
  P.sv = 9;
  P.ind = 1;
  assert.equal(kerbGuardFor(KEYS), null, 'indicator right');
  P.ind = 0;
  EX.task = { type: 'park' };
  assert.equal(kerbGuardFor(KEYS), null, 'basic task');
  EX.task = null;
  assert.equal(kerbGuardFor({ keySteer: false }), null, 'stick or wheel');
  SIM.opt.steer = 'mouse';
  assert.equal(kerbGuardFor(KEYS), null, 'mouse');
  SIM.opt.steer = 'keys';
  SIM.opt.keyAssist = false;
  assert.equal(kerbGuardFor(KEYS), null, 'setting off');
  SIM.opt.keyAssist = true;
});

function rightTurn() {
  for (const n of MAP.nodeList) {
    if (!['rvl', 'prio', 'light'].includes(n.type)) continue;
    for (const c of n.conns) {
      if (c.turn !== 'right' || c.bike || c.closed) continue;
      const a = c.poly.heading(0);
      const b = c.poly.heading(c.poly.len);
      if (Math.abs(Math.abs(wrapPi(b - a)) - Math.PI / 2) < 0.1) return { n, c };
    }
  }
  return null;
}

test('a right key held through a 90 degree junction follows the turn without touching a kerb', () => {
  freshDrive();
  const { n, c } = rightTurn();
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const start = c.poly.at(1.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 4.5);
  P.gear = 'D';
  P.hand = false;
  P.lastEdge = inEdge;
  updatePlayerNav(P);
  assert.ok(P.jx, 'in the junction');
  assert.ok(turnCurvatureFor({ ...KEYS, right: true }) != null, 'turn help on');
  const h0 = P.h;
  let worst = 0;
  let touched = false;
  for (let i = 0; i < 6 / DT && wrapPi(P.h - h0) < Math.PI / 2 - 0.1; i++) {
    P.throttle = 0.2;
    driveStep(DT, { ...KEYS, right: true }, null);
    if (P.jx) worst = Math.max(worst, c.poly.project(P.x, P.z).dist);
    touched ||= kerbState(P, n).worst.overlap > TYRE.touch;
  }
  assert.ok(wrapPi(P.h - h0) > Math.PI / 2 - 0.15, `turned ${((wrapPi(P.h - h0) * 180) / Math.PI).toFixed(0)} deg`);
  assert.ok(worst < 1, `left the curve by ${worst.toFixed(2)} m`);
  assert.equal(touched, false);
});

test('a right key on the straight-ahead path does not pull the car into the right turn', () => {
  freshDrive();
  const { n, c } = rightTurn();
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const ahead = n.connMap[inEdge.id].find((k) => k.turn === 'straight' && !k.bike);
  assert.ok(ahead, 'junction with a way straight on');
  const start = ahead.poly.at(3);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 4.5);
  P.lastEdge = inEdge;
  updatePlayerNav(P);
  assert.ok(P.jx, 'in the junction');
  assert.ok(c.poly.project(P.x, P.z).dist < 3, 'the right turn is within reach');
  assert.equal(turnCurvatureFor({ ...KEYS, right: true }), null);
});

test('turn help is only for keys: a stick, wheel or mouse gets no curve to follow', () => {
  freshDrive();
  const { n, c } = rightTurn();
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const start = c.poly.at(1.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 3.5);
  P.lastEdge = inEdge;
  updatePlayerNav(P);
  assert.equal(turnCurvatureFor({ keySteer: false, right: true }), null);
  SIM.opt.steer = 'mouse';
  assert.equal(turnCurvatureFor({ ...KEYS, right: true }), null);
  SIM.opt.steer = 'keys';
  SIM.opt.keyAssist = false;
  assert.equal(turnCurvatureFor({ ...KEYS, right: true }), null);
  SIM.opt.keyAssist = true;
  assert.equal(turnCurvatureFor(KEYS), null, 'no key held');
});

test('turn help never corners harder than 4.1 m/s2, so a fast held turn cannot cause the cornering-speed fault', () => {
  freshDrive();
  const { n, c } = rightTurn();
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const start = c.poly.at(1.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 30 / 3.6);
  P.gear = 'D';
  P.hand = false;
  P.lastEdge = inEdge;
  updatePlayerNav(P);
  let worst = 0;
  for (let i = 0; i < 1.5 / DT && P.jx; i++) {
    P.throttle = 0.3;
    const before = P.h;
    driveStep(DT, { ...KEYS, right: true }, null);
    worst = Math.max(worst, Math.abs(wrapPi(P.h - before) / DT) * Math.abs(P.sv));
  }
  assert.ok(worst <= 4.1, `${worst.toFixed(2)} m/s2`);
});

for (const direction of ['left', 'right'])
  test('holding throttle and ' + direction + ' through signalled corners stays on the exit path', () => {
    freshDrive();
    SIM.opt.keyAssist = 'full';
    const turns = MAP.nodeList
      .filter((n) => ['prio', 'rvl', 'light'].includes(n.type))
      .flatMap((n) =>
        n.conns
          .filter(
            (c) =>
              !c.appr &&
              !c.closed &&
              c.turn === direction &&
              !c.bike &&
              c.in.kind === 'town' &&
              !c.far &&
              Math.abs(Math.abs(wrapPi(c.poly.heading(c.poly.len) - c.poly.heading(0))) - Math.PI / 2) < 0.1,
          )
          .map((c) => ({ n, c })),
      );
    for (const speed of [3.5, 5, 6]) {
      let ok = 0;
      let vel = 0;
      let err = 0;
      let total = 0;
      for (const { n, c } of turns.slice(0, 20)) {
        const q = c.poly.at(0);
        const h = Math.atan2(q.dz, q.dx);
        playerReset(q.x - q.dx * 2, q.z - q.dz * 2, h, speed);
        Object.assign(P, { ind: direction === 'left' ? -1 : 1, gear: 'D', hand: false, lastEdge: c.in });
        updatePlayerNav(P);
        if (P.apNode !== n && !P.jx) continue;
        let peak = speed;
        let off = 0;
        let touched = false;
        let start = false;
        for (let i = 0; i < 500; i++) {
          driveStep(1 / 60, { keySteer: true, [direction]: true, gas: true }, null);
          if (P.jx) {
            start = true;
            off = Math.max(off, c.poly.project(P.x, P.z).dist);
          } else if (start) break;
          peak = Math.max(P.v, peak);
          touched ||= kerbState(P, n).worst.overlap > TYRE.touch;
        }
        const good = P.e === c.out && !touched && off < 1.2;
        if (good) ok++;
        vel += peak * 3.6;
        err += off;
        total++;
      }
      assert.ok(total >= 10);
      assert.equal(ok, total, direction + ' at ' + speed + ' m/s');
      assert.ok(vel / total < Math.max(20, speed * 3.6 + 2));
      assert.ok(err / total < 1);
    }
  });
