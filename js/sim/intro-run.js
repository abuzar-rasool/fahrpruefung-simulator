import { MAP } from '../core/map.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, ms, wrapPi } from '../core/util.js';
import { EX, connFor } from './examiner.js';
import { P } from './player.js';
import { streetQuiet } from './street-events.js';
import { TR } from './traffic.js';

const GRID = 0.5;
const LINE = { after: 40, clear: 7.5 };
const PACE = { goal: ms(20), rolling: 4.2, spare: 1.4, hold: 0.5 };
const LIMIT = { street: 25, turn: 20 };
const TAP = { on: 0.25, off: 0.12, far: 0.8 };
const LANE = { metres: 30, inside: 0.9, ahead: [3, 9], seconds: 1.3, calm: 0.25 };
const SIGNAL = { seconds: 3, look: 12 };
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
const lookedLeft = () => EX.look.shL > EX.indSince && EX.t - EX.look.shL < SIGNAL.look;
const ready = () => !signalLeft() && lookedLeft();

function tapped(I, side) {
  if (P.wheel * side > TAP.on) I.tapped = true;
  return I.tapped && (Math.abs(P.wheel) < TAP.off || I.drift * side > TAP.far);
}

const turned = (I) =>
  I.at > I.out + TURNED.past && I.off > -TURNED.side && Math.abs(I.skew) < TURNED.aligned && P.ind >= 0;

function followLine(I) {
  const ahead = Math.max(HELP.ahead, P.v * HELP.seconds);
  const aim = I.points[Math.min(I.points.length - 1, Math.round((I.at + ahead) / GRID))];
  return (2 * Math.sin(wrapPi(Math.atan2(aim.z - P.z, aim.x - P.x) - P.h))) / ahead;
}

const TASKS = [
  { id: 'gas', step: 1, rolling: true, done: () => P.v >= PACE.goal },
  { id: 'left', step: 2, rolling: true, done: (I) => tapped(I, -1) },
  { id: 'right', step: 2, rolling: true, done: (I) => tapped(I, 1) },
  { id: 'lane', step: 2, rolling: true, done: (I) => I.inside >= LANE.metres },
  { id: 'stop', step: 3, done: (I) => I.rolled && P.v < 0.1 },
  { id: 'indL', step: 4, standing: true, done: () => P.ind < 0 },
  { id: 'count', step: 4, standing: true, done: () => !signalLeft() },
  { id: 'offL', step: 4, standing: true, done: () => P.ind >= 0 },
  { id: 'indR', step: 4, standing: true, done: () => P.ind > 0 },
  { id: 'offR', step: 4, standing: true, done: () => P.ind <= 0 },
  { id: 'shL', step: 5, standing: true, done: (I) => EX.look.shL > I.since },
  { id: 'shR', step: 5, standing: true, done: (I) => EX.look.shR > I.since },
  { id: 'turn', step: 6, done: turned },
];
const taskAt = (id) => TASKS.findIndex((task) => task.id === id);

function lineOf({ edgeId, way }) {
  const points = [];
  const add = (poly, from = 0, to = poly.len) => {
    for (let s = from; s < to; s += GRID) points.push(poly.at(s));
  };
  let e = MAP.edges[edgeId];
  let conn = null;
  let mouth = 0;
  for (const { node, out } of way) {
    conn = connFor(MAP.nodes[node], e, out);
    const lane = conn.appr || conn.lead || e.lane[conn.inIdx];
    add(lane, points.length ? 0 : lane.project(P.x, P.z).s);
    mouth = points.length * GRID;
    add(conn.poly);
    e = conn.out;
  }
  const out = points.length * GRID;
  add(e.lane[conn.outIdx], 0, Math.min(LINE.after, e.lane[conn.outIdx].len - GRID));
  return { points, mouth, out, end: points.length * GRID };
}

export function closeIntro() {
  if (!INTRO.now) return;
  INTRO.now = null;
  EX.quiet = false;
  TR.density = +SIM.cond.dens;
  TR.pedT = 0;
}

export function openIntro(spot) {
  closeIntro();
  const line = lineOf(spot);
  const free = (c) => !line.points.some((q) => hyp(q.x - c.x, q.z - c.z) < LINE.clear);
  TR.parked = TR.parked.filter(free);
  TR.peds = TR.peds.filter(free);
  TR.pedT = Infinity;
  streetQuiet();
  Object.assign(EX, { quiet: true, roam: true, plan: [] });
  INTRO.now = { ...line, again: null, offroad: 0, drift: 0, keys: true, done: false };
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
  Object.assign(I, { k, task: TASKS[k].id, step: TASKS[k].step, since: EX.t });
  Object.assign(I, { cue: null, tapped: false, rolled: P.v > PACE.rolling, inside: 0, helped: false });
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
  const helped = I.helped || why !== 'room';
  if (I.task === 'right') begin(I, taskAt('left'));
  else begin(I, I.k);
  I.helped = helped;
  goTo(I, turning ? I.mouth - ROOM.again - P.len / 2 : 0, why);
}

