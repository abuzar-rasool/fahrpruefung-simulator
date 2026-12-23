import { gridNear, mapGrids } from './grid.js';
import { levelAt } from './levels.js';
import { clamp, hyp } from './util.js';

const PAVEMENT = { step: 2, room: 0.3, widest: 3.4, inner: 0.42, outer: 0.8 };
const NEAR = [];
const crossed = new WeakMap();
const carriesTraffic = (e) => !e.dead && !e.private && !e.lot;

export function onCarriageway(M, x, z, own = null, level = 0) {
  const { segs, hwMax } = mapGrids(M);
  for (const i of gridNear(segs, x, z, hwMax + PAVEMENT.room, NEAR)) {
    const { e, i: k } = segs.items[i];
    if (e === own || !carriesTraffic(e)) continue;
    const a = e.poly.p[k];
    const b = e.poly.p[k + 1];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez), 0, 1);
    if (hyp(x - a.x - ex * t, z - a.z - ez * t) >= e.hw + PAVEMENT.room) continue;
    if (levelAt(e, e.poly.cum[k] + t * (e.poly.cum[k + 1] - e.poly.cum[k])) === level) return e;
  }
  return null;
}

function stretches(M, e, side) {
  const out = [];
  const wide = Math.min(e.sw, PAVEMENT.widest);
  const end = e.len - e.trimB;
  for (let s = e.trimA; s <= end; s += PAVEMENT.step) {
    const p = e.poly.at(s);
    const taken = [PAVEMENT.inner, PAVEMENT.outer].some((share) => {
      const d = side * (e.hw + wide * share);
      return onCarriageway(M, p.x - p.dz * d, p.z + p.dx * d, e, levelAt(e, s));
    });
    if (!taken) continue;
    const from = s - PAVEMENT.step;
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = s + PAVEMENT.step;
    else out.push([from, s + PAVEMENT.step]);
  }
  return out;
}

export function roadsOnPavement(M, e, side) {
  if (!e.sw) return [];
  let known = crossed.get(e);
  if (!known) crossed.set(e, (known = {}));
  known[side] ??= stretches(M, e, side);
  return known[side];
}
