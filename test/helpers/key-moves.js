import { MAP } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { smooth01, wrapPi } from '../../js/core/util.js';
import { laneHeadingForKeySteering } from '../../js/sim/drive.js';
import { exInit } from '../../js/sim/examiner.js';
import { TYRE, kerbDeflect, kerbResist, kerbState } from '../../js/sim/kerb.js';
import { P, playerReset, playerStep } from '../../js/sim/player.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { realTown } from './real-town.js';

const DT = 1 / 60;
const GRID = 0.25;
const PAUSE_BETWEEN_PRESSES = 0.1;
const SMALLEST_MISS = 0.35;

export const LEARNERS = [0.2, 0.3].flatMap((react) =>
  [0.2, 0.4].flatMap((senseOfTurning) => [0.5, 0.8].map((look) => ({ react, senseOfTurning, look, press: 0.1 }))),
);

function sharpestBend(lane, from, to) {
  let sharpest = 0;
  for (let s = from; s < to - 6; s += 2)
    sharpest = Math.max(sharpest, Math.abs(wrapPi(lane.heading(s + 6) - lane.heading(s))) / 6);
  return sharpest;
}

const spread = (list, count) =>
  list.filter((_, i) => i % Math.max(1, Math.floor(list.length / count)) === 0).slice(0, count);

const ordinaryStreet = (e) =>
  ['zone', 'town', 'main'].includes(e.kind) &&
  e.lane[0] &&
  (e.lanes?.[0]?.length ?? 1) === 1 &&
  !(e.bay || e.bus || e.narrow || e.lot || e.levels || e.vb || e.zebraNear);

function laneLine(lane, from, to, aside = () => 0) {
  const line = [];
  for (let s = from; s <= to; s += GRID) {
    const q = lane.at(s);
    const a = aside(s - from);
    line.push({ x: q.x + q.dz * a, z: q.z - q.dx * a });
  }
  return line;
}

export function openTownForKeys(id) {
  realTown(id, 1);
  SIM.opt.keyAssist = 'off';
  SIM.opt.steer = 'keys';
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  TR.veh.length = 0;
  TR.peds.length = 0;
  exInit('free', P);
}

export function keyMoves() {
  const streets = MAP.edgeList.filter(ordinaryStreet);
  const straight = streets.filter((e) => e.lane[0].len > 110 && sharpestBend(e.lane[0], 4, e.lane[0].len - 4) < 0.0015);
  const moves = [];
  for (const e of spread(straight, 6))
    for (const [aside, turned] of [
      [0.35, 0.02],
      [-0.3, -0.02],
    ])
      moves.push({
        name: 'hold the lane',
        e,
        kmh: e.kind === 'zone' ? 30 : 50,
        aside,
        turned,
        line: laneLine(e.lane[0], 6, Math.min(e.lane[0].len - 4, 140)),
      });
  const bends = streets
    .map((e) => ({ e, bend: e.lane[0].len < 70 ? 0 : sharpestBend(e.lane[0], 8, e.lane[0].len - 8) }))
    .filter(({ bend }) => bend > 0.01 && bend < 0.06);
  for (const { e, bend } of spread(bends, 8))
    moves.push({
      name: 'bend',
      e,
      kmh: Math.min(e.kind === 'zone' ? 30 : 50, Math.sqrt(2.2 / bend) * 3.6),
      line: laneLine(e.lane[0], 4, Math.min(e.lane[0].len - 4, 160)),
    });
  const roomToPass = straight.filter((e) => e.hw >= 2.7 && !e.oneway);
  const roundTheCar = (s) => 1.5 * (smooth01((s - 15) / 18) - smooth01((s - 48) / 18));
  for (const e of spread(roomToPass, 6))
    moves.push({
      name: 'pass a parked car',
      e,
      kmh: 30,
      line: laneLine(e.lane[0], 6, Math.min(e.lane[0].len - 4, 100), roundTheCar),
    });
  return moves;
}

