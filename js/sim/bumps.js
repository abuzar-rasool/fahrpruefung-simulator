import { smooth01 } from '../core/util.js';

export const BUMPS = {
  bump: { height: 0.05, length: 0.5, ramp: 0.25, speed: 3 },
  hump: { height: 0.08, length: 3.7, ramp: 1.85, speed: 5.5 },
  table: { height: 0.08, length: 6, ramp: 1, speed: 6.5 },
  cushion: { height: 0.045, length: 3, ramp: 0.7, speed: 7 },
};
const SLOWING = 3;

const kindOf = (bump) => BUMPS[bump.kind] || BUMPS.bump;

export function bumpHeight(e, s) {
  let height = 0;
  for (const bump of e.bumps || []) {
    const kind = kindOf(bump);
    const inside = kind.length / 2 - Math.abs(s - bump.s);
    if (inside > 0) height = Math.max(height, kind.height * smooth01(inside / kind.ramp));
  }
  return height;
}

export function bumpMet(e, from, to) {
  for (const bump of e.bumps || []) {
    const { length, height, ramp } = kindOf(bump);
    for (const edge of [bump.s - length / 2, bump.s + length / 2])
      if (from < edge !== to < edge && Math.abs(from - bump.s) > Math.abs(to - bump.s))
        return height * Math.min(1, 0.35 / ramp);
  }
  return 0;
}

export function speedBeforeBump(e, s, forward) {
  let most = Infinity;
  for (const bump of e.bumps) {
    const { length, speed } = kindOf(bump);
    const gap = (forward ? bump.s - s : s - bump.s) - length / 2 - 2;
    if (gap > -length - 4) most = Math.min(most, Math.sqrt(speed * speed + SLOWING * Math.max(0, gap)));
  }
  return most;
}
