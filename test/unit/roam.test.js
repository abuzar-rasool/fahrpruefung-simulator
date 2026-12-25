import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START } from '../../js/core/map.js';
import { levelAt } from '../../js/core/levels.js';
import { stepsBack } from '../../js/core/open-roads.js';
import { onRing } from '../../js/core/roundabouts.js';
import { SIM } from '../../js/core/state.js';
import { hyp, mulberry32, setRng } from '../../js/core/util.js';
import { driveStep, jumpToSpot, recoverCar, startSimDrive } from '../../js/sim/drive.js';
import { AP } from '../../js/sim/autopilot.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import {
  directionName,
  neighbourSpot,
  roamSpot,
  spotStillThere,
  startDirections,
  turnedSpot,
} from '../../js/sim/roam.js';
import { discoverSpots, mapBounds } from '../../js/sim/spots.js';
import { TR } from '../../js/sim/traffic.js';
import { DISTRICTS, DT, useTown } from '../helpers/district.js';
import { town } from '../helpers/game.js';
import { demoFrom } from '../helpers/topic-drive.js';

function useBoxTown(seed) {
  Object.assign(MAP, { town: 'auto', city: false, cityOnly: false, built: false });
  town(seed);
}
const middleOf = (e) => e.poly.at(e.len / 2);
const spotOn = (e, options) => roamSpot(MAP, middleOf(e).x, middleOf(e).z, options);
const roads = (fits) => MAP.edgeList.filter((e) => startDirections(MAP, e).length && fits(e));
const sample = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

function drivesFree(spot, seed = 1) {
  Object.assign(SIM, { mode: 'free', help: true, lesson: null });
  setRng(mulberry32(seed));
  startSimDrive('free', true, spot);
}

test('a drive that is asked for on a street begins on another part of it, not on the street beside it', () => {
  useTown('offenbach');
  const startsNear = (e) => (o) =>
    o.street === e.street && startDirections(MAP, o).length && o.poly.project(middleOf(e).x, middleOf(e).z).dist < 200;
  const crossedAt = ({ x, z }, e) =>
    MAP.edgeList.some((o) => o.street !== e.street && o.poly.project(x, z).dist < Math.max(8, o.hw));
  const asked = MAP.edgeList.filter((e) => e.street && !startDirections(MAP, e).length && !crossedAt(middleOf(e), e));
  const beside = asked.filter((e) => MAP.edgeList.some(startsNear(e)) && spotOn(e).de.split(', ')[0] !== e.street);
  assert.ok(beside.length > 5, `${beside.length} streets`);
  for (const e of beside) {
    const { edgeId } = spotOn(e, { keepStreet: true });
    assert.equal(MAP.edges[edgeId].street, e.street, e.id);
  }
  const alone = asked.find((e) => !MAP.edgeList.some((o) => o.street === e.street && startDirections(MAP, o).length));
  assert.deepEqual(spotOn(alone, { keepStreet: true }), spotOn(alone), 'nobody can start on it: next to it');
});

for (const where of ['offenbach', ...DISTRICTS, 7])
  test(`a click anywhere in ${where} starts the car in the right-hand lane of a street that leads on`, () => {
    if (typeof where === 'number') useBoxTown(where);
    else useTown(where);
    const b = mapBounds(MAP);
    const random = mulberry32(3);
    for (let i = 0; i < 15; i++) {
      const x = b.minX + random() * (b.maxX - b.minX);
      const z = b.minZ + random() * (b.maxZ - b.minZ);
      const spot = roamSpot(MAP, x, z, { heading: random() * 6 });
      const e = MAP.edges[spot.edgeId];
      const name = `${spot.de} (${e.id})`;
      assert.ok(!['motorway', 'ramp'].includes(e.kind) && !e.closure && !e.private && !onRing(e), name);
      const lane = e.lane[spot.dir];
      assert.ok(spot.s >= 6 && lane.len - spot.s >= 12 - 1e-6, `${name} keeps away from the junction`);
      const side = e.poly.project(spot.x, spot.z).d * (spot.dir ? -1 : 1);
      assert.ok(e.oneway || side > 0.5, `${name} is on the right: ${side}`);
      drivesFree(spot, i);
      const level = levelAt(e, e.poly.project(P.x, P.z).s);
      assert.deepEqual([P.e.id, P.dir, !!P.jx, P.v, P.level], [e.id, spot.dir, false, 0, level], name);
      const others = [...TR.veh, ...TR.peds].filter((w) => hyp(w.x - P.x, w.z - P.z) < 10);
      assert.equal(others.map((w) => w.type || 'person').join(), '', name);
      for (let k = 0; k < 60; k++) driveStep(DT, {}, null);
      assert.deepEqual([EX.crash?.de, P.v, SIM.offroad], [undefined, 0, false], name);
    }
  });

