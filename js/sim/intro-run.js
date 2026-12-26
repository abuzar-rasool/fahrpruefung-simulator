import { MAP } from '../core/map.js';
import { SIM, camInUse } from '../core/state.js';
import { clamp, hyp, ms, wrapPi } from '../core/util.js';
import { EX, connFor } from './examiner.js';
import { P, isPressed } from './player.js';
import { TR } from './traffic.js';

const GRID = 0.5;
const LINE = { after: 40, clear: 7.5 };
const PACE = { goal: ms(20), rolling: 4.2, moving: 1, stopped: 0.1, spare: 1.4, hold: 0.5 };
const LIMIT = { street: 25, turn: 20 };
const TAP = { on: 0.25, off: 0.12, far: 0.8 };
const LANE = { metres: 30, inside: 0.9, ahead: [7, 9], seconds: 1.3, calm: 0.25 };
const SIGNAL = { seconds: 3, look: 12, grace: 3 };
const KERB = { gap: 0.35, most: 1.2 };
const ROOM = { rolling: 45, stopping: 10, turning: 40, junction: 62, again: 45 };
const TURN = { signal: 50, look: 22, wait: 4, speed: 3, top: 3.3, ease: 0.7, firm: 2.6 };
const TURNED = { aligned: 0.44, past: 4, side: 1.5 };
const HELP = { ahead: 5, seconds: 0.9 };
const LOST = { side: 4.5, heading: 1.6, offroad: 0.8 };
const AGAIN_S = 6;
const SHOW = {
  gas: { from: 2.6, until: 4.2 },
  creep: { from: 0.8, until: 1.8 },
  slow: { from: 0.2, until: -0.5 },
  drift: { from: 1, until: 0.5 },
};

export const INTRO_STEPS = 6;
export const INTRO = { now: null };

const signalled = () => (P.ind < 0 ? EX.t - EX.indSince : 0);
const signalLeft = () => Math.max(0, SIGNAL.seconds - signalled());
const lookedLeft = (within = SIGNAL.look) => EX.look.shL > EX.indSince && EX.t - EX.look.shL < within;
const ready = (within) => !signalLeft() && lookedLeft(within);

function tapped(I, side) {
  if (P.sv > PACE.moving && P.wheel * side > TAP.on) I.tapped = true;
  return I.tapped && (Math.abs(P.wheel) < TAP.off || I.drift * side > TAP.far);
}

const pastTurn = (I) => I.at > I.out + TURNED.past;
const turned = (I) => pastTurn(I) && I.off > -TURNED.side && Math.abs(I.skew) < TURNED.aligned && !P.ind;

const pointAhead = (I, metres) => I.points[Math.min(I.points.length - 1, Math.round((I.at + metres) / GRID))];

function rightOfLine(I) {
  const aim = pointAhead(I, clamp(P.v * LANE.seconds, ...LANE.ahead));
  return (aim.x - P.x) * Math.sin(P.h) - (aim.z - P.z) * Math.cos(P.h);
}

const steersAlong = (I) => I.helped && I.keys;

function followLine(I) {
  const ahead = Math.max(HELP.ahead, P.v * HELP.seconds);
  const aim = pointAhead(I, ahead);
  return (2 * Math.sin(wrapPi(Math.atan2(aim.z - P.z, aim.x - P.x) - P.h))) / ahead;
}

const lookedInMirror = (I) => !camInUse() || EX.look.mirror > I.since;

