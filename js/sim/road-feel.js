import { gridAddSegment, gridNear, makeGrid } from '../core/grid.js';
import { MAP, realTown } from '../core/map.js';
import { clamp, smooth01 } from '../core/util.js';
import { onYard } from '../core/kerbs.js';
import { kerbContact } from './kerb.js';
import { bumpHeight, bumpMet } from './bumps.js';
import { COMPACT, bodyStep, newBody } from './suspension.js';

export const SURFACES = {
  smooth: { grade: 8e-6, stones: 0 },
  asphalt: { grade: 40e-6, stones: 0 },
  poor: { grade: 400e-6, stones: 0 },
  paving: { grade: 160e-6, stones: 0.0025 },
  cobbles: { grade: 1000e-6, stones: 0.008 },
  pavement: { grade: 100e-6, stones: 0.001 },
  grass: { grade: 1500e-6, stones: 0 },
};
const ROAD_KIND = { motorway: 'smooth', ramp: 'smooth' };
const PATCHWORK = { size: 70, least: 0.4, most: 1.6 };
const WAVES = [0.8, 2, 5, 12.5].map((length) => ({ length, height: 2.2 * Math.sqrt(0.0095 * length) }));
const STONE = 0.24;
const COBBLE_STRIP = { from: 1.4, to: 5.4, street: 30 };

const RAIL = { gauge: 0.7175 };
const MARK = {
  tram: { on: 'rail', height: -0.012, length: 0.22 },
  railway: { on: 'rail', height: 0.018, length: 0.22 },
  joint: { on: 'joint', height: -0.01, length: 0.22 },
};
const EDGE = 1.5;
const CLIMB = 0.1;
const JUMP = 3;
const GRIP = 9.6;
const TYRE_DELAY = 0.1;
const FULL_BLOW = 0.4;
const REACH = COMPACT.along[0] + 0.3;
const KERB_NEAR = 0.3;

const lattice = (i, j) => {
  let n = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1);
  n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  return ((n ^ (n >>> 13)) >>> 0) / 2147483648 - 1;
};
function wave(x, z) {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const u = smooth01(x - i);
  const v = smooth01(z - j);
  const near = lattice(i, j) * (1 - u) + lattice(i + 1, j) * u;
  const far = lattice(i, j + 1) * (1 - u) + lattice(i + 1, j + 1) * u;
  return near * (1 - v) + far * v;
}

export function roughness(name, x, z) {
  const { grade, stones } = SURFACES[name];
  const patch = 1 + 0.6 * wave(x / PATCHWORK.size, z / PATCHWORK.size);
  let height = 0;
  for (const w of WAVES) height += w.height * wave(x / w.length + w.length * 17, z / w.length);
  height *= Math.sqrt(grade) * clamp(patch, PATCHWORK.least, PATCHWORK.most);
  return stones ? height + stones * wave(x / STONE, z / STONE) : height;
}

const MARKS = new WeakMap();
function marksOn(e) {
  let marks = MARKS.get(e);
  if (marks) return marks;
  marks = [];
  if (e.rail != null) for (const side of [-1, 1]) marks.push({ s: e.rail + side * RAIL.gauge, mark: MARK.railway });
  for (const [a, b, level] of e.levels || [])
    if (level > 0) for (const s of [a, b]) if (s > EDGE && s < e.len - EDGE) marks.push({ s, mark: MARK.joint });
  MARKS.set(e, marks);
  return marks;
}

const TRACKS = new WeakMap();
function trackGrid(lines) {
  let grid = TRACKS.get(lines);
  if (grid) return grid;
  grid = makeGrid();
  for (const p of lines)
    for (let i = 0; i + 3 < p.length; i += 2) {
      const a = { x: p[i], z: p[i + 1] };
      const b = { x: p[i + 2], z: p[i + 3] };
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length > 0.01) gridAddSegment(grid, { a, length, dx: (b.x - a.x) / length, dz: (b.z - a.z) / length }, a, b);
    }
  TRACKS.set(lines, grid);
  return grid;
}

export const surfaceOf = (e) =>
  e.surface ||
  (e.vb ? 'paving' : (e.msigns || []).some((m) => m.code === 'bumps') ? 'poor' : ROAD_KIND[e.kind] || 'asphalt');

function surfaceAt(e, s) {
  const k = Math.min(s - e.trimA, e.len - e.trimB - s);
  const strip = !MAP.info?.city && e.zone && e.core?.len > COBBLE_STRIP.street;
  return strip && k > COBBLE_STRIP.from && k < COBBLE_STRIP.to ? 'cobbles' : surfaceOf(e);
}

const newWheel = () => ({ x: 0, z: 0, s: 0, base: 0, over: -1, mark: MARK.joint, rolled: 1 });

function strike(tyre, on, height, speed, time) {
  tyre.hit = Math.min(1, (Math.abs(height) * speed) / FULL_BLOW);
  tyre.on = on;
  tyre.time = time;
}

function rollOver(wheel, tyre, mark, speed, time) {
  wheel.mark = mark;
  wheel.rolled = 0;
  strike(tyre, mark.on, mark.height, speed, time);
}

const near = [];
function crossTracks(lines, wheels, before, P, time) {
  const grid = trackGrid(lines);
  gridNear(grid, P.x, P.z, REACH, near);
  for (const k of near) {
    const { a, length, dx, dz } = grid.items[k];
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const along = (w.x - a.x) * dx + (w.z - a.z) * dz;
      if (along < 0 || along >= length) continue;
      const now = (w.z - a.z) * dx - (w.x - a.x) * dz;
      const last = (before[i].z - a.z) * dx - (before[i].x - a.x) * dz;
      if (Math.abs(now) < RAIL.gauge !== Math.abs(last) < RAIL.gauge) rollOver(w, P.tyres[i], MARK.tram, P.v, time);
    }
  }
}

