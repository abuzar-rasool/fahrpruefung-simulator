import test from 'node:test';
import assert from 'node:assert/strict';
import { CW } from '../../js/core/carriageway.js';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { signalSide } from '../../js/core/roundabouts.js';
import { hyp } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, bikeGapNeed } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, laneIndex, mkVeh, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { DT, putCar, useTown } from '../helpers/district.js';
import { emptyTraffic, town } from '../helpers/game.js';
import { demoFrom } from '../helpers/topic-drive.js';

const PER_CITY = 3;
const QUEUE = 8;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const turnsOf = (map) => map.nodeList.flatMap((n) => Object.values(n.connMap || {}).flat()).filter((c) => !c.bike);
const lengthOf = (c) => c.in.lane[c.inIdx].len;
const startOf = (c) => (c.inIdx === 0 ? c.in.na : c.in.nb);
const waysInto = (c) => (startOf(c).conns || []).filter((q) => !q.bike && q.out === c.in && q.outIdx === c.inIdx);
const crossesLate = (c, o) => c.node.cr[c.id + '|' + o.id]?.[0] > 8;
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

function showTheWay(ways, { v = 8, front = 45, seconds = 40, others = [], each = () => {} } = {}) {
  const [first] = ways;
  TR.density = 0;
  putCar(first.in, first.inIdx, front, v);
  EX.plan = ways.map((c) => ({ node: c.node.id, out: c.out.id, said: true, calledAt: -60 }));
  demoFrom({ dir: first.inIdx, s: lengthOf(first) - front - P.len / 2, v });
  TR.veh.push(...others);
  const last = ways.at(-1).out;
  for (let t = 0; t < seconds && !(P.e === last && !P.jx && EX.t > 1); t += DT) {
    driveStep(DT, { keySteer: false }, null);
    each();
  }
  AP.on = false;
  return EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
}

