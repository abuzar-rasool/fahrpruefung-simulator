import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, stepVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';

const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI;
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const SPEED = 12;

function sideStreets(laneOfMain, turns = ['straight']) {
  return MAP.nodeList
    .filter((n) => n.type === 'prio' || n.type === 'rvl')
    .flatMap((n) => {
      const ways = n.conns.filter(isOpen);
      return ways
        .filter((c) => !n.stop.includes(c.in.id) && laneInto(c).len > 9)
        .flatMap((c) =>
          ways
            .filter((o) => o.in !== c.in && turns.includes(o.turn) && laneInto(o).len > laneOfMain && yieldsTo(c, o))
            .map((o) => ({ side: c, main: o })),
        );
    });
}

function wayThrough(c, before, after) {
  const [from, to] = [laneInto(c), c.out.lane[c.outIdx]];
  return {
    from: from.len,
    end: from.len + c.poly.len + Math.min(after, to.len),
    start: Math.max(0, from.len - before),
    follow(s) {
      if (s <= from.len) return [from, s];
      return s <= from.len + c.poly.len ? [c.poly, s - from.len] : [to, s - from.len - c.poly.len];
    },
  };
}

function passesClose({ side, main }) {
  const [from, way] = [laneInto(side), wayThrough(main, 20, 8)];
  for (let s = way.start; s < way.end; s += 1) {
    const [line, at] = way.follow(s);
    const q = line.at(at);
    for (const back of [2.3, 4, 5.7]) {
      const p = from.at(from.len - back);
      if (Math.hypot(p.x - q.x, p.z - q.z) < 3) return true;
    }
  }
  return false;
}

function carOn(c, toLine, v) {
  const w = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(w, c.in, c.inIdx, 1);
  const poly = laneInto(c);
  const s = Math.max(w.len / 2, poly.len - toLine - w.len / 2);
  const q = poly.at(s);
  return Object.assign(w, { next: c, poly, s, x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, after: null });
}

function learnerPasses({ side, main }, w, seconds, each, speedAt = () => SPEED) {
  putCar(main.in, main.inIdx, SPEED * seconds, SPEED);
  Object.assign(TR, { density: 0, veh: [w], player: P });
  TR.time += 100;
  Object.assign(w, { waitedAt: TR.time, stillAt: TR.time });
  P.wantOut = `${main.node.id}>${main.out.id}`;
  const way = wayThrough(main, SPEED * seconds + P.len / 2, 6);
  for (let s = way.start, t = 0; s < way.end; s += P.v * DT, t += DT) {
    const v = speedAt(t);
    moveTo(...way.follow(s), v);
    updatePlayerNav(P);
    P.navEv.length = 0;
    TR.time += DT;
    navInfo(w);
    stepVeh(w, DT);
    each(s - way.from);
  }
}

const poseOn = (line, s) => {
  const { x, z, dx, dz } = line.at(s);
  return { x, z, h: Math.atan2(dz, dx), v: 0, len: P.len, wid: P.wid };
};
const touching = (a, b) => contactTime(a, b) < Infinity;
const atLine = (lane) => lane.len - 0.4 - P.len / 2;

function lineLiesInTheWay({ side, main }) {
  const learner = poseOn(laneInto(side), atLine(laneInto(side)));
  const way = wayThrough(main, 8, 4);
  for (let s = way.start; s < way.end; s += 0.5) if (touching(learner, poseOn(...way.follow(s)))) return true;
  return false;
}

const SHARP = { turn: 1.7, near: 6 };
function turnsBesideLine(place) {
  const { side, main } = place;
  const learner = poseOn(laneInto(side), atLine(laneInto(side)));
  if (touching(learner, poseOn(laneInto(main), atLine(laneInto(main))))) return false;
  const isNear = (s) => Math.hypot(main.poly.at(s).x - learner.x, main.poly.at(s).z - learner.z) < SHARP.near;
  if (!Array.from({ length: Math.ceil(main.poly.len) }, (_, s) => s).some(isNear)) return false;
  return Math.abs(main.poly.turn(0, main.poly.len)) > SHARP.turn || lineLiesInTheWay(place);
}

function besideLines() {
  return MAP.nodeList
    .filter(({ type }) => type === 'light' || type === 'prio' || type === 'rvl')
    .flatMap(({ conns }) => {
      const ways = conns.filter(isOpen);
      const lines = new Map(ways.filter((c) => laneInto(c).len > 9).map((c) => [laneInto(c), c]));
      return [...lines.values()].flatMap((side) =>
        ways.filter((main) => main.in !== side.in && laneInto(main).len > 9).map((main) => ({ side, main })),
      );
    });
}

function waitForGreen({ node, in: e, sigTurn, turn }) {
  const green = (later) => sigState(node, e.id, TR.time + later, sigTurn || turn) === 'g';
  for (let k = 0; node.type === 'light' && k < 400 && ![0, 3, 6].every(green); k++) TR.time += 0.5;
}

