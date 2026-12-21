import { SIM } from './state.js';

export const RANDOM = 'zufall';
export const UI_TIMES = [RANDOM, 'tag', 'abend'];
export const UI_WEATHER = [RANDOM, 'klar', 'bewoelkt'];
const CHOICES = {
  time: [
    ['tag', 0.5],
    ['abend', 0.2],
    ['daemmerung', 0.12],
    ['nacht', 0.18],
  ],
  weather: [
    ['klar', 0.5],
    ['bewoelkt', 0.25],
    ['regen', 0.17],
    ['nebel', 0.08],
  ],
  dens: [
    ['0.6', 0.25],
    ['1', 0.5],
    ['1.5', 0.25],
  ],
};

function pick(list) {
  if (typeof window === 'undefined' || navigator.webdriver) return list[0][0];
  let r = Math.random();
  for (const [v, w] of list) if ((r -= w) < 0) return v;
  return list[0][0];
}

const RANDOM_ONLY = {
  time: [
    ['tag', 0.75],
    ['abend', 0.25],
  ],
  weather: [
    ['klar', 0.72],
    ['bewoelkt', 0.28],
  ],
  dens: [
    ['1', 0.65],
    ['1.5', 0.35],
  ],
};

export function clampMoodOpt(opt) {
  if (!UI_TIMES.includes(opt.time)) opt.time = RANDOM;
  if (!UI_WEATHER.includes(opt.weather)) opt.weather = RANDOM;
  return opt;
}

export function conditionFor(key) {
  const set = SIM.opt[key];
  const list = CHOICES[key];
  return list.some(([v]) => v === set) ? set : pick(RANDOM_ONLY[key] || list);
}

export function rollConditions(keys = Object.keys(CHOICES)) {
  for (const k of keys) SIM.cond[k] = conditionFor(k);
  return SIM.cond;
}

export function conditionsDefaultOnce(saved) {
  if (saved && saved.condV === 1) return;
  Object.assign(SIM.opt, { time: RANDOM, weather: RANDOM, dens: RANDOM, condV: 1 });
}
