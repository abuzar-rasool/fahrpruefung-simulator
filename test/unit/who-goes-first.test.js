import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { EX, rowCheck } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { RIDER, TR, mkVeh, navInfo, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { DT, putCar, useTown } from '../helpers/district.js';

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const along = (p, q) => p.d.x * q.d.x + p.d.z * q.d.z;
const across = (p, q) => p.d.x * q.d.z - p.d.z * q.d.x;
const laneBefore = (c) => c.lead || c.in.lane[c.inIdx];
const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI && laneBefore(c).len > 12;
const noPriority = ({ node: n, in: e }) => n.type === 'rvl' || ![...n.prio, ...n.stop].includes(e.id);
const comesFlatFromTheRight = (left, o) => along(left.ai, o.ai) < -0.7 && across(left.ai, o.ai) > 0.5;
const straightAhead = (c) =>
  c.node.arms.filter((arm) => arm !== c.ai).sort((p, q) => along(p, c.ai) - along(q, c.ai))[0];
const onOneStreet = (left, o) => straightAhead(o) === left.ai && left.out !== o.in;

const flatMeetings = () =>
  MAP.nodeList
    .filter((n) => n.type === 'rvl' || n.type === 'prio')
    .flatMap((n) => {
      const ways = n.conns.filter((c) => isOpen(c) && noPriority(c));
      return ways
        .filter((c) => c.turn === 'left')
        .flatMap((left) =>
          ways
            .filter((o) => o.turn !== 'left' && !!n.cr[`${left.id}|${o.id}`] && comesFlatFromTheRight(left, o))
            .map((o) => (onOneStreet(left, o) ? { first: o, second: left } : { first: left, second: o })),
        );
    });

function everyMeeting(check) {
  let met = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const { first, second } of flatMeetings()) {
      met++;
      check(first, second, `${id} ${first.id} before ${second.id}`);
    }
  }
  assert.ok(met > CITIES.length, `only ${met} places`);
}

function carBefore(c, metres) {
  const w = mkVeh('car');
  placeOnLane(w, c.in, c.inIdx, 5);
  const poly = laneBefore(c);
  const s = poly.len - w.len / 2 - metres;
  return Object.assign(w, { poly, s, ...poly.at(s), next: c, v: 0, aggr: false, v0f: 1 });
}

function secondsToDriveOff(cars, learner = null) {
  if (learner) putCar(learner.in, learner.inIdx, 1);
  Object.assign(TR, { density: 0, veh: cars, peds: [], player: learner && P, time: 100 });
  const [first] = cars;
  let halts = 0;
  let rolls = false;
  for (let t = 0; t < 20; t += DT) {
    TR.time += DT;
    if (learner) Object.assign(P, { apConn: learner, waitT: (P.waitT || 0) + DT });
    for (const w of cars) navInfo(w);
    for (const w of cars) stepVeh(w, DT);
    if (first.conn) return { seconds: t, halts };
    if (rolls && first.v < 0.05) halts++;
    rolls = first.v > (rolls ? 0.05 : 0.4);
  }
  return { seconds: Infinity, halts };
}

test('two cars at a junction never both have to give way', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const both = MAP.nodeList.flatMap((n) =>
      (n.conns || []).flatMap((a) =>
        n.conns.filter((b) => a.id < b.id && yieldsTo(a, b) && yieldsTo(b, a)).map((b) => `${a.id} and ${b.id}`),
      ),
    );
    assert.deepEqual(both, [], id);
  }
});

test('where streets meet at a flat angle, a car from the right goes first and a left-turner waits for oncoming cars', () => {
  everyMeeting((first, second, place) => {
    assert.ok(yieldsTo(second, first), `${place}: the second does not wait`);
    assert.ok(!yieldsTo(first, second), `${place}: the first waits`);
  });
});

test('of two cars that meet at a flat angle one drives off at once', () => {
  everyMeeting((first, second, place) => {
    const { seconds } = secondsToDriveOff([carBefore(first, 1), carBefore(second, 1)]);
    assert.ok(seconds < 3, `${place}: ${seconds.toFixed(1)} s`);
  });
});

