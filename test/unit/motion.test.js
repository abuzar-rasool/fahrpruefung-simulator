import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DT, SIM } from '../../js/core/state.js';
import { CAR } from '../../js/sim/player.js';
import { frameLead, leadPose } from '../../js/render/motion.js';
import { packSignals } from '../../js/render/world.js';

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
