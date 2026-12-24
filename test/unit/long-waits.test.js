import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { driveStep } from '../../js/sim/drive.js';
import { AP } from '../../js/sim/autopilot.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { DT, putCar, useTown } from '../helpers/district.js';
import { demoFrom } from '../helpers/topic-drive.js';

const LONGEST = 110;
const CARS_EACH_WAY = 10;
const CAR_EVERY = 7.5;
const BEHIND = 11;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const lengthOf = (c) => c.in.lane[c.inIdx].len;
const seriousFaults = () => EX.faults.filter((f) => f.sev > 1).map((f) => f.code);
const waysInto = (e) => [e.na, e.nb].flatMap((n) => n.conns.filter((c) => c.out === e && !c.bike && !c.closed));
const onwardFrom = (c) => {
  const end = c.outIdx === 0 ? c.out.nb : c.out.na;
  return (end.connMap[c.out.id] || []).filter((q) => q.inIdx === c.outIdx && !q.bike && !q.closed && !q.out.noAI);
};

function drivesTo(c, after) {
  const w = mkVeh('car');
  placeOnLane(w, c.in, c.inIdx, lengthOf(c) - BEHIND);
  if (c.lead) {
    const s = c.lead.len - BEHIND;
    const p = c.lead.at(s);
    Object.assign(w, { poly: c.lead, s, x: p.x, z: p.z });
  }
  return Object.assign(w, { next: c, after: { e: c.out, idx: c.outIdx, c: after }, v: 0, aggr: false });
}

function keepFull(ways, sent) {
  for (const c of ways) {
    const count = sent.get(c) || 0;
    if (count === CARS_EACH_WAY) continue;
    const start = (c.lead || c.in.lane[c.inIdx]).len - BEHIND;
    if (TR.veh.some((w) => w.next === c && w.s > start - CAR_EVERY)) continue;
    const onward = onwardFrom(c);
    const w = drivesTo(c, onward[count % onward.length]);
    if (hyp(w.x - P.x, w.z - P.z) < CAR_EVERY) continue;
    sent.set(c, count + 1);
    TR.veh.push(w);
  }
}

function learnerThrough(c, others, seconds) {
  const front = c.lead ? Math.min(c.lead.len + 8, lengthOf(c) - 5) : 12;
  TR.density = 0;
  putCar(c.in, c.inIdx, front, 0);
  const next = onwardFrom(c)[0];
  EX.plan = [c, next].map((q) => ({ node: q.node.id, out: q.out.id, said: true, calledAt: -60 }));
  demoFrom({ dir: c.inIdx, s: lengthOf(c) - front - P.len / 2, v: 0 });
  const sent = new Map();
  for (let t = 0; t < seconds; t += DT) {
    keepFull(others, sent);
    driveStep(DT, { keySteer: false }, null);
    if (P.e === c.out || P.jx) return t;
  }
  return Infinity;
}