test('a car that goes before the learner does not stop again and again while a third car waits for the learner', () => {
  let met = 0;
  everyMeeting((first, second, place) => {
    const third = first.node.conns.find(
      (c) => isOpen(c) && ![first.in, second.in].includes(c.in) && yieldsTo(c, second),
    );
    if (!third) return;
    met++;
    const { seconds, halts } = secondsToDriveOff([carBefore(first, 1), carBefore(third, 1)], second);
    assert.ok(seconds < 12 && !halts, `${place}, third ${third.id}: ${seconds.toFixed(1)} s, ${halts} halts`);
  });
  assert.ok(met > 3, `only ${met} places with a third car`);
});

const wayFrom = (n, from, to) => n.conns.find((c) => isOpen(c) && c.ai === from && c.ao === to);
function ringOfFour(n) {
  const [own] = n.arms;
  const right = n.arms.find((o) => across(own, o) < -0.7);
  const left = n.arms.find((o) => across(own, o) > 0.7);
  const ahead = n.arms.find((o) => along(own, o) < -0.7);
  if (!right || !left || !ahead) return null;
  const pairs = { learner: [own, left], right: [right, left], left: [left, right], rider: [ahead, right] };
  const ways = Object.entries({ ...pairs, behind: [ahead, left] }).map(([who, arms]) => [who, wayFrom(n, ...arms)]);
  return ways.every(([, way]) => way) ? Object.fromEntries(ways) : null;
}
function riderBefore(c, metres) {
  const w = Object.assign(mkVeh('bike'), { carLane: true, lo: RIDER.lane, vb: 4.6 });
  placeOnLane(w, c.in, c.inIdx, 5);
  const poly = laneBefore(c);
  return Object.assign(w, { poly, s: poly.len - w.len / 2 - metres, next: c, v: 0 });
}
function allDriveOff(waiting, learner, seconds) {
  putCar(learner.in, learner.inIdx, 0.5);
  Object.assign(TR, { density: 0, veh: waiting, player: P, time: 100 });
  const left = new Set(waiting);
  for (let t = 0; t < seconds && left.size; t += DT) {
    TR.time += DT;
    Object.assign(P, { apConn: learner, waitT: (P.waitT || 0) + DT });
    for (const w of TR.veh) navInfo(w);
    for (const w of TR.veh) stepVeh(w, DT);
    for (const w of left) if (w.lastConn?.node === learner.node) left.delete(w);
  }
  return left.size;
}

test('where a car or cyclist waits on each of four sides, somebody starts, also with more of them behind', () => {
  let met = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const rings = MAP.nodeList.filter((n) => n.type === 'rvl' && n.arms.length === 4).map(ringOfFour);
    for (const { learner, right, left, rider, behind } of rings.filter(Boolean).slice(0, 8)) {
      met++;
      const queue = [riderBefore(rider, 0.6), carBefore(behind, 3.6), riderBefore(behind, 10)];
      const stuck = allDriveOff([carBefore(right, 1), carBefore(left, 1), ...queue], learner, 60);
      assert.equal(stuck, 0, `${id} ${learner.node.id}: ${stuck} still wait after a minute`);
    }
  }
  assert.ok(met > CITIES.length, `only ${met} junctions`);
});

test('at a flat angle the examiner blames the learner only for taking the way of the car that goes first', () => {
  const blamed = (own, other) => {
    const [from, to] = own.node.cr[`${own.id}|${other.id}`];
    const s = (from + to) / 2;
    const { x, z } = other.poly.at(s);
    const place = own.poly.project(x, z).s;
    const { dx, dz } = own.poly.at(place);
    putCar(own.in, own.inIdx, 1);
    Object.assign(P, { x, z, h: Math.atan2(dz, dx), s: place, v: 1, yawRate: 0, conn: own, apNode: null });
    P.jx = { node: own.node, inEdge: own.in };
    const w = Object.assign(mkVeh('car'), { jn: own.node, conn: other, poly: other.poly, apNode: null });
    TR.veh = [Object.assign(w, { s: Math.max(0, s - 4), v: 6 })];
    for (const v of [0, 1]) {
      P.v = v;
      rowCheck();
    }
    return EX.faults.map((f) => f.code);
  };
  everyMeeting((first, second, place) => {
    assert.deepEqual(blamed(first, second), [], `${place}: the learner goes first`);
    assert.deepEqual(blamed(second, first), ['row'], `${place}: the learner must wait`);
  });
});
