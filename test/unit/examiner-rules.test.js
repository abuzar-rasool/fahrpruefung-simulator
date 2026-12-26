import test from 'node:test';
import assert from 'node:assert/strict';
import { BIKE_GAP, bikeGapNeed } from '../../js/sim/cyclist-room.js';
import {
  EX,
  bikeLookCheck,
  exLook,
  exStep,
  followCheck,
  prioWaitReason,
  prioYieldCheck,
} from '../../js/sim/examiner.js';
import { TR, mkVeh, updatePlayerNav } from '../../js/sim/traffic.js';
import { JAM } from '../../js/sim/jam.js';
import { MAP } from '../../js/core/map.js';
import { Poly } from '../../js/core/util.js';
import { cameraOn } from '../helpers/camera.js';
import { exam } from '../helpers/game.js';

test.before(() => cameraOn());

const DT = 1 / 60;
const codes = () => EX.faults.map((f) => f.code);
const halfWidths = (P, w) => (P.wid + w.wid) / 2;

function passing(kind, gap, { carLane = true, faster = true } = {}) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  const P = EX.P;
  Object.assign(P, { x: 0, z: 0, h: 0, v: faster ? 9 : 4, sv: faster ? 9 : 4, e: { kind, hw: 3.5 }, jx: null });
  const w = mkVeh('bike');
  Object.assign(w, { x: 1.5, h: 0, v: 4.5, carLane });
  w.z = halfWidths(P, w) + gap;
  TR.veh.push(w);
  EX.t = 30;
  followCheck(DT);
  return codes().filter((c) => c === 'bikegap');
}

test('passing a cyclist: at least 1.5 m side clearance in town', () => {
  assert.deepEqual(passing('town', 1.2), ['bikegap']);
  assert.match(EX.faults[0].de, /innerorts mindestens 1,5 m/);
  assert.deepEqual(passing('main', 1.4), ['bikegap']);
  assert.deepEqual(passing('zone', 1.6), []);
});

test('passing a cyclist: at least 2 m side clearance outside town', () => {
  assert.deepEqual(passing('land', 1.8), ['bikegap']);
  assert.match(EX.faults[0].de, /außerorts mindestens 2 m/);
  assert.match(EX.faults[0].en, /2 m needed outside town/);
  assert.deepEqual(passing('land', 2.2), []);
});

test('waiting behind a cyclist when there is no room is never a fault', () => {
  assert.deepEqual(passing('town', 0.2, { faster: false }), []);
  assert.deepEqual(passing('land', 0.5, { faster: false }), []);
});

test('the clearance needed depends on where the cyclist rides and on the road', () => {
  assert.equal(bikeGapNeed({ kind: 'town' }, { carLane: true }), BIKE_GAP.town);
  assert.equal(bikeGapNeed({ kind: 'land' }, { carLane: true }), BIKE_GAP.rural);
  assert.equal(bikeGapNeed({ kind: 'land' }, { carLane: false }), BIKE_GAP.lane);
  assert.equal(bikeGapNeed({ kind: 'town' }, { carLane: true, cycleLo: -2.5, lo: -2.5 }), BIKE_GAP.lane);
  assert.equal(bikeGapNeed({ kind: 'town' }, { carLane: true, cycleLo: -2.5, lo: -1.2 }), BIKE_GAP.town);
  assert.equal(BIKE_GAP.town, 1.5);
  assert.equal(BIKE_GAP.rural, 2);
});

function besideCyclist({ gap, apDist = 0.4, lo = -2.1, v = 0, speed = 0 }) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  const P = EX.P;
  const node = { id: 'light', type: 'light' };
  Object.assign(P, {
    x: 0,
    z: 0,
    h: 0,
    v: speed,
    sv: speed,
    e: { kind: 'main', hw: 6 },
    jx: null,
    apNode: node,
    apDist,
  });
  const w = mkVeh('bike');
  Object.assign(w, { x: -0.17, h: 0, v, carLane: true, cycleLo: -2.43, lo });
  w.z = halfWidths(P, w) + gap;
  TR.veh.push(w);
  EX.t = 30;
  return { P, w };
}

