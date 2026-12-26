import { counterLane } from '../core/counter-lane.js';
import { cornerKerbs } from '../core/kerbs.js';
import { yieldsTo } from '../core/map.js';
import { Poly, clamp, hyp, wrapPi } from '../core/util.js';

export const TIGHTEST_TURN = 0.5;
export const OUTLINE = { step: 0.25, before: 12, beyond: 5, len: 4.5, wid: 2 };
const STEP = 2 * OUTLINE.step;
const LEARNER = { rearAxle: 1.3, looks: 3, turns: 4.4 };
const RIGHT = {
  most: 0.6,
  slope: 0.1,
  near: 5.8,
  faces: -0.3,
  between: 0.2,
  axle: 1.3,
  tyres: 0.8,
  kerb: 0.2,
  street: 16,
};

function remember(make) {
  const known = new WeakMap();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key);
  };
}

const laneOn = (e, idx, bike) => (bike ? e.blane : e.lane)[idx] || counterLane(e);
export const laneInto = (c) => c.appr || c.lead || laneOn(c.in, c.inIdx, c.bike);
export const exitLane = (c) => laneOn(c.out, c.outIdx, c.bike);
export function alongWay(c, s) {
  const lane = laneInto(c);
  const exit = exitLane(c);
  const { len } = c.poly;
  const at = (m) => {
    if (m < 0) return lane.at(Math.max(0, lane.len + m));
    return m > len ? exit.at(Math.min(m - len, exit.len)) : c.poly.at(m);
  };
  const [{ x, z }, rear, front] = [s, s - 1, s + 1].map(at);
  const h = Math.atan2(front.z - rear.z, front.x - rear.x);
  return { x, z, dx: Math.cos(h), dz: Math.sin(h), h };
}

export const outlineOf = remember((c) => {
  const { poly } = c;
  const { beyond, step, len, wid } = OUTLINE;
  const exit = exitLane(c);
  const most = step / (TIGHTEST_TURN * len);
  const cars = [];
  let h = poly.heading(0);
  for (let s = 0; s <= poly.len + beyond; s += step) {
    const q = s > poly.len ? exit.at(Math.min(s - poly.len, exit.len)) : poly.at(s);
    h += clamp(wrapPi(Math.atan2(q.dz, q.dx) - h), -most, most);
    cars.push({ ...q, h, s, len, wid });
  }
  return cars;
});

const metresBefore = (c) => STEP * Math.floor(Math.min(OUTLINE.before, laneInto(c).len) / STEP);
const carsOn = remember((c) => {
  const { len, wid } = OUTLINE;
  const cars = outlineOf(c).filter((_, i) => i % 2 === 0);
  for (let s = -STEP; s >= -metresBefore(c); s -= STEP) cars.unshift({ ...alongWay(c, s), s, len, wid });
  return cars;
});
const learnerOn = remember((c) => {
  const { rearAxle, looks, turns } = LEARNER;
  const { beyond, step, len, wid } = OUTLINE;
  const cars = [];
  const start = -metresBefore(c);
  let { x, z, h } = alongWay(c, start);
  for (let s = start; s <= c.poly.len + beyond; s += step) {
    const aim = alongWay(c, s + looks);
    const bend = (2 * Math.sin(wrapPi(Math.atan2(aim.z - z, aim.x - x) - h))) / looks;
    h += clamp(bend, -1 / turns, 1 / turns) * step;
    const [dx, dz] = [Math.cos(h), Math.sin(h)];
    x += dx * step;
    z += dz * step;
    cars.push({ x: x + dx * rearAxle, z: z + dz * rearAxle, dx, dz, h, s: s + rearAxle, len, wid });
  }
  return cars.filter((_, i) => i % 2 === 0);
});

const everySecond = ({ p }) => new Poly(p.filter((_, i) => i % 2 === 0 || i === p.length - 1));
function kerbsBeside({ node, in: from, inIdx, out, outIdx }) {
  const endOf = ({ hw, core }, atStart) => {
    const start = atStart ? 0 : core.len - RIGHT.street;
    return { hw, line: core.slice(start, start + RIGHT.street) };
  };
  const corners = cornerKerbs(node)
    .filter((corner) => corner.a === out || corner.b === from)
    .map(({ poly, out: outside }) => {
      const reach = poly.len / 2 + RIGHT.most + RIGHT.kerb;
      return { poly: everySecond(poly), outside, middle: poly.at(poly.len / 2), reach };
    });
  return { before: endOf(from, inIdx === 1), after: endOf(out, outIdx === 0), corners };
}
function roomBeside(x, z, street, corners) {
  let room = street ? street.hw - Math.abs(street.line.project(x, z).d) : Infinity;
  for (const { poly, outside, middle, reach } of corners) {
    if (hyp(x - middle.x, z - middle.z) > reach) continue;
    const { s, d } = poly.project(x, z);
    if (s > 0 && s < poly.len) room = Math.min(room, -d * outside);
  }
  return room - RIGHT.kerb;
}
const kerbsOf = remember((c) => ({ ...kerbsBeside(c), rooms: [] }));
function roomToKerb(c, i) {
  const { before, after, corners, rooms } = kerbsOf(c);
  const { x, z, dx, dz, s } = carsOn(c)[i];
  const roomAt = (along) => {
    const street = s + along < 0 ? before : s + along > c.poly.len ? after : null;
    return roomBeside(x + dx * along - dz * RIGHT.tyres, z + dz * along + dx * RIGHT.tyres, street, corners);
  };
  rooms[i] ??= Math.min(roomAt(RIGHT.axle), roomAt(-RIGHT.axle));
  return rooms[i];
}

