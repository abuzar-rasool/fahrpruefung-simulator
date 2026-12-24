import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { roadNet } from '../../js/core/exam-route.js';
import { signalSide } from '../../js/core/roundabouts.js';
import { hyp } from '../../js/core/util.js';
import { connFor, describe } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { boxGap, parkedOn, updatePlayerNav } from '../../js/sim/traffic.js';
import { REAL_TOWNS, realTown } from '../helpers/real-town.js';

const CYCLE = 240;
const SHORTEST_CONNECTION = 3;
const LONG_WAY = 30;
const carConns = (n) => (n.conns || []).filter((c) => !c.bike && !c.in.noAI && !c.out.noAI);
const signals = (n, c) => Array.from({ length: CYCLE }, (_, t) => sigState(n, c.in.id, t, c.sigTurn || c.turn) === 'g');
const meetOnGreen = (n, a, b) => {
  if (n.type !== 'light') return true;
  const other = signals(n, b);
  return signals(n, a).some((green, t) => green && other[t]);
};

function changesSide(a, b) {
  const sides = new Set();
  for (let s = 0; s <= a.len; s += 0.25) {
    const p = a.at(s);
    const q = b.project(p.x, p.z);
    if (q.s < 0.3 || q.s > b.len - 0.3 || Math.abs(q.d) <= 0.5) continue;
    sides.add(Math.sign(q.d));
  }
  return sides.size === 2;
}

function sharpestTurn(line) {
  let most = 0;
  for (let s = 0; s + 0.5 <= line.len; s += 0.1) {
    const a = line.at(s);
    const b = line.at(s + 0.5);
    most = Math.max(most, Math.acos(Math.max(-1, Math.min(1, a.dx * b.dx + a.dz * b.dz))));
  }
  return (most * 180) / Math.PI;
}

function pairsThatMeetUnknown() {
  const unknown = [];
  for (const n of MAP.nodeList) {
    if (!n.conns || ['pass', 'roundabout', 'portal'].includes(n.type)) continue;
    const conns = carConns(n);
    for (const a of conns)
      for (const b of conns) {
        if (a.id >= b.id || a.in === b.in || n.cr[a.id + '|' + b.id] || !changesSide(a.poly, b.poly)) continue;
        if (meetOnGreen(n, a, b)) unknown.push(`${n.id} ${a.id} ${b.id}`);
      }
  }
  return unknown;
}

function touchingSplitFlows() {
  const pairs = [];
  for (const n of MAP.nodeList)
    for (const a of n.real ? carConns(n) : [])
      for (const b of carConns(n)) {
        const split = a.in === b.out && !a.in.oneway && a.out.oneway && b.in.oneway && a.out !== b.in;
        if (split && !changesSide(a.poly, b.poly) && !changesSide(b.poly, a.poly)) pairs.push(n.cr[a.id + '|' + b.id]);
      }
  return pairs;
}

function linesThatTurnBack() {
  const lanes = MAP.edgeList.flatMap((e) =>
    [...(e.lane || []), ...(e.blane || [])].filter(Boolean).map((line) => ({ name: e.id, line })),
  );
  const ways = MAP.nodeList
    .flatMap((n) => n.conns || [])
    .filter((c) => c.poly.len >= SHORTEST_CONNECTION)
    .map((c) => ({ name: c.id, line: c.poly }));
  return [...lanes, ...ways].filter(({ line }) => sharpestTurn(line) > 125).map(({ name }) => name);
}

function detours() {
  return MAP.nodeList
    .flatMap((n) => carConns(n))
    .filter((c) => {
      const a = c.poly.at(0);
      const b = c.poly.at(c.poly.len);
      return c.turn !== 'uturn' && c.poly.len > Math.max(LONG_WAY, 1.7 * hyp(b.x - a.x, b.z - a.z));
    })
    .map((c) => `${c.id} ${Math.round(c.poly.len)} m`);
}

function swingsLeftBeforeRight() {
  const SWING = 2;
  return MAP.nodeList.flatMap(carConns).filter((c) => {
    if (c.turn !== 'right') return false;
    const lane = c.appr || c.lead || c.in.lane[c.inIdx];
    const from = lane.at(lane.len);
    const to = c.out.lane[c.outIdx].at(0);
    const toTheRight = (p) => (p.z - from.z) * from.dx - (p.x - from.x) * from.dz;
    const furthestLeft = Math.min(...c.poly.p.map(toTheRight));
    return furthestLeft < Math.min(0, toTheRight(to)) - SWING;
  });
}

function sweep(line) {
  let turned = 0;
  let a = line.at(0);
  for (let s = 0.25; s <= line.len; s += 0.25) {
    const b = line.at(s);
    turned += Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz);
    a = b;
  }
  return turned;
}
const drivenSide = (c) => (sweep(c.poly) > 0 ? 'right' : 'left');
const turning = (c) =>
  c.turn !== 'straight' && c.poly.len >= SHORTEST_CONNECTION && !['pass', 'roundabout'].includes(c.node.type);

