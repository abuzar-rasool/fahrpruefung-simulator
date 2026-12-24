import { solidLines } from '../core/road-lines.js';
import { wheelsOf } from './kerb.js';

const NEAR = 2.2;
const OVER = 0.1;
const BEGUN = 3;
const AFTER_JUNCTION = 10;
const OBSTACLE = { ahead: 45, behind: 8, gap: 1 };
const RETURN_S = 25;

const beside = (line, d) => (d < line.off ? -1 : 1);

function straddles({ off, half }, across) {
  const reach = half + OVER;
  return across.some((d) => d < off - reach) && across.some((d) => d > off + reach);
}

export function lineUnder(P, was) {
  const { e, dir } = P;
  const at = e.core.project(P.x, P.z);
  const now = { e, dir, s: at.s, d: at.d };
  const before = was?.e === e && was.dir === dir ? was : null;
  const travelled = dir ? e.core.len - at.s : at.s;
  let hit = null;
  if (travelled > AFTER_JUNCTION)
    for (const line of solidLines(e)) {
      const from = line.from + (dir ? 0 : BEGUN);
      const to = line.to - (dir ? BEGUN : 0);
      if (at.s < from || at.s > to || Math.abs(at.d - line.off) > NEAR) continue;
      if (before && beside(line, before.d) !== beside(line, at.d)) {
        hit = { line, crossed: true, side: beside(line, before.d) };
        break;
      }
      const across = wheelsOf(P).map(({ x, z }) => e.core.project(x, z).d);
      if (straddles(line, across)) hit = { line, crossed: false, side: beside(line, at.d) };
    }
  return { now, hit };
}

export const isCentre = ({ kind }) => kind === 'centre';
export const comesBack = (P, { line, side, crossed }) => isCentre(line) && crossed && side === (P.dir ? 1 : -1);

export function leavesNoRoom(P, { line, side }, things) {
  const { e, dir } = P;
  const ownS = e.core.project(P.x, P.z).s;
  return things.some((w) => {
    const at = e.core.project(w.x, w.z);
    const ahead = (at.s - ownS) * (dir ? -1 : 1);
    if (ahead < -OBSTACLE.behind || ahead > OBSTACLE.ahead || at.dist > e.hw + 1.5) return false;
    const room = (at.d - line.off) * side - (w.wid || 0.6) / 2;
    return room > -NEAR && room < P.wid + OBSTACLE.gap;
  });
}

export const freeToReturn = (free, hit, t) => !!free && free.line === hit.line && t - free.t < RETURN_S;

const TEXT = {
  centre: [
    'Durchgezogene Linie in der Fahrbahnmitte überfahren (Anlage 2 StVO, Zeichen 295)',
    'Crossed the solid line in the middle of the road',
  ],
  stop: [
    'Fahrstreifenbegrenzung (durchgezogene Linie) vor der Haltlinie überfahren – zu spät eingeordnet',
    'Crossed the solid lane line before the stop line – chose the lane too late',
  ],
  lane: [
    'Fahrstreifenbegrenzung (durchgezogene Linie) überfahren (Anlage 2 StVO, Zeichen 295)',
    'Crossed the solid line between two lanes',
  ],
  along: [
    'Längere Zeit auf der durchgezogenen Linie gefahren (Anlage 2 StVO, Zeichen 295)',
    'Drove on the solid line for a while',
  ],
};

export function lineWords(P, { line, crossed }) {
  if (!crossed) return TEXT.along;
  if (isCentre(line)) return TEXT.centre;
  return line.kind === 'pocket' || P.e.solids?.[P.dir]?.bar ? TEXT.stop : TEXT.lane;
}
