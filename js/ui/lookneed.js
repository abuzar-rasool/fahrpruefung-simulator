import { MAP, sigState } from '../core/map.js';
import { clamp } from '../core/util.js';
import { onRing, signalSide } from '../core/roundabouts.js';
import { AP } from '../sim/autopilot.js';
import { EX, LOOK_WIN, connFor, mirrorOk, shJudge } from '../sim/examiner.js';
import { boxNow } from '../sim/box-task.js';
import { pullOutSide } from '../sim/pull-out.js';
import { squareBay } from '../core/bays.js';
import { P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';

const MIRROR_FROM = 60;
const SHOULDER = { seconds: 3, nearest: 8, farthest: 30 };
const STANDING = 0.3;
const BESIDE = -12;

const mirrorMissing = (side) => !mirrorOk(side, EX.t);
const shoulderMissing = (side) => shJudge(side, EX.t, EX.t) !== null;

const need = (side, mirror, shoulder, around = false) => ({ side, mirror, shoulder, around });

export function turnSide() {
  const n = P.apNode;
  const step = EX.plan[0];
  if (!n || !P.e || !step?.said || step.node !== n.id) return 0;
  return signalSide(connFor(n, P.e, step.out));
}

function beforeBox(task) {
  if (task.phase === 'out') return !task.moved;
  if (task.phase !== 'in' || task.first || P.e?.id !== task.edge) return false;
  const { along } = boxNow(P.e);
  return squareBay(P.e.bay) ? P.v < STANDING && along > 0 : along > BESIDE;
}

function beforeReversing() {
  const task = EX.task;
  if (!task || task.revT != null || (P.v >= STANDING && task.type !== 'box')) return false;
  if (task.type === 'box') return beforeBox(task);
  return task.corner ? !!task.passed : task.type === 'park' && P.e?.id === MAP.role.park;
}

function atRedSignal(side) {
  const n = P.apNode;
  if (n.type !== 'light' || P.v >= STANDING) return false;
  return /^r/.test(sigState(n, P.e.id, TR.time, side < 0 ? 'left' : 'right'));
}

export function lookNeed() {
  if (AP.on || EX.phase !== 'drive') return null;
  const out = pullOutSide();
  if (out) return need(out, mirrorMissing(out), shoulderMissing(out));
  if (beforeReversing()) {
    const last = Math.max(EX.look.shL, EX.look.shR);
    return need(0, false, false, EX.t - last > LOOK_WIN.reverse);
  }
  if (P.jx) return P.jx.node.type === 'roundabout' && P.ind > 0 ? need(1, false, shoulderMissing(1)) : null;
  if (EX.ab.zone != null) return P.ind ? need(P.ind, mirrorMissing(P.ind), shoulderMissing(P.ind)) : null;
  const side = turnSide();
  if (!side || P.apDist > MIRROR_FROM || atRedSignal(side)) return null;
  return need(
    side,
    !onRing(P.e) && mirrorMissing(side),
    P.apDist < clamp(P.v * SHOULDER.seconds, SHOULDER.nearest, SHOULDER.farthest) && shoulderMissing(side),
  );
}
