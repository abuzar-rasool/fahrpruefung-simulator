import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DT, SIM } from '../../js/core/state.js';
import { CAR, P } from '../../js/sim/player.js';
import { frameLead, leadPose, shownDriver, trafficPose } from '../../js/render/motion.js';
import { makeLaneGuide, makeReverseGuide } from '../../js/render/lane-guide.js';
import { busPassengers } from '../../js/render/walkers.js';
import { pictureClock, runSteps } from '../../js/core/picture-clock.js';
import { EX } from '../../js/sim/examiner.js';
import { trafficLights } from '../../js/render/env.js';
import { TR } from '../../js/sim/traffic.js';
import { wrapPi } from '../../js/core/util.js';
import { VR, packSignals, vehInit, vehSync } from '../../js/render/world.js';

test('on a 144 Hz screen the drawn car moves the same distance every frame, although the simulation steps 60 times a second', () => {
  const car = { x: 0, z: 0, h: 0.4, sv: 14, yawRate: 0 };
  const seen = [];
  let acc = 0;
  for (let i = 0; i < 200; i++) {
    acc += 1 / 144;
    while (acc >= DT) {
      car.x += Math.cos(car.h) * car.sv * DT;
      car.z += Math.sin(car.h) * car.sv * DT;
      acc -= DT;
    }
    SIM.acc = acc;
    seen.push(leadPose(car, frameLead()));
  }
  SIM.acc = 0;
  for (let i = 1; i < seen.length; i++) {
    const moved = Math.hypot(seen[i].x - seen[i - 1].x, seen[i].z - seen[i - 1].z);
    assert.ok(Math.abs(moved - 14 / 144) < 1e-6, `frame ${i} moved ${moved}`);
  }
});

for (const speed of [7, -2.5])
  test(`in a constant turn at ${speed} m/s the drawn car stays on its arc on a 144 Hz screen`, () => {
    const car = { x: 0, z: 0, h: 0, sv: speed, yawRate: 0.5 };
    const rear = CAR.cRear;
    const step = () => {
      const turn = car.yawRate * DT;
      const [rx, rz] = [car.x - Math.cos(car.h) * rear, car.z - Math.sin(car.h) * rear];
      const middle = car.h + turn / 2;
      car.h += turn;
      car.x = rx + Math.cos(middle) * speed * DT + Math.cos(car.h) * rear;
      car.z = rz + Math.sin(middle) * speed * DT + Math.sin(car.h) * rear;
    };
    const radius = speed / car.yawRate;
    const centre = { x: -rear, z: radius };
    const arc = Math.hypot(radius, rear);
    let acc = 0;
    for (let i = 0; i < 300; i++) {
      for (acc += 1 / 144; acc >= DT; acc -= DT) step();
      const seen = leadPose(car, acc);
      const off = Math.abs(Math.hypot(seen.x - centre.x, seen.z - centre.z) - arc);
      assert.ok(off < 0.0005, `frame ${i}: ${(off * 1000).toFixed(2)} mm off the arc`);
    }
  });

test('the drawn pose never runs more than one simulation step ahead', () => {
  SIM.acc = 0.4;
  assert.equal(frameLead(), DT);
  SIM.acc = 0;
  assert.deepEqual(leadPose({ x: 3, z: 4, h: 1, v: 20 }, frameLead()), { x: 3, z: 4, h: 1 });
});

test('only traffic lights near the driver are drawn, each junction keeps its own lamps, and all come back on return', () => {
  const kinds = ['box', 'bracket', 'round', 'left', 'right'];
  const junction = (x, heads) => ({
    n: { x, z: 0 },
    prev: { A: 'r' },
    first: null,
    parts: {
      box: Array.from({ length: heads }, () => new THREE.Matrix4().makeTranslation(x, 3, 0)),
      bracket: [],
      round: Array.from({ length: heads * 3 }, (_, i) => new THREE.Matrix4().makeTranslation(x, i, 0)),
      left: [],
      right: [],
    },
  });
  const sigs = [junction(0, 2), junction(200, 1), junction(3000, 4)];
  const mesh = (n) => new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), n);
  const meshes = Object.fromEntries(kinds.map((k) => [k, null]));
  meshes.box = mesh(7);
  meshes.round = mesh(21);
  packSignals(sigs, meshes, { x: 0, z: 0 }, 300);
  assert.equal(meshes.box.count, 3);
  assert.equal(meshes.round.count, 9);
  assert.equal(sigs[2].first, null);
  assert.equal(sigs[1].first.round, 6);
  assert.equal(sigs[0].prev.A, '');
  const drawn = new THREE.Matrix4();
  meshes.round.getMatrixAt(sigs[1].first.round, drawn);
  assert.equal(drawn.elements[12], 200);
  packSignals(sigs, meshes, { x: 3000, z: 0 }, 300);
  assert.equal(meshes.round.count, 12);
  assert.equal(sigs[0].first, null);
  assert.equal(sigs[2].first.round, 0);
  packSignals(sigs, meshes, null, 300);
  assert.equal(meshes.round.count, 21);
});

