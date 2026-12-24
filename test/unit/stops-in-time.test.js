import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { contactTime } from '../../js/sim/contact.js';
import { P, playerReset } from '../../js/sim/player.js';
import {
  TR,
  endNode,
  mkVeh,
  navInfo,
  placeOnLane,
  stepVeh,
  trafficInit,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

const DT = 1 / 60;
const SHORT = 14;
const HARD = 6;
const PLACES = 4;
const STARTS = 14;
const WAITS_BEFORE = 1.8;
const SPARE = 0.6;

const laneTo = (c) => c.lead || c.appr || c.in.lane[c.inIdx];
const laneAfter = (c) => c.out.lane[c.outIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI && !c.in.narrow && !c.out.narrow;
const speedOn = (e) => ms(Math.min(e.limit, 50));
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

function emptyStreets(id) {
  realTown(id);
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], player: null, time: 0 });
}

function comingTo(c, toLine, v) {
  const car = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(car, c.in, c.inIdx, 1);
  const poly = laneTo(c);
  return Object.assign(car, { next: c, after: null, poly, s: poly.len - toLine - car.len / 2, v });
}

function step(cars) {
  TR.time += DT;
  for (const car of cars) {
    navInfo(car);
    stepVeh(car, DT);
  }
}

function learnerStandsOn(lane, s) {
  const { x, z, dx, dz } = lane.at(s);
  playerReset(x, z, Math.atan2(dz, dx), 0);
  P.e = null;
  updatePlayerNav(P);
  TR.player = P;
}

const beyondShortStreets = () =>
  MAP.nodeList
    .flatMap((n) => n.conns || [])
    .filter((c) => isOpen(c) && c.turn === 'straight' && laneAfter(c).len < SHORT && c.in.lane[c.inIdx].len > 45)
    .flatMap((c) => {
      const n = endNode(c.out, c.outIdx);
      const goesOn = n.type === 'pass' ? n.connMap[c.out.id] : [];
      return goesOn.filter((c2) => isOpen(c2) && laneAfter(c2).len > 4).map((c2) => [c, c2]);
    });

for (const { id } of CITIES)
  test(`${id}: a car stops softly for the learner who stands beyond a short street`, () => {
    emptyStreets(id);
    const places = beyondShortStreets();
    assert.ok(places.length, 'no short street');
    for (const [c, c2] of places) {
      learnerStandsOn(laneAfter(c2), 3.5);
      const car = Object.assign(comingTo(c, 33, speedOn(c.in)), { commit: true });
      Object.assign(car, { after: { e: c.out, idx: c.outIdx, c: c2 }, aheadFor: c, ahead: c2.appr || c2.lead || null });
      for (let t = 0; t < 14; t += DT) {
        step([car]);
        assert.equal(contactTime(P, car), Infinity, `${c.id}, ${c2.id}: drives into the learner`);
        assert.ok(car.acc > -HARD, `${c.id}, ${c2.id}: brakes with ${(-car.acc).toFixed(1)} m/s²`);
      }
    }
  });

function givesWayAt() {
  return MAP.nodeList
    .filter((n) => ['prio', 'rvl'].includes(n.type) && !n.stop.length)
    .flatMap((n) => {
      const ways = n.conns.filter(isOpen);
      const first = ways.filter((o) => o.turn === 'straight' && laneTo(o).len > 90);
      const meets = (c, o) => o.in !== c.in && yieldsTo(c, o) && n.cr[c.id + '|' + o.id];
      return ways.flatMap((c) => first.filter((o) => laneTo(c).len > 35 && meets(c, o)).map((o) => [c, o]));
    });
}

function meet(c, o, seconds) {
  if (speedOn(o.in) * seconds > laneTo(o).len - 8) return null;
  const waits = comingTo(c, STARTS, 6.5);
  const other = comingTo(o, speedOn(o.in) * seconds, speedOn(o.in));
  TR.veh = [waits, other];
  const seen = { touched: false, hardest: 0, stands: null };
  for (let t = 0; t < 10; t += DT) {
    step(TR.veh);
    seen.hardest = Math.max(seen.hardest, -waits.acc);
    if (waits.v < 0.05 && waits.next === c) seen.stands ??= waits.apDist;
    seen.touched ||= contactTime(waits, other) < Infinity;
  }
  return seen;
}

for (const { id } of CITIES)
  test(`${id}: a car that finds out late that it must wait is through in time or stops before its line`, () => {
    emptyStreets(id);
    let met = 0;
    for (const [c, o] of evenly(givesWayAt(), PLACES))
      for (let seconds = 6; seconds <= 9; seconds += 0.25) {
        const seen = meet(c, o, seconds);
        if (!seen) continue;
        met++;
        const name = `${c.id}, the other one on ${o.id} is ${seconds} s away`;
        assert.ok(!seen.touched, `${name}: they touch`);
        assert.ok(seen.hardest < HARD, `${name}: brakes with ${seen.hardest.toFixed(1)} m/s²`);
        const least = WAITS_BEFORE + (c.back || 0) - SPARE;
        assert.ok(seen.stands == null || seen.stands > least, `${name}: stands ${seen.stands?.toFixed(1)} m before it`);
      }
    assert.ok(met > 20, `only ${met} meetings`);
  });
