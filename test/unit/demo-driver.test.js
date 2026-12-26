import test from 'node:test';
import assert from 'node:assert/strict';
import { markSolids } from '../../js/core/road-lines.js';
import { CW } from '../../js/core/carriageway.js';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { signalSide } from '../../js/core/roundabouts.js';
import { RNG, hyp, ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { BIKE_GAP, bikeGapNeed, onAdvisoryLane } from '../../js/sim/cyclist-room.js';
import { EX } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, laneIndex, mkVeh, placeOnLane, setPose, stepVeh, waitingPoint } from '../../js/sim/traffic.js';
import { DT, putCar, useTown } from '../helpers/district.js';
import { emptyTraffic, town } from '../helpers/game.js';
import { turnsRed } from '../helpers/red-light.js';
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

function showTheWay(ways, { v = 8, front = 45, seconds = 40, after = 0, others = [], each = () => {} } = {}) {
  const [first] = ways;
  TR.density = 0;
  putCar(first.in, first.inIdx, front, v);
  EX.plan = ways.map((c) => ({ node: c.node.id, out: c.out.id, said: true, calledAt: -60 }));
  demoFrom({ dir: first.inIdx, s: lengthOf(first) - front - P.len / 2, v });
  TR.veh.push(...others);
  const last = ways.at(-1).out;
  let behind = 0;
  for (let t = 0; t < seconds && behind <= after; t += DT) {
    driveStep(DT, { keySteer: false }, null);
    each();
    if (P.e === last && !P.jx && EX.t > 1) behind += DT;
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

const givesWay = ({ node: n, in: e }) =>
  n.type === 'rvl' || n.type === 'roundabout' || (n.type === 'prio' && !n.prio.includes(e.id));
const isOpen = (c) => !c.closed && !c.in.noAI && !c.out.noAI;
const named = (ways) => ways.map((c) => c.id).join(' ');

test('the demo drive slows down in time where a fast road ends, also with short streets before the line', () => {
  const FAST = { limit: 70, share: 0.9 };
  const AT_LINE = 28;
  const metres = (ways) => ways.reduce((sum, c) => sum + c.poly.len + lengthOf(c), -ways.at(-1).poly.len);
  const speedOf = ([first]) => ms(first.in.limit) * FAST.share;
  const toBrake = (ways) => speedOf(ways) ** 2 / 2.6 + 10;
  const rollsOn = (q) => isOpen(q) && q.turn === 'straight' && q.node.type !== 'light' && !givesWay(q);
  const comingFast = (c) => {
    const ways = [c];
    while (metres(ways) - 8 < toBrake(ways)) {
      const [q] = waysInto(ways[0])
        .filter(rollsOn)
        .toSorted((a, b) => b.in.limit - a.in.limit);
      if (!q || ways.includes(q)) return [];
      ways.unshift(q);
    }
    return ways[0].in.limit >= FAST.limit ? [ways] : [];
  };
  const seen = { direct: 0, beyond: 0 };
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => givesWay(c) && isOpen(c))
      .flatMap(comingFast)
      .toSorted((a, b) => speedOf(b) - speedOf(a) || b.length - a.length);
    const kinds = {
      direct: places.filter((ways) => ways.length === 1),
      beyond: places.filter((ways) => ways.length > 2),
    };
    for (const [kind, list] of Object.entries(kinds))
      for (const ways of list.slice(0, PER_CITY)) {
        seen[kind]++;
        const line = ways.at(-1);
        let kmh = null;
        const each = () => {
          if (P.jx && P.conn === line) kmh ??= P.v * 3.6;
        };
        const front = Math.max(20, toBrake(ways) - metres(ways) + lengthOf(ways[0]));
        const faults = showTheWay(ways, { v: speedOf(ways), front, each });
        const place = `${id} ${named(ways)}: ${kmh?.toFixed(0)} km/h, ${faults}`;
        assert.ok(kmh != null && kmh <= AT_LINE, place);
        assert.ok(!faults.some((code) => /^(rvl|yield|rb)fast$/.test(code)), place);
      }
  }
  assert.ok(seen.direct > 0 && seen.beyond > 0, JSON.stringify(seen));
});

