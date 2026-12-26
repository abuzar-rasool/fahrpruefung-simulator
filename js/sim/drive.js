import { beginSweep, contactTime } from './contact.js';
import { busEmit } from '../core/events.js';
import { bayDepth } from '../core/bays.js';
import { MAP, START, buildMap } from '../core/map.js';
import { CW, entryS } from '../core/carriageway.js';
import { useAutobahn } from '../core/autobahn.js';
import { SIM } from '../core/state.js';
import { trailStep } from '../core/retry.js';
import { featureRng } from '../core/world-format.js';
import { rollConditions } from '../core/conditions.js';
import { clamp, hyp, ms } from '../core/util.js';
import { AP, apGaze, apStart, apStep, apTurned } from './autopilot.js';
import { brakeReverse } from './brake-reverse.js';
import {
  EX,
  OBST,
  UNSAID,
  emergencyStopCommanded,
  exInit,
  exLeftRoad,
  exLook,
  exRoam,
  exSay,
  exStep,
  exSummary,
  lateralSpeed,
  offRoadMargin,
  onGore,
  reroute,
} from './examiner.js';
import { CAR, P, WHEEL_MAX, gearboxStep, playerReset, playerStep } from './player.js';
import { kerbGuardFor, laneCurvatureFor, speedHelpOn, turnDragFor, turnLoadFor } from './keyassist.js';
import { wheelStays } from './steady-wheel.js';
import { kerbDeflect, kerbResist, liveCorners, onPavement } from './kerb.js';
import { rideStep } from './road-feel.js';
import { TR, trafficInit, trafficStep, updatePlayerNav } from './traffic.js';
import { clearTrams } from './trams.js';
import { onYard } from '../core/kerbs.js';
import { levelAt } from '../core/levels.js';
import { stagePlace } from './topic-run.js';
import { dropTask } from './basictasks.js';
import { streetQuiet } from './street-events.js';
import { closeScene, openScene, sceneJudge, sceneTraffic } from './junction-scene.js';
import { junctionLookInit, junctionLookStep } from './junction-look.js';
import { readyStep, waitIfRolling, waitsForPlayer } from './ready.js';
import { RUN } from './situation-plan.js';
import { runJudge, runTraffic, startRun } from './situation-run.js';
import { INTRO, closeIntro, introCurvature, introPedals, introStep, openIntro } from './intro-run.js';

export const OFF_ROAD_SECONDS = 3;
export const STUCK_SECONDS = 5;
const SCENE_TRAFFIC = 0.6;
const BEFORE_JUNCTION_M = 5;
const ROOM = { step: 4, ahead: 12, mark: 16, least: 40, brake: 3, short: 15 };
const RESET = { offT: 0, stuckT: 0 };

function resetWatch() {
  RESET.offT = 0;
  RESET.stuckT = 0;
}
function playerPose(x, z, h, v) {
  const keep = { ind: P.ind, gear: P.gear, level: P.level };
  playerReset(x, z, h, v);
  P.level = keep.level;
  if (v) {
    P.ind = 0;
    P.gear = 'D';
    P.hand = false;
  } else Object.assign(P, { gear: keep.gear || 'D' });
}
function clearAround(x, z, r) {
  TR.veh = TR.veh.filter((w) => hyp(w.x - x, w.z - z) > r);
  TR.ab = TR.ab.filter((w) => w.dir < 0 || hyp(w.x - x, w.z - z) > r);
  TR.peds = TR.peds.filter((w) => hyp(w.x - x, w.z - z) > r);
  clearTrams(TR, x, z, r);
}

function placeOnAutobahn({ at, v }) {
  const e = MAP.edges[CW.edgeAt(at).id];
  const q = CW.world(at, CW.laneE[0]);
  playerReset(q.x, q.z, CW.worldHeading(at, 0), v);
  P.level = CW.levelAt(at);
  P.lastEdge = e;
  return true;
}

