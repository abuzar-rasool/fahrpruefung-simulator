import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { DT } from '../../js/core/state.js';
import { wrapPi } from '../../js/core/util.js';
import { CITIES } from '../../js/data/cities.js';
import { trafficPose } from '../../js/render/motion.js';
import { contactTime } from '../../js/sim/contact.js';
import { parkBus } from '../../js/sim/local-traffic.js';
import { P, playerReset } from '../../js/sim/player.js';
import { TR, mkVeh, navInfo, placeOnLane, setPose, stepVeh, trafficInit, trafficStep } from '../../js/sim/traffic.js';
import { realTown } from '../helpers/real-town.js';

realTown('offenbach');

const SHARP = MAP.nodeList
  .flatMap((n) => n.conns || [])
  .find(
    (c) => !c.bike && !c.closed && c.turn === 'right' && c.poly.len > 8 && Math.abs(c.poly.turn(0, c.poly.len)) > 1.5,
  );
const FAR = 9999;
const VISIBLE = 0.1;
const hits = (body) => contactTime(P, body, 0) < Infinity;
const wider = (body) => ({ ...body, len: body.len + 2 * VISIBLE, wid: body.wid + 2 * VISIBLE });

function emptyStreets() {
  playerReset(FAR, FAR, 0, 0);
  trafficInit(P);
  Object.assign(TR, { veh: [], peds: [], parked: [], ab: [], player: null, bus: null, time: 0 });
}

function leavingCar(id) {
  const v = mkVeh('car');
  Object.assign(v, { aggr: false, v0f: 0.75, pull: { t: 3, wait: 2.4, go: true, usual: 0.9 } });
  placeOnLane(v, MAP.edges[id], 0, 20);
  v.lo = -2.2;
  setPose(v);
  TR.veh.push(v);
  return {
    v,
    step() {
      navInfo(v);
      stepVeh(v, DT);
    },
  };
}

function leavingBus(id) {
  const v = parkBus(TR, MAP.edges[id]);
  Object.assign(v, { st: 'go' });
  return { v, step: () => trafficStep(DT) };
}

function turningCar(id) {
  const [from] = id.split('>');
  const conn = [MAP.edges[from].na, MAP.edges[from].nb]
    .flatMap((n) => n.conns || [])
    .find((c) => c.id === id && !c.bike);
  const v = mkVeh('car');
  placeOnLane(v, conn.in, conn.inIdx, 0);
  Object.assign(v, { conn, poly: conn.poly, next: null, s: 0, v: 5 });
  setPose(v);
  return {
    v,
    step() {
      v.s = Math.min(v.s + v.v * DT, conn.poly.len);
      setPose(v);
    },
  };
}

function learnerAround(v, each) {
  const along = v.len / 2 + 2.6;
  const across = v.wid / 2 + 1.4;
  for (let a = -along; a <= along; a += along / 6)
    for (const side of [-1, 1])
      for (let b = side * (across + 0.6); Math.abs(b) > across - 1.1; b -= side * 0.04)
        for (const turn of [0, 0.35]) {
          P.x = v.x + Math.cos(v.h) * a - Math.sin(v.h) * b;
          P.z = v.z + Math.sin(v.h) * a + Math.cos(v.h) * b;
          P.h = v.h + turn;
          each();
        }
}

for (const [name, leave, id] of [
  ['a car leaving a parking space', leavingCar, 'q30'],
  ['a bus leaving its stop', leavingBus, 'q58'],
  ['a car in a sharp turn', turningCar, SHARP.id],
])
  test(`what the learner sees and what counts as contact with ${name} differ by no more than ten centimetres`, () => {
    emptyStreets();
    const { v, step } = leave(id);
    const wrong = { unseen: 0, false: 0, contacts: 0 };
    for (let i = 0; i < 240; i++) {
      P.x = P.z = FAR;
      trafficPose(v, TR.time, 0);
      if (i % 8 === 0)
        learnerAround(v, () => {
          const drawn = { ...v, ...trafficPose(v, TR.time, 0) };
          const real = hits(v);
          if (real) wrong.contacts++;
          if (real && !hits(wider(drawn))) wrong.unseen++;
          if (!real && hits(drawn) && !hits(wider(v))) wrong.false++;
        });
      P.x = P.z = FAR;
      TR.time += DT;
      step();
    }
    assert.ok(wrong.contacts > 1000, String(wrong.contacts));
    assert.deepEqual([wrong.unseen, wrong.false], [0, 0]);
  });