test('the demo drive brakes softly for a red light behind a short street', () => {
  let driven = 0;
  const RED = { short: 25, from: 70, lasts: 16, softest: -5 };
  const plain = (e) => !e.narrow && !e.bus && e.zebra == null;
  const lamp = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn);
  const seconds = Array.from({ length: 120 }, (_, i) => i);
  const redFrom = (c) => seconds.find((t) => seconds.slice(0, RED.lasts).every((k) => lamp(c, t + k) === 'r'));
  const rollsOn = (q) => q.turn === 'straight' && q.node.type !== 'light' && !givesWay(q) && lengthOf(q) > RED.from;
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.node.type === 'light' && lengthOf(c) < RED.short && isOpen(c) && redFrom(c) != null)
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(([q, c]) => isOpen(q) && rollsOn(q) && plain(q.in) && plain(c.in));
    for (const ways of evenly(places, PER_CITY)) {
      driven++;
      let hardest = 0;
      const each = () => {
        if (P.v > 0.5) hardest = Math.min(hardest, P.acc);
      };
      TR.time = redFrom(ways[1]);
      const v = ms(Math.min(ways[0].in.limit, 50)) * 0.9;
      showTheWay(ways, { v, front: RED.from - 8, seconds: RED.lasts - 2, each });
      assert.ok(hardest > RED.softest, `${id} ${named(ways)}: brakes with ${hardest.toFixed(1)} m/s²`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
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

test('the demo drive does not swerve into its lane while a queue beside it still blocks the start of that lane', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((c) => c.lead && startOf(c).type === 'pass' && lengthOf(c) < 60)
      .flatMap((c) => waysInto(c).map((q) => [q, c]))
      .filter(
        ([q, c]) =>
          lengthOf(q) > 18 && lengthOf(q) < 60 && !q.in.noAI && c.node.connMap[c.in.id].some((o) => !o.lead && !o.bike),
      );
    for (const ways of places)
      for (const at of [7.5, 9.5]) {
        const [, c] = ways;
        const beside = c.node.connMap[c.in.id].find((o) => !o.lead && !o.bike);
        const waits = mkVeh('car');
        placeOnLane(waits, c.in, c.inIdx, at);
        Object.assign(waits, { next: beside, after: null, v: 0, v0f: 0, situation: true });
        let asPlanned = true;
        const each = () => {
          Object.assign(waits, { v: 0, s: at });
          asPlanned &&= EX.plan.some(({ out }) => out === c.out.id);
        };
        showTheWay(ways, { v: 8, front: Math.min(40, lengthOf(ways[0]) - 6), seconds: 14, others: [waits], each });
        if (!asPlanned) continue;
        driven++;
        assert.ok(!EX.crash, `${id} ${ways.map((q) => q.id)}, car at ${at} m`);
      }
  }
  assert.ok(driven > CITIES.length, `only ${driven} places`);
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
      placeOnLane(fills, c.out, c.outIdx, Math.min(2.5, c.out.lane[c.outIdx].len - 0.5));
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
      Object.assign(stands, { situation: true });
      setPose(stands);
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

const lamp = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn);
function leftTurnsAtGreen() {
  const steps = Array.from({ length: 240 }, (_, i) => i / 2);
  const roomBehind = (c) => c.out.lane[c.outIdx].len > 25 && !c.out.noAI;
  return turnsOf(MAP)
    .filter((c) => c.node.type === 'light' && c.turn === 'left' && waitingPoint(c) > 2 && lengthOf(c) > 50)
    .filter((c) => !c.lead && !c.appr && !c.in.noAI && !c.closed && roomBehind(c))
    .map((c) => {
      const meets = (o) => !o.bike && o.turn === 'straight' && yieldsTo(c, o) && lengthOf(o) > 40 && roomBehind(o);
      return [c, c.node.conns.find(meets), steps.find((t) => lamp(c, t) !== 'g' && lamp(c, t + 0.5) === 'g')];
    })
    .filter(([, o, from]) => o && from != null);
}

test('the demo drive waits inside the junction to turn left and clears it when the green ends', () => {
  let driven = 0;
  const NEVER_IN_THE_WAY = ['yellow', 'red', 'stopline', 'jam', 'jamline', 'crash', 'row', 'rowH', 'mir', 'sh'];
  for (const { id } of CITIES) {
    useTown(id);
    for (const [c, o, from] of evenly(leftTurnsAtGreen(), 5 * PER_CITY)) {
      driven++;
      let next = 0;
      let deepest = -99;
      let greenEnds = null;
      const each = () => {
        if (lamp(c, TR.time) === 'g' && greenEnds == null && P.v < 0.2)
          deepest = Math.max(deepest, AP.g.conn ? AP.g.s : -9);
        if (lamp(c, TR.time) !== 'g' && EX.t > 1) greenEnds ??= EX.t;
        if (EX.t < next || TR.veh.some((w) => w.e === o.in && !w.conn && Math.abs(w.s - lengthOf(o) + 34) < 8)) return;
        next = EX.t + 1.5;
        const w = mkVeh('car');
        placeOnLane(w, o.in, o.inIdx, lengthOf(o) - 34);
        TR.veh.push(Object.assign(w, { next: o, after: null, v: 9, aggr: false, v0f: 1 }));
      };
      TR.time = from;
      const faults = showTheWay([c], { v: 7, front: 20, seconds: 45, each });
      const place = `${id} ${c.id} against ${o.id}`;
      assert.ok(deepest > 0, `${place}: does not wait inside the junction`);
      assert.ok(P.e === c.out && EX.t < greenEnds + 12, `${place}: ${(EX.t - greenEnds).toFixed(0)} s after the green`);
      assert.deepEqual(
        faults.filter((code) => NEVER_IN_THE_WAY.includes(code)),
        [],
        place,
      );
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive waits for the next green when it still stands before the junction at red', () => {
  let stood = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const [c, o, from] of evenly(leftTurnsAtGreen(), 5 * PER_CITY)) {
      const s = c.node.cr[o.id + '|' + c.id][0];
      const across = Object.assign(mkVeh('car'), { conn: o, poly: o.poly, v: 0, v0f: 0, situation: true });
      across.s = o.poly.project(c.poly.at(s + 1).x, c.poly.at(s + 1).z).s;
      setPose(across);
      let red = null;
      let before = false;
      let wentAt = null;
      const each = () => {
        const now = lamp(c, TR.time);
        if (now === 'r' && red == null) {
          red = EX.t;
          before = !P.jx && P.v < 0.1 && P.apDist < 0;
        }
        if (red != null && EX.t > red + 0.5) TR.veh = TR.veh.filter((w) => w !== across);
        if (P.jx) wentAt ??= now;
      };
      TR.time = from;
      const faults = showTheWay([c], { v: 7, front: 20, seconds: 150, others: [across], each });
      if (!before) continue;
      stood++;
      const place = `${id} ${c.id} against ${o.id}`;
      assert.equal(wentAt, 'g', place);
      assert.ok(P.e === c.out, `${place}: does not turn`);
      assert.deepEqual(
        faults.filter((code) => ['yellow', 'red', 'stopline', 'crash', 'row', 'rowH'].includes(code)),
        [],
        place,
      );
    }
  }
  assert.ok(stood >= 5, `only ${stood} places`);
});

test('the demo drive still waits after a long time for a slow car that rolls out of the junction right before', () => {
  let driven = 0;
  const steps = Array.from({ length: 240 }, (_, i) => i / 2);
  const free = (c, t) => c.node.type !== 'light' || sigState(c.node, c.in.id, t, c.sigTurn || c.turn) === 'g';
  const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI;
  const real = (c) => c.node.type !== 'pass' && c.node.type !== 'roundabout';
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP)
      .filter((o) => isOpen(o) && real(o) && lengthOf(o) < 8 && o.out.lane[o.outIdx].len > 25)
      .flatMap((o) => {
        const before = waysInto(o).find((q) => isOpen(q) && real(q) && q.poly.len > 12);
        const own = o.node.conns.find((c) => isOpen(c) && c.in !== o.in && yieldsTo(c, o) && lengthOf(c) > 6);
        return before && own ? [[own, o, before]] : [];
      })
      .map(([c, o, q]) => [c, o, q, steps.find((t) => [0, 6].every((s) => free(c, t + s) && free(o, t + s)))])
      .filter(([, , , from]) => from != null);
    for (const [c, o, q, from] of evenly(places, 4 * PER_CITY)) {
      driven++;
      const slow = mkVeh('car');
      placeOnLane(slow, q.in, q.inIdx, lengthOf(q) - 3);
      const s = Math.max(slow.len / 2, q.poly.len + lengthOf(o) - 9 - slow.len / 2);
      const there = { conn: q, jn: q.node, poly: q.poly, s: Math.min(s, q.poly.len - 1), v: 1, aggr: false };
      Object.assign(slow, there, { next: null, after: { e: q.out, idx: q.outIdx, c: o }, situation: true });
      const each = () => {
        AP.g.waitT = Math.max(AP.g.waitT, 21);
        if (!P.jx && P.apDist > 0 && slow.conn === q) Object.assign(slow, { v: Math.min(slow.v, 1), acc: 0 });
      };
      TR.time = from;
      const faults = showTheWay([c], { v: 0.3, front: 1, seconds: 14, others: [slow], each });
      const blamed = faults.filter((code) => ['row', 'rowH', 'crash'].includes(code));
      assert.deepEqual(blamed, [], `${id} ${c.id} against ${o.id} from ${q.id}`);
    }
  }
  assert.ok(driven >= CITIES.length, `only ${driven} places`);
});

