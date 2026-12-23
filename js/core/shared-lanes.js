import { gridNear, mapGrids } from './grid.js';
import { laneLevel } from './levels.js';

const endOf = (e, idx) => (idx === 0 ? e.nb : e.na);
const SHARED = { step: 2, line: 20, mouth: 2, oncoming: 8, touch: 1.5, against: -0.7 };
const sharedLanes = new WeakMap();
const NEAR_LANE = [];
function metresOnArmBeside(e, idx) {
  const lane = e.lane[idx];
  const n = endOf(e, 1 - idx);
  let most = 0;
  for (const { e: o, canIn } of (n.type !== 'roundabout' && n.arms) || []) {
    if (o === e || !canIn || o.noAI || !o.lane[endOf(o, 0) === n ? 0 : 1]) continue;
    let metres = 0;
    for (let d = 0; d <= Math.min(lane.len, SHARED.line); d += 0.5) {
      const p = lane.at(d);
      const q = o.poly.project(p.x, p.z);
      if (q.dist <= o.hw && q.s > o.trimA + 0.5 && q.s < o.len - o.trimB - 0.5) metres += 0.5;
    }
    most = Math.max(most, metres);
  }
  return most;
}
function metresAgainstOthers(M, e, idx) {
  const lane = e.lane[idx];
  const { segs } = mapGrids(M);
  const metres = new Map();
  for (let d = SHARED.step / 2; d < lane.len; d += SHARED.step) {
    const p = lane.at(d);
    const level = laneLevel(e, idx, d);
    const roads = new Set(gridNear(segs, p.x, p.z, 6, NEAR_LANE).map((i) => segs.items[i].e));
    for (const o of roads)
      for (const j of o === e || o.noAI || o.lot ? [] : [0, 1]) {
        const q = o.lane[j]?.project(p.x, p.z);
        if (!q || q.dist > SHARED.touch || q.s < 0.3 || q.s > o.lane[j].len - 0.3) continue;
        const a = o.lane[j].at(q.s);
        if (a.dx * p.dx + a.dz * p.dz > SHARED.against || laneLevel(o, j, q.s) !== level) continue;
        metres.set(o.lane[j], (metres.get(o.lane[j]) || 0) + SHARED.step);
      }
  }
  return Math.max(0, ...metres.values());
}
export function liesOnOtherRoad(M, e, idx) {
  const lane = e.lane[idx];
  if (!sharedLanes.has(lane))
    sharedLanes.set(
      lane,
      metresOnArmBeside(e, idx) >= SHARED.mouth || metresAgainstOthers(M, e, idx) >= SHARED.oncoming,
    );
  return sharedLanes.get(lane);
}
export const preferred = (list, wish) => {
  const kept = list.filter(wish);
  return kept.length ? kept : list;
};
