import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, stepVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { DT, moveTo, putCar, useTown } from '../helpers/district.js';

const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI;
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const SPEED = 12;

function sideStreets(laneOfLearner) {
  return MAP.nodeList
    .filter((n) => n.type === 'prio' || n.type === 'rvl')
    .flatMap((n) => {
      const ways = n.conns.filter(isOpen);
      return ways
        .filter((c) => !n.stop.includes(c.in.id) && laneInto(c).len > 9)
        .flatMap((c) =>
          ways
            .filter((o) => o.in !== c.in && o.turn === 'straight' && laneInto(o).len > laneOfLearner && yieldsTo(c, o))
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

const seen = { places: 0, waited: 0, touched: [], went: 0, stopped: [], met: 0, blocked: [] };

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