function drive({ P, w }, seconds, { v = P.v, bikeV = w.v, z = 0 } = {}) {
  for (let i = 0; i < seconds * 60; i++) {
    Object.assign(P, { v, sv: v, x: P.x + v * DT, z: P.z + z * DT });
    Object.assign(w, { v: bikeV, x: w.x + bikeV * DT });
    EX.t += DT;
    followCheck(DT);
  }
  return codes().filter((c) => c === 'bikegap');
}

test('moving off from beside a cyclist who waited there at the light is not passing too closely', () => {
  const side = besideCyclist({ gap: 0.9 });
  assert.deepEqual(drive(side, 7), []);
  assert.deepEqual(drive(side, 4, { v: 1.6, bikeV: 0.5 }), []);
  assert.ok(side.P.x - side.w.x > 3.05, 'the car is past the cyclist');
});

test('after waiting beside a cyclist, steering towards them or staying close still counts', () => {
  const towards = besideCyclist({ gap: 0.9 });
  drive(towards, 2);
  assert.deepEqual(drive(towards, 1.5, { v: 1.6, bikeV: 0.5, z: 0.4 }), ['bikegap']);
  const staying = besideCyclist({ gap: 0.9 });
  drive(staying, 2);
  assert.deepEqual(drive(staying, 4.5, { v: 3, bikeV: 2.7 }), []);
  assert.deepEqual(drive(staying, 1, { v: 3, bikeV: 2.7 }), ['bikegap']);
});

test('who waited beside a cyclist at the light may stay close to them until both are through the junction', () => {
  const side = besideCyclist({ gap: 0.5 });
  drive(side, 2);
  side.P.jx = { node: side.P.apNode };
  assert.deepEqual(drive(side, 7, { v: 3, bikeV: 2.7 }), []);
  side.P.jx = null;
  assert.deepEqual(drive(side, 1, { v: 3, bikeV: 2.7 }), ['bikegap'], 'behind the junction the usual gap is needed');
});

test('a cyclist who comes closer while the learner stands at the light is not passed too closely afterwards', () => {
  const side = besideCyclist({ gap: 0.8, v: 1 });
  side.w.x = -3;
  drive(side, 2);
  side.w.z -= 0.4;
  drive(side, 1, { bikeV: 0.01 });
  assert.deepEqual(drive(side, 3, { v: 1.6, bikeV: 0.5 }), []);
});

test('a cyclist who rides up beside the car from behind and then brakes is not passed too closely', () => {
  const ridesUp = () => {
    const side = besideCyclist({ gap: 0.5, v: 5 });
    side.w.x = -4;
    drive(side, 1.5, { v: 3.5 });
    return side;
  };
  const beside = ridesUp();
  assert.deepEqual(drive(beside, 2, { v: 3.5, bikeV: 1 }), []);
  assert.ok(beside.P.x - beside.w.x > 3.05, 'the car is past the cyclist');
  assert.deepEqual(drive(ridesUp(), 1, { v: 3.5, bikeV: 3, z: 0.4 }), ['bikegap']);
});

test('pulling up close beside a waiting cyclist counts, and so does passing one who stood away from a junction', () => {
  const pullUp = besideCyclist({ gap: 0.9 });
  pullUp.P.x = -8;
  assert.deepEqual(drive(pullUp, 3, { v: 2 }), ['bikegap']);
  const midBlock = besideCyclist({ gap: 0.9, apDist: 120 });
  drive(midBlock, 2);
  assert.deepEqual(drive(midBlock, 1, { v: 1.6 }), ['bikegap']);
});

