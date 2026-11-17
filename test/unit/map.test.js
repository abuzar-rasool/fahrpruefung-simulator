'use strict';
// Town generator, exam route and right-of-way rules (js/map.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const { town } = require('../helpers/sim');

const SEEDS = [1, 2, 3, 7, 11, 23, 42, 99, 1234, 43051];

const fingerprint = (sim) => sim.run(`JSON.stringify({
  nodes: MAP.nodeList.map((n) => [n.id, n.type, Math.round(n.x * 10), Math.round(n.z * 10)]),
  edges: MAP.edgeList.map((e) => [e.id, e.na.id, e.nb.id, e.limit]),
  route: MAP.route })`);

test('the same seed always gives the same town and route (a shared route number must replay exactly)', () => {
  for (const seed of [7, 43051]) assert.equal(fingerprint(town(seed)), fingerprint(town(seed)));
});

test('different seeds give different towns', () => {
  assert.notEqual(fingerprint(town(1)), fingerprint(town(2)));
});

test('every step of the exam route exists and can be driven through its junction', () => {
  for (const seed of SEEDS) {
    const bad = town(seed).run(`MAP.route.filter((s) => !s.ab).filter((s) => {
      const n = MAP.nodes[s.node], e = MAP.edges[s.out];
      if (!n || !e || (e.na !== n && e.nb !== n)) return true;
      return !Object.values(n.connMap || {}).some((list) => list.some((c) => c.out === e));
    }).map((s) => s.node + '>' + s.out)`);
    assert.deepEqual([...bad], [], `seed ${seed}: undrivable route steps`);
    assert.ok(town(seed).run('MAP.route.length') >= 15, `seed ${seed}: route too short`);
  }
});

// All pairs of car paths that cross at a node of the given type
const crossingPairs = (sim, type) => sim.run(`(() => { const out = [];
  for (const n of MAP.nodeList) if (n.type === '${type}') {
    const cs = Object.values(n.connMap || {}).flat().filter((c) => !c.bike);
    for (const a of cs) for (const b of cs) if (a !== b && a.in !== b.in && n.cr[a.id + '|' + b.id]) out.push([a, b]);
  } return out; })()`);

test('right before left: of two cars going straight on crossing paths, exactly one gives way', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    const sim = town(seed), pairs = crossingPairs(sim, 'rvl');
    for (const [a, b] of pairs) if (a.turn === 'straight' && b.turn === 'straight') {
      const y1 = sim.run('yieldsTo')(a, b), y2 = sim.run('yieldsTo')(b, a);
      assert.ok(y1 !== y2, `seed ${seed} ${a.id} vs ${b.id}: ${y1 ? 'both wait (deadlock)' : 'nobody waits (crash)'}`);
      checked++;
    }
  }
  assert.ok(checked > 20, 'too few right-before-left pairs found: ' + checked);
});

test('priority road: a side-road car waits for the main road, never the other way round', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    const sim = town(seed), yieldsTo = sim.run('yieldsTo');
    for (const [a, b] of crossingPairs(sim, 'prio')) {
      const n = a.node, aMain = n.prio.includes(a.in.id), bMain = n.prio.includes(b.in.id);
      if (!aMain && bMain) { assert.equal(yieldsTo(a, b), true, `seed ${seed}: side ${a.id} must wait for main ${b.id}`); checked++; }
      if (aMain && !bMain) assert.equal(yieldsTo(a, b), false, `seed ${seed}: main ${a.id} must not wait for side ${b.id}`);
    }
  }
  assert.ok(checked > 20, 'too few priority-road pairs found: ' + checked);
});

// Opposite left turners both have green and pass in front of each other (no give-way rule between them, StVO);
// the AI handles the crossing paths because a car already in the junction goes first.
const oppositeLefts = (a, b) => a.turn === 'left' && b.turn === 'left' && a.ai.d.x * b.ai.d.x + a.ai.d.z * b.ai.d.z < -0.7;

test('traffic lights: crossing paths never have green at the same time unless one of them must give way', () => {
  let checked = 0;
  for (const seed of SEEDS) {
    const sim = town(seed), sig = sim.run('sigState'), yieldsTo = sim.run('yieldsTo');
    for (const [a, b] of crossingPairs(sim, 'light')) {
      for (let t = 0; t < 200; t += 0.5) {
        if (sig(a.node, a.in.id, t, a.turn) === 'g' && sig(b.node, b.in.id, t, b.turn) === 'g') {
          assert.ok(yieldsTo(a, b) || yieldsTo(b, a) || oppositeLefts(a, b), `seed ${seed} t=${t}: ${a.id} and ${b.id} both green with no give-way rule`);
        }
      }
      checked++;
    }
  }
  assert.ok(checked > 10, 'too few light pairs found: ' + checked);
});

test('a roundabout: cars in the ring never give way to cars entering (yieldsTo is false inside)', () => {
  for (const seed of SEEDS) {
    const sim = town(seed), yieldsTo = sim.run('yieldsTo');
    for (const [a, b] of crossingPairs(sim, 'roundabout')) assert.equal(yieldsTo(a, b), false);
  }
});
