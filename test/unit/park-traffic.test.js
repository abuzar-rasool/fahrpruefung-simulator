import test from 'node:test';
import assert from 'node:assert/strict';
import { roomToPark } from '../../js/core/bays.js';
import { quietStraight } from '../../js/core/exam-route.js';
import { MAP, START, moveParkingBay, planCityTest, realTown } from '../../js/core/map.js';
import { SIM } from '../../js/core/state.js';
import { CITIES } from '../../js/data/cities.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { AP } from '../../js/sim/autopilot.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { EX, exStep, parkPose } from '../../js/sim/examiner.js';
import { P } from '../../js/sim/player.js';
import { TR, mkVeh, placeOnLane, trafficStep, updatePlayerNav } from '../../js/sim/traffic.js';
import { closeCity } from '../helpers/exam-drive.js';
import { useCity } from '../helpers/fingerprint.js';
import { moveTo, useTown } from '../helpers/district.js';
import { town } from '../helpers/game.js';
import { gameBot } from '../helpers/testbot.js';

const DT = 1 / 60;

function atParkingStreet(open = () => town(3)) {
  SIM.opt.townStyle = 'auto';
  open();
  startSimDrive('demo');
  driveStep(DT, {}, null);
  const e = MAP.edges[MAP.role.park];
  const own = e.bay.side > 0 ? 0 : 1;
  TR.veh = TR.veh.filter((v) => v === AP.g);
  TR.density = 0;
  Object.assign(EX, { plan: [], started: true });
  EX.task = { type: 'park', prev: e, moves: 0, lastDir: 0, revT: null, stillT: 0, t: EX.t };
  Object.assign(AP, { mode: 'road', off: 0 });
  placeOnLane(AP.g, e, own, 2);
  Object.assign(AP.g, { v: 5, next: null });
  Object.assign(P, { x: AP.g.x, z: AP.g.z, h: AP.g.h, v: 5 });
  return { e, own, oncoming: 1 - own };
}

function send(e, idx, before, v) {
  const car = mkVeh('car');
  placeOnLane(car, e, idx, Math.max(3, e.lane[idx].project(P.x, P.z).s - before));
  car.v = v;
  TR.veh.push(car);
  return car;
}

test('the demonstration driver lets oncoming traffic pass before it reverses into the space', () => {
  const { e, oncoming } = atParkingStreet();
  while (AP.mode !== 'park') driveStep(DT, {}, null);
  const car = send(e, oncoming, 40, 8);
  const room = () => (car.x - P.x) * Math.cos(car.h) + (car.z - P.z) * Math.sin(car.h);
  while (AP.pk.ph === 'look') driveStep(DT, {}, null);
  assert.ok(car.dead || car.e !== e || room() > 0, 'it reversed in front of the car');
  while (AP.pk.ph !== 'done' && !EX.crash) driveStep(DT, {}, null);
  assert.equal(EX.crash, null);
});

test('traffic stops for the nose of a car that stands across the lane while parking', () => {
  const { e, own, oncoming } = atParkingStreet();
  AP.on = false;
  TR.veh.length = 0;
  const lane = e.lane[oncoming];
  const middle = lane.at(lane.len / 2);
  const home = e.lane[own].at(e.lane[own].len / 2);
  for (const turn of [0.35, 0.5, 0.65]) {
    const h = Math.atan2(home.dz, home.dx) - turn;
    const noseAt = 1.05;
    const side = { x: -middle.dz, z: middle.dx };
    const towards = Math.sign((home.x - middle.x) * side.x + (home.z - middle.z) * side.z);
    const corner = {
      x: middle.x + side.x * towards * noseAt,
      z: middle.z + side.z * towards * noseAt,
    };
    Object.assign(P, {
      x: corner.x - (Math.cos(h) * P.len) / 2 - (Math.sin(h) * P.wid) / 2,
      z: corner.z - (Math.sin(h) * P.len) / 2 + (Math.cos(h) * P.wid) / 2,
      h,
      v: 0,
      sv: 0,
    });
    updatePlayerNav(P);
    TR.veh.length = 0;
    const car = send(e, oncoming, 40, 8);
    let nearest = Infinity;
    for (let i = 0; i < 60 * 12; i++) {
      trafficStep(DT);
      if (car.dead || car.conn) break;
      nearest = Math.min(nearest, Math.hypot(car.x - middle.x, car.z - middle.z));
    }
    assert.ok(car.v < 0.1 && nearest > car.len / 2, `at ${turn} rad it came as near as ${nearest.toFixed(2)} m`);
  }
});

test('waiting for passing cars in the middle of parking does not end the task', () => {
  const { e, oncoming } = atParkingStreet();
  while (AP.pk?.ph !== 'r2') driveStep(DT, {}, null);
  AP.on = false;
  Object.assign(P, { v: 0, sv: 0, gear: 'R', hand: false });
  for (let s = 0; s < 12; s++) {
    TR.veh.length = 0;
    send(e, oncoming, 10, 4);
    for (let i = 0; i < 60; i++) exStep(DT);
  }
  assert.equal(EX.phase, 'drive');
  TR.veh.length = 0;
  for (let i = 0; i < 60 * 8; i++) exStep(DT);
  assert.equal(EX.phase, 'done');
});

