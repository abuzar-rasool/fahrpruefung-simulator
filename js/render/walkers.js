import { gridAdd, gridNear, makeGrid, mapGrids } from '../core/grid.js';
import { roadsOnPavement } from '../core/pavement.js';
import { walkBlocksOf } from '../core/pavement-houses.js';
import { crowdMood, peoplePer100m } from '../core/streetlife.js';
import { mulberry32, smooth01, addAll } from '../core/util.js';
import { isBoarding } from '../sim/local-traffic.js';

const coats = [0x2b3444, 0x3a434c, 0x485648, 0x26282e, 0x7c6852, 0x5c363e, 0x3b4d63, 0x6b6860, 0x33473c, 0x4b423c];
const REST = 1.05;
const REACT = 45;
const BODY = 0.27;

function person(rand, extra) {
  return {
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
    ...extra,
  };
}

function lanes(e, side, rand) {
  const wide = Math.min(e.sw, 3.4);
  const near = side * (e.hw + wide * (0.42 + rand() * 0.08));
  const far = side * (e.hw + wide * (0.72 + rand() * 0.08));
  return side > 0 ? [far, near] : [near, far];
}

function stroll(e, side, start, span, rand) {
  const length = Math.min(span - 1, 26 + rand() * 60);
  const s = start + rand() * (span - 1 - length);
  const [offset, back] = lanes(e, side, rand);
  const path = { e, side, s, length, phase: rand() * 2 * length, offset, back, person: person(rand) };
  const straight = (a, b) => Math.abs(e.poly.turn(a, b)) <= 0.45;
  if (length < 9 || !straight(s, s + length)) return [];
  if (rand() > 0.3) return [path];
  const mate = person(rand, { speed: path.person.speed });
  const apart = side * 0.52 * (Math.abs(offset) > e.hw + e.sw * 0.6 ? -1 : 1);
  return [path, { ...path, offset: offset + apart, back: back - apart, person: mate }];
}

function shoppers(e, side, start, span, rand) {
  const s = start + 1 + rand() * (span - 2);
  const at = e.poly.at(s);
  const face = Math.atan2(at.dx * side, -at.dz * side);
  const along = Math.atan2(at.dz, at.dx);
  const still = (ds, o, h) => {
    const offset = side * (e.hw + o);
    const v = person(rand);
    v.x = at.x + at.dx * ds - at.dz * offset;
    v.z = at.z + at.dz * ds + at.dx * offset;
    v.h = h;
    return { e, side, s: s + ds, offset, person: v, still: true };
  };
  const wall = Math.min(e.sw, 3.4) - 0.32;
  if (rand() < 0.45) return [still(0, wall, face + (rand() - 0.5) * 0.5)];
  const turn = (rand() - 0.5) * 0.4;
  return [still(-0.46, wall - 0.1, along + turn), still(0.46, wall - 0.1, along + Math.PI + turn)];
}

const usual = (_e, _side) => 2.6;

const onlyThisRoad = (_e, _side) => [];
export function footpaths(e, cars, seed, density = usual, crossed = onlyThisRoad) {
  const paths = [];
  if (!(e.sw >= 1.6) || e.lot || e.dead || e.levels?.length || e.narrow || e.rail != null) return paths;
  const rand = mulberry32(seed);
  for (const side of [-1, 1]) {
    if (e.median?.sd === side || e.bay?.side === side) continue;
    const per100 = density(e, side);
    const blocks = [];
    for (const [sd, a, b] of walkBlocksOf(e)) if (side === sd) blocks.push([a, b]);
    for (const [a, b] of crossed(e, side)) blocks.push([a, b]);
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
        let due = Math.floor((per100 * span) / 100 + rand());
        while (due > 0) {
          const busy = per100 > 5 && rand() < 0.2;
          const group = busy ? shoppers(e, side, start, span, rand) : stroll(e, side, start, span, rand);
          for (const { person: walker } of group) walker.heightEdge = e;
          addAll(paths, group);
          due -= Math.max(1, group.length);
        }
      }
      start = Math.max(start, b);
    }
  }
  return paths;
}

