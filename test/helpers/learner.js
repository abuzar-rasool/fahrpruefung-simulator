import { MAP, sigState } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { clamp, hyp, ms, mulberry32, setRng, wrapPi } from '../../js/core/util.js';
import { AP, apStart } from '../../js/sim/autopilot.js';
import { EX, exLook } from '../../js/sim/examiner.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { SCENE } from '../../js/sim/junction-scene.js';
import { CAR, P } from '../../js/sim/player.js';
import { TR, mkVeh, placeOnLane } from '../../js/sim/traffic.js';

export const EASE = 2;
export const WHEEL_DEG = 900;

function wayAhead(spot) {
  const points = [];
  const add = (poly, from = 0) => {
    for (let s = from; s < poly.len; s += 0.5) points.push(poly.at(s));
  };
  let e = MAP.edges[spot.edgeId];
  let lane = e.lane[spot.dir];
  let from = null;
  let line = 0;
  let turn = 0;
  for (const { node, out } of spot.plan) {
    const conn = MAP.nodes[node].connMap[e.id].find((c) => !c.bike && !c.far && c.out.id === out);
    lane = conn.appr || conn.lead || e.lane[conn.inIdx];
    add(lane, from ?? lane.project(P.x, P.z).s);
    from = 0;
    line = points.length / 2;
    add(conn.poly);
    turn = points.length / 2;
    e = conn.out;
    lane = e.lane[conn.outIdx];
  }
  add(lane, from ?? lane.project(P.x, P.z).s);
  return { points, line, turn };
}

export function steering(way, state) {
  const { points } = way;
  const rearX = P.x - Math.cos(P.h) * CAR.cRear;
  const rearZ = P.z - Math.sin(P.h) * CAR.cRear;
  while (
    state.k + 1 < points.length &&
    hyp(points[state.k + 1].x - rearX, points[state.k + 1].z - rearZ) <=
      hyp(points[state.k].x - rearX, points[state.k].z - rearZ)
  )
    state.k++;
  const reach = clamp(P.v * 0.7, 3, 9);
  const aim = points[Math.min(points.length - 1, state.k + Math.round(reach * 2))];
  const angle = wrapPi(Math.atan2(aim.z - rearZ, aim.x - rearX) - P.h);
  const wheel = Math.atan((2 * CAR.L * Math.sin(angle)) / reach) * CAR.ratio;
  return clamp(((wheel * 180) / Math.PI / WHEEL_DEG) * 2, -1, 1);
}

export function pedals(target) {
  const gap = target - P.v;
  if (target < 0.2 && P.v < 0.4) return { gas: 0, brake: 0.5 };
  if (gap > 0) return { gas: clamp(0.14 + gap * 0.5, 0, 0.75), brake: 0 };
  return { gas: 0, brake: gap < -0.4 ? clamp(-gap * 0.35, 0, 0.8) : 0 };
}

const SAFE = { seconds: 1.5, least: 4 };
function behindCar() {
  const { lead, leadGap } = EX;
  return lead ? Math.max(0, lead.v + (leadGap - SAFE.least - P.v * SAFE.seconds) * 0.4) : Infinity;
}
export function driveStreet(spot, { alarm, begin = () => {}, watch = () => false, reaction = 1.2, seconds = 25 }) {
  setRng(mulberry32(1));
  SIM.lesson = null;
  Object.assign(SIM.opt, { steerSens: 1, wheelDeg: WHEEL_DEG, trans: 'auto' });
  startSimDrive('free', true, { ...spot, plan: [] });
  begin();
  const way = wayAhead({ ...spot, plan: [] });
  const state = { k: 0 };
  let seen = Infinity;
  for (let t = 0; t < seconds && !EX.crash && !watch(t); t += DT) {
    if (alarm()) seen = Math.min(seen, t);
    const feet = t > seen + reaction ? { gas: 0, brake: 0.8 } : pedals(Math.min(spot.v, behindCar()));
    driveStep(DT, { keySteer: false, pad: { steer: steering(way, state), wheel: true, ...feet } }, null);
  }
  return seen;
}

export const stopping = (room) => Math.sqrt(2 * EASE * Math.max(0, room));

function behindLead(S, minds, state) {
  const lead = S.other === 'ahead' && S.actors[0];
  if (!lead || (lead.lastConn === S.conn && !minds)) return Infinity;
  const gap = hyp(lead.x - P.x, lead.z - P.z) - (lead.len + P.len) / 2;
  state.leadSpeeds.push(lead.v);
  if (state.leadSpeeds.length > 60) state.leadSpeeds.shift();
  if (minds) return Math.max(0, Math.min(stopping(gap - 3), lead.v + (gap - 3 - P.v * 1.8) * 0.4));
  return state.leadSpeeds[0] + (gap - 4) * 0.5;
}

