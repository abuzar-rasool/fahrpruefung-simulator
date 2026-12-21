import test from 'node:test';
import assert from 'node:assert/strict';
import { Poly, wrapPi } from '../../js/core/util.js';
import { footpaths, pavementWalkers, walk } from '../../js/render/walkers.js';
import { articulate, peopleMeshes } from '../../js/render/people.js';
const e = {
  poly: new Poly([
    { x: 0, z: 0 },
    { x: 120, z: 0 },
  ]),
  hw: 3,
  sw: 2,
  len: 120,
  trimA: 8,
  trimB: 10,
};
test('walkers keep clear of the junction, carriageway and parked cars', () => {
  const cars = [{ x: 50, z: -4, len: 5 }];
  const paths = footpaths(e, cars, 45);
  assert.deepEqual(paths, footpaths(e, cars, 45));
  assert.ok(paths.length >= 4);
  assert.equal(footpaths({ ...e, sw: 0 }, [], 45).length, 0);
  let stopped = false;
  for (const path of paths) {
    let prev = walk(path, 0).h;
    for (let i = 1; i < 2000; i++) {
      const v = walk(path, i / 20);
      assert.ok(v.x >= 12 && v.x <= 106);
      assert.ok(Math.abs(v.z) > 3 && Math.abs(v.z) < 5);
      assert.ok(v.z > 0 || Math.abs(v.x - 50) >= 3.49);
      assert.ok(Math.abs(wrapPi(v.h - prev)) < 0.24);
      prev = v.h;
      stopped ||= v.v === 0;
    }
  }
  assert.ok(stopped);
});

test('walking animation plants one foot and uses valid shared meshes', () => {
  const parts = new Set();
  peopleMeshes((name, geo) => {
    parts.add(name);
    assert.ok(geo.attributes.position.array.every(Number.isFinite));
    assert.ok(geo.index.array.every((i) => i < geo.attributes.position.count));
    geo.dispose();
  });
  const v = { id: 3, v: 1.28, _pk: 'pedC', color: 0xffffff, _tc: 0x111111 };
  for (let i = 0; i < 60; i++) {
    const feet = [];
    articulate(
      v,
      (name, person, x, y, z, w, h, b) => {
        assert.ok(parts.has(name));
        assert.ok([x, y, z, w, h, b].every(Number.isFinite));
        if (name === 'sneaker') feet.push(y - 0.084 * h);
      },
      i / 60,
    );
    assert.equal(feet.length, 2);
    assert.ok(Math.abs(Math.min(...feet)) < 1e-6);
  }
});

test('heel strike, fixed stance, toe lift and swing form a continuous walk cycle', async () => {
  const { footfall } = await import('../../js/render/gait.js');
  const stride = 1.21;
  const first = footfall(0, stride);
  assert.ok(first[2] < 0);
  assert.ok(footfall(0.55, stride)[2] > 0);
  for (let i = 1; i <= 100; i++) {
    const [z, y, pitch] = footfall(i / 100, stride);
    const prev = footfall((i - 1) / 100, stride);
    assert.ok(y >= 0 && y < 0.12);
    assert.ok(Math.abs(z - prev[0]) < 0.04);
    assert.ok(Math.abs(pitch - prev[2]) < 0.1);
    if (i > 11 && i < 39) {
      assert.ok(Math.abs(z + (i / 100) * stride - first[0]) < 1e-8);
      assert.equal(y, 0);
    }
  }
  footfall(1, stride).forEach((value, k) => assert.ok(Math.abs(value - first[k]) < 1e-8));
});

test('city residents have distinct measured walks, idle clips and grounded footwear', async () => {
  const { readFile } = await import('node:fs/promises');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
  const { AnimationMixer, Vector3 } = await import('three');
  const { residents } = await import('../../js/render/crowd.js');
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const lengths = new Set();
  for (const id of residents) {
    const file = await readFile(new URL(`../../assets/people/rocketbox/${id}.glb`, import.meta.url));
    const end = 20 + file.readUInt32LE(12);
    const doc = JSON.parse(file.toString('utf8', 20, end));
    doc.materials = doc.materials.map(() => ({}));
    file.fill(32, 20, end);
    file.write(JSON.stringify(doc), 20);
    const { scene, animations } = await loader.parseAsync(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
      '',
    );
    assert.ok(scene.getObjectByName('Bip01_Head'));
    assert.ok(scene.userData.stride > 1 && scene.userData.stride < 2);
    lengths.add(scene.userData.stride);
    const mixer = new AnimationMixer(scene);
    const vertex = new Vector3();
    const feet = [];
    scene.updateMatrixWorld(true);
    scene.traverse((m) => {
      if (!m.isSkinnedMesh) return;
      for (let i = 0; i < m.geometry.attributes.position.count; i++) {
        if (m.localToWorld(m.getVertexPosition(i, vertex)).y < 0.22) feet.push([m, i]);
      }
    });
    for (const name of ['Walk', 'Stand']) {
      const clip = animations.find((a) => a.name === name);
      const action = mixer.clipAction(clip).play();
      for (let step = 0; step < 12; step++) {
        mixer.setTime((step * clip.duration) / 12);
        scene.updateMatrixWorld(true);
        let y = Infinity;
        for (const [m, i] of feet) y = Math.min(y, m.localToWorld(m.getVertexPosition(i, vertex)).y);
        assert.ok(Math.abs(y) < 0.02, `${id} ${name} floor offset ${y}`);
      }
      action.stop();
    }
  }
  assert.equal(lengths.size, residents.length);
});

test('dense streets keep the same walkers after the surrounding streets refresh', () => {
  const edgeList = Array.from({ length: 10 }, (_, i) => {
    const z = i * 8 - 40;
    return {
      ...e,
      poly: new Poly([
        { x: 0, z },
        { x: 120, z },
      ]),
      bb: [0, 120, z, z],
    };
  });
  const parked = new Map();
  const residentsAt = (x) => {
    const residents = [];
    pavementWalkers({ edgeList }, parked, { x, z: 0 }, 4, (p) => residents.push([p.id, p.x, p.z, p.color]));
    return residents;
  };
  const initial = residentsAt(46);
  assert.ok(initial.length > 32);
  assert.deepEqual(residentsAt(68), initial);
});

test('pedestrian style distribution reflects broad everyday city clothing', async () => {
  const { costumes, pickPedestrianStyle } = await import('../../js/render/crowd.js');
  const counts = {};
  const total = 1000;
  for (let id = 1; id <= total; id++) {
    const name = costumes[pickPedestrianStyle(id)];
    counts[name] = (counts[name] || 0) + 1;
  }
  const everyday =
    (counts.leon || 0) + (counts.sara || 0) + (counts.paul || 0) + (counts.nina || 0) + (counts.sam || 0);
  assert.ok(everyday / total >= 0.9, `expected >= 90% everyday styles, got ${(everyday / total).toFixed(2)}`);
  assert.ok(
    (counts.jonas || 0) / total <= 0.02,
    `expected <= 2% jonas, got ${((counts.jonas || 0) / total).toFixed(3)}`,
  );
});
