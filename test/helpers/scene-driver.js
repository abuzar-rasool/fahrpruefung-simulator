import { CW } from '../../js/core/carriageway.js';
import { limitNow, sigState } from '../../js/core/map.js';
import { ringPart, signalSide } from '../../js/core/roundabouts.js';
import { DT, SIM } from '../../js/core/state.js';
import { clamp, ms, mulberry32, setRng } from '../../js/core/util.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exLook } from '../../js/sim/examiner.js';
import { CAR, P, playerAction, playerReset } from '../../js/sim/player.js';
import { TR, mustWait, railClosed, updatePlayerNav } from '../../js/sim/traffic.js';
import { tramStopRule } from '../../js/sim/trams.js';
import { EASE, WHEEL_DEG, pedals, steering, stopping } from './learner.js';
import { streetOf } from './scene-town.js';

const STEP = 0.5;
const FRONT = CAR.len / 2 + CAR.cRear;
const NEVER = 1e9;
const TURNING = 5;
const BITE = 0.45;
const GEAR_UP = [0, 5, 9, 14, 19, 25, Infinity];

export const CAREFUL = {
  pace: 0.92,
  approach: 20,
  turnsFaster: 0,
  follow: 2,
  lineGap: 1,
  sortsIn: true,
  takesExit: 'inTime',
  signal: true,
  signalsAhead: 30,
  mirror: true,
  shoulder: true,
  stops: true,
  lights: true,
  givesWay: true,
  keepsBack: true,
  shifts: true,
};

const ways = (e, idx) => (idx === 0 ? e.nb : e.na).connMap?.[e.id] || [];

function connections(from, to, dir) {
  if (from === to) return [];
  const goal = streetOf(to);
  const open = [{ e: streetOf(from), idx: dir, path: [] }];
  const seen = new Set();
  while (open.length) {
    const { e, idx, path } = open.shift();
    for (const c of ways(e, idx)) {
      if (c.bike || c.far || seen.has(c)) continue;
      seen.add(c);
      const next = [...path, c];
      if (c.out === goal) return next;
      open.push({ e: c.out, idx: c.outIdx, path: next });
    }
  }
  throw new Error('No way from ' + from + ' to ' + to);
}

function linesOf({ from, to = from, dir = 0, back, at = 20 }) {
  const lines = [];
  const conns = connections(from, to, dir);
  let e = streetOf(from);
  let idx = dir;
  conns.forEach((c, k) => {
    lines.push({ e: c.in, poly: c.in.lane[c.inIdx], conn: null, into: c.appr || c.lead });
    lines.push({ e: null, poly: c.poly, conn: c });
    if (k === conns.length - 1) [e, idx] = [c.out, c.outIdx];
  });
  lines.push({ e, poly: e.lane[idx], conn: null });
  const first = lines[0].poly;
  return { conns, lines, idx: dir, skip: back == null ? at : Math.max(1, first.len - back) };
}

const smooth = (t) => t * t * (3 - 2 * t);
const shiftAt = (moves, s) => moves.reduce((sum, m) => sum + m.by * smooth(clamp((s - m.at) / m.over, 0, 1)), 0);

const beside = (p, d) => ({ x: p.x - p.dz * d, z: p.z + p.dx * d, dx: p.dx, dz: p.dz });
const shifted = (points, moves) => points.map((p, k) => beside(p, shiftAt(moves, k * STEP)));

function laneToTurnFrom({ poly, into }, from, to, late) {
  if (!into) return null;
  const end = into.at(into.len);
  if (late) return { by: poly.project(end.x, end.z).d, over: 14, at: to - 18 };
  return { by: poly.project(end.x, end.z).d, over: 40, at: Math.max(from + 25, to - 100) };
}