test('on a wide street the demonstration driver stops further ahead and still ends inside the space', () => {
  try {
    useCity(1, 'exam');
    const edge = MAP.edgeList.find((e) => quietStraight(e) && roomToPark(e) && e.hw > 4);
    assert.ok(edge, 'no wide street to park in');
    atParkingStreet(() => moveParkingBay(MAP, { edge, side: 1 }));
    while (AP.pk?.ph !== 'done' && !EX.crash) driveStep(DT, {}, null);
    assert.equal(EX.crash, null);
    const { inGap, front, rear } = parkPose();
    assert.ok(inGap && front > 0.4 && rear > 0.4, `${front.toFixed(2)} m in front, ${rear.toFixed(2)} m behind`);
  } finally {
    closeCity();
  }
});

function botParks(edge) {
  const { e, own } = atParkingStreet(() => moveParkingBay(MAP, { edge, side: 1 }));
  const lane = e.lane[own];
  const gap = e.poly.at((e.bay.gap.s0 + e.bay.gap.s1) / 2);
  moveTo(lane, lane.project(gap.x, gap.z).s - 8, 3);
  updatePlayerNav(P);
  AP.on = false;
  inputLoadMap(null);
  INPUT.held.clear();
  SIM.state = 'drive';
  gameBot().run(() => !EX.task || !!EX.crash, 90);
  const { inGap, kerbGap } = parkPose();
  const faults = EX.faults.filter(({ sev }) => sev > 0).map(({ code }) => code);
  return { crash: EX.crash, inGap, nearKerb: kerbGap < 0.5, faults };
}

function laneToKerb(e) {
  const middle = e.lane[0].at(e.lane[0].len / 2);
  return e.hw - Math.abs(e.poly.project(middle.x, middle.z).d);
}

test('the test bot parks inside the space, near to the kerb and far from it, in every city', () => {
  try {
    for (const { id } of CITIES) {
      useTown(id);
      const streets = MAP.edgeList
        .filter((e) => quietStraight(e) && roomToPark(e))
        .toSorted((a, b) => laneToKerb(a) - laneToKerb(b));
      for (const edge of [streets[0], streets.at(-1)])
        assert.deepEqual(
          botParks(edge),
          { crash: null, inGap: true, nearKerb: true, faults: [] },
          `${id} ${edge.id}, the lane is ${laneToKerb(edge).toFixed(1)} m from the kerb`,
        );
    }
  } finally {
    closeCity();
  }
});

test('a stop of five seconds while the car turns into the space does no harm', () => {
  const { e, oncoming } = atParkingStreet();
  for (let i = 0; i < 60 * 60 && AP.pk?.ph !== 'r3'; i++) driveStep(DT, {}, null);
  const { x, z } = P;
  for (let s = 0; s < 5; s++) {
    TR.veh.length = 0;
    send(e, oncoming, 10, 4);
    for (let i = 0; i < 60; i++) driveStep(DT, {}, null);
  }
  assert.ok(Math.hypot(P.x - x, P.z - z) < 1.5 && AP.pk.held > 2, 'it does not stop');
  TR.veh.length = 0;
  for (let i = 0; i < 60 * 20 && EX.task && !EX.crash; i++) driveStep(DT, {}, null);
  const { inGap, kerbGap } = parkPose();
  assert.equal(EX.crash, null);
  assert.equal(EX.task, null, 'the task does not end');
  assert.ok(inGap && kerbGap > 0 && kerbGap < 0.5, `${kerbGap.toFixed(2)} m to the kerb`);
  assert.deepEqual(
    EX.faults.filter((f) => /^park/.test(f.code) && f.sev > 0).map((f) => f.code),
    [],
  );
});

test('the demonstration driver finds enough room in streets that have a bend in the middle', () => {
  try {
    useTown('offenbach');
    const bend = (e) => Math.abs(e.poly.turn(e.len / 2 - 6, e.len / 2 + 6));
    const streets = MAP.edgeList.filter((e) => quietStraight(e) && bend(e) > 0.1);
    assert.ok(streets.length > 1, `only ${streets.length} streets`);
    for (const edge of streets)
      for (const side of [1, -1]) {
        atParkingStreet(() => moveParkingBay(MAP, { edge, side }));
        for (let i = 0; i < 60 * 90 && AP.pk?.ph !== 'done' && !EX.crash; i++) driveStep(DT, {}, null);
        const { inGap, front, rear } = parkPose();
        const where = `${edge.street} ${edge.id} side ${side}`;
        assert.equal(EX.crash, null, where);
        assert.ok(inGap && Math.min(front, rear) > 0.3, `${where}: ${front.toFixed(2)} and ${rear.toFixed(2)} m`);
      }
  } finally {
    closeCity();
  }
});

test('no test ends in a street that bends too much for the parking space', () => {
  try {
    useTown('offenbach');
    const { x, z } = MAP.edges[START.edge].poly.at(START.s);
    const endOf = (seed) => {
      MAP.edges[MAP.role.park].bay = undefined;
      planCityTest(MAP, { start: [x, z], areas: realTown().areas }, seed);
      return MAP.route.at(-1);
    };
    let checked = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { task, out } = endOf(seed);
      if (task !== 'last') continue;
      const street = MAP.edges[out];
      street.poly.turn = () => 0.3;
      const next = endOf(seed);
      delete street.poly.turn;
      assert.ok(next.task !== 'last' || next.out !== out, `test ${seed} still ends in the bend of ${street.street}`);
      checked++;
    }
    assert.ok(checked > 1, `only ${checked} tests end with parking`);
  } finally {
    MAP.built = false;
    closeCity();
  }
});
