import { DT, SIM } from '../core/state.js';
import { clamp, wrapPi } from '../core/util.js';
import { CAR } from '../sim/player.js';

export const frameLead = () => Math.max(0, Math.min(DT, SIM.acc));

export function leadPose(car, lead) {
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
const consecutive = (last, clock) => Math.abs(clock - last - DT) < 1e-6;
const remaining = (lead) => 1 - clamp(lead / DT, 0, 1);

export function trafficPose(v, clock, lead) {
  const speed = v.sv ?? v.v;
  if (v.parked || v.type === 'ped' || !speed) return v;
  let sample = TRAFFIC.get(v);
  if (!sample) {
    sample = { clock: -Infinity, shown: {} };
    TRAFFIC.set(v, sample);
  }
  if (sample.clock !== clock || sample.x !== v.x || sample.z !== v.z || sample.h !== v.h || sample.speed !== speed) {
    const near = (sample.x - v.x) ** 2 + (sample.z - v.z) ** 2 <= (Math.abs(speed) * DT + 0.25) ** 2;
    const turn = consecutive(sample.clock, clock) && near && sample.speed * speed > 0 ? wrapPi(v.h - sample.h) : 0;
    sample.turn = Math.abs(turn) < 0.5 ? turn : 0;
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
    const smooth =
      look?.driver === driver && consecutive(look.clock, clock) && (x - look.x) ** 2 + (z - look.z) ** 2 < 4;
    look = {
      driver,
      clock,
      x,
      z,
      yaw: lookYaw,
      pitch: lookPitch,
      turn: smooth ? lookYaw - look.yaw : 0,
      tilt: smooth ? lookPitch - look.pitch : 0,
    };
  }
  const left = remaining(lead);
  return { lookYaw: lookYaw - look.turn * left, lookPitch: lookPitch - look.tilt * left };
}
