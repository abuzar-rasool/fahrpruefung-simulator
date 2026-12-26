import { hyp, mulberry32, wrapPi } from '../core/util.js';
import { MAP, driveDice, sigState } from '../core/map.js';
import { TR, endNode, exitFull, mkVeh, placeOnLane, unseen } from './traffic.js';
import { makeRoomOnTracks } from './trams.js';

const JAM_RATE = 0.5;
const JAM_FREE_CHANCE = 0.1;
export const JAM_HOLD = 150;
const JAM_TYPES = ['light', 'prio', 'rvl'];
const KINDS = ['town', 'main', 'zone'];
const CAR_GAP = 6;
const STAGE_NEAR = 60;
const STAGE_FAR = 260;
const ROOM_OPENS = [8, 12];
const IN_VIEW = 0.95;
const VIEW_FAR = 200;
const AT_LINE = 25;
const BEHIND_WAITING = 60;
const SEEN_MARGIN = 15;
const SEEN_DECEL = 3.5;

export const JAM_SAY = {
  de: 'Stau hinter der Kreuzung: Fahren Sie nur ein, wenn dahinter Platz für Ihr ganzes Auto ist – auch bei Grün und mit Vorfahrt (§ 11 Abs. 1 StVO).',
  en: 'Queue beyond the junction: only drive in when there is room for your whole car beyond it, even on green and with right of way.',
};

export const JAM = {
  rng: mulberry32(1),
  mode: 'exam',
  step: null,
  on: null,
  lastT: -1e9,
  wait: 4,
  triedNode: null,
  waitedAt: null,
  faultAt: null,
  sayAt: null,
  lateAt: null,
  choice: null,
};

export function jamInit(mode, plan) {
  const rng = driveDice(17, mode);
  Object.assign(JAM, {
    rng,
    mode,
    step: null,
    on: null,
    lastT: -1e9,
    wait: 2 + rng() * 2,
    triedNode: null,
    waitedAt: null,
    faultAt: null,
    sayAt: null,
    lateAt: null,
    choice: null,
  });
  if (mode === 'exam' && rng() < JAM_RATE) JAM.step = pickJamStep(plan, rng);
}

const nearTask = (n) =>
  (MAP.role.sites || []).some((q) => {
    const m = MAP.nodes[q.node];
    return !!m && hyp(m.x - n.x, m.z - n.z) < 45;
  });

function exitLaneFits(c) {
  const o = c.out;
  const ln = o.lane[c.outIdx];
  if (!ln || ln.len < 50 || !KINDS.includes(o.kind)) return false;
  if (o.noAI || o.narrow || o.vb || o.dead || o.bus || o.bay || o.rail != null) return false;
  if (o.zebra != null || o.zebraNear || o.tl[c.outIdx] || o.id === MAP.role.park) return false;
  const far = endNode(o, c.outIdx);
  return (far.connMap[o.id] || []).some((x) => !x.bike) && !nearTask(far);
}

export function jamFits(n, inE, c) {
  if (!n || !inE || !c || c.bike || c.turn === 'left' || !JAM_TYPES.includes(n.type)) return false;
  if (n.stop.includes(inE.id) || inE.id === MAP.role.park || nearTask(n)) return false;
  if (n.type === 'light' && c.turn === 'right' && (n.gp === inE.id || (n.rarr && n.rarr.includes(inE.id))))
    return false;
  const inLane = inE.lane[c.inIdx];
  if (!inLane || inLane.len < 50) return false;
  return exitLaneFits(c);
}

export const connOf = (n, inE, outId) =>
  (inE && (n.connMap[inE.id] || []).find((x) => !x.bike && x.out.id === outId)) || null;

export function jamSteps(plan, from = 2) {
  const out = [];
  for (let i = Math.max(1, from); i < plan.length; i++) {
    const st = plan[i];
    const prev = plan[i - 1];
    if (st.ab || st.task || st.uturn || prev.ab) continue;
    const n = MAP.nodes[st.node];
    const inE = MAP.edges[prev.out];
    if (!n || !inE || !n.armOf[inE.id]) continue;
    const c = connOf(n, inE, st.out);
    if (jamFits(n, inE, c)) out.push({ i, st, w: n.type === 'light' ? 3 : 1 });
  }
  return out;
}

function pickJamStep(plan, rng, from = 2) {
  const fit = jamSteps(plan, from);
  if (!fit.length) return null;
  let r = rng() * fit.reduce((sum, f) => sum + f.w, 0);
  for (const f of fit) {
    r -= f.w;
    if (r < 0) return f.st;
  }
  return fit[fit.length - 1].st;
}

const laneBusy = (o, idx, upTo) =>
  TR.veh.some((W) =>
    W.conn ? W.conn.out === o && W.conn.outIdx === idx : W.e === o && W.idx === idx && !W.dead && W.s < upTo,
  );

export function stageJam(n, c, rng, viewer = null) {
  const o = c.out;
  const idx = c.outIdx;
  const half = 4.3 / 2;
  const tailS = 1.5 + rng() * 1.5 + half;
  const count = 4 + Math.floor(rng() * 3);
  if (laneBusy(o, idx, tailS + count * CAR_GAP + 10)) return null;
  const places = Array.from({ length: count }, (_, k) => tailS + k * CAR_GAP);
  if (viewer && places.map((s) => o.lane[idx].at(s)).some((q) => !unseen(viewer, q.x, q.z))) return null;
  const cars = places.map((s) => {
    const v = mkVeh('car');
    Object.assign(v, { aggr: false, situation: true, jam: true });
    placeOnLane(v, o, idx, s);
    makeRoomOnTracks(TR, v);
    v.v = 0;
    TR.veh.push(v);
    return v;
  });
  const head = cars[cars.length - 1];
  Object.assign(head, { jamHold: { until: TR.time + JAM_HOLD, ind: -1 } });
  return { node: n, conn: c, cars, head, t0: TR.time, step: null, standT: 0, boxT: 0 };
}