test('the birds fly forwards on their circle, stay above the roofs and never bunch up', async () => {
  const { birdAt } = await import('../../js/render/birds.js');
  for (let i = 0; i < 14; i++)
    for (let t = 0; t < 60; t += 1.7) {
      const a = birdAt(i, t);
      const b = birdAt(i, t + 0.1);
      const along = (b.x - a.x) * Math.cos(a.heading) + (b.z - a.z) * Math.sin(a.heading);
      assert.ok(along > 0.3 && along < 2, `bird ${i} moves ${along.toFixed(2)} m in 0.1 s`);
      assert.ok(a.y > 20 && a.y < 40);
      const next = birdAt(i + 1, t);
      assert.ok(Math.hypot(a.x - next.x, a.y - next.y, a.z - next.z) > 1);
    }
});

for (const detailed of [true, false])
  test(`at 50 km/h beams and glows move with the ${detailed ? 'detailed' : 'simple'} car between steps`, (t) => {
    const prior = { ...VR };
    const saved = { veh: TR.veh, time: TR.time, acc: SIM.acc, x: P.x, z: P.z };
    t.after(() => {
      TR.veh = saved.veh;
      TR.time = saved.time;
      SIM.acc = saved.acc;
      P.x = saved.x;
      P.z = saved.z;
      for (const k of Object.keys(VR)) if (!(k in prior)) delete VR[k];
      Object.assign(VR, prior);
    });
    const car = { type: 'car', x: 0, z: 0, h: 0, v: 50 / 3.6, len: 4.3, wid: 1.8 };
    TR.veh = [car];
    P.x = 10;
    P.z = 0;
    vehInit(new THREE.Scene());
    if (detailed) {
      car._k = 'hatch';
      VR.body.userData.cap = VR.max;
      Object.assign(VR, {
        tr: true,
        meta: { hatch: {} },
        parts: { hatch: [{ m: VR.body }] },
        list: [VR.body],
        flash: { geometry: new THREE.BufferGeometry() },
      });
    }
    vehSync(0);
    TR.time = DT;
    SIM.acc = DT * 0.8;
    car.x += car.v * DT;
    car.h = 0.04;
    vehSync(TR.time, P, null, null, frameLead());
    const body = new THREE.Matrix4();
    VR.body.getMatrixAt(0, body);
    const position = new THREE.Vector3().setFromMatrixPosition(body);
    const front = new THREE.Vector3(1, 0, 0).transformDirection(body);
    assert.ok(Math.abs(position.x - car.x - car.v * SIM.acc * Math.cos(car.h)) < 1e-6);
    assert.ok(Math.abs(Math.atan2(front.z, front.x) - 0.032) < 1e-6);
    const attribute = (size) => new THREE.Float32BufferAttribute(new Float32Array(2 * size), size);
    const glow = { pos: attribute(3), col: attribute(3), size: attribute(1) };
    const beams = [new THREE.Vector4()];
    const axes = [new THREE.Vector3()];
    for (const sign of [1, -1]) {
      const cam = { x: 10 * sign, z: 0 };
      const { ns, gi } = trafficLights(cam, true, glow, beams, axes, 0);
      assert.equal(gi, 2);
      const middle = new THREE.Vector3().fromBufferAttribute(glow.pos, 0);
      middle.lerp(new THREE.Vector3().fromBufferAttribute(glow.pos, 1), 0.5);
      const expected = position.clone().addScaledVector(front, sign * (car.len / 2 + 0.06));
      assert.ok(Math.hypot(middle.x - expected.x, middle.z - expected.z) < 1e-6);
      if (sign > 0) {
        assert.equal(ns, 1);
        assert.ok(Math.hypot(beams[0].x - middle.x, beams[0].z - middle.z) < 1e-6);
        assert.ok(Math.hypot(axes[0].x - front.x, axes[0].y - front.z) < 1e-6);
      }
    }
  });

test('a turning car takes the short arc across the angle boundary and stops turning without overshoot', () => {
  const car = { x: 0, z: 0, h: Math.PI - 0.02, v: 12, type: 'car' };
  const start = trafficPose(car, 0, DT / 2).h;
  car.h = -Math.PI + 0.02;
  car.x -= car.v * DT;
  const raw = { ...car };
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const shown = trafficPose(car, DT, DT * fraction);
    assert.ok(Math.abs(wrapPi(shown.h - start) - 0.04 * fraction) < 1e-8);
  }
  assert.deepEqual(car, raw);
  car.x -= car.v * DT;
  assert.equal(trafficPose(car, 2 * DT, DT / 2).h, car.h);
});

