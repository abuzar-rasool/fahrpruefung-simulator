import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, RB } from '../../js/core/map.js';
import { CW } from '../../js/core/carriageway.js';
import { SIM } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { laneCurvatureFor, turnCurvatureFor, turnDragFor } from '../../js/sim/keyassist.js';
import { kerbState, TYRE } from '../../js/sim/kerb.js';
import { P, playerReset, playerStep } from '../../js/sim/player.js';
import { TR, updatePlayerNav } from '../../js/sim/traffic.js';

const DT = 1 / 60;
const KEYS = { keySteer: true };

function freshDrive(level = 'full') {
  SIM.opt.keyAssist = level;
  SIM.opt.steer = 'keys';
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
  Object.assign(P, { gear: 'D', hand: false, ind: 0, steerT: 0, steerDir: 0, lastEdge: e });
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

test('light help keeps the old keyboard help: it holds the heading but does not centre the car', () => {
  freshDrive('light');
  const lane = carOnLane(road(false), 9, -0.6);
  drive(KEYS, 5);
  assert.ok(offLane(lane) > 0.4, `moved to ${offLane(lane).toFixed(2)} m`);
});

test('strong help follows a curve (the Autobahn slip road) with no key pressed and never touches a kerb', () => {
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

test('rough steering: a short jab of the key moves the car, then the help brings it back into the lane', () => {
  freshDrive();
  const lane = carOnLane(road(false), 10);
  drive((t) => ({ ...KEYS, right: t < 0.35 }), 5);
  assert.ok(offLane(lane) < 0.2, `${offLane(lane).toFixed(2)} m off`);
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

test('a steer key held toward the kerb still reaches the kerb with strong help, so the kerb fault stays', () => {
  freshDrive();
  carOnLane(road(false), 6);
  let touched = false;
  drive({ ...KEYS, right: true }, 3, () => {
    touched ||= kerbState(P, null).worst.overlap > TYRE.touch;
  });
  assert.equal(touched, true);
});

function rightTurn() {
  for (const n of MAP.nodeList) {
    if (!['rvl', 'prio', 'light'].includes(n.type)) continue;
    for (const c of n.conns) {
      if (c.turn !== 'right' || c.bike) continue;
      if (Math.abs(Math.abs(wrapPi(c.poly.heading(c.poly.len) - c.poly.heading(0))) - Math.PI / 2) < 0.1)
        return { n, c };
    }
  }
  return null;
}

function inTurn(speed) {
  const { n, c } = rightTurn();
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id] && n.connMap[e.id].includes(c));
  const start = c.poly.at(1.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), speed);
  Object.assign(P, { gear: 'D', hand: false, lastEdge: inEdge });
  updatePlayerNav(P);
  return { n, c, h0: P.h };
}

function crossing() {
  for (const n of MAP.nodeList) {
    if (!['rvl', 'prio'].includes(n.type)) continue;
    for (const [inId, cs] of Object.entries(n.connMap)) {
      const right = cs.find((c) => c.turn === 'right' && !c.bike);
      const straight = cs.find((c) => c.turn === 'straight' && !c.bike);
      const e = MAP.edges[inId];
      if (right && straight && e.kind === 'town' && !e.oneway && right.in.lane[right.inIdx].len > 30)
        return { n, right, straight };
    }
  }
  return null;
}

function beforeJunction(c, speed) {
  const lane = c.in.lane[c.inIdx];
  const q = lane.at(lane.len - 8);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), speed);
  Object.assign(P, { gear: 'D', hand: false, ind: 0, lastEdge: c.in });
  updatePlayerNav(P);
}

test('strong help: a quick correction tap while driving straight through a junction does not turn the car', () => {
  freshDrive();
  const { right, straight } = crossing();
  beforeJunction(right, 4);
  let tapped = 0;
  for (let i = 0; i < 6 / DT; i++) {
    P.throttle = 0.2;
    const tap = P.jx && tapped < 0.15;
    if (tap) tapped += DT;
    driveStep(DT, { ...KEYS, right: tap }, null);
  }
  assert.ok(tapped > 0, 'tapped in the junction');
  assert.equal(P.e, straight.out, 'went straight on');
});

