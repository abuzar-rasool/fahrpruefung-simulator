import { canChange, laneCount, permits } from '../core/lane-choice.js';

export function laneWindow(P, c) {
  const { e, dir, apDist, v } = P;
  if (laneCount(e, dir) < 2) return null;
  const tl = e.tl?.[dir];
  const lane = tl ? Number(!!P.inTL) : P.ln || 0;
  if (permits(e, dir, lane, c)) return null;
  const fits = (q) => permits(e, dir, lane, q);
  if (tl) {
    const solid = Math.min(20, tl.len);
    const allowance = Math.max(3, Math.min((tl.len + 2 - solid) / 2, v * 1.5));
    return { fits, late: apDist < solid + allowance };
  }
  return { fits, late: !canChange(e, dir, lane, c, apDist, v, P.ind) };
}
