import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Box3,
  BoxGeometry,
  Frustum,
  InstancedMesh,
  MeshBasicMaterial,
  Color,
  Matrix4,
  PerspectiveCamera,
  Vector3,
} from 'three';
import {
  detectGraphicsTier,
  fixedFrustum,
  frameBudget,
  instanceSource,
  qualityPressure,
  showProps,
  staticInstanceCells,
  trafficVisibility,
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
  assert.equal(detectGraphicsTier({ opt: 'low', cores: 16, memory: 32, rendererName: 'Apple M3' }), 'low');
  assert.equal(detectGraphicsTier({ opt: 'high', cores: 2, memory: 2 }), 'standard');

  const budget = frameBudget(0.65);
  let ratio = 1;
  let t = 10;
  for (let i = 0; i < 320; i++) ratio = budget((t += 30), ratio, 1);
  assert.equal(ratio, 0.65);

  const press = qualityPressure();
  let lv = 0;
  t = 10;
  for (let i = 0; i < 240; i++) lv = press((t += 30));
  assert.equal(lv, 2);
  for (let i = 0; i < 1300; i++) lv = press((t += 15));
  assert.equal(lv, 0);
});