export const oneYields = (a, b) => yieldsTo(a, b) || yieldsTo(b, a);
const halfAlong = ({ dx, dz, len, wid }, x, z) =>
  (len * Math.abs(dx * x + dz * z) + wid * Math.abs(dx * z - dz * x)) / 2;
const NEVER = { from: 0, to: 0 };
function touchesWhile(car, other, spare) {
  const [awayX, awayZ] = [car.x - other.x, car.z - other.z];
  if (hyp(awayX, awayZ) > RIGHT.near) return NEVER;
  let [from, to] = [-Infinity, Infinity];
  for (const { dx, dz } of [car, other])
    for (const [x, z] of [
      [-dz, dx],
      [dx, dz],
    ]) {
      const both = halfAlong(car, x, z) + halfAlong(other, x, z) + spare;
      const apart = awayX * x + awayZ * z;
      const moves = car.dx * z - car.dz * x;
      if (!moves) {
        if (Math.abs(apart) >= both) return NEVER;
        continue;
      }
      const ends = [-1, 1].map((side) => (side * Math.sign(moves) * both - apart) / moves);
      [from, to] = [Math.max(from, ends[0]), Math.min(to, ends[1])];
    }
  return from < to ? { from, to } : NEVER;
}
function touches(car, other, right) {
  const { from, to } = touchesWhile(car, other, 0);
  return from < right && right < to;
}
const faces = (car, other) => car.dx * other.dx + car.dz * other.dz <= RIGHT.faces;
function besideOthers(car, others, letsBy) {
  let [right, room] = [0, RIGHT.most];
  for (const other of others) {
    const { from, to } = touchesWhile(car, other, RIGHT.between);
    if (from + to > 0) room = Math.min(room, Math.max(0, from));
    else if (letsBy && faces(car, other)) right = Math.max(right, to);
  }
  return { right, room };
}
function shiftsBeside(c, way, its) {
  const letsBy = c.turn !== 'left' || way.turn !== 'left';
  const besideInside = oneYields(c, way) ? its.filter(({ s }) => s < 0) : its;
  const places = carsOn(c).map((car) => besideOthers(car, car.s < 0 ? its : besideInside, letsBy));
  const slope = RIGHT.slope * STEP;
  const ends = places.length - 1;
  for (let i = ends - 1; i >= 0; i--) places[i].right = Math.max(places[i].right, places[i + 1].right - slope);
  let moved = 0;
  places.forEach((place, i) => {
    moved = clamp(moved - slope, place.right, RIGHT.most);
    if (moved > 0) place.room = clamp(roomToKerb(c, i), 0, place.room);
  });
  for (let i = ends; i >= 0; i--) {
    if (i < ends) places[i].room = Math.min(places[i].room, places[i + 1].room + slope);
    places[i].right = Math.min(places[i].right, places[i].room);
  }
  return places;
}
const shiftsOf = remember(() => new Map());
function shifts(c, way, learner) {
  const its = learner ? learnerOn(way) : carsOn(way);
  if (!shiftsOf(c).has(its)) shiftsOf(c).set(its, shiftsBeside(c, way, its));
  return shiftsOf(c).get(its);
}
const STAYS = { right: 0, room: RIGHT.most };
export function keepsRight(c, s, way, learner) {
  const place = Math.ceil((s + metresBefore(c)) / STEP);
  return shifts(c, way, learner)[place] || STAYS;
}
export const movingRight = (lo, metres, right) => (right > -lo ? Math.max(-right, lo - RIGHT.slope * metres) : lo);

const noRoomOf = remember(() => new Map());
export function noRoomUntil(c, way) {
  const known = noRoomOf(c);
  if (!known.has(way)) {
    const cars = carsOn(c).map((car, i) => ({ car, ...shifts(c, way, true)[i] }));
    const inside = cars.filter(({ car }) => car.s >= 0);
    const last = learnerOn(way).findLast((other) => inside.some(({ car, right }) => touches(car, other, right)));
    known.set(way, last ? last.s : -Infinity);
  }
  return known.get(way);
}

const clearOf = remember(() => new Map());
export function clearBefore(c, way) {
  const known = clearOf(c);
  if (!known.has(way)) {
    const isClear = (car, { right }) => !learnerOn(way).some((other) => touches(car, other, right));
    const place = carsOn(c).findLast((car, i) => car.s <= -OUTLINE.len / 2 && isClear(car, shifts(c, way, true)[i]));
    known.set(way, place ? -place.s - OUTLINE.len / 2 : Infinity);
  }
  return known.get(way);
}
