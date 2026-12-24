import { busEmit, busOn } from '../core/events.js';
import { CELL, listGrid, listNear } from '../core/grid.js';
import { SIM } from '../core/state.js';
import { clamp, hyp, wrapPi } from '../core/util.js';
import { OBST } from './examiner.js';
import {
  closingSpeed,
  contactOf,
  dentOf,
  nearestContact,
  newBodyOf,
  slideStep,
  strike,
  strikeStep,
  touching,
} from './impact.js';
import { bodyStep, COMPACT } from './suspension.js';
import { TR, trafficStep } from './traffic.js';

const SUBSTEP = 1 / 240;
const GRIP = { dry: 0.72, wet: 0.5, snow: 0.25 };
const CAR = { mass: 1400, stiff: 0.9e6 };
const VAN = { mass: 2100, stiff: 1.1e6 };
const KINDS = {
  truck: { mass: 12000, stiff: 3e6 },
  bus: { mass: 13000, stiff: 2.4e6 },
  digger: { mass: 9000, stiff: 6e6 },
  barrier: { mass: 35, stiff: 0.4e6 },
};
const FIXED = { mass: 0, stiff: 1e12 };
const PEOPLE = new Set(['ped', 'bike']);
const PERSON = 0.55;
const STEP_AHEAD = 0.9;
const POST = 0.5;
const MOST_CARS = 6;
const REACH = 16;
const LIVELY = 0.12;
const LENGTH = { tap: 0.8, hard: 2, most: 2.6, dark: 1.3 };
const HARD = 9;
const ENGINE = { stops: 3, slows: 6000 };
const AIRBAG = { change: 6.5, delay: 0.03 };
const BELT = { spring: 24, damping: 0.55, most: 0.3 };
const RIDE = 45;

const NEAR = [];

export const ACC = { now: null };

const kindOf = (v) => {
  if (v.hl != null) return FIXED;
  if (KINDS[v.type]) return KINDS[v.type];
  return v.type === 'car' || v.isPlayer ? (v.van ? VAN : CAR) : FIXED;
};
const level = (o) => o.lv ?? o.level ?? 0;

function bodyFor(v) {
  const fixed = v.hl != null;
  const kind = kindOf(v);
  const body = newBodyOf({
    x: v.x,
    z: v.z,
    h: fixed ? Math.atan2(v.s, v.c) : v.h,
    len: fixed ? v.hl * 2 : v.len,
    wid: fixed ? v.hw * 2 : v.wid,
    ...kind,
  });
  body.car = v;
  if (body.inv && v.v) {
    body.vx = Math.cos(v.h) * v.v;
    body.vz = Math.sin(v.h) * v.v;
  }
  return body;
}

function join(acc, v) {
  const known = acc.bodies.find((b) => b.car === v);
  if (known) return known;
  const body = bodyFor(v);
  acc.bodies.push(body);
  if (body.inv) {
    acc.poses.push({ v, x: v.x, z: v.z, h: v.h, v0: v.v });
    v.wreck = body;
  }
  return body;
}

const grip = () => (SIM.env?.snow ? GRIP.snow : SIM.env?.wet ? GRIP.wet : GRIP.dry);

export function startAccident(crash, P) {
  endAccident();
  const { hit, kind, sv = 0, yawRate = 0 } = crash.impact ?? {};
  const acc = {
    t: 0,
    kind: kind ?? 'none',
    dark: !hit || kind === 'person' || PEOPLE.has(hit?.type),
    bodies: [],
    poses: [],
    strikes: [],
    marks: [],
    change: 0,
    closing: 0,
    energy: 0,
    airbag: -1,
    head: { x: 0, z: 0, vx: 0, vz: 0 },
    done: false,
  };
  ACC.now = acc;
  if (acc.dark) return acc;
  const own = join(acc, P);
  own.vx = Math.cos(P.h) * sv;
  own.vz = Math.sin(P.h) * sv;
  own.w = yawRate;
  acc.own = own;
  const other = join(acc, hit);
  meet(acc, own, other, nearestContact(own, other));
  return acc;
}

