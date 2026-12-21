import { SIM } from '../core/state.js';
import { RB } from '../core/map.js';
import { CW } from '../core/carriageway.js';
import { onYard } from '../core/kerbs.js';
import { wrapPi } from '../core/util.js';
import { EX } from './examiner.js';
import { CAR, P, yawDelay } from './player.js';

export const KEY_ASSIST = {
  minSpeed: 3,
  holdYield: 0.5,
  margin: 0.45,
  lookTime: 1.2,
  pull: 0.05,
  maxTurnGap: 3.5,
  turnAhead: 4,
  commit: 0.25,
  turnStart: 3.6,
  signalledBefore: 8.5,
  intentHold: 2.2,
  turnMinSpeed: 0.2,
  latchedMinSpeed: 0.8,
  deliberateTurn: 0.12,
};
export const LANE_HELP = {
  minSpeed: 1.5,
  lookMinSpeed: 1.0,
  capture: 0.9,
  release: 1.05,
  lookCapture: 1.25,
  maxHeading: 0.5,
  ahead: 5,
  aheadTime: 0.9,
  ring: 1.6,
  switchLane: 0.8,
};

export function helpLevel() {
  const v = String(SIM.opt.keyAssist);
  if (v === 'false' || v === 'off') return 0;
  return v === 'light' ? 1 : 2;
}
const keyAssistOn = (ctl) => !!ctl.keySteer && helpLevel() > 0 && SIM.opt.steer !== 'mouse';
const fullHelpOn = (ctl) => keyAssistOn(ctl) && helpLevel() > 1;
const steerOf = (ctl) => (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);

export function kerbGuardFor(ctl) {
  if (!keyAssistOn(ctl) || EX.task || EX.inBay || EX.ab.zone != null || P.jx || SIM.offroad) return null;
  if (P.sv < KEY_ASSIST.minSpeed || P.gear === 'R' || onYard(P.x, P.z)) return null;
  const loc = P.loc;
  if (!loc || !P.e || loc.e !== P.e) return null;
  const e = loc.e;
  const along = e.poly.at(loc.s);
  const heading = Math.atan2(along.dz, along.dx) + (P.dir ? Math.PI : 0);
  const right = (P.x - along.x) * -Math.sin(heading) + (P.z - along.z) * Math.cos(heading);
  const drift = wrapPi(P.h - heading);
  const half = P.wid / 2;
  let hw = e.hw;
  if (P.apNode?.type === 'pass' && P.apNode.arms.length === 2 && P.apDist < Math.max(20, P.sv * 2.2)) {
    const nextArm = P.apNode.arms.find((a) => a.e !== e);
    if (nextArm && nextArm.e.hw < hw) {
      const blend = Math.max(0, Math.min(1, 1 - P.apDist / Math.max(20, P.sv * 2.2)));
      hw = e.hw + (nextArm.e.hw - e.hw) * blend;
    }
  }
  const near = (side) => {
    const gap = hw - side * right - half;
    const closing = Math.max(0, side * drift) * P.sv * KEY_ASSIST.lookTime;
    return gap - closing < KEY_ASSIST.margin ? gap : null;
  };
  const side = [1, -1].find((s) => near(s) != null);
  if (side == null || P.ind === side) return null;
  const steer = steerOf(ctl);
  if (steer === side && P.steerDir === side && (P.steerT || 0) > KEY_ASSIST.holdYield) return null;
  return { side, heading: heading - side * KEY_ASSIST.pull };
}

function turnConnection(steer, deliberate = false) {
  const node = P.jx.node;
  if (node.type === 'roundabout') return null;
  const want = steer > 0 ? 'right' : 'left';
  let best = null;
  let other = Infinity;
  let count = 0;
  for (const c of node.connMap[P.jx.inEdge.id] || []) {
    if (c.bike) continue;
    const pr = c.poly.project(P.x, P.z);
    if (c.closed || c.turn !== want) other = Math.min(other, pr.dist);
    else if (pr.dist < KEY_ASSIST.maxTurnGap) {
      count++;
      if (!best || pr.dist < best.pr.dist) best = { c, pr };
    }
  }
  if (!best) return null;
  if (best.pr.dist < other) return best;
  return deliberate && count === 1 ? best : null;
}

