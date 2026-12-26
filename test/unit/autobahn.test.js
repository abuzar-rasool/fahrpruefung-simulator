import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { CITY, MAP, buildMap, locate, setCityGraph } from '../../js/core/map.js';
import { CW, laneClosed, laneEnding, rightEdge } from '../../js/core/carriageway.js';
import { useAutobahn } from '../../js/core/autobahn.js';
import { LEVEL, heightAt, levelAt } from '../../js/core/levels.js';
import { town } from '../helpers/game.js';
import { AUTOBAHN_SEEDS, sameCity, useCity } from '../helpers/fingerprint.js';
import { SIM } from '../../js/core/state.js';
import { driveStep, laneHeadingForKeySteering, startSimDrive } from '../../js/sim/drive.js';
import { EX, latStart } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { placesFor } from '../../js/sim/topic-places.js';

const close = () => {
  MAP.city = false;
  MAP.cityOnly = false;
  MAP.town = undefined;
  MAP.built = false;
};
after(close);

test('the real A 3 eastbound becomes the carriageway, from the Offenbacher Kreuz entry to the AS 53 exit lane', () => {
  sameCity(1, 'exam');
  assert.ok(CW.on && !CW.straight);
  assert.equal(CW.laneE.length, 4);
  assert.equal(CW.accel, null, 'the entry adds a lane, it is not an acceleration lane');
  assert.ok(CW.decel[1] - CW.decel[0] >= 120, 'exit lane');
  const sIn = CW.exits['52'];
  assert.ok(CW.decel[1] - sIn > 5000 && CW.decel[1] - sIn < 6500, `${CW.decel[1] - sIn} m on the A 3`);
  assert.equal(CW.limitAt(sIn + 1000), Infinity);
  const exit = MAP.nodes[MAP.role.abExit];
  const f = CW.local(exit.x, exit.z);
  assert.ok(Math.abs(f.s - CW.decel[1]) < 1 && Math.abs(f.d) < CW.lw);
  assert.equal(MAP.edges[MAP.role.abEntryRamp].kind, 'ramp');
  assert.equal(MAP.edges[MAP.role.exitRamp].kind, 'ramp');
  assert.equal(MAP.edges[MAP.role.exitRamp].na, exit);
});

test('the number of the Autobahn and its exits come from the city, not from the code', () => {
  useCity(1, 'exam');
  const [graph, facts] = [CITY.graphs.offenbach, CITY.facts.offenbach];
  const number = { 52: '25', 53: '26' };
  try {
    setCityGraph(
      {
        ...graph,
        exits: Object.fromEntries(Object.entries(number).map(([old, ref]) => [ref, graph.exits[old]])),
        ways: graph.ways.map((w) => (w.ref === 'A 3' ? { ...w, ref: 'A 33' } : w)),
      },
      facts,
    );
    MAP.built = false;
    buildMap();
    assert.equal(MAP.ab.ref, 'A 33');
    assert.deepEqual(Object.keys(MAP.ab.list), ['main'], 'two exits, so no detour');
    assert.deepEqual(Object.keys(CW.exits), ['25', '26']);
  } finally {
    setCityGraph(graph, facts);
    close();
  }
});

test('the number of the Autobahn and its exits come from the city, not from the code', () => {
  useCity(1, 'exam');
  const [graph, facts] = [CITY.graphs.offenbach, CITY.facts.offenbach];
  const number = { 52: '25', 53: '26' };
  try {
    setCityGraph(
      {
        ...graph,
        exits: Object.fromEntries(Object.entries(number).map(([old, ref]) => [ref, graph.exits[old]])),
        ways: graph.ways.map((w) => (w.ref === 'A 3' ? { ...w, ref: 'A 33' } : w)),
      },
      facts,
    );
    MAP.built = false;
    buildMap();
    assert.equal(MAP.ab.ref, 'A 33');
    assert.deepEqual(Object.keys(MAP.ab.list), ['main'], 'two exits, so no detour');
    assert.deepEqual(Object.keys(CW.exits), ['25', '26']);
  } finally {
    setCityGraph(graph, facts);
    close();
  }
});

test('the A 3 has a carriageway for every way through: exit AS 53, on to AS 54, and back westbound to AS 53 or AS 52', () => {
  sameCity(1, 'exam');
  const L = MAP.ab.list;
  assert.deepEqual(Object.keys(L).sort(), ['back', 'back2', 'detour', 'main']);
  assert.equal(CW.name, 'main');
  assert.equal(L.main.next, 'detour');
  assert.equal(L.detour.after, 'back');
  assert.equal(L.back.next, 'back2');
  const gap = L.detour.spec.exits['54'] - L.main.spec.exits['53'];
  assert.ok(gap > 4000 && gap < 5000, `${gap} m from AS 53 to AS 54`);
  for (const s of [100, 3000, L.main.spec.decel[1]]) {
    const a = L.main.frame.world(s, 2);
    const b = L.detour.frame.world(s, 2);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6, 'the detour keeps the frame, so traffic keeps its place');
  }
  assert.equal(L.detour.roles.abEntry, L.main.roles.abEntry);
  const east = MAP.edges[L.main.spec.chain[0]];
  const west = MAP.edges[L.back.spec.chain[0]];
  assert.ok((east.nb.x - east.na.x) * (west.nb.x - west.na.x) < 0, 'opposite directions');
  assert.ok(L.back.spec.chain.every((id) => !L.detour.spec.chain.includes(id)));
  assert.equal(MAP.edges[L.back.roles.abEntryRamp].kind, 'ramp');
  assert.ok(L.back.spec.accel, 'the AS 54 entry has its acceleration lane');
  assert.ok(L.back2.spec.exits['52'] > L.back.spec.exits['53']);
});