function drivenWay(scene, sortsIn) {
  const { conns, lines, idx, skip } = linesOf(scene);
  const points = [];
  const parts = [];
  const laneChanges = [];
  let astray = 0;
  lines.forEach((line, k) => {
    const { e, poly, conn } = line;
    const from = points.length * STEP;
    const start = k ? 0 : skip;
    const planned = laneToTurnFrom(line, from, from + poly.len - start, sortsIn === 'late');
    const change = sortsIn && planned;
    if (change) laneChanges.push(change);
    const back = astray ? [{ by: -astray, at: from, over: poly.len }] : [];
    for (let s = start; s < poly.len; s += STEP)
      points.push(beside(poly.at(s), change ? shiftAt([change], from + s - start) : astray + shiftAt(back, from + s)));
    astray = planned && !sortsIn ? -planned.by : 0;
    parts.push({ e, conn, from, to: points.length * STEP });
  });
  return { points, parts, conns, idx, laneChanges };
}

const TO_EXIT = {
  inTime: { lane: { from: -180, over: 90 }, ramp: { from: -5, over: 25 } },
  late: { lane: null, ramp: { from: 10, over: 60 } },
};

function sideOfRamp(ramp) {
  const points = [];
  for (let s = 0; s < ramp.len; s += STEP) points.push(CW.local(ramp.at(s).x, ramp.at(s).z));
  return (s) => points.find((p) => p.s >= s)?.d ?? points.at(-1).d;
}

function exitWay({ autobahn, metres = 1500, exits }, habit) {
  const { lane, ramp } = TO_EXIT[habit];
  const [middle, side, end] = [CW.laneE[0], sideOfRamp(streetOf(exits).lane[0]), CW.decel[1]];
  const share = (part, s) => (part ? smooth(clamp((s - end - part.from) / part.over, 0, 1)) : 0);
  const at = (s) => {
    const d = middle + (CW.dAux - middle) * share(lane, s);
    return CW.world(s, d + (side(s) - d) * share(ramp, s));
  };
  const points = [];
  for (let s = autobahn; s < autobahn + metres; s += STEP) {
    const [p, q] = [at(s), at(s + STEP)];
    const far = Math.hypot(q.x - p.x, q.z - p.z);
    points.push({ ...p, dx: (q.x - p.x) / far, dz: (q.z - p.z) / far });
  }
  const { from, over } = lane || ramp;
  return { points, parts: [], conns: [], idx: 0, laneChanges: [{ by: CW.lw, at: end + from - autobahn, over }] };
}

function autobahnWay({ autobahn, metres = 1500, lane = 0 }) {
  const points = [];
  const d = lane === 'aux' ? CW.dAux : CW.laneE[lane];
  for (let s = autobahn; s < autobahn + metres; s += STEP) {
    const h = CW.worldHeading(s, 0);
    points.push({ ...CW.world(s, d), dx: Math.cos(h), dz: Math.sin(h) });
  }
  return { points, parts: [], conns: [], idx: 0, laneChanges: [] };
}

function manoeuvres(way, moves) {
  const turns = way.parts
    .filter(({ conn }) => conn && signalSide(conn))
    .map(({ conn, from, to }) => ({ side: signalSide(conn), from, to: to - 1, ring: !!ringPart(conn) }));
  const changes = [...way.laneChanges, ...moves]
    .filter((m) => m.side !== 0)
    .map((m) => ({ side: m.side || Math.sign(m.by), from: m.at, to: m.at + m.over * 0.8 }));
  return [...turns, ...changes].sort((a, b) => a.from - b.from);
}

const slowTo = (speed, room) => Math.sqrt(speed ** 2 + 2 * EASE * Math.max(0, room));
const ghost = () => ({ isGhost: true, v: P.v, stopped: true, stopT: 0, waitT: P.waitT, id: 0 });

function limitTarget(D, habits) {
  const own = typeof habits.kmh === 'function' ? habits.kmh(D) : habits.kmh;
  if (own != null) return ms(own);
  if (!D.way.parts.length) return Math.min(ms(110), ms(CW.limitAt(D.s))) * habits.pace;
  return D.way.parts.reduce((least, { e, from, to }) => {
    if (!e || to < D.rear) return least;
    return Math.min(least, slowTo(ms(limitNow(e, SIM.env)) * habits.pace, from - D.front));
  }, Infinity);
}

