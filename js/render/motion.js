import { DT, SIM } from '../core/state.js';
import { clamp, wrapPi } from '../core/util.js';
import { CAR, P } from '../sim/player.js';
import { followsLane, laneHeading, slant } from './lane-heading.js';
import { nearOutline } from './near-outline.js';

export const frameLead = () => Math.max(0, Math.min(DT, SIM.acc));

export const wreckPose = (b, lead) => ({ x: b.x + b.vx * lead, z: b.z + b.vz * lead, h: b.h + b.w * lead });

export function leadPose(car, lead) {
  if (car.wreck) return wreckPose(car.wreck, lead);
  const speed = car.sv ?? car.v;
  const turn = (car.yawRate || 0) * lead;
  const middle = car.h + turn / 2;
  const h = car.h + turn;
  return {
    x: car.x + Math.cos(middle) * speed * lead + (Math.cos(h) - Math.cos(car.h)) * CAR.cRear,
    z: car.z + Math.sin(middle) * speed * lead + (Math.sin(h) - Math.sin(car.h)) * CAR.cRear,
    h,
  };
}

const TRAFFIC = new WeakMap();
function elapsedSteps(last, clock) {
  const elapsed = clock - last;
  const steps = Math.round(elapsed / DT);
  return steps >= 1 && steps <= 4 && Math.abs(elapsed - steps * DT) < 1e-6 ? steps : 0;
}
const remaining = (lead) => 1 - clamp(lead / DT, 0, 1);

const SETTLE = 1.5;
const JUMP = 8;
const LANES = new WeakMap();
const settled = (from, to, distance) => to + (from - to) * Math.exp(-distance / SETTLE);
function lanePose(v, clock, lead) {
  let sample = LANES.get(v);
  if (!sample) {
    sample = { x: v.x, z: v.z, h: v.h, slant: slant(v), shown: {} };
    sample.leaning = sample.slant;
    LANES.set(v, sample);
  }
  const moved = Math.hypot(v.x - sample.x, v.z - sample.z);
  const shown = sample.shown;
  if (sample.clock === clock && sample.lead === lead && !moved && sample.h === v.h) {
    shown.h = nearOutline(v, sample.free, P);
    return shown;
  }
  const before = sample.slant;
  sample.slant = slant(v);
  sample.leaning = moved > JUMP ? sample.slant : settled(sample.leaning, before, moved);
  sample.x = v.x;
  sample.z = v.z;
  sample.h = v.h;
  sample.clock = clock;
  sample.lead = lead;
  const ahead = v.v * clamp(lead, 0, DT);
  shown.x = v.x + Math.cos(v.h) * ahead;
  shown.z = v.z + Math.sin(v.h) * ahead;
  sample.free = laneHeading(v, ahead) + settled(sample.leaning, sample.slant, ahead);
  shown.h = nearOutline(v, sample.free, P);
  return shown;
}

export function trafficPose(v, clock, lead) {
  if (v.wreck) return wreckPose(v.wreck, lead);
  if (v.type === 'ped') return v;
  if (followsLane(v)) return lanePose(v, clock, lead);
  const speed = v.sv ?? v.v;
  if (v.parked) return v;
  if (!speed) {
    TRAFFIC.delete(v);
    return v;
  }
  let sample = TRAFFIC.get(v);
  if (!sample) {
    sample = { clock: -Infinity, shown: {} };
    TRAFFIC.set(v, sample);
  }
  if (sample.clock !== clock || sample.x !== v.x || sample.z !== v.z || sample.h !== v.h || sample.speed !== speed) {
    const steps = elapsedSteps(sample.clock, clock);
    const near = (sample.x - v.x) ** 2 + (sample.z - v.z) ** 2 <= (Math.abs(speed) * DT * steps + 0.25) ** 2;
    const turn = steps && near && sample.speed * speed > 0 ? wrapPi(v.h - sample.h) : 0;
    sample.turn = steps && Math.abs(turn) < 0.5 ? turn / steps : 0;
    sample.clock = clock;
    sample.x = v.x;
    sample.z = v.z;
    sample.h = v.h;
    sample.speed = speed;
  } else if (sample.lead === lead) return sample.shown;
  sample.lead = lead;
  const shown = sample.shown;
  const ahead = speed * clamp(lead, 0, DT);
  shown.x = v.x + Math.cos(v.h) * ahead;
  shown.z = v.z + Math.sin(v.h) * ahead;
  shown.h = v.h - sample.turn * remaining(lead);
  return shown;
}

let look = null;
export function shownLook(driver, clock, lead) {
  const { x, z, lookYaw, lookPitch } = driver;
  if (
    look?.driver !== driver ||
    look.clock !== clock ||
    look.x !== x ||
    look.z !== z ||
    look.yaw !== lookYaw ||
    look.pitch !== lookPitch
  ) {
    const steps = look?.driver === driver ? elapsedSteps(look.clock, clock) : 0;
    const reach = Math.max(2, Math.abs(driver.sv ?? driver.v ?? 0) * DT * steps + 0.25);
    const smooth = steps && (x - look.x) ** 2 + (z - look.z) ** 2 < reach ** 2;
    look = {
      driver,
      clock,
      x,
      z,
      yaw: lookYaw,
      pitch: lookPitch,
      turn: smooth ? (lookYaw - look.yaw) / steps : 0,
      tilt: smooth ? (lookPitch - look.pitch) / steps : 0,
    };
  }
  const left = remaining(lead);
  return { lookYaw: lookYaw - look.turn * left, lookPitch: lookPitch - look.tilt * left };
}
