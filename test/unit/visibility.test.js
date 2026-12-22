import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Box3,
  BoxGeometry,
  Frustum,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Color,
  Matrix4,
  PerspectiveCamera,
  Vector3,
} from 'three';
import {
  adapterName,
  detectGraphicsTier,
  fixedFrustum,
  frameBudget,
  instanceSource,
  qualityPressure,
  showProps,
  staticInstanceCells,
  trafficVisibility,
  warmStandIns,
} from '../../js/render/visibility.js';
import { mirrorBatches } from '../../js/render/mirror-batches.js';
import { bindFleetBody } from '../../js/render/fleet.js';

function view(yaw = 0) {
  const cam = new PerspectiveCamera(60, 1, 0.1, 1000);
  cam.rotation.y = yaw;
  cam.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
  );
}

function instances() {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 3);
  for (const [i, z] of [120, -120, -900].entries()) {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(0, 0, z));
    mesh.setColorAt(i, new Color(i / 4, 1, 1));
  }
  return mesh;
}

test('sign cells preserve colours, shadows and rear views without reuploading unchanged cells', () => {
  const mesh = instances();
  const select = staticInstanceCells(mesh, 400);
  const eye = new Vector3();
  const front = view();
  const rear = view(Math.PI);
  select(eye, [front]);
  assert.equal(mesh.count, 1);
  assert.equal(mesh.instanceMatrix.array[14], -120);
  assert.equal(mesh.instanceColor.array[0], 0.25);
  const version = mesh.instanceMatrix.version;
  select(eye, [front]);
  assert.equal(mesh.instanceMatrix.version, version);
  select(eye, [front, rear]);
  assert.equal(mesh.count, 2);
  assert.equal(mesh.instanceMatrix.array[14], 120);
  assert.equal(mesh.instanceColor.array[0], 0);
  select(eye, []);
  assert.equal(mesh.visible, false);
  mesh.castShadow = true;
  select(eye, []);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.count, 2);
  select(eye.set(0, 0, -800), [front]);
  assert.equal(mesh.count, 1);
  assert.equal(mesh.instanceMatrix.array[14], -900);
});

test('world tile bounds exclude blocks behind the current camera', () => {
  const mesh = instances();
  fixedFrustum(mesh, new Box3(new Vector3(-200, 0, 10), new Vector3(200, 20, 20)));
  assert.equal(mesh.intersectsFrustum(view()), false);
  assert.equal(mesh.intersectsFrustum(view(Math.PI)), true);
});

test('mirror filtering restores shared car transforms, lights and hidden trees even on a failed draw', () => {
  const draw = mirrorBatches();
  const cam = new PerspectiveCamera(60, 1, 0.1, 300);
  const { paint, trim, tail } = bindFleetBody({ trim: instances(), paint: instances(), tail: instances() });
  const tree = instances();
  tree.count = 1;
  const trees = { vars: [], detail: { meshes: [tree] } };
  const list = [trim, paint, tail];
  const original = paint.instanceMatrix.array.slice();
  const colours = tail.instanceColor.array.slice();
  assert.throws(
    () =>
      draw(cam, list, trees, () => {
        assert.equal(tree.visible, false);
        for (const m of list) {
          assert.equal(m.count, 1);
          assert.equal(m.instanceMatrix.array[14], -120);
          assert.equal(m.instanceColor.array[0], 0.25);
        }
        throw new Error('incomplete render');
      }),
    /incomplete render/,
  );
  assert.equal(tree.visible, true);
  assert.equal(tree.count, 1);
  for (const m of list) {
    assert.equal(m.count, 3);
    assert.deepEqual(m.instanceMatrix.array, original);
    assert.deepEqual(m.instanceColor.array, colours);
  }
  cam.rotation.y = Math.PI;
  draw(cam, list, trees, () => {
    assert.equal(tree.visible, true);
    assert.equal(trim.count, 1);
    assert.equal(trim.instanceMatrix.array[14], 120);
  });
});

