import test from 'node:test';
import assert from 'node:assert/strict';
import { SIM } from '../../js/core/state.js';
import { KERB } from '../../js/core/kerbs.js';
import { MAP, locate, realTown } from '../../js/core/map.js';
import { CAR, P, playerReset, playerStep } from '../../js/sim/player.js';
import { BUMPS } from '../../js/sim/bumps.js';
import { TR, mkVeh, placeOnLane, stepVeh } from '../../js/sim/traffic.js';
import { rideStep } from '../../js/sim/road-feel.js';
import { COMPACT, HEAVY, bodyStep, newBody } from '../../js/sim/suspension.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { useTown } from '../helpers/district.js';
import { useCity } from '../helpers/fingerprint.js';
import { town } from '../helpers/game.js';

const DT = 1 / 60;
const TYRE_SIDE = COMPACT.track;
const DEGREE = Math.PI / 180;
const OPT = { trans: 'auto' };

function onFlatRoad(speed, seconds, controls) {
  playerReset(0, 0, 0, speed);
  Object.assign(P, { hand: false, gear: 'D' });
  const body = newBody();
  const seen = [];
  for (let i = 0; i < seconds / DT; i++) {
    playerStep(DT, OPT, controls(P, i * DT));
    bodyStep(body, DT, P.acc, P.sv * P.yawRate);
    seen.push({ pitch: body.pitch, roll: body.roll, heave: body.heave, speed: P.v });
  }
  return seen;
}
const lowest = (list, key) => Math.min(...list.map((b) => b[key]));
const highest = (list, key) => Math.max(...list.map((b) => b[key]));

test('a full brake from 50 km/h dips the nose of a compact car by one to two and a half degrees', () => {
  const seen = onFlatRoad(50 / 3.6, 6, () => ({ brake: true, kick: true }));
  const dive = -lowest(seen, 'pitch') / DEGREE;
  assert.ok(dive > 1 && dive < 2.5, `${dive.toFixed(2)} degrees`);
});

test('after a firm stop the car rocks back once and settles within two seconds, an eased stop hardly moves it', () => {
  const stop = (ease) => {
    const seen = onFlatRoad(30 / 3.6, 10, (car) => ({ pad: { brake: ease && car.v < 1.2 ? 0.16 : 0.55 } }));
    const still = seen.findIndex((b) => b.speed === 0);
    return { back: highest(seen.slice(still), 'pitch') / DEGREE, after: seen[still + 120], end: seen.at(-1) };
  };
  const firm = stop(false);
  const eased = stop(true);
  assert.ok(firm.back > 0.1 && firm.back < 0.8, `rocks back ${firm.back.toFixed(2)} degrees`);
  assert.ok(eased.back < firm.back * 0.5, `eased ${eased.back.toFixed(2)} against ${firm.back.toFixed(2)}`);
  assert.ok(Math.abs(firm.after.pitch) < 0.05 * DEGREE, 'settled after two seconds');
  assert.ok(Math.abs(firm.end.pitch) < 1e-4 && Math.abs(firm.end.heave) < 1e-4, 'stands level');
});

test('the body leans out of a bend by a few degrees and stays upright on a straight road', () => {
  for (const [side, sign] of [
    ['right', 1],
    ['left', -1],
  ]) {
    const seen = onFlatRoad(40 / 3.6, 1.2, () => ({ gas: true, [side]: true }));
    const lean = (sign * seen.at(-1).roll) / DEGREE;
    assert.ok(lean > 0.5 && lean < 3, `${side}: ${lean.toFixed(2)} degrees`);
  }
  assert.ok(Math.abs(onFlatRoad(40 / 3.6, 2, () => ({ gas: true })).at(-1).roll) < 1e-6);
});

test('car and bus swing about once per second after a bump, as real ones do', () => {
  for (const car of [COMPACT, HEAVY]) {
    const body = newBody();
    const heave = [];
    for (let i = 0; i < 180; i++) {
      bodyStep(body, DT, 0, 0, car, () => [0.05, 0.05, 0.05, 0.05]);
      heave.push(body.heave);
    }
    const tops = heave.flatMap((h, i) => (h > heave[i - 1] && h >= heave[i + 1] ? [i] : []));
    const frequency = 60 / (tops[1] - tops[0]);
    assert.ok(frequency > 1 && frequency < 1.5, `${frequency.toFixed(2)} Hz`);
  }
});

function longStreet() {
  return MAP.edgeList
    .filter((e) => e.kind === 'town' && !e.oneway && e.sw && !e.bay && !e.bus && !e.levels && !e.msigns)
    .sort((a, b) => b.len - a.len)[0];
}

