import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { BIG_RING, PARK_BUBBLE, TR, setKerbCheck, sightRange, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { carAtStart, town } from '../helpers/game.js';
import { useCity } from '../helpers/fingerprint.js';

function bigTown(seed, rng = seed) {
  MAP.city = false;
  MAP.town = 'offenbach';
  town(seed);
  MAP.town = undefined;
  MAP.info.big = true;
  carAtStart();
  setRng(mulberry32(rng));
  trafficInit(P);
}

const lined = (e) => TR.parkBubble.edges.get(e) || [];
const away = (e, x, z) => e.poly.project(x, z).dist;

test('in a big town parked cars are lined only along streets within 400 m of the car', () => {
  useCity(1);
  carAtStart();
  setRng(mulberry32(1));
  trafficInit(P);
  assert.ok(TR.parkBubble.edges.size > 5);
  let cars = 0;
  for (const e of MAP.edgeList) {
    const near = away(e, P.x, P.z) <= PARK_BUBBLE.make;
    if (!near) assert.equal(lined(e).length, 0, e.id);
    for (const c of lined(e)) assert.ok(TR.parked.includes(c));
    cars += lined(e).length;
  }
  assert.ok(cars > 20, `only ${cars} parked cars`);
});

test('the parked cars of a street depend only on the town and the street, not on when the street is reached', () => {
  bigTown(1, 5);
  const first = new Map([...TR.parkBubble.edges].map(([e, cars]) => [e.id, cars]));
  bigTown(1, 99);
  for (const [e, cars] of TR.parkBubble.edges) assert.deepEqual(cars, first.get(e.id), e.id);
});

test('driving 1 km away drops the parked cars behind and lines the streets ahead', () => {
  bigTown(1);
  const before = [...TR.parkBubble.edges.keys()];
  const far = MAP.edgeList
    .filter((e) => e.kind !== 'ramp' && e.kind !== 'land')
    .map((e) => ({ e, q: e.poly.at(e.len / 2) }))
    .sort((a, b) => Math.hypot(b.q.x - P.x, b.q.z - P.z) - Math.hypot(a.q.x - P.x, a.q.z - P.z))[0];
  playerReset(far.q.x, far.q.z, 0, 0);
  TR.parkBubble.t = 0;
  trafficStep(1 / 60);
  for (const e of before)
    if (away(e, P.x, P.z) > PARK_BUBBLE.drop) {
      assert.equal(TR.parkBubble.edges.has(e), false, e.id);
      for (const c of lined(e)) assert.equal(TR.parked.includes(c), false);
    }
  assert.ok(TR.parkBubble.edges.has(far.e));
  for (const e of TR.parkBubble.edges.keys()) assert.ok(away(e, P.x, P.z) <= PARK_BUBBLE.drop, e.id);
});

test('in a big town new moving cars appear 300 to 500 m away and out of sight, and go beyond 600 m', () => {
  bigTown(2);
  TR.veh = [];
  const seen = new Set();
  for (let k = 0; k < 60 * 6; k++) {
    trafficStep(1 / 60);
    for (const v of TR.veh)
      if (v.type === 'car' && !seen.has(v)) {
        seen.add(v);
        const d = Math.hypot(v.x - P.x, v.z - P.z);
        assert.ok(d >= BIG_RING.near && d <= BIG_RING.far, `new car ${d.toFixed(0)} m away`);
        assert.ok(d >= sightRange(P, v.x, v.z), 'new car in sight');
      }
  }
  assert.ok(seen.size > 0, 'no car appeared');
  const v = TR.veh.find((w) => w.type === 'car');
  playerReset(v.x + 650, v.z, 0, 0);
  for (let k = 0; k < 60; k++) trafficStep(1 / 60);
  assert.equal(TR.veh.includes(v), false);
});

test('a town that is not big lines every street at the start, as before', () => {
  MAP.town = 'offenbach';
  town(1);
  MAP.town = undefined;
  carAtStart();
  trafficInit(P);
  assert.equal(TR.parkBubble.edges.size, 0);
  assert.ok(TR.parked.length > 500);
});

test('the kerb check of a parked car sees the cars parked just before it on the same street', () => {
  MAP.town = 'offenbach';
  town(1);
  MAP.town = undefined;
  carAtStart();
  const made = [];
  const seen = new Map();
  setKerbCheck((c) => {
    seen.set(c, TR.parked.length);
    made.push(c);
    return false;
  });
  try {
    trafficInit(P);
  } finally {
    setKerbCheck(null);
  }
  const kept = made.filter((c) => TR.parked.includes(c));
  assert.ok(kept.length > 100);
  for (let k = 1; k < kept.length; k++) assert.ok(seen.get(kept[k]) > seen.get(kept[k - 1]), `car ${k}`);
});

function bigGenerated(seed) {
  town(seed);
  MAP.info.big = true;
  carAtStart();
  setRng(mulberry32(seed));
  trafficInit(P);
}
const middle = (e) => e.poly.at(e.len / 2);

test('in a big town the bus, the bay cars and the road-works narrowing come with their street', () => {
  let tried = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    bigGenerated(seed);
    const busEdge = MAP.edgeList.find((e) => e.bus);
    const narrow = MAP.edgeList.find((e) => e.narrow && e.narrow.site);
    if (!busEdge || !narrow) continue;
    tried++;
    for (const e of [busEdge, narrow]) {
      const q = middle(e);
      playerReset(q.x, q.z, 0, 0);
      TR.parkBubble.t = 0;
      trafficStep(1 / 60);
      assert.ok(TR.parkBubble.edges.has(e), `${seed} ${e.id} not lined`);
      if (e === busEdge) assert.ok(TR.bus && TR.bus.e === e && TR.parked.includes(TR.bus));
      else assert.ok(TR.parked.some((c) => c.type === 'digger'));
    }
    const far = MAP.edgeList
      .map((e) => ({ e, q: middle(e) }))
      .filter(({ q }) => Math.hypot(q.x - middle(busEdge).x, q.z - middle(busEdge).z) > 900)[0];
    if (!far) continue;
    playerReset(far.q.x, far.q.z, 0, 0);
    TR.parkBubble.t = 0;
    trafficStep(1 / 60);
    assert.equal(TR.bus, null, 'the bus stayed although its street is far away');
  }
  assert.ok(tried > 0, 'no town with a bus stop and road works');
});

test('in a big town new bikes come from the streets 300 to 500 m away, out of sight, not from the box edge', () => {
  bigGenerated(3);
  TR.veh = [];
  const seen = new Set();
  for (let k = 0; k < 60 * 30; k++) {
    trafficStep(1 / 60);
    for (const v of TR.veh)
      if (v.type === 'bike' && !seen.has(v)) {
        seen.add(v);
        const d = Math.hypot(v.x - P.x, v.z - P.z);
        assert.ok(d >= BIG_RING.near && d <= BIG_RING.far, `new bike ${d.toFixed(0)} m away`);
        assert.ok(d >= sightRange(P, v.x, v.z), 'new bike in sight');
      }
  }
  assert.ok(seen.size > 0, 'no bike appeared');
});