function meet(acc, a, b, contact = contactOf(a, b)) {
  const hit = contact && strike(a, b, contact);
  if (!hit) return;
  acc.strikes.push(hit);
  for (const body of [a, b]) {
    const dent = dentOf(body, hit);
    if (dent) body.dents.push(dent);
  }
  const own = a === acc.own || b === acc.own;
  const change = hyp(hit.jx, hit.jz) * (own ? acc.own.inv : Math.max(a.inv, b.inv));
  if (own) {
    acc.change = Math.max(acc.change, change);
    const away = a === acc.own ? 1 : -1;
    const back = -away * acc.own.inv * (hit.jx * Math.cos(acc.own.h) + hit.jz * Math.sin(acc.own.h));
    if (back > AIRBAG.change && acc.airbag < 0) acc.airbag = acc.t + AIRBAG.delay;
  }
  acc.closing = Math.max(acc.closing, hit.closing);
  acc.energy += hit.energy;
  acc.marks.push({ t: acc.t, x: hit.x, z: hit.z, nx: hit.nx, nz: hit.nz, energy: hit.energy, closing: hit.closing });
  const other = a === acc.own ? b : a;
  busEmit('impact', {
    x: hit.x,
    z: hit.z,
    speed: hit.closing,
    energy: hit.energy,
    change,
    own,
    what: other.inv ? (other.car.type ?? 'car') : hyp(other.hl, other.hw) < POST ? 'post' : 'wall',
  });
}

const busy = (acc, a, b) =>
  acc.strikes.some((h) => h.share < 1 && (h.a === a || h.b === a) && (h.a === b || h.b === b));

function others(acc, P) {
  const list = [...TR.veh, ...TR.ab];
  const parked = listGrid(TR.parked, CELL, null, (w) => w === TR.bus);
  for (const i of listNear(parked, P.x, P.z, REACH, NEAR)) list.push(TR.parked[i]);
  const walls = listGrid(OBST, CELL, (o) => hyp(o.hl, o.hw) + 1);
  for (const i of listNear(walls, P.x, P.z, REACH, NEAR)) list.push(OBST[i]);
  return list.filter((v) => !v.wreck && level(v) === level(P) && hyp(v.x - P.x, v.z - P.z) < REACH + (v.hl ?? 6));
}

const personAt = ({ x, z }, reach) => ({ x, z, h: 0, hl: reach, hw: reach });

export function walkerNear(walker) {
  const acc = ACC.now;
  if (!acc || acc.dark || acc.done) return;
  acc.dark = acc.bodies.some(
    (b) => b.inv && hyp(b.vx, b.vz) > LIVELY && touching(b, personAt(walker, STEP_AHEAD)) !== null,
  );
}

function meetOthers(acc, near) {
  const moving = acc.bodies.filter((b) => b.inv && hyp(b.vx, b.vz) > LIVELY * 2);
  for (const a of moving) {
    for (const v of near) {
      if (acc.bodies.some((b) => b.car === v)) continue;
      const shape = {
        x: v.x,
        z: v.z,
        h: v.hl != null ? Math.atan2(v.s, v.c) : v.h,
        hl: v.hl ?? (v.len || 0.5) / 2,
        hw: v.hw ?? (v.wid || 0.5) / 2,
      };
      if (!touching(a, shape)) continue;
      if (PEOPLE.has(v.type)) {
        acc.dark = true;
        return;
      }
      if (acc.bodies.length < MOST_CARS) meet(acc, a, join(acc, v));
    }
    for (const p of TR.peds) {
      if (p.ball || level(p) !== level(a.car)) continue;
      if (touching(a, personAt(p, PERSON))) {
        acc.dark = true;
        return;
      }
    }
    for (const b of acc.bodies) {
      if (a === b || busy(acc, a, b)) continue;
      const side = touching(a, b);
      if (!side) continue;
      const contact = contactOf(a, b);
      if (contact && closingSpeed(a, b, contact) > 0.4) meet(acc, a, b);
    }
  }
}

