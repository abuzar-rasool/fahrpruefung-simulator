import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, splitFlows } from '../../js/core/map.js';
import { ms } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, setPose, stepVeh, trafficInit } from '../../js/sim/traffic.js';
import { DT, moveTo, useTown } from '../helpers/district.js';
import { emptyTraffic } from '../helpers/game.js';

const STEP = 0.5;
const SEVERAL_CYCLES = 300;
const ALLOWED_OVERLAP = 0.5;
const TIGHTEST = { mapEdge: 2.4, betweenJunctions: 0.8 };

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const hasLights = (e) => e.na.type === 'light' || e.nb.type === 'light';
const atShortStreet = (c) => c.in.short || c.out.short;
const endsAtMapEdge = (e) => e.short && (e.na.type === 'portal' || e.nb.type === 'portal');
const junctions = () => MAP.nodeList.filter((n) => n.type !== 'roundabout' && n.type !== 'pass');
const carWays = (n) => n.conns.filter((c) => !c.bike && !c.closed && !c.in.noAI && !c.out.noAI);

function corners({ x, z, dx, dz }) {
  const [l, w] = [P.len / 2, P.wid / 2];
  return [
    [l, w],
    [l, -w],
    [-l, -w],
    [-l, w],
  ].map(([u, v]) => ({ x: x + dx * u - dz * v, z: z + dz * u + dx * v }));
}

function overlap(a, b) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > P.len + P.wid) return 0;
  const [mine, other] = [corners(a), corners(b)];
  const depths = [a, b]
    .flatMap(({ dx, dz }) => [
      [dx, dz],
      [-dz, dx],
    ])
    .map(([nx, nz]) => {
      const [u, v] = [mine, other].map((car) => car.map((q) => q.x * nx + q.z * nz));
      return Math.min(Math.max(...u) - Math.min(...v), Math.max(...v) - Math.min(...u));
    });
  return Math.max(0, Math.min(...depths));
}

function deepestOverlap(a, b) {
  let deepest = 0;
  for (let s = 0; s <= a.poly.len; s += STEP)
    for (let t = 0; t <= b.poly.len; t += STEP) deepest = Math.max(deepest, overlap(a.poly.at(s), b.poly.at(t)));
  return deepest;
}

function greenTogether(n, a, b) {
  const green = (c, t) => sigState(n, c.in.id, t, c.sigTurn || c.turn) === 'g';
  for (let t = 0; t < SEVERAL_CYCLES; t += STEP) if (green(a, t) && green(b, t)) return true;
  return false;
}

function passEachOther(n, a, b) {
  if (n.type === 'light' && !greenTogether(n, a, b)) return false;
  const oneWaits = n.cr[a.id + '|' + b.id] || n.cr[b.id + '|' + a.id] || splitFlows(a, b) || splitFlows(b, a);
  return a.in !== b.in && a.out !== b.out && !oneWaits;
}

const VERY_SHORT = 5;
const FIRM_BRAKE = 7.5;
const endOf = ({ out, outIdx }) => (outIdx ? out.na : out.nb);
const givesWay = (n, e) => n.type === 'rvl' || (n.type === 'prio' && !n.prio.includes(e.id));
const intoVeryShortStreet = (c) =>
  c.out.lane[c.outIdx].len < VERY_SHORT && c.in.lane[c.inIdx].len > 25 && givesWay(endOf(c), c.out);

function speedInto(c) {
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], trams: [], bus: null, player: null, time: 0, density: 0, spawnT: 1e9 });
  const lane = c.appr || c.lead || c.in.lane[c.inIdx];
  const v = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  placeOnLane(v, c.in, c.inIdx, Math.max(2.5, lane.len - 60));
  Object.assign(v, { next: c, after: null, poly: lane, v: 7 });
  setPose(v);
  TR.veh.push(v);
  for (let t = 0; t < 90; t += DT) {
    TR.time += DT;
    navInfo(v);
    stepVeh(v, DT);
    if (v.conn === c && v.s + v.len / 2 >= c.poly.len) return v.v;
    if (!v.conn && v.e === c.out) return v.v;
  }
  return 0;
}