const TASKS = [
  { id: 'indL', step: 1, standing: true, done: () => P.ind < 0 },
  { id: 'mirror', step: 1, standing: true, signals: true, camera: true, done: lookedInMirror },
  { id: 'shL', step: 1, standing: true, signals: true, done: (I) => EX.look.shL > I.since },
  { id: 'gas', step: 2, rolling: true, done: () => P.sv >= PACE.goal },
  { id: 'offL', step: 2, rolling: true, done: () => !P.ind },
  { id: 'left', step: 3, rolling: true, done: (I) => tapped(I, -1) },
  { id: 'right', step: 3, rolling: true, done: (I) => tapped(I, 1) },
  { id: 'lane', step: 3, rolling: true, done: (I) => I.inside >= LANE.metres },
  { id: 'stop', step: 4, done: (I) => I.braked && P.v < PACE.stopped },
  { id: 'indR', step: 5, standing: true, done: () => P.ind > 0 },
  { id: 'shR', step: 5, standing: true, done: (I) => EX.look.shR > I.since },
  { id: 'offR', step: 5, standing: true, done: () => !P.ind },
  { id: 'turn', step: 6, done: turned },
];
const SETS_OFF = ['gas', 'offL'];
const taskAt = (id) => TASKS.findIndex((task) => task.id === id);
const nextTask = (I) => TASKS.findIndex((task, k) => k > I.k && (!task.camera || camInUse()));
const lastTask = (I) => !TASKS[I.k + 1] || TASKS[I.k + 1].step > I.steps;

function lineOf({ edgeId, dir, way }) {
  const points = [];
  const add = (poly, from = 0, to = poly.len) => {
    for (let s = from; s < to; s += GRID) points.push(poly.at(s));
    return points.length * GRID;
  };
  const from = (lane) => (points.length ? 0 : lane.project(P.x, P.z).s);
  let e = MAP.edges[edgeId];
  if (!way.length) {
    const end = add(e.lane[dir], from(e.lane[dir]));
    return { points, mouth: end, out: end, end };
  }
  let conn = null;
  let mouth = 0;
  let out = 0;
  for (const step of way) {
    conn = connFor(MAP.nodes[step.node], e, step.out);
    const lane = conn.appr || conn.lead || e.lane[conn.inIdx];
    mouth = add(lane, from(lane));
    out = add(conn.poly);
    e = conn.out;
  }
  const lane = e.lane[conn.outIdx];
  return { points, mouth, out, end: add(lane, 0, Math.min(LINE.after, lane.len - GRID)) };
}

export function closeIntro() {
  if (!INTRO.now) return;
  INTRO.now = null;
  EX.quiet = false;
}

function standAtKerb({ edgeId }) {
  const e = MAP.edges[edgeId];
  const { x, z, dx, dz } = e.poly.at(e.poly.project(P.x, P.z).s);
  const beside = Math.abs((P.x - x) * -dz + (P.z - z) * dx);
  const aside = clamp(e.hw - KERB.gap - P.wid / 2 - beside, 0, KERB.most);
  P.x -= Math.sin(P.h) * aside;
  P.z += Math.cos(P.h) * aside;
}

export function openIntro(spot) {
  const line = lineOf(spot);
  standAtKerb(spot);
  const free = (c) => !line.points.some((q) => hyp(q.x - c.x, q.z - c.z) < LINE.clear);
  TR.parked = TR.parked.filter(free);
  TR.peds = TR.peds.filter(free);
  TR.pedT = Infinity;
  Object.assign(EX, { quiet: true, roam: true, plan: [] });
  const steps = spot.way.length ? INTRO_STEPS : INTRO_STEPS - 1;
  INTRO.now = { ...line, steps, again: null, offroad: 0, drift: 0, keys: true, done: false };
  place(INTRO.now);
  begin(INTRO.now, 0);
  return INTRO.now;
}

function place(I) {
  let nearest = 0;
  let gap = Infinity;
  I.points.forEach((q, k) => {
    const d = hyp(q.x - P.x, q.z - P.z);
    if (d < gap) [nearest, gap] = [k, d];
  });
  const q = I.points[nearest];
  I.gap = gap;
  I.at = nearest * GRID;
  I.off = (P.x - q.x) * -q.dz + (P.z - q.z) * q.dx;
  I.skew = wrapPi(P.h - Math.atan2(q.dz, q.dx));
  I.room = I.mouth - I.at - P.len / 2;
}