function passContinuation(e) {
  const n = P.apNode;
  if (!n || n.type !== 'pass' || n.arms.length !== 2) return null;
  const ways = (n.connMap[e.id] || []).filter((c) => !c.closed && !c.bike && c.out !== e);
  return ways.length === 1 ? ways[0] : null;
}

function pursue(poly, s, turn = false, steer = 0, nextPoly = null) {
  const ahead = turn
    ? Math.max(KEY_ASSIST.turnAhead, P.sv * 0.65)
    : Math.max(LANE_HELP.ahead, P.sv * LANE_HELP.aheadTime);
  const rear = turn ? Math.max(0, CAR.cRear - P.sv * yawDelay(P.sv)) : 0;
  const at = s + ahead - rear;
  const end = poly.at(poly.len);
  let q;
  if (at <= poly.len) q = poly.at(at);
  else if (nextPoly) {
    const over = at - poly.len;
    const nEnd = nextPoly.at(nextPoly.len);
    q =
      over <= nextPoly.len
        ? nextPoly.at(over)
        : { x: nEnd.x + nEnd.dx * (over - nextPoly.len), z: nEnd.z + nEnd.dz * (over - nextPoly.len) };
  } else q = { x: end.x + end.dx * (at - poly.len), z: end.z + end.dz * (at - poly.len) };
  const dx = q.x - P.x + rear * Math.cos(P.h);
  const dz = q.z - P.z + rear * Math.sin(P.h);
  const angle = wrapPi(Math.atan2(dz, dx) - P.h);
  const curvature = (2 * Math.sin(angle)) / (turn ? Math.max(1, Math.hypot(dx, dz)) : ahead);
  if (turn && steer) {
    const remaining = steer * wrapPi(poly.heading(poly.len) - P.h);
    const overTurned = steer * wrapPi(P.h - poly.heading(Math.min(poly.len, Math.max(0, s))));
    if (remaining > 0.45 && overTurned < 0.08 && curvature * steer < 0) return 0;
  }
  return curvature;
}

function signalledTurn(steer) {
  const junction = P.jx;
  const node = junction?.node ?? P.apNode;
  const edge = junction?.inEdge ?? P.e;
  if (!node || !edge || node.type === 'roundabout' || node.type === 'pass' || P.ind !== steer) return null;
  const before = junction ? 0 : P.apDist + P.len / 2;
  if (before > KEY_ASSIST.signalledBefore || before < 0) return null;
  const want = steer > 0 ? 'right' : 'left';
  let choice;
  for (const c of node.connMap[edge.id] || []) {
    if (c.closed || c.bike || c.turn !== want || c.out === edge) continue;
    const entry = c.poly.at(0);
    const dx = P.x - entry.x;
    const dz = P.z - entry.z;
    const across = Math.abs(dx * entry.dz - dz * entry.dx);
    const along = dx * entry.dx + dz * entry.dz;
    if (across > 1.85 || Math.abs(along + before) > 3.6 || Math.abs(wrapPi(P.h - Math.atan2(entry.dz, entry.dx))) > 0.5)
      continue;
    if (choice && choice.out !== c.out) return null;
    if (!choice || !c.far) choice = c;
  }
  return choice;
}

function rememberIntent(node, edge, conn, side) {
  P.turnIntent = { node: node.id, edge: edge.id, conn, side, until: EX.t + KEY_ASSIST.intentHold };
}

function activeIntent() {
  const intent = P.turnIntent;
  if (!intent) return null;
  if (
    EX.t > intent.until ||
    P.ind !== intent.side ||
    P.gear === 'R' ||
    EX.task ||
    EX.inBay ||
    (!P.jx && P.e && P.e.id !== intent.edge)
  ) {
    P.turnIntent = null;
    return null;
  }
  return intent;
}

