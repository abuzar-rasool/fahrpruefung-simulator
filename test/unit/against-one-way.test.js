import test from 'node:test';
import assert from 'node:assert/strict';
import { counterLane, counterWays } from '../../js/core/counter-lane.js';
import { MAP } from '../../js/core/map.js';
import { DT, SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { makeRoom } from '../../js/sim/cyclist-room.js';
import { driveStep } from '../../js/sim/drive.js';
import { EX, exStep } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { situationOf } from '../../js/sim/situations.js';
import {
  RIDER,
  TR,
  mkVeh,
  placeOnLane,
  setPose,
  trafficInit,
  trafficStep,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { putCar } from '../helpers/district.js';
import { useRoute } from '../helpers/mock-test.js';
import { openOneWays } from '../helpers/one-way.js';
import { gapBetween, toTheEdge } from '../helpers/red-light.js';

const PLACES = 3;
const START = 14;
const PACE = 7;
const RIDES = { pace: 4.5, on: 30 };
const BEND = { metres: 8, least: 0.5, ends: 25, step: 2 };
const AWAY = 12;
const LONGEST = 45;

const cities = CITIES.filter(({ mockTest }) => mockTest);
const citiesWith = new Map();
const spread = (list, places = PLACES) => list.filter((_, i) => i % Math.ceil(list.length / places) === 0);
const isStraight = ({ core }) => [0.25, 0.5, 0.75].every((part) => Math.abs(core.turn(0, part * core.len)) < 0.1);
const openStreets = (least) => MAP.edgeList.filter((e) => counterLane(e) && !e.bay && !e.bus && e.core.len > least);
const longStreets = () => spread(openStreets(90).filter(isStraight));

function sharpestBend(e) {
  let best = { e, at: 0, turn: 0 };
  for (let at = BEND.ends; at < e.core.len - BEND.ends; at += BEND.step) {
    const turn = Math.abs(e.core.turn(at - BEND.metres / 2, at + BEND.metres / 2));
    if (turn > best.turn) best = { e, at, turn };
  }
  return best;
}
const sharpBends = () =>
  openStreets(60)
    .map(sharpestBend)
    .filter(({ turn }) => turn > BEND.least)
    .sort((a, b) => b.turn - a.turn)
    .slice(0, PLACES);

function inEachCity(name, tryPlaces) {
  citiesWith.set(name, 0);
  return {
    name,
    run(t) {
      openOneWays();
      if (tryPlaces()) citiesWith.set(name, citiesWith.get(name) + 1);
      else t.skip('no such place');
    },
  };
}

function put(type, e, idx, s, options = {}) {
  const v = Object.assign(mkVeh(type), { aggr: false, v0f: 0.9 }, options);
  placeOnLane(v, e, idx, s);
  TR.veh.push(v);
  return v;
}
const riderAgainst = (e, s) => put('bike', e, 1, s, { carLane: true, lo: RIDER.lane, v: RIDES.pace, vb: RIDES.pace });

function emptyStreets() {
  setRng(mulberry32(1));
  trafficInit();
  Object.assign(TR, { player: null, density: 0, veh: [], parked: [], peds: [], trams: [], ab: [] });
}

function meetInStreet(e) {
  emptyStreets();
  const car = put('car', e, 0, START, { v: PACE });
  const rider = riderAgainst(e, START);
  const seen = { gap: Infinity, slowest: Infinity };
  for (let t = 0; t < LONGEST && car.s + rider.s < e.core.len + 10; t += DT) {
    trafficStep(DT);
    seen.gap = Math.min(seen.gap, gapBetween(car, rider));
    seen.slowest = Math.min(seen.slowest, car.v, rider.v);
  }
  return { ...seen, passed: car.s + rider.s >= e.core.len + 10 };
}

function rideOut(e) {
  emptyStreets();
  const rider = riderAgainst(e, Math.max(START, counterLane(e).len - 30));
  let t = 0;
  const isOut = () => rider.e !== e && rider.s > Math.min(RIDES.on, rider.poly.len / 2);
  for (; t < LONGEST && !rider.dead && !isOut(); t += DT) trafficStep(DT);
  return { rider, seconds: t };
}

function whoGoesFirst({ in: e, inIdx }, other) {
  emptyStreets();
  const lane = e.lane[inIdx];
  const car = put('car', e, inIdx, lane.len - 30, { v: PACE });
  const rider = riderAgainst(other.in, counterLane(other.in).len - 20);
  const way = counterWays(other.in).find((c) => c.id === other.id);
  Object.assign(rider, { next: way, after: null });
  const seen = { first: null, gap: Infinity };
  for (let t = 0; t < LONGEST && !(car.lastConn && rider.lastConn); t += DT) {
    trafficStep(DT);
    seen.gap = Math.min(seen.gap, gapBetween(car, rider));
    seen.first ??= rider.conn ? 'cyclist' : car.conn ? 'car' : null;
  }
  return seen;
}

const turnsInto = () =>
  MAP.nodeList
    .filter(({ type }) => type === 'rvl')
    .flatMap(({ conns }) => conns)
    .filter((c) => !c.bike && !c.closed && c.turn !== 'straight' && counterWays(c.out).length)
    .filter((c) => c.in.core.len > 40 && c.out.core.len > 70);
function turnInto(c, metres = 40) {
  emptyStreets();
  const lane = c.appr || c.lead || c.in.lane[c.inIdx];
  const car = put('car', c.in, c.inIdx, lane.len - 20, { v: PACE });
  Object.assign(car, { next: c, after: null, poly: lane });
  const rider = riderAgainst(c.out, counterLane(c.out).len - metres);
  const seen = { gap: Infinity, slowest: Infinity };
  for (let t = 0; t < LONGEST && !(car.e === c.out && car.s > 5); t += DT) {
    trafficStep(DT);
    seen.gap = Math.min(seen.gap, gapBetween(car, rider));
    seen.slowest = Math.min(seen.slowest, car.v);
  }
  return { ...seen, isIn: car.e === c.out };
}

function beforePass(c, carMetres, riderMetres) {
  emptyStreets();
  const car = put('car', c.in, c.inIdx, c.in.lane[c.inIdx].len - carMetres, { v: PACE });
  Object.assign(car, { next: c, after: null });
  return { car, rider: riderAgainst(c.out, counterLane(c.out).len - riderMetres) };
}
function slowsDownBeforePass(c) {
  const { car } = beforePass(c, 10, 12);
  return makeRoom(car, TR.veh, 2 * PACE, DT) < 2 * PACE;
}
function meetAtPass(c) {
  const { car, rider } = beforePass(c, 35, 26);
  const seen = { gap: Infinity, pace: 0, kerb: Infinity };
  for (let t = 0; t < LONGEST && !(car.e === c.out && car.s > 20); t += DT) {
    trafficStep(DT);
    const gap = gapBetween(car, rider);
    if (gap < seen.gap) Object.assign(seen, { gap, pace: car.v });
    if (!car.conn) seen.kerb = Math.min(seen.kerb, toTheEdge(car, car) - car.wid / 2);
  }
  return seen;
}

const CROWD = { places: 12, car: 22, rider: 18 };
function crossCrowdedJunction(way) {
  emptyStreets();
  const cars = way.node.arms
    .filter(({ e, canIn, inIdx }) => canIn && e !== way.in && !e.noAI && e.lane[inIdx].len > CROWD.car)
    .map(({ e, inIdx }) => put('car', e, inIdx, e.lane[inIdx].len - CROWD.car, { v: 6 }));
  const rider = riderAgainst(way.in, counterLane(way.in).len - CROWD.rider);
  Object.assign(rider, { next: way, after: null });
  let gap = Infinity;
  const isOut = () => rider.lastConn && !rider.conn && rider.s > Math.min(RIDES.on, rider.poly.len / 2);
  let t = 0;
  for (; t < LONGEST && !isOut(); t += DT) {
    trafficStep(DT);
    for (const car of cars) if (!car.dead) gap = Math.min(gap, gapBetween(car, rider));
  }
  return { gap, seconds: t };
}
const crowded = { ways: 0, touched: [] };

function meetLearner(e, { aside, v, at = e.lane[0].len / 2 }) {
  const lane = e.lane[0];
  const seconds = Math.min(AWAY, (at - START) / v, (lane.len - at - START) / RIDES.pace);
  let s = at - v * seconds;
  putCar(e, 0, lane.len - s - P.len / 2, v);
  Object.assign(EX, { t: 60, stillT: 0, turnExitT: 0 });
  Object.assign(TR, { density: 0, trams: [], ab: [] });
  const rider = riderAgainst(e, lane.len - at - RIDES.pace * seconds);
  const seen = { gap: Infinity, slowest: Infinity };
  for (let t = 0; t < LONGEST && lane.len - rider.s > s - 8 && !EX.crash; t += DT) {
    s = Math.min(s + v * DT, lane.len - 10);
    const { x, z, dx, dz } = lane.at(s);
    Object.assign(P, { x: x - dz * aside, z: z + dx * aside, h: Math.atan2(dz, dx), v, sv: v });
    trafficStep(DT);
    updatePlayerNav(P);
    exStep(DT);
    seen.gap = Math.min(seen.gap, gapBetween(P, rider));
    seen.slowest = Math.min(seen.slowest, rider.v);
  }
  const faults = EX.faults.filter(({ sev, code }) => sev > 0 && /bike|row|crash/.test(code)).map((f) => f.code + f.sev);
  return { ...seen, faults, passed: lane.len - rider.s <= s - 8 };
}

const EXAMPLES = [
  inEachCity('cyclists ride against a one-way street only where the plate allows it, on their own right side', () => {
    const open = MAP.edgeList.filter(counterLane);
    for (const e of open) {
      assert.ok(e.cf && e.oneway && e.hw > 1.85, e.id);
      const rider = riderAgainst(e, 0);
      for (let s = 0; s < rider.poly.len; s += 10) {
        rider.s = s;
        setPose(rider);
        const edge = toTheEdge(rider, rider);
        assert.ok(edge > 0.5 && edge < 0.8, `${e.id}: ${edge.toFixed(2)} m to the kerb`);
      }
    }
    return open.length;
  }),
  inEachCity('a car and a cyclist pass each other in an open one-way street, and neither has to stop', () => {
    const streets = longStreets();
    for (const e of streets) {
      const { gap, slowest, passed } = meetInStreet(e);
      assert.ok(passed, e.id);
      assert.ok(gap > 0.6, `${e.id}: ${gap.toFixed(2)} m apart`);
      assert.ok(slowest > 2, `${e.id}: ${slowest.toFixed(1)} m/s`);
    }
    return streets.length;
  }),
  inEachCity('a cyclist who comes out of a one-way street rides on at the right side of the next street', () => {
    const ends = ['rvl', 'prio', 'pass'].map((type) =>
      MAP.edgeList.find((e) => e.na.type === type && e.core.len > 40 && counterWays(e).length),
    );
    for (const e of ends.filter(Boolean)) {
      const { rider, seconds } = rideOut(e);
      const name = `${e.id} (${e.na.type})`;
      assert.ok(rider.e !== e && !rider.dead, `${name}: still there after ${seconds.toFixed(0)} s`);
      const edge = toTheEdge(rider, rider);
      assert.ok(edge > 0.3 && edge < rider.e.hw - 0.5, `${name}: ${edge.toFixed(2)} m to the edge of ${rider.e.id}`);
    }
    return ends.some(Boolean);
  }),
  inEachCity('other cars let a cyclist go first who comes out of a one-way street on their right', () => {
    const { who } = situationOf('bikeOutOfOneWay');
    const ways = MAP.nodeList.flatMap(({ conns }) => conns);
    const meets = ways.filter((c) => !c.bike && !c.closed && c.turn === 'straight' && c.in.core.len > 40 && who(c));
    const places = spread(meets.filter((c) => who(c)[0].conn.in.core.len > 40));
    for (const c of places) {
      const { first, gap } = whoGoesFirst(c, who(c)[0].conn);
      assert.equal(first, 'cyclist', c.id);
      assert.ok(gap > 0.5, `${c.id}: ${gap.toFixed(2)} m apart`);
    }
    return places.length;
  }),
  inEachCity('a car turns into a one-way street without waiting for a cyclist who is still far inside', () => {
    const places = spread(turnsInto());
    for (const c of places) {
      const { gap, slowest, isIn } = turnInto(c);
      assert.ok(isIn && slowest > 0.5, `${c.id}: the car drives at ${slowest.toFixed(1)} m/s`);
      assert.ok(gap > 0.4, `${c.id}: ${gap.toFixed(2)} m apart`);
    }
    return places.length;
  }),
  inEachCity('a car that turns in leaves room for a cyclist who is about to come out', () => {
    const places = spread(turnsInto(), CROWD.places);
    for (const c of places) {
      const { gap, isIn } = turnInto(c, 20);
      assert.ok(isIn && gap > 0.25, `${c.id}: ${gap.toFixed(2)} m apart`);
    }
    return places.length;
  }),
  inEachCity('a car sees the cyclist also from the two-way street before, slows down and stays off the kerb', () => {
    const into = MAP.nodeList.flatMap(({ type, conns }) => (type === 'pass' ? conns : []));
    const wide = into.filter(({ bike, closed, in: e }) => !bike && !closed && !e.oneway && !e.noAI && e.core.len > 40);
    const places = wide.filter((c) => counterLane(c.out) && c.out.core.len > 40);
    for (const c of places) {
      assert.ok(slowsDownBeforePass(c), `${c.id}: the car does not see the cyclist`);
      const { gap, pace, kerb } = meetAtPass(c);
      const apart = `${c.id}: ${gap.toFixed(2)} m apart at ${pace.toFixed(1)} m/s`;
      assert.ok(gap > 0.4 || (gap > -0.05 && pace < 3.5), apart);
      assert.ok(kerb > 0.3, `${c.id}: ${kerb.toFixed(2)} m to the kerb`);
    }
    return places.length;
  }),
  inEachCity('the cyclist gets away from a junction where a car comes from every other street', () => {
    const ways = openStreets(CROWD.rider + 2).flatMap(counterWays);
    const places = spread(
      ways.filter(({ node }) => node.type !== 'pass'),
      CROWD.places,
    );
    for (const way of places) {
      const { gap, seconds } = crossCrowdedJunction(way);
      assert.ok(seconds < LONGEST, `${way.id}: still there after ${LONGEST} s`);
      crowded.ways++;
      if (gap < 0) crowded.touched.push(`${way.id} ${gap.toFixed(2)}`);
    }
    return places.length;
  }),
  inEachCity('a learner who keeps right passes the cyclist at normal speed without a fault', () => {
    const streets = longStreets();
    for (const e of streets) {
      const { faults, passed, slowest } = meetLearner(e, { aside: 0.6, v: PACE });
      assert.deepEqual({ faults, passed }, { faults: [], passed: true }, e.id);
      assert.ok(slowest > 2, `${e.id}: the cyclist rides at ${slowest.toFixed(1)} m/s`);
    }
    return streets.length;
  }),
  inEachCity('a learner who drives fast in the middle gets one light fault, a slow one none, and nobody is hit', () => {
    const streets = longStreets();
    for (const e of streets) {
      const fast = meetLearner(e, { aside: 0, v: PACE });
      assert.deepEqual({ faults: fast.faults, passed: fast.passed }, { faults: ['bikegap1'], passed: true }, e.id);
      const slow = meetLearner(e, { aside: 0, v: 1.5 });
      assert.deepEqual({ faults: slow.faults, passed: slow.passed }, { faults: [], passed: true }, e.id);
      assert.ok(fast.gap > 0 && slow.gap > 0, e.id);
    }
    return streets.length;
  }),
  inEachCity('a learner who keeps right and drives slowly in a sharp bend gets no fault', () => {
    const bends = sharpBends();
    for (const { e, at } of bends) {
      const { faults, passed } = meetLearner(e, { aside: 0.6, v: 3, at });
      assert.deepEqual({ faults, passed }, { faults: [], passed: true }, e.id);
    }
    return bends.length;
  }),
  inEachCity('a cyclist rides on past a learner who stands and waits', () => {
    const streets = longStreets();
    for (const e of streets) {
      const { faults, passed } = meetLearner(e, { aside: 0, v: 0 });
      assert.deepEqual({ faults, passed }, { faults: [], passed: true }, e.id);
    }
    return streets.length;
  }),
  inEachCity('the lane help of the keyboard keeps right for the cyclist, and a hint says why', () => {
    const settings = { keyAssist: SIM.opt.keyAssist, steer: SIM.opt.steer };
    Object.assign(SIM.opt, { keyAssist: 'full', steer: 'keys' });
    const streets = longStreets();
    for (const e of streets) {
      putCar(e, 0, e.lane[0].len - START - P.len, PACE);
      const rider = riderAgainst(e, START);
      let gap = Infinity;
      for (let t = 0; t < LONGEST && P.e === e && !P.jx && rider.e === e; t += DT) {
        P.throttle = P.v < PACE ? 0.3 : 0;
        driveStep(DT, { keySteer: true }, null);
        gap = Math.min(gap, gapBetween(P, rider));
      }
      assert.ok(gap > 0.6 && gap < 1, `${e.id}: ${gap.toFixed(2)} m apart`);
      assert.match(EX.ruleHint?.text ?? '', /rechts halten/, e.id);
    }
    Object.assign(SIM.opt, settings);
    return streets.length;
  }),
];

for (const city of cities)
  for (const { name, run } of EXAMPLES)
    test(`${city.id}: ${name}`, (t) => {
      useRoute(city, 1);
      run(t);
    });

test('at crowded junctions hardly any car comes too close to the cyclist', () => {
  const { ways, touched } = crowded;
  assert.ok(ways > 40 && touched.length <= 0.04 * ways, `${touched.length} of ${ways}: ${touched.join(', ')}`);
});

test('the examples above cover every case in at least three cities', () => {
  for (const [name, count] of citiesWith) assert.ok(count >= 3, `${name}: ${count}`);
});