test('past AS 54 the right lane ends where the OSM data has 3 lanes, the other carriageways keep their lanes', () => {
  sameCity(1, 'exam');
  const L = MAP.ab.list;
  assert.equal(L.main.spec.laneE.length, 4);
  assert.equal(L.main.spec.drop, null);
  assert.equal(L.back.spec.laneE.length, 3);
  assert.equal(L.back.spec.drop, null);
  assert.equal(L.back2.spec.drop, null);
  const { drop, dropN, chain } = L.detour.spec;
  assert.equal(dropN, 1);
  assert.equal(MAP.edges[chain[chain.indexOf('q1415')]].nl[0], 3);
  assert.ok(drop[0] < drop[1] && drop[1] - drop[0] >= 200);
  assert.ok(drop[0] > L.detour.spec.exits['54'] - 400 && drop[1] >= L.detour.spec.exits['54'] - 1);
  assert.ok(MAP.edges.q2882.laneEnd && MAP.edges.q1416.laneEnd);
  useAutobahn(MAP, 'detour');
  assert.equal(CW.dropN, 1);
  const before = CW.world(drop[0] - 100, CW.laneE[1]);
  const clear = CW.local(before.x, before.z);
  assert.ok(Math.abs(clear.d - CW.laneE[1]) < 1e-6);
  const e = MAP.edges.q1415;
  const q = CW.world(drop[1] + 100, CW.laneE[1]);
  const pr = e.poly.project(q.x, q.z);
  assert.ok(Math.abs(Math.abs(pr.d) - 3.75) < 0.2, 'the left lane sits on the 3-lane road, one lane from the centre');
  assert.ok(Math.abs(rightEdge(drop[0] - 10) - CW.dEdgeE) < 1e-6);
  assert.ok(Math.abs(rightEdge(drop[1] + 100) - (CW.dEdgeE - CW.lw)) < 1e-6);
  assert.ok(laneEnding(drop[0] + 1) && !laneClosed(drop[0] + 1) && laneClosed(drop[1] + 1));
  useAutobahn(MAP, 'main');
});

test('bridges and tunnels give streets a level, and a car on one level is not placed on the street above or below', () => {
  sameCity(1, 'exam');
  const up = MAP.edgeList.filter((e) => e.levels && e.levels.some(([, , l]) => l > 0));
  assert.ok(up.length > 20, `${up.length} streets with a bridge`);
  const e = up.find((q) => q.levels.some(([a, b]) => b - a > 20));
  const [a, b] = e.levels.find(([p, q]) => q - p > 20);
  const s = (a + b) / 2;
  assert.equal(levelAt(e, s), 1);
  assert.equal(heightAt(e, s), LEVEL.height);
  assert.ok(heightAt(e, a - 10) > 0 && heightAt(e, a - 10) < LEVEL.height);
  const q = e.poly.at(s);
  assert.equal(locate(q.x, q.z, 1, e).e, e);
  assert.notEqual(locate(q.x, q.z, 0)?.e, e);
});

test('a car that keeps its lane on the slanting A 3 moves straight ahead for the examiner, the steering help and the indicator', () => {
  const { steer } = SIM.opt;
  try {
    sameCity(1, 'exam');
    SIM.opt.steer = 'keys';
    for (const { spot, id } of placesFor(MAP, 'autobahn').filter((place) => place.kind === 'leave')) {
      startSimDrive('free', true, spot);
      assert.ok(Math.abs(Math.sin(spot.h)) > 0.02, `${id} does not run along the map axis`);
      driveStep(1 / 60, { keySteer: true }, null);
      driveStep(1 / 60, { keySteer: true, gas: true }, null);
      const heading = laneHeadingForKeySteering({ keySteer: true });
      assert.ok(Math.abs(Math.sin(heading - spot.h)) < 0.01, `${id}: ${heading} for a lane at ${spot.h}`);
      P.ind = 1;
      for (let i = 0; i < 60; i++) driveStep(1 / 60, { keySteer: true }, null);
      for (const side of [-1, 1]) assert.ok(EX.t - latStart(side) < 0.1, `${id}: no lane change under way`);
      EX.ab.lcT = EX.t - 1.55;
      driveStep(1 / 60, { keySteer: true }, null);
      assert.equal(P.ind, 0, `${id}: the indicator goes out after the lane change`);
    }
  } finally {
    SIM.opt.steer = steer;
  }
});

test('an exam in the city drives onto the A 3 and leaves it at AS 53, then comes back into town for its last task', () => {
  sameCity(AUTOBAHN_SEEDS[1], 'exam');
  const ab = MAP.route.filter((st) => st.ab);
  assert.deepEqual(
    ab.map(({ node, out }) => ({ node, out })),
    [{ node: MAP.role.abEntry, out: MAP.role.exitRamp }],
  );
  const k = MAP.route.indexOf(ab[0]);
  assert.equal(MAP.route[k - 1].out, MAP.role.abEntryRamp);
  const back = MAP.route.slice(k + 1).map((st) => MAP.edges[st.out]);
  assert.ok(back.length >= 6, 'streets after the A 3');
  assert.ok(['town', 'zone'].includes(back.at(-1).kind), 'the last task is in town');
  assert.ok(['rev', 'last'].includes(MAP.route.at(-1).task));
  assert.ok(MAP.route.every((st) => st.ab || !CW.chain.includes(st.out)));
});

test('generated towns keep the straight Autobahn and have no levels', () => {
  close();
  town(3);
  assert.ok(CW.on && CW.straight);
  assert.deepEqual(CW.accel, [630, 880]);
  assert.ok(MAP.edgeList.every((e) => !e.levels));
});