test('a cyclist who leaves the cycle lane beside the car gives the driver a moment to react', () => {
  const start = () => {
    const side = besideCyclist({ gap: 0.9, apDist: 120, lo: -2.43, v: 4, speed: 4.3 });
    assert.deepEqual(drive(side, 1), []);
    side.w.lo = -2.1;
    return side;
  };
  const back = start();
  assert.deepEqual(drive(back, 2.8), []);
  assert.deepEqual(drive(back, 3, { v: 3.5 }), [], 'falling back in time is fine');
  const staying = start();
  drive(staying, 2.8);
  assert.deepEqual(drive(staying, 0.5), ['bikegap'], 'staying close is not');
  const again = start();
  drive(again, 6, { v: 2 });
  assert.deepEqual(drive(again, 5, { v: 7 }), ['bikegap'], 'nor is pulling alongside later');
  const squeezed = start();
  squeezed.w.z -= 0.4;
  assert.deepEqual(drive(squeezed, 0.1), ['bikegap'], 'the distance to a cycle lane is needed all the time');
});

function besideAdvisoryCyclist({ x = 0, ...scene }) {
  const { P, w } = besideCyclist({ gap: 0.9, apDist: 120, ...scene });
  const line = new Poly([
    { x: -500, z: 0 },
    { x: 500, z: 0 },
  ]);
  const advisory = [{ start: 0, end: 1, sides: 3 }];
  P.e = { kind: 'main', hw: 6, lw: 3.25, len: 1000, trimA: 0, trimB: 0, advisory, lane: [line, line] };
  Object.assign(w, { x, e: P.e, idx: 0, s: 500, carLane: false, cycleLo: null, lo: 0 });
  return { P, w };
}

test('a cyclist on an advisory lane who comes from behind gives the driver a moment to react', () => {
  const side = besideAdvisoryCyclist({ x: -12, v: 8, speed: 5 });
  assert.deepEqual(drive(side, 4), []);
  assert.deepEqual(drive(side, 4, { bikeV: 4.5 }), []);
  assert.deepEqual(drive(side, 1.5), ['bikegap'], 'staying close is a fault');
  const passed = besideAdvisoryCyclist({ x: 6, v: 4, speed: 5 });
  assert.deepEqual(drive(passed, 4), ['bikegap'], 'so is passing one who rode ahead');
});

test('a driver who turns into a street beside a cyclist on an advisory lane has a moment to react', () => {
  const leaving = (type) => {
    const side = besideAdvisoryCyclist({ v: 4.5, speed: 5 });
    side.P.jx = { node: { type } };
    drive(side, 0.5);
    side.P.jx = null;
    return drive(side, 2.5);
  };
  assert.deepEqual(leaving('light'), []);
  assert.deepEqual(leaving('pass'), ['bikegap'], 'a joint of the same street is no junction');
});

test('beside an advisory lane, 1 m is a slight fault and less is a serious one', () => {
  const levels = (gap) => {
    drive(besideAdvisoryCyclist({ x: 6, gap, v: 4, speed: 5 }), 4);
    return EX.faults.map((f) => f.code + f.sev);
  };
  assert.deepEqual(levels(1.6), []);
  assert.deepEqual(levels(1.2), ['bikegap1']);
  assert.match(EX.faults[0].en, /advisory cycle lane/);
  assert.deepEqual(levels(0.8), ['bikegap2']);
});

function straightRoad(extra = {}) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.siren = null;
  const e = { id: 'x', kind: 'main', hw: 5, bike: 0, cs: 0, trimA: 0, trimB: 0, len: 300, lanes: null, ...extra };
  Object.assign(EX, { t: 20, stillT: 0, turnExitT: 0, started: true, task: null, dist: 200 });
  EX.look = { mirror: -99, shL: -99, shR: -99 };
  EX.lookHist = { shL: [], shR: [] };
  EX.indOnAt = [null, null];
  const P = EX.P;
  Object.assign(P, { x: 0, z: 0, h: 0, v: 8, e, loc: { e, s: 120 }, dir: 0, jx: null, apNode: null, apDist: 200 });
  return P;
}