function begin(I, k) {
  Object.assign(I, { k, task: TASKS[k].id, step: TASKS[k].step, since: EX.t, cue: null, inside: 0 });
  Object.assign(I, { tapped: false, rolled: P.sv > PACE.rolling, braked: false, entered: false, helped: false });
}

function goTo(I, at, why) {
  const q = I.points[Math.round(Math.max(0, at) / GRID)];
  const pose = { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v: 0, level: 0, clear: 40, turned: true, plan: null };
  const crashed = !!EX.crash;
  EX.crash = null;
  EX.fade = { t0: EX.t, at: crashed ? EX.t : null, pose };
  if (crashed) EX.teleport = pose;
  Object.assign(I, { again: { why, t: EX.t }, rolled: false, offroad: 0, drift: 0, cue: null });
}

function goBack(I, why) {
  const turning = I.task === 'turn';
  const helped = I.helped || why === 'steer';
  if (SETS_OFF.includes(I.task)) begin(I, 0);
  else if (I.task === 'right') begin(I, taskAt('left'));
  else begin(I, I.k);
  I.helped = helped;
  goTo(I, turning ? I.mouth - ROOM.again - P.len / 2 : 0, why);
}

function lost(I, dt) {
  I.offroad = SIM.offroad ? I.offroad + dt : 0;
  return EX.crash || I.gap > LOST.side || Math.abs(I.skew) > LOST.heading || I.offroad > LOST.offroad;
}

function careless(I) {
  if (I.task !== 'turn' || I.room > 0) return false;
  const entering = !I.entered;
  I.entered = true;
  return entering ? !ready(SIGNAL.look + SIGNAL.grace) : I.at < I.out && P.ind > 0;
}

const limitOf = (I, cue, { from, until }) => (I.cue === cue ? until : from);

function drift(I) {
  if (steersAlong(I)) return null;
  if (I.drift > limitOf(I, 'moreL', SHOW.drift)) return 'moreL';
  return I.drift < -limitOf(I, 'moreR', SHOW.drift) ? 'moreR' : null;
}

function inTurn(I) {
  if (I.drift > limitOf(I, 'steer', SHOW.drift) && !steersAlong(I)) return 'steer';
  return drift(I);
}

const cancelCue = () => (P.ind < 0 ? 'cancelL' : P.ind > 0 ? 'cancelR' : null);
const tooSlow = (I, close = false) => P.v < limitOf(I, 'gas', close ? SHOW.creep : SHOW.gas);
const tooFast = (I) => P.v > Math.sqrt(TURN.speed ** 2 + 2 * TURN.ease * I.room) + limitOf(I, 'slow', SHOW.slow);

function approachCue(I) {
  if (I.room < TURN.signal && P.ind >= 0) return 'indL';
  if (I.room < TURN.look && !signalLeft() && !lookedLeft()) return 'shL';
  if (tooFast(I)) return 'slow';
  return tooSlow(I, I.room < TURN.look) && (!I.waits || I.room > TURN.wait * 2) ? 'gas' : null;
}

function turnCue(I) {
  if (I.room >= 0) return approachCue(I);
  if (!pastTurn(I)) return tooSlow(I, true) ? 'gas' : I.at < I.out ? inTurn(I) : drift(I);
  return (P.sv > PACE.moving && drift(I)) || cancelCue() || (tooSlow(I, true) ? 'gas' : null);
}

function cueNow(I) {
  const { id, rolling } = TASKS[I.k];
  if (id === 'turn') return turnCue(I);
  if (id === 'stop') return I.rolled ? 'stop' : 'gas';
  if (rolling && tooSlow(I)) return 'gas';
  if (id === 'lane') return drift(I);
  if (id === 'offL' || id === 'offR') return P.ind > 0 ? 'offR' : 'offL';
  return id;
}

