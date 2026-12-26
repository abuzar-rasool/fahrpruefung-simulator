import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP } from '../../js/core/map.js';
import { RNG, hyp, ms, mulberry32, setRng } from '../../js/core/util.js';
import { SIM } from '../../js/core/state.js';
import { AP, apStart, apStep } from '../../js/sim/autopilot.js';
import { EX, exInit, exLook, exStep } from '../../js/sim/examiner.js';
import { startSimDrive } from '../../js/sim/drive.js';
import { P } from '../../js/sim/player.js';
import { TR, laneS, mkVeh, placeOnLane, trafficInit, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import {
  HURRY,
  STREET,
  VAN,
  hurryLine,
  hurryStage,
  parkVan,
  roomToCross,
  sideGap,
  stoppingRoom,
  streetInit,
  streetReset,
  vanFits,
  vanSpots,
  vanStep,
} from '../../js/sim/street-events.js';
import { SURPRISE } from '../../js/sim/surprises.js';
import { cameraOn } from '../helpers/camera.js';
import { exam } from '../helpers/game.js';

const DT = 1 / 60;
const SEEDS = [7, 21, 3, 4, 5, 6];
const bad = () => EX.faults.filter((f) => f.sev > 0).map((f) => f.code + f.sev);
const good = () => EX.faults.filter((f) => f.sev === 0).map((f) => f.code);

function quietExam(seed) {
  exam(seed);
  TR.density = 0;
  TR.peds.length = 0;
  TR.pedT = 1e9;
  EX.started = true;
  EX.plan = [];
  Object.assign(EX, { puT: 1e9, sirT: 1e9 });
  STREET.vansLeft = 0;
  SURPRISE.left = 0;
}
const letSomebodyRun = () => {
  Object.assign(SURPRISE, { left: 1, order: ['hurry'], from: 0 });
  Object.assign(STREET, { busVisit: null, hurry: null, rng: () => 0 });
};
const COMING = { wanted: true, quiet: true, wet: false, seen: () => false };

function put(e, idx, s, v, lat = 0) {
  const q = e.lane[idx].at(s);
  Object.assign(P, {
    x: q.x - q.dz * lat,
    z: q.z + q.dx * lat,
    h: Math.atan2(q.dz, q.dx),
    v,
    sv: v,
    hand: false,
    gear: 'D',
  });
  updatePlayerNav(P);
}

function streetWithVan(kind = null) {
  for (const seed of SEEDS) {
    quietExam(seed);
    for (const e of MAP.edgeList)
      for (const idx of [0, 1]) {
        if (kind && e.kind !== kind) continue;
        const spots = vanSpots(e, idx, TR.parked);
        if (!spots.length) continue;
        put(e, idx, 5, 0);
        const van = parkVan(TR, spots[0]);
        if (van) return van;
      }
  }
  throw new Error('no street for a van');
}

function passVan(van, { lat = 0, signal = true, look = true, speed = ms(25), stopFor = () => false } = {}) {
  const { e, idx } = van;
  const lane = e.lane[idx];
  let s = van.s - 40;
  let v = speed;
  let stood = 0;
  put(e, idx, s, v);
  P.navEv.length = 0;
  for (let i = 0; i < 90 / DT && s < van.s + 28; i++) {
    const rear = van.s - s;
    const near = Math.min(1, Math.max(0, 1 - (Math.abs(rear) - 8) / 8));
    const halt = rear > 11 && rear < 24 && stopFor();
    v = halt ? Math.max(0, v - 5 * DT) : Math.min(speed, v + 2 * DT);
    if (v < 0.1) stood += DT;
    s += v * DT;
    P.ind = signal && rear > 4 ? -1 : 0;
    if (look && rear > 4) for (const k of ['mirror', 'shL']) exLook(k);
    put(e, idx, Math.min(s, lane.len), v, lat * near);
    trafficStep(DT);
    exStep(DT);
  }
  return { stood, s };
}

function oncoming(van, front, v = 7) {
  const { e, idx } = van;
  const w = mkVeh('car');
  w.aggr = false;
  const at = e.lane[1 - idx].project(van.car.x, van.car.z).s;
  placeOnLane(w, e, 1 - idx, at - front);
  Object.assign(w, { v, v0f: 1 });
  TR.veh.push(w);
  return w;
}

test.afterEach(() => streetReset());

test('a delivery van stands only beside parked cars in a two-way street that is wide enough to pass it', () => {
  let found = 0;
  for (const seed of SEEDS.slice(0, 3)) {
    quietExam(seed);
    for (const e of MAP.edgeList)
      for (const idx of [0, 1])
        for (const spot of vanSpots(e, idx, TR.parked)) {
          found++;
          assert.ok(!e.oneway && !e.narrow && !e.bus && !e.bike && e.zebra == null && e.rail == null, e.id);
          assert.ok(2 * e.hw - VAN.wid - VAN.kerbGap >= P.wid + 1.2, e.id + ' leaves room for a car and its margins');
          assert.ok(spot.s >= VAN.runIn && e.lane[idx].len - spot.s >= VAN.runOut, 'room to see it and to return');
          const q = e.lane[idx].at(spot.s);
          assert.ok(
            TR.parked.some((c) => hyp(c.x - q.x, c.z - q.z) < 6),
            'second row beside a parked car',
          );
        }
  }
  assert.ok(found > 10, found + ' places');
});

test('the van comes out of sight, never in front of the learner, at most once per exam and only in a quiet moment', () => {
  let came = 0;
  for (const seed of SEEDS.slice(0, 2)) {
    quietExam(seed);
    for (const e of MAP.edgeList.filter(vanFits)) {
      streetReset();
      streetInit('exam');
      Object.assign(STREET, { vansLeft: 1, vanT: 0, rng: () => 0 });
      put(e, 0, 5, 8);
      const plan = [];
      let n = e.nb;
      let from = e;
      for (let k = 0; k < 4; k++) {
        const c = (n.connMap?.[from.id] || []).find((q) => !q.bike && !q.closed);
        if (!c) break;
        plan.push({ node: n.id, out: c.out.id });
        from = c.out;
        n = c.outIdx === 0 ? c.out.nb : c.out.na;
      }
      vanStep(1, TR, P, plan, false);
      assert.equal(STREET.van, null, 'not while another hazard is on');
      vanStep(1, TR, P, plan, true);
      if (!STREET.van) continue;
      came++;
      const { car } = STREET.van;
      const away = hyp(car.x - P.x, car.z - P.z);
      const ahead = (car.x - P.x) * Math.cos(P.h) + (car.z - P.z) * Math.sin(P.h);
      assert.ok(away > 60 && (away > 200 || ahead < away * 0.6), 'out of view, ' + away.toFixed(0) + ' m');
      assert.equal(STREET.vansLeft, 0);
    }
  }
  assert.ok(came > 0);
});

test('the street is as before when the van has gone and when a new drive starts', () => {
  const van = streetWithVan();
  const { e, idx, lane } = van;
  assert.ok(e.narrow.live && e.lane[idx] !== lane);
  put(e, idx, 5, 0);
  P.x += 5000;
  vanStep(DT, TR, P, [], true);
  assert.equal(STREET.van, null);
  assert.ok(!e.narrow && e.lane[idx] === lane && !TR.parked.includes(van.car));
  parkVan(TR, van);
  assert.ok(e.narrow);
  trafficInit(P);
  assert.ok(!e.narrow && e.lane[idx] === lane && !TR.parked.some((c) => c.delivery));
});

for (const kind of ['zone', 'town'])
  test(`${kind} street: a careful driver passes the van without a fault and is praised`, () => {
    const van = streetWithVan(kind);
    passVan(van);
    assert.deepEqual(bad(), []);
    assert.ok(good().includes('narrowok'), good().join());
    assert.ok(van.passed && van.gap >= 0.6, 'side distance ' + van.gap.toFixed(2));
  });

test('passing the van much too closely is a side distance fault and earns no praise', () => {
  const van = streetWithVan();
  passVan(van, { lat: sideGapOnLane(van) - 0.25 });
  assert.deepEqual(bad(), ['narrowGap1']);
  assert.ok(!good().includes('narrowok'));
});

test('squeezing past the van at speed is a serious fault', () => {
  const van = streetWithVan();
  passVan(van, { lat: sideGapOnLane(van) - 0.1, speed: ms(28) });
  assert.deepEqual(bad(), ['narrowGap2']);
});

function sideGapOnLane(van) {
  const q = van.e.lane[van.idx].at(van.s);
  return sideGap({ x: q.x, z: q.z, h: Math.atan2(q.dz, q.dx), len: P.len, wid: P.wid }, van.car);
}

test('pulling out round the van without indicator or mirror gives the known pull-out faults', (t) => {
  t.after(() => cameraOn(false));
  for (const [camera, faults, hint] of [
    [true, ['narrowInd1', 'narrowMir1'], /dann Spiegel, blinken, Schulterblick links/],
    [false, ['narrowInd1'], /dann blinken, Schulterblick links/],
  ]) {
    cameraOn(camera);
    passVan(streetWithVan(), { signal: false, look: false });
    assert.deepEqual(bad().sort(), faults);
    assert.match(EX.ruleHint.text, hint);
  }
});

test('forcing the way past the van against oncoming traffic is a fault, waiting for it is not', () => {
  const forced = streetWithVan();
  oncoming(forced, 52);
  passVan(forced, { speed: ms(20) });
  assert.ok(
    EX.faults.some((f) => f.code === 'narrow' && f.sev >= 2),
    bad().join(),
  );

  const van = streetWithVan();
  const car = oncoming(van, 38);
  const { stood } = passVan(van, {
    speed: ms(20),
    stopFor: () => !car.dead && car.e === van.e && laneS(van.e, 1 - van.idx, P.es) - car.s > -4,
  });
  assert.deepEqual(bad(), []);
  assert.ok(good().includes('narrowok'));
  assert.ok(stood > 0.5, 'waited ' + stood.toFixed(1) + ' s');
});

test('traffic from both sides passes the van without touching it and without a deadlock', () => {
  const van = streetWithVan();
  const { e, idx } = van;
  TR.player = null;
  const sent = [];
  for (let i = 0; i < 180 / DT; i++) {
    if (i % 420 === 0 && i < 120 / DT)
      for (const k of [0, 1]) {
        const w = mkVeh(k === 0 && i % 1260 === 0 ? 'bike' : 'car');
        w.aggr = false;
        if (w.type === 'bike') w.carLane = true;
        if (TR.veh.some((q) => q.e === e && q.idx === k && !q.conn && q.s < 12)) continue;
        placeOnLane(w, e, k, 3);
        w.v = 5;
        TR.veh.push(w);
        sent.push({ w, k, t0: TR.time });
      }
    trafficStep(DT);
    for (const q of sent) {
      if (!q.out && q.w.dead) q.gone = true;
      if (q.w.e !== e || q.w.conn || q.w.dead) q.out ??= TR.time;
      if (!q.out && q.k === idx) assert.ok(sideGap(q.w, van.car) > 0.2, 'keeps clear of the van');
    }
    for (const a of sent)
      for (const b of sent)
        if (a.k < b.k && !a.out && !b.out)
          assert.ok(hyp(a.w.x - b.w.x, a.w.z - b.w.z) > 1.5, 'cars do not drive through each other');
  }
  assert.ok(sent.length > 20);
  assert.ok(!sent.some((q) => q.gone), 'nobody vanishes from the street');
  assert.deepEqual(
    sent.filter((q) => !q.out).map((q) => q.w.id),
    [],
    'all got past',
  );
  assert.ok(Math.max(...sent.map((q) => q.out - q.t0)) < 90, 'nobody waits for ever, not even in steady traffic');
});

function demoDriver(e, idx, s, v) {
  put(e, idx, s, v);
  P.lastEdge = e;
  apStart();
  AP.mode = 'road';
  AP.g = mkVeh('car');
  Object.assign(AP.g, { isGhost: true, aggr: false, v0f: 0.93, T: 2.1 });
  placeOnLane(AP.g, e, idx, s);
  AP.g.v = v;
}

function demoStep() {
  apStep(DT, P);
  P.sv = P.v;
  updatePlayerNav(P);
  trafficStep(DT);
  exStep(DT);
}

test('the demonstration driver waits for oncoming traffic and passes the van without a fault', () => {
  const van = streetWithVan();
  const { e, idx } = van;
  demoDriver(e, idx, 4, 0);
  const car = oncoming(van, Math.min(90, e.lane[1 - idx].project(van.car.x, van.car.z).s - 3));
  let near = Infinity;
  for (let i = 0; i < 90 / DT && !van.passed; i++) {
    demoStep();
    near = Math.min(near, hyp(car.x - P.x, car.z - P.z));
  }
  AP.on = false;
  assert.ok(van.passed, 'passed the van');
  assert.ok(near > 1.8, 'met the oncoming car with room: ' + near.toFixed(1));
  assert.deepEqual(bad(), []);
  assert.ok(good().includes('narrowok'));
});

function busStreet(dir = 0) {
  for (const seed of SEEDS) {
    quietExam(seed);
    if (!TR.bus) continue;
    const e = MAP.edgeList.find(
      (q) =>
        q.limit === 50 &&
        q.sw &&
        !q.oneway &&
        !q.nl &&
        !q.narrow &&
        !q.bay &&
        q.rail == null &&
        q.zebra == null &&
        q.core.len > 170,
    );
    if (!e) continue;
    const at = e.len * (dir === 0 ? 0.6 : 0.4);
    e.bus = { s: at, side: 1 };
    movedStop = e;
    TR.parked = [TR.bus];
    const q = e.poly.at(at);
    const off = e.hw + 1.55;
    return Object.assign(TR.bus, {
      e,
      idx: 0,
      s: laneS(e, 0, at),
      x: q.x - q.dz * off,
      z: q.z + q.dx * off,
      h: Math.atan2(q.dz, q.dx),
    });
  }
  throw new Error('no street for a bus stop');
}
let movedStop = null;
test.afterEach(() => {
  if (movedStop) delete movedStop.bus;
  movedStop = null;
});

const farFrom = (bus) => MAP.edgeList.find((e) => e !== bus.e && hyp(e.na.x - bus.x, e.na.z - bus.z) > 200);
const wayTo = ({ e }, dir) => [{ node: (dir === 0 ? e.na : e.nb).id, out: e.id }];
function somebodyWaitsFor(bus, dir) {
  letSomebodyRun();
  TR.time = 64 - 12 + 1;
  Object.assign(bus, { st: 'stop', haz: true, hazT: 2, shift: 0 });
  put(farFrom(bus), 0, 10, 0);
  hurryStage(DT, TR, P, wayTo(bus, dir), COMING);
  assert.equal(STREET.busVisit.person.state, 'stand');
}

function approachBus(bus, dir, speed, { brake = true, until = 40 } = {}) {
  const { e } = bus;
  const lane = e.lane[dir];
  const line = laneS(e, dir, hurryLine(bus));
  somebodyWaitsFor(bus, dir);
  let s = Math.max(4, line - P.len / 2 - stoppingRoom(speed) - 7 * speed);
  let v = speed;
  const log = { person: null, onRoadRoom: null, minRoom: Infinity, needed: null };
  put(e, dir, s, v);
  P.navEv.length = 0;
  for (let i = 0; i < until / DT && s < lane.len - 6; i++) {
    const room = line - s - P.len / 2;
    const p = STREET.hurry?.p;
    log.person ??= p || null;
    if (p?.state === 'cross' && log.onRoadRoom == null) {
      log.onRoadRoom = room;
      log.needed = (v * v) / (2 * HURRY.decel) + v;
    }
    const stop = brake && p && p.state !== 'missed' && room > 0 && room < stoppingRoom(v) + 1;
    v = stop ? Math.max(0, v - HURRY.decel * DT) : Math.min(speed, v + 2 * DT);
    s += v * DT;
    put(e, dir, s, v);
    exLook('mirror');
    trafficStep(DT);
    exStep(DT);
    if (p?.dead) log.door ??= bus.doorT;
    if (p?.onRoad) log.minRoom = Math.min(log.minRoom, room);
  }
  return log;
}

for (const dir of [0, 1])
  for (const speed of [15, 30, 50])
    test(`direction ${dir}, ${speed} km/h: a person running to the bus steps out only beyond the stopping distance`, () => {
      const seen = approachBus(busStreet(dir), dir, ms(speed));
      assert.ok(seen.person, 'the person came');
      assert.ok(seen.onRoadRoom > seen.needed, `${seen.onRoadRoom.toFixed(0)} m, needs ${seen.needed.toFixed(0)} m`);
      assert.ok(!EX.crash);
      assert.ok(!bad().some((c) => /^ped/.test(c)), bad().join());
    });

test('braking for the person who runs to the bus is praised, driving on at the person is a fault', () => {
  approachBus(busStreet(1), 1, ms(30));
  assert.ok(good().includes('react'));
  const p = approachBus(busStreet(1), 1, ms(30), { brake: false }).person;
  assert.ok(p);
  assert.ok(!good().includes('react'));
  assert.ok(EX.crash || bad().some((c) => /^(ped|bus)/.test(c)), 'crash or fault: ' + bad().join());
});

test('the bus keeps its door open until the person is on board', () => {
  const bus = busStreet();
  const { person, door } = approachBus(bus, 0, ms(30), { until: 12 });
  assert.ok(door > 0.9, 'door ' + door);
  assert.ok(person.dead && !TR.peds.includes(person), 'on board');
  assert.ok(hyp(person.x - bus.x, person.z - bus.z) < 6, 'at the front door');
  assert.equal(bus.st, 'stop');
});

test('the demonstration driver lets the person run to the bus and drives on', () => {
  for (const dir of [0, 1]) {
    const bus = busStreet(dir);
    const { e } = bus;
    somebodyWaitsFor(bus, dir);
    const line = laneS(e, dir, hurryLine(bus));
    demoDriver(e, dir, Math.max(4, line - 75), 7);
    let person = null;
    for (let i = 0; i < 40 / DT && laneS(e, dir, P.es) < line + 8; i++) {
      demoStep();
      person ??= STREET.hurry?.p || null;
    }
    AP.on = false;
    assert.ok(person?.dead, 'the person is on the bus');
    assert.ok(laneS(e, dir, P.es) > line, 'drove on');
    assert.deepEqual(bad(), []);
  }
});

test('the bus is called out of sight, waits for the learner and never appears before their eyes', () => {
  const bus = busStreet();
  const line = laneS(bus.e, 0, hurryLine(bus));
  const other = farFrom(bus);
  const ready = () => {
    letSomebodyRun();
    Object.assign(bus, { st: 'away', haz: false, hazT: 0, shift: 0 });
    TR.time = 64 - 12 + 40;
  };
  const next = wayTo(bus, 0);
  const phase = () => (TR.time + 12 + bus.shift) % 64;

  ready();
  put(other, 0, 10, 0);
  hurryStage(DT, TR, P, [{ out: other.id }], COMING);
  assert.equal(bus.shift, 0, 'the learner is not coming this way');
  hurryStage(DT, TR, P, next, COMING);
  assert.ok(phase() < 1e-6, 'the bus has just arrived');

  ready();
  put(bus.e, 0, line - 50, 0);
  hurryStage(DT, TR, P, [], COMING);
  assert.equal(bus.shift, 0, 'not in view of the learner');

  ready();
  put(other, 0, 10, 0);
  let longest = 0;
  let stands = 0;
  for (let i = 0; i < 150 / DT; i++) {
    hurryStage(DT, TR, P, next, COMING);
    trafficStep(DT);
    stands = bus.st === 'stop' ? stands + DT : 0;
    longest = Math.max(longest, stands);
  }
  assert.ok(longest > 60, 'waits for the learner: ' + longest);
  assert.ok(longest < HURRY.busWaits + 30, 'but not for ever: ' + longest);
  assert.equal(STREET.hurry, null, 'nobody runs before the learner is there');
});

test('nobody runs to a bus without hazard lights, to one about to leave, or behind parked cars', () => {
  const start = () => {
    const bus = busStreet();
    letSomebodyRun();
    TR.time = 64 - 12 + 2;
    Object.assign(bus, { st: 'stop', haz: true, hazT: 2, shift: 0 });
    const line = laneS(bus.e, 0, hurryLine(bus));
    put(bus.e, 0, line - P.len / 2 - stoppingRoom(8) - 8 * 5.5, 8);
    return bus;
  };
  start();
  assert.ok(hurryStage(DT, TR, P, [], COMING), 'comes when everything fits');
  start().haz = false;
  assert.equal(hurryStage(DT, TR, P, [], COMING), null);
  start();
  TR.time += 20;
  assert.equal(hurryStage(DT, TR, P, [], COMING), null);
  const bus = start();
  const q = bus.e.poly.at(hurryLine(bus));
  const off = -bus.e.bus.side * (bus.e.hw + 1);
  TR.parked.push({ type: 'car', x: q.x - q.dz * off, z: q.z + q.dx * off, h: 0, len: 4.3, wid: 1.8 });
  assert.equal(hurryStage(DT, TR, P, [], COMING), null);
  start();
  assert.equal(hurryStage(DT, TR, P, [], { ...COMING, quiet: false }), null, 'not while another hazard is on');
});

test('a wet road and a higher speed ask for more room before anyone steps out', () => {
  const p = { cx: 100, cz: 0 };
  const w = { x: 0, z: 0, h: 0, len: 4.3 };
  assert.ok(roomToCross({ ...w, x: 60, v: 8.3 }, p, false));
  assert.ok(!roomToCross({ ...w, x: 60, v: 13.9 }, p, false));
  assert.ok(roomToCross({ ...w, x: 51, v: 13.9 }, p, false));
  assert.ok(!roomToCross({ ...w, x: 51, v: 13.9 }, p, true));
});

test('street events draw nothing from the shared random numbers until they happen', () => {
  quietExam(7);
  setRng(mulberry32(5));
  const expected = RNG();
  setRng(mulberry32(5));
  streetInit('exam');
  STREET.vansLeft = 1;
  STREET.vanT = 0;
  for (let i = 0; i < 120; i++) {
    vanStep(DT, TR, P, MAP.route.slice(0, 5), true);
    hurryStage(DT, TR, P, [], COMING);
  }
  assert.equal(RNG(), expected);
});

test('an exam brings at most one van, the demonstration drive none', () => {
  for (const seed of SEEDS) {
    quietExam(seed);
    streetInit('exam');
    assert.ok(STREET.vansLeft <= 1);
  }
  startSimDrive('demo');
  AP.on = false;
  assert.equal(STREET.vansLeft, 0);
});

test('a guided lesson has no surprise events', () => {
  quietExam(7);
  exInit('free', P);
  EX.started = true;
  SIM.lesson = { id: 'x' };
  try {
    Object.assign(STREET, { vansLeft: 1, vanT: 0, rng: () => 0 });
    for (let i = 0; i < 120; i++) exStep(DT);
    assert.equal(STREET.van, null);
  } finally {
    SIM.lesson = null;
  }
});