function run(seconds, each) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    EX.t += DT;
    EX.dist += EX.P.v * DT;
    each();
    bikeLookCheck(DT);
  }
}

function crossBikeLane(looks, extra) {
  const P = straightRoad({ bike: 1.85, ...extra });
  P.lat = 1.8;
  bikeLookCheck(DT);
  if (looks.includes('mirror')) exLook('mirror');
  if (looks.includes('shR')) exLook('shR');
  const t0 = EX.t;
  run(1, () => {
    EX.latCalm = [EX.t, t0];
    P.lat = Math.min(3.3, P.lat + 2 * DT);
  });
  return codes().filter((c) => c === 'bikecross');
}

test('moving onto the cycle lane on a straight road needs mirror and right shoulder check', () => {
  assert.deepEqual(crossBikeLane([]), ['bikecross']);
  assert.match(EX.faults[0].de, /Spiegel und Schulterblick nach rechts/);
  assert.deepEqual(crossBikeLane(['mirror']), ['bikecross']);
  assert.match(EX.faults[0].de, /Schulterblick nach rechts/);
  assert.doesNotMatch(EX.faults[0].de, /Spiegel/);
  assert.deepEqual(crossBikeLane(['mirror', 'shR']), []);
});

test('beside a cyclist and at a cycle lane the mirror counts only with the camera', (t) => {
  cameraOn(false);
  t.after(() => cameraOn());
  assert.deepEqual(crossBikeLane([]), ['bikecross']);
  assert.doesNotMatch(EX.faults[0].de + EX.faults[0].en, /Spiegel|mirror/);
  assert.deepEqual(crossBikeLane(['shR']), []);
  assert.deepEqual(pullOutForCyclist([]), ['bikeout']);
  assert.doesNotMatch(EX.faults[0].de + EX.faults[0].en, /Spiegel|mirror/);
  assert.deepEqual(pullOutForCyclist(['shL']), []);
});

test('the cycle lane check stays quiet near a junction and during a set task, where other checks judge', () => {
  const near = () => {
    const P = straightRoad({ bike: 1.85 });
    P.apNode = { id: 'n' };
    P.apDist = 15;
    P.lat = 1.8;
    run(1, () => {
      EX.latCalm = [EX.t, 19];
      P.lat = Math.min(3.3, P.lat + 2 * DT);
    });
    return codes();
  };
  assert.deepEqual(near(), []);
  const P = straightRoad({ bike: 1.85 });
  EX.task = { type: 'halt' };
  P.lat = 1.8;
  run(1, () => {
    EX.latCalm = [EX.t, 19];
    P.lat = Math.min(3.3, P.lat + 2 * DT);
  });
  assert.deepEqual(codes(), []);
});

function pullOutForCyclist(looks, { cyclist = true } = {}) {
  const P = straightRoad();
  if (cyclist) {
    const w = mkVeh('bike');
    Object.assign(w, { x: 15, z: 0.8, h: 0, v: 4.5, carLane: true });
    TR.veh.push(w);
  }
  P.lat = 2.5;
  if (looks.includes('mirror')) exLook('mirror');
  if (looks.includes('shL')) exLook('shL');
  const t0 = EX.t;
  run(1.5, () => {
    EX.latCalm = [t0, EX.t];
    P.lat = Math.max(1.2, P.lat - 1.2 * DT);
  });
  return codes().filter((c) => c === 'bikeout');
}

test('pulling out left to pass a cyclist needs mirror and left shoulder check', () => {
  assert.deepEqual(pullOutForCyclist([]), ['bikeout']);
  assert.match(EX.faults[0].de, /Spiegel und Schulterblick nach links/);
  assert.match(EX.faults[0].en, /pass a cyclist/);
  assert.deepEqual(pullOutForCyclist(['shL']), ['bikeout']);
  assert.deepEqual(pullOutForCyclist(['mirror', 'shL']), []);
  assert.deepEqual(pullOutForCyclist([], { cyclist: false }), []);
});