test('the learner gets into the short street between two lights although cars keep coming from every side', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.edgeList
      .filter((e) => e.pairLink)
      .flatMap((e) => {
        const ways = waysInto(e).filter(
          (c) =>
            !c.in.noAI && !c.in.pairLink && lengthOf(c) > 32 && (!c.lead || c.lead.len > 15) && onwardFrom(c).length,
        );
        return ways.map((c) => [
          c,
          ways.filter((o) => o !== c && !(o.outIdx === c.outIdx && o.in !== c.in && yieldsTo(c, o))),
        ]);
      })
      .filter(([, others]) => others.length > 1);
    for (const [c, others] of places) {
      driven++;
      const waited = learnerThrough(c, others, 2 * LONGEST);
      assert.ok(waited < LONGEST, `${id} ${c.id}: ${waited.toFixed(0)} s`);
      assert.deepEqual([...seriousFaults(), ...EX.faults.filter((f) => f.code === 'stopline')], [], `${id} ${c.id}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

const ownSide = (e) => (e.narrow.side < 0 ? 1 : 0);
const roadworks = () =>
  MAP.edgeList.filter(
    (e) => e.narrow && !e.narrow.van && !e.oneway && !e.noAI && e.len > 110 && e.lane[0] && e.lane[1],
  );

function learnerPastSite(e, seconds) {
  const idx = ownSide(e);
  const start = (idx === 0 ? e.narrow.s0 - e.trimA : e.len - e.trimB - e.narrow.s1) - 30;
  TR.density = 0;
  putCar(e, idx, e.lane[idx].len - start, 6);
  EX.plan = [];
  demoFrom({ dir: idx, s: start, v: 6 });
  let next = 0;
  for (let t = 0; t < seconds; t += DT) {
    if (t > next && !TR.veh.some((w) => w.e === e && w.idx === 1 - idx && w.s < 14)) {
      next = t + 3;
      const w = mkVeh('car');
      placeOnLane(w, e, 1 - idx, 3);
      TR.veh.push(Object.assign(w, { v: 8, aggr: false }));
    }
    driveStep(DT, { keySteer: false }, null);
    if (P.e !== e || (idx === 0 ? P.es > e.narrow.s1 : P.es < e.narrow.s0)) return t;
  }
  return Infinity;
}

test('an oncoming car lets the learner through after a while at a building site or a narrow road', () => {
  let driven = 0;
  for (const { id } of CITIES)
    for (const seed of [1, 2, 3, 4]) {
      useTown(id, seed);
      for (const e of roadworks()) {
        driven++;
        const waited = learnerPastSite(e, 120);
        assert.ok(waited < LONGEST, `${id} ${seed} ${e.id}: ${waited.toFixed(0)} s`);
        assert.deepEqual(seriousFaults(), [], `${id} ${seed} ${e.id}`);
      }
    }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

const steps = Array.from({ length: 240 }, (_, i) => i / 2);
const green = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn) === 'g';
function carBefore(c, after, metres) {
  const w = drivesTo(c, after);
  const s = w.poly.len - w.len / 2 - metres;
  return Object.assign(w, { s, ...w.poly.at(s) });
}

test('the learner goes with the car beside it, although a car from the other side of the two lights has waited too', () => {
  let driven = 0;
  const atTheLine = (c, pairT) => Object.assign(carBefore(c, onwardFrom(c)[0], 2 + (c.back || 0)), { pairT });
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.edgeList
      .filter((e) => e.pairLink)
      .flatMap((e) => {
        const ways = waysInto(e).filter(
          (c) => !c.in.noAI && !c.in.pairLink && lengthOf(c) > 12 && onwardFrom(c).length,
        );
        return ways.flatMap((c) => {
          const beside = ways.find((o) => o.in === c.in && o !== c);
          const opposite = ways.find((o) => o.in !== c.in && o.outIdx !== c.outIdx && !yieldsTo(c, o));
          const from =
            opposite &&
            steps.find((t) => !green(c, t) && [1, 8].every((s) => green(c, t + s) && green(opposite, t + s)));
          return beside && from != null ? [[c, beside, opposite, from]] : [];
        });
      });
    for (const [c, beside, opposite, from] of places) {
      TR.density = 0;
      putCar(c.in, c.inIdx, 0.5, 0);
      const next = onwardFrom(c)[0];
      EX.plan = [c, next].map((q) => ({ node: q.node.id, out: q.out.id, said: true, calledAt: -60 }));
      demoFrom({ dir: c.inIdx, s: lengthOf(c) - 0.5 - P.len / 2, v: 0 });
      if (c.lead) {
        const s = c.lead.len - 0.5 - P.len / 2;
        const { x, z } = c.lead.at(s);
        Object.assign(P, { x, z, h: c.lead.heading(s) });
        Object.assign(AP.g, { next: c, after: null, poly: c.lead, s, x, z, h: P.h });
      }
      TR.time = from;
      driveStep(DT, { keySteer: false }, null);
      const others = [atTheLine(beside, 20), atTheLine(opposite, 15)];
      if (AP.g.next !== c || others.some((w) => hyp(w.x - P.x, w.z - P.z) < 2.5)) continue;
      driven++;
      TR.veh.push(...others);
      let waited = 0;
      while (waited < 20 && !P.jx && P.e !== c.out) {
        driveStep(DT, { keySteer: false }, null);
        waited += DT;
      }
      assert.ok(waited < 5, `${id} ${c.id} beside ${beside.id}: ${waited.toFixed(1)} s`);
    }
  }
  assert.ok(driven > 0, 'no such place');
});

const lanesBefore = (c) => (c.lead || c.in.lane[c.inIdx]).len;
const comesAgainst = (left) =>
  left.node.conns.find(
    (o) =>
      o.in !== left.in &&
      !o.bike &&
      !o.closed &&
      !!left.node.cr[`${o.id}|${left.id}`] &&
      yieldsTo(left, o) &&
      lanesBefore(o) > 30,
  );

function secondsInTheJunction(c, left, oncoming, from) {
  const ahead = carBefore(c, left, 2);
  const behind = carBefore(c, left, 9);
  const row = [2, 9.5, 17].map((metres) => carBefore(oncoming, null, metres));
  Object.assign(TR, { time: from, player: null, veh: [ahead, behind, ...row] });
  let stands = 0;
  for (let t = 0; t < 40; t += DT) {
    TR.time += DT;
    TR.veh.forEach((w) => navInfo(w));
    for (const w of [...TR.veh]) stepVeh(w, DT);
    if (behind.conn === c && behind.v < 0.3) stands += DT;
  }
  return stands;
}

test('a car waits at its line and not in the junction while the car ahead turns left out of a short street', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const c of MAP.edgeList.filter((e) => e.pairLink).flatMap(waysInto)) {
      const left = onwardFrom(c).find((q) => q.turn === 'left');
      const oncoming = left && comesAgainst(left);
      const from = steps.find((t) => !green(c, t) && green(c, t + 0.5));
      if (!oncoming || from == null || c.in.noAI || c.in.pairLink || lanesBefore(c) < 18) continue;
      driven++;
      const stands = secondsInTheJunction(c, left, oncoming, from);
      assert.ok(stands < 2, `${id} ${c.id}: ${stands.toFixed(0)} s in the junction`);
    }
  }
  assert.ok(driven > 5, `only ${driven} places`);
});

const NEXT_IN_QUEUE = 6.3;
function queueBefore(o, before) {
  const first = mkVeh('car');
  placeOnLane(first, o.in, o.inIdx, lengthOf(o) - first.len / 2 - 1.8 - (o.back || 0));
  const second = mkVeh('car');
  const s = before.poly.len + first.s - NEXT_IN_QUEUE;
  Object.assign(second, before.poly.at(s), { conn: before, poly: before.poly, s, commit: true });
  Object.assign(first, { next: o, v: 0, aggr: false });
  return [first, Object.assign(second, { next: null, v: 0, aggr: false, after: { e: o.in, idx: o.inIdx, c: o } })];
}

test('the learner turns left out of a short street although the queue of oncoming cars reaches into the junction behind', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.edgeList
      .filter((e) => e.pairLink)
      .flatMap((e) => [e.na, e.nb].flatMap((n) => n.conns.filter((c) => c.in === e && c.turn === 'left' && !c.closed)))
      .flatMap((left) =>
        left.node.conns
          .filter((o) => o.out === left.in && !o.bike && !o.closed && !o.lead && lengthOf(o) < 12 && yieldsTo(left, o))
          .flatMap((o) => {
            const before = waysInto(o.in).find((c) => c.outIdx === o.inIdx && c.poly.len > 8);
            const from = steps.find((t) => !green(left, t) && [1, 8].every((s) => green(left, t + s)));
            return before && from != null ? [[left, o, before, from]] : [];
          }),
      );
    for (const [left, o, before, from] of places) {
      driven++;
      TR.density = 0;
      putCar(left.in, left.inIdx, 0.5, 0);
      EX.plan = [{ node: left.node.id, out: left.out.id, said: true, calledAt: -60 }];
      demoFrom({ dir: left.inIdx, s: lengthOf(left) - 0.5 - P.len / 2, v: 0 });
      TR.time = from;
      driveStep(DT, { keySteer: false }, null);
      TR.veh.push(...queueBefore(o, before));
      let waited = 0;
      for (; waited < 60 && P.e !== left.out; waited += DT) driveStep(DT, { keySteer: false }, null);
      assert.ok(waited < 40, `${id} ${left.id} against ${o.id}: ${waited.toFixed(0)} s`);
      assert.deepEqual(seriousFaults(), [], `${id} ${left.id}`);
    }
  }
  assert.ok(driven > 0, 'no such place');
});

const COMES_FROM = { learner: 28, others: 20 };
const paceTo = (metres) => Math.min(8, Math.sqrt(4 * (metres - 2)));
const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI && lanesBefore(c) > 12;
const carsFromEverySide = (c) =>
  c.node.arms
    .filter(({ e, canIn }) => canIn && e !== c.in)
    .map(({ e }) => (c.node.connMap[e.id] || []).filter(isOpen))
    .map((ways) => ways.find((o) => !!c.node.cr[`${c.id}|${o.id}`]) || ways[0]);

function learnerMeets(c, others, seconds) {
  const front = Math.min(COMES_FROM.learner, lanesBefore(c) - P.len - 1);
  const v = paceTo(front);
  TR.density = 0;
  putCar(c.in, c.inIdx, front, v);
  EX.plan = [c, ...onwardFrom(c).slice(0, 1)].map((q) => ({
    node: q.node.id,
    out: q.out.id,
    said: true,
    calledAt: -60,
  }));
  demoFrom({ dir: c.inIdx, s: lengthOf(c) - front - P.len / 2, v });
  for (const o of others) {
    const metres = Math.max(3, Math.min(COMES_FROM.others, lanesBefore(o) - 5));
    TR.veh.push(Object.assign(carBefore(o, onwardFrom(o)[0], metres), { v: paceTo(metres), v0f: 0.93 }));
  }
  for (let t = 0; t < seconds; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    if (P.e === c.out && !P.jx) return t;
  }
  return Infinity;
}

const PER_CITY = 40;
const evenly = (list, count) => list.filter((_, i) => i % Math.ceil(list.length / count) === 0);

test('the learner gets over a right-before-left crossing where a car comes from every side at the same time', () => {
  let driven = 0;
  const bad = [];
  for (const { id } of CITIES) {
    useTown(id);
    const places = MAP.nodeList
      .filter((n) => n.type === 'rvl')
      .flatMap((n) => n.conns.filter(isOpen))
      .map((c) => [c, carsFromEverySide(c)])
      .filter(([, others]) => others.length > 2 && !others.includes(undefined));
    for (const [c, others] of evenly(places, PER_CITY)) {
      driven++;
      const seconds = learnerMeets(c, others, 60);
      if (seconds > 45) bad.push(`${id} ${c.id}: ${seconds.toFixed(0)} s`);
      const blamed = seriousFaults().filter((code) => ['row', 'rowH', 'crash'].includes(code));
      if (blamed.length) bad.push(`${id} ${c.id}: ${blamed}`);
    }
  }
  assert.ok(driven > PER_CITY, `only ${driven} places`);
  assert.deepEqual(bad, []);
});
