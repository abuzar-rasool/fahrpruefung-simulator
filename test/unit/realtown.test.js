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

test('at a light, a left turn and a street that gets green with it never both have right of way where they cross', () => {
  let pairs = 0;
  for (const T of TOWNS) {
    realTown(T.id, 1);
    for (const n of MAP.nodeList.filter((q) => q.type === 'light' && /^Q/.test(q.id)))
      n.groups.forEach((g, k) => {
        if (n.arrows && k === 0) return;
        const conns = g.flatMap((id) => (n.connMap[id] || []).filter((c) => !c.bike));
        for (const a of conns)
          for (const b of conns) {
            if (a.in === b.in || !n.cr[a.id + '|' + b.id] || (a.turn !== 'left' && b.turn !== 'left')) continue;
            const facing = a.ai.d.x * b.ai.d.x + a.ai.d.z * b.ai.d.z < -0.7;
            if (a.turn === 'left' && b.turn === 'left' && facing) continue;
            assert.ok(yieldsTo(a, b) || yieldsTo(b, a), `${T.id} ${n.id}: ${a.id} and ${b.id} both go`);
            pairs++;
          }
      });
  }
  assert.ok(pairs > 20, `only ${pairs} crossing pairs at lights`);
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

const GATES = {
  offenbach: { street: 'Rowentastraße' },
  hanau: { street: 'Bruchköbeler Landstraße' },
};

const firstTurn = () => MAP.edges[MAP.route[0].out];

for (const T of TOWNS)
  test(`${T.de}: the exam starts in the test centre's own yard and leaves it through the real gate`, () => {
    for (const seed of [1, 4, 9]) {
      realTown(T.id, seed);
      const e = MAP.edges[START.edge];
      assert.ok(e.lot && e.bay && e.bay.side === 1, 'the car waits in a bay on the yard lane');
      const p = e.poly.at(START.s);
      assert.ok(Math.hypot(p.x - T.start[0], p.z - T.start[1]) < 2, 'the bay is where the town data puts it');
      const gate = e.nb;
      assert.ok(Math.hypot(gate.x - T.gate[0], gate.z - T.gate[1]) < 1, 'the yard lane ends at the gate');
      assert.equal(e.na.type, 'deadend');
      assert.ok(
        gate.arms.some((a) => a.e.street === GATES[T.id].street),
        `the gate opens onto ${GATES[T.id].street}`,
      );
      assert.equal(MAP.route[0].node, gate.id, 'the first junction is the gate');
      assert.ok(e.len - START.s > 25, 'there is room to pull out before the gate');
    }
  });

test('Offenbach: the test centre gate is on Rowentastraße within 15 m of the real yard entrance', () => {
  realTown('offenbach', 1);
  const T = TOWNS.find((t) => t.id === 'offenbach');
  const [lat0, lon0, dx, dz] = T.geo;
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  const real = { x: (8.7722552 - lon0) * kx + dx, z: -(50.0870372 - lat0) * 110540 + dz };
  const gate = MAP.edges[START.edge].nb;
  assert.ok(Math.hypot(gate.x - real.x, gate.z - real.z) < 15);
  const out = firstTurn();
  assert.equal(out.street, 'Rowentastraße');
  assert.ok(out.dead && out.exit, 'Rowentastraße is a dead end that the drive only leaves through');
  const at = out.na === gate ? out.nb : out.na;
  assert.equal(at.type, 'light', 'Rowentastraße meets Waldstraße at the traffic lights');
  assert.ok(at.arms.some((a) => a.e.street === 'Waldstraße'));
});

test('Hanau: the yard lane leaves the test centre onto the B 45 opposite Ostheimer Straße', () => {
  realTown('hanau', 1);
  const gate = MAP.edges[START.edge].nb;
  const names = gate.arms.map((a) => a.e.street).filter(Boolean);
  assert.deepEqual([...new Set(names)].sort(), ['Bruchköbeler Landstraße', 'Ostheimer Straße']);
  assert.ok(
    gate.prio.every((id) => MAP.edges[id].street === 'Bruchköbeler Landstraße'),
    'the B 45 has right of way',
  );
});

for (const T of TOWNS)
  test(`${T.de}: no route turns back into the test centre yard or its dead-end street`, () => {
    for (const seed of SEEDS) {
      realTown(T.id, seed);
      const dead = MAP.route.slice(1).filter((s) => MAP.edges[s.out].dead);
      const lead = MAP.route.findIndex((s) => !MAP.edges[s.out].dead);
      assert.ok(
        dead.every((s) => MAP.route.indexOf(s) < lead),
        `seed ${seed}: the route goes back into a dead end`,
      );
    }
  });

test('Offenbach: Eberhard-von-Rochow-Straße meets Waldstraße at traffic lights south of the test centre', () => {
  realTown('offenbach', 1);
  const n = MAP.nodeList.find(
    (q) =>
      q.arms.some((a) => a.e.street === 'Eberhard-von-Rochow-Straße') &&
      q.arms.filter((a) => a.e.street === 'Waldstraße').length === 2,
  );
  assert.ok(n, 'the junction exists');
  assert.equal(n.type, 'light');
  const gate = MAP.edges[START.edge].nb;
  const d = Math.hypot(n.x - gate.x, n.z - gate.z);
  assert.ok(d > 150 && d < 300, `the lights are ${d.toFixed(0)} m from the gate`);
});

for (const T of TOWNS)
  test(`${T.de}: no real building stands on a carriageway`, async () => {
    const { BUILDINGS } = await import(`../../js/data/buildings_${T.id}.js`);
    realTown(T.id, 1);
    const bad = [];
    const check = (px, pz) => {
      for (const e of MAP.edgeList) {
        const b = e.bb;
        if (px < b[0] || px > b[1] || pz < b[2] || pz > b[3]) continue;
        if (e.poly.project(px, pz).dist < e.hw) bad.push(`${e.id} ${px.toFixed(0)},${pz.toFixed(0)}`);
      }
    };
    for (const [, [x, z], walls] of BUILDINGS.parts)
      for (const w of walls) {
        const foot = [];
        for (let i = 0; i + 2 < w.length; i += 3) if (w[i + 1] < 0) foot.push([x + w[i] / 10, z + w[i + 2] / 10]);
        if (foot.length !== 2) continue;
        const [[ax, az], [bx, bz]] = foot;
        const L = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s <= L; s += 1) check(ax + ((bx - ax) * s) / (L || 1), az + ((bz - az) * s) / (L || 1));
      }
    assert.deepEqual(bad.slice(0, 5), []);
    assert.ok(BUILDINGS.parts.length > 1000, 'the whole town has real buildings');
  });

for (const T of TOWNS)
  test(`${T.de}: no route asks for a turn tighter than a car can drive`, () => {
    for (const seed of SEEDS) {
      realTown(T.id, seed);
      for (let i = 1; i < MAP.route.length; i++) {
        const st = MAP.route[i];
        const n = MAP.nodes[st.node];
        const from = MAP.edges[MAP.route[i - 1].out];
        const c = !st.ab && n.type !== 'pass' && (n.connMap[from.id] || []).find((q) => q.out.id === st.out);
        if (c && c.turn !== 'straight')
          assert.ok(c.rmin >= 1.5, `seed ${seed}: ${c.id} has a ${c.rmin.toFixed(1)} m radius`);
      }
    }
  });

for (const T of TOWNS)
  test(`${T.de}: a left-turn lane from OpenStreetMap gets its own lane and a green arrow at the lights`, () => {
    realTown(T.id, 1);
    let lanes = 0;
    for (const [i, end] of T.lefts) {
      const e = MAP.edges['q' + i];
      const n = end === 0 ? e.nb : e.na;
      if (n.type !== 'light' || e.oneway || !e.cs) continue;
      assert.ok(e.tl[end], `${e.id} ${e.street}: no left-turn lane before ${n.id}`);
      assert.ok(n.arrows, `${n.id}: no arrow phase`);
      const left = n.connMap[e.id].find((c) => c.turn === 'left' && !c.bike);
      if (left) assert.ok(left.appr, `${e.id}: the left turn does not start from the turn lane`);
      lanes++;
    }
    assert.ok(lanes >= 3, `only ${lanes} real left-turn lanes`);
    for (const e of MAP.edgeList.filter((q) => /^q/.test(q.id)))
      for (const idx of [0, 1])
        if (e.tl[idx])
          assert.ok(
            T.lefts.some(([i, end]) => 'q' + i === e.id && end === idx),
            `${e.id} ${e.street}: a left-turn lane OpenStreetMap does not have`,
          );
  });