function turnIn(right, n, letGo) {
  beforeJunction(right, 4);
  P.ind = 1;
  let worst = -Infinity;
  let held = 0;
  let released = false;
  for (let i = 0; i < 8 / DT; i++) {
    P.throttle = 0.2;
    const turned = P.jx && P.jx.h0 != null ? wrapPi(P.h - P.jx.h0) : 0;
    if (P.jx && turned < 0.35 && !released) held += DT;
    else if (held && letGo) released = true;
    driveStep(DT, { ...KEYS, right: !!P.jx && !released }, null);
    worst = Math.max(worst, kerbState(P, n).worst.overlap);
  }
  return { worst, held };
}

test('strong help: steer into the turn, let go, and the help finishes the turn and the indicator switches off', () => {
  freshDrive();
  const { n, right } = crossing();
  const holding = turnIn(right, n, false);
  const { worst, held } = turnIn(right, n, true);
  const lane = right.out.lane[right.outIdx];
  const at = lane.at(lane.project(P.x, P.z).s);
  assert.ok(held < 1.2, `key held ${held.toFixed(2)} s`);
  assert.equal(P.e, right.out, 'in the new street');
  assert.ok(offLane(lane) < 0.3, `${offLane(lane).toFixed(2)} m off the lane`);
  assert.ok(Math.abs(wrapPi(P.h - Math.atan2(at.dz, at.dx))) < 0.1, 'straight along the lane');
  assert.ok(worst <= holding.worst + 0.02, `closer to the kerb than holding the key: ${worst} vs ${holding.worst}`);
  assert.equal(P.ind, 0, 'indicator cancelled after the turn');
});

test('light help: let go of the turn key and the car straightens, as before', () => {
  freshDrive('light');
  const { h0 } = inTurn(4);
  for (let i = 0; i < 3 / DT; i++) {
    P.throttle = 0.2;
    driveStep(DT, { ...KEYS, right: i * DT < 0.3 }, null);
  }
  assert.ok(wrapPi(P.h - h0) < Math.PI / 4, `turned ${((wrapPi(P.h - h0) * 180) / Math.PI).toFixed(0)} deg`);
});

