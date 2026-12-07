import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAP,
  START,
  REAL_TOWNS,
  buildMap,
  realTown as chosenTown,
  limitNow,
  townFromSearch,
  yieldsTo,
} from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { TOWNS } from '../../js/data/towns.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

function realTown(id, seed) {
  MAP.town = id;
  MAP.seed = seed;
  buildMap();
  return MAP;
}

function turns() {
  const out = new Set();
  const r = MAP.route;
  for (let i = 1; i < r.length; i++) {
    if (r[i].ab) continue;
    const n = MAP.nodes[r[i].node];
    const from = MAP.edges[r[i - 1].out];
    const c = from && (n.connMap[from.id] || []).find((q) => q.out.id === r[i].out);
    const choice = /^Q/.test(n.id) && n.arms.filter((a) => !a.e.dead).length >= 3;
    if (c && c.turn !== 'straight' && n.type !== 'pass' && choice) out.add(n.id + ':' + from.id + '>' + r[i].out);
  }
  return out;
}

test.after(() => {
  MAP.town = null;
});

test('the real towns are Offenbach and Hanau, chosen with ?town= in the address', () => {
  assert.deepEqual(
    REAL_TOWNS.map((t) => t.id),
    ['offenbach', 'hanau'],
  );
  assert.equal(townFromSearch('?seed=4&town=hanau'), 'hanau');
  assert.equal(townFromSearch('?town=nowhere'), null);
  assert.equal(townFromSearch(''), null);
});

test('a shared route number without a town still opens the generated town, even after picking a real town in the menu', () => {
  SIM.opt.town = 'hanau';
  MAP.town = townFromSearch('?seed=7');
  assert.equal(chosenTown(), null);
  MAP.town = townFromSearch('');
  assert.equal(chosenTown().id, 'hanau');
  SIM.opt.town = 'auto';
  MAP.town = null;
});

for (const T of TOWNS)
  test(`${T.de}: every route number builds a drivable exam that starts at the test centre`, () => {
    for (const seed of SEEDS) {
      realTown(T.id, seed);
      assert.equal(MAP.info.town, T.id);
      assert.ok(MAP.route.length >= 15, `seed ${seed}: route too short`);
      const bad = MAP.route
        .filter((s) => !s.ab)
        .filter((s) => {
          const n = MAP.nodes[s.node];
          const e = MAP.edges[s.out];
          if (!n || !e || (e.na !== n && e.nb !== n)) return true;
          return !Object.values(n.connMap || {}).some((list) => list.some((c) => c.out === e));
        });
      assert.deepEqual(bad, [], `seed ${seed}: undrivable steps`);
      const e = MAP.edges[START.edge];
      const p = e.poly.at(START.s);
      const away = Math.hypot(p.x - T.start[0], p.z - T.start[1]);
      assert.ok(e.centre && e.bay, 'the start is the test-centre car park');
      assert.ok(away < 160, `seed ${seed}: start is ${away.toFixed(0)} m from the test centre`);
      for (const tag of ['lights', 'landstrasse', 'autobahn']) assert.ok(MAP.info.route.tags.includes(tag), tag);
    }
  });

for (const T of TOWNS)
  test(`${T.de}: real streets are curved, not a grid of straight lines`, () => {
    realTown(T.id, 1);
    const curved = MAP.edgeList.filter((e) => /^q/.test(e.id) && e.shape.length >= 3);
    assert.ok(curved.length >= 10, `only ${curved.length} curved streets`);
  });

for (const T of TOWNS)
  test(`${T.de}: the route drives into and out of a Tempo-30 zone`, () => {
    for (const seed of [1, 7]) {
      realTown(T.id, seed);
      const kinds = MAP.route.filter((s) => !s.ab).map((s) => MAP.edges[s.out]);
      let into = 0;
      let out = 0;
      for (let i = 1; i < kinds.length; i++) {
        const a = kinds[i - 1].zone && kinds[i - 1].limit <= 30;
        const b = kinds[i].zone && kinds[i].limit <= 30;
        if (!a && b) into++;
        if (a && !b) out++;
      }
      assert.ok(into >= 1 && out >= 1, `seed ${seed}: in ${into}, out ${out}`);
    }
  });

for (const T of TOWNS)
  test(`${T.de}: the same route number gives the same route, so a drive can be repeated`, () => {
    const route = (seed) => {
      realTown(T.id, seed);
      return JSON.stringify(MAP.route);
    };
    assert.equal(route(7), route(7));
    assert.notEqual(route(7), route(8));
  });

