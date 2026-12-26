import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { bindFleetBody, decodeFleet, fleetLevel, fleetParts, tailCentre } from '../../js/render/fleet.js';
import { VR, vehSync } from '../../js/render/world.js';
import { TRAFFIC_META } from '../../js/data/traffic_meta.js';
import { TR } from '../../js/sim/traffic.js';
import { selectSpecimens } from '../../js/render/trees.js';
import { tilePriority } from '../../js/render/stream.js';

function loadPack() {
  const data = gunzipSync(readFileSync(new URL('../../assets/street/fleet.bin', import.meta.url)));
  return decodeFleet(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
}

test('all seven cars keep the same body length, wheel anchors and light channels at every distance', () => {
  const fleet = loadPack();
  assert.equal(Object.keys(fleet).length, 7);
  for (const [key, model] of Object.entries(fleet)) {
    assert.equal(model.axles.length, 4);
    assert.equal(model.levels.length, 3);
    let count = Infinity;
    for (const level of model.levels) {
      assert.deepEqual(level.map(([part]) => part).sort(), ['glass', 'head', 'paint', 'tail', 'trim', 'wheel']);
      let n = 0;
      let x0 = 0;
      let x1 = 0;
      for (const [part, g] of level) {
        const arr = g.attributes.position;
        n += g.index.count;
        assert.ok(g.index.array.every((i) => i < arr.count));
        assert.ok(g.attributes.color.array.every(Number.isFinite));
        if (part === 'wheel') continue;
        for (const i of g.index.array) {
          x0 = Math.min(x0, arr.getX(i));
          x1 = Math.max(x1, arr.getX(i));
        }
      }
      assert.ok(n < count);
      count = n;
      assert.ok(Math.abs(x1 - x0 - 4.3) < 0.16, key + ' ' + (x1 - x0));
    }
  }
});

test('distant fleet wheels retain all four tyre contact points and original lamps at lower cost', () => {
  const indices = (parts) => parts.reduce((n, [p, g]) => n + g.index.count * (p === 'wheel' ? 4 : 1), 0);
  for (const { levels, axles } of Object.values(loadPack())) {
    assert.equal(fleetParts(levels, axles, 0), levels[0]);
    for (const i of [1, 2]) {
      const parts = fleetParts(levels, axles, i);
      assert.ok(indices(parts) < indices(levels[i]) * 0.85);
      const original = Object.fromEntries(levels[i]);
      const out = Object.fromEntries(parts);
      for (const p of ['paint', 'head', 'tail', 'glass']) assert.equal(out[p], original[p]);
      if (i === 1) {
        out.wheel.computeBoundingBox();
        assert.ok(Math.abs(out.wheel.boundingBox.min.y + axles[0][1]) < 0.001);
        continue;
      }
      assert.ok(!out.wheel);
      const pos = out.trim.attributes.position;
      assert.ok(out.trim.index.array.every((k) => k < pos.count));
      for (const [x, , z] of axles) {
        let contact = false;
        for (let v = original.trim.attributes.position.count; v < pos.count; v++)
          if (Math.abs(pos.getX(v) - x) < 0.001 && Math.abs(pos.getY(v)) < 0.005 && Math.abs(pos.getZ(v) - z) < 0.14)
            contact = true;
        assert.ok(contact);
      }
    }
  }
});

test('vehicle transforms are shared while brake and indicator channels recover after an unlit frame', (t) => {
  const prior = { ...VR };
  const parked = TR.parked;
  t.after(() => {
    TR.parked = parked;
    for (const k of Object.keys(VR)) if (!(k in prior)) delete VR[k];
    Object.assign(VR, prior);
  });
  const { levels, axles, lamps } = loadPack().hatch;
  const mat = new THREE.MeshBasicMaterial();
  const mesh = (g, cap) => {
    const m = new THREE.InstancedMesh(g, mat, cap);
    m.userData = { n: 0, cap };
    m.setColorAt(0, new THREE.Color());
    return m;
  };
  const rig = bindFleetBody(Object.fromEntries(fleetParts(levels, axles, 2).map(([p, g]) => [p, mesh(g, 2)])));
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'color'])
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(72), 3));
  Object.assign(VR, {
    tr: true,
    d: new THREE.Object3D(),
    col: new THREE.Color(),
    list: Object.values(rig),
    parts: {},
    lamp: mesh(new THREE.BoxGeometry(), 32),
    fleet: { hatch: { bodies: [null, null, rig], axles, lamps } },
    flash: { geometry },
  });
  TR.parked = [100, 120].map((x) => ({
    x,
    z: 0,
    id: x,
    v: 0,
    parked: true,
    h: 0,
    sty: 0,
    type: 'car',
    len: 4.3,
    color: 0x00aa11,
  }));
  const eye = { x: 0, z: 0 };
  vehSync(1, eye);
  assert.equal(VR.lamp.count, 0);
  Object.assign(TR.parked[0], { ind: 1, brake: true });
  vehSync(2, eye);
  assert.equal(VR.lamp.count, 6);
  assert.equal(VR.lamp.instanceMatrix.updateRanges[0].count, 96);
  assert.ok(rig.tail.instanceColor.getX(0) > rig.tail.instanceColor.getX(1));
  for (const part of VR.list) {
    assert.equal(part.count, 2);
    assert.equal(part.instanceMatrix, rig.paint.instanceMatrix);
    assert.equal(part.boundingSphere, rig.paint.boundingSphere);
    assert.ok(part.boundingSphere.containsPoint(new THREE.Vector3(120, 0, 0)));
  }
});
test('the lights of a bus shine far, both sides at a stop with hazard lights and only the left when it leaves', (t) => {
  const prior = { ...VR };
  const parked = TR.parked;
  t.after(() => {
    TR.parked = parked;
    for (const k of Object.keys(VR)) if (!(k in prior)) delete VR[k];
    Object.assign(VR, prior);
  });
  const lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 32);
  lamp.userData = { n: 0, cap: 32 };
  lamp.setColorAt(0, new THREE.Color());
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'color'])
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(72), 3));
  const flash = { geometry };
  const d = new THREE.Object3D();
  Object.assign(VR, { tr: true, d, col: new THREE.Color(), list: [], parts: {}, lamp, meta: TRAFFIC_META, flash });
  const shining = (lights) => {
    TR.parked = [{ type: 'bus', x: 60, z: 0, h: 0, v: 0, len: 11.5, wid: 2.5, parked: true, ...lights }];
    vehSync(1, { x: 0, z: 0 });
    const at = geometry.attributes.position;
    return Array.from({ length: flash.visible ? geometry.drawRange.count : 0 }, (_, i) => [at.getX(i), at.getZ(i)]);
  };
  const ends = (points) => [points.some(([x]) => x < 55), points.some(([x]) => x > 65)];
  assert.deepEqual(shining({ ind: 0, haz: false }), []);
  const hazards = shining({ ind: 0, haz: true });
  assert.deepEqual(ends(hazards), [true, true]);
  assert.equal(hazards.filter(([, z]) => z < 0).length, hazards.length / 2);
  const leaving = shining({ ind: -1, haz: false });
  assert.deepEqual(ends(leaving), [true, true]);
  assert.ok(leaving.every(([, z]) => z < 0));
});
test('distance hysteresis and tree selection stay stable across tile reloads', () => {
  assert.equal(fleetLevel(0, 29 ** 2), 0);
  assert.equal(fleetLevel(1, 29 ** 2), 1);
  assert.equal(fleetLevel(2, 89 ** 2), 2);
  assert.equal(fleetLevel(1, 89 ** 2), 1);
  const items = [
    { x: 1, z: 0, v: 1 },
    { x: 30, z: 21, v: 2 },
    { x: 60, z: 12, v: 1 },
  ];
  selectSpecimens(items);
  const ids = items.filter((t) => t.specimen);
  selectSpecimens([...items].reverse());
  assert.deepEqual(
    items.filter((t) => t.specimen),
    ids,
  );
  assert.equal(ids.length, 2);
  assert.ok(tilePriority(375, 240, true) < tilePriority(325, 390, true));
  assert.ok(tilePriority(40, 100, true) < tilePriority(100, 0, false));
});

test('the night glow of every car sits inside its main rear lamps, above the reflectors in the bumper', () => {
  for (const [key, { levels }] of Object.entries(loadPack())) {
    const tail = levels[0].find(([part]) => part === 'tail')[1];
    const { x, y, z } = tailCentre(tail);
    assert.ok(x < -1.9 && x > -2.2, key);
    assert.ok(y > 0.7 && y < 1.1, key + ' ' + y);
    assert.ok(z > 0.5 && z < 0.85, key + ' ' + z);
  }
});