test('new, reversing, stopped and relocated cars never borrow motion from an old turn', () => {
  const car = { id: 1, type: 'car', x: 5, z: 1, h: 0.6, v: 4 };
  assert.equal(trafficPose(car, 0, DT / 2).h, car.h);
  Object.assign(car, { sv: -4, h: 0, x: 4.94 });
  const back = trafficPose(car, DT, DT / 2);
  assert.equal(back.x, car.x - 2 * DT);
  assert.equal(back.h, car.h);
  Object.assign(car, { sv: 0, h: -0.1 });
  const stopped = trafficPose(car, DT * 2, DT / 2);
  assert.equal(stopped.h, car.h);
  assert.equal(stopped.x, car.x);
  Object.assign(car, { sv: 4, h: 0 });
  trafficPose(car, DT * 3, 0);
  Object.assign(car, { x: 300, h: 0.1 });
  assert.equal(trafficPose(car, DT * 4, DT / 2).h, car.h);
  const other = { ...car, h: 0.2 };
  assert.equal(trafficPose(other, DT * 5, DT / 2).h, other.h);
});

test('the drawn shoulder check eases between steps without changing the direction judged by the examiner', () => {
  const driver = { x: 1, z: 2, lookYaw: -1, lookPitch: 0.1 };
  shownDriver(driver, 0, 0);
  driver.lookYaw = -1.2;
  driver.lookPitch = 0.2;
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const { lookYaw, lookPitch } = shownDriver(driver, DT, DT * fraction);
    assert.ok(Math.abs(lookYaw + 1 + 0.2 * fraction) < 1e-8);
    assert.ok(Math.abs(lookPitch - 0.1 - 0.1 * fraction) < 1e-8);
  }
  assert.equal(driver.lookYaw, -1.2);
  assert.equal(driver.lookPitch, 0.2);
  driver.lookYaw = -1.1;
  assert.equal(shownDriver(driver, 2 * DT, DT / 2).lookYaw, -1.15);
  driver.x = 50;
  driver.lookYaw = 0;
  assert.equal(shownDriver(driver, 3 * DT, DT / 2).lookYaw, 0);
});

for (const fps of [15, 40, 50, 59, 144])
  test(`at ${fps} fps the traffic heading and view move evenly through a steady turn`, () => {
    const car = { type: 'car', x: 0, z: 0, v: 10, h: 0 };
    const driver = { x: 0, z: 0, lookYaw: 0, lookPitch: 0 };
    let clock = 0;
    let left = 0;
    for (let frame = 0; frame < 2 * fps; frame++) {
      while (left >= DT) {
        clock += DT;
        left -= DT;
        car.x += Math.cos(car.h) * car.v * DT;
        car.z += Math.sin(car.h) * car.v * DT;
        car.h += DT;
        driver.lookYaw -= DT;
        driver.lookPitch += 0.1 * DT;
      }
      const turn = Math.max(0, frame / fps - DT);
      assert.ok(Math.abs(trafficPose(car, clock, left).h - turn) < 1e-8);
      const { lookYaw, lookPitch } = shownDriver(driver, clock, left);
      assert.ok(Math.abs(lookYaw + turn) < 1e-8);
      assert.ok(Math.abs(lookPitch - 0.1 * turn) < 1e-8);
      left += 1 / fps;
    }
  });

test('stops, jumps and long gaps break a turn even when the last picture was several steps ago', () => {
  const car = { type: 'car', x: 0, z: 0, h: 0, v: 10 };
  const driver = { x: 0, z: 0, lookYaw: 0, lookPitch: 0 };
  trafficPose(car, 0, 0);
  shownDriver(driver, 0, 0);
  car.v = 0;
  trafficPose(car, DT, 0);
  Object.assign(car, { v: 10, h: 0.1 });
  assert.equal(trafficPose(car, 2 * DT, DT / 2).h, car.h);
  car.x = driver.x = 40;
  car.h = driver.lookYaw = 0.2;
  assert.equal(trafficPose(car, 4 * DT, DT / 2).h, car.h);
  assert.equal(shownDriver(driver, 4 * DT, DT / 2).lookYaw, driver.lookYaw);
  car.h = driver.lookYaw = 0.3;
  assert.equal(trafficPose(car, 9 * DT, DT / 2).h, car.h);
  assert.equal(shownDriver(driver, 9 * DT, DT / 2).lookYaw, driver.lookYaw);
});

