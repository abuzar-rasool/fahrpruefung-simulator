import test from 'node:test';
import assert from 'node:assert/strict';
import { roadSeconds } from '../../js/core/exam-route.js';
import { MAP } from '../../js/core/map.js';
import { Poly, kmh, ms } from '../../js/core/util.js';
import { BEND, bendsOf, paceBeforeBends, secondsOver } from '../../js/core/bends.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, placeOnLane, stepVeh, trafficInit } from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

const DT = 1 / 60;
const STREET = 'Dietzenbacher Straße';

function emptyStreets(id) {
  realTown(id, 1);
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], trams: [], bus: null, player: null, time: 0 });
}

function carOn(e, idx, s, props = {}) {
  const v = mkVeh('car');
  Object.assign(v, { aggr: false, v0f: 0.93, ...props });
  placeOnLane(v, e, idx, s);
  v.v = ms(e.limit) * 0.9;
  return v;
}

function driveAlong(cars, until) {
  const log = [];
  TR.veh = cars;
  while (!until() && TR.time < 600) {
    for (const v of cars) stepVeh(v, DT);
    TR.time += DT;
    log.push(cars.map(({ s, v, acc, conn, e, waiting }) => ({ s, v, acc, conn, e, waiting })));
  }
  return log;
}

const longStreet = () =>
  MAP.edgeList.filter((e) => e.street === STREET && e.limit === 70).sort((a, b) => b.len - a.len)[0];

const line = (...points) => new Poly(points.map(([x, z]) => ({ x, z })));
const corner = line([0, 0], [500, 0], [503, 1], [505, 3], [506, 6], [506, 500]);

test('a tight bend slows a car only close to the bend', () => {
  const [first] = bendsOf(corner);
  assert.ok(first.from > 480 && first.from < 500, `${first.from}`);
  assert.ok(paceBeforeBends(corner, 100, BEND.car) > ms(110));
  assert.ok(kmh(paceBeforeBends(corner, 502, BEND.car)) < 20);
  assert.equal(paceBeforeBends(corner, 530, BEND.car), Infinity);
});

test('braking for a bend is gentle and begins early enough', () => {
  for (let s = 0; s < 485; s += 5) {
    const [now, then] = [s, s + 5].map((at) => paceBeforeBends(corner, at, BEND.car));
    assert.ok((now * now - then * then) / 10 < 2.3, `at ${s} m`);
  }
});

test('a car sees a bend that begins behind the end of its street', () => {
  const bend = line([0, 0], [4, 0], [7, 3], [8, 7], [8, 200]);
  const [far, near, there] = [80, 5, 0].map((metres) => paceBeforeBends(bend, 0, BEND.car, metres));
  assert.ok(there < 6 && there < near && near < 8 && near < far, `${there} ${near} ${far}`);
});

test('the time over a street counts the slow part, and parts add up to the whole', () => {
  const top = ms(50);
  const whole = secondsOver(corner, top, BEND.car);
  assert.ok(whole > corner.len / top + 3 && whole < corner.len / top + 15, `${whole}`);
  const parts = secondsOver(corner, top, BEND.car, 0, 300) + secondsOver(corner, top, BEND.car, 300);
  assert.ok(Math.abs(parts - whole) < 1e-6);
  assert.equal(secondsOver(line([0, 0], [300, 0]), 10, BEND.car), 30);
});

test('cars and the demo drive go near the limit on a long street with one tight bend, as planned', () => {
  emptyStreets('offenbach');
  const e = longStreet();
  assert.ok(e.len > 1000 && kmh(e.vcap) < 50, 'the street has a tight bend');
  for (const isGhost of [false, true]) {
    TR.time = 0;
    const v = carOn(e, 0, 1, { isGhost });
    const end = v.poly.len - 80;
    driveAlong([v], () => v.s >= end);
    const mean = v.s / TR.time;
    assert.ok(kmh(mean) > 0.82 * e.limit, `${kmh(mean).toFixed(0)} km/h`);
    const planned = e.len / roadSeconds(e);
    assert.ok(Math.abs(mean / planned - 1) < 0.1, `planned ${kmh(planned).toFixed(0)} km/h`);
  }
});

const fastestIn = (bend) => Math.sqrt((BEND.car * 10) / bend.turn);
const isStreet = (e) => !e.noAI && !e.private && !e.dead && e.limit >= 30;

test('the bend itself is still driven slowly', () => {
  emptyStreets('offenbach');
  const sharp = MAP.edgeList
    .filter((e) => e.lane[0] && isStreet(e))
    .map((e) => ({ e, bend: bendsOf(e.lane[0]).find(({ turn }) => turn > 0.6) }))
    .filter(({ bend }) => bend && bend.from > 50);
  assert.ok(sharp.length > 5);
  for (const { e, bend } of sharp) {
    const v = carOn(e, 0, 1);
    TR.time = 0;
    const log = driveAlong([v], () => v.conn || v.s > bend.to || v.dead);
    const inside = log.map(([q]) => q).filter(({ s }) => s >= bend.from && s <= bend.to);
    for (const q of inside) assert.ok(q.v < fastestIn(bend) * 1.15, `${e.street} ${e.id}: ${kmh(q.v).toFixed(0)} km/h`);
  }
});

test('cars brake in time for a bend that begins right behind the end of their street', () => {
  emptyStreets('offenbach');
  const places = MAP.nodeList
    .filter((n) => n.type === 'pass')
    .flatMap((n) => n.conns)
    .filter((c) => !c.bike && !c.closed && isStreet(c.in) && isStreet(c.out) && c.in.lane[c.inIdx].len > 100)
    .map((c) => ({ c, bend: bendsOf(c.out.lane[c.outIdx]).find(({ turn }) => turn > 0.35) }))
    .filter(({ c, bend }) => bend && bend.from < 15 && c.in.bumps == null);
  assert.ok(places.length > 2, `${places.length} places`);
  for (const { c, bend } of places) {
    const v = carOn(c.in, c.inIdx, c.in.lane[c.inIdx].len - 90);
    Object.assign(v, { next: c, after: null });
    TR.time = 0;
    const log = driveAlong([v], () => v.dead || (v.e === c.out && !v.conn && v.s > bend.to));
    const label = `${c.in.street} ${c.id}`;
    for (const [q] of log) {
      if (q.waiting) break;
      assert.ok(q.acc > -2.5, `${label}: brakes with ${q.acc.toFixed(1)} m/s²`);
      if (q.e === c.out && !q.conn && q.s >= bend.from && q.s <= bend.to)
        assert.ok(q.v < fastestIn(bend) * 1.15, `${label}: ${kmh(q.v).toFixed(0)} km/h`);
    }
  }
});

test('no car runs into the car that brakes for the bend', () => {
  emptyStreets('offenbach');
  const e = longStreet();
  const cars = [150, 125, 100, 75].map((s) => carOn(e, 0, s, { v0f: 1 }));
  const log = driveAlong(cars, () => cars[0].conn || cars[0].s > cars[0].poly.len - 80);
  assert.ok(log.length > 1000);
  for (const now of log)
    for (let k = 1; k < now.length; k++) {
      assert.ok(
        now[k - 1].s - now[k].s > cars[k].len + 1,
        `gap ${(now[k - 1].s - now[k].s - cars[k].len).toFixed(1)} m`,
      );
      assert.ok(now[k].acc > -4, `brakes with ${now[k].acc.toFixed(1)} m/s²`);
    }
});