function takenForWrongWay(c) {
  const [side, out] = [c.turn === 'left' ? -1 : 1, `${c.node.id}>${c.out.id}`];
  const car = { len: 4.3, v: 3, sv: 3, ind: side, wantOut: out, e: c.in, lastEdge: c.in };
  for (let s = 0; s <= c.poly.len; s += 0.5) {
    const { x, z, dx, dz } = c.poly.at(s);
    updatePlayerNav(Object.assign(car, { x, z, h: Math.atan2(dz, dx) }));
    if (!car.jx && car.e === c.out && car.fwd > 0 !== (c.outIdx === 0)) return true;
  }
  return false;
}

const HALF_CAR = P.wid / 2;
const isInTheWay = (e, c) =>
  e.lane.some((lane) => {
    if (!lane) return false;
    const { s, dist } = lane.project(c.x, c.z);
    if (dist > c.len + HALF_CAR) return false;
    for (let q = Math.max(0, s - c.len); q < Math.min(lane.len, s + c.len); q += 0.25)
      if (boxGap(c, lane.at(q).x, lane.at(q).z) < HALF_CAR) return true;
    return false;
  });
const REAL_HAIRPINS = { offenbach: ['q3084'] };

for (const id of REAL_TOWNS)
  test(`${id}: ways over the junctions`, async (t) => {
    realTown(id);
    await t.test('cars whose ways cross with a common green know about each other', () => {
      assert.deepEqual(pairsThatMeetUnknown(), []);
    });
    await t.test('the two directions of a street that splits only touch and do not wait for each other', () => {
      assert.deepEqual(touchingSplitFlows().filter(Boolean), []);
    });
    await t.test('no lane and no way over a junction turns back on itself', () => {
      assert.deepEqual(linesThatTurnBack(), REAL_HAIRPINS[id] || []);
    });
    await t.test('a way over a junction is about as long as the junction', () => {
      assert.deepEqual(detours(), []);
    });
    await t.test('no car swings out to the left before it turns right', () => {
      assert.deepEqual(
        swingsLeftBeforeRight().map((c) => c.id),
        [],
      );
    });
    await t.test('every turn is named after the side the car turns to, a U-turn across a median too', () => {
      const turns = MAP.nodeList.flatMap(carConns).filter(turning);
      assert.ok(turns.some((c) => sweep(c.poly) < -2.6));
      assert.deepEqual(
        turns.filter((c) => c.turn !== drivenSide(c)).map((c) => `${c.id} ${c.turn}`),
        [],
      );
    });
    await t.test('nobody who turns sharply is taken for a driver against the traffic of the new street', () => {
      const sharp = MAP.nodeList.flatMap(carConns).filter((c) => turning(c) && Math.abs(sweep(c.poly)) > 2);
      assert.ok(sharp.length > 1);
      assert.deepEqual(
        sharp.filter(takenForWrongWay).map((c) => c.id),
        [],
      );
    });
    await t.test('a car that keeps to the middle of its lane passes every parked car', () => {
      const streets = MAP.edgeList.filter((e) => !e.noAI && !e.narrow);
      const parked = streets.flatMap((e) => parkedOn(e).map((c) => ({ e, c })));
      assert.ok(parked.length > 100);
      assert.deepEqual(
        parked.filter(({ e, c }) => isInTheWay(e, c)).map(({ e }) => e.id),
        [],
      );
    });
  });

test('a U-turn across a median is announced, indicated and driven to the left', () => {
  realTown('offenbach');
  const c = connFor(MAP.nodes.Q93, MAP.edges.q3249, 'q156');
  assert.equal(signalSide(c), -1);
  assert.match(describe(c.node, c.in, c.out.id)[0], /links/);
  assert.match(describe(c.node, c.in, c.out.id)[1], /left/);
  const wide = connFor(MAP.nodes.Q2466, MAP.edges.q3362, 'q3360');
  assert.equal(signalSide(wide), -1);
  assert.equal(wide.lead, wide.ai.leads.at(-1), 'starts from the left lane');
});

test('an exam route takes no U-turn that sounds like another left turn at the same junction', () => {
  realTown('offenbach');
  const planned = roadNet(MAP)
    .out.flat()
    .map((link) => link.c.id);
  assert.ok(!planned.includes('q3249>q156'), 'Bieberer Straße is left there too');
  assert.ok(planned.includes('q3249>q3119'));
  assert.ok(planned.includes('q3362>q3360') || planned.includes('q2684>q3194'), 'a U-turn alone stays possible');
});

test('roadworks and delivery vans stand on streets without a cycle lane', () => {
  const blocked = [];
  for (const id of ['offenbach', 'frankfurt'])
    for (const seed of [1, 2, 3]) {
      realTown(id, seed);
      for (const e of MAP.edgeList) if (e.narrow && e.blane) blocked.push(`${id} ${seed} ${e.id}`);
    }
  assert.deepEqual(blocked, []);
});