test('the demo drive lets a car pass that is just driving into the roundabout from the left', () => {
  let driven = 0;
  const isOpen = (c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI && lengthOf(c) > 12;
  for (let seed = 1; seed <= 8; seed++) {
    MAP.town = null;
    town(seed);
    const places = turnsOf(MAP)
      .filter((c) => c.node.type === 'roundabout' && isOpen(c))
      .flatMap((c) => {
        const meets = (o) => isOpen(o) && o.in !== c.in && c.node.cr[c.id + '|' + o.id]?.[0] < 25;
        return c.node.conns.filter((o) => meets(o) && crossesLate(c, o)).map((o) => [c, o]);
      });
    for (const [c, o] of places) {
      driven++;
      const other = mkVeh('car');
      placeOnLane(other, o.in, o.inIdx, lengthOf(o) - other.len / 2 - 4);
      Object.assign(other, { next: o, after: null, v: 6.5, aggr: false, situation: true });
      const faults = showTheWay([c], { v: 0.6, front: 1, seconds: 12, others: [other] });
      const blamed = faults.filter((code) => ['row', 'rowH', 'crash'].includes(code));
      assert.deepEqual(blamed, [], `town ${seed}, ${c.id} against ${o.id}`);
    }
  }
  assert.ok(driven >= PER_CITY, `only ${driven} places`);
});

const GENERATED = 'generated town';
function useAnyTown(id) {
  if (id !== GENERATED) return useTown(id);
  MAP.town = null;
  town(1);
  startSimDrive('free', true);
}

test('another car lets the learner go first where two ways cross and no rule decides', () => {
  let driven = 0;
  const open = (a, b) => a.in !== b.in && !!a.node.cr[a.id + '|' + b.id] && !yieldsTo(a, b) && !yieldsTo(b, a);
  for (const id of [...CITIES.map((city) => city.id), GENERATED]) {
    useAnyTown(id);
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
    markSolids([way.in]);
    const faults = showTheWay([way], { v: 4, front: 160, seconds: 12, others: [rider], each });
    way.in.markings = markings;
    markSolids([way.in]);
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

test('the demo drive passes a cyclist who starts at the same green light with 1.5 m, across the whole junction', () => {
  let driven = 0;
  const goesOn = (c) =>
    c.turn === 'straight' &&
    !!c.node.bconnMap[c.in.id] &&
    onAdvisoryLane({ e: c.in, idx: c.inIdx, s: lengthOf(c) }) &&
    onAdvisoryLane({ e: c.out, idx: c.outIdx, s: 0 });
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP).filter(
      (c) => c.node.type === 'light' && goesOn(c) && isOpen(c) && lengthOf(c) > 40 && c.out.lane[c.outIdx].len > 30,
    );
    for (const c of places) {
      const rider = Object.assign(mkVeh('bike'), { v: 0, vb: 5 });
      placeOnLane(rider, c.in, c.inIdx, lengthOf(c) - P.len / 2 + 1);
      const light = turnsRed(c);
      let least = Infinity;
      const each = () => {
        const along = (rider.x - P.x) * Math.cos(P.h) + (rider.z - P.z) * Math.sin(P.h);
        const aside = (rider.z - P.z) * Math.cos(P.h) - (rider.x - P.x) * Math.sin(P.h);
        const passes = Math.abs(along) < (rider.len + P.len) / 2 && P.v > rider.v + 0.2;
        if (passes) least = Math.min(least, Math.abs(aside) - (rider.wid + P.wid) / 2);
      };
      const faults = showTheWay([c], { front: 38, after: 3, others: [rider], each });
      light.restore();
      if (least === Infinity) continue;
      driven++;
      assert.ok(least >= BIKE_GAP.town, `${id} ${c.id}: passes with ${least.toFixed(2)} m`);
      assert.ok(!faults.some((code) => code.startsWith('bikegap')), `${id} ${c.id}: ${faults}`);
    }
  }
  assert.ok(driven >= 20, `only ${driven} places`);
});

test('the demo drive stays behind a cyclist before it turns right, so they need not brake', () => {
  let driven = 0;
  const goesOn = (c) =>
    turnsOf({ nodeList: [c.node] }).find((q) => q.in === c.in && q.turn === 'straight' && !q.closed);
  for (const { id } of CITIES) {
    useTown(id);
    const places = turnsOf(MAP).filter(
      (c) => c.turn === 'right' && c.in.advisory && c.node.prio?.includes(c.in.id) && lengthOf(c) > 60 && goesOn(c),
    );
    for (const way of evenly(places, 8))
      for (const front of [70, 55].filter((metres) => metres + 3 < lengthOf(way))) {
        driven++;
        const rider = Object.assign(mkVeh('bike'), { v: 5, vb: 5 });
        placeOnLane(rider, way.in, way.inIdx, lengthOf(way) - front + 22);
        if (rider.carLane) Object.assign(rider, { next: goesOn(way), after: null });
        let slowest = rider.v;
        const each = () => {
          if (rider.e === way.in && !rider.conn) slowest = Math.min(slowest, rider.v);
        };
        const faults = showTheWay([way], { v: ms(way.in.limit) * 0.85, front, others: [rider], each });
        const name = `${id} ${way.id} from ${front} m`;
        assert.ok(slowest > 4, `${name}: the cyclist slows down to ${slowest.toFixed(1)} m/s`);
        assert.deepEqual(faults, [], name);
      }
  }
  assert.ok(driven >= 30, `only ${driven} meetings`);
});

function onAutobahn(own, ...others) {
  MAP.town = null;
  town(1);
  startSimDrive('free', true);
  demoFrom({ at: own.s, v: own.v });
  Object.assign(AP.ab, own);
  const [car] = TR.ab.filter((c) => c.dir > 0 && c.type === 'car');
  TR.ab = others.map((other, k) => ({ ...car, id: car.id + k, lcT: 99, lcIntent: null, v0: other.v, ...other }));
  return TR.ab[0];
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

test('a fast car on the Autobahn stays in the left lane while the learner joins', () => {
  town(1);
  const own = { ph: 'acc', s: CW.accel[0] + 40, d: CW.dAux, td: CW.dAux, v: 18 };
  for (const behind of [80, 95, 110, 125, 140]) {
    const car = onAutobahn(own, { ln: 1, s: own.s - behind, d: CW.laneE[1], v: 38, lcT: 0 });
    let hardest = 0;
    for (let t = 0; t < 12; t += DT) {
      driveStep(DT, {}, null);
      hardest = Math.min(hardest, car.acc);
    }
    AP.on = false;
    const faults = EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
    assert.ok(hardest > -3 && !faults.length, `${behind} m behind: ${hardest.toFixed(1)} m/s², ${faults}`);
  }
});

test('the demo drive that finds no gap stops before the acceleration lane ends, then joins without a mistake', () => {
  town(1);
  const waited = [];
  for (const between of [30, 38, 45])
    for (const traffic of [0, 1, 2, 3, 4, 5]) {
      const name = `cars ${between} m apart, traffic ${traffic}`;
      const s = CW.accel[0] + 5;
      const row = Array.from({ length: 22 }, (_, k) => {
        const at = s + (3.5 - k) * between;
        return { ln: 0, s: at, d: CW.laneE[0], v: 28 };
      });
      onAutobahn({ s, v: 15, ph: 'acc', d: CW.dAux, td: CW.dAux }, ...row);
      for (let k = 0; k < traffic; k++) RNG();
      let stood = 0;
      for (let t = 0; t < 90 && AP.ab.s < CW.accel[1] + 100; t += DT) {
        driveStep(DT, {}, null);
        if (P.v < 0.3) stood += DT;
        assert.ok(typeof EX.ab.zone !== 'string' || AP.ab.s < CW.accel[1], `${name}: past the end of the lane`);
      }
      AP.on = false;
      const faults = EX.faults.filter((f) => f.sev > 0).map((f) => f.code);
      assert.deepEqual([EX.crash, faults], [null, []], name);
      assert.ok(AP.ab.s > CW.accel[1], `${name}: never joins`);
      waited.push(stood);
    }
  assert.ok(Math.max(...waited) > 3, `never had to wait: ${waited}`);
});

test('a fast car on the Autobahn does not move behind a learner who is still slow after joining', () => {
  town(1);
  const s = CW.accel[1] - 20;
  for (const v of [8, 14, 20])
    for (const behind of [80, 110, 140, 170, 200, 240]) {
      const own = { ph: 'cruise', s, d: CW.laneE[0], td: CW.laneE[0], v };
      const car = onAutobahn(own, { ln: 1, s: s - behind, d: CW.laneE[1], v: 40, lcT: 0 });
      let hardest = 0;
      for (let t = 0; t < 10; t += DT) {
        driveStep(DT, {}, null);
        hardest = Math.min(hardest, car.acc);
      }
      AP.on = false;
      assert.ok(hardest > -3, `learner ${v} m/s, car ${behind} m behind: brakes with ${hardest.toFixed(1)}`);
    }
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