function picturesOf(fps, seconds, step, look) {
  const clock = pictureClock();
  const pictures = [];
  let shown = 0;
  SIM.acc = 0.3 * DT;
  for (let i = 0; i < fps * seconds; i++) {
    const played = clock(1 / fps + (i % 3 ? 0.0002 : -0.0004));
    runSteps(played, 4, () => {
      step();
      return true;
    });
    shown += played;
    pictures.push({ at: shown, ...look() });
  }
  SIM.acc = 0;
  return pictures.slice(10);
}
function assertEven(pictures, key, rate) {
  for (let i = 1; i < pictures.length; i++) {
    const [a, b] = [pictures[i - 1], pictures[i]];
    const now = (b[key] - a[key]) / (b.at - a.at);
    assert.ok(Math.abs(now / rate - 1) < 1e-3, `picture ${i}: ${key} changes with ${now} instead of ${rate}`);
  }
}
function keepWorld(t) {
  const saved = { p: { ...P }, time: TR.time, ex: EX.t, state: SIM.state, mode: SIM.mode, help: SIM.help };
  t.after(() => {
    Object.assign(P, saved.p);
    TR.time = saved.time;
    EX.t = saved.ex;
    Object.assign(SIM, { state: saved.state, mode: saved.mode, help: saved.help });
  });
}

for (const fps of [59.94, 60, 72, 75, 120, 144])
  test(`at ${fps} Hz a person walks the same way in every picture, and the legs keep their pace`, () => {
    const person = { type: 'ped', x: 0, z: 0, h: 0, v: 1.4, distance: 0 };
    let clock = 0;
    const step = () => {
      clock += DT;
      person.x += 1.4 * DT;
      person.distance += 1.4 * DT;
      person.h += 0.3 * DT;
    };
    const pictures = picturesOf(fps, 3, step, () => ({ ...trafficPose(person, clock, frameLead()) }));
    assertEven(pictures, 'x', 1.4);
    assertEven(pictures, 'distance', 1.4);
    assertEven(pictures, 'h', 0.3);
  });

for (const fps of [59.94, 60, 72, 75, 120, 144])
  test(`at ${fps} Hz the steering wheel turns by the same angle in every picture`, () => {
    const driver = { x: 0, z: 0, v: 8, wheel: 0, steeringCurvature: 0, lookYaw: 0, lookPitch: 0 };
    let clock = 0;
    const step = () => {
      clock += DT;
      driver.x += 8 * DT;
      driver.wheel += 1.5 * DT;
      driver.steeringCurvature += 0.02 * DT;
    };
    const pictures = picturesOf(fps, 3, step, () => ({ ...shownDriver(driver, clock, frameLead()) }));
    assertEven(pictures, 'wheel', 1.5);
    assertEven(pictures, 'steeringCurvature', 0.02);
  });

for (const fps of [59.94, 60, 72, 75, 120, 144])
  for (const [gear, sv, make] of [
    ['D', 14, makeLaneGuide],
    ['R', -1.5, makeReverseGuide],
  ])
    test(`at ${fps} Hz the lines of the tyres stay at the car in gear ${gear}`, (t) => {
      keepWorld(t);
      Object.assign(P, { x: 0, z: 0, h: 0, gear, sv, v: Math.abs(sv), yawRate: 0, steeringCurvature: 0, wheel: 0 });
      Object.assign(P, { e: null, jx: null, wreck: null });
      Object.assign(SIM, { state: 'drive', mode: 'practice', help: true });
      const scene = new THREE.Scene();
      const guide = make(scene);
      const step = () => {
        P.x += sv * DT;
        TR.time += DT;
        EX.t += DT;
      };
      const pictures = picturesOf(fps, 3, step, () => {
        guide(true);
        assert.equal(scene.children[0].visible, true);
        const line = scene.children[0].geometry.attributes.position.array[0];
        return { line, gap: line - leadPose(P, frameLead()).x };
      });
      for (const { gap } of pictures) assert.ok(Math.abs(gap - pictures[0].gap) < 1e-4, `gap ${gap}`);
    });

for (const fps of [60, 144])
  test(`at ${fps} Hz the people who leave a bus walk evenly`, () => {
    const bus = { st: 'stop', haz: true, hazT: 2, x: 0, z: 0, h: 0 };
    const step = () => (bus.hazT += DT);
    const pictures = picturesOf(fps, 1, step, () => {
      const people = [];
      busPassengers(bus, (v) => people.push(v), frameLead());
      return { x: people[0].x };
    });
    assertEven(pictures, 'x', 1.12);
  });

test('a person who jumps to another place or stops is drawn exactly there', () => {
  const person = { type: 'ped', x: 0, z: 0, h: 0, v: 1.4 };
  trafficPose(person, 0, 0);
  person.x = 1.4 * DT;
  assert.ok(Math.abs(trafficPose(person, DT, DT / 2).x - 0.7 * DT) < 1e-9);
  assert.equal(trafficPose(person, 2 * DT, 0).x, person.x);
  person.x = 6;
  assert.equal(trafficPose(person, 3 * DT, 0).x, 6);
  person.x = 6.02;
  assert.equal(trafficPose(person, 20 * DT, 0).x, 6.02);
});