function hitsLearnerAtLine({ side, main }, metres) {
  const lane = laneInto(side);
  const w = carOn(main, 24, 7);
  putCar(side.in, side.inIdx, metres);
  Object.assign(TR, { density: 0, veh: [w], player: P });
  waitForGreen(main);
  let s = atLine(lane) - metres;
  for (let t = 0; t < 10; t += DT) {
    const v = Math.min(7, Math.sqrt(4 * Math.max(0, atLine(lane) - s)));
    s += v * DT;
    moveTo(lane, s, v);
    updatePlayerNav(P);
    TR.time += DT;
    navInfo(w);
    stepVeh(w, DT);
    if (touching(P, w)) return true;
  }
  return false;
}

const seen = {
  places: 0,
  waited: 0,
  touched: [],
  went: 0,
  stopped: [],
  met: 0,
  blocked: [],
  hit: [],
  lines: 0,
  swung: [],
  turns: 0,
};

function passWaitingCars(id) {
  for (const place of sideStreets(SPEED * 3 + 3).filter(passesClose)) {
    const w = carOn(place.side, place.side.back + 8, 4);
    const waits = () => !w.conn && w.e === place.side.in;
    let touches = false;
    learnerPasses(place, w, 3, () => (touches ||= waits() && contactTime(P, w) < Infinity));
    seen.places++;
    seen.waited += waits();
    if (touches) seen.touched.push(`${id}: ${place.main.id} touches the car on ${place.side.id}`);
  }
}

function rollUpToLines(id) {
  for (const place of sideStreets(14, ['straight', 'left', 'right']).filter(lineLiesInTheWay)) {
    const { side, main } = place;
    const far = [9, 12, 15, 18, 21, 24, 27, 30].filter((metres) => laneInto(side).len > metres + 6);
    seen.lines++;
    if (far.some((metres) => hitsLearnerAtLine(place, metres))) seen.hit.push(`${id}: ${main.id} hits at ${side.id}`);
  }
}

function turnBesideLines(id) {
  for (const place of besideLines().filter(turnsBesideLine)) {
    seen.turns++;
    if (hitsLearnerAtLine(place, 0)) seen.swung.push(`${id}: ${place.main.id} hits at ${place.side.id}`);
  }
}

function setsOff(place, seconds, speedAt) {
  const { side } = place;
  const w = Object.assign(carOn(side, 1.8 + side.back, 0), { waiting: true, waitT: 3 });
  const from = w.s;
  const drive = { moved: 0, halts: 0, touched: false, went: false };
  let rolls = false;
  const watch = () => {
    drive.went ||= !!w.conn;
    drive.touched ||= w.e !== side.out && contactTime(P, w) < Infinity;
    if (drive.went) return;
    if (rolls && w.v < 0.05) drive.halts++;
    rolls = w.v > (rolls ? 0.05 : 0.2);
    drive.moved = w.s - from;
  };
  learnerPasses(place, w, seconds, watch, speedAt);
  return drive;
}

function letCarsSetOff(id) {
  const faster = (t) => Math.min(SPEED + Math.max(0, t - 0.3) * 3, 17);
  for (const place of evenly(sideStreets(SPEED * 9.5 + 5), 12)) {
    for (const seconds of [7.4, 7.8, 8.8, 9.2]) {
      const { went, halts, moved } = setsOff(place, seconds);
      seen.went += went;
      if (halts) seen.stopped.push(`${id} ${place.side.id}, learner ${seconds} s away: ${moved.toFixed(1)} m`);
    }
    seen.met++;
    if (setsOff(place, 8.8, faster).touched) seen.blocked.push(`${id} ${place.side.id} before ${place.main.id}`);
  }
}

test.before(() => {
  for (const { id } of CITIES) {
    useTown(id);
    passWaitingCars(id);
    letCarsSetOff(id);
    rollUpToLines(id);
    turnBesideLines(id);
  }
});
test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

test('a learner in the middle of the lane has room to pass every car that waits in a side street', () => {
  assert.deepEqual(seen.touched, []);
  assert.ok(seen.places > 500 && seen.waited > seen.places * 0.9, `${seen.waited} of ${seen.places} cars waited`);
});

test('a car that drives off in front of the learner does not stop again half way', () => {
  assert.deepEqual(seen.stopped, []);
  assert.ok(seen.went > 40, `only ${seen.went} cars drove off`);
});

test('a car that has just driven off does not get in the way of a learner who suddenly drives faster', () => {
  assert.deepEqual(seen.blocked, []);
  assert.ok(seen.met > 40, `only ${seen.met} places`);
});

test('a car with priority stops for a learner who rolls up to a line that lies in its way', () => {
  assert.deepEqual(seen.hit, []);
  assert.ok(seen.lines > 5, `only ${seen.lines} places`);
});

test('a car whose front swings out in a sharp turn does not hit the learner who waits at the line', () => {
  assert.deepEqual(seen.swung, []);
  assert.ok(seen.turns > 100, `only ${seen.turns} turns`);
});