for (const { id } of CITIES) {
  test(`${id}: other cars come so slowly into a very short street that they can stop at its end`, () => {
    useTown(id);
    const tooFast = junctions()
      .flatMap(carWays)
      .filter(intoVeryShortStreet)
      .map((c) => ({ way: c.id, metres: c.out.lane[c.outIdx].len, speed: speedInto(c) }))
      .filter(({ metres, speed }) => speed ** 2 / (2 * FIRM_BRAKE) > metres)
      .map(({ way, metres, speed }) => `${way} ${metres.toFixed(1)} m, ${speed.toFixed(1)} m/s`);
    assert.deepEqual(tooFast, []);
  });

  test(`${id}: cars that turn past each other at a short street have room for both`, () => {
    useTown(id);
    const tight = junctions().flatMap((n) => {
      const ways = carWays(n);
      return ways.flatMap((a, k) =>
        ways
          .slice(k + 1)
          .filter((b) => (atShortStreet(a) || atShortStreet(b)) && passEachOther(n, a, b))
          .map((b) => ({ pair: `${n.id} ${a.id} and ${b.id}`, metres: deepestOverlap(a, b) }))
          .filter(({ metres }) => metres > ALLOWED_OVERLAP),
      );
    });
    assert.deepEqual(tight, []);
  });

  test(`${id}: a turn into or out of a short street without lights is a curve and not a corner`, () => {
    useTown(id);
    const corners = junctions()
      .flatMap(carWays)
      .filter((c) => atShortStreet(c) && c.turn !== 'straight')
      .filter((c) => ![c.in, c.out].some((e) => e.short && hasLights(e)))
      .filter((c) => {
        const edge = endsAtMapEdge(c.in) || endsAtMapEdge(c.out);
        return c.rmin < (edge ? TIGHTEST.mapEdge : TIGHTEST.betweenJunctions);
      })
      .map((c) => `${c.id} ${c.rmin.toFixed(1)} m`);
    assert.deepEqual(corners, []);
  });
}

const PRACTICE_SEEDS = [1, 7, 12, 23];
const BETWEEN_TWO = 15;
const LEARNER = { from: 0, pace: 3 };
const CAR_BEFORE = 20;
const CALM_BRAKE = 4;
const straightOn = (n, e) => carWays(n).find((c) => c.in === e && c.turn === 'straight');
const drivesOn = ({ node, in: e }) => node.type === 'prio' && node.prio.includes(e.id);

function overShortStreet() {
  return junctions()
    .flatMap(carWays)
    .filter((c) => c.turn === 'straight' && c.out.lane[c.outIdx].len < BETWEEN_TWO && drivesOn(c))
    .map((c) => ({ first: c, second: straightOn(endOf(c), c.out) }))
    .filter(({ first, second }) => second && drivesOn(second) && first.in.lane[first.inIdx].len > CAR_BEFORE)
    .filter(({ second }) => second.out.lane[second.outIdx].len > 60);
}

function hardestBrakeBehindLearner({ first, second }) {
  const lane = second.out.lane[second.outIdx];
  const from = first.in.lane[first.inIdx];
  Object.assign(TR, { veh: [], peds: [], trams: [], bus: null, player: P, density: 0, spawnT: 1e9 });
  const v = Object.assign(mkVeh('car'), { aggr: false, v0f: 1 });
  for (let k = 0; k < 100 && !(v.next === first && (v.after?.c ?? second) === second); k++)
    placeOnLane(v, first.in, first.inIdx, from.len - CAR_BEFORE);
  v.v = ms(first.in.limit);
  TR.veh.push(v);
  let hardest = 0;
  for (let t = 0, s = LEARNER.from; t < 8; t += DT, s += LEARNER.pace * DT) {
    TR.time += DT;
    moveTo(lane, s, LEARNER.pace);
    Object.assign(P, { e: second.out, dir: second.outIdx, es: second.out.poly.project(P.x, P.z).s });
    Object.assign(P, { jx: null, conn: null, apNode: null, apConn: null, apDist: 1e9 });
    navInfo(v);
    stepVeh(v, DT);
    hardest = Math.min(hardest, v.acc);
  }
  return -hardest;
}

test('practice town: a car sees a slow learner behind a very short street in time to brake calmly', () => {
  const brakes = PRACTICE_SEEDS.flatMap((seed) => {
    Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false });
    emptyTraffic(seed);
    return overShortStreet().map((ways) => ({
      way: `${seed} ${ways.first.id}`,
      brake: hardestBrakeBehindLearner(ways),
    }));
  });
  assert.ok(brakes.length > 0, 'there is such a street');
  assert.deepEqual(
    brakes.filter(({ brake }) => brake > CALM_BRAKE).map(({ way, brake }) => `${way} ${brake.toFixed(1)}`),
    [],
  );
});
