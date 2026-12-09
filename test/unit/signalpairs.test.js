import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState } from '../../js/core/map.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { TR, laneClear, mkVeh, placeOnLane, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';

const CYCLE = 52;

test.after(() => {
  MAP.town = null;
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.built = false;
});

const links = () => MAP.edgeList.filter((e) => e.pairLink);
const inbound = (n) => n.arms.filter((a) => a.canIn).map((a) => a.e.id);
const green = (n, id, t) => sigState(n, id, t, 'straight') === 'g';

test('two lights joined by a short median run one program, and the median opens before the cross street and closes after it', () => {
  useCity(1);
  const list = links();
  assert.ok(list.length >= 30, `only ${list.length} signal pairs kept apart`);
  for (const e of list) {
    const [na, nb] = [e.na, e.nb];
    assert.equal(na.type, 'light', e.id);
    assert.equal(nb.type, 'light', e.id);
    assert.equal(na.sigOff, nb.sigOff, e.id);
    for (const n of [na, nb]) {
      const ids = inbound(n);
      for (let t = 0; t < CYCLE; t += 0.5) {
        const on = ids.filter((id) => green(n, id, t));
        const groups = new Set(on.map((id) => n.groups[0].includes(id)));
        assert.ok(groups.size < 2, `${n.id} at ${t} s: both groups green (${on.join(', ')})`);
      }
      if (!n.pairIn) continue;
      const own = n.groups[0].includes(n.pairIn);
      const outer = ids.filter((id) => id !== n.pairIn && n.groups[0].includes(id) === own);
      for (const id of outer)
        for (let t = 0; t < CYCLE; t += 0.5)
          if (green(n, id, t)) {
            assert.ok(green(n, n.pairIn, t), `${n.id}: ${id} green at ${t} s while the median is not`);
            assert.ok(green(n, n.pairIn, t - 4), `${n.id}: the median opens less than 4 s before ${id}`);
            assert.ok(!/^r/.test(sigState(n, n.pairIn, t + 5, 'straight')), `${n.id}: the median closes with ${id}`);
          }
    }
  }
});

test('no car turns back through a median: a car that came into it by turning does not turn the same way out of it', () => {
  useCity(1);
  setRng(mulberry32(3));
  trafficInit(null);
  const e = links().find((q) => !q.oneway);
  const n = e.na;
  const into = n.conns.find((c) => c.out === e && c.turn === 'left');
  assert.ok(into, 'no left turn into the median');
  for (let k = 0; k < 40; k++) {
    const v = mkVeh('car');
    v.lastConn = into;
    placeOnLane(v, e, into.outIdx, 1);
    assert.notEqual(v.next && v.next.turn, 'left', 'a car turned back through the median');
  }
});

const inMedian = (v) => (v.conn ? v.conn.in.pairLink || v.conn.out.pairLink : !!v.e.pairLink);

function flood(streets, seconds) {
  useCity(1);
  setRng(mulberry32(1));
  trafficInit(null);
  TR.veh = [];
  const pairs = links().filter((e) => streets.includes(e.street));
  const nodes = pairs.flatMap((e) => [e.na, e.nb]);
  const arms = nodes.flatMap((n) => n.arms.filter((a) => a.canIn && !a.e.pairLink));
  const passed = new Map(nodes.map((n) => [n.id, new Map()]));
  const still = new Map();
  let longest = 0;
  let removed = 0;
  const dt = 1 / 30;
  let next = 0;
  for (let k = 0; k * dt < seconds; k++) {
    const t = k * dt;
    if (t >= next) {
      next = t + 2.5;
      for (const a of arms) {
        const ln = a.e.lane[a.inIdx];
        const s = Math.max(2, ln.len - 70);
        if (!laneClear(a.e, a.inIdx, s, 'car', 12)) continue;
        const v = mkVeh('car');
        placeOnLane(v, a.e, a.inIdx, s);
        v.v = 4;
        TR.veh.push(v);
      }
    }
    const before = TR.veh.filter(inMedian);
    trafficStep(dt);
    for (const v of before) if (!TR.veh.includes(v)) removed++;
    for (const v of TR.veh) {
      if (v.conn && passed.has(v.conn.node.id)) passed.get(v.conn.node.id).set(v.id, Math.floor(t / CYCLE));
      if (!inMedian(v) || v.v > 0.2) {
        still.delete(v);
        continue;
      }
      const s0 = still.has(v) ? still.get(v) : t;
      still.set(v, s0);
      longest = Math.max(longest, t - s0);
    }
  }
  return { pairs, passed, longest, removed, cycles: Math.floor(seconds / CYCLE) };
}

test('under a flood of cars the median pairs at Waldstraße and Sprendlinger Landstraße keep moving every cycle', () => {
  const { pairs, passed, longest, removed, cycles } = flood(['Waldstraße', 'Sprendlinger Landstraße'], 600);
  assert.ok(pairs.length >= 2, 'the pairs are not kept apart');
  for (const [id, cars] of passed)
    for (let c = 1; c < cycles; c++) {
      const through = [...cars.values()].filter((q) => q === c).length;
      assert.ok(through > 0, `${id}: no car through in cycle ${c}`);
    }
  assert.ok(longest < 2 * CYCLE, `a car stood ${longest.toFixed(0)} s in a median`);
  assert.ok(removed <= 2, `${removed} cars stuck on their way out of a median were taken off the road`);
});
