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
  maxTurnGap: 3,
  turnAhead: 4,
  commit: 0.25,
};
export const LANE_HELP = {
  minSpeed: 2.5,
  capture: 0.9,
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
  const near = (side) => {
    const gap = e.hw - side * right - half;
    const closing = Math.max(0, side * drift) * P.sv * KEY_ASSIST.lookTime;
    return gap - closing < KEY_ASSIST.margin ? gap : null;
  };
  const side = [1, -1].find((s) => near(s) != null);
  if (side == null || P.ind === side) return null;
  const steer = steerOf(ctl);
  if (steer === side && P.steerDir === side && (P.steerT || 0) > KEY_ASSIST.holdYield) return null;
  return { side, heading: heading - side * KEY_ASSIST.pull };
}

function turnConnection(steer) {
  const node = P.jx.node;
  if (node.type === 'roundabout') return null;
  const want = steer > 0 ? 'right' : 'left';
  let best = null;
  let other = Infinity;
  for (const c of node.connMap[P.jx.inEdge.id] || []) {
    if (c.bike) continue;
    const pr = c.poly.project(P.x, P.z);
    if (c.closed || c.turn !== want) other = Math.min(other, pr.dist);
    else if (pr.dist < KEY_ASSIST.maxTurnGap && (!best || pr.dist < best.pr.dist)) best = { c, pr };
  }
  return best && best.pr.dist < other ? best : null;
}

function pursue(poly, s, turn = false) {
  const ahead = turn
    ? Math.max(KEY_ASSIST.turnAhead, P.sv * 0.65)
    : Math.max(LANE_HELP.ahead, P.sv * LANE_HELP.aheadTime);
  const rear = turn ? Math.max(0, CAR.cRear - P.sv * yawDelay(P.sv)) : 0;
  const at = s + ahead - rear;
  const end = poly.at(poly.len);
  const q = at <= poly.len ? poly.at(at) : { x: end.x + end.dx * (at - poly.len), z: end.z + end.dz * (at - poly.len) };
  const dx = q.x - P.x + rear * Math.cos(P.h);
  const dz = q.z - P.z + rear * Math.sin(P.h);
  const angle = wrapPi(Math.atan2(dz, dx) - P.h);
  return (2 * Math.sin(angle)) / (turn ? Math.max(1, Math.hypot(dx, dz)) : ahead);
}

function signalledTurn(steer) {
  const junction = P.jx;
  const node = junction?.node ?? P.apNode;
  const edge = junction?.inEdge ?? P.e;
  if (!node || !edge || node.type === 'roundabout' || node.type === 'pass' || P.ind !== steer) return null;
  const before = junction ? 0 : P.apDist + P.len / 2;
  if (before > 3.2 || before < 0) return null;
  const want = steer > 0 ? 'right' : 'left';
  let choice;
  for (const c of node.connMap[edge.id] || []) {
    if (c.closed || c.bike || c.turn !== want || c.out === edge) continue;
    const entry = c.poly.at(0);
    const dx = P.x - entry.x;
    const dz = P.z - entry.z;
    const across = Math.abs(dx * entry.dz - dz * entry.dx);
    const along = dx * entry.dx + dz * entry.dz;
    if (across > 1 || Math.abs(along + before) > 2.6 || Math.abs(wrapPi(P.h - Math.atan2(entry.dz, entry.dx))) > 0.45)
      continue;
    if (choice && choice.out !== c.out) return null;
    if (!choice || !c.far) choice = c;
  }
  return choice;
}

