import { CAR, ROOM_BESIDE, carAt, roomBetween } from '../js/core/forks.js';
import { levelAt } from '../js/core/levels.js';
import { TAIL_ROOM } from '../js/core/map.js';
import { OUTLINE, clearBefore, laneInto, noRoomUntil, oneYields } from '../js/sim/side-room.js';

const STEP = 0.5;
const CELL = 8;
const ONCOMING = -0.7;

const givesWay = (n, e) => n.type === 'rvl' || n.type === 'roundabout' || (n.type === 'prio' && !n.prio.includes(e.id));
const used = (e) => e.lane && !e.dead && !e.noAI;

export function waysToGiveWay(M) {
  const ways = new Map();
  for (const n of M.nodeList)
    for (const c of n.conns || []) {
      const { in: e, inIdx } = c;
      const from = inIdx ? e.nb : e.na;
      if (c.bike || c.closed || !used(e) || !givesWay(n, e) || !from.conns?.length) continue;
      ways.set(e.id + '|' + inIdx, { e, metres: e.lane[inIdx].len });
    }
  return [...ways.values()];
}

function carsOf(M) {
  const cars = [];
  for (const e of M.edgeList.filter(used))
    for (const lane of e.lane)
      for (let s = CAR.axles; lane && s <= lane.len - CAR.axles; s += STEP) cars.push({ e, ...carAt(lane, s) });
  return cars;
}

const levelOf = ({ e, x, z }) => (e.levels?.length ? levelAt(e, e.poly.project(x, z).s) : 0);

export function closeOncoming(M) {
  const cells = new Map();
  const at = (v) => Math.floor(v / CELL);
  const cars = carsOf(M);
  for (const car of cars) {
    const key = at(car.x) + ',' + at(car.z);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(car);
  }
  const closest = new Map();
  const compare = (car, other) => {
    if (other.e.id <= car.e.id || car.dx * other.dx + car.dz * other.dz > ONCOMING) return;
    const room = roomBetween(car, other);
    const key = car.e.id + '|' + other.e.id;
    if (room >= (closest.get(key)?.room ?? ROOM_BESIDE) || levelOf(car) !== levelOf(other)) return;
    closest.set(key, { a: car.e, b: other.e, room, x: car.x, z: car.z });
  };
  for (const car of cars)
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const other of cells.get(at(car.x) + i + ',' + (at(car.z) + j)) || []) compare(car, other);
  return [...closest.values()].sort((a, b) => a.room - b.room);
}

const pass = (a, b) => a.in !== b.in && a.out !== b.out && (a.in === b.out || a.out === b.in) && !oneYields(a, b);
const canWait = (car, other) => clearBefore(car, other) <= laneInto(car).len - OUTLINE.len - TAIL_ROOM;

export function meetingsInJunctions(M) {
  const noRoom = [];
  let count = 0;
  for (const n of M.nodeList) {
    if (n.type === 'roundabout') continue;
    const ways = (n.conns || []).filter((c) => !c.bike && !c.closed && used(c.in) && used(c.out));
    for (const car of ways)
      for (const other of ways.filter((c) => pass(car, c))) {
        count++;
        if (noRoomUntil(car, other) >= 0 && !canWait(car, other)) noRoom.push(n);
      }
  }
  return { count, noRoom };
}
