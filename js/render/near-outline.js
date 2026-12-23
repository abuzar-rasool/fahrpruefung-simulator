import { wrapPi } from '../core/util.js';

const CLOSE = { off: 0.1, within: 1, easing: 0.25 };

function room(a, b) {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const ac = Math.cos(a.h);
  const as = Math.sin(a.h);
  const bc = Math.cos(b.h);
  const bs = Math.sin(b.h);
  const along = Math.abs(ac * bc + as * bs);
  const across = Math.abs(ac * bs - as * bc);
  return Math.max(
    Math.abs(x * ac + z * as) - (a.len + b.len * along + b.wid * across) / 2,
    Math.abs(z * ac - x * as) - (a.wid + b.len * across + b.wid * along) / 2,
    Math.abs(x * bc + z * bs) - (b.len + a.len * along + a.wid * across) / 2,
    Math.abs(z * bc - x * bs) - (b.wid + a.len * across + a.wid * along) / 2,
  );
}

export function nearOutline(v, h, learner) {
  const turn = wrapPi(h - v.h);
  const size = Math.hypot(v.len, v.wid);
  if (size * Math.abs(Math.sin(turn / 2)) <= CLOSE.off) return h;
  const off = CLOSE.off + CLOSE.easing * Math.max(0, room(v, learner) - CLOSE.within);
  const most = 2 * Math.asin(Math.min(1, off / size));
  return Math.abs(turn) <= most ? h : v.h + Math.sign(turn) * most;
}