const comingUp = (S) =>
  (S.actors || []).some((v) => !v.passed && hyp(v.x - P.x, v.z - P.z) < 80 && (v.released || v.v > 0.5)) ||
  (S.actors || []).some((v) => v.conn === v.path && S.other !== 'ahead');

function crossesUs({ node, conn }, v) {
  const way = v.conn || v.next;
  if (way?.node !== node || way.in === conn.in || v.v < 0.5 || hyp(v.x - P.x, v.z - P.z) > 45) return false;
  const zone = node.cr[conn.id + '|' + way.id];
  if (!zone || (v.conn && v.s - v.len / 2 > zone[1])) return false;
  return !!v.conn || node.type !== 'light' || /g/.test(sigState(node, way.in.id, TR.time, way.sigTurn || way.turn));
}

function forPeople(S, way, at) {
  if (S.crossers?.some((p) => ['kerb', 'cross'].includes(p.state))) return stopping(way.turn - 1 - at);
  return S.person?.state === 'cross' ? stopping(way.line - S.line - 3.5 - at) : Infinity;
}

function forTraffic(S, room) {
  if (S.other === 'ahead' || S.calm || room < -1) return Infinity;
  return comingUp(S) || TR.veh.some((v) => crossesUs(S, v)) ? stopping(room) : Infinity;
}

export function demoToJunction(spot, { seed = 1, seconds = 100, watch = null } = {}) {
  setRng(mulberry32(seed));
  SIM.mode = 'free';
  SIM.lesson = { id: spot.id, junction: true };
  startSimDrive('free', true, spot);
  const S = SCENE.now;
  apStart();
  AP.mode = 'road';
  AP.g = Object.assign(mkVeh('car'), { isGhost: true, aggr: false, v0f: 0.93, T: 2.1 });
  const lane = P.e.lane[P.dir];
  placeOnLane(AP.g, P.e, P.dir, lane.project(P.x, P.z).s);
  let t = 0;
  for (; t < seconds && !S.result; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    watch?.(S, t);
  }
  return report(S, t);
}

const report = (S, seconds) => ({
  scene: S,
  result: S.result,
  seconds,
  crash: EX.crash,
  faults: EX.faults.filter((f) => f.sev > 0),
});

export function driveToJunction(spot, options = {}) {
  const { seed = 1, share = 0.85, minds = false, seconds = 150, watch = null } = options;
  const { begin = () => SCENE.now, guided = () => false } = options;
  setRng(mulberry32(seed));
  SIM.mode = 'free';
  SIM.lesson = { id: spot.id, junction: true };
  Object.assign(SIM.opt, { steerSens: 1, wheelDeg: WHEEL_DEG, trans: 'auto' });
  startSimDrive('free', true, spot);
  const S = begin();
  const way = wayAhead(spot);
  const state = { k: 0, leadSpeeds: [] };
  const { conn, node } = S;
  let t = 0;
  while (t < seconds && !S.result) {
    const at = state.k / 2 + CAR.len - CAR.cRear + 0.3;
    const room = way.line - at;
    let target = Math.min(ms(P.e?.limit || 30) * share, behindLead(S, minds, state));
    if (conn.turn !== 'straight' && at < way.turn)
      target = Math.min(target, Math.sqrt(clamp(conn.vmax, 3, 6) ** 2 + 2 * EASE * Math.max(0, room)));
    const red = node.type === 'light' && !/g/.test(sigState(node, conn.in.id, TR.time, conn.sigTurn || conn.turn));
    if (red && room > 0) target = Math.min(target, stopping(room - 1));
    if (minds) {
      if (S.gives && room > -1) target = Math.min(target, Math.sqrt(16 + 2 * EASE * Math.max(0, room)));
      if (at < way.turn) target = Math.min(target, forPeople(S, way, at), forTraffic(S, room - 0.5));
    }
    const next = P.apNode !== node && P.apNode?.type === 'light' && !P.jx ? P.apNode : null;
    if (next && at > way.line && !/g/.test(sigState(next, P.e.id, TR.time, P.apConn?.turn)))
      target = Math.min(target, stopping(P.apDist - 1));
    const pad = { steer: steering(way, state), wheel: true, ...pedals(target) };
    AP.on = guided();
    if (!AP.on) {
      const side = conn.turn === 'left' ? -1 : conn.turn === 'right' ? 1 : 0;
      P.ind = room < 40 && at < way.turn ? side : 0;
      if (minds && P.ind && at < way.turn - 4) for (const look of ['mirror', side < 0 ? 'shL' : 'shR']) exLook(look);
    }
    driveStep(DT, { keySteer: false, pad }, null);
    t += DT;
    watch?.(S, t);
  }
  AP.on = false;
  return report(S, t);
}