const mustSlow = ({ node, in: e }) =>
  node.type === 'rvl' || (node.type === 'prio' && !node.prio.includes(e.id)) || node.gp === e.id;
const lampOf = ({ node, in: e, sigTurn, turn }) =>
  node.type === 'light' ? sigState(node, e.id, TR.time, sigTurn || turn) : 'g';
const mayNotPass = (conn, room) => /^r/.test(lampOf(conn)) || (lampOf(conn) === 'y' && P.v ** 2 / 6 < room);

function standsFirst(D, conn) {
  if (P.v < 0.03 && D.lineIn < 2.6) D.stoodAt.add(conn);
  return !D.stoodAt.has(conn);
}

function junctionTarget(D, habits, { conn, from, to }) {
  if (D.rear > to || conn.node.type === 'pass') return Infinity;
  const room = from - D.front;
  D.lineIn = room;
  let target = Infinity;
  if (signalSide(conn) || conn.turn !== 'straight')
    target = slowTo(Math.min(conn.vmax, TURNING) + habits.turnsFaster, room);
  if (mustSlow(conn) && room > -5) target = Math.min(target, slowTo(ms(habits.approach), room));
  if (room < habits.lineGap - 1) return target;
  const { node } = conn;
  const plate = node.gp === conn.in.id && conn.turn === 'right';
  if (node.stop.includes(conn.in.id) && habits.stops && standsFirst(D, conn))
    return Math.min(target, stopping(room - habits.lineGap));
  if (habits.lights && mayNotPass(conn, room) && !(plate && !(habits.stops && standsFirst(D, conn))))
    return Math.min(target, stopping(room - habits.lineGap));
  if (habits.givesWay && room < 30 && lampOf(conn) === 'g' && mustWait(ghost(), node, conn, room, DT))
    return Math.min(target, stopping(room - habits.lineGap));
  return target;
}

function zebraTarget(D, habits) {
  const e = P.e;
  if (!habits.givesWay || !e || P.jx || e.zebra == null || !TR.peds.some((p) => p.zebra && p.state !== 'leave'))
    return Infinity;
  const room = (P.dir ? P.es - e.zebra : e.zebra - P.es) - CAR.len / 2 - 4;
  return room > -1 ? stopping(room) : Infinity;
}

function railTarget(D, habits) {
  if (!habits.lights || P.e?.rail == null || railClosed() < 0) return Infinity;
  const room = (P.dir ? P.es - P.e.rail : P.e.rail - P.es) - CAR.len / 2 - 5;
  return room > -1 ? stopping(room) : Infinity;
}

function busTarget(D, habits) {
  const b = TR.bus;
  if (!habits.givesWay || !b || P.jx || b.e !== P.e) return Infinity;
  if (b.st === 'stop') {
    const room = (P.dir ? P.es - b.e.bus.s : b.e.bus.s - P.es) - (b.len + P.len) / 2;
    return room > -b.len - P.len ? slowTo(ms(b.haz ? 6 : 30), room - 2) : Infinity;
  }
  if (b.idx !== P.dir) return Infinity;
  const gap = (P.dir ? P.e.len - P.e.trimB - P.es : P.es - P.e.trimA) - b.s + (b.len + P.len) / 2;
  if (gap > b.len + P.len) return Infinity;
  return b.st !== 'away' && gap < -2 ? stopping(-gap - 4) : Infinity;
}

function tramTarget(D, habits) {
  const rule = habits.givesWay && tramStopRule(P);
  return rule ? Math.min(rule.v0, stopping(rule.gap)) : Infinity;
}

