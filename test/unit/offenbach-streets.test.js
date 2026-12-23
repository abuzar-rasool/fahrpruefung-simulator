import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, CITY } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { STOP_POLE } from '../../js/core/activities.js';
import { TR, endNode, mkVeh, placeOnLane, chooseNext, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import {
  BUS_SERVICE,
  CARS_PER_KM,
  RIDERS,
  canPullOut,
  carsPerKm,
  parkBus,
  serveStops,
  throughput,
} from '../../js/sim/local-traffic.js';
import { stopPlate } from '../../js/render/streetprops.js';
import { sameCity } from '../helpers/fingerprint.js';

const DT = 1 / 60;
const realPoints = (kind) => CITY.graphs.offenbach.streetPoints.filter((p) => p[0] === kind);
const nearest = (points, x, z) => Math.min(...points.map((p) => hyp(p[1] - x, p[2] - z)));
const total = (counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);

for (const seed of [7, 2, 1])
  test(`every zebra and every bus stop of Offenbach stands where a real one is, seed ${seed}`, () => {
    sameCity(seed);
    const crossings = realPoints('crossing');
    const poles = realPoints('bus');
    const zebras = MAP.edgeList.filter((e) => e.zebra != null);
    const stops = MAP.edgeList.filter((e) => e.bus);
    assert.ok(zebras.length >= 100, 'zebras: ' + zebras.length);
    assert.ok(stops.length >= 140, 'stops: ' + stops.length);
    for (const e of zebras) {
      const p = e.poly.at(e.zebra);
      const off = nearest(crossings, p.x, p.z);
      assert.ok(off < 11, `the zebra on ${e.id} is ${off.toFixed(1)} m from a real one`);
    }
    for (const e of stops) {
      const p = e.poly.at(e.bus.s + e.bus.side * STOP_POLE);
      const kerb = e.bus.side * (e.hw + 1);
      const off = nearest(poles, p.x - p.dz * kerb, p.z + p.dx * kerb);
      assert.ok(off < 16, `the stop on ${e.id} is ${off.toFixed(1)} m from a real one`);
    }
    const { placed, dropped } = MAP.info.stops;
    assert.deepEqual(placed, { crossing: zebras.length, bus: stops.length });
    assert.equal(placed.crossing + total(dropped.crossing), crossings.length);
    assert.equal(placed.bus + total(dropped.bus), poles.length);
  });

test('a stop carries its real name and its lines, and the sign shows them', () => {
  sameCity(1);
  const stops = MAP.edgeList.filter((e) => e.bus);
  const named = stops.filter((e) => e.bus.name && e.bus.lines.length);
  assert.ok(named.length > stops.length * 0.8, `${named.length} of ${stops.length} stops have a name and lines`);
  const plate = stopPlate(named[0].bus);
  assert.ok(plate.includes(named[0].bus.name) && plate.includes(String(named[0].bus.lines[0])), plate);
});

test('a counted street carries the traffic that was counted, any other street the traffic of its class', () => {
  sameCity(1);
  const counted = MAP.edgeList.filter((e) => e.perDay && CARS_PER_KM[e.kind]);
  assert.ok(counted.length > 60, 'counted streets: ' + counted.length);
  const busiest = counted.reduce((a, e) => (e.perDay > a.perDay ? e : a));
  const quietest = counted.reduce((a, e) => (e.perDay < a.perDay ? e : a));
  assert.ok(carsPerKm(busiest) > carsPerKm(quietest) * 1.5);
  const other = MAP.edgeList.find((e) => !e.perDay && e.kind === 'zone');
  assert.equal(carsPerKm(other), CARS_PER_KM.zone);
  const berliner = MAP.edgeList.filter((e) => e.street === 'Berliner Straße' && e.kind === 'main');
  assert.ok(berliner.length > 20);
  for (const e of berliner) assert.ok(carsPerKm(e) >= 3 * CARS_PER_KM.zone, e.id + ' is as quiet as a side street');
});

test('fewer cars head for a light that lets one car through per green, so its queue can clear', () => {
  sameCity(1);
  const slow = MAP.edgeList.flatMap((e) => [0, 1].filter((idx) => e.lane[idx] && throughput(e, idx) < 1).map(() => e));
  assert.ok(slow.length > 0 && slow.length < 10, 'such lights: ' + slow.length);
  assert.ok(!slow.some((e) => e.street === 'Eberhard-von-Rochow-Straße'), 'its two lights are green together');
});

test('many people cycle where the real bicycle roads are, but never more than the street can take', () => {
  sameCity(1);
  const road = MAP.edgeList.filter((e) => e.fstr && e.lane[0]).reduce((a, e) => (e.len > a.len ? e : a));
  const at = road.lane[0].at(road.lane[0].len / 2);
  playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
  trafficInit(P);
  let most = 0;
  for (let i = 0; i < 60 * 60; i++) {
    trafficStep(DT);
    most = Math.max(most, TR.veh.filter((v) => v.rider).length);
  }
  assert.ok(most >= 2 && most <= RIDERS.most, 'riders: ' + most);
});

test('a rider among the cars never picks a way that starts in the left lane, where it would block the queue', () => {
  sameCity(1);
  let seen = 0;
  for (const e of MAP.edgeList)
    for (const idx of [0, 1]) {
      if (!e.lane[idx] || e.noAI) continue;
      const ways = (endNode(e, idx).connMap?.[e.id] || []).filter((c) => !c.out.noAI && !c.closed);
      const own = ways.filter((c) => !c.far && !c.appr && !c.lead);
      if (!own.length || own.length === ways.length) continue;
      seen++;
      const v = Object.assign(mkVeh('bike'), { carLane: true });
      for (let k = 0; k < 6; k++) {
        placeOnLane(v, e, idx, 5);
        v.after = null;
        chooseNext(v);
        assert.ok(own.includes(v.next), `${e.id} to ${v.next?.out.id}`);
      }
    }
  assert.ok(seen > 5, 'streets with a second lane: ' + seen);
});

test('the bus serves the stop ahead, on the right side of either driving direction, and leaves only with room to do so', () => {
  sameCity(1);
  for (const side of [1, -1]) {
    const e = MAP.edgeList.find((q) => q.bus?.side === side);
    const lane = e.lane[side > 0 ? 0 : 1];
    const bus = parkBus({ parked: [] }, e);
    const p = lane.at(bus.s0);
    assert.ok(Math.cos(bus.h - Math.atan2(p.dz, p.dx)) > 0.95, 'the bus faces its driving direction');
    assert.ok((bus.x - p.x) * -p.dz + (bus.z - p.z) * p.dx > 0, 'the bus stands to the right of its lane');
    assert.equal(canPullOut(bus), lane.len - bus.s0 >= BUS_SERVICE.runway);
  }
  const from = MAP.edgeList.find((e) => e.bus?.side === 1 && e.bus.s > 45);
  const at = from.poly.at(from.bus.s - 40);
  playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
  trafficInit(P);
  let served = 0;
  for (const e of MAP.edgeList.filter((q) => q.bus).slice(0, 40)) {
    const q = e.poly.at(e.bus.s);
    playerReset(q.x - q.dx * 60, q.z - q.dz * 60, Math.atan2(q.dz, q.dx), 0);
    for (let i = 0; i < 60; i++) trafficStep(DT);
    const buses = TR.parked.filter((c) => c.type === 'bus');
    assert.ok(buses.length <= 1, 'one bus at a time');
    if (TR.bus) {
      served++;
      assert.ok(TR.bus.e.bus && buses[0] === TR.bus);
    }
  }
  assert.ok(served > 10, 'stops with a bus: ' + served);
});

const behind = (q, at) => (q.x - at.x) * at.dx + (q.z - at.z) * at.dz < -100;
test('no bus stands in a driving lane at its stop, and it leaves into the lane next to the kerb', () => {
  sameCity(1);
  const side = (bus, lo) => {
    const p = bus.e.lane[bus.idx].at(bus.s0);
    return Math.abs(bus.e.poly.project(p.x - p.dz * lo, p.z + p.dx * lo).d);
  };
  for (const e of MAP.edgeList.filter((q) => q.bus)) {
    const bus = parkBus({ parked: [] }, e);
    assert.ok(
      side(bus, bus.lo) > e.hw + 1.2,
      `${e.id}: the bus stands ${side(bus, bus.lo).toFixed(1)} m from the middle`,
    );
    const driving = side(bus, bus.lane);
    const room = e.hw - driving;
    assert.ok(room > 1.2 && room < e.lw + 2, `${e.id}: the bus drives ${room.toFixed(1)} m from the kerb`);
  }
});
test('a bus that still belongs to a street out of reach makes way for the next one without an error', () => {
  sameCity(1);
  const near = MAP.edgeList.find((e) => e.bus);
  const at = near.poly.at(near.bus.s);
  playerReset(at.x - at.dx * 60, at.z - at.dz * 60, Math.atan2(at.dz, at.dx), 0);
  trafficInit(P);
  const far = MAP.edgeList.find((e) => e.bus && !TR.parkBubble.edges.has(e) && behind(e.poly.at(e.bus.s), at));
  TR.parked = TR.parked.filter((c) => c !== TR.bus);
  TR.bus = null;
  TR.parkBubble.empty.clear();
  const old = parkBus(TR, far);
  serveStops(TR, P, TR.parkBubble, [near], () => 0);
  assert.notEqual(TR.bus, old);
  assert.ok(!TR.parked.includes(old), 'the old bus is gone');
});