export function turnCurvatureFor(ctl) {
  const steer = steerOf(ctl);
  activeIntent();
  if (steer) P.laneLocked = false;
  if (
    !steer ||
    !keyAssistOn(ctl) ||
    EX.task ||
    EX.inBay ||
    P.gear === 'R' ||
    P.sv < (ctl.gas ? 0 : KEY_ASSIST.turnMinSpeed)
  )
    return null;
  if (fullHelpOn(ctl) && !SIM.offroad && EX.ab.zone == null) {
    const locked = P.jx?.helpConn;
    if (locked && locked.turn !== (steer > 0 ? 'right' : 'left')) {
      P.jx.helpConn = null;
      P.turnIntent = null;
      return null;
    }
    if (locked) {
      P.turnIntent = null;
      return latchedTurnCurvature(steer);
    }
    const turn = signalledTurn(steer);
    if (turn) {
      const node = P.jx?.node ?? P.apNode;
      const edge = P.jx?.inEdge ?? P.e;
      if (node && edge) rememberIntent(node, edge, turn, steer);
      if (P.jx && P.steerDir === steer && P.steerT >= 0.12) {
        P.jx.helpConn = turn;
        P.turnIntent = null;
      }
      if (!P.jx && P.apDist + P.len / 2 > KEY_ASSIST.turnStart) return null;
      const s = P.jx ? turn.poly.project(P.x, P.z).s : -P.apDist - P.len / 2;
      return pursue(turn.poly, s, true, steer);
    }
    if (P.turnIntent && P.turnIntent.side !== steer) P.turnIntent = null;
  }
  if (!P.jx) return null;
  const deliberate = fullHelpOn(ctl) && P.steerDir === steer && P.steerT >= KEY_ASSIST.deliberateTurn;
  const found = turnConnection(steer, deliberate);
  if (!found) return null;
  const jx = P.jx;
  if (deliberate || (jx.h0 != null && steer * wrapPi(P.h - jx.h0) > KEY_ASSIST.commit)) jx.helpConn = found.c;
  return pursue(found.c.poly, found.pr.s, true, steer);
}

function bendConnection() {
  const jx = P.jx;
  if (jx.node.type !== 'pass') return null;
  const ways = (jx.node.connMap[jx.inEdge.id] || []).filter((c) => !c.closed && !c.bike && c.out !== jx.inEdge);
  return ways.length === 1 ? ways[0] : null;
}

function latchedTurnCurvature(steer = 0) {
  if (!P.jx.helpConn) {
    const intent = activeIntent();
    if (intent && P.jx.node.id === intent.node && P.jx.inEdge.id === intent.edge) {
      P.jx.helpConn = intent.conn;
      P.turnIntent = null;
    }
  }
  const c = P.jx.helpConn || bendConnection();
  if (!c) return null;
  const pr = c.poly.project(P.x, P.z);
  return pr.dist < KEY_ASSIST.maxTurnGap ? pursue(c.poly, pr.s, true, steer) : null;
}

function peakTurnBend(c) {
  let peak = Number.isFinite(c.vmax) && c.vmax > 0 ? 2.6 / (c.vmax * c.vmax) : 0;
  if (c.poly.len < 3) {
    const shortBend = Math.abs(wrapPi(c.poly.heading(c.poly.len) - c.poly.heading(0))) / Math.max(0.8, c.poly.len);
    return Math.max(peak, shortBend);
  }
  const s = P.jx ? c.poly.project(P.x, P.z).s : 0;
  const end = Math.min(c.poly.len, s + 9);
  for (let at = s; at + 3 <= end; at += 1.5) {
    const bend = Math.abs(wrapPi(c.poly.heading(at + 3) - c.poly.heading(at))) / 3;
    peak = Math.max(peak, bend);
  }
  return peak;
}

function upcomingBend() {
  if (P.jx) return bendConnection();
  const n = P.apNode;
  if (!n || n.type !== 'pass' || !P.e || P.apDist > 26) return null;
  const ways = (n.connMap[P.e.id] || []).filter((c) => !c.closed && !c.bike && c.out !== P.e);
  return ways.length === 1 ? ways[0] : null;
}

