import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { hyp } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { TR, mkVeh, placeOnLane, trafficStep } from '../../js/sim/traffic.js';
import { putCar, useTown } from '../helpers/district.js';

const TOUCH = 0.6;
const ONCOMING = -0.5;
const SHORTEST_GREEN = 6;
const LONGEST_RED = 90;

test.after(() => Object.assign(MAP, { town: null, city: false, cityOnly: false, built: false }));

const lights = () => MAP.nodeList.filter((n) => n.type === 'light');
const waysOf = (n) => n.conns.filter((c) => !c.bike && !c.closed);
const state = (c, t) => sigState(c.node, c.in.id, t, c.sigTurn || c.turn);
const secondsOf = (n) => Array.from({ length: n.sigCycle || 180 }, (_, t) => t);
const facing = (a, b) => a.ai.d.x * b.ai.d.x + a.ai.d.z * b.ai.d.z;
const acrossOncoming = (a, b) => a.turn === 'left' && facing(a, b) < ONCOMING;
const greenTogether = (a, b) => secondsOf(a.node).some((t) => state(a, t) === 'g' && state(b, t) === 'g');
function nearest(a, b) {
  let least = Infinity;
  for (let s = 0; s <= a.poly.len; s += 0.25) {
    const p = a.poly.at(s);
    least = Math.min(least, b.poly.project(p.x, p.z).dist);
  }
  return least;
}
const meetings = (n) =>
  waysOf(n).flatMap((a, i, ways) =>
    ways.slice(i + 1).flatMap((b) => (a.in !== b.in && n.cr[a.id + '|' + b.id] && greenTogether(a, b) ? [[a, b]] : [])),
  );

test('two streets have green together only if their ways stay apart or one turns left in front of oncoming cars', () => {
  for (const { id } of CITIES) {
    useTown(id);
    const wrong = lights().flatMap((n) =>
      meetings(n)
        .filter(([a, b]) => !acrossOncoming(a, b) && !acrossOncoming(b, a) && nearest(a, b) < TOUCH)
        .map(([a, b]) => `${n.id}: ${a.id} and ${b.id}`),
    );
    assert.deepEqual(wrong, [], id);
  }
});

test('who turns left in front of an oncoming car with green has a rule, also in the middle of two lights', () => {
  let found = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const open = lights().flatMap((n) =>
      meetings(n)
        .filter(([a, b]) => (a.turn === 'left') !== (b.turn === 'left') && nearest(a, b) < TOUCH)
        .filter(([a, b]) => ++found && !yieldsTo(a, b) && !yieldsTo(b, a))
        .map(([a, b]) => `${n.id}: ${a.id} and ${b.id}`),
    );
    assert.deepEqual(open, [], id);
  }
  assert.ok(found > 100, 'left turns: ' + found);
});

test('every street at a light gets its green in every round, in the right order and soon enough', () => {
  const next = { r: 'ry', ry: 'g', g: 'y', y: 'r' };
  let parted = 0;
  for (const { id } of CITIES) {
    useTown(id);
    for (const n of lights()) {
      if (n.groups.length > 2) parted++;
      for (const c of waysOf(n)) {
        const seen = Array.from({ length: LONGEST_RED * 16 }, (_, k) => state(c, k / 4));
        const name = `${id} ${n.id} ${c.id}`;
        seen.forEach((now, k) => k && now !== seen[k - 1] && assert.equal(now, next[seen[k - 1]], name));
        const rounds = seen
          .map((now) => now[0])
          .join('')
          .match(/g+|[^g]+/g)
          .slice(1, -1);
        const longest = (sign) =>
          Math.max(...rounds.filter((s) => s.startsWith('g') === sign).map((s) => s.length)) / 4;
        assert.ok(longest(true) >= SHORTEST_GREEN, `${name}: green for ${longest(true)} s`);
        assert.ok(longest(false) <= LONGEST_RED, `${name}: red for ${longest(false)} s`);
      }
    }
  }
  assert.ok(parted >= CITIES.length, 'lights with a third group: ' + parted);
});

const metresFrom = (n, e) => hyp((e.na.x + e.nb.x) / 2 - n.x, (e.na.z + e.nb.z) / 2 - n.z);
const streetNear = (n) =>
  MAP.edgeList
    .filter((e) => e.lane[0]?.len > 20 && e.na !== n && e.nb !== n && metresFrom(n, e) > 40)
    .sort((a, b) => metresFrom(n, a) - metresFrom(n, b))[0];

test('a car that waits in a street shorter than itself moves up and keeps the junction behind it free', () => {
  let driven = 0;
  for (const { id } of CITIES) {
    useTown(id);
    const ways = lights()
      .flatMap(waysOf)
      .filter((c) => !c.in.pairLink && !c.lead && c.in.lane[c.inIdx].len < 9 && !c.in.noAI);
    for (const c of ways) {
      driven++;
      putCar(streetNear(c.node), 0, 5);
      const w = mkVeh('car');
      placeOnLane(w, c.in, c.inIdx, 0.5);
      Object.assign(w, { next: c, after: null, v: 1, aggr: false });
      TR.density = 0;
      TR.veh = [w];
      TR.time = Array.from({ length: 200 }, (_, k) => k).find((t) =>
        [0, 4, 8, 11].every((s) => state(c, t + s) === 'r'),
      );
      for (let k = 0; k < 300; k++) trafficStep(1 / 30);
      const over = w.len / 2 - w.s;
      assert.ok(TR.veh.includes(w));
      assert.equal(w.e, c.in, `${id} ${c.id}: it does not wait`);
      assert.ok(over < 0.5, `${id} ${c.id}: ${over.toFixed(1)} m of the car stand in the junction`);
    }
  }
  assert.ok(driven >= CITIES.length, 'short streets: ' + driven);
});
