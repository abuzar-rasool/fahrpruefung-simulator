import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { kmh, ms } from '../../js/core/util.js';
import { EX } from '../../js/sim/examiner.js';
import { CAR, P } from '../../js/sim/player.js';
import { boxGap, endNode, leadsOn } from '../../js/sim/traffic.js';
import { drive } from './scene-driver.js';
import { streetOf } from './scene-town.js';
import { car, cyclist, lampShows } from './scene-traffic.js';

const HALF_CAR = CAR.wid / 2;
const LONGEST = 30;
const GREEN_FOR = 14;
const REACTS = 0.15;
const NOTICED = 1;
const BLAME = /^(row|rowH|lookout|narrow|crash)$/;
const NO_CARE = { givesWay: false, lights: false, stops: false, keepsBack: false };

const wayOf = ({ on, goes, dir = 0 }) => {
  const e = streetOf(on);
  return endNode(e, dir).connMap[e.id].find((c) => c.out === streetOf(goes) && !c.bike && !c.far);
};
const besideCars = (e) => (e.narrow.side < 0 ? 1 : 0);
const itsPath = (place) => {
  const e = streetOf(place.on);
  return place.narrow ? e.lane[1 - besideCars(e)] : wayOf(place).poly;
};

function gapTo(path, body) {
  let least = Infinity;
  for (let s = 0; s <= path.len; s += 0.5) {
    const p = path.at(s);
    least = Math.min(least, boxGap(body, p.x, p.z) - HALF_CAR);
  }
  return least;
}

const lineOf = (D) => D.way.parts.findLast(({ conn }) => conn);
function frontWithRoom(D, path, room) {
  const { from, to } = lineOf(D);
  const behind = CAR.len / 2 + CAR.cRear;
  for (let front = from - 4; front < to; front += 0.5) {
    const p = D.way.points[Math.round((front - behind) * 2)];
    const at = { x: p.x + p.dx * CAR.cRear, z: p.z + p.dz * CAR.cRear, h: Math.atan2(p.dz, p.dx) };
    if (gapTo(path, { ...at, len: CAR.len, wid: CAR.wid }) <= room) return front;
  }
  return Infinity;
}

function metresToCars({ from, back }) {
  const e = streetOf(from);
  const dir = besideCars(e);
  const start = dir === 0 ? e.narrow.s0 - e.trimA : e.len - e.trimB - e.narrow.s1;
  return start - Math.max(1, e.lane[dir].len - back);
}
const staysBesideKerb = (place) => ({
  at: metresToCars(place) - 10,
  by: streetOf(place.from).lw / 2 + 1,
  over: 10,
  side: 0,
});

function stopsAt(D, place, { pastLine, room, beforeCars }) {
  if (beforeCars != null) return metresToCars(place) - beforeCars;
  if (pastLine != null) return lineOf(D).from + pastLine;
  return room != null ? frontWithRoom(D, itsPath(place), room) : Infinity;
}

function frontNow(D) {
  const p = D.way.points[D.steer.k];
  const x = P.x - Math.cos(P.h) * CAR.cRear - p.x;
  const z = P.z - Math.sin(P.h) * CAR.cRear - p.z;
  return D.front + x * p.dx + z * p.dz;
}

const pedalFor = (brake) => Math.min(1, (Math.sqrt(0.09 + (2.8 * brake) / 10.2) - 0.3) / 1.4);
function brakesFrom(brake) {
  let brakes = false;
  return (left, pad) => {
    brakes ||= left < (P.v * P.v) / (2 * brake) + P.v * REACTS;
    if (!brakes) return;
    const needed = left > 0.05 ? (P.v * P.v) / (2 * left) : 9;
    Object.assign(pad, { gas: 0, brake: P.v < 0.15 ? 0.5 : pedalFor(Math.min(needed, 9)) });
  };
}

function otherOne({ narrow, on, dir, goes, kmh: pace, bike }, metres) {
  const way = narrow ? { dir: 1 - besideCars(streetOf(on)) } : { dir, to: goes };
  return (bike ? cyclist : car)({ on, ...way, metres, kmh: pace });
}

export function oneDrive(place, learner, metres) {
  const waitsFarAway = !learner;
  const { kmh: pace, brake, besideKerb } = learner || { kmh: 0, brake: 9 };
  const seen = { at: [], seconds: 0, passed: false };
  const brakes = brakesFrom(brake);
  let other;
  let stop;
  let far = 0;
  const gone = () => {
    if (place.narrow) seen.passed = other.e !== streetOf(place.on) || other.s > other.poly.len - 2;
    else seen.passed = other.lastConn === wayOf(place) && !other.conn && other.s > 12;
    return seen.passed;
  };
  const scene = {
    from: place.from,
    to: place.narrow ? place.from : place.to,
    dir: place.narrow ? besideCars(streetOf(place.from)) : place.fromDir || 0,
    back: place.back,
    v: ms(pace),
    seconds: LONGEST,
    moves: besideKerb ? [staysBesideKerb(place)] : [],
    stopShort: -1000,
    until: gone,
    traffic: (D) => {
      if (place.light) lampShows(wayOf(place), 'g', GREEN_FOR / 2, GREEN_FOR / 2);
      stop = waitsFarAway ? Infinity : stopsAt(D, place, learner);
      other = otherOne(place, metres);
    },
    act: (D, habits, pad) => {
      brakes(stop - frontNow(D), pad);
      const k = Math.floor(far * 2);
      seen.at[k] ??= { v: other.v, acc: other.acc };
      seen.at[k].acc = Math.min(seen.at[k].acc, other.acc);
      far += other.v / 60;
    },
  };
  const { faults, seconds } = drive(scene, { ...NO_CARE, kmh: pace });
  const blamed = faults.filter((code) => BLAME.test(code));
  return { ...seen, seconds, blamed, crash: !!EX.crash, room: gapTo(itsPath(place), P) };
}