test('the drawn direction gives way gradually while the learner drives past a car leaving a parking space', () => {
  emptyStreets();
  const { v, step } = leavingCar('q30');
  for (let i = 0; i < 45; i++) {
    trafficPose(v, TR.time, 0);
    TR.time += DT;
    step();
  }
  const degrees = (a) => (Math.abs(wrapPi(a)) * 180) / Math.PI;
  P.x = P.z = FAR;
  const alone = trafficPose(v, TR.time, 0).h;
  assert.ok(degrees(alone - v.h) > 5);
  const lane = MAP.edges.q30.lane[0].heading(20);
  const across = v.wid / 2 + P.wid / 2 + 0.6;
  const seen = [];
  for (let at = -16; at < 16; at += 14 * DT) {
    P.x = v.x + Math.cos(lane) * at + Math.sin(lane) * across;
    P.z = v.z + Math.sin(lane) * at - Math.cos(lane) * across;
    P.h = lane;
    seen.push(trafficPose(v, TR.time, 0).h);
  }
  assert.deepEqual([seen[0], seen.at(-1)], [alone, alone]);
  assert.ok(Math.min(...seen.map((h) => degrees(h - v.h))) < 2.5);
  const steps = seen.slice(1).map((h, i) => degrees(h - seen[i]));
  assert.ok(Math.max(...steps) < 1.6, `${Math.max(...steps)} degrees from one picture to the next`);
});

const LANE = 3;
const sharpest = (line) => {
  let most = 0;
  for (let s = 0; s + 1 <= line.len; s += 0.25) most = Math.max(most, Math.abs(line.turn(s, s + 1)));
  return most;
};
const isSharp = (c) => {
  const after = c.out.lane[c.outIdx];
  return sharpest(c.poly) > 0.8 || Math.abs(wrapPi(after.heading(0.3) - c.poly.heading(c.poly.len - 0.7))) > 0.8;
};
const goesStraightBeside = (c) => (o) => o.in === c.in && o.inIdx === c.inIdx && o.turn === 'straight' && !o.bike;

function placesBeside(c) {
  const lines = [c.poly, c.in.lane[c.inIdx], c.out.lane[c.outIdx]];
  const places = [];
  for (const o of c.node.conns.filter(goesStraightBeside(c)))
    for (let s = 0; s <= o.poly.len; s += 0.5) {
      const p = o.poly.at(s);
      if (lines.every((line) => Math.abs(line.project(p.x, p.z).d) >= LANE))
        places.push({ x: p.x, z: p.z, h: Math.atan2(p.dz, p.dx) });
    }
  return places;
}

const tailOf = (v) => ({
  ...v,
  x: v.x - (Math.cos(v.h) * v.len) / 4,
  z: v.z - (Math.sin(v.h) * v.len) / 4,
  len: v.len / 2,
});

function tailInTheTurn(c) {
  const v = mkVeh('car');
  placeOnLane(v, c.in, c.inIdx, c.in.lane[c.inIdx].len);
  Object.assign(v, { aggr: false, conn: c, poly: c.poly, next: null, s: 0, v: Math.min(5, c.vmax) });
  setPose(v);
  TR.veh = [v];
  const poses = [];
  while (!v.dead && (v.conn === c || v.s < v.len) && poses.length < 1200) {
    TR.time += DT;
    navInfo(v);
    stepVeh(v, DT);
    poses.push(tailOf(v));
  }
  return poses;
}

test('a car that turns sharply does not swing its tail into a learner who drives straight on in the lane beside it', () => {
  let looked = 0;
  const touched = [];
  for (const { id } of CITIES) {
    realTown(id);
    emptyStreets();
    for (const c of MAP.nodeList.flatMap((n) => n.conns || []).filter((q) => !q.bike && !q.closed && isSharp(q))) {
      const places = placesBeside(c);
      if (!places.length) continue;
      looked++;
      const poses = tailInTheTurn(c);
      for (const at of places) {
        Object.assign(P, at);
        if (poses.some(hits)) touched.push(`${id} ${c.id}`);
      }
      P.x = P.z = FAR;
    }
  }
  assert.ok(looked > 20, `${looked} places`);
  assert.deepEqual([...new Set(touched)], []);
});