function roll(e, { speed, seconds, from = e.trimA + 12, off = 0, drift = 0 }) {
  const lane = e.lane[0];
  const at = lane.at(from);
  const h = Math.atan2(at.dz, at.dx);
  playerReset(at.x - at.dz * off, at.z + at.dx * off, h + drift, speed);
  const seen = [];
  for (let i = 0; i < seconds / DT; i++) {
    P.x += Math.cos(P.h) * speed * DT;
    P.z += Math.sin(P.h) * speed * DT;
    P.e = e;
    P.loc = locate(P.x, P.z, 0, e, P.h);
    rideStep(DT, P, i * DT);
    seen.push({ rate: P.ride.body.heaveRate, tyres: P.tyres.map((t) => ({ ...t })), wheels: [...P.ride.body.wheels] });
  }
  return seen;
}
const shake = (seen) => Math.sqrt(seen.reduce((sum, b, i) => sum + (i ? (b.rate - seen[i - 1].rate) ** 2 : 0), 0));
const knock = (seen) => Math.max(...seen.map((b, i) => (i ? Math.abs(b.rate - seen[i - 1].rate) : 0)));

test('cobbles shake the car much more than paving, and paving more than asphalt', () => {
  town(3);
  const e = longStreet();
  const on = (surface) => {
    e.surface = surface;
    const seen = roll(e, { speed: 30 / 3.6, seconds: 4 });
    assert.equal(seen.at(-1).tyres[0].surface, surface);
    return shake(seen);
  };
  const [asphalt, paving, cobbles] = ['asphalt', 'paving', 'cobbles'].map(on);
  delete e.surface;
  assert.ok(paving > asphalt * 1.8, `paving ${paving} against ${asphalt}`);
  assert.ok(cobbles > paving * 1.8, `cobbles ${cobbles} against ${paving}`);
});

test('a tyre that climbs the kerb lifts its corner and reports one hit, harder the faster it goes', () => {
  town(3);
  const e = longStreet();
  const gap = e.hw - TYRE_SIDE - e.lw / 2;
  const climb = (drift) => {
    const seen = roll(e, { speed: 20 / 3.6, seconds: 1.2, off: gap - 0.15, drift });
    const hits = new Set(seen.map((b) => b.tyres[0].time).filter((t) => t >= 0));
    return {
      hits: hits.size,
      tyre: seen.at(-1).tyres[0],
      lift: highest(
        seen.map((b) => ({ up: b.wheels[0] })),
        'up',
      ),
    };
  };
  const soft = climb(0.06);
  const hard = climb(0.2);
  assert.equal(soft.hits, 1);
  assert.equal(soft.tyre.on, 'kerb');
  assert.equal(soft.tyre.surface, 'pavement');
  assert.ok(soft.lift > KERB.high * 0.8, `lifted ${soft.lift.toFixed(3)} m`);
  assert.ok(hard.tyre.hit > soft.tyre.hit * 2, `${hard.tyre.hit} against ${soft.tyre.hit}`);
});

test('a speed bump lifts the front and then the rear of the car and is felt harder at speed', () => {
  MAP.built = false;
  town(3);
  const e = longStreet();
  const over = (kind, kmh) => {
    const v = kmh / 3.6;
    e.bumps = [{ kind, s: e.trimA + 30 }];
    const seen = roll(e, { speed: v, seconds: 30 / v, from: 12 });
    const wheels = [0, 2].map((k) => seen.map((b) => b.wheels[k]));
    const tops = wheels.map((list) => list.indexOf(Math.max(...list)) * DT * v);
    return { gap: tops[1] - tops[0], lift: Math.max(...wheels[0]), tyre: seen.at(-1).tyres[0], knock: knock(seen) };
  };
  const kinds = Object.entries(BUMPS).map(([kind, { height }]) => ({
    kind,
    height,
    slow: over(kind, 10),
    fast: over(kind, 30),
  }));
  MAP.built = false;
  for (const { kind, height, slow, fast } of kinds) {
    assert.equal(slow.tyre.on, 'bump', kind);
    assert.ok(Math.abs(slow.lift - height) < 0.02, `${kind} lifts ${slow.lift.toFixed(3)} m`);
    assert.ok(fast.tyre.hit > slow.tyre.hit * 1.5, `${kind}: ${fast.tyre.hit} against ${slow.tyre.hit}`);
    assert.ok(fast.knock > slow.knock * 1.3, `${kind}: ${fast.knock} against ${slow.knock}`);
  }
  const [bump, hump] = kinds;
  assert.ok(Math.abs(bump.slow.gap - CAR.L) < 0.4, `front and rear ${bump.slow.gap.toFixed(2)} m apart`);
  assert.ok(bump.fast.tyre.hit > hump.fast.tyre.hit * 2, 'the short one knocks, the long one swings');
});