test('a start on a bridge and the way back onto the road stay on the bridge', () => {
  useTown('offenbach');
  const e = Object.values(MAP.edges).find((q) => q.street === 'Walter-Spiller-Brücke' && levelAt(q, q.len / 2) > 0);
  drivesFree(spotOn(e));
  assert.deepEqual([P.e.id, P.level], [e.id, levelAt(e, P.es)]);
  recoverCar();
  assert.deepEqual([P.e.id, P.level], [e.id, levelAt(e, P.es)]);
  assert.ok(P.level > 0);
});

test('nobody starts on a zebra crossing or on the rails, not even on a short street', () => {
  for (const id of ['offenbach', 'frankfurt']) {
    useTown(id);
    for (const e of MAP.edgeList) {
      const marks = [e.zebra, e.rail].filter((at) => at != null).map((at) => e.poly.at(at));
      if (!marks.length) continue;
      for (const dir of startDirections(MAP, e)) {
        const lane = e.lane[dir];
        const gap = (q) => Math.min(...marks.map((m) => hyp(m.x - q.x, m.z - q.z)));
        const room = Math.max(gap(lane.at(6)), gap(lane.at(lane.len - 12)));
        for (const { x, z, dx, dz } of [lane.at(6), ...marks, lane.at(lane.len - 12)]) {
          const spot = roamSpot(MAP, x, z, { heading: Math.atan2(dz, dx) });
          if (spot.edgeId === e.id && spot.dir === dir)
            assert.ok(gap(spot) >= Math.min(8, room - 2), `${e.street} (${e.id}): ${gap(spot)} of ${room} m`);
        }
      }
    }
  }
});

test('the way back from the edge of the map ends at the height of the street it leads to', () => {
  const backTo = (from, to, idx) => {
    drivesFree({ ...from, roam: true });
    Object.assign(EX, { back: { e: to.id, idx, plan: [] }, edgeSaid: EX.t - 10 });
    P.hand = false;
    let moved = false;
    for (let k = 0; k < 900 && !moved; k++) {
      const { x, z } = P;
      driveStep(DT, { gas: true }, null);
      moved = hyp(P.x - x, P.z - z) > 50;
    }
    assert.deepEqual([P.e?.id, P.level], [to.id, levelAt(to, P.es)], to.street);
    return P.level;
  };
  useTown('frankfurt-rebstock');
  assert.equal(backTo({ edgeId: 'q175', dir: 1, s: 20 }, MAP.edges.q46, 1), 0, 'from a bridge down to a street');
  useTown('offenbach');
  const lost = MAP.edgeList.find((e) => e.nb.type === 'portal' && e.lane[0].len > 60 && !e.levels);
  assert.equal(backTo({ edgeId: lost.id, dir: 0, s: 10 }, MAP.edges.q3157, 0), -1, 'into an underpass');
});

test('a street picked while the picture fades at the edge of the map is not left again', () => {
  useTown('offenbach');
  const lost = MAP.edgeList.find((e) => e.nb.type === 'portal' && e.lane[0].len > 60 && !e.levels);
  drivesFree({ edgeId: lost.id, dir: 0, s: 10, roam: true });
  P.hand = false;
  for (let k = 0; k < 900 && !EX.fade; k++) driveStep(DT, { gas: true }, null);
  assert.equal(EX.fade.at, null, 'the picture is still going dark');
  jumpToSpot(discoverSpots(MAP, START).find((s) => s.id === 'rvl'));
  const { x, z } = P;
  for (let k = 0; k < 2 / DT; k++) driveStep(DT, {}, null);
  assert.ok(hyp(P.x - x, P.z - z) < 6);
});

