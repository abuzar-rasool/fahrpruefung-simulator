import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, yieldsTo, sigState } from '../../js/core/map.js';
import { town, crossingPairs } from '../helpers/game.js';

const SEEDS = [1, 2, 3, 7, 11, 23, 42, 99, 1234, 43051];

const fingerprint = (seed) => {
  town(seed);
  return JSON.stringify({
    nodes: MAP.nodeList.map((n) => [n.id, n.type, Math.round(n.x * 10), Math.round(n.z * 10)]),
    edges: MAP.edgeList.map((e) => [e.id, e.na.id, e.nb.id, e.limit]),
    route: MAP.route,
  });
};

test('the same seed always gives the same town and route (a shared route number must replay exactly)', () => {
  for (const seed of [7, 43051]) assert.equal(fingerprint(seed), fingerprint(seed));
});

test('different seeds give different towns', () => {
  assert.notEqual(fingerprint(1), fingerprint(2));
});

test('every step of the exam route exists and can be driven through its junction', () => {
  for (const seed of SEEDS) {
    town(seed);
    const bad = MAP.route
      .filter((s) => !s.ab)
      .filter((s) => {
        const n = MAP.nodes[s.node];
        const e = MAP.edges[s.out];
        if (!n || !e || (e.na !== n && e.nb !== n)) return true;
        return !Object.values(n.connMap || {}).some((list) => list.some((c) => c.out === e));
      })
      .map((s) => s.node + '>' + s.out);
    assert.deepEqual(bad, [], `seed ${seed}: undrivable route steps`);
    assert.ok(MAP.route.length >= 15, `seed ${seed}: route too short`);
  }
});

test('right before left: of two cars going straight on crossing paths, exactly one gives way', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    town(seed);
    for (const [a, b] of crossingPairs('rvl'))
      if (a.turn === 'straight' && b.turn === 'straight') {
        const y1 = yieldsTo(a, b);
        const y2 = yieldsTo(b, a);
        assert.ok(
          y1 !== y2,
          `seed ${seed} ${a.id} vs ${b.id}: ${y1 ? 'both wait (deadlock)' : 'nobody waits (crash)'}`,
        );
        checked++;
      }
  }
  assert.ok(checked > 20, 'too few right-before-left pairs found: ' + checked);
});

test('priority road: a side-road car waits for the main road, never the other way round', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    town(seed);
    for (const [a, b] of crossingPairs('prio')) {
      const n = a.node;
      const aMain = n.prio.includes(a.in.id);
      const bMain = n.prio.includes(b.in.id);
      if (!aMain && bMain) {
        assert.equal(yieldsTo(a, b), true, `seed ${seed}: side ${a.id} must wait for main ${b.id}`);
        checked++;
      }
      if (aMain && !bMain)
        assert.equal(yieldsTo(a, b), false, `seed ${seed}: main ${a.id} must not wait for side ${b.id}`);
    }
  }
  assert.ok(checked > 20, 'too few priority-road pairs found: ' + checked);
});

const oppositeLefts = (a, b) =>
  a.turn === 'left' && b.turn === 'left' && a.ai.d.x * b.ai.d.x + a.ai.d.z * b.ai.d.z < -0.7;

test('traffic lights: crossing paths never have green at the same time unless one of them must give way', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    town(seed);
    for (const [a, b] of crossingPairs('light')) {
      for (let t = 0; t < 200; t += 0.5) {
        if (sigState(a.node, a.in.id, t, a.turn) === 'g' && sigState(b.node, b.in.id, t, b.turn) === 'g') {
          assert.ok(
            yieldsTo(a, b) || yieldsTo(b, a) || oppositeLefts(a, b),
            `seed ${seed} t=${t}: ${a.id} and ${b.id} both green with no give-way rule`,
          );
        }
      }
      checked++;
    }
  }
  assert.ok(checked > 10, 'too few light pairs found: ' + checked);
});

test('roundabout: cars in the ring never give way to cars entering (yieldsTo is false inside)', () => {
  for (const seed of SEEDS) {
    town(seed);
    for (const [a, b] of crossingPairs('roundabout')) assert.equal(yieldsTo(a, b), false);
  }
});

test('every town has a speed limit that holds only when wet (country road) and one only at night (Hauptstraße)', () => {
  for (const seed of [1, 7, 42]) {
    town(seed);
    const conds = MAP.edgeList
      .filter((e) => e.cond)
      .map((e) => e.cond.when + ':' + e.kind)
      .sort();
    assert.deepEqual(conds, ['night:main', 'wet:land'], `seed ${seed}`);
    assert.ok(
      MAP.route.some((st) => MAP.edges[st.out] && MAP.edges[st.out].cond && MAP.edges[st.out].cond.when === 'wet'),
      `seed ${seed}: the route does not use the wet-limit road`,
    );
  }
});

test('town styles: every town number has one, the choice in the menu wins, and the roads and route stay the same', async () => {
  const { SIM } = await import('../../js/core/state.js');
  const { TOWN_STYLES, townStyle } = await import('../../js/core/map.js');
  const seen = new Set();
  for (let s = 1; s <= 40; s++) seen.add(townStyle(s));
  assert.deepEqual([...seen].sort(), Object.keys(TOWN_STYLES).sort(), 'all styles occur across town numbers');
  assert.equal(townStyle(7, 'dorf'), 'dorf');
  const snap = () => ({
    style: MAP.style,
    edges: MAP.edgeList.map((e) => e.id + ':' + e.len.toFixed(2)).join(),
    route: MAP.route.map((st) => st.node + '>' + st.out).join(),
    pk: MAP.edgeList.filter((e) => e.pk != null).map((e) => e.pk),
  });
  const runs = {};
  for (const st of ['alt', 'dorf']) {
    SIM.opt.townStyle = st;
    town(9);
    runs[st] = snap();
  }
  SIM.opt.townStyle = 'auto';
  assert.equal(runs.alt.style, 'alt');
  assert.equal(runs.dorf.style, 'dorf');
  assert.equal(runs.alt.edges, runs.dorf.edges);
  assert.equal(runs.alt.route, runs.dorf.route);
  assert.ok(
    runs.alt.pk.reduce((a, b) => a + b) > runs.dorf.pk.reduce((a, b) => a + b) * 2,
    'the old town has far more parked cars than the village',
  );
});