const turning = (I) => I.task === 'turn' && I.room < 0 && !I.done;
const pace = (I) => (turning(I) ? TURN.speed : ms(I.task === 'turn' ? LIMIT.turn : LIMIT.street));

function topSpeed(I) {
  const top = pace(I) + PACE.spare;
  if (I.task !== 'turn' || I.done) return top;
  if (I.waits) return Math.min(top, Math.sqrt(2 * TURN.firm * Math.max(0, I.road - TURN.wait)));
  return Math.min(top, Math.sqrt(TURN.top ** 2 + 2 * TURN.firm * Math.max(0, I.room)));
}

function brakeNow(I) {
  if (TASKS[I.k].standing || (EX.fade && EX.fade.at == null)) return PACE.hold;
  const top = topSpeed(I);
  return top < 0.3 ? PACE.hold : clamp((P.v - top) * 0.7, 0, 0.8);
}

const roadNeeded = (I) => (TASKS[I.k].rolling ? ROOM.rolling : I.task === 'stop' ? ROOM.stopping : -Infinity);

function advance(I, dt) {
  if (P.sv > PACE.rolling) I.rolled = true;
  else if (P.v < PACE.stopped && !I.braked) I.rolled = false;
  if (I.task === 'lane' && Math.abs(I.off) < LANE.inside) I.inside += Math.max(0, P.sv) * dt;
  if (TASKS[I.k].signals && P.ind >= 0) begin(I, taskAt('indL'));
  if (!TASKS[I.k].done(I)) return;
  if (lastTask(I)) I.done = true;
  else begin(I, nextTask(I));
  if (I.task === 'turn' && !I.done && I.room < ROOM.turning) goTo(I, I.mouth - ROOM.junction - P.len / 2, 'junction');
}

export function introStep(dt) {
  const I = INTRO.now;
  if (!I || EX.teleport || (EX.fade && EX.fade.at == null)) return;
  if (!P.manual && P.gear !== 'D' && P.v < 0.4) P.gear = 'D';
  place(I);
  if (I.task === 'turn' && I.room > 0) P.indTurn = 0;
  if (I.again && EX.t - I.again.t > AGAIN_S) I.again = null;
  I.drift += (rightOfLine(I) - I.drift) * Math.min(1, dt / LANE.calm);
  I.road = I.room > 0 ? I.room : I.end - I.at - P.len / 2;
  I.waits = I.task === 'turn' && (I.room > 0 ? I.room < TURN.signal && !ready() : I.at > I.out && !!P.ind);
  if (!I.done) {
    if (lost(I, dt)) goBack(I, 'steer');
    else if (I.room < roadNeeded(I)) goBack(I, 'room');
    else if (careless(I)) goBack(I, 'signal');
    else advance(I, dt);
  }
  I.cue = I.done ? null : cueNow(I);
  I.held = I.waits && P.v < 0.3 && I.road < TURN.wait * 2;
  I.laneLeft = Math.max(0, LANE.metres - I.inside);
}

export function introCurvature(ctl) {
  const I = INTRO.now;
  if (!I) return null;
  I.keys = !!ctl.keySteer && SIM.opt.steer !== 'mouse';
  return steersAlong(I) && !ctl.left && !ctl.right && P.sv > PACE.moving ? followLine(I) : null;
}

export function introPedals(ctl) {
  const I = INTRO.now;
  if (!I) return ctl;
  const own = Math.max(ctl.pad?.brake || 0, ctl.brake ? PACE.hold : 0);
  if (isPressed(own) && I.rolled) I.braked = true;
  const brake = brakeNow(I);
  if (!brake) return P.v < pace(I) ? ctl : { ...ctl, gas: false, pad: ctl.pad && { ...ctl.pad, gas: 0 } };
  return { ...ctl, gas: false, pad: { ...ctl.pad, gas: 0, brake: Math.max(brake, own), clutch: 1 } };
}