test('city prop batches recover original transforms and colours after looking back', () => {
  const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 4);
  mesh.name = 'prop_planter';
  for (const [i, z] of [-25, 30, -190, 15].entries()) {
    mesh.setMatrixAt(i, new Matrix4().makeTranslation(0, 0, z));
    mesh.setColorAt(i, new Color(i / 4, 0.5, 0.5));
  }
  const props = { batches: [instanceSource(mesh)] };
  const cam = new PerspectiveCamera(60, 1, 0.1, 500);
  showProps(props, cam, cam.position);
  assert.equal(mesh.count, 1);
  assert.equal(mesh.instanceMatrix.array[14], -25);
  const version = mesh.instanceMatrix.version;
  showProps(props, cam, cam.position);
  assert.equal(mesh.instanceMatrix.version, version);
  cam.rotation.y = Math.PI;
  showProps(props, cam, cam.position);
  assert.equal(mesh.count, 2);
  assert.equal(mesh.instanceMatrix.array[14], 30);
  assert.equal(mesh.instanceColor.array[3], 0.75);
  cam.rotation.y = 0;
  mesh.castShadow = true;
  showProps(props, cam, cam.position);
  assert.equal(mesh.count, 3);
  assert.equal(mesh.instanceColor.array[0], 0);
});
test('resolution changes only under sustained frame pressure and recovers gradually', () => {
  const update = frameBudget();
  let ratio = 2;
  let t = 10;
  const run = (n, dt) => {
    for (let i = 0; i < n; i++) ratio = update((t += dt), ratio, 2);
  };
  run(150, 16);
  run(1, 6000);
  assert.equal(ratio, 2);
  run(110, 25);
  assert.equal(ratio, 1.8);
  run(660, 16);
  assert.ok(ratio > 1.8 && ratio <= 2);
});

test('a lower resolution that does not make frames faster is taken back, so a busy scene never stays blurred', () => {
  const update = frameBudget();
  let ratio = 1.5;
  let t = 10;
  let lowered = 0;
  let sharp = 0;
  const frames = 2400;
  for (let i = 0; i < frames; i++) {
    const next = update((t += 28), ratio, 1.5, 0.75);
    if (ratio === 1.5 && next < ratio) lowered++;
    ratio = next;
    if (ratio === 1.5) sharp++;
  }
  assert.ok(lowered >= 1 && lowered <= 3, 'it tries again only now and then, tried ' + lowered);
  assert.ok(sharp / frames > 0.85);
});

test('on a 60 Hz screen the resolution goes on down until the picture is smooth, even if the first step changes nothing', () => {
  const update = frameBudget();
  let ratio = 1;
  let t = 10;
  let smooth = 0;
  for (let i = 0; i < 1800; i++) {
    const work = 5 + 20 * ratio * ratio;
    const shown = work <= 16.6 ? 16.7 : 33.3;
    if (shown < 17) smooth++;
    ratio = update((t += shown), ratio, 1, 0.65);
  }
  assert.ok(ratio <= 0.75, `resolution ${ratio}`);
  assert.ok(smooth > 1300, `${smooth} of 1800 frames at 60 fps`);
});

test('a computer at its limit settles on one resolution instead of changing it again and again', () => {
  const update = frameBudget();
  let ratio = 1;
  let t = 10;
  const changes = [];
  while (t < 300000) {
    const next = update((t += ratio <= 0.81 ? 16.7 : 33.3), ratio, 1, 0.65);
    if (next !== ratio) changes.push(t);
    ratio = next;
  }
  assert.ok(changes.length <= 24, `${changes.length} changes in 5 minutes`);
  assert.ok(changes.filter((at) => at > 150000).length <= 8);
});

test('warming up draws an invisible stand-in for each kind of mesh and never touches the real ones', () => {
  const scene = new Group();
  const material = new MeshBasicMaterial();
  const box = new BoxGeometry();
  const batch = new InstancedMesh(box, material, 4);
  batch.count = 0;
  batch.visible = false;
  const hidden = new Mesh(box, material);
  hidden.visible = false;
  hidden.castShadow = true;
  scene.add(batch, hidden, new Mesh(box, material));
  const before = scene.children.map(({ visible, count, frustumCulled }) => ({ visible, count, frustumCulled }));
  const clear = warmStandIns(scene);
  const [many, one, ...more] = scene.children.slice(3);
  assert.equal(more.length, 0);
  assert.deepEqual([many.name, one.name], ['warm', 'warm']);
  assert.equal(many.instanceMatrix.count, 4);
  assert.deepEqual([many.visible, many.count, many.frustumCulled], [true, 1, false]);
  assert.ok(new Vector3(5, 5, 5).applyMatrix4(new Matrix4().fromArray(many.instanceMatrix.array)).length() === 0);
  assert.equal(new Vector3(5, 5, 5).applyMatrix4(one.matrixWorld).length(), 0);
  assert.equal(one.castShadow, true);
  batch.count = 3;
  clear();
  assert.equal(scene.children.length, 3);
  assert.equal(batch.count, 3);
  batch.count = 0;
  assert.deepEqual(
    scene.children.map(({ visible, count, frustumCulled }) => ({ visible, count, frustumCulled })),
    before,
  );
});

test('a pause during a resolution trial gives the sharp picture back', () => {
  const update = frameBudget();
  let ratio = 1;
  let t = 10;
  while (ratio === 1) ratio = update((t += 30), ratio, 1);
  assert.equal(update(t + 5000, ratio, 1), 1);
});

