import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng, wrapPi } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { kerbGuardFor, laneCurvatureFor } from '../../js/sim/keyassist.js';
import { kerbState, TYRE } from '../../js/sim/kerb.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';
import { loadOpt } from '../../js/ui/settings.js';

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

function freshDrive(level = 'full') {
  SIM.opt.keyAssist = level;
  SIM.opt.steer = 'keys';
  setRng(mulberry32(7919));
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

test('opt-in steering help: a hands-off car drifting toward the kerb is nudged back before touching it', () => {
  freshDrive('full');
  const e = driftingCar(9, 0.13);
  let touched = false;
  hold(KEYS, 4, () => {
    touched ||= kerbState(P, null).worst.overlap > TYRE.touch;
  });
  assert.equal(touched, false);
  assert.ok(rightGap(e) > 0.2, `gap ${rightGap(e).toFixed(2)} m`);
});

test('with the default direct steering off setting the same hands-off drift reaches the kerb', () => {
  freshDrive('off');
  const e = driftingCar(9, 0.13);
  let least = Infinity;
  hold(KEYS, 4, () => {
    least = Math.min(least, rightGap(e));
  });
  assert.ok(least < 0, `least gap ${least.toFixed(2)} m`);
});

test('an active steering key is never blocked or capped by kerb guard even on the very first frame', () => {
  freshDrive('full');
  driftingCar(9, 0.08);
  const e = P.e;
  const along = e.poly.at(P.loc.s);
  const h = Math.atan2(along.dz, along.dx);
  P.x += -Math.sin(h) * 1.2;
  P.z += Math.cos(h) * 1.2;
  updatePlayerNav(P);
  assert.ok(kerbGuardFor(KEYS), 'hands-off guard active near kerb');
  assert.equal(kerbGuardFor({ ...KEYS, right: true }), null, 'active right key immediately owns the wheel');
  assert.equal(kerbGuardFor({ ...KEYS, left: true }), null, 'active left key immediately owns the wheel');
});

test('the kerb guard stays off at walking pace, with the indicator toward the kerb, and in a basic task', () => {
  freshDrive('full');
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
  SIM.opt.keyAssist = 'off';
  assert.equal(kerbGuardFor(KEYS), null, 'setting off');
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

test('inside a junction, steering responds identically with keyAssist full and off and never hijacks the wheel', () => {
  const run = (level) => {
    freshDrive(level);
    const { n, c } = rightTurn();
    const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
    const start = c.poly.at(1.5);
    playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 4.5);
    Object.assign(P, { gear: 'D', hand: false, ind: 1, lastEdge: inEdge });
    updatePlayerNav(P);
    assert.ok(P.jx, 'in the junction');
    assert.equal(laneCurvatureFor(KEYS), null, 'no junction auto-steering even hands-off');
    for (let i = 0; i < 30; i++) {
      P.throttle = 0.2;
      driveStep(DT, { ...KEYS, right: true }, null);
    }
    return { wheel: P.wheel, h: P.h, x: P.x, z: P.z };
  };
  const off = run('off');
  const full = run('full');
  assert.equal(full.wheel, off.wheel);
  assert.equal(full.h, off.h);
  assert.equal(full.x, off.x);
  assert.equal(full.z, off.z);
});

test('steering left in a junction gives full manual control to choose a tighter or wider exit lane', () => {
  const exitOffset = (holdSeconds) => {
    freshDrive('off');
    const { n, c } = rightTurn();
    const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
    const leftConn = (n.connMap[inEdge.id] || []).find((k) => k.turn === 'left' && !k.bike && !k.closed) || c;
    const start = leftConn.poly.at(0.5);
    playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 4.5);
    Object.assign(P, { gear: 'D', hand: false, ind: -1, lastEdge: inEdge });
    updatePlayerNav(P);
    for (let i = 0; i < 150; i++) {
      driveStep(DT, { ...KEYS, gas: true, left: i * DT < holdSeconds }, null);
    }
    return { x: P.x, z: P.z, h: P.h };
  };
  const tight = exitOffset(1.1);
  const wide = exitOffset(0.55);
  assert.ok(Math.hypot(tight.x - wide.x, tight.z - wide.z) > 2, 'different steering durations reach different lanes');
});

test('legacy saved keyAssist full without assistV 2 migrates cleanly to direct off steering', (t) => {
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  const prevOpt = { ...SIM.opt };
  t.after(() => {
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWindow;
    Object.assign(SIM.opt, prevOpt);
  });
  const store = { fahrsim: JSON.stringify({ keyAssist: 'full', lang: 'de' }) };
  globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => (store[k] = v) };
  globalThis.window = { innerWidth: 1280, innerHeight: 800 };
  loadOpt();
  assert.equal(SIM.opt.keyAssist, 'off');
  assert.equal(SIM.opt.assistV, 2);
});

test('exam live mistake feedback defaults on and migrates legacy off settings once', (t) => {
  const prevStorage = globalThis.localStorage;
  const prevWindow = globalThis.window;
  const prevOpt = { ...SIM.opt };
  t.after(() => {
    globalThis.localStorage = prevStorage;
    globalThis.window = prevWindow;
    Object.assign(SIM.opt, prevOpt);
  });
  globalThis.window = { innerWidth: 1280, innerHeight: 800 };
  const legacy = { fahrsim: JSON.stringify({ exFb: false, lang: 'de' }) };
  globalThis.localStorage = { getItem: (k) => legacy[k] || null, setItem: (k, v) => (legacy[k] = v) };
  loadOpt();
  assert.equal(SIM.opt.exFb, true);
  assert.equal(SIM.opt.exFbV, 2);
  const explicitOff = { fahrsim: JSON.stringify({ exFb: false, exFbV: 2, lang: 'de' }) };
  globalThis.localStorage = { getItem: (k) => explicitOff[k] || null, setItem: (k, v) => (explicitOff[k] = v) };
  loadOpt();
  assert.equal(SIM.opt.exFb, false);
  assert.equal(SIM.opt.exFbV, 2);
});
