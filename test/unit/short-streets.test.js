import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, splitFlows } from '../../js/core/map.js';
import { CITIES } from '../../js/data/cities.js';
import { P } from '../../js/sim/player.js';
import { useTown } from '../helpers/district.js';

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

for (const { id } of CITIES) {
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
