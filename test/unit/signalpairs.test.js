import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, sigState, yieldsTo } from '../../js/core/map.js';
import { hyp, mulberry32, setRng } from '../../js/core/util.js';
import { TR, laneClear, mkVeh, mustWait, placeOnLane, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { useCity } from '../helpers/fingerprint.js';

const CYCLE = 52;
const NEAR = 250;

useCity(1);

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

const throughBoth = (from, e, to) => {
  const straight = from.conns.filter((c) => c.out === e && !c.bike && c.turn === 'straight');
  const onward = (to.connMap[e.id] || []).filter((c) => !c.bike);
  const ahead = onward.filter((c) => c.turn === 'straight');
  const lag = 2 + e.lane[e.na === from ? 0 : 1].len / 8;
  let open = 0;
  let both = 0;
  for (const c of straight)
    for (let t = 0; t < from.sigCycle; t++) {
      if (sigState(from, c.in.id, t, c.sigTurn || c.turn) !== 'g') continue;
      open++;
      if ((ahead.length ? ahead : onward).some((o) => sigState(to, e.id, t + lag, o.sigTurn || o.turn) === 'g')) both++;
    }
  return open ? both / open : null;
};

test('lights a few metres apart are green together, so more than one car gets through both', () => {
  const shares = [];
  for (const e of MAP.edgeList) {
    if (e.na.type !== 'light' || e.nb.type !== 'light') continue;
    for (const [idx, from, to] of [
      [0, e.na, e.nb],
      [1, e.nb, e.na],
    ]) {
      if (!e.lane[idx] || (!e.pairLink && e.lane[idx].len > 25)) continue;
      assert.equal(from.sigCycle, to.sigCycle, e.id + ': one cycle for both');
      const share = throughBoth(from, e, to);
      if (share != null) shares.push({ id: e.id, share });
    }
  }
  assert.ok(shares.length > 80, 'short ways: ' + shares.length);
  const never = shares.filter((q) => !q.share).map((q) => q.id);
  assert.deepEqual(never, [], 'never green together');
  const mean = shares.reduce((sum, q) => sum + q.share, 0) / shares.length;
  assert.ok(mean > 0.8, 'shared green: ' + mean.toFixed(2));
  assert.ok(shares.find((q) => q.id === 'q2283').share > 0.8, 'Eberhard-von-Rochow-Straße');
});

test('a longer cycle still shows every light in the right order, and never green for both streets', () => {
  const next = { r: 'ry', ry: 'g', g: 'y', y: 'r' };
  const lights = MAP.nodeList.filter((n) => n.sigCycle && !n.paired);
  assert.ok(lights.length > 20, 'coordinated lights: ' + lights.length);
  for (const n of lights) {
    const ids = inbound(n);
    for (const id of ids) {
      let before = sigState(n, id, 0, 'straight');
      const seen = new Set([before]);
      for (let t = 0.25; t <= n.sigCycle; t += 0.25) {
        const now = sigState(n, id, t, 'straight');
        if (now !== before) assert.equal(now, next[before], `${n.id} ${id} at ${t} s`);
        seen.add((before = now));
      }
      assert.equal(seen.size, 4, `${n.id} ${id} shows ${[...seen]}`);
    }
    for (let t = 0; t < n.sigCycle; t += 0.5) {
      const on = ids.filter((id) => green(n, id, t)).map((id) => n.groups[0].includes(id));
      assert.ok(new Set(on).size < 2, `${n.id} at ${t} s: both streets green`);
    }
  }
});

test('no car turns back through a median: a car that came into it by turning does not turn the same way out of it', () => {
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

function leftTurnsOutOfMedian() {
  return links().flatMap((e) =>
    [e.na, e.nb].flatMap((n) =>
      (n.connMap[e.id] || [])
        .filter((c) => c.turn === 'left' && !c.bike)
        .flatMap((c) => n.conns.filter((o) => !o.bike && o.out === e && yieldsTo(c, o)).map((o) => ({ n, c, o }))),
    ),
  );
}

test('the automatic driver in a median lets an oncoming car pass and only goes first when that car waits', () => {
  useCity(1);
  trafficInit(null);
  const meetings = leftTurnsOutOfMedian().filter(({ n, c, o }) => {
    const both = (t) => green(n, c.in.id, t) && green(n, o.in.id, t);
    const t = Array.from({ length: CYCLE }, (_, k) => k).find((k) => both(k) && both(k + 3));
    if (t == null) return false;
    TR.time = t;
    const comes = { v: 10, apNode: n, apConn: o, apDist: 25, waiting: false };
    const oncoming = Object.assign(mkVeh('car'), comes);
    const learner = () => Object.assign(mkVeh('car'), { isGhost: true });
    TR.veh = [oncoming];
    assert.equal(mustWait(learner(), n, c, 1, 1 / 60, false), 2, c.id + ' in front of ' + o.id);
    Object.assign(oncoming, { waiting: true });
    assert.equal(mustWait(learner(), n, c, 1, 1 / 60, false), 0, c.id + ' although ' + o.id + ' waits');
    return true;
  });
  assert.ok(meetings.length >= 5, 'found ' + meetings.length);
});

test('two left-turning cars that meet in a short median get out of it, also with a car behind each of them', () => {
  useCity(1);
  setRng(mulberry32(1));
  trafficInit(null);
  TR.veh = [];
  const e = MAP.edges.q3088;
  const from = [
    [e.na, 0],
    [e.nb, 1],
  ].map(([n, idx]) => ({ idx, into: n.conns.find((c) => c.out === e && c.outIdx === idx && c.turn === 'straight') }));
  const ends = [e.nb, e.na].map((n) => n.connMap[e.id].find((c) => c.turn === 'left' && !c.bike));
  const cars = from.flatMap(({ idx, into }) =>
    [0, 1].map((behind) => {
      const v = mkVeh('car');
      const [on, side] = [into.in, into.inIdx];
      placeOnLane(v, on, side, on.lane[side].len - 3 - behind * 7);
      v.next = into;
      v.after = { e, idx, c: ends[idx] };
      v.v = 6;
      return v;
    }),
  );
  TR.veh.push(...cars);
  TR.time = 0;
  while (!from.every(({ into }) => green(into.node, into.in.id, TR.time))) TR.time += 0.5;
  const out = new Set();
  for (let k = 0; k < 30 * CYCLE; k++) {
    trafficStep(1 / 30);
    for (const v of cars)
      if (TR.veh.includes(v) && !v.conn && v.e !== e && !from.some(({ into }) => into.in === v.e)) out.add(v);
  }
  assert.equal(out.size, 4, `${out.size} of 4 cars came out of the median within one cycle`);
});

const inMedian = (v) => (v.conn ? v.conn.in.pairLink || v.conn.out.pairLink : !!v.e.pairLink);

function flood(streets, seconds) {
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
      TR.veh = TR.veh.filter((v) => nodes.some((n) => hyp(v.x - n.x, v.z - n.z) < NEAR));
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
