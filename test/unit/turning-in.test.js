import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { signalSide } from '../../js/core/roundabouts.js';
import { wrapPi } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, setPose, stepVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { DT, putCar, useTown } from '../helpers/district.js';

const PLACES = 24;
const NARROW = 8;
const START = 26;
const AXLE = 1.3;
const PACE = { street: 5, turn: 4.2, slows: 3.5, gains: 1.5 };
const EMERGENCY = { brake: 6, seconds: 0.1 };
const FIRM = { brake: 4, seconds: 0.1 };
const LATER = [-5, 0, 5];
const ARRIVES = 20;
const DRIVES_ON = { stands: 3, spare: 4, room: 0.2 };
const ALWAYS = { bamberg: ['q575>q581', 'q581>q575'] };
const SHORT = { street: 20, later: [5, 10], brake: 3, seconds: 0.1 };
const FOLLOWS = { pace: 6, apart: [8, 10, 12], before: 2, seconds: 2, lane: 50 };

const laneInto = (c) => c.appr || c.lead || c.in.lane[c.inIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.far && !c.in.noAI && !c.out.noAI && laneInto(c).len > 14;
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);
const oneStreet = (car, own) => own.in === car.out && own.in !== car.in;
const besideEachOther = (car, own) => {
  const [a, b] = [car.poly.at(car.poly.len), own.poly.at(0)];
  return Math.hypot(a.x - b.x, a.z - b.z) < 4;
};

const metresApart = ({ car, own }) => {
  let nearest = Infinity;
  for (let s = 0; s <= car.poly.len; s += 1) {
    const q = car.poly.at(s);
    nearest = Math.min(nearest, own.poly.project(q.x, q.z).dist);
  }
  return nearest;
};
const narrowest = (places) =>
  places
    .map((place) => ({ ...place, apart: metresApart(place) }))
    .sort((a, b) => a.apart - b.apart)
    .slice(0, NARROW);

function meetings() {
  return MAP.nodeList
    .filter(({ type }) => ['prio', 'rvl', 'stop'].includes(type))
    .flatMap(({ conns }) => {
      const ways = conns.filter(isOpen);
      return ways.flatMap((car) => ways.filter((own) => oneStreet(car, own)).map((own) => ({ car, own })));
    });
}

function throughShortStreets() {
  const ways = MAP.nodeList.flatMap(({ conns }) => conns.filter((c) => isOpen(c) && c.turn === 'straight'));
  const isShort = ({ out, outIdx }) => out.lane[outIdx]?.len < SHORT.street;
  const fromOtherEnd = (own) => (car) => car.out === own.out && car.outIdx !== own.outIdx && car.node !== own.node;
  return ways.filter(isShort).flatMap((own) => ways.filter(fromOtherEnd(own)).map((car) => ({ car, own })));
}

function carComing(way, metres) {
  const lane = laneInto(way);
  const w = Object.assign(mkVeh('car'), { aggr: false, v0f: 0.9 });
  placeOnLane(w, way.in, way.inIdx, Math.max(1, lane.len - metres));
  Object.assign(w, { next: way, after: null, poly: lane, v: Math.min(6, lane.len / 4) });
  setPose(w);
  return w;
}

function placeOn(own, way) {
  const [lane, exit] = [laneInto(own), own.out.lane[own.outIdx]];
  if (way <= 0) return lane.at(Math.max(0, lane.len + way));
  return way <= own.poly.len ? own.poly.at(way) : exit.at(Math.min(way - own.poly.len, exit.len));
}
function moveLearner(own, way, v, left) {
  const [q, rear, front] = [way, way - AXLE, way + AXLE].map((metres) => placeOn(own, metres));
  const h = Math.atan2(front.z - rear.z, front.x - rear.x);
  const [yawRate, acc] = [wrapPi(h - P.h) / DT, (v - P.v) / DT];
  Object.assign(P, { x: q.x + Math.sin(h) * left, z: q.z - Math.cos(h) * left, h, v, sv: v, acc, yawRate });
  updatePlayerNav(P);
}

function learnerInTheWayOf(w, car) {
  const { len, lv } = w;
  const wid = w.wid + 2 * DRIVES_ON.room;
  for (let s = 0; s <= car.poly.len; s += 0.5) {
    const { x, z, dx, dz } = car.poly.at(s);
    if (contactTime(P, { x, z, h: Math.atan2(dz, dx), len, wid, lv }) < Infinity) return true;
  }
  return false;
}
const curveTakes = (w, car) => (car.poly.len - (w.conn === car ? w.s : 0)) / car.vmax;