function learnerWithKeys({ react, senseOfTurning, look, press }) {
  const late = Math.round(react / DT);
  let key = 0;
  let held = 0;
  let free = Infinity;
  return (seen, line, v) => {
    const now = Math.max(0, seen.length - 1 - late);
    const then = seen[now];
    const before = seen[Math.max(0, now - 6)];
    const turning = now ? wrapPi(then.h - before.h) / (Math.min(now, 6) * DT) : 0;
    const ahead = 4 + v * look;
    const goal = line[Math.min(line.length - 1, then.at + Math.round(ahead / GRID))];
    const wanted = Math.atan2(goal.z - then.z, goal.x - then.x);
    const miss = wrapPi(wanted - then.h - turning * senseOfTurning) * ahead;
    if (key) {
      held += DT;
      if (held >= press && miss * key < SMALLEST_MISS * 0.35) {
        key = 0;
        free = 0;
      }
    } else {
      free += DT;
      if (free > PAUSE_BETWEEN_PRESSES && Math.abs(miss) > SMALLEST_MISS) {
        key = Math.sign(miss);
        held = 0;
      }
    }
    return key;
  };
}

function nearestIndex(line, from) {
  let best = from;
  let nearest = Infinity;
  for (let i = Math.max(0, from - 8); i < Math.min(line.length, from + 60); i++) {
    const d = Math.hypot(line[i].x - P.x, line[i].z - P.z);
    if (d < nearest) {
      nearest = d;
      best = i;
    }
  }
  return best;
}

function metresAside(line, at) {
  const a = line[at];
  const b = line[Math.min(line.length - 1, at + 1)];
  return ((P.z - a.z) * (b.x - a.x) - (P.x - a.x) * (b.z - a.z)) / (Math.hypot(b.x - a.x, b.z - a.z) || 1);
}

export function driveMove({ name, e, kmh, line, aside = 0, turned = 0 }, learner, sens = 1) {
  const v = kmh / 3.6;
  const h = Math.atan2(line[4].z - line[0].z, line[4].x - line[0].x);
  playerReset(line[0].x - Math.sin(h) * aside, line[0].z + Math.cos(h) * aside, h + turned, v);
  Object.assign(P, { hand: false, gear: 'D', lastEdge: e });
  updatePlayerNav(P);
  const room = name === 'pass a parked car' ? 1 : Math.max(0.35, e.lw / 2 - P.wid / 2);
  const most = ((line.length * GRID) / v) * 1.4;
  const press = learnerWithKeys(learner);
  const seen = [];
  const run = { kerbTouches: 0, outside: 0, seconds: 0 };
  let onKerb = false;
  for (let at = 0; run.seconds < most && at < line.length - 6; run.seconds += DT) {
    at = nearestIndex(line, at);
    const off = Math.abs(metresAside(line, at));
    if (off > room) run.outside += DT;
    if (off > 6) {
      run.outside += most - run.seconds;
      run.seconds = most;
      break;
    }
    const touches = kerbState(P, null).worst.overlap > TYRE.touch;
    if (touches && !onKerb) run.kerbTouches++;
    onKerb = touches;
    seen.push({ x: P.x, z: P.z, h: P.h, at });
    const key = press(seen, line, v);
    const ctl = { right: key > 0, left: key < 0, keySteer: true };
    P.sv = P.v = v;
    const opt = {
      trans: 'auto',
      sens,
      offroad: !!(P.loc && !P.jx && P.loc.dist > P.loc.e.hw + 0.4),
      kerb: kerbResist(P, null),
      kerbDeflect: kerbDeflect(P, null),
      laneHeading: laneHeadingForKeySteering(ctl),
    };
    playerStep(DT, opt, ctl);
    updatePlayerNav(P);
  }
  return run;
}

export function driveAllMoves(sens = 1) {
  const total = { kerbTouches: 0, outside: 0, seconds: 0, moves: 0 };
  for (const move of keyMoves())
    for (const learner of LEARNERS) {
      const run = driveMove(move, learner, sens);
      for (const k of Object.keys(run)) total[k] += run[k];
      total.moves++;
    }
  return {
    moves: total.moves,
    kerbTouchesPerMinute: (60 * total.kerbTouches) / total.seconds,
    shareOutsideTheLane: total.outside / total.seconds,
  };
}
