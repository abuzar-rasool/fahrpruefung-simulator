import test from 'node:test';
import assert from 'node:assert/strict';

let now = 0;
export const clock = {
  get now() {
    return now;
  },
};
export const events = [];
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true, writable: true });
globalThis.window = { dispatchEvent: (e) => events.push(e.detail) };

const { HT, htTick, htCalibrate, htFilters } = await import('../../js/input/headtrack.js');
const { lookStep } = await import('../../js/input/look.js');
const { inputLoadMap } = await import('../../js/input/controls.js');
const { P } = await import('../../js/sim/player.js');
const { SIM } = await import('../../js/core/state.js');
export { HT, P, SIM, htTick, htCalibrate };

inputLoadMap(null);
Object.assign(SIM.opt, { htGain: 4, htCal: null });
Object.assign(P, { lookYaw: 0, lookPitch: 0, lookT: {}, lookPrev: null, lookHold: 0, padLook: null });
let seed = 3;
export const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
export const head = { yaw: 0, pitch: 0, noise: 0.012, loseL: 9, loseR: -9, eyeH: 0, eyeV: 0, blink: 0, jaw: 0 };
export function detect() {
  if (head.yaw > head.loseL || head.yaw < head.loseR) return { faceLandmarks: [] };
  const n = () => (rnd() - 0.5) * 2 * head.noise;
  const y = head.yaw + n();
  const p = head.pitch + n();
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cp = Math.cos(p);
  const sp = Math.sin(p);
  const rot = ([x, yy, z]) => {
    const y1 = yy * cp + z * sp;
    const z1 = -yy * sp + z * cp;
    return [x * cy + z1 * sy, y1, -x * sy + z1 * cy];
  };
  const lm = [];
  for (let i = 0; i < 478; i++) lm.push({ x: 0.5, y: 0.5, z: 0 });
  lm[234] = { x: 0.38, y: 0.5 };
  lm[454] = { x: 0.62, y: 0.5 };
  lm[10] = { x: 0.5, y: 0.3 };
  lm[152] = { x: 0.5, y: 0.72 };
  const en = () => (rnd() - 0.5) * 0.1;
  const h = head.eyeH + en();
  const v = head.eyeV + en();
  const cat = {
    eyeLookOutLeft: Math.max(0, h),
    eyeLookInRight: Math.max(0, h),
    eyeLookInLeft: Math.max(0, -h),
    eyeLookOutRight: Math.max(0, -h),
    eyeLookUpLeft: Math.max(0, v),
    eyeLookUpRight: Math.max(0, v),
    eyeLookDownLeft: Math.max(0, -v),
    eyeLookDownRight: Math.max(0, -v),
    eyeBlinkLeft: head.blink,
    eyeBlinkRight: head.blink,
    jawOpen: head.jaw,
  };
  return {
    faceLandmarks: [lm],
    facialTransformationMatrixes: [
      { data: [...rot([1, 0, 0]), 0, ...rot([0, 1, 0]), 0, ...rot([0, 0, 1]), 0, 0, 0, -60, 1] },
    ],
    faceBlendshapes: [{ categories: Object.entries(cat).map(([categoryName, score]) => ({ categoryName, score })) }],
  };
}
HT.on = true;
HT.video = { readyState: 4 };
HT.fl = { detectForVideo: detect };
HT.f = htFilters();
export const check = (name, ok, info) =>
  test(name, () => assert.ok(ok, typeof info === 'string' ? info : JSON.stringify(info)));
export const looks = [];
export function run(sec, fn) {
  const t0 = now;
  let maxY = -9;
  let minY = 9;
  while (now < t0 + sec * 1000) {
    now += 16.7;
    if (fn) fn((now - t0) / 1000);
    htTick();
    const out = lookStep(1 / 60, HT);
    for (const k of out) looks.push({ k, t: now });
    maxY = Math.max(maxY, P.lookYaw);
    minY = Math.min(minY, P.lookYaw);
  }
  return { maxY, minY };
}
export const ease = (a, b, T) => (t) => a + (b - a) * Math.min(1, 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / T)));
export const D = Math.PI / 180;
export function reset() {
  head.yaw = 0;
  head.pitch = 0;
  head.noise = 0.012;
  head.loseL = 9;
  head.loseR = -9;
  head.eyeH = 0;
  head.eyeV = 0;
  head.blink = 0;
  head.jaw = 0;
  run(2.5);
  htCalibrate();
  HT.armed = true;
  HT.snap = null;
  run(0.5);
  events.length = 0;
  looks.length = 0;
}
export const sh = () => events.filter((e) => e.kind === 'shoulder');
HT.auto = false;
export const mir = () => events.filter((e) => e.kind === 'mirror');