function prioNode() {
  for (const n of MAP.nodeList) {
    if (n.type !== 'prio' || !n.prio.length) continue;
    for (const id of n.prio) {
      const e = MAP.edges[id];
      const open = (n.connMap[id] || []).filter((c) => !c.bike && !c.closed);
      if (e && open.length && !n.stop.includes(id)) return { n, e };
    }
  }
  return null;
}

function priorityStop(setup = () => {}) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.siren = null;
  JAM.on = null;
  JAM.step = null;
  const found = prioNode();
  assert.ok(found, 'the test town has a priority junction');
  const { n, e } = found;
  Object.assign(EX, { t: 50, started: true, task: null, trap: null, lead: null, leadGap: 1e9 });
  const P = EX.P;
  const at = n.x == null ? { x: 0, z: 0 } : { x: n.x - 10, z: n.z };
  Object.assign(P, { ...at, h: 0, e, jx: null, conn: null, apNode: n, apDist: 30, v: 6, stalled: false });
  prioYieldCheck(DT);
  P.apDist = 8;
  P.v = 0.2;
  setup(P, n);
  for (let i = 0; i < Math.round(4 / DT); i++) {
    EX.t += DT;
    prioYieldCheck(DT);
  }
  return { faults: codes().filter((c) => c === 'prioyield'), n };
}

test('stopping on the priority road at a clear junction gives up priority without a reason', () => {
  const { faults } = priorityStop();
  assert.deepEqual(faults, ['prioyield']);
  const f = EX.faults.find((x) => x.code === 'prioyield');
  assert.match(f.de, /^Vorfahrt ohne Grund aufgegeben/);
  assert.match(f.en, /^Gave up priority without a reason/);
  assert.equal(f.sev, 1);
});

test('waiting at a priority junction for a crossing pedestrian or a car in the junction is fine', () => {
  const ped = priorityStop((P) => {
    TR.peds.push({ x: P.x + 6, z: P.z, onRoad: true, state: 'cross' });
  });
  assert.deepEqual(ped.faults, []);
  const car = priorityStop((P, n) => {
    const w = mkVeh('car');
    Object.assign(w, { x: P.x + 60, z: P.z + 60, jn: n });
    TR.veh.push(w);
  });
  assert.deepEqual(car.faults, []);
  const siren = priorityStop(() => {
    TR.siren = { on: true };
  });
  assert.deepEqual(siren.faults, []);
});

test('a clear junction has no reason to wait, a crossing pedestrian is one', () => {
  priorityStop();
  const n = EX.P.apNode;
  TR.peds.length = 0;
  TR.veh.length = 0;
  TR.siren = null;
  assert.equal(prioWaitReason(n), null);
  TR.peds.push({ x: EX.P.x + 6, z: EX.P.z, onRoad: true, state: 'cross' });
  assert.ok(prioWaitReason(n));
});

test('slowing down on the approach or being stopped briefly is not giving up priority', () => {
  exam();
  const found = prioNode();
  const { n, e } = found;
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.siren = null;
  JAM.on = null;
  JAM.step = null;
  Object.assign(EX, { t: 50, started: true, task: null, trap: null, lead: null, leadGap: 1e9 });
  const P = EX.P;
  Object.assign(P, { x: -9999, z: -9999, h: 0, e, jx: null, conn: null, apNode: n, apDist: 30, v: 6, stalled: false });
  prioYieldCheck(DT);
  P.apDist = 6;
  P.v = 0.3;
  for (let i = 0; i < Math.round(2.5 / DT); i++) {
    EX.t += DT;
    prioYieldCheck(DT);
  }
  P.v = 3;
  for (let i = 0; i < Math.round(1 / DT); i++) {
    EX.t += DT;
    prioYieldCheck(DT);
  }
  assert.deepEqual(codes(), []);
  EX.task = { type: 'gb' };
  P.v = 0;
  for (let i = 0; i < Math.round(5 / DT); i++) {
    EX.t += DT;
    prioYieldCheck(DT);
  }
  assert.deepEqual(codes(), []);
});

