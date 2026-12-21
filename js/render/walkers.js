import { gridNear, mapGrids } from '../core/grid.js';
import { mulberry32, smooth01 } from '../core/util.js';

const coats = [0x2b3444, 0x3a434c, 0x485648, 0x26282e, 0x7c6852, 0x5c363e, 0x3b4d63, 0x6b6860, 0x33473c, 0x4b423c];
const range = 95;

export function footpaths(e, cars, seed) {
  const paths = [];
  if (!(e.sw >= 1.6) || e.lot || e.dead || e.levels?.length || e.narrow || e.rail != null) return paths;
  const rand = mulberry32(seed);
  for (const side of [-1, 1]) {
    if (e.median?.sd === side || e.bay?.side === side) continue;
    const blocks = [];
    for (const [sd, a, b] of e.walkBlocks || []) if (side === sd) blocks.push([a, b]);
    if (e.bus?.side === side) blocks.push([e.bus.s - 11, e.bus.s + 11]);
    for (const car of cars) {
      const q = e.poly.project(car.x, car.z);
      const p = e.poly.at(q.s);
      const d = (car.z - p.z) * p.dx - (car.x - p.x) * p.dz;
      if (Math.abs(d - side * (e.hw + e.sw / 2)) > 1.6) continue;
      const r = (car.len || 5) / 2 + 1;
      blocks.push([q.s - r, q.s + r]);
    }
    const end = e.len - e.trimB - 4;
    blocks.push([end, end]);
    let start = e.trimA + 4;
    for (const [a, b] of blocks.sort((u, v) => u[0] - v[0])) {
      const span = Math.min(end, a) - start;
      if (span >= 10) {
        const count = Math.ceil(span / 42);
        const length = span / count - 1;
        for (let i = 0; i < count; i++) {
          const s = start + i * (length + 1);
          if (Math.abs(e.poly.turn(s, s + length)) > 0.45) continue;
          paths.push({
            e,
            s,
            length,
            phase: rand() * 2 * length,
            offset: side * (e.hw + e.sw * (0.5 + rand() * 0.22)),
            person: {
              type: 'ped',
              id: 100000 + Math.floor(rand() * 1e6),
              color: coats[Math.floor(rand() * coats.length)],
              v: 0,
              speed: 1.04 + rand() * 0.46,
              x: 0,
              z: 0,
              h: 0,
              glance: 0,
              distance: 0,
            },
          });
        }
      }
      start = Math.max(start, b);
    }
  }
  return paths;
}

export function walk(path, time) {
  const { person, e, length, offset } = path;
  const ease = 0.6;
  const pause = 1.6 + (person.id % 5) * 0.55;
  const duration = length / person.speed + ease;
  const period = duration + pause;
  const clock = time + path.phase / person.speed;
  const leg = Math.floor(clock / period);
  const t = clock - leg * period;
  const u = Math.min(t, duration);
  const ramp = Math.min(u, duration - u, ease);
  person.v = (person.speed * ramp) / ease;
  const travel =
    u < ease
      ? (person.speed * u * u) / (2 * ease)
      : u > duration - ease
        ? length - (person.speed * ramp * ramp) / (2 * ease)
        : (u - ease * 0.5) * person.speed;
  person.distance = leg * length + travel;
  const p = e.poly.at(path.s + (leg % 2 ? length - travel : travel));
  person.x = p.x - p.dz * offset;
  person.z = p.z + p.dx * offset;
  const turn = smooth01((t - period + 1.15) / 1.05);
  const side = Math.sign(offset);
  person.h = Math.atan2(p.dz, p.dx) - Math.PI * side * (leg % 2 ? 1 - turn : turn);
  person.glance =
    side * (leg % 2 ? -1 : 1) * 0.97 * smooth01((t - duration + 0.6) / 0.9) * (1 - turn) +
    0.12 * Math.sin(time + person.id);
  return person;
}

export function busPassengers(bus, draw) {
  if (bus?.st !== 'stop' || !bus.haz || bus.hazT > 12) return;
  const dx = Math.cos(bus.h);
  const dz = Math.sin(bus.h);
  for (let i = 0; i < 3; i++) {
    const t = Math.max(0, bus.hazT - 1.4 - i * 1.45);
    const speed = 1.12 + i * 0.045;
    const distance = speed * (t < 0.5 ? t * t : t - 0.25);
    const remaining = 2.4 + i * 1.65 - distance;
    if (remaining < -0.93) continue;
    const turn = smooth01((0.42 - remaining) / 0.84);
    const forward = 4.8 - Math.max(0, remaining);
    const lateral = 2.39 - Math.max(0, -remaining);
    draw({
      type: 'ped',
      id: 910002 + i,
      color: coats[i + 2],
      x: bus.x + dx * forward - dz * lateral,
      z: bus.z + dz * forward + dx * lateral,
      h: bus.h - (turn * Math.PI) / 2,
      glance: -0.65 * (1 - smooth01(t * 2)),
      distance,
      v: speed * Math.min(1, t * 2),
    });
  }
}

let nearby = [];
let last;
export function pavementWalkers(map, parked, player, time, draw) {
  const { x, z } = player;
  if (!last || last.edges !== map.edgeList || last.parked !== parked || Math.hypot(x - last.x, z - last.z) > 20) {
    last = { x, z, edges: map.edgeList, parked };
    nearby = [];
    const { boxes } = mapGrids(map);
    for (const i of gridNear(boxes, x, z, range + 30)) {
      const e = boxes.items[i];
      if (e.poly.project(x, z).dist > range + 30) continue;
      nearby.push(...footpaths(e, parked.get(e) || [], Math.imul(i + 1, 2654435761)));
    }
  }
  for (const path of nearby) {
    const v = walk(path, time);
    if ((v.x - x) ** 2 + (v.z - z) ** 2 > range ** 2) continue;
    draw(v);
  }
}