test('at the edge of the map the car is moved once, not turned round first, and the demo drives on', () => {
  useTown('frankfurt');
  const lastRoad = { edgeId: 'q521', dir: 0, s: 2 };
  for (const demo of [false, true]) {
    drivesFree({ ...lastRoad, roam: true });
    if (demo) {
      demoFrom(lastRoad);
      AP.g.v = 8;
    }
    Object.assign(EX, { back: { e: 'q520', idx: 1, plan: [] } });
    P.hand = false;
    const said = [];
    EX.onSay = (de) => said.push(de);
    let moves = 0;
    for (let k = 0; k < 12 / DT; k++) {
      const { x, z } = P;
      driveStep(DT, { gas: P.v < 8 && !moves, keySteer: false }, null);
      if (hyp(P.x - x, P.z - z) > 3) moves++;
    }
    assert.equal(AP.on, demo);
    AP.on = false;
    assert.equal(moves, 1);
    assert.equal(said.at(-1), 'Wir fahren hier weiter.');
    assert.ok(said.includes('Gleich endet die Karte.'), said.join(' '));
    assert.equal(said.filter((line) => /gewendet|wenden|raus/.test(line)).length, 0, said.join(' '));
  }
});

test('the learner chooses the way on a two-way street and never against a one-way street', () => {
  useTown('offenbach');
  const twoWay = sample(
    roads((e) => !e.oneway && startDirections(MAP, e).length === 2),
    12,
  );
  for (const e of twoWay) {
    const spot = spotOn(e);
    const turned = turnedSpot(MAP, spot);
    assert.deepEqual([turned.edgeId, turned.dir], [spot.edgeId, 1 - spot.dir], e.street);
    assert.ok(Math.cos(turned.h - spot.h) < 0.5, e.street);
    assert.equal(turnedSpot(MAP, turned).dir, spot.dir);
  }
  const oneWay = sample(
    roads((e) => e.oneway),
    12,
  );
  for (const e of oneWay)
    for (const heading of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const spot = spotOn(e, { heading });
      if (!MAP.edges[spot.edgeId].oneway) continue;
      assert.deepEqual([spot.dir, spot.turnable, spot.oneway], [0, false, true], e.street);
      assert.ok(turnedSpot(MAP, spot) === spot);
      const free = spotOn(twoWay[0], { heading: spot.h });
      assert.equal(free.turnable, true, 'another street frees the choice again');
    }
});

test('a click on one half of a wide street takes the lane of that half, a coarse click keeps the direction', () => {
  useTown('offenbach');
  const e = roads((q) => !q.oneway && q.len > 80 && startDirections(MAP, q).length === 2)[0];
  const q = middleOf(e);
  const click = (right, options) => roamSpot(MAP, q.x - q.dz * right, q.z + q.dx * right, options);
  const along = Math.atan2(q.dz, q.dx);
  assert.equal(click(2, { precision: 1, heading: along + Math.PI }).dir, 0);
  assert.equal(click(-2, { precision: 1, heading: along }).dir, 1);
  assert.equal(click(-2, { precision: 10, heading: along }).dir, 0);
  assert.equal(click(2, { precision: 10, heading: along + Math.PI }).dir, 1);
});

test('nobody starts towards the edge of the map, but a dead end where the car is turned round is fine', () => {
  useTown('offenbach');
  const ends = (e, dir) => (dir ? e.na : e.nb).type;
  const lost = MAP.edgeList.filter((e) => ends(e, 0) === 'portal' && stepsBack(MAP, e, 0) === Infinity);
  assert.ok(lost.length > 10);
  for (const e of lost) assert.ok(!startDirections(MAP, e).includes(0), e.id);
  assert.ok(roads((e) => ends(e, 0) === 'deadend' && startDirections(MAP, e).includes(0)).length > 50);
});

