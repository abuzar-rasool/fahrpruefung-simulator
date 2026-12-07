import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP, START, cornerSites, locate } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { Poly, mulberry32, ms, setRng } from '../../js/core/util.js';
import {
  KERB,
  addDrive,
  cornerKerbs,
  drivesAhead,
  kerbAt,
  loweredFree,
  mouthExt,
  planKerbs,
} from '../../js/core/kerbs.js';
import { crossingPeds } from '../../js/sim/situations.js';
import { TR, trafficInit, updatePlayerNav } from '../../js/sim/traffic.js';
import { EX, exLook, roadChecks } from '../../js/sim/examiner.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';
import { driveStep } from '../../js/sim/drive.js';
import { TYRE, kerbContact, liveCorners } from '../../js/sim/kerb.js';
import { reverseSteer, siteInfo, startCornerTask } from '../../js/sim/basictasks.js';
import { tipFor } from '../../js/ui/tips.js';
import { exam, town } from '../helpers/game.js';

const DT = 1 / 60;
const SEEDS = [2, 3, 7, 21, 101, 1234];
const kerbFaults = () => EX.faults.filter((f) => /^kerb/.test(f.code)).map((f) => f.code + f.sev);
const realTown = (id, seed) => {
  MAP.town = id;
  const M = town(seed);
  MAP.town = undefined;
  return M;
};

function highKerbSpot(e, side) {
  for (let s = e.trimA + 20; s < e.len - e.trimB - 20; s += 2)
    if (loweredFree(e, s, side, 8) && (!e.bay || Math.abs(s - (e.bay.s0 + e.bay.s1) / 2) > 40)) return s;
  return null;
}
function quietStreet() {
  return MAP.edgeList.find(
    (e) => e.kind === 'zone' && e.sw && !e.oneway && !e.narrow && !e.bay && e.core.len > 80 && highKerbSpot(e, 1),
  );
}
function withDrives() {
  const e = quietStreet();
  const out = [];
  for (let s = e.trimA + 16; s < e.len - e.trimB - 16; s += 11) {
    const d = addDrive(MAP, e, s, out.length % 2 ? -1 : 1);
    if (d) out.push(d);
  }
  return e;
}
function driveStreet() {
  return MAP.edgeList.find((e) => e.drives.some((d) => d.side === 1)) || withDrives();
}
function carAt(e, s, side, angleDeg, gap, v = 0) {
  const p = e.poly.at(s);
  const roadH = Math.atan2(p.dz, p.dx);
  const h = roadH + (side * (angleDeg * Math.PI)) / 180;
  const across = Math.sin(Math.abs(angleDeg) * (Math.PI / 180)) * (CAR.L - CAR.cRear);
  const d = side * (e.hw - TYRE.side - across - gap);
  playerReset(p.x - p.dz * d, p.z + p.dx * d, h, v);
  P.hand = false;
  P.gear = 'D';
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  EX.task = null;
  updatePlayerNav(P);
  P.navEv.length = 0;
}
const run = (seconds, ctl = {}) => {
  for (let i = 0; i < seconds * 60; i++) driveStep(DT, ctl, null);
};
const worst = () => kerbContact(P, null).worst;

test('a driveway is refused where the kerb must stay high: bays, bus stops, zebras, crossings, the start and the reversing corners', () => {
  for (const seed of SEEDS) {
    town(seed);
    assert.deepEqual(MAP.drives, [], 'a town without scenery has no driveways');
    let added = 0;
    for (const e of MAP.edgeList)
      for (const side of [1, -1])
        for (let s = 0; s < e.len; s += 2.5) {
          const before = e.lowered.filter((k) => k.side === side).map((k) => [k.s0, k.s1, k.kind]);
          const d = addDrive(MAP, e, s, side);
          if (!d) continue;
          added++;
          assert.ok(e.sw > 0 && e.kind !== 'land' && !e.vb, `seed ${seed}: driveway on ${e.kind} road ${e.id}`);
          assert.ok(!e.bay || d.side !== e.bay.side || d.s <= e.bay.s0 - 6 || d.s >= e.bay.s1 + 6, `bay on ${e.id}`);
          assert.ok(!e.bus || Math.abs(d.s - e.bus.s) >= 24, `bus stop on ${e.id}`);
          assert.ok(e.zebra == null || Math.abs(d.s - e.zebra) >= 10, `zebra on ${e.id}`);
          assert.ok(d.s - d.w / 2 >= e.trimA + 2 && d.s + d.w / 2 <= e.len - e.trimB - 2, `junction on ${e.id}`);
          for (const [a, b, kind] of before)
            assert.ok(
              d.s + d.w / 2 + 2 * KERB.ramp <= a || d.s - d.w / 2 - 2 * KERB.ramp >= b,
              `on the ${kind} kerb of ${e.id}`,
            );
          assert.equal(kerbAt(e, d.s, d.side).kind, 'drive');
        }
    assert.ok(added > 100, `seed ${seed}: only ${added} driveways fit`);
    for (const q of cornerSites()) {
      const n = MAP.nodes[q.node];
      for (const e of [MAP.edges[q.B], MAP.edges[q.S]]) {
        const near = e.na === n ? [0, e.trimA + 15] : [e.len - e.trimB - 15, e.len];
        assert.ok(!e.drives.some((d) => d.s + d.w / 2 > near[0] && d.s - d.w / 2 < near[1]), `${q.node}: ${e.id}`);
      }
    }
    const st = MAP.edges[START.edge];
    assert.ok(
      !st.drives.some((d) => d.side > 0 && Math.abs(d.s - START.s) < 20),
      `seed ${seed}: driveway at the start`,
    );
  }
});