function followTarget(habits) {
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  let target = Infinity;
  for (const w of habits.keepsBack ? [...TR.veh, ...TR.ab] : []) {
    const ahead = (w.x - P.x) * c + (w.z - P.z) * s;
    const aside = (w.z - P.z) * c - (w.x - P.x) * s;
    const gap = ahead - (w.len + P.len) / 2;
    if (gap < -1 || gap > 90 || Math.abs(aside) > (w.pull ? 3.5 : 1.7) || Math.cos(w.h - P.h) < 0.5) continue;
    target = Math.min(target, Math.max(0, w.v + (gap - 1 - habits.follow - P.v * habits.follow) * 0.4));
  }
  return target;
}

function peopleTarget(habits) {
  if (!habits.givesWay) return Infinity;
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  const near = TR.peds
    .filter((p) => p.onRoad)
    .map((p) => ({ ahead: (p.x - P.x) * c + (p.z - P.z) * s, aside: (p.z - P.z) * c - (p.x - P.x) * s }))
    .filter(({ ahead, aside }) => ahead > 0 && ahead < 45 && Math.abs(aside) < 7);
  return Math.min(Infinity, ...near.map(({ ahead }) => stopping(ahead - CAR.len / 2 - 5)));
}

function doorTarget(habits) {
  const c = EX.doorEv?.c;
  if (!c || !habits.givesWay) return Infinity;
  const gap = (c.x - P.x) * Math.cos(P.h) + (c.z - P.z) * Math.sin(P.h) - CAR.len - 2;
  return gap > -2 ? stopping(gap) : Infinity;
}

function standTarget(D, { stands }) {
  if (!stands || D.stood >= stands.seconds) return Infinity;
  if (P.v < 0.03 && D.front > stands.at - 1) D.stood += DT;
  return stopping(stands.at - D.front);
}

const LOOKS_FIRST = { shoulder: 1, go: 2 };
const afterBrake = () => EX.pullOut?.from === 'brake';
function setOffTarget(D) {
  D.outT = afterBrake() ? D.outT + DT : 0;
  return afterBrake() && D.outT < LOOKS_FIRST.go ? 0 : Infinity;
}

function speedTarget(D, habits) {
  const junctions = D.way.parts.filter(({ conn }) => conn).map((part) => junctionTarget(D, habits, part));
  const others = [zebraTarget, railTarget, busTarget, tramTarget].map((target) => target(D, habits));
  const near = [followTarget, peopleTarget, doorTarget].map((target) => target(habits));
  const stands = [standTarget(D, habits), setOffTarget(D)];
  return Math.min(limitTarget(D, habits), ...junctions, ...others, ...near, ...stands);
}

function signalling(D, habits) {
  if (afterBrake()) {
    P.ind = habits.signal ? -1 : 0;
    if (habits.mirror) exLook('mirror');
    if (habits.shoulder && D.outT > LOOKS_FIRST.shoulder) exLook('shL');
    return;
  }
  const lead = Math.max(habits.signalsAhead, P.v * 3.5);
  const next = D.manoeuvres.find((m) => D.front < (m.ring ? m.to - 2 : m.to + 2));
  const before = next?.ring ? 12 : lead;
  const on = next && D.front > next.from - before;
  P.ind = on && habits.signal ? next.side * (habits.signal === 'other' ? -1 : 1) : 0;
  if (!on || D.front > next.from + 0.5) return;
  if (habits.mirror) exLook('mirror');
  if (habits.shoulder && D.front > next.from - Math.max(8, P.v * 1.2)) exLook(next.side < 0 ? 'shL' : 'shR');
}

function changeGear(D, habits, pad) {
  if (!P.manual) return;
  const want = habits.gear || GEAR_UP.findIndex((top) => P.v < top);
  const wrong = habits.shifts && P.mg !== want;
  const setsOff = P.v < 1.5 && pad.gas > 0;
  pad.clutch = wrong ? 1 : setsOff ? BITE : +(P.v < 1.5);
  if (wrong && P.clutch > 0.75) playerAction(P.mg < want ? 'gearUp' : 'gearDn');
}

