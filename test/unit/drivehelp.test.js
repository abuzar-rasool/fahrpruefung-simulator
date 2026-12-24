import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng, wrapPi } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { laneCurvatureFor } from '../../js/sim/keyassist.js';
import { kerbState, TYRE } from '../../js/sim/kerb.js';
import { P, playerReset, playerStep } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';

const DT = 1 / 60;
const KEYS = { keySteer: true };

function freshDrive(level = 'full') {
  SIM.opt.keyAssist = level;
  SIM.opt.steer = 'keys';
  setRng(mulberry32(7919));
  startSimDrive('free');
  TR.veh.length = 0;
  TR.peds.length = 0;
  EX.task = null;
  EX.inBay = false;
  SIM.offroad = false;
}

function headingChange(e) {
  return Math.abs(wrapPi(e.poly.heading(e.trimA + 5) - e.poly.heading(e.len - e.trimB - 5)));
}

function road(curved) {
  return MAP.edgeList.find((e) => {
    if (e.len < 120 || e.bay || e.bus || e.narrow) return false;
    if (curved) return headingChange(e) > 0.35;
    return !e.oneway && e.kind === 'town' && headingChange(e) < 0.02;
  });
}

function carOnLane(e, speed, sideways = 0, s = e.trimA + 20) {
  const lane = e.lane[0];
  const q = lane.at(s - e.trimA);
  const h = Math.atan2(q.dz, q.dx);
  playerReset(q.x - Math.sin(h) * sideways, q.z + Math.cos(h) * sideways, h, speed);
  Object.assign(P, { gear: 'D', hand: false, ind: 0, steerT: 0, steerDir: 0, steerCoolT: 1, lastEdge: e });
  updatePlayerNav(P);
  return lane;
}

function drive(ctl, seconds, each) {
  for (let i = 0; i < seconds / DT; i++) {
    driveStep(DT, typeof ctl === 'function' ? ctl(i * DT) : ctl, null);
    if (each) each();
  }
}

const offLane = (lane) => lane.project(P.x, P.z).dist;

test('strong help: a car 0.6 m off the middle of its lane, with no key pressed, comes back to the middle', () => {
  freshDrive();
  const lane = carOnLane(road(false), 9, -0.6);
  drive(KEYS, 5);
  assert.ok(offLane(lane) < 0.15, `still ${offLane(lane).toFixed(2)} m off`);
});

test('light help holds heading without pulling the car sideways toward lane centre', () => {
  freshDrive('light');
  const lane = carOnLane(road(false), 9, -0.6);
  drive(KEYS, 5);
  assert.ok(offLane(lane) > 0.4, `moved to ${offLane(lane).toFixed(2)} m`);
});

test('strong help follows a gentle straight-road curve hands-off without touching a kerb', () => {
  freshDrive();
  const e = road(true);
  const lane = carOnLane(e, 9);
  let worst = 0;
  let touched = false;
  for (let i = 0; i < 8 / DT && P.e === e && !P.jx; i++) {
    driveStep(DT, KEYS, null);
    if (P.e === e && !P.jx) worst = Math.max(worst, offLane(lane));
    touched ||= kerbState(P, null).worst.overlap > TYRE.touch;
  }
  assert.ok(worst < 0.35, `left the lane line by ${worst.toFixed(2)} m`);
  assert.equal(touched, false);
});

test('post-steer cooldown keeps lane-keeping off right after releasing a steer key so taps are not yanked back', () => {
  freshDrive();
  carOnLane(road(false), 9, -0.4);
  driveStep(DT, { ...KEYS, left: true }, null);
  assert.equal(P.steerCoolT, 0);
  driveStep(DT, KEYS, null);
  assert.equal(laneCurvatureFor(KEYS), null, 'lane-keeping waits during cooldown after key release');
});

test('steering out to pass a cyclist is not undone: once the car is out of its lane the help lets it stay there', () => {
  freshDrive();
  const lane = carOnLane(road(false), 8);
  drive((t) => ({ ...KEYS, left: t < 0.9 }), 0.9);
  drive((t) => ({ ...KEYS, right: t < 0.45 }), 0.45);
  const out = offLane(lane);
  assert.ok(out > 1, `moved out only ${out.toFixed(2)} m`);
  drive(KEYS, 2.5);
  assert.ok(offLane(lane) > 1, `pulled back to ${offLane(lane).toFixed(2)} m`);
});

test('a steer key held toward the kerb reaches the kerb immediately without being fought by help', () => {
  freshDrive();
  carOnLane(road(false), 6);
  let touched = false;
  drive({ ...KEYS, right: true }, 3, () => {
    touched ||= kerbState(P, null).worst.overlap > TYRE.touch;
  });
  assert.equal(touched, true);
});

test('lane help stays completely off inside junctions so the driver always controls turns and exit lanes', () => {
  freshDrive();
  const n = MAP.nodeList.find((m) => ['rvl', 'prio', 'light'].includes(m.type) && m.conns.length);
  const c = n.conns.find((k) => k.turn === 'right' && !k.bike && !k.closed);
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const start = c.poly.at(1.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 4.5);
  Object.assign(P, { gear: 'D', hand: false, ind: 1, lastEdge: inEdge });
  updatePlayerNav(P);
  assert.ok(P.jx, 'in junction');
  assert.equal(laneCurvatureFor(KEYS), null);
});