function laneToTake({ scene }, e) {
  if (scene?.from !== e.id) return null;
  const conn = MAP.nodes[scene.node].connMap[e.id].find((c) => !c.far && !c.bike && c.out.id === scene.out);
  return conn?.appr || conn?.lead || null;
}
function placeAtSpot(spot) {
  if (spot?.at != null) return placeOnAutobahn(spot);
  const e = spot && MAP.edges[spot.edgeId];
  if (!e) return false;
  SIM.offroad = false;
  if (spot.parked) {
    const c = e.poly.at(spot.s);
    const off = e.hw + 1.15;
    playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
    P.lastEdge = e;
    return true;
  }
  const lane = laneToTake(spot, e) || e.lane[e.oneway ? 0 : spot.dir || 0] || e.lane[0];
  const s = clamp(spot.s, 4, Math.max(4, lane.len - 4));
  const q = lane.at(s);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), spot.v || 0);
  P.level = levelAt(e, e.poly.project(q.x, q.z).s);
  P.hand = !!spot.hold;
  P.gear = 'D';
  P.lastEdge = e;
  return true;
}

export function placeOnRoad(car = P) {
  const { jx } = car;
  const e = jx ? jx.inEdge : car.e || car.lastEdge;
  if (!e) return null;
  const towardsEnd = jx ? e.nb === jx.node : !car.dir;
  const dir = e.oneway || towardsEnd ? 0 : 1;
  const lane = e.lane[dir] || e.lane[0];
  const mouth = lane.len - ((dir ? e.trimA : e.trimB) || 0) - BEFORE_JUNCTION_M;
  const s = jx ? mouth : Math.min(lane.project(car.x, car.z).s, mouth);
  return { edgeId: e.id, dir, s, hold: true };
}

function followPlan({ plan, stage }) {
  EX.plan = plan.map((step) => ({ ...step }));
  stagePlace(stage);
}

export function startSimDrive(mode, keepConditions = false, spot = null) {
  closeScene();
  closeIntro();
  buildMap();
  if (MAP.ab) useAutobahn(MAP, spot?.ab || 'main');
  if (MAP.info.city) for (const st of MAP.route) if (MAP.nodes[st.node]) liveCorners(MAP.nodes[st.node]);
  if (!keepConditions)
    rollConditions(undefined, spot?.typical, MAP.world ? featureRng(MAP.seed, 'conditions:' + START.edge) : null);
  TR.density = spot?.intro ? 0 : +SIM.cond.dens * (spot?.scene ? SCENE_TRAFFIC : 1);
  P.lookYaw = 0;
  P.lookPitch = 0;
  resetWatch();
  const custom = mode === 'free' && spot && placeAtSpot(spot);
  if (!custom) {
    const e = MAP.edges[START.edge];
    const c = e.poly.at(START.s);
    const off = e.hw + 1.15;
    playerReset(c.x - c.dz * off, c.z + c.dx * off, Math.atan2(c.dz, c.dx), 0);
  }
  trafficInit(P);
  if (custom) clearAround(P.x, P.z, clearRoom(P.v));
  exInit(mode === 'free' ? 'free' : 'exam', P);
  junctionLookInit();
  startRun(mode, !!(custom && spot.plan));
  if (custom && !spot.parked) EX.started = true;
  if (custom) exRoam(spot);
  if (custom && spot.plan) followPlan(spot);
  AP.on = false;
  if (mode === 'demo') {
    streetQuiet();
    apStart();
    P.hand = false;
  }
  updatePlayerNav(P);
  P.navEv.length = 0;
  if (custom && spot.scene) openScene(spot.scene);
  if (custom && spot.intro) openIntro(spot);
  waitIfRolling();
}

export function jumpToSpot(spot) {
  if (INTRO.now) {
    startSimDrive('free', true, spot);
    return true;
  }
  closeScene();
  if (!placeAtSpot(spot)) return false;
  clearAround(P.x, P.z, clearRoom(P.v));
  Object.assign(EX, {
    crash: null,
    stopped: null,
    fade: null,
    teleport: null,
    plan: [],
    timers: {},
    started: !spot.parked,
  });
  EX.ab.zone = null;
  exRoam(spot);
  startRun('free', false, RUN.done);
  updatePlayerNav(P);
  P.navEv.length = 0;
  resetWatch();
  waitIfRolling();
  return true;
}

