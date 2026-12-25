import { DT } from '../../js/core/state.js';
import { AP } from '../../js/sim/autopilot.js';
import { startCornerTask } from '../../js/sim/basictasks.js';
import { startBox } from '../../js/sim/box-task.js';
import { driveStep } from '../../js/sim/drive.js';
import { EX, exLook, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { startAt, verdict } from './scene-driver.js';
import { streetId, streetOf } from './scene-town.js';
import { demoFrom } from './topic-drive.js';

const LONGEST = 120;
const DRIVE_ON = 3;
const LONGER_THAN_A_LOOK = 6;
const LONGER_THAN_A_MIRROR_COUNTS = 12;
const LOOKS = ['mirror', 'shL', 'shR'];

const cornerSite = () => ({
  node: streetOf('rightBeforeLeft.west').nb.id,
  A: streetId('rightBeforeLeft.west'),
  B: streetId('rightBeforeLeft.east'),
  S: streetId('rightBeforeLeft.south'),
  ai: 0,
});

const TASKS = {
  park: {
    on: 'parking',
    at: 40,
    order: () => (EX.task = { type: 'park', prev: null, moves: 0, lastDir: 0, revT: null, stillT: 0, t: EX.t }),
  },
  turn: {
    on: 'rightBeforeLeft.west',
    at: 180,
    order: () => {
      const site = cornerSite();
      EX.plan = [{ node: site.node, out: site.A, back: true }];
      startCornerTask('turn', site);
    },
  },
  reverse: { on: 'rightBeforeLeft.west', at: 180, order: () => startCornerTask('rev', cornerSite()) },
  bay: { on: 'bay', at: 165, order: () => startBox(streetOf('bay')) },
};

function begin({ on, at, order }, seed) {
  const spot = { edgeId: streetId(on), dir: 0, s: at, v: 0 };
  startAt(spot, {}, seed);
  order();
  return spot;
}

const pose = () => ({
  x: P.x,
  z: P.z,
  h: P.h,
  sv: P.sv,
  gear: P.gear,
  ind: P.ind,
  hand: P.hand,
  looks: LOOKS.filter((look) => EX.look[look] >= EX.t - DT * 1.5),
});

const recorded = new Map();
function carefulFrames(task) {
  if (!recorded.has(task)) recorded.set(task, record(TASKS[task]));
  return recorded.get(task);
}

function record(task) {
  demoFrom(begin(task, 1));
  const frames = [];
  let after = 0;
  while (after < DRIVE_ON && EX.t < LONGEST) {
    driveStep(DT, { keySteer: false }, null);
    frames.push(pose());
    if (!EX.task) after += DT;
  }
  AP.on = false;
  return frames;
}

function show({ x, z, h, sv, gear, ind, hand, looks }) {
  Object.assign(P, { x, z, h, sv, gear, ind, hand, v: Math.abs(sv) });
  looks.forEach(exLook);
  updatePlayerNav(P);
  trafficStep(DT);
  exStep(DT);
}

export function doTask({ task }, change = (frames) => frames) {
  const frames = change(carefulFrames(task));
  begin(TASKS[task], 1);
  frames.forEach(show);
  return { ...verdict(), seconds: EX.t, arrived: !EX.task };
}

const isBack = (f) => f.sv < 0;
export const firstBack = (frames) => frames.findIndex(isBack);
export const lastBack = (frames) => frames.findLastIndex(isBack);

export const without = (what) => (frames) => frames.map((f) => ({ ...f, ...what }));
export const withoutShoulderChecks = (frames) =>
  frames.map((f) => ({ ...f, looks: f.looks.filter((look) => look === 'mirror') }));

export const withoutLookBack = (frames) => {
  const at = lastBack(frames) + 1;
  return [...withoutShoulderChecks(frames.slice(0, at)), ...frames.slice(at)];
};

export const settingOffWithout = (change) => (frames) => {
  const at = lastBack(frames) + 1;
  const stands = Array.from({ length: LONGER_THAN_A_MIRROR_COUNTS / DT }, () => ({ ...frames[at], looks: [] }));
  return [...frames.slice(0, at), ...stands, ...frames.slice(at).map(change)];
};

export const leavingWithoutLook = (frames) => {
  const at = frames.findLastIndex((f) => f.gear === 'N');
  const parked = Array.from({ length: LONGER_THAN_A_LOOK / DT }, () => ({ ...frames[at], looks: [] }));
  return [...frames.slice(0, at), ...parked, ...withoutShoulderChecks(frames.slice(at))];
};

export const backwardsTimes = (times) => (frames) =>
  frames.filter((f, k) => !isBack(f) || k % times === 0).map((f) => (isBack(f) ? { ...f, sv: f.sv * times } : f));

export const beside = (metres) => (frames) => {
  const from = firstBack(frames);
  const to = lastBack(frames);
  return frames.map((f, k) => {
    const d = metres * Math.min(1, Math.max(0, (k - from) / (to - from)));
    return { ...f, x: f.x - Math.sin(f.h) * d, z: f.z + Math.cos(f.h) * d };
  });
};

export const stoppingEarly = (share) => (frames) => {
  const from = firstBack(frames);
  const to = lastBack(frames);
  const at = from + Math.round((to - from) * share);
  const { x, z, h } = frames[at];
  return [...frames.slice(0, at), ...frames.slice(to).map((f) => ({ ...f, x, z, h, sv: 0 }))];
};

export const rocking = (times) => (frames) => {
  const at = lastBack(frames);
  const { x, z, h } = frames[at];
  const metre = Array.from({ length: 60 }, (_, k) => k / 60);
  const rock = (d, sv) => ({ ...frames[at], x: x + Math.cos(h) * d, z: z + Math.sin(h) * d, sv });
  const once = [...metre.map((d) => rock(d, 1)), ...metre.map((d) => rock(1 - d, -1))];
  return [...frames.slice(0, at), ...Array.from({ length: times }, () => once).flat(), ...frames.slice(at)];
};

export const drivingOn =
  (metres, speed = 7) =>
  (frames) => {
    const at = firstBack(frames) - 1;
    const { x, z, h } = frames[at];
    const step = speed * DT;
    const on = Array.from({ length: Math.round(metres / step) }, (_, k) => ({
      ...frames[at],
      x: x + Math.cos(h) * k * step,
      z: z + Math.sin(h) * k * step,
      gear: 'D',
      ind: 0,
      sv: speed,
    }));
    return [...frames.slice(0, at), ...on];
  };