test('the help steering through a bend does not switch the indicator off; the driver steering does', () => {
  for (const [assisted, kept] of [
    [true, true],
    [false, false],
  ]) {
    playerReset(0, 0, 0, 6);
    Object.assign(P, { gear: 'D', hand: false, ind: 1, indArm: false });
    const opt = { trans: 'auto' };
    for (let i = 0; i < 2 / DT; i++)
      playerStep(DT, assisted ? { ...opt, laneCurvature: 0.1 } : opt, { ...KEYS, right: !assisted });
    for (let i = 0; i < 3 / DT; i++) playerStep(DT, assisted ? { ...opt, laneCurvature: 0 } : opt, KEYS);
    assert.equal(P.ind === 1, kept, assisted ? 'help steering' : 'driver steering');
  }
});

test('a short steer to keep to the side at walking pace leaves the indicator on; the turn itself switches it off', () => {
  for (const kmh of [5, 10, 16, 25])
    for (const side of [-1, 1]) {
      playerReset(0, 0, 0, kmh / 3.6);
      Object.assign(P, { gear: 'D', hand: false, ind: side });
      const steer = (seconds, on) => {
        for (let i = 0; i < seconds / DT; i++) {
          P.sv = kmh / 3.6;
          playerStep(DT, { trans: 'auto' }, { ...KEYS, right: on && side > 0, left: on && side < 0 });
        }
      };
      steer(0.35, true);
      steer(1.5, false);
      assert.equal(P.ind, side, kmh + ' km/h, short steer');
      for (let i = 0; i < 400 && Math.abs(P.h) < 1.4; i++) steer(DT, true);
      steer(2.5, false);
      assert.equal(P.ind, 0, kmh + ' km/h, after the turn');
    }
});

test('strong help on the Autobahn keeps the car in the lane it is in', () => {
  freshDrive();
  playerReset(1000, CW.laneE[0] + 0.5, 0, 30);
  EX.ab.zone = 0;
  assert.ok(laneCurvatureFor(KEYS) < 0, 'steers back toward the middle of the right lane');
  P.z = CW.laneE[1] + 0.5;
  EX.ab.zone = 1;
  assert.ok(laneCurvatureFor(KEYS) < 0, 'and in the left lane toward its middle, not back to the right lane');
  EX.ab.zone = null;
});

function speedSwing(speedHelp) {
  playerReset(0, 0, 0, 12);
  Object.assign(P, { gear: 'D', hand: false });
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < 12 / DT; i++) {
    const t = i * DT;
    playerStep(DT, { trans: 'auto', speedHelp }, { gas: t % 0.8 < 0.25 });
    if (t > 6) {
      lo = Math.min(lo, P.v);
      hi = Math.max(hi, P.v);
    }
  }
  return hi - lo;
}

test('strong help smooths a jabbed gas key above 25 km/h: the speed swings less', () => {
  const rough = speedSwing(false);
  const smooth = speedSwing(true);
  assert.ok(smooth < rough * 0.7, `swing ${smooth.toFixed(2)} vs ${rough.toFixed(2)} m/s`);
});

test('the speed help is no cruise control: off the gas, the car still slows down', () => {
  playerReset(0, 0, 0, 14);
  Object.assign(P, { gear: 'D', hand: false });
  for (let i = 0; i < 5 / DT; i++) playerStep(DT, { trans: 'auto', speedHelp: true }, {});
  assert.ok(P.v < 13.3, `still ${P.v.toFixed(2)} m/s`);
});

test('below 25 km/h the gas key works as without help, so creeping up to a stop line is unchanged', () => {
  const creep = (speedHelp) => {
    playerReset(0, 0, 0, 4);
    Object.assign(P, { gear: 'D', hand: false });
    for (let i = 0; i < 3 / DT; i++) playerStep(DT, { trans: 'auto', speedHelp }, { gas: (i * DT) % 1 < 0.3 });
    return P.x;
  };
  assert.equal(creep(true), creep(false));
});

test('strong help never moves the car into a left-turn lane: choosing the lane stays with the player', () => {
  for (const sideways of [0, -0.15]) {
    freshDrive();
    const c = MAP.nodeList.flatMap((n) => (n.arrows ? n.conns : [])).find((x) => x.appr);
    const lane = c.in.lane[c.inIdx];
    const q = lane.at(Math.max(0, lane.len - 70));
    const h = Math.atan2(q.dz, q.dx);
    playerReset(q.x - Math.sin(h) * sideways, q.z + Math.cos(h) * sideways, h, 8);
    Object.assign(P, { gear: 'D', hand: false, ind: 0, lastEdge: c.in });
    updatePlayerNav(P);
    let inTurnLane = false;
    for (let i = 0; i < 12 / DT && !P.jx && !(P.apDist < 3); i++) {
      P.throttle = 0.1;
      driveStep(DT, KEYS, null);
      inTurnLane ||= P.inTL;
    }
    assert.ok(P.apDist < 3 || P.jx, 'reached the junction');
    assert.equal(inTurnLane, false, `started ${sideways} m off the middle`);
  }
});

test('strong help keeps lane guidance steady during a shoulder check even at low speed', () => {
  freshDrive();
  carOnLane(road(false), 1.2, -0.8);
  P.lookKey = null;
  P.lookYaw = 0;
  assert.equal(laneCurvatureFor(KEYS), null, 'off below 1.5 m/s when looking ahead');
  P.lookKey = 'shL';
  assert.ok(laneCurvatureFor(KEYS) > 0, 'holds lane smoothly while looking over the shoulder');
  P.lookKey = null;
});

test('a keyboard shoulder check also sweeps the side mirror so one tap satisfies mirror and shoulder checks', () => {
  freshDrive();
  EX.look.mirror = -99;
  EX.look.shR = -99;
  P.lookKey = 'shR';
  driveStep(DT, KEYS, () => ['shR']);
  assert.ok(EX.look.shR >= 0, 'shoulder check recorded');
  assert.ok(EX.look.mirror >= 0, 'mirror check swept automatically');
  P.lookKey = null;
});