export function laneHeadingForKeySteering(ctl) {
  if (!ctl.keySteer || SIM.opt.steer === 'mouse' || P.jx || EX.task || EX.inBay) return null;
  if (EX.ab.zone != null) return typeof EX.ab.zone === 'number' ? CW.worldHeading(CW.local(P.x, P.z).s, 0) : null;
  const loc = P.loc;
  if (!loc || !P.e || loc.e !== P.e || SIM.offroad) return null;
  const along = P.e.poly.at(loc.s);
  return Math.atan2(along.dz, along.dx) + (P.dir ? Math.PI : 0);
}

export function driveStep(dt, ctl, looks) {
  readyStep(ctl);
  if (waitsForPlayer()) {
    looks?.(dt);
    return;
  }
  const sweep = beginSweep(P, TR);
  P.demo = AP.on;
  if (AP.on) {
    const previousSpeed = P.v;
    apStep(dt, P);
    P.sv = AP.rev ? -P.v : P.v;
    P.acc = clamp((P.v - previousSpeed) / dt, -10, 4);
    P.thrEff = P.throttle = P.v > 0 ? clamp((P.acc + 0.00029 * P.v * P.v + 0.11) / 3.4, 0, 1) : 0;
    gearboxStep(dt);
    if (AP.wheel != null) P.wheel += (AP.wheel - P.wheel) * 0.25;
    else P.wheel += (clamp((P.yawRate / Math.max(P.v, 2)) * CAR.L * CAR.ratio, -WHEEL_MAX, WHEEL_MAX) - P.wheel) * 0.2;
    P.apLook = apGaze(dt);
  } else {
    P.apLook = null;
    SIM.offroad = !!(
      P.loc &&
      !P.jx &&
      EX.ab.zone == null &&
      P.loc.dist > P.loc.e.hw + 0.4 &&
      !EX.inBay &&
      !onPavement(P.loc) &&
      !onYard(P.x, P.z)
    );
    const emergencyStop = emergencyStopCommanded();
    const kerbGuard = kerbGuardFor(ctl);
    const laneCurvature = introCurvature(ctl) ?? laneCurvatureFor(ctl);
    const steady = wheelStays(ctl, dt);
    playerStep(
      dt,
      {
        mouse: SIM.opt.steer === 'mouse',
        offroad: SIM.offroad,
        kerb: kerbResist(P, EX.task && EX.task.corner ? EX.task.I.n : null),
        kerbDeflect: kerbDeflect(P, EX.task && EX.task.corner ? EX.task.I.n : null),
        sens: SIM.opt.steerSens,
        laneHeading: laneHeadingForKeySteering(ctl),
        kerbGuard,
        turnLoad: turnLoadFor(ctl),
        turnDrag: turnDragFor(ctl),
        laneCurvature,
        wheelStays: steady && !kerbGuard && laneCurvature == null,
        inTask: !!EX.task,
        speedHelp: speedHelpOn(),
        speedLimit: SIM.opt.speedAssist && !SIM.offroad && !emergencyStop ? EX.limitNow : null,
        emergencyStop,
        trans: SIM.opt.trans,
        wet: !!(SIM.env && SIM.env.wet),
        wheelDeg: SIM.opt.wheelDeg,
      },
      brakeReverse(dt, introPedals(ctl)),
    );
  }
  P.waitT = P.v < 0.3 ? P.waitT + dt : 0;
  if (looks) {
    const seen = looks(dt);
    if (!AP.on) {
      for (const k of seen) {
        exLook(k);
        if ((k === 'shL' || k === 'shR') && (P.lookKey === k || P.lookHeld === k || P.padLook != null))
          exLook('mirror');
      }
    }
  }
  updatePlayerNav(P);
  rideStep(dt, P, TR.time, EX.task && EX.task.corner ? EX.task.I.n : null);
  sceneTraffic(dt);
  runTraffic(dt);
  trafficStep(dt);
  exStep(dt, sweep);
  if (EX.stopped && !EX.stopped.place) EX.stopped.place = placeToGoOn();
  if (!AP.on) junctionLookStep();
  sceneJudge();
  runJudge(dt);
  introStep(dt);
  trailStep(P, EX);
  watchOffRoad(dt);
  if (EX.ab.zone != null && P.ind && !AP.on) {
    if (EX.t - EX.ab.lcT > 1.5 && EX.t - EX.ab.lcT < 1.7 && Math.abs(lateralSpeed(P)) < 0.3) P.ind = 0;
  }
  if (EX.teleport) {
    const T = EX.teleport;
    EX.teleport = null;
    playerPose(T.x, T.z, T.h, T.v);
    P.level = T.level ?? P.level;
    clearAround(T.x, T.z, T.clear || 30);
    updatePlayerNav(P);
    P.navEv.length = 0;
    EX.timers = {};
    resetWatch();
    if (T.turned && AP.on) apTurned(P);
  }
}