export function startAt(spot, scene, seed) {
  Object.assign(SIM, { mode: 'free', lesson: { id: 'scene' }, env: scene.env || null, help: false });
  Object.assign(SIM.cond, { time: 'tag', weather: 'klar', dens: '0' });
  Object.assign(SIM.opt, { steerSens: 1, wheelDeg: WHEEL_DEG, speedAssist: false, trans: scene.gears || 'auto' });
  setRng(mulberry32(seed));
  startSimDrive('free', true, spot);
  quietRoads();
}

function quietRoads() {
  Object.assign(TR, {
    veh: [],
    ab: [],
    peds: [],
    events: [],
    pedT: NEVER,
    spawnT: NEVER,
    abGapE: NEVER,
    abGapW: NEVER,
  });
  Object.assign(EX, { puT: NEVER, sirT: NEVER, hazardCoolT: NEVER, scene: true });
}

const reversed = (points) => points.toReversed().map((p) => ({ x: p.x, z: p.z, dx: -p.dx, dz: -p.dz }));

function setOff(scene, habits, seed) {
  const first = scene.from && streetOf(scene.from);
  const spot = { edgeId: first?.id, dir: scene.dir || 0, s: 20, parked: !!scene.parked };
  startAt(first ? spot : { at: scene.autobahn, v: 30 }, scene, seed);
  scene.place?.();
  const onAutobahn = scene.exits ? exitWay : autobahnWay;
  const way = first ? drivenWay(scene, habits.sortsIn) : onAutobahn(scene, habits.takesExit);
  const moves = scene.moves || [];
  const points = shifted(habits.reversed ? reversed(way.points) : way.points, moves);
  const [{ x, z, dx, dz }] = points;
  const v = scene.v ?? ms(first ? limitNow(first, null) : 110) * CAREFUL.pace;
  playerReset(x + dx * CAR.cRear, z + dz * CAR.cRear, Math.atan2(dz, dx), v);
  Object.assign(P, { hand: false, lights: false, wiper: false });
  P.lastEdge = first || P.lastEdge;
  EX.plan = way.conns.map((c) => ({ node: c.node.id, out: c.out.id, said: true, said2: true, calledAt: -60 }));
  updatePlayerNav(P);
  P.navEv.length = 0;
  return { way: { ...way, points }, moves };
}

export const verdict = () => ({
  faults: [...new Set(EX.faults.filter((f) => f.sev > 0).map((f) => f.code))],
  severity: Object.fromEntries(EX.faults.map((f) => [f.code, f.sev])),
  times: (code) => EX.faults.filter((f) => f.code === code).length,
  praise: EX.faults.filter((f) => f.sev === 0).map((f) => f.code),
  crash: EX.crash,
});

export function drive(scene, change = {}, seed = 1) {
  const habits = { ...CAREFUL, stands: scene.stands, ...scene.careful, ...change };
  const planned = { ...scene, to: change.to || scene.to, moves: change.moves || scene.moves };
  const { way, moves } = setOff(planned, habits, seed);
  const D = {
    way,
    manoeuvres: manoeuvres(way, moves),
    steer: { k: 0 },
    stoodAt: new Set(),
    lineIn: Infinity,
    stood: 0,
    outT: 0,
    t: 0,
    rear: 0,
    front: FRONT,
  };
  scene.traffic?.(D);
  const end = way.points.length * STEP - (scene.stopShort ?? 60);
  const most = scene.seconds || 90;
  while (D.t < most && !EX.crash && D.rear < end && !scene.until?.(D)) {
    D.lineIn = Infinity;
    const pad = { steer: steering(way, D.steer), wheel: true, ...pedals(speedTarget(D, habits)) };
    D.rear = D.steer.k * STEP;
    D.front = D.rear + FRONT;
    if (!way.parts.length) D.s = CW.local(P.x, P.z).s;
    signalling(D, habits);
    changeGear(D, habits, pad);
    scene.act?.(D, habits, pad);
    habits.act?.(D, habits, pad);
    driveStep(DT, { keySteer: false, pad }, null);
    D.t += DT;
  }
  return { ...verdict(), seconds: D.t, arrived: D.rear >= end || !!scene.until?.(D) };
}
