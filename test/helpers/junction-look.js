import { CITIES } from '../../js/data/cities.js';
import { closuresOf } from '../../js/core/closures.js';
import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { lookStep } from '../../js/input/look.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX } from '../../js/sim/examiner.js';
import { JUNCTION_LOOK, junctionLookStep, junctionLooks, lookKind, lookSides } from '../../js/sim/junction-look.js';
import { P } from '../../js/sim/player.js';
import { DT } from './district.js';
import { demoFrom } from './topic-drive.js';

export const CITY_IDS = CITIES.map((city) => city.id);
const RUN_UP = 55;
const LONGEST = 70;
const NO_CAMERA = null;
const camera = { on: true, face: true, yaw: 0, pitch: 0, eyeCand: null, snapPending: null };

function hold(code, on) {
  if (on) INPUT.held.add(code);
  else INPUT.held.delete(code);
}

export const INPUTS = {
  keys: {
    show(side, before) {
      const action = side === 'left' ? 'shL' : side === 'right' ? 'shR' : null;
      if (action && side !== before) INPUT.tap = action;
      hold(INPUT.map.shL[0], action === 'shL');
      hold(INPUT.map.shR[0], action === 'shR');
    },
  },
  touch: {
    show(side, before) {
      if (side && side !== before) INPUT.tap = side === 'left' ? 'shL' : 'shR';
      hold('Touch:shL', side === 'left');
      hold('Touch:shR', side === 'right');
    },
  },
  buttons: {
    show(side) {
      hold('Pad:shL', side === 'left');
      hold('Pad:shR', side === 'right');
    },
  },
  stick: {
    show(side) {
      P.padLook = side === 'left' ? 1.2 : side === 'right' ? -1.3 : null;
    },
  },
  camera: {
    camera,
    show(side) {
      camera.yaw = side === 'left' ? 0.9 : side === 'right' ? -1.05 : 0;
    },
  },
};

export function atRest() {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.tap = null;
  INPUT.lookKeys = true;
  camera.yaw = 0;
  Object.assign(P, {
    padLook: null,
    apLook: null,
    lookKey: null,
    lookKeyT: 0,
    lookPrev: null,
    lookHold: 0,
    lookAt: null,
  });
  Object.assign(P, { lookYaw: 0, lookPitch: 0 });
}

export function follow(input, side, before) {
  input.show(side, before);
  P.apLook = null;
  INPUT.lookKeys = !input.camera;
  lookStep(DT, input.camera || NO_CAMERA);
}

export const straightAhead = () => null;

const between = (dice, low, high) => low + dice() * (high - low);

function glances(order, glance, gap) {
  return (t) => {
    const k = Math.floor(t / (glance + gap));
    return t >= 0 && k < order.length && t - k * (glance + gap) < glance ? order[k] : null;
  };
}

const IN_TIME = 2.6;
const HABITS = {
  scans: (dice) => ({ from: between(dice, 9, 24), again: between(dice, 0.8, 2.5), until: -1 }),
  once: (dice) => ({ from: between(dice, 8, 18), again: Infinity, until: -1 }),
  late: (dice) => ({ from: between(dice, 2, 4), again: Infinity, until: -4 }),
};
export const HABIT_NAMES = Object.keys(HABITS);

export function carefulDriver(seed, habit = 'scans', sides = ['left', 'right']) {
  const dice = mulberry32(seed);
  const { from, again, until } = HABITS[habit](dice);
  const order = dice() < 0.5 ? sides : [...sides].reverse();
  const glance = between(dice, 0.25, 0.7);
  const gap = between(dice, 0.1, 0.4);
  const look = glances(order, glance, gap);
  const round = order.length * (glance + gap) + again;
  let t = -1;
  let stood = 0;
  return ({ front, speed }) => {
    if (front > Math.max(from, speed * IN_TIME) || front < until) return null;
    if (speed < 0.3) stood += DT;
    else if (stood > 0) {
      if (stood > 1) t = -1;
      stood = 0;
    }
    t = t < 0 ? 0 : t + DT;
    return look(t % round);
  };
}

