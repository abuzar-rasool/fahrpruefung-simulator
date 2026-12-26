import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { contactTime } from '../../js/sim/contact.js';
import { mkVeh, placeOnLane, setPose } from '../../js/sim/traffic.js';

export const NO_LIGHTS = ['prio', 'rvl', 'stop'];

export const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
export const laneOut = (c) => c.out.lane[c.outIdx];
export const isOpen = (c) => !c.bike && !c.closed && !c.far && !c.in.noAI && !c.out.noAI && laneInto(c).len > 14;
export const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

export function metresApart(a, b) {
  let nearest = Infinity;
  for (let s = 0; s <= a.poly.len; s += 1) {
    const q = a.poly.at(s);
    nearest = Math.min(nearest, b.poly.project(q.x, q.z).dist);
  }
  return nearest;
}

export function pairsOfWays(fits, types = NO_LIGHTS) {
  return MAP.nodeList
    .filter(({ type }) => types.includes(type))
    .flatMap(({ conns }) => {
      const ways = conns.filter(isOpen);
      return ways.flatMap((a) => ways.filter((b) => fits(a, b)).map((b) => [a, b]));
    });
}

const AXLE = 1.3;
const FACES = -0.3;
const poses = new WeakMap();
function carsOn({ poly }) {
  if (!poses.has(poly)) {
    const cars = [];
    for (let s = 0; s <= poly.len; s += 1) {
      const [front, rear] = [poly.at(Math.min(poly.len, s + AXLE)), poly.at(Math.max(0, s - AXLE))];
      const h = Math.atan2(front.z - rear.z, front.x - rear.x);
      cars.push({ x: (front.x + rear.x) / 2, z: (front.z + rear.z) / 2, h });
    }
    poses.set(poly, cars);
  }
  return poses.get(poly);
}
export function passWithin(a, b, metres) {
  const size = { len: 4.3 + metres, wid: 1.8 + metres };
  const faces = (p, q) => Math.cos(p.h - q.h) < FACES;
  return carsOn(a).some((p) =>
    carsOn(b).some((q) => faces(p, q) && contactTime({ ...p, ...size }, { ...q, ...size }) < Infinity),
  );
}

export function bothGreen(a, b, seconds) {
  const green = ({ node, in: e, sigTurn, turn }, t) => sigState(node, e.id, t, sigTurn || turn) === 'g';
  for (let t = 0; t < 200; t++)
    if ([0, 0.25, 0.5, 0.75, 1].every((k) => [a, b].every((c) => green(c, t + k * seconds)))) return t;
  return null;
}

export const nobodyYields = (a, b) => a.in !== b.in && a.out !== b.out && !yieldsTo(a, b) && !yieldsTo(b, a);

export function carComing(way, metres, v) {
  const lane = laneInto(way);
  const w = Object.assign(mkVeh('car'), { aggr: false, v0f: 0.9 });
  placeOnLane(w, way.in, way.inIdx, Math.max(1, lane.len - metres));
  Object.assign(w, { next: way, after: null, poly: lane, v });
  setPose(w);
  return w;
}