const undisturbed = new Map();
function driveAlone(place, metres) {
  const key = [MAP.town, MAP.seed, place.from, place.on, place.goes, metres].join(' ');
  if (!undisturbed.has(key)) undisturbed.set(key, oneDrive(place, null, metres));
  return undisturbed.get(key);
}

export function meeting(place, learner, metres) {
  const free = driveAlone(place, metres);
  const met = oneDrive(place, learner, metres);
  const slower = met.at.map(({ v }, k) => (free.at[k] ? kmh(free.at[k].v - v) : 0));
  const first = slower.findIndex((lost) => lost > NOTICED);
  const after = first < 0 ? [] : met.at.slice(first);
  return {
    ...met,
    lost: Math.max(0, ...slower),
    from: first < 0 ? null : kmh(met.at[Math.max(0, first - 3)].v),
    lowest: Math.min(...after.map(({ v }) => kmh(v))),
    hardest: Math.min(0, ...after.map(({ acc }) => acc)),
    later: met.seconds - free.seconds,
  };
}

const TURNS_LEFT = { back: 45, kmh: 48 };
const QUIET = { back: 45, kmh: 28 };
export const PLACES = {
  light: { ...TURNS_LEFT, from: 'light.west', to: 'light.north', on: 'light.east', goes: 'light.west', light: true },
  priorityRoad: { ...TURNS_LEFT, from: 'yield.west', to: 'yield.north', on: 'yield.east', goes: 'yield.west' },
  rightBeforeLeft: {
    ...QUIET,
    from: 'rightBeforeLeft.west',
    to: 'rightBeforeLeft.north',
    on: 'rightBeforeLeft.east',
    goes: 'rightBeforeLeft.west',
  },
  fromTheSide: { ...TURNS_LEFT, from: 'yield.south', to: 'yield.north', on: 'yield.east', goes: 'yield.west' },
  fromTheRight: {
    ...QUIET,
    from: 'rightBeforeLeft.south',
    to: 'rightBeforeLeft.north',
    on: 'rightBeforeLeft.east',
    goes: 'rightBeforeLeft.west',
  },
  intoOurStreet: { ...TURNS_LEFT, from: 'yield.south', to: 'yield.north', on: 'yield.east', goes: 'yield.south' },
  intoOurQuietStreet: {
    ...QUIET,
    from: 'rightBeforeLeft.south',
    to: 'rightBeforeLeft.north',
    on: 'rightBeforeLeft.east',
    goes: 'rightBeforeLeft.south',
  },
  narrow: { from: 'parkedCars', on: 'parkedCars', back: 160, kmh: 26, narrow: true },
};

const steps = (from, to, by) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, k) => from + k * by);
export function arrivals({ narrow, kmh: pace }, by = 1) {
  if (narrow) return steps(130, 190, 4 * by);
  return pace < 40 ? steps(16, 110, 3 * by) : steps(20, 190, 4 * by);
}

const styles =
  (...list) =>
  (stop) =>
    list.map(([pace, brake]) => ({ kmh: pace, brake, ...stop }));
export const calmly = styles([30, 2], [20, 2], [30, 3.5]);
export const late = styles([40, 5], [30, 4], [30, 6]);
export const drivesOn = (pace) => [{ kmh: pace, brake: 9 }];

const quiet = (e) => !e.narrow && !e.bus && e.zebra == null && e.rail == null && !e.levels && !e.bumps && !e.oneway;
const plain = (c) => !c.bike && !c.far && !c.closed && !c.out.noAI && !c.in.noAI && quiet(c.in) && quiet(c.out);
const metresBefore = (c) => (c.appr || c.lead || c.in.lane[c.inIdx]).len;
const headsOn = (a, b) => {
  const [p, q] = [a, b].map((c) => c.poly.at(0));
  return p.dx * q.dx + p.dz * q.dz < -0.8;
};
function greenTogether(own, its) {
  const shows = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn) === 'g';
  const start = steps(0, 200, 0.1).find((t) => steps(0, GREEN_FOR, GREEN_FOR / 4).every((k) => shows(its, t + k)));
  return start != null && steps(0, GREEN_FOR, 1).every((k) => shows(own, start + k));
}
const MEET = {
  oncoming: (own, its) =>
    own.turn === 'left' &&
    its.turn === 'straight' &&
    headsOn(own, its) &&
    (own.node.type !== 'light' || greenTogether(own, its)),
  intoOurStreet: (own, its) => own.turn === 'straight' && its.turn === 'left' && its.out === own.in,
};

export function placesInTown(type, meets, most) {
  const found = [];
  for (const n of MAP.nodeList.filter((q) => q.type === type && q.conns?.length && !q.paired)) {
    const own = n.conns.filter((c) => plain(c) && metresBefore(c) > 47);
    const others = n.conns.filter((c) => plain(c) && metresBefore(c) > 95 && leadsOn(c.out, c.outIdx));
    const [pair] = own.flatMap((a) =>
      others
        .filter((b) => a.in !== b.in && b.out.lane[b.outIdx].len > 25 && yieldsTo(a, b) && MEET[meets](a, b))
        .map((b) => [a, b]),
    );
    if (!pair) continue;
    const [a, b] = pair;
    found.push({
      ...{ from: a.in.id, fromDir: a.inIdx, to: a.out.id, back: 45, light: type === 'light' },
      ...{ on: b.in.id, dir: b.inIdx, goes: b.out.id, kmh: b.in.limit * 0.95 },
    });
    if (found.length === most) break;
  }
  return found;
}