function roadCurveAhead() {
  if (P.jx || !P.loc || !P.e || P.loc.e !== P.e || SIM.offroad || onYard(P.x, P.z)) return 0;
  const poly = P.e.lanes?.[P.dir]?.[P.ln] ?? P.e.lane?.[P.dir];
  if (!poly || poly.len < 6) return 0;
  const pr = poly.project(P.x, P.z);
  if (pr.dist > 1.5) return 0;
  const reach = Math.min(poly.len, pr.s + Math.max(16, P.sv * 2.2));
  let peak = 0;
  for (let at = pr.s; at + 4 <= reach; at += 2) {
    const bend = Math.abs(wrapPi(poly.heading(at + 4) - poly.heading(at))) / 4;
    peak = Math.max(peak, bend);
  }
  return peak;
}

function indicatedTurnAhead() {
  if (P.jx || !P.ind || !P.apNode || !P.e || P.apNode.type === 'roundabout' || P.apNode.type === 'pass') return null;
  if (P.apDist > Math.max(18, P.sv * 2.2) || P.apDist < -2) return null;
  const want = P.ind > 0 ? 'right' : 'left';
  let choice = null;
  for (const c of P.apNode.connMap[P.e.id] || []) {
    if (c.closed || c.bike || c.turn !== want || c.out === P.e) continue;
    if (choice && choice.out !== c.out) return null;
    if (!choice || !c.far) choice = c;
  }
  return choice;
}

export function turnLoadFor(ctl) {
  if (!ctl.gas || !fullHelpOn(ctl) || EX.task || EX.inBay || SIM.offroad || EX.ab.zone != null || P.sv < 2) return 0;
  const steer = steerOf(ctl);
  const c = P.jx?.helpConn || (steer && signalledTurn(steer)) || upcomingBend() || indicatedTurnAhead();
  const current = Math.abs(P.steeringCurvature) * P.sv * P.sv;
  const roadPeak = roadCurveAhead();
  const bendPeak = c ? peakTurnBend(c) : 0;
  const peak = Math.max(roadPeak, bendPeak);
  if (peak < 0.035) return steer ? current : 0;
  return Math.max(current, peak * P.sv * P.sv);
}

export function turnDragFor(ctl) {
  if (!fullHelpOn(ctl) || ctl.kick || EX.task || EX.inBay || SIM.offroad || EX.ab.zone != null || P.sv < 4.5) return 0;
  const steer = steerOf(ctl);
  const bend = upcomingBend();
  const indTurn = indicatedTurnAhead();
  const c = P.jx?.helpConn || (steer && signalledTurn(steer)) || bend || indTurn;
  const roadPeak = roadCurveAhead();
  const turnPeak = c && (bend || c.turn !== 'straight') ? peakTurnBend(c) : 0;
  const peak = Math.max(roadPeak, turnPeak);
  if (peak < 0.045) return 0;
  const comfort = Math.sqrt(2.8 / peak);
  if (P.sv <= comfort + 0.2) return 0;
  return Math.min(2.8, (P.sv - comfort - 0.2) * 1.55);
}

function lanePolys(e) {
  const out = [];
  const current = e.lanes?.[P.dir]?.[P.ln] ?? e.lane[P.dir];
  if (current) out.push(current);
  const arm = P.apNode && P.apNode.armOf && P.apNode.armOf[e.id];
  if (arm && arm.appr) out.push(arm.appr);
  return out;
}

function inNarrow(e, s) {
  const nw = e.narrow;
  return !!nw && s > nw.s0 - 30 && s < nw.s1 + 30;
}

const lookingAway = () => Math.abs(P.lookYaw || 0) > 0.6 || P.lookKey === 'shL' || P.lookKey === 'shR';

function onBaySide(e, loc) {
  return !!e.bay && loc.s > e.bay.s0 - 3 && loc.s < e.bay.s1 + 3 && loc.d * e.bay.side > 0;
}

