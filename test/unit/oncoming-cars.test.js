import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { EX } from '../../js/sim/examiner.js';
import { TYRE, kerbContact } from '../../js/sim/kerb.js';
import { P } from '../../js/sim/player.js';
import { TR, navInfo, stepVeh } from '../../js/sim/traffic.js';
import { DT, useTown } from '../helpers/district.js';
import {
  NO_LIGHTS,
  bothGreen,
  carComing,
  evenly,
  laneInto,
  laneOut,
  metresApart,
  nobodyYields,
  pairsOfWays,
  passWithin,
} from '../helpers/narrow-junctions.js';
import { drive } from '../helpers/scene-driver.js';
import { car } from '../helpers/scene-traffic.js';

const PLACES = 12;
const LEARNER = { radius: 3, room: 0.55, back: 25, seconds: 25 };
const COMES_FROM = [26, 29, 32];
const STREET = { long: 40, short: 17, wide: 5 };
const CARS = { room: 0.45, before: 24, later: [-4, -2, 0, 2, 4], seconds: 25, kmh: 25, beside: 1.2, green: 8 };
const REPORTED = { town: 'offenbach', own: 'q3414>q2684', its: 'q3193>q2291', back: [25, 30, 35, 40], metres: 16 };
const NO_CARE = { givesWay: false, lights: false, stops: false, keepsBack: false };

const found = {
  turns: 0,
  touched: [],
  blocked: [],
  blamed: [],
  moved: 0,
  waited: 0,
  onKerb: [],
  pairs: 0,
  collided: [],
  stuck: [],
};
const lanesLongerThan = (metres, c) => laneInto(c).len > metres && laneOut(c).len > metres;
const isWide = (c) => 2 * Math.min(c.in.hw, c.out.hw) >= STREET.wide;

function wheelsOverKerb(w, node) {
  if (!w.lo || w.type !== 'car') return 0;
  return kerbContact({ x: w.x, z: w.z, h: w.h, jx: w.conn }, node).worst.overlap;
}

function meets(own, its, { back = LEARNER.back, metres, time = 0 }) {
  const seen = { touched: false, through: false, moved: 0, slowest: Infinity, overKerb: 0 };
  let w;
  const scene = {
    from: own.in.id,
    dir: own.inIdx,
    to: own.out.id,
    back,
    seconds: LEARNER.seconds,
    stopShort: 1,
    until: () => seen.through && P.e === own.out,
    traffic() {
      TR.time = time;
      w = car({ on: its.in.id, dir: its.inIdx, to: its.out.id, metres, kmh: CARS.kmh });
    },
    act() {
      seen.touched ||= contactTime(P, w) < Infinity;
      seen.through ||= w.lastConn === its && !w.conn;
      seen.moved = Math.max(seen.moved, -(w.lo || 0));
      if (w.next === its || w.conn === its) seen.slowest = Math.min(seen.slowest, w.v);
      if (w.conn === its) seen.overKerb = Math.max(seen.overKerb, wheelsOverKerb(w, its.node));
    },
  };
  const { faults } = drive(scene, NO_CARE);
  return { ...seen, touched: seen.touched || !!EX.crash, blamed: faults.some((code) => /^row|^crash/.test(code)) };
}

function learnerTurnsRight(id) {
  const fits = (own, its) =>
    own.turn === 'right' &&
    own.rmin >= LEARNER.radius &&
    [own, its].every((c) => lanesLongerThan(STREET.long, c)) &&
    nobodyYields(own, its) &&
    passWithin(own, its, LEARNER.room);
  for (const [own, its] of evenly(pairsOfWays(fits), PLACES))
    for (const metres of COMES_FROM) {
      const { touched, through, blamed, moved, slowest, overKerb } = meets(own, its, { metres });
      const name = `${id}: learner ${own.id}, car ${its.id} from ${metres} m`;
      found.turns++;
      found.moved += moved > 0.1;
      found.waited += slowest < 0.5;
      if (touched) found.touched.push(name);
      if (!through) found.blocked.push(name);
      if (blamed) found.blamed.push(name);
      if (overKerb > TYRE.touch) found.onKerb.push(`${name}: ${overKerb.toFixed(2)} m`);
    }
}

