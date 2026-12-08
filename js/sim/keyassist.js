import { SIM } from '../core/state.js';
import { onYard } from '../core/kerbs.js';
import { wrapPi } from '../core/util.js';
import { EX } from './examiner.js';
import { P } from './player.js';

export const KEY_ASSIST = { minSpeed: 3, holdYield: 0.5, margin: 0.45, lookTime: 1.2, pull: 0.05, maxTurnGap: 3 };

const keyAssistOn = (ctl) => !!ctl.keySteer && SIM.opt.keyAssist !== false && SIM.opt.steer !== 'mouse';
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
  for (const c of node.connMap[P.jx.inEdge.id] || []) {
    if (c.turn !== want) continue;
    const pr = c.poly.project(P.x, P.z);
    if (pr.dist < KEY_ASSIST.maxTurnGap && (!best || pr.dist < best.pr.dist)) best = { c, pr };
  }
  return best;
}

export function turnCurvatureFor(ctl) {
  const steer = steerOf(ctl);
  if (!steer || !keyAssistOn(ctl) || !P.jx || EX.task || EX.inBay || P.sv < 1 || P.gear === 'R') return null;
  const found = turnConnection(steer);
  if (!found) return null;
  const poly = found.c.poly;
  const ahead = Math.max(4, P.sv * 0.9);
  const s = found.pr.s + ahead;
  const end = poly.at(poly.len);
  const q = s <= poly.len ? poly.at(s) : { x: end.x + end.dx * (s - poly.len), z: end.z + end.dz * (s - poly.len) };
  const angle = wrapPi(Math.atan2(q.z - P.z, q.x - P.x) - P.h);
  return (2 * Math.sin(angle)) / ahead;
}