export function walk(path, time) {
  const { person: v, e, length, offset, back = offset } = path;
  if (path.still) {
    v.glance = 0.3 * Math.sin(time * 0.7 + v.id);
    return v;
  }
  const ease = 0.6;
  const pause = 1.6 + (v.id % 5) * 0.55;
  const duration = length / v.speed + ease;
  const period = duration + pause;
  const clock = time + path.phase / v.speed;
  const leg = Math.floor(clock / period);
  const t = clock - leg * period;
  const u = Math.min(t, duration);
  const ramp = Math.min(u, duration - u, ease);
  const travel =
    u < ease
      ? (v.speed * u * u) / (2 * ease)
      : u > duration - ease
        ? length - (v.speed * ramp * ramp) / (2 * ease)
        : (u - ease * 0.5) * v.speed;
  const turn = smooth01((t - period + 1.15) / REST);
  const shift = Math.abs(back - offset);
  const home = leg % 2 ? back : offset;
  const next = leg % 2 ? offset : back;
  v.v = (v.speed * ramp) / ease + (turn > 0 && turn < 1 ? shift / REST : 0);
  v.distance = leg * (length + shift) + travel + turn * shift;
  path.at = path.s + (leg % 2 ? length - travel : travel);
  path.lateral = home + (next - home) * turn;
  path.heading = leg % 2 ? -1 : 1;
  const p = e.poly.at(path.at);
  v.x = p.x - p.dz * path.lateral;
  v.z = p.z + p.dx * path.lateral;
  const side = Math.sign(offset);
  v.h = Math.atan2(p.dz, p.dx) - Math.PI * side * (leg % 2 ? 1 - turn : turn);
  v.glance =
    side * (leg % 2 ? -1 : 1) * 0.97 * smooth01((t - duration + 0.6) / 0.9) * (1 - turn) + 0.12 * Math.sin(time + v.id);
  return v;
}

export function carThreat(car, v) {
  const dx = v.x - car.x;
  const dz = v.z - car.z;
  const c = Math.cos(car.h);
  const s = Math.sin(car.h);
  const along = dx * c + dz * s;
  const past = Math.max(0, Math.abs(along) - car.len / 2);
  const gap = Math.max(0, Math.abs(dz * c - dx * s) - car.wid / 2);
  const reach = 1.4 + (along > 0 === car.v >= 0 ? Math.abs(car.v) * 1.1 : 0);
  if (past > reach) return 0;
  return gap < 0.6 ? 2 : gap < 1 && Math.abs(car.v) > 0.5 ? 1 : 0;
}

function sidestep(path, others, room) {
  const { person: v, e, heading = 1 } = path;
  const p = e.poly.at(path.at ?? path.s);
  const base = path.lateral ?? path.offset;
  let want = 0;
  for (const o of others) {
    if (o === v) continue;
    const dx = o.x - v.x;
    const dz = o.z - v.z;
    const ahead = (dx * p.dx + dz * p.dz) * heading;
    if (ahead < -o.r || ahead > (o.meets ? 2.6 : 1.9)) continue;
    const now = path.dodge || 0;
    const across = dz * p.dx - dx * p.dz + now;
    const clear = (o.r + BODY + 0.14) * (o.meets ? 0.75 : 1);
    if (Math.abs(across) >= clear) continue;
    const ways = [across + heading * clear, across - heading * clear];
    const open = ways.filter((d) => base + d >= room[0] && base + d <= room[1]);
    const push = (open.length ? open : ways).reduce((x, y) => (Math.abs(y - now) < Math.abs(x - now) - 0.1 ? y : x));
    if (Math.abs(push) > Math.abs(want)) want = push;
  }
  return want;
}

export function steer(path, others, car, dt) {
  const { person: v, e, side } = path;
  const threat = car ? carThreat(car, v) : 0;
  const wall = e.hw + e.sw + (threat === 2 ? 1.6 : 0.35);
  const room = side > 0 ? [e.hw + 0.32, wall] : [-wall, -e.hw - 0.32];
  const base = path.lateral ?? path.offset;
  const now = path.dodge || 0;
  const settle = threat === 2 ? now + side * 1.5 : path.still ? 0 : sidestep(path, others, room);
  const target = Math.min(room[1], Math.max(room[0], base + settle)) - base;
  const most = (threat === 2 ? 3.4 : 0.8) * dt;
  path.dodge = now + Math.max(-most, Math.min(most, target - now));
  path.waiting = threat > 0;
  if (threat) path.held = (path.held || 0) + dt;
}

function streetObstacles(lists, fields) {
  const out = [];
  for (const [name, r] of Object.entries(OBSTACLES))
    for (const list of lists?.[name] || [])
      for (let i = 0; i < list.length; i += fields) out.push({ x: list[i], z: list[i + 1], r });
  return out;
}

const OBSTACLES = {
  cafe: 1.05,
  aframe: 0.42,
  bin: 0.3,
  bikerack: 1.1,
  citybike: 0.6,
  scooter: 0.5,
  stromkasten: 0.55,
  cabinet: 0.5,
  parkbench: 0.75,
  bench: 0.75,
  treeguard: 0.45,
  planter: 0.35,
  postbox: 0.35,
  haltestelle: 0.15,
};