export function mindsSigns(style) {
  let key = null;
  let eyes = straightAhead;
  return (at) => {
    const n = P.jx ? P.jx.node : P.apNode;
    const e = P.jx ? P.jx.inEdge : P.e;
    if (!n || !e) return null;
    if (key !== n.id + '<' + e.id) {
      key = n.id + '<' + e.id;
      eyes = signAsksToLook(n, e) ? style() : straightAhead;
    }
    return eyes(at);
  };
}

function signAsksToLook(n, e) {
  if (e.vb || e.lot) return true;
  if (n.type === 'light' || n.type === 'pass') return false;
  return n.type !== 'prio' || !!n.bend || !n.prio.includes(e.id) || n.stop.includes(e.id);
}

const frontToLine = () => (P.jx ? -(P.s + P.len / 2) : P.apNode ? P.apDist : Infinity);

export function lookingDriver(eyes, input) {
  let side = null;
  atRest();
  return () => {
    const before = side;
    side = eyes({ front: frontToLine(), speed: P.v });
    follow(input, side, before);
    driveStep(DT, {}, null);
    junctionLookStep();
  };
}

export function passJunction(
  c,
  { eyes = straightAhead, input = INPUTS.keys, seed = 1, pace = 0.93, roam = false } = {},
) {
  const lane = c.in.lane[c.inIdx];
  SIM.lesson = null;
  SIM.cond.dens = '1';
  setRng(mulberry32(seed));
  const spot = { edgeId: c.in.id, dir: c.inIdx, s: Math.max(4, lane.len - RUN_UP) };
  startSimDrive('free', true, { ...spot, plan: [{ node: c.node.id, out: c.out.id, said: true, said2: true }] });
  demoFrom(spot);
  AP.g.v0f = pace;
  const step = lookingDriver(eyes, input);
  const hints = new Set();
  for (let t = 0; t < LONGEST && !EX.crash && AP.on && !(EX.lastExit && EX.t - EX.lastExit.t > 0.5); t += DT) {
    step();
    if (roam) P.wantOut = null;
    if (/schauen/.test(EX.ruleHint?.text)) hints.add(EX.ruleHint.text);
  }
  const through = EX.lastExit?.node === c.node && EX.lastExit.conn?.out === c.out;
  const pass = junctionLooks().find((p) => p.key === c.node.id + '<' + c.in.id) || null;
  AP.on = false;
  atRest();
  return { through, crash: EX.crash, hints: [...hints], pass };
}

export function passMockTest(eyes, input) {
  startSimDrive('demo');
  const step = lookingDriver(eyes, input);
  const missed = () => junctionLooks().reduce((sum, pass) => sum + pass.missed.length, 0);
  let known = 0;
  let last = -Infinity;
  let hints = 0;
  while (EX.phase === 'drive' && AP.on && !EX.crash && EX.t < 33 * 60) {
    step();
    if (missed() > known && EX.t - last >= JUNCTION_LOOK.hintGap) {
      hints++;
      last = EX.t;
    }
    known = missed();
  }
  AP.on = false;
  atRest();
  return { passes: junctionLooks(), hints, seconds: EX.t };
}

export function junctionSamples(each = 1, seed = 1) {
  closuresOf(MAP);
  const groups = new Map();
  for (const n of MAP.nodeList)
    for (const c of n.conns || []) {
      const lane = c.in.lane?.[c.inIdx];
      if (c.bike || c.closed || c.far || c.appr || !lane || lane.len < 25) continue;
      const kind = lookKind(c) || n.type;
      const sides = Object.keys(lookSides(c)).sort();
      const key = [kind, c.turn, sides.join('+') || 'none'].join(' ');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ key, kind, sides, conn: c });
    }
  const dice = mulberry32(seed);
  return [...groups.values()].flatMap((list) => {
    const rest = [...list];
    return Array.from(
      { length: Math.min(each, rest.length) },
      () => rest.splice(Math.floor(dice() * rest.length), 1)[0],
    );
  });
}
