import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { canPullOut, parkBus, placeBus } from '../../js/sim/local-traffic.js';
import { whoAndWhere } from '../../js/sim/right-of-way.js';
import { P, playerReset } from '../../js/sim/player.js';
import {
  TR,
  leadsOn,
  mayVanish,
  mkVeh,
  placeOnLane,
  spawnPullOut,
  trafficInit,
  trafficStep,
  updatePlayerNav,
} from '../../js/sim/traffic.js';
import { vehStyle } from '../../js/render/world.js';
import { sameCity } from '../helpers/fingerprint.js';

const DT = 1 / 60;
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function followBus() {
  sameCity(1);
  const e = MAP.edgeList.find((q) => q.bus && canPullOut(parkBus({ parked: [] }, q)));
  const lane = e.lane[parkBus({ parked: [] }, e).idx];
  const at = lane.at(Math.max(1, lane.len - 60));
  playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 0);
  trafficInit(P);
  TR.parked = TR.parked.filter((c) => c !== TR.bus);
  const bus = parkBus(TR, e);
  Object.assign(bus, { st: 'go', s: lane.len - 40, lo: bus.lane, loH: 0, v: 6 });
  placeBus(bus);
  TR.veh.length = 0;
  P.v = 0;
  return bus;
}
const busesNow = () => [...(TR.bus && TR.bus.x > -9000 ? [TR.bus] : []), ...TR.veh.filter((v) => v.type === 'bus')];

test('a bus drives on at the end of its street and does not vanish in front of the learner', () => {
  const bus = followBus();
  let last = { x: bus.x, z: bus.z, h: bus.h };
  const from = { ...last };
  for (let t = 0; t < 40; t += DT) {
    trafficStep(DT);
    const next = busesNow().sort((a, b) => apart(a, last) - apart(b, last))[0];
    assert.ok(next, `no bus after ${t.toFixed(1)} s`);
    assert.ok(apart(next, last) < 1, `the bus jumps ${apart(next, last).toFixed(1)} m after ${t.toFixed(1)} s`);
    assert.ok(Math.cos(next.h - last.h) > 0.98, `the bus turns at once after ${t.toFixed(1)} s`);
    last = { x: next.x, z: next.z, h: next.h };
  }
  assert.ok(apart(last, from) > 40, 'it left its street');
});

test('no new bus stands at a stop that the learner sees', () => {
  const bus = followBus();
  Object.assign(bus, { st: 'away', x: -9999 });
  const stop = bus.e.poly.at(bus.e.bus.s);
  Object.assign(P, { x: stop.x - stop.dx * 100, z: stop.z - stop.dz * 100, h: Math.atan2(stop.dz, stop.dx) });
  for (let t = 0; t < 70; t += 0.5) {
    trafficStep(0.5);
    assert.equal(busesNow().length, 0);
  }
});

test('a vehicle straight down the street may vanish later than one beside it', () => {
  const eye = { x: 0, z: 0, h: 0 };
  for (const [x, z, may] of [
    [280, 5, false],
    [310, 5, true],
    [-280, 5, false],
    [-310, 5, true],
    [170, 90, true],
    [30, 30, false],
  ])
    assert.equal(mayVanish(eye, x, z), may, `${x} m ahead and ${z} m beside`);
});

test('a parked car that pulls out stays the same car', () => {
  sameCity(1);
  const e = MAP.edgeList.find((q) => q.sw && !q.noAI && q.lane[0]?.len > 140 && Math.abs(q.poly.turn(0, q.len)) < 0.1);
  const q = e.lane[0].at(10);
  playerReset(q.x, q.z, Math.atan2(q.dz, q.dx), 8);
  trafficInit(P);
  const at = e.lane[0].at(50);
  const look = { type: 'car', parked: true, len: 4.3, wid: 1.8, color: 0x23406e, h: Math.atan2(at.dz, at.dx) };
  const parked = { ...look, x: at.x - at.dz * 3.1, z: at.z + at.dx * 3.1 };
  TR.parked = [parked];
  TR.veh.length = 0;
  updatePlayerNav(P);
  vehStyle(parked);
  const { _k, _c } = parked;
  const v = spawnPullOut(P);
  assert.equal(v, parked);
  assert.ok(Math.hypot(v.x - at.x + at.dz * 3.1, v.z - at.z - at.dx * 3.1) < 0.1, 'it starts where it stood');
  assert.deepEqual([v._k, v._c, v.parked, v.color], [_k, _c, false, look.color]);
  assert.ok(!TR.parked.includes(v) && TR.veh.includes(v));
});

test('a car takes the street that goes on, also when the learner comes there', () => {
  sameCity(1);
  trafficInit(null);
  const goesOn = (c) => leadsOn(c.out, c.outIdx);
  let places = 0;
  for (const e of MAP.edgeList)
    for (const idx of [0, 1]) {
      const n = idx === 0 ? e.nb : e.na;
      const ways = (e.lane[idx] && !e.noAI && n.connMap?.[e.id]) || [];
      const open = ways.filter((c) => !c.bike && !c.closed && !c.out.noAI);
      if (e.pairLink || !open.some(goesOn) || open.every(goesOn)) continue;
      places++;
      TR.learnersWay = open.filter(goesOn).map((c) => c.out);
      const v = mkVeh('car');
      placeOnLane(v, e, idx, 1);
      assert.ok(goesOn(v.next), `${e.id}: the car drives into ${v.next.out.id}, where its way ends`);
    }
  TR.learnersWay = [];
  assert.ok(places > 0);
});

test('the examiner can name every kind of vehicle that has to brake for the learner', () => {
  sameCity(1);
  const node = MAP.nodeList.find((n) => n.conns.length > 3);
  const [its, own] = node.conns;
  for (const [type, de, en] of [
    ['car', 'Ein Auto', 'a car'],
    ['bus', 'Ein Bus', 'a bus'],
    ['bike', 'Ein Radfahrer', 'a cyclist'],
  ]) {
    const words = whoAndWhere(mkVeh(type), its, own);
    assert.ok(words[0].startsWith(de) && words[1].startsWith(en), words.join(' / '));
  }
});