function wear(acc, P, dt, before) {
  const { own, head } = acc;
  const c = Math.cos(own.h);
  const s = Math.sin(own.h);
  const ax = (own.vx - before.vx) / dt;
  const az = (own.vz - before.vz) / dt;
  const forward = ax * c + az * s;
  const right = az * c - ax * s;
  bodyStep(P.ride.body, dt, clamp(forward, -RIDE, RIDE), clamp(right, -RIDE, RIDE), COMPACT);
  P.pitch = P.ride.body.pitch;
  P.roll = P.ride.body.roll;
  P.heave = P.ride.body.heave;
  const steps = Math.max(1, Math.round(dt / SUBSTEP));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    head.vx += (-forward - BELT.spring ** 2 * head.x - 2 * BELT.damping * BELT.spring * head.vx) * h;
    head.vz += (-right - BELT.spring ** 2 * head.z - 2 * BELT.damping * BELT.spring * head.vz) * h;
    head.x += head.vx * h;
    head.z += head.vz * h;
  }
  const far = hyp(head.x, head.z);
  if (far > BELT.most) {
    head.x *= BELT.most / far;
    head.z *= BELT.most / far;
  }
}

function showBodies(acc, P) {
  for (const b of acc.bodies) {
    if (!b.inv) continue;
    const v = b.car;
    v.x = b.x;
    v.z = b.z;
    v.h = wrapPi(b.h);
    const along = b.vx * Math.cos(b.h) + b.vz * Math.sin(b.h);
    if (v === P) {
      P.sv = along;
      P.v = Math.abs(along);
      P.yawRate = b.w;
    } else {
      v.v = Math.max(0, along);
      v.brake = true;
      v.haz = v.type !== 'barrier';
      v.ind = 0;
    }
  }
}

function stopEngine(P, dt) {
  P.stalled = P.haz = true;
  P.ind = 0;
  P.rpm = Math.max(0, P.rpm - ENGINE.slows * dt);
}

export function accidentStep(dt, P) {
  const acc = ACC.now;
  if (!acc || acc.done) return true;
  acc.t += dt;
  if (acc.dark) {
    acc.darkT = (acc.darkT ?? 0) + dt;
    acc.done = acc.darkT >= LENGTH.dark;
    return acc.done;
  }
  trafficStep(dt);
  const before = { vx: acc.own.vx, vz: acc.own.vz };
  const steps = Math.max(1, Math.round(dt / SUBSTEP));
  const h = dt / steps;
  const near = others(acc, P);
  const hold = grip();
  for (let i = 0; i < steps && !acc.dark; i++) {
    for (const hit of acc.strikes) if (hit.share < 1) strikeStep(hit, h);
    for (const b of acc.bodies) if (b.inv) slideStep(b, h, hold);
    meetOthers(acc, near);
  }
  showBodies(acc, P);
  if (acc.change > ENGINE.stops) stopEngine(P, dt);
  if (acc.dark) return false;
  wear(acc, P, dt, before);
  const still = acc.bodies.every((b) => !b.inv || (hyp(b.vx, b.vz) < LIVELY && Math.abs(b.w) < LIVELY));
  const least = LENGTH.tap + (LENGTH.hard - LENGTH.tap) * clamp(acc.change / HARD, 0, 1);
  acc.done = (still && acc.t >= least) || acc.t >= LENGTH.most;
  if (acc.done) {
    P.v = P.sv = P.yawRate = 0;
  }
  return acc.done;
}

export function endAccident() {
  const acc = ACC.now;
  if (!acc) return;
  ACC.now = null;
  const stay = new Set(TR.parked);
  if (TR.bus) stay.add(TR.bus);
  const gone = new Set();
  for (const { v, x, z, h, v0 } of acc.poses) {
    v.wreck = null;
    if (v.isPlayer) {
      v.haz = v.stalled = false;
      continue;
    }
    Object.assign(v, { x, z, h, v: v0 });
    if (stay.has(v)) v.brake = v.haz = false;
    else gone.add(v);
  }
  TR.veh = TR.veh.filter((v) => !gone.has(v));
  TR.ab = TR.ab.filter((v) => !gone.has(v));
  busEmit('accidentOver');
}
busOn('carPlaced', endAccident);