export function turnCurvatureFor(ctl) {
  const steer = steerOf(ctl);
  if (!steer || !keyAssistOn(ctl) || EX.task || EX.inBay || P.sv < 1 || P.gear === 'R') return null;
  if (fullHelpOn(ctl) && !SIM.offroad && EX.ab.zone == null) {
    const locked = P.jx?.helpConn;
    if (locked && locked.turn !== (steer > 0 ? 'right' : 'left')) {
      P.jx.helpConn = null;
      return null;
    }
    if (locked) return latchedTurnCurvature();
    const turn = signalledTurn(steer);
    if (turn) {
      if (P.jx && P.steerDir === steer && P.steerT >= 0.15) P.jx.helpConn = turn;
      const s = P.jx ? turn.poly.project(P.x, P.z).s : -P.apDist - P.len / 2;
      return pursue(turn.poly, s, true);
    }
  }
  if (!P.jx) return null;
  const found = turnConnection(steer);
  if (!found) return null;
  const jx = P.jx;
  if (jx.h0 != null && steer * wrapPi(P.h - jx.h0) > KEY_ASSIST.commit) jx.helpConn = found.c;
  return pursue(found.c.poly, found.pr.s, true);
}

function bendConnection() {
  const jx = P.jx;
  if (jx.node.type !== 'pass') return null;
  const ways = (jx.node.connMap[jx.inEdge.id] || []).filter((c) => !c.closed && !c.bike && c.out !== jx.inEdge);
  return ways.length === 1 ? ways[0] : null;
}

function latchedTurnCurvature() {
  const c = P.jx.helpConn || bendConnection();
  if (!c) return null;
  const pr = c.poly.project(P.x, P.z);
  return pr.dist < KEY_ASSIST.maxTurnGap ? pursue(c.poly, pr.s, true) : null;
}

export function turnLoadFor(ctl) {
  if (!ctl.gas || !fullHelpOn(ctl) || EX.task || EX.inBay || SIM.offroad || EX.ab.zone != null || P.sv < 2) return 0;
  const steer = steerOf(ctl);
  const c = P.jx?.helpConn || (steer && signalledTurn(steer));
  const current = Math.abs(P.steeringCurvature) * P.sv * P.sv;
  if (!c) return steer ? current : 0;
  const s = P.jx ? c.poly.project(P.x, P.z).s : 0;
  const end = Math.min(c.poly.len, s + 9);
  let peak = 0;
  for (let at = s; at + 3 <= end; at += 1.5) {
    const bend = Math.abs(wrapPi(c.poly.heading(at + 3) - c.poly.heading(at))) / 3;
    peak = Math.max(peak, bend);
  }
  return Math.max(current, peak * P.sv * P.sv);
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

function streetLaneCurvature() {
  const loc = P.loc;
  if (!loc || !P.e || loc.e !== P.e || SIM.offroad || onYard(P.x, P.z)) return null;
  const e = loc.e;
  if (e.bay || e.lot || inNarrow(e, loc.s)) return null;
  const [main, turnLane] = lanePolys(e);
  const onMain = main ? main.project(P.x, P.z) : null;
  const onTurn = turnLane ? turnLane.project(P.x, P.z) : null;
  const intoTurn = onTurn && (!onMain || onMain.dist - onTurn.dist > LANE_HELP.switchLane);
  const poly = intoTurn ? turnLane : main;
  const pr = intoTurn ? onTurn : onMain;
  if (!pr || pr.dist > LANE_HELP.capture) return null;
  const q = poly.at(pr.s);
  if (Math.abs(wrapPi(P.h - Math.atan2(q.dz, q.dx))) > LANE_HELP.maxHeading) return null;
  return pursue(poly, pr.s);
}

function autobahnLaneCurvature() {
  const zone = EX.ab.zone;
  const f = CW.local(P.x, P.z);
  const h = CW.localHeading(f.s, P.h);
  if (typeof zone !== 'number' || Math.abs(wrapPi(h)) > LANE_HELP.maxHeading) return null;
  const d = CW.laneE.reduce((a, b) => (Math.abs(b - f.d) < Math.abs(a - f.d) ? b : a));
  if (Math.abs(d - f.d) > LANE_HELP.capture) return null;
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
  if (!fullHelpOn(ctl) || steerOf(ctl) || EX.task || EX.inBay || P.gear === 'R') return null;
  if (P.sv < LANE_HELP.minSpeed) return null;
  if (P.jx) return latchedTurnCurvature() ?? ringCurvature();
  if (EX.ab.zone != null) return autobahnLaneCurvature();
  return streetLaneCurvature();
}

export const speedHelpOn = () => helpLevel() > 1;
