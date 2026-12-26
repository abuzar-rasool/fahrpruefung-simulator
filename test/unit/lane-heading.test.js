import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { polyFrame } from '../../js/core/carriageway.js';
import { heightAt } from '../../js/core/levels.js';
import { MAP } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { Poly, wrapPi } from '../../js/core/util.js';
import { trafficPose } from '../../js/render/motion.js';
import { roadProfiles } from '../../js/render/road-height.js';
import { VR, vehInit, vehSync } from '../../js/render/world.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, endNode, mkVeh, navInfo, placeOnLane, setPose, stepVeh, trafficInit } from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

const degrees = (a) => (Math.abs(a) * 180) / Math.PI;

realTown('offenbach');

function emptyStreets() {
  playerReset(-9999, -9999, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], player: null, bus: null, time: 0 });
}

function before(conn, toLine, type = 'car') {
  const v = mkVeh(type);
  Object.assign(v, { aggr: false, v0f: 1, after: { e: conn.in, idx: conn.inIdx, c: conn } });
  if (type === 'bike') Object.assign(v, { carLane: true, lo: -0.55 });
  placeOnLane(v, conn.in, conn.inIdx, 0);
  v.s = v.poly.len - toLine;
  setPose(v);
  return v;
}

function advance(v, distance) {
  v.s += distance;
  if (v.s >= v.poly.len) {
    v.s -= v.poly.len;
    if (v.conn) {
      v.lastConn = v.conn;
      placeOnLane(v, v.conn.out, v.conn.outIdx, v.s);
      return;
    }
    v.conn = v.next;
    v.poly = v.conn.poly;
    v.next = null;
  }
  setPose(v);
}

const turned = (headings) =>
  headings.slice(1).map((h, i) => degrees(wrapPi(h - headings[i])) * Math.sign(wrapPi(h - headings[i])));
const roughest = (headings) => {
  const rate = turned(headings);
  return Math.max(...rate.slice(1).map((r, i) => Math.abs(r - rate[i])));
};
const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];

function realTurns(wanted) {
  const good = MAP.nodeList
    .flatMap((n) => n.conns || [])
    .filter((c) => !c.bike && !c.closed && !c.out.noAI && /left|right/.test(c.turn))
    .filter((c) => c.poly.len > 6 && c.poly.len < 30 && c.out.lane[c.outIdx].len > 12 && c.in.lane[c.inIdx].len > 12);
  const every = Math.floor(good.length / wanted);
  return good.filter((c, i) => i % every === 0);
}

const goesOnWithoutTurnLane = ({ out, outIdx }) =>
  (endNode(out, outIdx).connMap?.[out.id] || []).some(
    (c) => !c.bike && !c.closed && !c.out.noAI && !c.far && !c.appr && !c.lead,
  );

function driveThrough(conn, each, { type = 'car', speed = 6 } = {}) {
  const v = before(conn, 5, type);
  v.v = speed;
  for (let clock = 0; v.next === conn || v.conn || v.s < 5; clock += DT) {
    each(v, clock);
    advance(v, speed * DT);
  }
}

test('on real turns the drawn car swings round evenly where the driven lane bends in corners', () => {
  emptyStreets();
  const drawn = [];
  const driven = [];
  for (const conn of realTurns(60)) {
    const seen = [];
    const raw = [];
    driveThrough(conn, (v, clock) => {
      seen.push(trafficPose(v, clock, DT / 2).h);
      raw.push(v.h);
    });
    drawn.push(roughest(seen));
    driven.push(roughest(raw));
    assert.ok(roughest(seen) < 1.5, `${conn.id} jerks by ${roughest(seen)} degrees`);
  }
  assert.ok(drawn.length >= 60);
  assert.ok(middle(driven) > 5, `driven ${middle(driven)}`);
  assert.ok(middle(drawn) < 0.4, `drawn ${middle(drawn)}`);
});