test('the help never picks a direction in a junction: without a steer key it follows no turn', () => {
  freshDrive();
  inTurn(4);
  assert.equal(laneCurvatureFor(KEYS), null);
  assert.equal(turnCurvatureFor(KEYS), null);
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

test('strong help keeps the car on the ring of a roundabout without choosing an exit', () => {
  freshDrive();
  const n = MAP.nodeList.find((m) => m.type === 'roundabout');
  const rc = (n.rb || RB).rc;
  const inEdge = MAP.edgeList.find((e) => n.connMap[e.id]);
  const th = 0.4;
  playerReset(n.x + rc * Math.cos(th), n.z + rc * Math.sin(th), th - Math.PI / 2, 5);
  Object.assign(P, { gear: 'D', hand: false, lastEdge: inEdge });
  updatePlayerNav(P);
  P.jx = P.jx || { node: n, inEdge };
  assert.ok(laneCurvatureFor(KEYS) < 0, 'curves along the ring');
  let worst = 0;
  for (let i = 0; i < 2 / DT; i++) {
    const k = laneCurvatureFor(KEYS);
    playerStep(DT, { trans: 'auto', laneCurvature: k }, KEYS);
    worst = Math.max(worst, Math.abs(Math.hypot(P.x - n.x, P.z - n.z) - rc));
  }
  assert.ok(worst < 0.6, `left the ring line by ${worst.toFixed(2)} m`);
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

test('strong help takes the car through a bend at a corner of the town, where there is only one way to go', () => {
  freshDrive();
  const n = MAP.nodeList.find(
    (m) =>
      m.type === 'pass' &&
      Object.values(m.connMap)
        .flat()
        .some((c) => !c.bike && Math.abs(wrapPi(c.poly.heading(c.poly.len) - c.poly.heading(0))) > 1.2),
  );
  const c = Object.values(n.connMap)
    .flat()
    .find((x) => !x.bike && Math.abs(wrapPi(x.poly.heading(x.poly.len) - x.poly.heading(0))) > 1.2);
  const start = c.poly.at(0.5);
  playerReset(start.x, start.z, Math.atan2(start.dz, start.dx), 3.5);
  Object.assign(P, { gear: 'D', hand: false, lastEdge: c.in });
  updatePlayerNav(P);
  assert.ok(P.jx, 'in the bend');
  let touched = false;
  for (let i = 0; i < 6 / DT; i++) {
    P.throttle = 0.2;
    driveStep(DT, KEYS, null);
    touched ||= kerbState(P, n).worst.overlap > TYRE.touch;
  }
  const lane = c.out.lane[c.outIdx];
  assert.equal(P.e, c.out, 'in the next street');
  assert.ok(offLane(lane) < 0.3, `${offLane(lane).toFixed(2)} m off the lane`);
  assert.equal(touched, false);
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

test('a short, signalled steer at entry starts the indicated turn and countersteering cancels help', () => {
  freshDrive();
  const { right } = crossing();
  beforeJunction(right, 4);
  P.ind = 1;
  let held = 0;
  for (let i = 0; i < 240; i++) {
    const steer = !!P.jx || P.apDist < 0;
    if (steer) held += DT;
    P.sv = P.v = 4;
    driveStep(DT, { ...KEYS, right: steer }, null);
    if (P.jx?.helpConn) break;
  }
  assert.ok(held > 0 && held < 0.85);
  assert.equal(P.jx?.helpConn?.id, right.id);
  assert.ok(laneCurvatureFor(KEYS) > 0);
  assert.equal(turnCurvatureFor({ ...KEYS, left: true }), null);
  assert.equal(P.jx.helpConn, null);
});

test('a signalled steer tapped just before a junction latches when the car crosses into it and holds down to walking pace', () => {
  freshDrive();
  const { right } = crossing();
  const lane = right.in.lane[right.inIdx];
  const q = lane.at(lane.len - 4.2);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 4);
  Object.assign(P, { gear: 'D', hand: false, ind: 1, lastEdge: right.in });
  updatePlayerNav(P);
  assert.equal(P.jx, null);
  for (let i = 0; i < 6; i++) {
    P.sv = P.v = 4;
    driveStep(DT, { ...KEYS, right: true }, null);
  }
  assert.ok(P.turnIntent, 'remembered turn intent before entry');
  for (let i = 0; i < 90 && !P.jx; i++) {
    P.sv = P.v = 4;
    driveStep(DT, KEYS, null);
  }
  assert.ok(P.jx, 'entered the junction');
  P.sv = P.v = 1.2;
  assert.ok(laneCurvatureFor(KEYS) > 0, 'latched turn still follows at 1.2 m/s');
  assert.equal(P.jx.helpConn.id, right.id);
});

test('cancelling the indicator or letting time expire clears remembered turn intent before entry', () => {
  freshDrive();
  const { right } = crossing();
  const lane = right.in.lane[right.inIdx];
  const q = lane.at(lane.len - 4.2);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 4);
  Object.assign(P, { gear: 'D', hand: false, ind: 1, lastEdge: right.in });
  updatePlayerNav(P);
  driveStep(DT, { ...KEYS, right: true }, null);
  assert.ok(P.turnIntent);
  P.ind = 0;
  driveStep(DT, KEYS, null);
  assert.equal(P.turnIntent, null);
  P.ind = 1;
  driveStep(DT, KEYS, null);
  assert.equal(P.turnIntent, null);
  driveStep(DT, { ...KEYS, right: true }, null);
  assert.ok(P.turnIntent);
  EX.t += 3;
  driveStep(DT, KEYS, null);
  assert.equal(P.turnIntent, null);
});

test('strong help gently eases excess entry speed into a tight signalled corner unless Shift overrides it', () => {
  freshDrive();
  const { right } = crossing();
  beforeJunction(right, 8.5);
  P.ind = 1;
  assert.ok(turnDragFor({ ...KEYS, gas: true, right: true }) > 0.5, 'eases excess speed on approach');
  assert.equal(turnDragFor({ ...KEYS, gas: true, right: true, kick: true }), 0, 'Shift keeps full power');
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
