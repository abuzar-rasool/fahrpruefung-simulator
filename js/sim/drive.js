// One drive in the simulation, without screens or devices: setting it up, the fixed-step update and putting the car
// back on the road after a crash. The app (app/main.js) adds the screens around it; tests run it headless.
import { AB, MAP, START, buildMap } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms } from '../core/util.js';
import { AP, apStart, apStep } from './autopilot.js';
import { EX, exInit, exLook, exStep } from './examiner.js';
import { CAR, P, WHEEL_MAX, playerReset, playerStep } from './player.js';
import { TR, trafficInit, trafficStep, updatePlayerNav } from './traffic.js';

// Puts the car at a point; moving (v > 0) means in gear with the indicator off, standing keeps the gear
export function playerPose(x, z, h, v) { const keep = { ind: P.ind, gear: P.gear }; playerReset(x, z, h, v); if (v) { P.ind = 0; P.gear = 'D'; P.hand = false; } else Object.assign(P, { gear: keep.gear || 'D' }); }
// Removes traffic near a point, so a car that is put back does not land in another one
export function clearAround(x, z, r) { TR.veh = TR.veh.filter((w) => hyp(w.x - x, w.z - z) > r); TR.ab = TR.ab.filter((w) => w.dir < 0 || hyp(w.x - x, w.z - z) > r); TR.peds = TR.peds.filter((w) => hyp(w.x - x, w.z - z) > r); }

// A new drive: the town, the car in its parking bay, traffic, the examiner, and the demonstration driver for 'demo'
export function startSimDrive(mode) {
  buildMap(); TR.density = +SIM.opt.dens;
  const e = MAP.edges[START.edge], c = e.poly.at(START.s), off = e.hw + 1.15;
  P.lookYaw = 0; P.lookPitch = 0; playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
  trafficInit(P); exInit(mode === 'free' ? 'free' : 'exam', P); AP.on = false; if (mode === 'demo') { apStart(); P.hand = false; }
  updatePlayerNav(P); P.navEv.length = 0;
}

// One fixed simulation step. ctl: the controls snapshot (input/controls.js readControls); looks(dt): turns the view and
// returns the looks made this step (input/look.js), or null headless. The demonstration driver drives and looks by itself.
export function driveStep(dt, ctl, looks) {
  if (AP.on) { apStep(dt, P); P.sv = AP.rev ? -P.v : P.v; if (AP.wheel != null) P.wheel += (AP.wheel - P.wheel) * 0.25; else P.wheel += (clamp(P.yawRate / Math.max(P.v, 2) * CAR.L * CAR.ratio, -WHEEL_MAX, WHEEL_MAX) - P.wheel) * 0.2; const t = EX.t; P.apLook = t - EX.look.shL < 0.05 ? 'shL' : t - EX.look.shR < 0.05 ? 'shR' : t - EX.look.mirror < 0.05 ? 'mirror' : null; }
  else { P.apLook = null; SIM.offroad = !!(P.loc && !P.jx && EX.ab.zone == null && P.loc.dist > P.loc.e.hw + 0.4 && !EX.inBay); playerStep(dt, { mouse: SIM.opt.steer === 'mouse', offroad: SIM.offroad, sens: SIM.opt.steerSens, isa: SIM.opt.isa && SIM.help ? (isFinite(EX.limitNow) ? EX.limitNow : 130) : 0, trans: SIM.opt.trans, wet: !!(SIM.env && SIM.env.wet), wheelDeg: SIM.opt.wheelDeg }, ctl); }
  P.waitT = P.v < 0.3 ? P.waitT + dt : 0;
  // the view follows every look (also the demonstration driver's); the examiner gets the driver's own looks
  if (looks) { const seen = looks(dt); if (!AP.on) for (const k of seen) exLook(k); }
  updatePlayerNav(P); trafficStep(dt); exStep(dt);
  // Comfort indicator: switches off by itself once an Autobahn lane change is complete
  if (EX.ab.zone != null && P.ind && !AP.on) { if (EX.t - EX.ab.lcT > 1.5 && EX.t - EX.ab.lcT < 1.7 && Math.abs(P.v * Math.sin(P.h)) < 0.3) P.ind = 0; }
  if (EX.teleport) { const T = EX.teleport; EX.teleport = null; playerPose(T.x, T.z, T.h, T.v); clearAround(T.x, T.z, T.clear || 30); updatePlayerNav(P); P.navEv.length = 0; EX.timers = {}; }
}

// After a crash: back onto the road a little behind where it happened (on the Autobahn: into the right lane, moving)
export function recoverCar() {
  let done = false;
  if (EX.ab.zone != null || (P.x > AB.accel[0] && P.x < AB.decel[1] && P.z < AB.zOuterE + 3 && P.z > AB.zMedE - 3)) { playerPose(P.x - 15, AB.laneE[0], 0, ms(90)); clearAround(P.x, P.z, 110); done = true; }
  else {
    const e = (P.loc && P.loc.dist < 25 ? P.loc.e : null) || P.lastEdge;
    if (e) { const ln = e.lane[e.oneway ? 0 : P.dir || 0] || e.lane[0], s = clamp(ln.project(P.x, P.z).s - 10, 2, ln.len - 2), q = ln.at(s); playerPose(q.x, q.z, Math.atan2(q.dz, q.dx), 0); P.hand = false; clearAround(q.x, q.z, 28); done = true; }
  }
  if (!done) { const e = MAP.edges[START.edge], c = e.lane[0].at(20); playerPose(c.x, c.z, Math.atan2(c.dz, c.dx), 0); P.hand = false; clearAround(c.x, c.z, 28); }
  EX.crash = null; EX.ab.zone = null; EX.timers = {}; updatePlayerNav(P); P.navEv.length = 0;
}