function twoCars(a, b, later, time) {
  const before = Math.min(CARS.before, ...[a, b].map((c) => laneInto(c).len - Math.max(...CARS.later) - 1));
  const cars = [carComing(a, before, ms(CARS.kmh)), carComing(b, before + later, ms(CARS.kmh))];
  Object.assign(TR, { time, density: 0, player: null, veh: cars, peds: [], parked: [], siren: null, trams: [] });
  const through = new Set();
  let touched = false;
  for (let t = 0; t < CARS.seconds && through.size < 2; t += DT) {
    TR.time += DT;
    for (const w of cars) navInfo(w);
    for (const w of cars) stepVeh(w, DT);
    touched ||= contactTime(...cars) < Infinity;
    [a, b].forEach(({ out }, i) => !cars[i].conn && cars[i].e === out && through.add(out));
  }
  return { touched, through: through.size === 2 };
}

function carsMeet(id) {
  const fits = (a, b) =>
    a.id < b.id &&
    [a, b].some((c) => c.turn !== 'left') &&
    [a, b].every((c) => lanesLongerThan(STREET.short, c) && isWide(c)) &&
    nobodyYields(a, b) &&
    passWithin(a, b, CARS.room) &&
    metresApart(a, b) > CARS.beside;
  for (const [a, b] of pairsOfWays(fits, [...NO_LIGHTS, 'light'])) {
    const time = a.node.type === 'light' ? bothGreen(a, b, CARS.green) : 0;
    if (time == null) continue;
    for (const later of CARS.later) {
      const { touched, through } = twoCars(a, b, later, time);
      const name = `${id}: ${a.id} and ${b.id}, ${later} m later`;
      found.pairs++;
      if (touched) found.collided.push(name);
      if (!through) found.stuck.push(name);
    }
  }
}

test.before(() => {
  for (const { id } of CITIES) {
    useTown(id);
    learnerTurnsRight(id);
    carsMeet(id);
  }
});
test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

test('the learner and an oncoming car pass each other at the lights in Offenbach where they touched', () => {
  useTown(REPORTED.town);
  const wayCalled = (id) => MAP.nodeList.flatMap(({ conns }) => conns || []).find((c) => c.id === id && !c.bike);
  const [own, its] = [REPORTED.own, REPORTED.its].map(wayCalled);
  const time = bothGreen(own, its, CARS.green);
  for (const back of REPORTED.back) {
    const { touched, through, blamed } = meets(own, its, { back, metres: REPORTED.metres, time });
    assert.deepEqual({ touched, through, blamed }, { touched: false, through: true, blamed: false }, `from ${back} m`);
  }
});

test('an oncoming car leaves enough room for a learner who turns right in a narrow junction', () => {
  assert.deepEqual(found.touched, []);
  assert.deepEqual(found.blamed, []);
  assert.ok(found.turns > 100, `only ${found.turns} meetings`);
});

test('the oncoming car moves to the right, or it waits before the junction, and then it drives on', () => {
  assert.ok(found.moved > 20, `only ${found.moved} cars moved to the right`);
  assert.ok(found.waited > 5, `only ${found.waited} cars waited`);
  assert.deepEqual(found.blocked, []);
});

test('a car that makes room keeps its wheels off the kerb', () => {
  assert.deepEqual(found.onKerb, []);
});

test('two other cars that meet in a narrow junction do not drive through each other', () => {
  assert.deepEqual(found.collided, []);
  assert.deepEqual(found.stuck, []);
  assert.ok(found.pairs > 100, `only ${found.pairs} meetings`);
});
