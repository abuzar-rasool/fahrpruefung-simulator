import { gridNear, mapGrids } from './grid.js';
import { laneLevel } from './levels.js';

const endOf = (e, idx) => (idx === 0 ? e.nb : e.na);
const SHARED = { step: 2, line: 20, mouth: 2, oncoming: 8, touch: 1.5, against: -0.7 };
const sharedLanes = new WeakMap();
const NEAR_LANE = [];
const HAIR = 0.01;
const REACH = 6;
function beginsOnAnArm(e, idx) {
  const lane = e.lane[idx];
  const n = endOf(e, 1 - idx);
  for (const { e: o, canIn } of (n.type !== 'roundabout' && n.arms) || []) {
    if (o === e || !canIn || o.noAI || !o.lane[endOf(o, 0) === n ? 0 : 1]) continue;
    let metres = 0;
    let from = 0;
    for (let d = 0; d <= Math.min(lane.len, SHARED.line); d += 0.5) {
      if (d < from) continue;
      const p = lane.at(d);
      const q = o.poly.project(p.x, p.z);
      from = d + q.dist - o.hw - HAIR;
      if (q.dist <= o.hw && q.s > o.trimA + 0.5 && q.s < o.len - o.trimB - 0.5) metres += 0.5;
      if (metres >= SHARED.mouth) return true;
    }
  }
  return false;
}
function runsAgainstOthers(M, e, idx) {
  const lane = e.lane[idx];
  const { segs } = mapGrids(M);
  const metres = new Map();
  const from = new Map();
  let roads = [];
  let seen = '';
  for (let d = SHARED.step / 2; d < lane.len; d += SHARED.step) {
    const p = lane.at(d);
    const cells = [p.x - REACH, p.x + REACH, p.z - REACH, p.z + REACH].map((v) => Math.floor(v / segs.cell)).join();
    if (cells !== seen) {
      seen = cells;
      const near = new Set(gridNear(segs, p.x, p.z, REACH, NEAR_LANE).map((i) => segs.items[i].e));
      roads = [...near].filter((o) => o !== e && !o.noAI && !o.lot);
    }
    for (const o of roads)
      for (const j of [0, 1]) {
        const other = o.lane[j];
        if (!other || d < from.get(other)) continue;
        const q = other.project(p.x, p.z);
        from.set(other, d + q.dist - SHARED.touch - HAIR);
        if (q.dist > SHARED.touch || q.s < 0.3 || q.s > other.len - 0.3) continue;
        const a = other.at(q.s);
        if (a.dx * p.dx + a.dz * p.dz > SHARED.against || laneLevel(o, j, q.s) !== laneLevel(e, idx, d)) continue;
        const along = (metres.get(other) || 0) + SHARED.step;
        if (along >= SHARED.oncoming) return true;
        metres.set(other, along);
      }
  }
  return false;
}
export function liesOnOtherRoad(M, e, idx) {
  if (e.shared) return e.shared[idx];
  const lane = e.lane[idx];
  if (!sharedLanes.has(lane)) sharedLanes.set(lane, beginsOnAnArm(e, idx) || runsAgainstOthers(M, e, idx));
  return sharedLanes.get(lane);
}
export const preferred = (list, wish) => {
  const kept = list.filter(wish);
  return kept.length ? kept : list;
};