test('the drawn car keeps its simulated place and its axles stray no further from the driven lane than before', () => {
  emptyStreets();
  const off = { drawn: [], driven: [] };
  for (const conn of realTurns(70).filter(goesOnWithoutTurnLane)) {
    const path = [];
    driveThrough(conn, (v) => path.push({ x: v.x, z: v.z }));
    const fromPath = (v, h) =>
      Math.max(
        ...[1.3, -1.3].map((axle) => {
          const x = v.x + Math.cos(h) * axle;
          const z = v.z + Math.sin(h) * axle;
          return Math.min(...path.map((p) => Math.hypot(p.x - x, p.z - z)));
        }),
      );
    let i = 0;
    driveThrough(conn, (v, clock) => {
      const kept = { ...v };
      const shown = trafficPose(v, clock, 0);
      assert.deepEqual({ ...v }, kept);
      assert.deepEqual([shown.x, shown.z], [v.x, v.z]);
      if (i++ < 15 || i > path.length - 15) return;
      off.drawn.push(fromPath(v, shown.h));
      off.driven.push(fromPath(v, v.h));
    });
  }
  const average = (list) => list.reduce((a, b) => a + b) / list.length;
  assert.ok(average(off.drawn) < average(off.driven) + 0.01);
  assert.ok(Math.max(...off.drawn) <= Math.max(...off.driven));
});

for (const type of ['car', 'bike'])
  test(`the direction of a ${type} runs on without a step from one simulation step to the next`, () => {
    emptyStreets();
    const turns = realTurns(400).filter(
      (c) => type === 'car' || (!c.in.blane && !c.out.blane && goesOnWithoutTurnLane(c)),
    );
    assert.ok(turns.length > 200);
    for (const conn of turns) {
      let last = null;
      driveThrough(
        conn,
        (v, clock) => {
          const now = trafficPose(v, clock, 0).h;
          if (last != null) assert.ok(degrees(wrapPi(now - last)) < 1e-6, conn.id);
          last = trafficPose(v, clock, DT).h;
        },
        { type },
      );
    }
  });

test('a car that stops in the middle of a turn keeps the direction it was drawn in', () => {
  emptyStreets();
  for (const conn of realTurns(20)) {
    const v = before(conn, 0.05);
    let clock = 0;
    for (v.v = 6; !v.conn || v.s < conn.poly.len / 2; clock += DT) {
      trafficPose(v, clock, 0);
      advance(v, v.v * DT);
    }
    const moving = trafficPose(v, clock, 0).h;
    v.v = 0;
    for (const lead of [0, DT / 2, DT]) {
      clock += DT;
      const { x, z, h } = trafficPose(v, clock, lead);
      assert.deepEqual([x, z, h], [v.x, v.z, moving]);
    }
  }
});

test('a car leaving a parking space leans out and straightens without a jerk', () => {
  emptyStreets();
  const e = MAP.edgeList.find((q) => !q.noAI && q.lane[0]?.len > 120 && q.lane[0].p.length === 2);
  const v = mkVeh('car');
  Object.assign(v, { aggr: false, v0f: 0.75, pull: { t: 3, wait: 2.4, go: true, usual: 0.9 } });
  placeOnLane(v, e, 0, 20);
  v.lo = -2.2;
  setPose(v);
  TR.veh.push(v);
  const drawn = [];
  const driven = [];
  for (let i = 0; i < 6 * 60; i++) {
    drawn.push(trafficPose(v, TR.time, 0).h);
    driven.push(v.h);
    TR.time += DT;
    navInfo(v);
    stepVeh(v, DT);
  }
  assert.equal(v.pull, null);
  const lane = e.lane[0].heading(0);
  assert.ok(Math.max(...turned(driven).map(Math.abs)) > 20);
  assert.ok(Math.max(...turned(drawn).map(Math.abs)) < 2, `${Math.max(...turned(drawn).map(Math.abs))}`);
  assert.ok(Math.max(...drawn.map((h) => degrees(wrapPi(h - lane)))) > 5);
  assert.ok(degrees(wrapPi(drawn.at(-1) - lane)) < 0.1);
});

