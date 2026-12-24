import { DT } from '../core/state.js';
import { clamp, wrapPi } from '../core/util.js';
import { COMPACT, HEAVY, bodyStep, newBody } from '../sim/suspension.js';

const HEAD = 0.4;
const CALM = 0.25;
const NEAR = 45 * 45;
const LIMIT = { forward: 10, sideways: 6 };
const STILL = { pitch: 0, roll: 0, heave: 0 };
const MOVES = new Set(['car', 'truck', 'bus']);

const ahead = (body, lead, share, out) => {
  out.pitch = (body.pitch + body.pitchRate * lead) * share;
  out.roll = (body.roll + body.rollRate * lead) * share;
  out.heave = (body.heave + body.heaveRate * lead) * share;
  return out;
};

const own = { ...STILL };
export const ownLean = (body, lead, calm) => ahead(body, lead, calm ? CALM : 1, own);

export function headTurn({ pitch, roll }, yaw, calm) {
  const back = calm ? 1 : 1 - HEAD;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: back * (roll * s - pitch * c), z: -back * (roll * c + pitch * s) };
}

const BODIES = new WeakMap();
export function trafficLean(v, clock, lead, dist2) {
  if (dist2 > NEAR || v.parked || !MOVES.has(v.type)) return STILL;
  let seen = BODIES.get(v);
  if (!seen) {
    seen = { clock: -Infinity, v: v.v, h: v.h, body: newBody(), shown: { ...STILL } };
    BODIES.set(v, seen);
  }
  const steps = Math.round((clock - seen.clock) / DT);
  if (steps) {
    if (steps > 0 && steps <= 6) {
      const time = steps * DT;
      const forward = clamp((v.v - seen.v) / time, -LIMIT.forward, LIMIT.forward);
      const sideways = clamp((v.v * wrapPi(v.h - seen.h)) / time, -LIMIT.sideways, LIMIT.sideways);
      const car = v.type === 'car' ? COMPACT : HEAVY;
      for (let i = 0; i < steps; i++) bodyStep(seen.body, DT, forward, sideways, car);
    } else seen.body = newBody();
    seen.clock = clock;
    seen.v = v.v;
    seen.h = v.h;
  }
  return ahead(seen.body, lead, 1, seen.shown);
}
