import { CW } from '../core/carriageway.js';
import { wrapPi } from '../core/util.js';
import { laneOf } from '../sim/traffic.js';

const AXLES = { share: 0.6, least: 2.6 };
const JOINT = 0.5;

const drivenLane = (v) => v.poly ?? v.e?.lane?.[v.idx];
export const followsLane = (v) =>
  v.ab ? v.s != null : v.type !== 'ped' && (!v.parked || v.st != null) && !!drivenLane(v);

function lineBefore(v) {
  const c = v.conn;
  if (!c) return v.lastConn?.out === v.e && v.lastConn.outIdx === v.idx ? v.lastConn.poly : null;
  const own = v.type === 'bike' && !v.carLane;
  return (!own && (c.appr || c.lead)) || laneOf(v, c.in, c.inIdx);
}
function lineAfter(v) {
  const c = v.conn;
  if (!c) return v.next?.poly;
  return (v.aheadFor === c && v.ahead) || laneOf(v, c.out, c.outIdx);
}
const meet = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < JOINT;

function lanePoint(v, line, s) {
  if (s < 0) {
    const before = lineBefore(v);
    if (before && meet(before.at(before.len), line.at(0))) return before.at(before.len + s);
  } else if (s > line.len) {
    const after = lineAfter(v);
    if (after && meet(after.at(0), line.at(line.len))) return after.at(s - line.len);
  }
  return line.at(s);
}

export function laneHeading(v, ahead = 0) {
  const half = Math.max(AXLES.least, AXLES.share * v.len) / 2;
  if (v.ab) {
    const { cw, dir } = v.old ?? { cw: CW, dir: v.dir };
    const front = cw.world(v.s + dir * (ahead + half), v.d ?? 0);
    const rear = cw.world(v.s + dir * (ahead - half), v.d ?? 0);
    return Math.atan2(front.z - rear.z, front.x - rear.x);
  }
  const line = drivenLane(v);
  const front = lanePoint(v, line, v.s + ahead + half);
  const rear = lanePoint(v, line, v.s + ahead - half);
  return Math.atan2(front.z - rear.z, front.x - rear.x);
}

export const slant = (v) => (v.ab ? 0 : (v.loH ?? wrapPi(v.h - drivenLane(v).heading(v.s))));