test('a bus leaves its stop smoothly and is moved between driving steps like the other traffic', () => {
  emptyStreets();
  const lane = new Poly([
    { x: 0, z: 0 },
    { x: 200, z: 0 },
  ]);
  const bus = {
    type: 'bus',
    parked: true,
    st: 'stop',
    e: { lane: [lane] },
    idx: 0,
    s: 40,
    len: 11.5,
    wid: 2.5,
    v: 0,
    lo: 3,
  };
  Object.assign(bus, { x: 40, z: 3, h: 0 });
  assert.equal(trafficPose(bus, 0, 0).h, 0);
  Object.assign(bus, { st: 'go', v: 3, h: -0.16 });
  const drawn = [];
  for (let clock = DT; clock < 9; clock += DT) {
    bus.s += bus.v * DT;
    bus.lo = Math.max(0, bus.lo - bus.v * DT * 0.2);
    Object.assign(bus, { x: bus.s, z: bus.lo, h: bus.lo > 0.05 ? -0.16 : 0 });
    drawn.push(trafficPose(bus, clock, 0).h);
    assert.ok(trafficPose(bus, clock, DT / 2).x > bus.x);
  }
  assert.ok(Math.max(...turned(drawn).map(Math.abs)) < 0.4);
  assert.ok(Math.min(...drawn) < -0.15);
  assert.ok(Math.abs(drawn.at(-1)) < 0.01);
});

test('a lorry on a motorway bend turns evenly in both directions', () => {
  const bend = new Poly(
    Array.from({ length: 60 }, (_, i) => ({ x: 400 * Math.sin(i / 20), z: 400 - 400 * Math.cos(i / 20) })),
  );
  for (const dir of [1, -1]) {
    const cw = polyFrame(bend, 0);
    const lorry = {
      type: 'truck',
      ab: true,
      old: { cw, dir },
      dir: 0,
      d: 3,
      s: dir > 0 ? 100 : 900,
      len: 12,
      wid: 2.5,
      v: 25,
    };
    const drawn = [];
    const driven = [];
    for (let clock = 0; clock < 20; clock += DT) {
      Object.assign(lorry, cw.world(lorry.s, lorry.d), { h: cw.worldHeading(lorry.s, dir > 0 ? 0 : Math.PI) });
      drawn.push(trafficPose(lorry, clock, 0).h);
      driven.push(lorry.h);
      assert.ok(degrees(wrapPi(drawn.at(-1) - lorry.h)) < 3);
      lorry.s += lorry.v * dir * DT;
    }
    assert.ok(roughest(driven) > 2);
    assert.ok(roughest(drawn) < 0.3, `${roughest(drawn)}`);
  }
});

test('parked cars, people and cars moved to another street never borrow a direction', () => {
  emptyStreets();
  const parked = { type: 'car', parked: true, e: MAP.edgeList[0], idx: 0, s: 5, x: 1, z: 2, h: 0.7, v: 0, len: 4.3 };
  assert.ok(trafficPose(parked, 0, DT) === parked);
  const person = { type: 'ped', e: MAP.edgeList[0], idx: 0, s: 5, x: 1, z: 2, h: 0.7, v: 1 };
  const shown = trafficPose(person, 0, DT);
  assert.deepEqual([shown.x, shown.z, shown.h], [person.x, person.z, person.h]);
  const [here, there] = MAP.edgeList.filter((q) => !q.noAI && q.lane[0]?.len > 120 && q.lane[0].p.length === 2);
  const v = mkVeh('car');
  placeOnLane(v, here, 0, 40);
  Object.assign(v, { v: 5, loH: 0.4 });
  setPose(v);
  trafficPose(v, 0, 0);
  placeOnLane(v, there, 0, 40);
  v.loH = 0;
  setPose(v);
  assert.ok(degrees(wrapPi(trafficPose(v, DT, 0).h - v.h)) < 1e-6);
});

test('on a slope the car stands on the road at the place where it is drawn', () => {
  emptyStreets();
  vehInit(new THREE.Scene());
  const profiles = roadProfiles(MAP);
  const rise = (e, s) => heightAt(profiles.get(e), s + 0.25) - heightAt(profiles.get(e), s);
  const e = MAP.edgeList.find(
    (q) => profiles.get(q) && !q.noAI && q.lane[0]?.len > 60 && rise(q, q.trimA + 30) > 0.008,
  );
  const v = mkVeh('car');
  placeOnLane(v, e, 0, 30);
  v.v = 14;
  TR.veh.push(v);
  vehSync(0, P, null, null, DT);
  const body = new THREE.Matrix4();
  VR.body.getMatrixAt(0, body);
  const [x, y, z] = body.elements.slice(12, 15);
  const height = (px, pz) => heightAt(profiles.get(e), e.poly.project(px, pz).s);
  assert.ok(Math.abs(height(x, z) - height(v.x, v.z)) > 0.005);
  assert.ok(Math.abs(y - height(x, z)) < 1e-4, `${y} instead of ${height(x, z)}`);
});