test('traffic beyond the shadow area is visible in the windscreen and all mirrors', () => {
  const camera = new PerspectiveCamera(65, 1, 0.1, 300);
  const mirror = camera.clone();
  mirror.rotation.y = Math.PI;
  const traffic = trafficVisibility();
  const behind = { x: 0, z: 100, len: 4.3 };
  let visible = traffic(camera);
  assert.ok(!visible(behind, 0, 10000));
  assert.ok(visible({ ...behind, z: -100 }, 0, 10000));
  assert.ok(visible({ ...behind, z: 15 }, 0, 225));
  visible = traffic(camera, [{ cam: mirror }]);
  assert.ok(visible(behind, 0, 10000));
  assert.ok(!visible({ ...behind, x: 99, z: 1 }, 0, 9802));
  assert.ok(!traffic(camera)(behind, 0, 10000));
});

test('startup and loading stalls do not lower resolution on an otherwise smooth drive', () => {
  const update = frameBudget();
  let ratio = 2;
  let t = 1;
  for (let i = 0; i < 4; i++) {
    ratio = update((t += 800), ratio, 2);
    for (let j = 0; j < 39; j++) ratio = update((t += 16), ratio, 2);
  }
  assert.equal(ratio, 2);
});

test('a mirror showing the first instances only can draw without uploading buffers', () => {
  const draw = mirrorBatches();
  const cam = new PerspectiveCamera(60, 1, 0.1, 300);
  cam.rotation.y = Math.PI;
  const mesh = instances();
  const versions = () => [mesh.instanceMatrix.version, mesh.instanceColor.version];
  const before = versions();
  draw(cam, [mesh], { vars: [] }, () => assert.equal(mesh.count, 1));
  assert.equal(mesh.count, 3);
  assert.deepEqual(versions(), before);
});

test('low-end device detection and dynamic quality pressure adapt cleanly for weaker GPUs', () => {
  assert.equal(detectGraphicsTier({ opt: 'auto', cores: 4, memory: 8 }), 'low');
  assert.equal(detectGraphicsTier({ opt: 'auto', cores: 8, memory: 4 }), 'low');
  assert.equal(
    detectGraphicsTier({ opt: 'auto', cores: 8, memory: 16, rendererName: 'Intel UHD Graphics 620' }),
    'low',
  );
  assert.equal(detectGraphicsTier({ opt: 'auto', cores: 8, memory: 16, rendererName: 'Apple M3' }), 'standard');
  for (const [info, tier] of [
    [{ vendor: 'intel', architecture: 'gen-9' }, 'low'],
    [{ vendor: 'intel', architecture: 'gen-11', description: '' }, 'low'],
    [{ vendor: 'intel', architecture: 'gen-12lp' }, 'standard'],
    [{ vendor: 'intel', architecture: 'xe-lpg' }, 'standard'],
    [{ vendor: 'google', architecture: 'swiftshader' }, 'low'],
    [{ vendor: 'nvidia', architecture: 'ampere' }, 'standard'],
    [{ vendor: 'apple', architecture: 'metal-3' }, 'standard'],
    [undefined, 'standard'],
  ])
    assert.equal(
      detectGraphicsTier({ cores: 8, memory: 8, rendererName: adapterName(info) }),
      tier,
      info?.architecture,
    );
  assert.equal(detectGraphicsTier({ opt: 'low', cores: 16, memory: 32, rendererName: 'Apple M3' }), 'low');
  assert.equal(detectGraphicsTier({ opt: 'high', cores: 2, memory: 2 }), 'standard');

  const budget = frameBudget();
  let ratio = 1;
  let t = 10;
  for (let i = 0; i < 480; i++) ratio = budget((t += 8 + 30 * ratio * ratio), ratio, 1, 0.65);
  assert.equal(ratio, 0.65);

  const press = qualityPressure();
  let lv = 0;
  t = 10;
  for (let i = 0; i < 240; i++) lv = press((t += 30));
  assert.equal(lv, 2);
  for (let i = 0; i < 1300; i++) lv = press((t += 15));
  assert.equal(lv, 0);
});

test('every mirror in view keeps refreshing, also when the laptop is slow', async () => {
  const { mirrorTurn } = await import('../../js/render/visibility.js');
  for (const relaxed of [false, true])
    for (const count of [1, 2, 3]) {
      const seen = new Array(count).fill(0);
      for (let frame = 0; frame < 12; frame++) {
        const turn = mirrorTurn(frame, count, relaxed);
        if (turn >= 0) seen[turn]++;
      }
      assert.deepEqual(seen, new Array(count).fill((relaxed ? 6 : 12) / count));
    }
  assert.equal(mirrorTurn(4, 0, true), -1);
});