function streetLaneCurvature() {
  const loc = P.loc;
  if (!loc || !P.e || loc.e !== P.e || SIM.offroad || onYard(P.x, P.z)) {
    P.laneLocked = false;
    return null;
  }
  const e = loc.e;
  if (onBaySide(e, loc) || inNarrow(e, loc.s)) {
    P.laneLocked = false;
    return null;
  }
  const [main, turnLane] = lanePolys(e);
  const onMain = main ? main.project(P.x, P.z) : null;
  const onTurn = turnLane ? turnLane.project(P.x, P.z) : null;
  const intoTurn = onTurn && (!onMain || onMain.dist - onTurn.dist > LANE_HELP.switchLane);
  const poly = intoTurn ? turnLane : main;
  const pr = intoTurn ? onTurn : onMain;
  const limit = lookingAway() ? LANE_HELP.lookCapture : P.laneLocked ? LANE_HELP.release : LANE_HELP.capture;
  if (!pr || pr.dist > limit) {
    P.laneLocked = false;
    return null;
  }
  const q = poly.at(pr.s);
  if (Math.abs(wrapPi(P.h - Math.atan2(q.dz, q.dx))) > LANE_HELP.maxHeading) {
    P.laneLocked = false;
    return null;
  }
  P.laneLocked = true;
  const cont = !intoTurn ? passContinuation(e) : null;
  return pursue(poly, pr.s, false, 0, cont ? cont.poly : null);
}

function autobahnLaneCurvature() {
  const zone = EX.ab.zone;
  const f = CW.local(P.x, P.z);
  const h = CW.localHeading(f.s, P.h);
  if (typeof zone !== 'number' || Math.abs(wrapPi(h)) > LANE_HELP.maxHeading) {
    P.laneLocked = false;
    return null;
  }
  const d = CW.laneE.reduce((a, b) => (Math.abs(b - f.d) < Math.abs(a - f.d) ? b : a));
  const limit = P.laneLocked ? LANE_HELP.release : LANE_HELP.capture;
  if (Math.abs(d - f.d) > limit) {
    P.laneLocked = false;
    return null;
  }
  P.laneLocked = true;
  const ahead = Math.max(LANE_HELP.ahead, P.sv * LANE_HELP.aheadTime);
  const angle = wrapPi(Math.atan2(d - f.d, ahead) - h);
  return (2 * Math.sin(angle)) / ahead;
}

function ringCurvature() {
  const n = P.jx.node;
  if (n.type !== 'roundabout') return null;
  const rc = (n.rb || RB).rc;
  const dx = P.x - n.x;
  const dz = P.z - n.z;
  const r = Math.hypot(dx, dz);
  if (Math.abs(r - rc) > LANE_HELP.ring) return null;
  const th = Math.atan2(dz, dx);
  const way = Math.sign(Math.cos(P.h) * -Math.sin(th) + Math.sin(P.h) * Math.cos(th)) || 1;
  if (Math.abs(wrapPi(P.h - (th + (way * Math.PI) / 2))) > LANE_HELP.maxHeading) return null;
  const ahead = Math.max(LANE_HELP.ahead, P.sv * LANE_HELP.aheadTime);
  const t2 = th + (way * ahead) / rc;
  const angle = wrapPi(Math.atan2(n.z + rc * Math.sin(t2) - P.z, n.x + rc * Math.cos(t2) - P.x) - P.h);
  return (2 * Math.sin(angle)) / Math.hypot(n.x + rc * Math.cos(t2) - P.x, n.z + rc * Math.sin(t2) - P.z);
}

export function laneCurvatureFor(ctl) {
  activeIntent();
  if (!fullHelpOn(ctl) || steerOf(ctl) || EX.task || EX.inBay || P.gear === 'R') {
    P.laneLocked = false;
    return null;
  }
  if (P.jx) {
    P.laneLocked = false;
    if (P.sv >= KEY_ASSIST.latchedMinSpeed) {
      const turn = latchedTurnCurvature();
      if (turn != null) return turn;
    }
    return P.sv >= LANE_HELP.minSpeed ? ringCurvature() : null;
  }
  if (P.sv < (lookingAway() ? LANE_HELP.lookMinSpeed : LANE_HELP.minSpeed)) {
    P.laneLocked = false;
    return null;
  }
  if (EX.ab.zone != null) return autobahnLaneCurvature();
  return streetLaneCurvature();
}

export const speedHelpOn = () => helpLevel() > 1;
