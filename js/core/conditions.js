import { SIM } from './state.js';

const RANDOM = 'zufall';
export const UI_TIMES = [RANDOM, 'tag', 'abend', 'nacht'];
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

function pick(list, random) {
  if (typeof window === 'undefined' || navigator.webdriver) return list[0][0];
  let r = random ? random() : Math.random();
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

export function conditionFor(key, typical = null, random = null) {
  const set = SIM.opt[key];
  const list = CHOICES[key];
  return list.some(([v]) => v === set) ? set : typical || pick(RANDOM_ONLY[key] || list, random);
}

export function rollConditions(keys = Object.keys(CHOICES), typical = {}, random = null) {
  for (const k of keys) SIM.cond[k] = conditionFor(k, typical[k], random);
  return SIM.cond;
}

const LOW_SUN = { until: 9, from: 18 };
const CLEAR_HOURS = 10;

export function typicalTime(scene) {
  if (!scene) return null;
  const { count, from, to, dusk, dark } = scene;
  if (count >= 4 && (dusk + dark) * 2 > count) return 'abend';
  if (from < 0) return count && !(dusk + dark) ? 'tag' : null;
  if (to - from > CLEAR_HOURS) return null;
  const middle = (from + to) / 2;
  return middle < LOW_SUN.until || middle >= LOW_SUN.from ? 'abend' : 'tag';
}

export function conditionsDefaultOnce(saved) {
  if (saved && saved.condV === 1) return;
  Object.assign(SIM.opt, { time: RANDOM, weather: RANDOM, dens: RANDOM, condV: 1 });
}
