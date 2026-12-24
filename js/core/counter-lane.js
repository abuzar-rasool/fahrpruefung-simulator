import { MAP, makeConn, metresTogether } from './map.js';

const RIDES = { halfWidth: 1.9, fromKerb: 1.2, beside: 1.7, ends: 0.1 };
const LEAVES_AT = ['rvl', 'prio', 'pass'];
const known = new WeakMap();

export const openToCyclists = (e) =>
  !!e.cf && !!e.oneway && !!MAP.info.city && !e.noAI && !e.narrow && !e.lanes?.[0]?.[1] && e.hw >= RIDES.halfWidth;

function rightSide(e) {
  const line = e.core.reversed().offset(e.hw - RIDES.fromKerb);
  return line.slice(RIDES.ends, line.len - RIDES.ends);
}
export function counterLane(e) {
  if (!e.counterLane && openToCyclists(e)) e.counterLane = rightSide(e);
  return e.counterLane || null;
}

function waysOut(n, e) {
  const from = n.arms.find((a) => a.e === e && a.end === 0);
  const goesOn = (a) => a !== from && !a.e.noAI && (a.canOut || counterLane(a.e));
  const ways = n.arms.filter(goesOn).map((a) => makeConn(n, from, a, false));
  for (const c of ways)
    for (const o of n.conns)
      for (const [a, b] of [
        [c, o],
        [o, c],
      ]) {
        const together = metresTogether(a.poly, b.poly, RIDES.beside);
        if (together) n.cr[a.id + '|' + b.id] = together;
      }
  return ways;
}

export function counterWays(e) {
  const n = e.na;
  if (!LEAVES_AT.includes(n.type) || !counterLane(e)) return [];
  if (!known.has(n.cr)) known.set(n.cr, new Map());
  const ways = known.get(n.cr);
  if (!ways.has(e)) ways.set(e, waysOut(n, e));
  return ways.get(e);
}
