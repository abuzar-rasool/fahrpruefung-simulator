import { TRAM } from '../core/tramways.js';
import { SIM } from '../core/state.js';
import { hyp } from '../core/util.js';
import { roomToCross } from './street-events.js';
import { TR, unseen, walkOff } from './traffic.js';

const WALK = 1.35;
const PASSENGER_ID = 930000;
const COATS = [0xc0392b, 0x2e6f95, 0xd4a017, 0x5b3a8c, 0x3d5a40, 0x444444];
const PLAN = { from: 220, off: [1, 3], on: [1, 4], spread: 9, kerb: 0.9, pause: 1.2, apart: 1.6 };
let made = 0;

const between = (range, rng) => range[0] + Math.floor(rng() * (range[1] - range[0] + 1));
const kerbAt = (e) => e.hw + PLAN.kerb;

function person(e, s, rng, side) {
  const q = e.poly.at(s);
  const outX = -q.dz * side;
  const outZ = q.dx * side;
  const x = q.x + outX * kerbAt(e);
  const z = q.z + outZ * kerbAt(e);
  return {
    id: PASSENGER_ID + ++made,
    type: 'ped',
    passenger: true,
    act: passengerStep,
    e,
    heightEdge: e,
    x,
    z,
    cx: x - outX * 2,
    cz: z - outZ * 2,
    dirX: 0,
    dirZ: 0,
    h: Math.atan2(-outZ, -outX),
    v: 0,
    len: 0.5,
    wid: 0.5,
    state: 'stand',
    onRoad: false,
    t: 0,
    waitT: 0,
    side,
    color: COATS[Math.floor(rng() * COATS.length)],
  };
}
const sideOf = (t, q, s) => {
  const a = q.e.poly.at(s);
  const p = q.line.poly.at(q.s);
  return a.dx * p.dx + a.dz * p.dz > 0 ? 1 : -1;
};

export function callPassengers(t, q, rng) {
  if (!q.inStreet || q.called || q.u - t.u > PLAN.from || q.front == null) return;
  q.called = true;
  const middle = q.line.poly.at(q.s);
  const s = q.e.poly.project(middle.x, middle.z).s;
  if (!TR.player || !unseen(TR.player, middle.x, middle.z)) return;
  const side = sideOf(t, q, s);
  const n = between(PLAN.on, rng);
  for (let k = 0; k < n; k++) {
    const at = s + (rng() - 0.5) * 2 * PLAN.spread;
    if (at < q.e.trimA + 1 || at > q.e.len - q.e.trimB - 1) continue;
    const p = person(q.e, at, rng, side);
    if (!unseen(TR.player, p.x, p.z)) continue;
    t.passengers.push(p);
    TR.peds.push(p);
  }
}

function doorsOf(t) {
  return t.mods
    .filter((m) => m.k % 2 === 0)
    .map((m) => ({
      x: m.x - (Math.sin(m.h) * TRAM.wid) / 2,
      z: m.z + (Math.cos(m.h) * TRAM.wid) / 2,
      outX: -Math.sin(m.h),
      outZ: Math.cos(m.h),
    }));
}
function kerbSpot(door, e) {
  const q = e.poly.project(door.x, door.z);
  return { room: kerbAt(e) - Math.abs(q.d), s: q.s };
}
const lineUp = (p, door, room) => {
  Object.assign(p, {
    door,
    room,
    kerbX: door.x + door.outX * room,
    kerbZ: door.z + door.outZ * room,
    cx: door.x + door.outX * Math.min(room / 2, 1.8),
    cz: door.z + door.outZ * Math.min(room / 2, 1.8),
  });
};
const free = (e, s) => s > e.trimA + 1 && s < e.len - e.trimB - 1;

export function letPassengersOut(t, rng) {
  const { at: q } = t;
  if (!q.inStreet) return;
  const doors = doorsOf(t)
    .map((door) => ({ door, ...kerbSpot(door, q.e) }))
    .filter((d) => d.room > 1 && free(q.e, d.s));
  if (!doors.length) return;
  for (const p of t.passengers) {
    const near = doors.reduce((a, b) =>
      hyp(a.door.x - p.x, a.door.z - p.z) < hyp(b.door.x - p.x, b.door.z - p.z) ? a : b,
    );
    lineUp(p, near.door, near.room);
    p.state = 'come';
  }
  const n = between(PLAN.off, rng);
  for (let k = 0; k < n; k++) {
    const { door, room, s } = doors[Math.floor(rng() * doors.length)];
    const p = person(q.e, s, rng, sideOf(t, q, s));
    lineUp(p, door, room);
    Object.assign(p, {
      state: 'inside',
      wait: 1.6 + k * PLAN.apart,
      dirX: door.outX,
      dirZ: door.outZ,
      h: Math.atan2(door.outZ, door.outX),
    });
    t.passengers.push(p);
  }
  for (const p of t.passengers) p.tram = t;
}
export const passengersBusy = (t) =>
  t.passengers.some((p) => !p.dead && p.state !== 'stand' && !p.off && !(t.closing && p.state === 'inside'));
export function passengersGiveUp(t) {
  for (const p of t.passengers) if (!p.off && !p.dead && !p.onRoad) leave(p);
  t.passengers = [];
}

function leave(p) {
  if (p.state === 'inside') p.dead = true;
  else {
    const q = p.e.poly.at(p.e.poly.project(p.x, p.z).s);
    Object.assign(p, { besideLine: true, dirX: -q.dz * p.side, dirZ: q.dx * p.side });
    walkOff(p, p.e, 0);
  }
}
function walkTo(p, x, z, dt) {
  const dx = x - p.x;
  const dz = z - p.z;
  const d = hyp(dx, dz);
  if (d < 0.12) {
    p.v = 0;
    return true;
  }
  p.v = Math.min(WALK, d / dt);
  p.dirX = dx / d;
  p.dirZ = dz / d;
  p.h = Math.atan2(p.dirZ, p.dirX);
  return false;
}
const LANE_REACH = 3;
function wayIsFree(p) {
  const wet = !!SIM.env?.wet;
  const clear = (w) => {
    const beside = Math.abs((p.cx - w.x) * Math.sin(w.h) - (p.cz - w.z) * Math.cos(w.h));
    return beside > LANE_REACH || roomToCross(w, p, wet);
  };
  return TR.veh.every(clear) && (!TR.player || clear(TR.player));
}
const STEPS = {
  come(p, dt) {
    if (!walkTo(p, p.kerbX, p.kerbZ, dt)) return;
    p.state = 'kerb';
    p.waitT = 0;
  },
  kerb(p, dt) {
    p.v = 0;
    p.h = Math.atan2(-p.door.outZ, -p.door.outX);
    p.waitT += dt;
    if (p.waitT < PLAN.pause || p.tram.closing || p.tram.doors < 1 || !wayIsFree(p)) return;
    p.state = 'board';
    p.onRoad = true;
  },
  board(p, dt) {
    if (walkTo(p, p.door.x, p.door.z, dt)) p.dead = true;
  },
  out(p, dt) {
    if (walkTo(p, p.kerbX, p.kerbZ, dt)) leave(p);
  },
};
function passengerStep(p, dt) {
  if (STEPS[p.state]) STEPS[p.state](p, dt);
  else p.v = 0;
}
export function stepOut(t, dt) {
  for (const p of t.passengers) {
    if (p.state !== 'inside') continue;
    p.wait -= dt;
    if (p.wait > 0 || t.doors < 1 || !wayIsFree(p)) continue;
    Object.assign(p, { state: 'out', onRoad: true, x: p.door.x, z: p.door.z });
    TR.peds.push(p);
  }
}
