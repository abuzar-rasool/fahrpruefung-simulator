import { SIM } from '../core/state.js';
import { CW } from '../core/carriageway.js';
import { onYard } from '../core/kerbs.js';
import { wrapPi } from '../core/util.js';
import { learnerAside } from './cyclist-room.js';
import { EX } from './examiner.js';
import { P } from './player.js';
import { TR } from './traffic.js';

const KEY_ASSIST = {
  minSpeed: 3,
  margin: 0.45,
  lookTime: 1.2,
  pull: 0.05,
};
const LANE_HELP = {
  minSpeed: 1.5,
  lookMinSpeed: 1.0,
  capture: 0.9,
  release: 1.05,
  lookCapture: 1.25,
  maxHeading: 0.5,
  ahead: 5,
  aheadTime: 0.9,
  switchLane: 0.8,
  steerCool: 0.6,
};

function helpLevel() {
  const v = String(SIM.opt.keyAssist);
  if (v === 'false' || v === 'off') return 0;
  return v === 'light' ? 1 : 2;
}
const keyAssistOn = (ctl) => !!ctl.keySteer && helpLevel() > 0 && SIM.opt.steer !== 'mouse';
const fullHelpOn = (ctl) => keyAssistOn(ctl) && helpLevel() > 1;
const steerOf = (ctl) => (ctl.right ? 1 : 0) - (ctl.left ? 1 : 0);

export function kerbGuardFor(ctl) {
  if (!keyAssistOn(ctl) || steerOf(ctl) || EX.task || EX.inBay || EX.ab.zone != null || P.jx || SIM.offroad)
    return null;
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
  return { side, heading: heading - side * KEY_ASSIST.pull };
}

function passContinuation(e) {
  const n = P.apNode;
  if (!n || n.type !== 'pass' || n.arms.length !== 2) return null;
  const ways = (n.connMap[e.id] || []).filter((c) => !c.closed && !c.bike && c.out !== e);
  return ways.length === 1 ? ways[0] : null;
}

function pursue(poly, s, nextPoly, aside) {
  const ahead = Math.max(LANE_HELP.ahead, P.sv * LANE_HELP.aheadTime);
  const at = s + ahead;
  const end = poly.at(poly.len);
  let q;
  if (at <= poly.len) q = poly.at(at);
  else if (nextPoly) {
    const over = at - poly.len;
    const nEnd = nextPoly.at(nextPoly.len);
    q =
      over <= nextPoly.len
        ? nextPoly.at(over)
        : { ...nEnd, x: nEnd.x + nEnd.dx * (over - nextPoly.len), z: nEnd.z + nEnd.dz * (over - nextPoly.len) };
  } else q = { ...end, x: end.x + end.dx * (at - poly.len), z: end.z + end.dz * (at - poly.len) };
  const dx = q.x + q.dz * aside - P.x;
  const dz = q.z - q.dx * aside - P.z;
  const angle = wrapPi(Math.atan2(dz, dx) - P.h);
  return (2 * Math.sin(angle)) / ahead;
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

export function turnLoadFor(ctl) {
  if (!ctl.gas || !fullHelpOn(ctl) || EX.task || EX.inBay || SIM.offroad || EX.ab.zone != null || P.sv < 2) return 0;
  const steer = steerOf(ctl);
  const current = Math.abs(P.steeringCurvature) * P.sv * P.sv;
  const peak = roadCurveAhead();
  if (peak < 0.035) return steer ? current : 0;
  return Math.max(current, peak * P.sv * P.sv);
}

export function turnDragFor(ctl) {
  if (!fullHelpOn(ctl) || ctl.kick || EX.task || EX.inBay || SIM.offroad || EX.ab.zone != null || P.sv < 4.5) return 0;
  const peak = roadCurveAhead();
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
  return pursue(poly, pr.s, cont ? cont.poly : null, learnerAside(P, TR.veh, poly));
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

export function laneCurvatureFor(ctl) {
  if (!fullHelpOn(ctl) || steerOf(ctl) || P.jx || EX.task || EX.inBay || P.gear === 'R') {
    P.laneLocked = false;
    return null;
  }
  if ((P.steerCoolT ?? LANE_HELP.steerCool) < LANE_HELP.steerCool) {
    P.laneLocked = false;
    return null;
  }
  if (P.sv < (lookingAway() ? LANE_HELP.lookMinSpeed : LANE_HELP.minSpeed)) {
    P.laneLocked = false;
    return null;
  }
  if (EX.ab.zone != null) return autobahnLaneCurvature();
  return streetLaneCurvature();
}

export const speedHelpOn = () => helpLevel() > 1;