export function stopWaiters(lists, fields, mood) {
  const out = [];
  for (const list of lists?.shelter || [])
    for (let i = 0; i < list.length; i += fields) {
      const x = list[i];
      const z = list[i + 1];
      const ry = list[i + 2];
      const rand = mulberry32((Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663)) | 0);
      const count = Math.floor((1 + rand() * 3.6) * Math.min(1, mood) + 0.4);
      const fx = Math.sin(ry);
      const fz = Math.cos(ry);
      for (let k = 0; k < count; k++) {
        const u = (k - (count - 1) / 2) * 0.86 + (rand() - 0.5) * 0.24;
        const d = 0.35 + rand() * 0.45;
        const v = person(rand);
        v.x = x + fz * u + fx * d;
        v.z = z - fx * u + fz * d;
        v.h = Math.atan2(fz, fx) + (rand() - 0.5) * 0.9;
        v.y = list[i + 3];
        out.push(v);
      }
    }
  return out;
}

export function busPassengers(bus, draw, lead = 0) {
  if (bus?.st !== 'stop' || !isBoarding(bus) || bus.boardT > 12) return;
  const dx = Math.cos(bus.h);
  const dz = Math.sin(bus.h);
  for (let i = 0; i < 3; i++) {
    const t = Math.max(0, bus.boardT + lead - 1.4 - i * 1.45);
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

const LIFE = { pull: null, lists: null, fields: 8, obstacles: null, waiters: [], mood: 1, cond: '' };
const density = (e, side) => peoplePer100m(e, side, LIFE.pull, LIFE.mood);

export function setStreetPull(pull) {
  LIFE.pull = pull;
  refresh();
}

function refresh() {
  settled = new Map();
  last = null;
  LIFE.waiters = stopWaiters(LIFE.lists, LIFE.fields, LIFE.mood);
}

function followMood(cond) {
  const key = cond ? [cond.time, cond.weather, cond.dens].join() : '';
  if (key === LIFE.cond) return;
  LIFE.cond = key;
  LIFE.mood = crowdMood(cond);
  refresh();
}

export function setStreetProps(lists, fields) {
  LIFE.lists = lists;
  LIFE.fields = fields;
  LIFE.obstacles = makeGrid(16);
  for (const o of streetObstacles(lists, fields)) gridAdd(LIFE.obstacles, o, o.x, o.z);
  LIFE.waiters = stopWaiters(lists, fields, LIFE.mood);
}

let settled = new Map();
let nearby = [];
let last;
let before = null;

function gather(map, parked, x, z, range) {
  const kept = new Map();
  const { boxes } = mapGrids(map);
  const crossed = (e, side) => roadsOnPavement(map, e, side);
  nearby = [];
  for (const i of gridNear(boxes, x, z, range + 30)) {
    const e = boxes.items[i];
    if (e.poly.project(x, z).dist > range + 30) continue;
    const cars = parked.get(e);
    const known = settled.get(e);
    const paths =
      known && known.cars === cars
        ? known.paths
        : footpaths(e, cars || [], Math.imul(i + 1, 2654435761), density, crossed);
    kept.set(e, { cars, paths });
    addAll(nearby, paths);
  }
  settled = kept;
}

export function pavementWalkers(
  map,
  parked,
  player,
  time,
  draw,
  { car = null, range = 95, most = Infinity, cond = null } = {},
) {
  followMood(cond);
  const { x, z } = player;
  if (!last || last.edges !== map.edgeList || last.parked !== parked || Math.hypot(x - last.x, z - last.z) > 20) {
    if (last && last.edges !== map.edgeList) settled = new Map();
    last = { x, z, edges: map.edgeList, parked };
    gather(map, parked, x, z, range);
  }
  const dt = before == null ? 0 : Math.min(0.1, Math.max(0, time - before));
  before = time;
  const shown = [];
  for (const path of nearby) {
    const v = walk(path, time - (path.held || 0));
    const d2 = (v.x - x) ** 2 + (v.z - z) ** 2;
    if (d2 <= range ** 2) shown.push({ path, v, d2 });
  }
  if (shown.length > most) shown.sort((a, b) => a.d2 - b.d2).length = most;
  const close = shown.filter(({ d2 }) => d2 < REACT ** 2);
  for (const { v } of close) {
    v.r = BODY;
    v.meets = true;
  }
  for (const { path, v, d2 } of shown) {
    if (d2 < REACT ** 2 && dt > 0) {
      const others = close.filter(({ v: o }) => Math.abs(o.x - v.x) < 2.6 && Math.abs(o.z - v.z) < 2.6).map((o) => o.v);
      if (LIFE.obstacles) for (const i of gridNear(LIFE.obstacles, v.x, v.z, 3)) others.push(LIFE.obstacles.items[i]);
      steer(path, others, car, dt);
    }
    if (path.dodge) {
      const p = path.e.poly.at(path.at ?? path.s);
      v.x -= p.dz * path.dodge;
      v.z += p.dx * path.dodge;
    }
    if (path.waiting) {
      v.v = 0;
      if (car) v.glance = 0.8;
    }
    draw(v);
  }
  for (const v of LIFE.waiters) {
    if ((v.x - x) ** 2 + (v.z - z) ** 2 > range ** 2) continue;
    v.glance = 0.55 * Math.sin(time * 0.5 + v.id);
    draw(v);
  }
}