function crossMarks(e, wheels, P, time) {
  for (const { s, mark } of marksOn(e))
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      if (w.edge === e && w.last < s !== w.s < s) rollOver(w, P.tyres[i], mark, P.v, time);
    }
}

function meetBumps(e, wheels, P, time) {
  wheels.forEach((w, i) => {
    const height = w.edge === e ? bumpMet(e, w.last, w.s) : 0;
    if (height) strike(P.tyres[i], 'bump', height, P.v, time);
  });
}

const offTheMap = (P, loc) => !loc || (!P.jx && loc.dist > loc.e.hw + (loc.e.sw || 0) + 2.8);
const besideRoad = (contact) => contact.overlap > (contact.e?.sw || 0) + 0.1;
function meetKerbs(wheels, P, node, dt, time) {
  const { wheels: contacts } = kerbContact(P, node);
  contacts.forEach((contact, i) => {
    const w = wheels[i];
    const tyre = P.tyres[i];
    const over = Number.isFinite(contact.overlap) ? contact.overlap : -1;
    if (over > 0 !== w.over > 0 && contact.h > 0)
      strike(tyre, 'kerb', contact.h, Math.min(P.v, Math.abs(over - w.over) / dt), time);
    w.over = over;
    w.base = contact.h * smooth01(over / CLIMB);
    if (over > CLIMB) tyre.surface = besideRoad(contact) ? 'grass' : 'pavement';
  });
}

function nearKerb(P, loc) {
  if (P.jx || !loc) return true;
  const road = loc.e.poly.at(loc.s);
  const ahead = Math.abs(Math.cos(P.h) * road.dx + Math.sin(P.h) * road.dz);
  const across = Math.sqrt(Math.max(0, 1 - ahead * ahead));
  return loc.dist + ahead * COMPACT.track + across * COMPACT.along[0] + KERB_NEAR > loc.e.hw;
}

const heights = [0, 0, 0, 0];
const from = COMPACT.along.map(() => ({ x: 0, z: 0, base: 0 }));
const MIDDLE = (COMPACT.along[0] + COMPACT.along[2]) / 2;

function moveWheels(wheels, P, loc) {
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  const road = loc ? loc.e.poly.at(loc.s) : null;
  const ahead = road ? c * road.dx + s * road.dz : 0;
  const across = road ? c * road.dz - s * road.dx : 0;
  const ground = offTheMap(P, loc) ? (onYard(P.x, P.z) ? 'asphalt' : 'grass') : null;
  let moved = 0;
  for (let i = 0; i < 4; i++) {
    const w = wheels[i];
    const lon = COMPACT.along[i] - MIDDLE;
    const lat = COMPACT.side[i] * COMPACT.track;
    const { x, z, base } = w;
    Object.assign(from[i], { x, z, base });
    w.x = P.x + c * lon - s * lat;
    w.z = P.z + s * lon + c * lat;
    w.last = w.s;
    w.s = loc ? loc.s + lon * ahead + lat * across : 0;
    w.base = 0;
    P.tyres[i].surface = ground || surfaceAt(loc.e, w.s);
    moved = Math.max(moved, Math.abs(w.x - x) + Math.abs(w.z - z));
  }
  return moved;
}

function meetMarks(wheels, P, loc, time) {
  const tracks = MAP.city && realTown()?.tram;
  if (tracks?.length) crossTracks(tracks, wheels, from, P, time);
  if (loc) crossMarks(loc.e, wheels, P, time);
}

function standHere(ride, wheels, P) {
  ride.body = newBody();
  wheels.forEach(({ x, z, base }, i) => {
    Object.assign(from[i], { x, z, base });
    P.tyres[i].time = -1;
  });
}

const roadUnder = (wheels, tyres, travel, e) => (part) => {
  for (let i = 0; i < 4; i++) {
    const w = wheels[i];
    const f = from[i];
    const x = f.x + (w.x - f.x) * part;
    const z = f.z + (w.z - f.z) * part;
    const rolled = w.rolled + (travel * part) / w.mark.length;
    let bump = rolled < 1 ? w.mark.height * Math.sin(Math.PI * rolled) : 0;
    if (e?.bumps && w.edge === e) bump += bumpHeight(e, w.last + (w.s - w.last) * part);
    heights[i] = f.base + (w.base - f.base) * part + bump + roughness(tyres[i].surface, x, z);
  }
  return heights;
};

export function rideStep(dt, P, time, node = null) {
  const { ride, loc, tyres } = P;
  const fresh = !ride.wheels;
  const wheels = (ride.wheels ??= COMPACT.along.map(newWheel));
  const placed = moveWheels(wheels, P, loc) > JUMP || fresh;
  if (nearKerb(P, loc)) meetKerbs(wheels, P, node, dt, time);
  else for (const w of wheels) w.over = -1;
  if (loc?.e.bumps) meetBumps(loc.e, wheels, P, time);
  if (placed) standHere(ride, wheels, P);
  else meetMarks(wheels, P, loc, time);
  const travel = Math.abs(P.sv) * dt;
  const sideways = clamp(P.sv * P.yawRate, -GRIP, GRIP);
  ride.sideways += (sideways - ride.sideways) * (1 - Math.exp(-dt / TYRE_DELAY));
  bodyStep(ride.body, dt, clamp(P.acc, -GRIP, GRIP), ride.sideways, COMPACT, roadUnder(wheels, tyres, travel, loc?.e));
  for (const w of wheels) {
    w.rolled = Math.min(1, w.rolled + travel / w.mark.length);
    w.edge = loc?.e;
  }
  P.pitch = ride.body.pitch;
  P.roll = ride.body.roll;
  P.heave = ride.body.heave;
}