test('everywhere else the kerb is high, about 13 cm', () => {
  town(7);
  const e = quietStreet();
  const s = highKerbSpot(e, 1);
  assert.equal(kerbAt(e, s, 1).kind, 'high');
  assert.equal(kerbAt(e, s, 1).h, KERB.high);
  assert.ok(KERB.high >= 0.12 && KERB.high <= 0.14);
  assert.ok(KERB.drive < 0.05 && KERB.ped < 0.05 && KERB.bike === 0);
});

test('the kerb is lowered at both sides of every zebra crossing', () => {
  for (const seed of SEEDS) {
    town(seed);
    const zebras = MAP.edgeList.filter((e) => e.zebra != null && e.sw);
    assert.ok(zebras.length, `seed ${seed}: no zebra crossing`);
    for (const e of zebras)
      for (const side of [1, -1])
        for (const s of [e.zebra - 1.5, e.zebra, e.zebra + 1.5])
          assert.equal(kerbAt(e, s, side).kind, 'zebra', `seed ${seed}: ${e.id} at ${s.toFixed(1)}`);
  }
});

test('the kerb is lowered where pedestrians wait to cross at a junction, exactly where crossing pedestrians stand', () => {
  town(7);
  let checked = 0;
  for (const n of MAP.nodeList) {
    if (n.arms.length < 3 || n.type === 'roundabout') continue;
    for (const c of n.conns) {
      if (c.bike || !c.out.sw || c.out.kind === 'land') continue;
      for (const p of crossingPeds(c, 10, 2)) {
        const side = Math.sign(c.out.poly.project(p.x, p.z).d);
        const k = kerbAt(c.out, p.cs, side);
        if (k.kind === 'high') continue;
        assert.ok(k.kind === 'ped' || k.kind === 'bike', `${c.out.id}: ${k.kind}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 40, `only ${checked} waiting pedestrians stand at a lowered kerb`);
  const all = MAP.nodeList.filter((n) => n.arms.length >= 3 && n.type !== 'portal');
  const lowered = all.filter((n) => n.arms.some((a) => a.e.lowered.some((k) => k.kind === 'ped' || k.kind === 'bike')));
  assert.ok(lowered.length > all.length * 0.8, `${lowered.length} of ${all.length} junctions have kerb ramps`);
});

test('on streets with a bike lane the junction crossing is lowered flush for bikes', () => {
  town(7);
  const bikeStreets = MAP.edgeList.filter((e) => (e.bike || e.bikeStreet) && e.sw);
  assert.ok(bikeStreets.length);
  for (const e of bikeStreets)
    for (const k of e.lowered.filter((x) => x.kind === 'ped' || x.kind === 'bike')) {
      assert.equal(k.kind, 'bike', e.id);
      assert.equal(k.h, 0);
    }
});

test('the corners for reversing round a corner keep a normal high kerb', () => {
  for (const [id, seed] of [
    [null, 7],
    [null, 21],
    ['offenbach', 7],
    ['hanau', 7],
  ]) {
    if (id) realTown(id, seed);
    else town(seed);
    for (const q of cornerSites()) {
      const n = MAP.nodes[q.node];
      for (const e of [MAP.edges[q.B], MAP.edges[q.S]]) {
        const near = e.na === n ? [0, e.trimA + 15] : [e.len - e.trimB - 15, e.len];
        const bad = e.lowered.filter((k) => k.s1 > near[0] && k.s0 < near[1]);
        assert.deepEqual(bad, [], `${id || seed} ${q.node}: lowered kerb on ${e.id}`);
      }
    }
  }
});

test('lowered kerbs do not use the random source of the town, so the town, the route and the basic tasks stay the same', () => {
  town(21);
  withDrives();
  const route = JSON.stringify(MAP.route);
  const drives = JSON.stringify(MAP.drives);
  setRng(() => {
    throw new Error('planKerbs used RNG()');
  });
  try {
    planKerbs(MAP, cornerSites(), START);
  } finally {
    setRng(mulberry32(1));
  }
  assert.equal(JSON.stringify(MAP.route), route);
  assert.deepEqual(MAP.drives, []);
  withDrives();
  assert.equal(JSON.stringify(MAP.drives), drives);
});

test("a new build of the town starts without driveways, so a town never keeps another town's driveways", () => {
  town(3);
  withDrives();
  assert.ok(MAP.drives.length > 0);
  town(4);
  assert.deepEqual(MAP.drives, []);
  assert.ok(MAP.edgeList.every((e) => e.drives.length === 0 && e.lowered.every((k) => k.kind !== 'drive')));
});

test('asking twice for the same driveway gives the same driveway, so a second scenery build keeps every garage', () => {
  town(3);
  withDrives();
  const before = MAP.drives.length;
  for (const d of [...MAP.drives]) assert.equal(addDrive(MAP, MAP.edges[d.e], d.s, d.side), d);
  assert.equal(MAP.drives.length, before);
});

test('driveways are listed in MAP.drives with a point on the kerb and a heading into the drive, ready to be used as earlier turns', () => {
  town(7);
  withDrives();
  assert.ok(MAP.drives.length > 4);
  for (const d of MAP.drives) {
    const e = MAP.edges[d.e];
    const pr = e.poly.project(d.x, d.z);
    assert.ok(Math.abs(pr.s - d.s) < 0.01 && Math.abs(pr.d - d.side * e.hw) < 0.01, d.id);
    const into = e.poly.project(d.x + Math.cos(d.h) * 3, d.z + Math.sin(d.h) * 3);
    assert.ok(Math.abs(into.d) > e.hw + 2.9, `${d.id} does not point away from the road`);
    assert.ok(e.drives.includes(d));
  }
});

test('drivesAhead lists the driveways in travel order and says if each one is a right or a left turn', () => {
  town(7);
  const e = MAP.edgeList.find(
    (x) => !x.oneway && x.drives.some((d) => d.side === 1) && x.drives.some((d) => d.side === -1),
  );
  const forward = drivesAhead(e, 0, 0, Infinity);
  assert.equal(forward.length, e.drives.length);
  for (let i = 1; i < forward.length; i++) assert.ok(forward[i].ahead >= forward[i - 1].ahead);
  for (const a of forward) assert.equal(a.turn, a.drive.side > 0 ? 'right' : 'left');
  const back = drivesAhead(e, 1, e.len, Infinity);
  assert.deepEqual(
    back.map((a) => a.drive.id),
    forward.map((a) => a.drive.id).reverse(),
  );
  for (const a of back) assert.equal(a.turn, a.drive.side > 0 ? 'left' : 'right');
  const mid = forward[0].drive.s + 0.1;
  assert.ok(drivesAhead(e, 0, mid, 1000).every((a) => a.drive.s > mid));
  assert.ok(drivesAhead(e, 0, mid, 5).every((a) => a.ahead <= 5));
});

test('the real towns get lowered kerbs at crossings and room for driveways on their residential streets', () => {
  for (const id of ['offenbach', 'hanau']) {
    realTown(id, 7);
    const kinds = new Set(MAP.edgeList.flatMap((e) => e.lowered.map((k) => k.kind)));
    for (const k of ['ped', 'bike', 'zebra']) assert.ok(kinds.has(k), `${id}: no ${k} kerb`);
    const zone = MAP.edgeList.filter((e) => e.kind === 'zone' && e.sw);
    const fits = zone.filter((e) => addDrive(MAP, e, (e.trimA + e.len - e.trimB) / 2, 1));
    assert.ok(fits.length > zone.length * 0.5, `${id}: driveways fit on ${fits.length} of ${zone.length} streets`);
  }
});

test('no car is parked in front of a driveway or on a kerb ramp', () => {
  for (const seed of [2, 7]) {
    town(seed);
    withDrives();
    TR.density = 1;
    playerReset(-9999, -9999, 0, 0);
    trafficInit(P);
    assert.ok(TR.parked.length > 20);
    for (const c of TR.parked) {
      if (c.type === 'barrier') continue;
      const at = locate(c.x, c.z);
      if (!at || at.e.kind === 'land') continue;
      const side = at.d >= 0 ? 1 : -1;
      assert.ok(loweredFree(at.e, at.s, side, 2.2), `seed ${seed}: car parked on a lowered kerb of ${at.e.id}`);
    }
  }
});

test('turning slowly into a driveway over the lowered kerb is not a fault, and the car is not off the road', () => {
  exam(7);
  const e = driveStreet();
  const d = e.drives.find((x) => x.side === 1);
  carAt(e, d.s, 1, 85, 0.3);
  run(3);
  assert.ok(worst().overlap > TYRE.over || locate(P.x, P.z).dist > e.hw + 1, 'the car did not get into the driveway');
  assert.ok(P.v < ms(10));
  assert.deepEqual(kerbFaults(), []);
  assert.equal(EX.crash, null);
});

test('driving over the lowered kerb of a driveway faster than walking pace is a minor fault', () => {
  exam(7);
  const e = driveStreet();
  const d = e.drives.find((x) => x.side === 1);
  carAt(e, d.s - 1, 1, 45, -0.5, ms(18));
  updatePlayerNav(P);
  roadChecks(DT);
  assert.equal(worst().kind, 'drive');
  assert.deepEqual(kerbFaults(), ['kerbLow1']);
});

test('scraping along a driveway kerb while driving straight on is still a kerb touch', () => {
  exam(7);
  const e = driveStreet();
  const d = e.drives.find((x) => x.side === 1);
  carAt(e, d.s, 1, 0, -0.2, 6);
  roadChecks(DT);
  assert.deepEqual(kerbFaults(), ['kerbTouch1']);
});

test('driving onto the pavement over a kerb ramp at a crossing is a serious fault, not a fail', () => {
  exam(7);
  const e = MAP.edgeList.find((x) => x.zebra != null && x.sw && !x.oneway);
  carAt(e, e.zebra, 1, 0, -0.8, 3);
  roadChecks(DT);
  assert.deepEqual(kerbFaults(), ['kerbRamp2']);
});

test('leaving the road where there is no pavement is still a serious fault, not a fail', () => {
  exam(7);
  const e = MAP.edgeList.find((x) => x.kind === 'land' && !x.oneway && x.core.len > 100);
  carAt(e, e.trimA + e.core.len / 2, 1, 0, -0.8, 10);
  roadChecks(DT);
  assert.deepEqual(kerbFaults(), ['kerb2']);
});

test('a car creeping against a high kerb comes to rest at the kerb and does not climb it', () => {
  exam(7);
  const e = quietStreet();
  carAt(e, highKerbSpot(e, 1), 1, 25, 0.4);
  run(8);
  const w = worst();
  assert.ok(w.overlap > TYRE.touch && w.overlap < TYRE.over, `tyre ${w.overlap.toFixed(2)} m over the kerb line`);
  assert.equal(w.kind, 'high');
  assert.ok(P.v < 0.05, 'still moving');
  assert.ok(!kerbFaults().includes('kerb3'));
});

test('a car resting against a high kerb drives away from it in the other gear at idle', () => {
  exam(7);
  const e = quietStreet();
  carAt(e, highKerbSpot(e, 1), 1, 25, 0.4);
  run(6);
  const before = worst().overlap;
  P.gear = 'R';
  run(3);
  assert.ok(P.v > 0.5, 'the car does not move');
  assert.ok(worst().overlap < before - 0.3, 'the car did not leave the kerb');
});

test('with gas a car climbs a high kerb, and the examiner fails the test for it', () => {
  exam(7);
  const e = quietStreet();
  carAt(e, highKerbSpot(e, 1), 1, 25, 0.4);
  run(5);
  run(5, { gas: true });
  assert.ok(worst().overlap > TYRE.over, 'the car is still in front of the kerb');
  assert.ok(kerbFaults().includes('kerb3'), 'faults: ' + kerbFaults());
});

test('a lowered kerb barely slows the car down', () => {
  exam(7);
  const e = driveStreet();
  const d = e.drives.find((x) => x.side === 1);
  carAt(e, d.s, 1, 85, 0.3);
  run(3);
  assert.ok(worst().overlap > TYRE.over, 'the car is held at the lowered kerb');
});

test('the paved pavement does not count as off-road, so the car is not held there like on grass', () => {
  exam(7);
  const e = driveStreet();
  const d = e.drives.find((x) => x.side === 1);
  carAt(e, d.s, 1, 85, 0.3);
  let pavement = 0;
  for (let i = 0; i < 5 * 60; i++) {
    driveStep(DT, {}, null);
    if (locate(P.x, P.z).dist > e.hw + 0.5) {
      pavement++;
      assert.equal(SIM.offroad, false);
    }
  }
  assert.ok(pavement > 20, 'the car never reached the pavement');
});

function reverseSite(seed) {
  town(seed);
  const q = cornerSites()[0];
  const I = siteInfo(q);
  const p = I.B.lane[I.iB].at(I.stopS);
  playerReset(p.x, p.z, Math.atan2(p.dz, p.dx), 0);
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  TR.player = P;
  EX.started = true;
  EX.phase = 'drive';
  EX.faults = [];
  EX.cool = {};
  EX.plan = [];
  updatePlayerNav(P);
  P.navEv.length = 0;
  startCornerTask('rev', q);
  exLook('shR');
  exLook('shL');
  exLook('mirror');
  P.hand = false;
  P.gear = 'R';
  return I;
}
function widened(path, cut) {
  const pts = path.p.map((a, i, arr) => {
    const b = arr[Math.min(i + 1, arr.length - 1)];
    const c = arr[Math.max(i - 1, 0)];
    const L = Math.hypot(b.x - c.x, b.z - c.z) || 1;
    return { x: a.x + ((b.z - c.z) / L) * cut, z: a.z - ((b.x - c.x) / L) * cut };
  });
  return new Poly(pts);
}
function reverseOnIdle(I, path, seconds) {
  const lock = (d) => (Math.max(-CAR.maxSteer, Math.min(CAR.maxSteer, d)) * CAR.ratio * 2) / ((900 * Math.PI) / 180);
  for (let i = 0; i < seconds * 60 && EX.task; i++) {
    if (path.project(P.x, P.z).s >= I.sEnd) return true;
    const r = reverseSteer(path, P.x, P.z, P.h, CAR.L, CAR.cRear);
    driveStep(DT, { pad: { steer: lock(r.d), wheel: true } }, null);
  }
  return path.project(P.x, P.z).s >= I.sEnd;
}

test('reversing round a corner on idle through the car physics: the car reaches the side street and never gets stuck', () => {
  for (const seed of [7, 21]) {
    exam(seed);
    SIM.opt.wheelDeg = 900;
    SIM.opt.steerSens = 1;
    const I = reverseSite(seed);
    assert.ok(reverseOnIdle(I, I.rev, 60), `seed ${seed}: the car did not get round the corner`);
    assert.deepEqual(kerbFaults(), [], `seed ${seed}`);
  }
});

test('reversing round a corner too tight: the car stops cleanly at the kerb with a light touch, and a correction gets it round', () => {
  exam(7);
  SIM.opt.wheelDeg = 900;
  SIM.opt.steerSens = 1;
  const I = reverseSite(7);
  assert.equal(reverseOnIdle(I, widened(I.rev, 1.2), 30), false);
  assert.ok(P.v < 0.05, 'the car does not rest at the kerb');
  assert.deepEqual(kerbFaults(), ['kerbTouch1']);
  P.gear = 'D';
  for (let i = 0; i < 2.5 * 60; i++) driveStep(DT, {}, null);
  P.gear = 'R';
  exLook('shR');
  exLook('shL');
  assert.ok(reverseOnIdle(I, I.rev, 60), 'the car did not get round the corner after the correction');
  assert.ok(!kerbFaults().includes('kerb3'));
  P.hand = true;
  for (let i = 0; i < 2.5 * 60 && EX.task; i++) driveStep(DT, {}, null);
  const task = EX.faults.filter((f) => /^rev/.test(f.code));
  assert.deepEqual(
    task.map((f) => f.code),
    ['revMinor'],
    'touching the kerb is a flaw of the task: ' + task.map((f) => f.en),
  );
  assert.match(task[0].en, /touched the kerb/);
});

test('reversing round a corner too tight and too fast: driving over the kerb fails the test', () => {
  exam(7);
  SIM.opt.wheelDeg = 900;
  SIM.opt.steerSens = 1;
  const I = reverseSite(7);
  const cut = widened(I.rev, 2.4);
  for (let i = 0; i < 40 * 60 && EX.task; i++) {
    if (cut.project(P.x, P.z).s >= I.sEnd) break;
    const r = reverseSteer(cut, P.x, P.z, P.h, CAR.L, CAR.cRear);
    const lock = (Math.max(-CAR.maxSteer, Math.min(CAR.maxSteer, r.d)) * CAR.ratio * 2) / ((900 * Math.PI) / 180);
    driveStep(DT, { pad: { steer: lock, wheel: true, gas: 1 } }, null);
  }
  assert.ok(kerbFaults().includes('kerb3'), 'faults: ' + kerbFaults());
});

test('the kerb is judged at the tyres: a front corner swinging over the kerb line on a turn is not a touch', () => {
  exam(7);
  const e = quietStreet();
  const s = highKerbSpot(e, 1);
  const p = e.poly.at(s);
  const a = (15 * Math.PI) / 180;
  const d = e.hw - 0.15 - Math.sin(a) * (CAR.L - CAR.cRear) - Math.cos(a) * TYRE.side;
  playerReset(p.x - p.dz * d, p.z + p.dx * d, Math.atan2(p.dz, p.dx) + a, 3);
  updatePlayerNav(P);
  const nose = d + Math.sin(a) * (P.len / 2) + Math.cos(a) * (P.wid / 2);
  assert.ok(nose > e.hw, 'the front corner is over the kerb line');
  assert.ok(Math.abs(worst().overlap + 0.15) < 0.01, `tyre ${worst().overlap.toFixed(3)}`);
  roadChecks(DT);
  assert.deepEqual(kerbFaults(), []);
});

test('every kerb fault has a tip in German and English', () => {
  for (const code of ['kerb', 'kerbTouch', 'kerbLow', 'kerbRamp']) {
    const tip = tipFor(code);
    assert.ok(tip && tip[0].length > 40 && tip[1].length > 40, code);
  }
  assert.notEqual(tipFor('kerbLow'), tipFor('kerb'));
  assert.notEqual(tipFor('kerbRamp'), tipFor('kerb'));
});

function turnIntoDrive(lead, off, lock) {
  exam(7);
  SIM.opt.wheelDeg = 900;
  SIM.opt.steerSens = 1;
  const e = quietStreet();
  let d = null;
  for (let s = e.trimA + e.core.len / 2; !d; s += 2) d = addDrive(MAP, e, s, Math.sign(lock));
  const lane = e.lane[0];
  const at = lane.project(d.x, d.z).s;
  const q = lane.at(at - 12);
  playerReset(q.x - q.dz * off, q.z + q.dx * off, Math.atan2(q.dz, q.dx), 1.2);
  P.hand = false;
  P.gear = 'D';
  TR.veh.length = 0;
  TR.peds.length = 0;
  TR.parked.length = 0;
  EX.task = null;
  updatePlayerNav(P);
  P.navEv.length = 0;
  for (let i = 0; i < 12 * 60 && !EX.crash; i++) {
    driveStep(DT, { pad: { steer: lane.project(P.x, P.z).s > at - lead ? lock : 0, wheel: true } }, null);
    const l = locate(P.x, P.z);
    if (l && l.e === e && l.dist > e.hw + e.sw + 0.5) return true;
  }
  return false;
}

test('turning into a driveway from the lane at walking pace is clean, also while the body is still at a small angle to the kerb', () => {
  for (const [lead, off, lock] of [
    [3, 0, 1],
    [4, -0.5, 0.85],
    [3, 0, 0.85],
    [2, 0.5, 0.7],
    [3, 0, -1],
    [5, 0, -0.8],
  ]) {
    assert.ok(
      turnIntoDrive(lead, off, lock),
      `lead ${lead} m, ${off} m, lock ${lock}: the car did not get into the driveway`,
    );
    assert.deepEqual(kerbFaults(), [], `lead ${lead} m, ${off} m, lock ${lock}`);
    assert.equal(EX.crash, null);
  }
});

test('backing out of a driveway into the street at walking pace is clean', () => {
  assert.ok(turnIntoDrive(3, 0, 1), 'the car did not get into the driveway');
  const e = P.e;
  run(1, { brake: 1 });
  P.gear = 'R';
  let out = false;
  for (let i = 0; i < 12 * 60 && !out; i++) {
    driveStep(DT, { pad: { steer: 0, wheel: true } }, null);
    const l = locate(P.x, P.z);
    out = !!l && l.e === e && l.dist < e.hw - 2;
  }
  assert.ok(out, 'the car did not get back onto the street');
  assert.ok(P.v < ms(10));
  assert.deepEqual(kerbFaults(), []);
  assert.equal(EX.crash, null);
});

test('turning in too late misses the driveway, and the front tyre going over the high kerb next to it fails the test', () => {
  turnIntoDrive(0, 0, 1);
  assert.ok(kerbFaults().includes('kerb3'), 'faults: ' + kerbFaults());
});

function cornerAhead(n) {
  for (const c of liveCorners(n)) {
    if (!c.a.sw || !c.b.sw) continue;
    const m = c.poly.at(c.poly.len / 2);
    const L = Math.hypot(m.x - n.x, m.z - n.z);
    if (L > 3) return { m, ux: (m.x - n.x) / L, uz: (m.z - n.z) / L };
  }
  return null;
}

test('driving straight over a junction corner onto the pavement fails the test, like over the kerb of a straight street', () => {
  for (const id of [undefined, 'offenbach']) {
    if (id) realTown(id, 7);
    else exam(7);
    let tried = 0;
    for (const n of MAP.nodeList) {
      if (n.type === 'roundabout' || n.arms.length < 3) continue;
      const k = cornerAhead(n);
      if (!k) continue;
      EX.faults = [];
      EX.cool = {};
      EX.crash = null;
      carAt(n.arms[0].e, n.arms[0].e.trimA + 1, 1, 0, 1);
      playerReset(k.m.x - k.ux * 6, k.m.z - k.uz * 6, Math.atan2(k.uz, k.ux), 3);
      updatePlayerNav(P);
      P.navEv.length = 0;
      run(2, { gas: 0.3 });
      assert.ok(kerbFaults().includes('kerb3'), `${id || 'generated'} ${n.id}: faults ${kerbFaults()}`);
      if (++tried >= 3) break;
    }
    assert.equal(tried, 3, id || 'generated');
  }
});

function cutCorner(c, cut) {
  const pts = [];
  for (let s = 0; s <= c.poly.len; s += 0.25) {
    const p = c.poly.at(s);
    const k = cut * Math.sin((Math.PI * s) / c.poly.len);
    pts.push({ x: p.x - p.dz * k, z: p.z + p.dx * k });
  }
  return new Poly(pts);
}

function turnAlong(path) {
  EX.faults = [];
  EX.cool = {};
  EX.crash = null;
  EX.task = null;
  let most = -Infinity;
  for (let s = 0; s <= path.len; s += 0.05) {
    const p = path.at(s);
    const h = Math.atan2(p.dz, p.dx);
    playerReset(p.x + Math.cos(h) * CAR.cRear, p.z + Math.sin(h) * CAR.cRear, h, 3);
    P.hand = false;
    updatePlayerNav(P);
    P.navEv.length = 0;
    most = Math.max(most, worst().overlap);
    roadChecks(DT);
  }
  return most;
}

function lightCut(c) {
  let lo = 0;
  let hi = 3;
  if (turnAlong(cutCorner(c, hi)) <= 0.1) return null;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const most = turnAlong(cutCorner(c, mid));
    if (most <= 0.1) lo = mid;
    else if (most >= 0.4) hi = mid;
    else return mid;
  }
  return null;
}

test('cutting the corner kerb a little on an ordinary right turn is a kerb touch, and cutting it deep fails the test', () => {
  for (const id of [undefined, 'offenbach', 'hanau']) {
    if (id) realTown(id, 7);
    else exam(7);
    TR.veh.length = 0;
    TR.peds.length = 0;
    TR.parked.length = 0;
    let tried = 0;
    for (const n of MAP.nodeList) {
      if (n.type === 'roundabout' || n.arms.length < 3 || tried >= 3) continue;
      for (const from in n.connMap)
        for (const c of n.connMap[from]) {
          if (c.turn !== 'right' || c.bike || !MAP.edges[from].sw || !c.out.sw || tried >= 3) continue;
          const cut = lightCut(c);
          if (cut == null) continue;
          const where = `${id || 'generated'} ${n.id} ${from}>${c.out.id}`;
          turnAlong(cutCorner(c, cut));
          assert.deepEqual(kerbFaults(), ['kerbTouch1'], where);
          turnAlong(cutCorner(c, cut + 1));
          assert.ok(kerbFaults().includes('kerb3'), `${where}: faults ${kerbFaults()}`);
          tried++;
        }
    }
    assert.equal(tried, 3, id || 'generated');
  }
});

test('outside the basic tasks a car creeping against a junction corner comes to rest at the kerb and does not climb it', () => {
  for (const id of [undefined, 'offenbach', 'hanau']) {
    if (id) realTown(id, 7);
    else exam(7);
    let tried = 0;
    for (const n of MAP.nodeList) {
      if (n.type === 'roundabout' || n.arms.length < 3) continue;
      const k = cornerAhead(n);
      if (!k) continue;
      const h = Math.atan2(k.uz, k.ux);
      const back = CAR.L - CAR.cRear + 0.6;
      EX.faults = [];
      EX.cool = {};
      EX.task = null;
      playerReset(k.m.x - Math.cos(h) * back, k.m.z - Math.sin(h) * back, h, 0);
      P.hand = false;
      TR.veh.length = 0;
      TR.peds.length = 0;
      TR.parked.length = 0;
      updatePlayerNav(P);
      P.navEv.length = 0;
      run(8);
      const w = worst();
      const where = `${id || 'generated'} ${n.id}`;
      assert.ok(P.jx, where);
      assert.ok(w.overlap > TYRE.touch && w.overlap < TYRE.over, `${where}: tyre ${w.overlap.toFixed(2)} m over`);
      assert.equal(w.s, null, `${where}: not at the corner kerb`);
      assert.ok(P.v < 0.05, `${where}: still moving`);
      assert.ok(!kerbFaults().includes('kerb3'), where);
      if (++tried >= 3) break;
    }
    assert.equal(tried, 3, id || 'generated');
  }
});

test('driving straight into any junction close to the right kerb is not a kerb touch, also where the streets meet with a jog', () => {
  for (const [id, seed] of [
    [undefined, 7],
    ['offenbach', 1],
    ['hanau', 3],
  ]) {
    if (id) realTown(id, seed);
    else exam(seed);
    TR.veh.length = 0;
    TR.peds.length = 0;
    TR.parked.length = 0;
    const bad = [];
    let mouths = 0;
    for (const n of MAP.nodeList) {
      if (n.type === 'roundabout' || n.arms.length < 3) continue;
      for (const a of n.arms) {
        const e = a.e;
        const side = a.end === 0 ? -1 : 1;
        if (!e.sw || (e.oneway && a.end === 0) || (e.bay && e.bay.side === side)) continue;
        const mouth = a.end === 0 ? e.trimA : e.len - e.trimB;
        const off = side * (e.hw - TYRE.side - 0.5);
        mouths++;
        let most = -Infinity;
        for (let t = -8; t <= 1.5; t += 0.1) {
          const s = mouth + side * t;
          if (s < 0 || s > e.len) continue;
          const q = e.poly.at(s);
          const h = Math.atan2(q.dz * side, q.dx * side);
          playerReset(q.x - q.dz * off, q.z + q.dx * off, h, 3);
          updatePlayerNav(P);
          most = Math.max(most, worst().overlap);
        }
        if (most > TYRE.touch) bad.push(`${n.id}/${e.id} ${most.toFixed(2)}`);
      }
    }
    assert.ok(mouths > 30, `${id || 'generated'}: only ${mouths} junction mouths`);
    assert.deepEqual(bad, [], id || 'generated');
  }
});

test('the traffic lines through every junction keep the tyres off the corner kerbs, in generated and real towns', () => {
  for (const [id, seed] of [
    [undefined, 7],
    [undefined, 3],
    ['offenbach', 3],
    ['hanau', 3],
  ]) {
    if (id) realTown(id, seed);
    else town(seed);
    let live = 0;
    let all = 0;
    const bad = [];
    for (const n of MAP.nodeList) {
      if (n.type === 'roundabout') continue;
      all += cornerKerbs(n).length;
      live += liveCorners(n).length;
      for (const from in n.connMap)
        for (const c of n.connMap[from]) {
          if (c.bike) continue;
          for (let s = 0; s <= c.poly.len; s += 0.5) {
            const p = c.poly.at(s);
            const h = Math.atan2(p.dz, p.dx);
            const x = p.x + Math.cos(h) * CAR.cRear;
            const z = p.z + Math.sin(h) * CAR.cRear;
            const w = kerbContact({ x, z, h, e: null, loc: null, jx: { node: n } }, null).worst;
            if (w.overlap > TYRE.touch) bad.push(`${n.id} ${from}>${c.out.id} ${w.overlap.toFixed(2)}`);
          }
        }
    }
    assert.deepEqual(bad.slice(0, 5), [], `${id || 'generated'} ${seed}`);
    assert.ok(live > all * 0.9, `${id || 'generated'} ${seed}: only ${live} of ${all} corner kerbs are judged`);
  }
});

test('the reference line for reversing round a corner keeps every tyre off the kerb at every site, also at the odd corner of Schwedenstraße and Josefstraße in Hanau', () => {
  let sawOdd = 0;
  for (const [id, seed] of [
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].flatMap((seed) => [
      ['hanau', seed],
      ['offenbach', seed],
    ]),
    ...SEEDS.map((seed) => [undefined, seed]),
  ]) {
    if (id) realTown(id, seed);
    else town(seed);
    const sites = cornerSites();
    const odd = id === 'hanau' && MAP.nodeList.find((n) => Math.hypot(n.x + 416, n.z - 816) < 3);
    if (odd && sites.some((q) => q.node === odd.id)) sawOdd++;
    for (const q of sites) {
      const I = siteInfo(q);
      let most = -Infinity;
      for (let s = 0; s < I.sEnd; s += 0.25) {
        const p = I.rev.at(s);
        const h = Math.atan2(-p.dz, -p.dx);
        const pose = { x: p.x + Math.cos(h) * CAR.cRear, z: p.z + Math.sin(h) * CAR.cRear, h, e: I.B };
        most = Math.max(most, kerbContact(pose, I.n).worst.overlap);
      }
      assert.ok(
        most <= TYRE.touch,
        `${id || 'generated'} ${seed} ${q.node}: a tyre is ${most.toFixed(2)} m over the kerb`,
      );
    }
  }
  assert.ok(sawOdd > 0, 'no Hanau town has a site at Schwedenstraße / Josefstraße');
});

test('the corner kerb meets the kerb of each street, also where a real street bends just before the junction', () => {
  for (const [id, seed] of [
    ['hanau', 3],
    ['offenbach', 3],
    [undefined, 7],
  ]) {
    if (id) realTown(id, seed);
    else town(seed);
    for (const n of MAP.nodeList)
      for (const c of cornerKerbs(n)) {
        const ends = [c.poly.p[0], c.poly.p[c.poly.p.length - 1]];
        for (const [e, p] of [
          [c.a, ends[0]],
          [c.b, ends[1]],
        ]) {
          const kerbEnds = [1, -1].flatMap((side) =>
            [mouthExt(e, 0, side), e.core.len - mouthExt(e, 1, side)].map((s) => {
              const q = e.core.at(s);
              return { x: q.x - q.dz * side * e.hw, z: q.z + q.dx * side * e.hw };
            }),
          );
          const off = Math.min(...kerbEnds.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
          assert.ok(off < 0.02, `${id || 'generated'} ${n.id}/${e.id}: ${off.toFixed(2)} m off`);
        }
      }
  }
});