function nearAutobahn() {
  if (EX.ab.zone != null) return true;
  if (!CW.on) return false;
  const F = CW.local(P.x, P.z);
  return F.s > entryS() && F.s < CW.decel[1] && F.d < CW.dOuterE + 3 && F.d > CW.dMedE - 3;
}

function offRoadGap() {
  const loc = P.loc;
  if (!loc) return Infinity;
  if (onYard(P.x, P.z) || onGore(P) || EX.timers.wrongway > 0) return -1;
  const gap =
    loc.dist -
    loc.e.hw -
    (EX.inBay ? Math.max(bayDepth(loc.e.bay) + 0.3, offRoadMargin(loc.e, loc)) : offRoadMargin(loc.e, loc));
  if (gap <= 0 || !P.jx) return gap;
  let nearest = Infinity;
  for (const c of P.jx.node.conns) nearest = Math.min(nearest, c.poly.project(P.x, P.z).dist);
  return Math.min(gap, nearest - 6);
}
function watchOffRoad(dt) {
  const watched = !AP.on && !EX.crash && EX.phase === 'drive' && !nearAutobahn();
  const off = watched && offRoadGap() > 0;
  if (off && RESET.offT === 0) exLeftRoad();
  RESET.offT = off ? RESET.offT + dt : 0;
  const inGear = P.gear === 'R' || P.gear === 'D' || (/^[1-6]$/.test(P.gear) && P.clEng > 0.5);
  const pulling = P.throttle > 0.3 && !P.hand && !P.stalled && inGear;
  const stuck = watched && !EX.task && !!SIM.offroad && pulling && P.v < 0.3;
  RESET.stuckT = stuck ? RESET.stuckT + dt : 0;
  if (RESET.offT > OFF_ROAD_SECONDS) resetCar('offroad');
  else if (RESET.stuckT > STUCK_SECONDS) resetCar('stuck');
}

function putBackOnRoad() {
  let done = false;
  if (nearAutobahn()) {
    const s = CW.local(P.x, P.z).s - 15;
    const q = CW.world(s, CW.laneE[0]);
    playerPose(q.x, q.z, CW.worldHeading(s, 0), ms(90));
    clearAround(P.x, P.z, 110);
    done = true;
  } else {
    const e = (P.loc && P.loc.dist < 60 ? P.loc.e : null) || P.lastEdge;
    if (e) {
      const ln = e.lane[e.oneway ? 0 : P.dir || 0] || e.lane[0];
      const s = clamp(ln.project(P.x, P.z).s - 10, 2, ln.len - 2);
      const q = ln.at(s);
      playerPose(q.x, q.z, Math.atan2(q.dz, q.dx), 0);
      P.level = levelAt(e, e.poly.project(q.x, q.z).s);
      P.hand = false;
      clearAround(q.x, q.z, 28);
      done = true;
    }
  }
  if (!done) {
    const e = MAP.edges[START.edge];
    const c = e.lane[0].at(20);
    playerPose(c.x, c.z, Math.atan2(c.dz, c.dx), 0);
    P.hand = false;
    clearAround(c.x, c.z, 28);
  }
  EX.crash = EX.stopped = null;
  findWayAgain();
}