export function jamAt(n) {
  return !!n && ((!!JAM.on && JAM.on.node === n) || (!!JAM.step && JAM.step.node === n.id));
}

function retarget(plan) {
  const j = plan.indexOf(JAM.step);
  JAM.step = pickJamStep(plan, JAM.rng, Math.max(2, j + 1));
}

function inView(P, c) {
  const q = c.out.lane[c.outIdx].at(3);
  return Math.abs(wrapPi(Math.atan2(q.z - P.z, q.x - P.x) - P.h)) < IN_VIEW;
}

function stageOnRoute(P, plan) {
  const j = plan.indexOf(JAM.step);
  if (j < 0) {
    JAM.step = pickJamStep(plan, JAM.rng);
    return null;
  }
  if (j > 3 || plan.slice(0, j).some((q) => q.task || q.uturn)) return null;
  const st = JAM.step;
  const n = MAP.nodes[st.node];
  const inE = j === 0 ? P.lastEdge || P.e : MAP.edges[plan[j - 1].out];
  if (!inE || !n.armOf[inE.id]) return null;
  const c = connOf(n, inE, st.out);
  if (!c || !jamFits(n, inE, c)) {
    retarget(plan);
    return null;
  }
  const q = c.out.lane[c.outIdx].at(3);
  const d = hyp(P.x - q.x, P.z - q.z);
  if (d > STAGE_FAR) return null;
  if (d < STAGE_NEAR || (j === 0 && P.apDist < 45)) {
    retarget(plan);
    return null;
  }
  if (d < VIEW_FAR && inView(P, c)) return null;
  const on = stageJam(n, c, JAM.rng, P);
  if (on) {
    on.step = st;
    JAM.step = null;
  }
  return on;
}

function stageFree(P, plan) {
  const n = P.apNode;
  const st = plan[0];
  if (!n || P.jx || plan.length !== 1 || st.node !== n.id || JAM.triedNode === n) return null;
  if (TR.time - JAM.lastT < 150) return null;
  const c0 = connOf(n, P.e, st.out);
  if (!c0) return null;
  JAM.triedNode = n;
  const m = endNode(c0.out, c0.outIdx);
  const fit = (m.connMap[c0.out.id] || []).filter((c) => jamFits(m, c0.out, c) && !inView(P, c));
  if (!fit.length || JAM.rng() >= JAM_FREE_CHANCE) return null;
  const c = fit[Math.floor(JAM.rng() * fit.length)];
  const on = stageJam(m, c, JAM.rng, P);
  if (!on) return null;
  on.step = { node: m.id, out: c.out.id };
  plan.push(on.step);
  return on;
}

export const stopWay = (v) => v + (v * v) / (2 * SEEN_DECEL);
const seenTooLate = (d, v) => d < SEEN_MARGIN + stopWay(v);

function noteFirstSight(J, P) {
  if (J.seen || !inView(P, J.conn)) return;
  const q = J.conn.out.lane[J.conn.outIdx].at(3);
  J.seen = true;
  if (seenTooLate(hyp(P.x - q.x, P.z - q.z), P.v)) JAM.lateAt = J.node;
}

export const jamLate = (n) => !!n && JAM.lateAt === n;

function release(J) {
  if (J.head.jamHold) J.head.jamHold.until = TR.time;
  jamOver(J);
}

function jamOver({ cars }) {
  for (const car of cars) car.situation = false;
  JAM.on = null;
  JAM.lastT = TR.time;
}

const firstWaitsForRoom = (J) =>
  TR.veh.some(
    (W) =>
      !W.jam &&
      W.apNode === J.node &&
      W.apConn &&
      W.apConn.out === J.conn.out &&
      W.apConn.outIdx === J.conn.outIdx &&
      W.v < 0.5 &&
      W.apDist < 3 &&
      exitFull(W, W.apConn),
  );

const nobodyAhead = (P) =>
  !TR.veh.some((W) => W.type !== 'bike' && !W.conn && W.e === P.e && W.idx === P.dir && W.apDist < P.apDist);

function releaseCheck(dt, P, plan) {
  const J = JAM.on;
  const n = J.node;
  if (!J.head.jamHold || J.head.dead) {
    jamOver(J);
    return;
  }
  noteFirstSight(J, P);
  const inside = !!P.jx && P.jx.node === n;
  const before =
    !P.jx &&
    P.apNode === n &&
    P.apDist > -3 &&
    (P.apDist < AT_LINE || (P.apDist < BEHIND_WAITING && (nobodyAhead(P) || firstWaitsForRoom(J))));
  J.standT = before && P.v < 0.5 ? J.standT + dt : before ? J.standT : 0;
  const greenSoon =
    n.type !== 'light' || (!!P.e && ROOM_OPENS.every((t) => sigState(n, P.e.id, TR.time + t, J.conn.turn) === 'g'));
  J.boxT = inside && P.v < 0.5 ? J.boxT + dt : 0;
  const atNode = inside || (!P.jx && P.apNode === n);
  if ((J.standT >= JAM.wait && greenSoon) || J.boxT > 2.5 || (!plan.includes(J.step) && !atNode)) release(J);
}

export function jamStep(dt, P, plan, mode) {
  if (JAM.on) {
    releaseCheck(dt, P, plan);
    return null;
  }
  if (mode === 'free') JAM.on = stageFree(P, plan);
  else if (JAM.step) JAM.on = stageOnRoute(P, plan);
  if (JAM.on) JAM.lateAt = null;
  return JAM.on;
}