test('the demo drive signals in time when only a short street lies before the turn', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => signalSide(c) && startOf(c).type === 'pass' && lengthOf(c) < 20 && c.node.type !== 'pass')
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q]) => lengthOf(q) > 50 && !q.in.noAI);
    for (const ways of evenly(places, PER_CITY)) {
      driven++;
      const faults = showTheWay(ways);
      assert.ok(!faults.some((code) => /^ind/.test(code)), `${id} ${ways.map((c) => c.id)}: ${faults}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive signals its turn in time when the road is narrow shortly before', () => {
  let driven = 0;
  const plain = ({ in: e }) => !e.oneway && !e.noAI && !e.narrow && !e.bus && !e.lanes && e.zebra == null;
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => signalSide(c) && c.node.type !== 'pass' && !c.lead && !c.appr && !c.closed && plain(c))
      .filter((c) => c.in.len > 85 && c.in.len < 115);
    for (const c of evenly(places, 2 * PER_CITY)) {
      driven++;
      const middle = c.in.len / 2;
      c.in.narrow = { s0: middle - 12, s1: middle + 12, side: c.inIdx === 0 ? 1 : -1 };
      const faults = showTheWay([c], { v: 7, front: lengthOf(c) - 8 });
      delete c.in.narrow;
      assert.ok(!faults.some((code) => /^ind/.test(code)), `${id} ${c.id}: ${faults}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive waits before a narrow place for a car that is still turning into the street', () => {
  let driven = 0;
  const NARROW = { len: 24, fromEnd: 8, waitsBefore: 10 };
  const plain = (e) => !e.oneway && !e.noAI && !e.narrow && !e.bus && !e.lanes && e.zebra == null && !e.levels;
  const turnsIn = (c) =>
    c.node.conns.find((o) => !o.bike && !o.closed && o.out === c.in && o.outIdx !== c.inIdx && o.poly.len > 6);
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.node.type !== 'pass' && !c.lead && !c.appr && !c.closed && plain(c.in))
      .filter((c) => lengthOf(c) > 60 && lengthOf(c) < 115)
      .map((c) => [c, turnsIn(c)])
      .filter(([, o]) => o);
    for (const [c, o] of evenly(places, PER_CITY)) {
      driven++;
      const { in: e, inIdx } = c;
      const s0 = inIdx === 0 ? e.len - e.trimB - NARROW.fromEnd - NARROW.len : e.trimA + NARROW.fromEnd;
      e.narrow = { s0, s1: s0 + NARROW.len, side: inIdx === 0 ? 1 : -1 };
      const other = Object.assign(mkVeh('car'), { conn: o, poly: o.poly, v: 4, v0f: 0.6, aggr: false });
      Object.assign(other, { s: o.poly.len - 6, situation: true, ...o.poly.at(o.poly.len - 6) });
      const front = NARROW.fromEnd + NARROW.len + NARROW.waitsBefore + 10;
      const faults = showTheWay([c], { v: 7, front, seconds: 30, others: [other] });
      delete e.narrow;
      assert.ok(!faults.includes('narrow'), `${id} ${c.id}: ${faults}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive gives no misleading signal inside a junction when it changes lanes right behind it', () => {
  let driven = 0;
  const laneOn = ({ in: e, inIdx }, { x, z }) => {
    const { d } = e.poly.project(x, z);
    return laneIndex(e, inIdx, inIdx === 0 ? d : -d);
  };
  const changesLane = (c) => laneOn(c, c.lead.at(0)) !== laneOn(c, c.lead.at(Math.min(20, c.lead.len)));
  for (const { id } of CITIES) {
    useTown(id);
    const longest = turnsOf(MAP)
      .filter((c) => c.lead && c.in.lanes?.[c.inIdx]?.length > 1 && changesLane(c))
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q]) => !signalSide(q) && q.node.type !== 'pass' && lengthOf(q) > 50 && !q.in.noAI)
      .toSorted(([a], [b]) => b.poly.len - a.poly.len)
      .slice(0, PER_CITY);
    for (const ways of longest) {
      driven++;
      const faults = showTheWay(ways);
      assert.ok(!faults.some((code) => /^ind/.test(code)), `${id} ${ways.map((c) => c.id)}: ${faults}`);
    }
  }
  assert.ok(driven > 0, 'no such place');
});

test('the demo drive slows down before a sharp swerve into the next lane', () => {
  let driven = 0;
  const swerve = ({ lead }) => {
    for (let s = 2; s < lead.len - 2; s += 2) if (Math.abs(lead.turn(s - 2, s + 2)) > 0.5) return true;
    return false;
  };
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.lead && c.lead.len < 15 && swerve(c))
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q]) => lengthOf(q) > 50 && !q.in.noAI && q.turn === 'straight');
    for (const ways of evenly(places, PER_CITY)) {
      driven++;
      const faults = showTheWay(ways);
      assert.ok(!faults.includes('lat'), `${id} ${ways.map((c) => c.id)}: ${faults}`);
    }
  }
  assert.ok(driven > 0, 'no such place');
});

test('the demo drive stops behind a queue in the lane that it takes after a short street', () => {
  let driven = 0;
  const besideTheLane = ({ lead, in: e, inIdx }) => {
    const { x, z } = lead.at(QUEUE - 1.4);
    return e.lane[inIdx].project(x, z).dist > 2.1;
  };
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.lead && startOf(c).type === 'pass' && c.lead.len > QUEUE + 3 && besideTheLane(c))
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q]) => lengthOf(q) > 50 && !q.in.noAI);
    for (const ways of evenly(places, PER_CITY)) {
      const [, c] = ways;
      const waits = mkVeh('car');
      placeOnLane(waits, c.in, c.inIdx, QUEUE);
      Object.assign(waits, { next: c, after: null, poly: c.lead, s: QUEUE, situation: true, v: 0, v0f: 0 });
      let hardest = 0;
      let asPlanned = true;
      const each = () => {
        hardest = Math.min(hardest, AP.g?.acc ?? 0);
        asPlanned &&= EX.plan.some(({ out }) => out === c.out.id);
      };
      showTheWay(ways, { v: 11, front: 60, seconds: 12, others: [waits], each });
      if (!asPlanned) continue;
      driven++;
      assert.ok(hardest > -5 && !EX.crash, `${id} ${ways.map((q) => q.id)}: brakes with ${hardest.toFixed(1)} m/s²`);
    }
  }
  assert.ok(driven > 0, 'no such place');
});

const beforeShortStreets = () =>
  turnsOf(MAP)
    .filter((c) => (c.node.type === 'prio' || c.node.type === 'rvl') && c.turn === 'straight' && !c.lead && !c.appr)
    .filter((c) => c.out.lane[c.outIdx].len < 12 && lengthOf(c) > 60 && !c.in.noAI)
    .flatMap((c) =>
      turnsOf(MAP)
        .filter((q) => q.in === c.out && q.inIdx === c.outIdx && q.turn === 'straight' && q.node.type !== 'pass')
        .map((q) => [c, q]),
    );

test('the demo drive waits before a junction when the car in front comes to rest right behind it', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const [c, beyond] of evenly(beforeShortStreets(), PER_CITY)) {
      driven++;
      const [ahead, stands] = [mkVeh('car'), mkVeh('car')];
      placeOnLane(ahead, c.in, c.inIdx, lengthOf(c) - 27);
      Object.assign(ahead, { next: c, after: { e: beyond.in, idx: beyond.inIdx, c: beyond }, v: 7, situation: true });
      placeOnLane(stands, beyond.out, beyond.outIdx, 3);
      Object.assign(stands, { v: 0, v0f: 0, situation: true });
      let inside = 0;
      const each = () => (inside += P.jx?.node === c.node && P.v < 0.3 ? DT : 0);
      const faults = showTheWay([c, beyond], { v: 7, seconds: 25, others: [ahead, stands], each });
      assert.ok(inside < 1 && !faults.includes('jam'), `${id} ${c.id}: ${inside.toFixed(1)} s inside, ${faults}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive does not roll over the line when there is room beyond the junction only for a moment', () => {
  for (const { id } of CITIES) {
    useTown(id);
    for (const [c, beyond] of evenly(beforeShortStreets(), PER_CITY)) {
      const fills = mkVeh('car');
      placeOnLane(fills, c.out, c.outIdx, 2.5);
      Object.assign(fills, { next: beyond, v: 0, v0f: 0, situation: true });
      let from = null;
      const each = () => {
        const gone = EX.t > 4 && EX.t < 4.8;
        if (gone === TR.veh.includes(fills)) TR.veh = gone ? TR.veh.filter((w) => w !== fills) : [...TR.veh, fills];
        if (EX.t < 4) from = { x: P.x, z: P.z };
      };
      showTheWay([c, beyond], { v: 0, front: 1, seconds: 8, others: [fills], each });
      const rolled = hyp(P.x - from.x, P.z - from.z);
      assert.ok(rolled < 0.2, `${id} ${c.id}: rolls ${rolled.toFixed(1)} m`);
    }
  }
});

test('the demo drive does not stop dead behind the stop line when somebody stands in the junction', () => {
  let driven = 0;
  const green = (c, t) => [0, 4, 8, 12].every((k) => sigState(c.node, c.in.id, t + k, c.turn) === 'g');
  const steps = Array.from({ length: 240 }, (_, i) => i / 2);
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.node.type === 'light' && c.turn === 'straight' && lengthOf(c) > 50 && c.poly.len > 16)
      .filter((c) => !c.lead && !c.appr && !c.in.noAI && steps.some((t) => green(c, t)))
      .map((c) => [c, c.node.conns.find((o) => !o.bike && o.in !== c.in && o.out !== c.out && crossesLate(c, o))])
      .filter(([, o]) => o);
    for (const [c, o] of evenly(places, PER_CITY)) {
      driven++;
      const [from, to] = c.node.cr[o.id + '|' + c.id];
      const stands = Object.assign(mkVeh('car'), { conn: o, poly: o.poly, s: (from + to) / 2, v: 0, v0f: 0 });
      Object.assign(stands, o.poly.at(stands.s), { situation: true });
      let [before, drop] = [7, 0];
      const each = () => {
        if (P.apNode === c.node && !P.jx && P.apDist < -0.1 && !TR.veh.includes(stands)) TR.veh.push(stands);
        drop = Math.max(drop, before - P.v);
        before = P.v;
      };
      TR.time = steps.find((t) => green(c, t));
      showTheWay([c], { v: 7, front: 14, seconds: 6, each });
      assert.ok(drop < 0.2, `${id} ${c.id} and ${o.id}: ${(drop * 3.6).toFixed(0)} km/h slower in one step`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('another car lets the learner go first where two ways cross and no rule decides', () => {
  let driven = 0;
  const open = (a, b) => a.in !== b.in && !!a.node.cr[a.id + '|' + b.id] && !yieldsTo(a, b) && !yieldsTo(b, a);
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.nodeList
      .filter((n) => n.type === 'prio' || n.type === 'rvl')
      .flatMap((n) => {
        const ways = n.conns.filter((c) => !c.bike && !c.closed && lengthOf(c) > 20 && !c.in.noAI);
        return ways.flatMap((a) => ways.filter((b) => a.turn === 'left' && open(a, b)).map((b) => [a, b]));
      });
    for (const [a, b] of evenly(places, PER_CITY * 2)) {
      driven++;
      const other = mkVeh('car');
      placeOnLane(other, b.in, b.inIdx, lengthOf(b) - other.len / 2 - 0.4);
      Object.assign(other, { next: b, v: 0, aggr: false, situation: true });
      const faults = showTheWay([a], { v: 0, front: 1, seconds: 14, others: [other] });
      assert.ok(!EX.crash && !faults.includes('crash'), `${id} ${a.id} and ${b.id}: ${faults}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive stays behind a cyclist it cannot pass with enough room', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const way = turnsOf(MAP).find((c) => lengthOf(c) > 200 && c.turn === 'straight' && !c.in.oneway && !c.in.blane);
    const rider = Object.assign(mkVeh('bike'), { carLane: true, v: 4, vb: 4 });
    placeOnLane(rider, way.in, way.inIdx, lengthOf(way) - 160 + 5);
    Object.assign(rider, { carLane: true, lo: -2 });
    let passed = false;
    const each = () => {
      const along = (P.x - rider.x) * Math.cos(rider.h) + (P.z - rider.z) * Math.sin(rider.h);
      passed ||= along > 0 && hyp(P.x - rider.x, P.z - rider.z) < 6;
    };
    const { markings } = way.in;
    way.in.markings = [{ start: 0, end: 1, lines: 'double' }];
    const faults = showTheWay([way], { v: 4, front: 160, seconds: 12, others: [rider], each });
    way.in.markings = markings;
    assert.deepEqual([passed, faults.includes('bikegap')], [false, false], `${id} ${way.id}: ${faults}`);
  }
});

test('the demo drive stays behind a cyclist over two junctions close together', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.turn === 'straight' && lengthOf(c) < 14 && !c.out.noAI)
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q]) => q.turn === 'straight' && lengthOf(q) > 60 && !q.in.noAI && !q.in.blane);
    assert.ok(places.length, `${id}: no such place`);
    for (const [first, second] of evenly(places, PER_CITY)) {
      const rider = Object.assign(mkVeh('bike'), { carLane: true, v: 4, vb: 4 });
      placeOnLane(rider, first.in, first.inIdx, lengthOf(first) - 32);
      const { out: e, outIdx: idx } = first;
      Object.assign(rider, { carLane: true, lo: -2, next: first, aheadFor: first, ahead: second.appr || null });
      Object.assign(rider, { after: { e, idx, c: second } });
      let close = 0;
      const each = () => {
        const along = (rider.x - P.x) * Math.cos(P.h) + (rider.z - P.z) * Math.sin(P.h);
        const aside = (rider.z - P.z) * Math.cos(P.h) - (rider.x - P.x) * Math.sin(P.h);
        const beside = Math.abs(along) < (rider.len + P.len) / 2 && !rider.dead;
        if (beside && Math.abs(aside) - (rider.wid + P.wid) / 2 < bikeGapNeed(P.e, rider)) close += DT;
      };
      const faults = showTheWay([first, second], { v: 7, front: 45, others: [rider], each });
      const name = `${id} ${first.id}, ${second.id}`;
      assert.equal(close, 0, `${name}: too close beside the cyclist for ${close.toFixed(1)} s`);
      assert.ok(!faults.some((code) => code.startsWith('bikegap')), `${name}: ${faults}`);
    }
  }
});

function onAutobahn(own, other) {
  MAP.town = null;
  town(1);
  startSimDrive('free', true);
  demoFrom({ at: own.s, v: own.v });
  Object.assign(AP.ab, own);
  const [car] = TR.ab.filter((c) => c.dir > 0 && c.type === 'car');
  Object.assign(car, { lcT: 99, lcIntent: null, v0: other.v }, other);
  TR.ab = [car];
  return car;
}

test('the demo drive does not join the lane that a faster car is just moving to', () => {
  const s = 80;
  const joins = (ln) => {
    const own = { ph: 'acc', s: CW.accel[0] + s, d: CW.dAux, td: CW.dAux, v: 25 };
    onAutobahn(own, { ln, s: own.s - 50, d: CW.laneE[1], v: 39 });
    driveStep(DT, {}, null);
    AP.on = false;
    return AP.ab.ph === 'cruise';
  };
  town(1);
  assert.equal(joins(1), true, 'the car stays in the left lane');
  assert.equal(joins(0), false, 'the car moves to the right lane');
});

test('the demo drive does not overtake a slower car on the right', () => {
  town(1);
  const s = CW.accel[1] + 200;
  const car = onAutobahn({ s, v: 32 }, { ln: 1, s: s + 25, d: CW.laneE[1], v: 24 });
  for (let t = 0; t < 15; t += DT) {
    driveStep(DT, {}, null);
    assert.ok(car.s > AP.ab.s, `passed on the right after ${t.toFixed(1)} s`);
  }
  AP.on = false;
});

test('the demo drive brakes in the junction for a person who waits at the zebra behind it', () => {
  let found = 0;
  for (let seed = 1; seed <= 9; seed++) {
    MAP.town = null;
    emptyTraffic(seed);
    const mouth = (c) => (c.outIdx === 0 ? c.out.zebra - c.out.trimA : c.out.len - c.out.trimB - c.out.zebra);
    for (const c of turnsOf(MAP).filter((q) => q.turn === 'straight' && q.out.zebra != null && mouth(q) < 25)) {
      found++;
      const v = mkVeh('car');
      placeOnLane(v, c.in, c.inIdx, lengthOf(c) - 1);
      Object.assign(v, { isGhost: true, conn: c, next: null, poly: c.poly, s: 1, v: 10 });
      TR.peds = [{ zebra: true, e: c.out, state: 'wait' }];
      stepVeh(v, DT);
      assert.ok(v.acc < -1, `town ${seed} ${c.id}: ${v.acc.toFixed(1)}`);
    }
  }
  assert.ok(found, 'no zebra right behind a junction');
});