function findWayAgain() {
  EX.ab.zone = null;
  EX.prioArm = null;
  EX.timers = {};
  for (const st of EX.plan.slice(0, 2)) Object.assign(st, UNSAID);
  updatePlayerNav(P);
  P.navEv.length = 0;
  resetWatch();
}

function placeToGoOn() {
  if (!nearAutobahn()) return placeOnRoad();
  return { at: CW.local(P.x, P.z).s - 15, v: ms(Math.min(90, EX.limitNow)) };
}

function roomAt(e, lane, s) {
  for (let ahead = 0; ahead <= ROOM.ahead; ahead += ROOM.step) {
    const q = lane.at(Math.min(s + ahead, lane.len));
    const along = e.poly.project(q.x, q.z).s;
    if ([e.rail, e.zebra].some((mark) => mark != null && Math.abs(along - mark) < ROOM.mark)) return false;
    if (e.narrow && along > e.narrow.s0 - P.len && along < e.narrow.s1 + P.len) return false;
    const car = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), len: P.len, wid: P.wid, lv: levelAt(e, along) };
    if ([...OBST, ...TR.parked].some((other) => contactTime(car, other) < Infinity)) return false;
  }
  return true;
}
function roadInto(e, dir) {
  const n = dir ? e.nb : e.na;
  const bend = ({ poly }) => Math.abs(poly.turn(0, poly.len));
  const ways = Object.values(n.connMap || {})
    .flat()
    .filter((c) => c.out === e && c.outIdx === dir && c.in !== e && !c.bike && !c.far)
    .sort((a, b) => bend(a) - bend(b));
  return ways[0] && { edgeId: ways[0].in.id, dir: ways[0].inIdx, s: ways[0].in.lane[ways[0].inIdx].len, hold: true };
}
function withRoom(place, back = 3) {
  const e = MAP.edges[place.edgeId];
  const lane = e.lane[place.dir] || e.lane[0];
  const before = back && lane.len <= ROOM.short && roadInto(e, place.dir);
  if (before) return withRoom(before, back - 1);
  const mouth = lane.len - ((place.dir ? e.trimA : e.trimB) || 0) - BEFORE_JUNCTION_M;
  for (let s = Math.min(place.s, mouth); s >= ROOM.step; s -= ROOM.step) if (roomAt(e, lane, s)) return { ...place, s };
  return place;
}
const clearRoom = (v) => Math.max(ROOM.least, v + (v * v) / (2 * ROOM.brake));

export const canKeepDriving = () => SIM.mode === 'exam' && !!EX.stopped?.place && EX.plan.length > 0;

export function keepDriving() {
  const { place } = EX.stopped;
  Object.assign(EX, {
    test: { faults: EX.faults, summary: exSummary() },
    faults: [],
    cool: {},
    phase: 'drive',
    stopped: null,
    crash: null,
    fade: null,
    teleport: null,
    speedIncident: null,
    speedWarning: false,
    started: true,
  });
  RUN.done = [];
  const street = place.edgeId && MAP.edges[place.edgeId];
  placeAtSpot(street ? withRoom(place) : place);
  clearAround(P.x, P.z, clearRoom(ms(street ? street.limit : 100)));
  findWayAgain();
  dropTask();
  waitIfRolling();
  const [next] = EX.plan;
  if (next && !next.ab && P.apNode && P.apNode.id !== next.node) reroute(P.e, P.dir);
  sayDriveOn('›');
}

function sayDriveOn(icon) {
  if (EX.roam) exSay('Wir fahren hier weiter.', 'We carry on from here.', icon);
  else exSay('Bitte fahren Sie weiter. Ich sage Ihnen den Weg an.', 'Please drive on. I will tell you the way.', icon);
}

export function recoverCar() {
  putBackOnRoad();
  waitIfRolling();
  sayDriveOn(SIM.mode === 'exam' ? '' : '›');
}

function resetCar(reason) {
  const before = { speedKmh: Math.round(P.v * 3.6), seconds: Math.max(RESET.offT, RESET.stuckT) };
  putBackOnRoad();
  sayDriveOn('↺');
  busEmit('carReset', { reason, road: P.e ? P.e.kind : null, ...before });
}