test('other cars slow down before a speed bump and speed up again', () => {
  MAP.built = false;
  town(3);
  const e = longStreet();
  e.bumps = [{ kind: 'hump', s: e.trimA + e.lane[0].len * 0.5 }];
  TR.veh = [];
  TR.player = null;
  const car = { ...mkVeh('car'), v: 11, v0f: 1 };
  placeOnLane(car, e, 0, 8);
  const seen = [];
  for (let i = 0; i < 60 * 30 && car.e === e && !car.conn; i++) {
    stepVeh(car, DT);
    seen.push([car.s, car.v]);
  }
  MAP.built = false;
  const speed = (part) => seen.find(([s]) => s > e.lane[0].len * part)[1] * 3.6;
  assert.ok(speed(0.5) < 24, `${speed(0.5).toFixed(0)} km/h on the hump`);
  assert.ok(speed(0.2) > 35, `${speed(0.2).toFixed(0)} km/h before it`);
});

const leaveCity = () => {
  Object.assign(MAP, { city: false, town: undefined, built: false });
  SIM.offroad = false;
};

test('the joint of a bridge knocks on every wheel, front wheels first', () => {
  try {
    useCity(1);
    const e = MAP.edgeList.find((q) => (q.levels || []).some(([a, , level]) => level > 0 && a > 20));
    const [joint] = e.levels.find(([a, , level]) => level > 0 && a > 20);
    const at = e.poly.at(joint - 8);
    playerReset(at.x, at.z, Math.atan2(at.dz, at.dx), 12);
    const times = [-1, -1, -1, -1];
    for (let i = 0; i < 90; i++) {
      const q = e.poly.at(joint - 8 + 12 * DT * i);
      Object.assign(P, {
        x: q.x,
        z: q.z,
        h: Math.atan2(q.dz, q.dx),
        e,
        loc: { e, s: joint - 8 + 12 * DT * i, d: 0, dist: 0 },
      });
      rideStep(DT, P, i * DT);
      P.tyres.forEach((t, k) => {
        if (t.on === 'joint') times[k] = t.time;
      });
    }
    assert.ok(
      times.every((t) => t > 0),
      times.join(),
    );
    const later = times[2] - times[0];
    assert.ok(Math.abs(later - CAR.L / 12) < 0.04, `rear wheels ${later.toFixed(2)} s later`);
  } finally {
    leaveCity();
  }
});

test('driving across a tram track knocks once per rail with each front wheel', () => {
  try {
    useTown('frankfurt');
    const line = realTown().tram.find((p) => Math.hypot(p[2] - p[0], p[3] - p[1]) > 12);
    const [x0, z0, x1, z1] = line;
    const across = Math.atan2(z1 - z0, x1 - x0) - Math.PI / 2;
    const before = CAR.L / 2 + 1.2;
    const start = { x: (x0 + x1) / 2 - Math.cos(across) * before, z: (z0 + z1) / 2 - Math.sin(across) * before };
    playerReset(start.x, start.z, across, 8);
    const knocks = [0, 0, 0, 0];
    const last = [-1, -1, -1, -1];
    for (let i = 0; i * DT * 8 < 2.6; i++) {
      Object.assign(P, {
        x: start.x + Math.cos(across) * 8 * DT * i,
        z: start.z + Math.sin(across) * 8 * DT * i,
        loc: null,
      });
      rideStep(DT, P, i * DT);
      P.tyres.forEach((t, k) => {
        if (t.on === 'rail' && t.time !== last[k]) knocks[k]++;
        last[k] = t.time;
      });
    }
    assert.deepEqual(knocks, [2, 2, 0, 0]);
  } finally {
    leaveCity();
  }
});

test('the suspension never moves the car: a drive with a body thrown about at random takes exactly the same path', () => {
  const path = (disturbed) => {
    const shaken = mulberry32(5);
    town(3);
    startSimDrive('demo');
    setRng(mulberry32(11));
    const poses = [];
    for (let i = 0; i < 60 * 40; i++) {
      driveStep(DT, {}, null);
      if (disturbed) {
        P.pitch = P.roll = P.heave = shaken() - 0.5;
        P.ride.body.heaveRate = shaken() * 4;
        for (const t of P.tyres) Object.assign(t, { surface: 'cobbles', hit: shaken(), on: 'kerb', time: i });
      }
      if (i % 30 === 0) poses.push([P.x, P.z, P.h, P.v]);
    }
    return poses;
  };
  const calm = path(false);
  assert.ok(
    calm.at(-1)[3] > 0 || Math.hypot(calm.at(-1)[0] - calm[0][0], calm.at(-1)[1] - calm[0][1]) > 50,
    'it drove',
  );
  assert.deepEqual(path(true), calm);
});