function realPriorityStop(setup = () => {}) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.siren = null;
  JAM.on = null;
  JAM.step = null;
  const P = EX.P;
  for (const n of MAP.nodeList) {
    if (n.type !== 'prio') continue;
    for (const id of n.prio) {
      const e = MAP.edges[id];
      if (!e || e.oneway || e.narrow || e.rail != null || n.stop.includes(id)) continue;
      if (!(n.connMap[id] || []).some((c) => !c.bike && !c.closed)) continue;
      const dir = e.nb === n ? 0 : 1;
      const lane = e.lane[dir];
      if (lane.len < 60) continue;
      const put = (distance, v) => {
        const q = lane.at(lane.len - distance - P.len / 2);
        Object.assign(P, { x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), v, ind: 0, stalled: false });
        updatePlayerNav(P);
      };
      put(8, 0);
      if (P.apNode !== n || P.e !== e || P.jx) continue;
      Object.assign(EX, { started: true, task: null, trap: null, plan: [], dist: 500 });
      put(40, 6);
      exStep(DT);
      put(8, 0);
      setup(P, n, e, dir);
      for (let i = 0; i < Math.round(5 / DT); i++) exStep(DT);
      return { n, faults: codes().filter((c) => c === 'prioyield') };
    }
  }
  return null;
}

test('in the running examiner, stopping before a clear junction on the priority road gives prioyield', () => {
  const r = realPriorityStop();
  assert.ok(r, 'the test town has a usable priority approach');
  assert.deepEqual(r.faults, ['prioyield']);
});

test('a car queued behind does not count as a reason to stop on the priority road', () => {
  const r = realPriorityStop((P, n, e, dir) => {
    const w = mkVeh('car');
    const q = e.lane[dir].at(e.lane[dir].len - 8 - P.len / 2 - 7);
    Object.assign(w, { x: q.x, z: q.z, h: P.h, v: 0, e, idx: dir, apNode: n, apDist: 15 });
    TR.veh.push(w);
  });
  assert.deepEqual(r.faults, ['prioyield']);
});

test('in the running examiner, waiting for a pedestrian on the road at the junction is not a fault', () => {
  const r = realPriorityStop((P) => {
    TR.peds.push({ x: P.x + Math.cos(P.h) * 9, z: P.z + Math.sin(P.h) * 9, onRoad: true, state: 'cross' });
  });
  assert.deepEqual(r.faults, []);
});

function closeBehind(vehicle, level) {
  exam();
  TR.veh.length = 0;
  TR.peds.length = 0;
  const P = EX.P;
  Object.assign(P, { x: 0, z: 0, h: 0, v: 12, sv: 12, lv: level, e: { kind: 'main', hw: 3.5 }, jx: null });
  const w = { len: 6, wid: 2.4, z: 0, h: 0, v: 0, lv: 0, ...vehicle(P) };
  if (w.type === 'tram') TR.trams = [w];
  else TR.veh.push(Object.assign(mkVeh('car'), w));
  EX.t = 30;
  for (let i = 0; i < 1.5 / DT; i++) {
    w.x = P.x + 8;
    if (w.type !== 'tram') TR.veh[0].x = w.x;
    followCheck(DT);
  }
  TR.trams = [];
  return codes().filter((c) => c === 'followQ');
}

test('in a tunnel, a tram or a car on the street above is not the vehicle ahead', () => {
  const tram = () => ({ type: 'tram', k: 0 });
  const carAbove = () => ({ e: { kind: 'town' } });
  const carOnTheRamp = (P) => ({ e: P.e });
  assert.deepEqual(closeBehind(tram, -2), []);
  assert.deepEqual(closeBehind(carAbove, -2), []);
  assert.deepEqual(closeBehind(tram, 0), ['followQ']);
  assert.deepEqual(closeBehind(carOnTheRamp, -1), ['followQ']);
});
