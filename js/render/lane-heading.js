import { CW } from '../core/carriageway.js';
import { clamp, wrapPi } from '../core/util.js';
import { laneOf } from '../sim/traffic.js';

const AXLES = { share: 0.6, least: 2.6 };
const JOINT = 0.5;
const front = { x: 0, z: 0 };
const rear = { x: 0, z: 0 };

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
const meet = (a, b) => {
  const end = a.p[a.p.length - 1];
  return Math.hypot(end.x - b.p[0].x, end.z - b.p[0].z) < JOINT;
};

function put(at, line, s) {
  const i = line.seg(clamp(s, 0, line.len));
  const a = line.p[i];
  const b = line.p[i + 1];
  const share = (s - line.cum[i]) / (line.cum[i + 1] - line.cum[i]);
  at.x = a.x + (b.x - a.x) * share;
  at.z = a.z + (b.z - a.z) * share;
}

function putOnLane(at, v, line, s) {
  if (s < 0) {
    const before = lineBefore(v);
    if (before && meet(before, line)) return put(at, before, before.len + s);
  } else if (s > line.len) {
    const after = lineAfter(v);
    if (after && meet(line, after)) return put(at, after, s - line.len);
  }
  return put(at, line, s);
}

const direction = (from, to) => Math.atan2(to.z - from.z, to.x - from.x);

export function laneHeading(v, ahead = 0) {
  const half = Math.max(AXLES.least, AXLES.share * v.len) / 2;
  if (v.ab) {
    const { cw, dir } = v.old ?? { cw: CW, dir: v.dir };
    if (cw.straight) return v.h;
    const d = v.d ?? 0;
    return direction(cw.world(v.s + dir * (ahead - half), d), cw.world(v.s + dir * (ahead + half), d));
  }
  const line = drivenLane(v);
  putOnLane(front, v, line, v.s + ahead + half);
  putOnLane(rear, v, line, v.s + ahead - half);
  return direction(rear, front);
}

export const slant = (v) => (v.ab ? 0 : (v.loH ?? wrapPi(v.h - drivenLane(v).heading(v.s))));