test('the direction is told by the next named cross street, and by the compass where there is none', () => {
  const node = () => ({ arms: [] });
  const [a, b, c] = [node(), node(), node()];
  const road = (street, na, nb, kind = 'town') => {
    const e = { street, na, nb, len: 100, kind };
    na.arms.push({ e });
    nb.arms.push({ e });
    return e;
  };
  const main = road('Bieberer Straße', a, b);
  road('Hessenring', b, c);
  assert.deepEqual(directionName(main, 0, 40, 0), [
    'Bieberer Straße, Richtung Hessenring',
    'Bieberer Straße, towards Hessenring',
  ]);
  assert.deepEqual(directionName(main, 1, 40, Math.PI), [
    'Bieberer Straße, Richtung Westen',
    'Bieberer Straße, heading west',
  ]);
  const nameless = road('', node(), node(), 'zone');
  assert.deepEqual(directionName(nameless, 0, 0, -Math.PI / 2), [
    'Tempo-30-Zone, Richtung Norden',
    '30 zone, heading north',
  ]);
});

test('the last start is only used again while the street is still there', () => {
  useTown('offenbach');
  const spot = spotOn(MAP.edges[START.edge]);
  assert.equal(spotStillThere(MAP, spot), true);
  assert.equal(spotStillThere(MAP, { ...spot, x: spot.x + 5 }), false);
  useBoxTown(7);
  assert.equal(spotStillThere(MAP, spot), false);
});

test('the arrow keys move the start over the map', () => {
  useTown('frankfurt');
  const spot = spotOn(MAP.edges[START.edge]);
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const next = neighbourSpot(MAP, spot, dx, dz, 45);
    assert.ok((next.x - spot.x) * dx + (next.z - spot.z) * dz > 10, `${dx} ${dz}`);
  }
});

const DIRECTIONS = /Bitte|Danach|Ausfahrt|Weg an/;

for (const where of ['offenbach', 'frankfurt', 7])
  test(`three minutes of free roam in ${where} go by without a single direction`, () => {
    if (typeof where === 'number') useBoxTown(where);
    else useTown(where);
    const spot = spotOn(MAP.edges[START.edge]);
    drivesFree(spot);
    demoFrom(spot);
    const said = [];
    EX.onSay = (de) => said.push(de);
    let planned = 0;
    for (let k = 0; k < 180 / DT && !EX.crash; k++) {
      driveStep(DT, { keySteer: false }, null);
      planned += EX.plan.length;
    }
    AP.on = false;
    assert.equal(EX.crash?.de, undefined);
    assert.ok(EX.dist > 300, `${EX.dist} m`);
    assert.equal(planned, 0);
    assert.deepEqual(
      said.filter((line) => DIRECTIONS.test(line)),
      [],
    );
  });

test('free roam still points out mistakes and promises no way after a crash', () => {
  useTown('offenbach');
  const spot = roads((e) => e.zone && !e.vb && e.len > 150)
    .map((e) => spotOn(e))
    .find((s) => MAP.edges[s.edgeId].lane[s.dir].len - s.s > 60);
  drivesFree(spot);
  const said = [];
  EX.onSay = (de) => said.push(de);
  Object.assign(P, { v: 17, sv: 17, hand: false });
  for (let k = 0; k < 150; k++) driveStep(DT, { gas: true }, null);
  assert.ok(
    EX.faults.some((f) => f.code.startsWith('speed')),
    EX.faults.map((f) => f.code).join(),
  );
  recoverCar();
  assert.equal(said.at(-1), 'Wir fahren hier weiter.');
  const lesson = discoverSpots(MAP, START).find((s) => s.id === 'rvl');
  jumpToSpot(lesson);
  assert.equal(EX.roam, false, 'the other practice places keep their directions');
  jumpToSpot(spot);
  assert.deepEqual([EX.roam, P.e.id, P.dir, P.v], [true, spot.edgeId, spot.dir, 0]);
});