for (const T of TOWNS)
  test(`${T.de}: two drives share well under half of their turns, so the route cannot be learnt by heart`, () => {
    const sets = SEEDS.map((seed) => (realTown(T.id, seed), turns()));
    let sum = 0;
    let pairs = 0;
    for (let i = 0; i < sets.length; i++)
      for (let j = i + 1; j < sets.length; j++) {
        const shared = [...sets[i]].filter((t) => sets[j].has(t)).length;
        sum += shared / ((sets[i].size + sets[j].size) / 2);
        pairs++;
      }
    const mean = sum / pairs;
    assert.ok(mean < 0.35, `on average ${(mean * 100).toFixed(0)} % of the turns in town are the same`);
  });

const heading = (q) => Math.atan2(q.dz, q.dx);

for (const T of TOWNS)
  test(`${T.de}: every lane bends no tighter than a car can follow`, () => {
    realTown(T.id, 1);
    const carTurn = CAR.L / Math.tan(CAR.maxSteer);
    for (const e of MAP.edgeList.filter((q) => /^q/.test(q.id)))
      for (const lane of e.lane) {
        if (!lane) continue;
        for (let s = Math.max(e.trimA, 6) + 3; s < lane.len - e.trimB - 3; s += 1) {
          const turn = Math.abs(wrapPi(heading(lane.at(s + 3)) - heading(lane.at(s - 3))));
          assert.ok(
            6 / turn > carTurn + 1,
            `${e.id} at ${s.toFixed(0)} m bends with a ${(6 / turn).toFixed(1)} m radius`,
          );
        }
      }
  });

for (const T of TOWNS)
  test(`${T.de}: rolling straight into a junction from a curved street is not yet a turn`, () => {
    realTown(T.id, 1);
    let worst = null;
    for (const n of MAP.nodeList)
      for (const a of n.arms) {
        const lane = a.e.lane[a.inIdx];
        if (!lane || !a.canIn || n.type === 'portal') continue;
        const gap = Math.abs(wrapPi(heading(lane.at(lane.len)) - Math.atan2(-a.d.z, -a.d.x)));
        if (!worst || gap > worst.gap) worst = { gap, lane };
      }
    assert.ok(worst.gap > 0.35, 'the town has a street that meets its junction at an angle');
    startSimDrive('exam');
    const q = worst.lane.at(worst.lane.len - 4);
    playerReset(q.x, q.z, heading(q), 3);
    P.hand = false;
    for (let i = 0; i < 180 && !P.jx; i++) driveStep(1 / 60, {}, null);
    assert.ok(P.jx, 'the car reached the junction');
    assert.equal(P.jx.turnT, null);
  });

test('at a light, two side streets that get green together and cross paths do not both have right of way', () => {
  realTown('offenbach', 1);
  const n = MAP.nodeList.find(
    (q) => q.type === 'light' && ['Spessartring', 'Buchhügelallee'].every((s) => q.arms.some((a) => a.e.street === s)),
  );
  const a = n.arms.find((q) => q.e.street === 'Spessartring').e.id;
  const b = n.arms.find((q) => q.e.street === 'Buchhügelallee').e.id;
  const left = n.connMap[a].find((c) => c.out.id === b);
  const right = n.connMap[b].find((c) => c.out.id === a);
  assert.ok(
    n.groups.some((g) => g.includes(a) && g.includes(b)),
    'both streets share a green phase',
  );
  assert.ok(n.cr[left.id + '|' + right.id], 'the two turns cross');
  assert.notEqual(yieldsTo(left, right), yieldsTo(right, left));
});

for (const T of TOWNS)
  test(`${T.de}: every speed limit on a real street is the one OpenStreetMap gives, with no invented 30 zone`, () => {
    for (const seed of [1, 2, 3, 7, 42]) {
      realTown(T.id, seed);
      const conds = new Map((T.conds || []).map(([i, v, plate]) => ['q' + i, { v, plate }]));
      for (const e of MAP.edgeList.filter((q) => /^q/.test(q.id))) {
        const [, , , f, limit] = T.edges[+e.id.slice(1)];
        assert.equal(e.limit, f & 2 ? 10 : limit, `${e.id} ${e.street}`);
        assert.ok(!e.school && !e.temp, `${e.id} ${e.street}: invented school or works zone`);
        const c = conds.get(e.id);
        assert.deepEqual(e.cond ? { v: e.cond.v, plate: e.cond.plate } : null, c || null, `${e.id} ${e.street}`);
      }
    }
  });

test('a real time-limited 30 holds on a weekday daytime drive and not at night', () => {
  const hanau = TOWNS.find((t) => t.id === 'hanau');
  assert.ok(hanau.conds.length, 'Hanau has a real Mo-Fr 30 limit');
  realTown('hanau', 1);
  const e = MAP.edges['q' + hanau.conds[0][0]];
  assert.equal(limitNow(e, { time: 'tag' }), 30);
  assert.equal(limitNow(e, { time: 'nacht' }), e.limit);
});