function lost(I, dt) {
  I.offroad = SIM.offroad ? I.offroad + dt : 0;
  return EX.crash || I.gap > LOST.side || Math.abs(I.skew) > LOST.heading || I.offroad > LOST.offroad;
}

const limitOf = (I, cue, { from, until }) => (I.cue === cue ? until : from);

function drift(I) {
  if (I.drift > limitOf(I, 'moreL', SHOW.drift)) return 'moreL';
  return I.drift < -limitOf(I, 'moreR', SHOW.drift) ? 'moreR' : null;
}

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
  if (tooSlow(I, true)) return 'gas';
  if (I.at <= I.out && I.toGo >= TURNED.aligned) return 'steer';
  return drift(I) || (P.ind < 0 ? 'cancel' : null);
}

function cueNow(I) {
  const { id, rolling } = TASKS[I.k];
  if (id === 'turn') return turnCue(I);
  if (id === 'stop') return I.rolled ? 'stop' : 'gas';
  if (rolling && tooSlow(I)) return 'gas';
  if (id === 'lane') return drift(I);
  return id === 'count' ? null : id;
}

const turning = (I) => I.task === 'turn' && I.room < 0 && !I.done;
const pace = (I) => (turning(I) ? TURN.speed : ms(I.task === 'turn' ? LIMIT.turn : LIMIT.street));

function topSpeed(I) {
  const top = pace(I) + PACE.spare;
  if (I.task !== 'turn' || I.done) return top;
  if (I.waits) return Math.sqrt(2 * TURN.firm * Math.max(0, I.room - TURN.wait));
  return Math.min(top, Math.sqrt(TURN.top ** 2 + 2 * TURN.firm * Math.max(0, I.room)));
}

function brakeNow(I) {
  if (TASKS[I.k].standing || (EX.fade && EX.fade.at == null)) return PACE.hold;
  const top = topSpeed(I);
  return top < 0.3 ? PACE.hold : clamp((P.v - top) * 0.7, 0, 0.8);
}

const roadNeeded = (I) => (TASKS[I.k].rolling ? ROOM.rolling : I.task === 'stop' ? ROOM.stopping : -Infinity);

function advance(I, dt) {
  const task = TASKS[I.k];
  if (P.v > PACE.rolling) I.rolled = true;
  if (I.task === 'lane' && Math.abs(I.off) < LANE.inside) I.inside += P.v * dt;
  if (I.task === 'count' && P.ind >= 0) begin(I, I.k - 1);
  if (!task.done(I) && !(I.task === 'turn' && I.at >= I.end - GRID * 2)) return;
  if (I.k === TASKS.length - 1) I.done = true;
  else begin(I, I.k + 1);
  if (I.task === 'turn' && !I.done && I.room < ROOM.turning) goTo(I, I.mouth - ROOM.junction - P.len / 2, 'junction');
}

export function introStep(dt) {
  const I = INTRO.now;
  if (!I || EX.teleport || (EX.fade && EX.fade.at == null)) return;
  if (!P.manual && P.gear !== 'D' && P.v < 0.4) P.gear = 'D';
  place(I);
  if (I.again && EX.t - I.again.t > AGAIN_S) I.again = null;
  const ahead = clamp(P.v * LANE.seconds, ...LANE.ahead);
  I.drift += (I.off + Math.sin(I.skew) * ahead - I.drift) * Math.min(1, dt / LANE.calm);
  const target = I.points.at(-1);
  I.toGo = Math.abs(wrapPi(Math.atan2(target.dz, target.dx) - P.h));
  I.waits = I.task === 'turn' && I.room > 0 && I.room < TURN.signal && !ready();
  if (!I.done) {
    if (lost(I, dt)) goBack(I, I.task === 'turn' ? 'turn' : 'steer');
    else if (I.room < roadNeeded(I)) goBack(I, 'room');
    else advance(I, dt);
  }
  I.cue = I.done ? null : cueNow(I);
  I.held = I.waits && P.v < 0.3 && I.room < TURN.wait * 2;
  I.signalLeft = signalLeft();
  I.laneLeft = Math.max(0, LANE.metres - I.inside);
}

export function introCurvature(ctl) {
  const I = INTRO.now;
  if (!I) return null;
  I.keys = !!ctl.keySteer && SIM.opt.steer !== 'mouse';
  return I.helped && I.keys && !ctl.left && !ctl.right && P.sv > 1 ? followLine(I) : null;
}

export function introPedals(ctl) {
  const I = INTRO.now;
  if (!I) return ctl;
  const brake = brakeNow(I);
  if (!brake) return P.v < pace(I) ? ctl : { ...ctl, gas: false, pad: ctl.pad && { ...ctl.pad, gas: 0 } };
  const own = Math.max(ctl.pad?.brake || 0, ctl.brake ? PACE.hold : 0);
  return { ...ctl, gas: false, pad: { ...ctl.pad, gas: 0, brake: Math.max(brake, own), clutch: 1 } };
}