function meet({ car, own }, { left = 0, later = 0, stops = false, passes = false }) {
  const start = Math.min(START, laneInto(own).len - 2);
  putCar(own.in, own.inIdx, start, PACE.street);
  P.ind = signalSide(own);
  const w = carComing(car, start + later);
  Object.assign(TR, { density: 0, veh: [w] });
  const seen = { waited: 0, early: 0, emergency: 0, firm: 0, stood: 0, touched: null, through: false };
  const free = { met: false, at: null, curve: 0, stands: 0 };
  const inTime = (t) => (free.at == null ? t < ARRIVES : t < free.at + DRIVES_ON.stands + free.curve + DRIVES_ON.spare);
  let way = -start;
  let v = PACE.street;
  const wanted = () => {
    if (stops) return Math.sqrt(4 * Math.max(0, -way - P.len / 2 - 0.5));
    return way > -8 && way < own.poly.len ? Math.min(PACE.turn, own.vmax) : PACE.street;
  };
  for (let t = 0; inTime(t) && !seen.through; t += DT) {
    v = Math.max(0, v + Math.max(-PACE.slows * DT, Math.min(PACE.gains * DT, wanted() - v)));
    way += v * DT;
    moveLearner(own, way, v, left * Math.min(1, (way + start) / 10));
    TR.time += DT;
    navInfo(w);
    stepVeh(w, DT);
    if (passes && learnerInTheWayOf(w, car)) Object.assign(free, { met: true, at: null, stands: 0 });
    else if (free.met && free.at == null) Object.assign(free, { at: t, curve: curveTakes(w, car) });
    if (free.at != null && w.v < 0.5) free.stands += DT;
    seen.late =
      free.stands > DRIVES_ON.stands || (free.at != null && t - free.at - free.stands - free.curve > DRIVES_ON.spare);
    if (contactTime(P, w) < Infinity) seen.touched ??= w.v;
    if (w.next && w.v < 0.5) seen.waited += DT;
    if (P.jx?.node === own.node && w.conn === car && w.acc < -SHORT.brake) seen.early += DT;
    if (w.conn && w.v > 0.3) {
      if (w.acc < -EMERGENCY.brake) seen.emergency += DT;
      if (w.acc < -FIRM.brake) seen.firm += DT;
    }
    if (w.conn && w.v < 0.2) seen.stood += DT;
    seen.through = w.e === car.out && !w.conn;
  }
  return seen;
}

function followOut(own, apart) {
  const pace = Math.min(FOLLOWS.pace, own.vmax);
  let way = own.poly.len - FOLLOWS.before - apart;
  putCar(own.in, own.inIdx, 2, pace);
  P.ind = signalSide(own);
  const w = Object.assign(mkVeh('car'), { aggr: false, v0f: 0.9 });
  placeOnLane(w, own.in, own.inIdx, 1);
  Object.assign(w, { conn: own, poly: own.poly, next: null, s: Math.max(0, way + apart), v: pace });
  setPose(w);
  Object.assign(TR, { density: 0, veh: [w] });
  let firm = 0;
  for (let t = 0; t < FOLLOWS.seconds; t += DT) {
    way += pace * DT;
    moveLearner(own, way, pace, 0);
    TR.time += DT;
    navInfo(w);
    stepVeh(w, DT);
    if (w.acc < -FIRM.brake) firm += DT;
  }
  return firm;
}

const found = {
  passed: 0,
  touched: [],
  emergency: [],
  blocked: [],
  waited: 0,
  hesitated: [],
  crossed: 0,
  hit: [],
  inTheWay: 0,
  stopped: 0,
  nervous: [],
  followed: 0,
  looksBack: [],
  oncoming: 0,
  alarmed: [],
};
const at = (id, { car, own }, more) => `${id}: car ${car.id}, learner ${own.id}, ${more}`;

function passInTheMouth(id, places) {
  for (const place of places)
    for (const left of [0, 0.3])
      for (const later of LATER) {
        const { emergency, stood, touched, through, late } = meet(place, { left, later, passes: true });
        const name = at(id, place, `${left} m to the left, ${later} m later`);
        found.passed++;
        found.waited += stood > 1;
        if (touched != null) found.touched.push(name);
        if (emergency > EMERGENCY.seconds) found.emergency.push(name);
        if (!through || late) found.blocked.push(name);
      }
}

function stopAtTheLine(id, places) {
  for (const place of places)
    for (const later of LATER)
      if (meet(place, { later, stops: true }).waited > 0.5) found.hesitated.push(at(id, place, `${later} m later`));
}

function crossTheWay(id, places) {
  for (const place of places)
    for (const later of LATER) {
      const drives = meet(place, { later });
      const waits = meet(place, { later, stops: true });
      const name = at(id, place, `${later} m later`);
      found.crossed++;
      if (drives.touched > 0.3) found.hit.push(name);
      found.inTheWay += drives.touched != null;
      found.stopped++;
      if (waits.touched != null || waits.firm > FIRM.seconds || waits.stood > 1) found.nervous.push(name);
    }
}

function comeTheOtherWay(id, places) {
  for (const place of places)
    for (const later of SHORT.later) {
      found.oncoming++;
      if (meet(place, { later }).early > SHORT.seconds) found.alarmed.push(at(id, place, `${later} m later`));
    }
}

function followSomebody(id) {
  const long = ({ out, outIdx }) => out.lane[outIdx]?.len > FOLLOWS.lane;
  const ways = MAP.nodeList.flatMap(({ conns }) => conns.filter((own) => isOpen(own) && long(own)));
  for (const own of evenly(ways, PLACES))
    for (const apart of FOLLOWS.apart) {
      found.followed++;
      if (followOut(own, apart) > FIRM.seconds) found.looksBack.push(`${id}: ${own.id}, ${apart} m apart`);
    }
}

test.before(() => {
  for (const { id } of CITIES) {
    useTown(id);
    const all = meetings();
    const crosses = ({ car, own }) => yieldsTo(own, car);
    const beside = all.filter(({ car, own }) => !car.node.cr[car.id + '|' + own.id] && besideEachOther(car, own));
    const narrow = narrowest(beside.filter(({ car }) => car.node.type !== 'stop'));
    const always = beside.filter(({ car, own }) => ALWAYS[id]?.[0] === car.id && ALWAYS[id][1] === own.id);
    assert.equal(always.length, id in ALWAYS ? 1 : 0, `${id}: the place that is always tested is on the map`);
    passInTheMouth(id, [...evenly(beside, PLACES), ...narrow, ...always]);
    stopAtTheLine(id, narrow);
    crossTheWay(id, evenly(all.filter(crosses), PLACES / 2));
    comeTheOtherWay(id, evenly(throughShortStreets(), PLACES));
    followSomebody(id);
  }
});
test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

test('a car that turns into the street which the learner leaves does not stop dead beside the learner', () => {
  assert.deepEqual(found.emergency, []);
  assert.ok(found.passed > 300, `only ${found.passed} meetings`);
});

test('no car that turns in touches a learner who leaves the street in the own lane', () => {
  assert.deepEqual(found.touched, []);
});

test('where two cars do not fit beside each other, the one that turns in waits and drives on soon after the learner has passed', () => {
  assert.ok(found.waited > 5, `only ${found.waited} cars waited`);
  assert.deepEqual(found.blocked, []);
});

test('a car does not wait for a learner who brakes for the line', () => {
  assert.deepEqual(found.hesitated, []);
});

test('a car stops for a learner who pulls out in front of it, and seldom stands in the way of the learner', () => {
  assert.deepEqual(found.hit, []);
  assert.ok(found.crossed > 100, `only ${found.crossed} meetings`);
  assert.ok(found.inTheWay < found.crossed / 4, `${found.inTheWay} of ${found.crossed} stood in the way`);
});

test('a car drives on calmly while the learner rolls up to the line and stops there', () => {
  assert.deepEqual(found.nervous, []);
  assert.ok(found.stopped > 100, `only ${found.stopped} meetings`);
});

test('a car drives on calmly when the learner enters a very short street from its other end', () => {
  assert.deepEqual(found.alarmed, []);
  assert.ok(found.oncoming > 200, `only ${found.oncoming} meetings`);
});

test('a car does not brake at the end of a junction for the learner who follows it', () => {
  assert.deepEqual(found.looksBack, []);
  assert.ok(found.followed > 300, `only ${found.followed} meetings`);
});
