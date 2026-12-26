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
  instanceSource,
  showProps,
  staticInstanceCells,
  trafficVisibility,
  warmStandIns,
} from '../../js/render/visibility.js';
import { mirrorBatches, noteInstanceBounds } from '../../js/render/mirror-batches.js';
import { bindFleetBody } from '../../js/render/fleet.js';
import { makeBirds } from '../../js/render/birds.js';
import { packSignals } from '../../js/render/world.js';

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

test('a slow processor leaves out far parked cars, but none that the learner already sees', () => {
  const camera = new PerspectiveCamera(65, 1, 0.1, 900);
  const look = trafficVisibility();
  const car = (z, more) => ({ type: 'car', x: 0, z: -z, len: 4.3, ...more });
  const shows = (v, reach) => look(camera, null, reach)(v, 0, v.x * v.x + v.z * v.z);
  assert.ok(shows(car(259, { parked: true }), 260));
  assert.ok(!shows(car(261, { parked: true }), 260));
  for (const other of [car(500), car(500, { type: 'truck' }), car(500, { type: 'barrier', parked: true })])
    assert.ok(shows(other, 260), other.type);
  const seen = car(400, { parked: true });
  assert.ok(shows(seen, null));
  assert.ok(shows(seen, 260), 'it does not vanish when the picture gets simpler');
  seen.z = 400;
  assert.ok(!shows(seen, 260));
  seen.z = -400;
  assert.ok(!shows(seen, 260), 'it may stay away once it was out of view');
});

test('a shorter prop range drops small props at once and leaves large ones alone', () => {
  const cam = new PerspectiveCamera(65, 1, 0.1, 900);
  const row = (name) => {
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
    mesh.name = name;
    [40, 80].forEach((z, i) => {
      mesh.setMatrixAt(i, new Matrix4().makeTranslation(0, 0, -z));
      mesh.setColorAt(i, new Color(1, 1, 1));
    });
    return mesh;
  };
  const [bench, lamp] = [row('prop_bench'), row('prop_lamp_led')];
  const props = { batches: [bench, lamp].map(instanceSource) };
  showProps(props, cam, cam.position);
  assert.deepEqual([bench.count, lamp.count], [2, 2]);
  props.reach = 0.6;
  showProps(props, cam, cam.position);
  assert.deepEqual([bench.count, lamp.count], [1, 2]);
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

test('weak computers are recognised from cores, memory and the name of the graphics chip', () => {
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
});

test('a mirror skips signals and birds it cannot show and gives them back', () => {
  const cam = new PerspectiveCamera(40, 2, 0.1, 200);
  const at = (...zs) => {
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), zs.length);
    zs.forEach((z, i) => mesh.setMatrixAt(i, new Matrix4().makeTranslation(0, 0, z)));
    return mesh;
  };
  const behind = at(20, 40);
  const partly = at(20, -40);
  const off = at(-40);
  off.visible = false;
  const draw = mirrorBatches();
  const seen = () => [behind, partly, off].map((mesh) => mesh.visible);
  let inMirror = null;
  draw(cam, [], { vars: [] }, () => (inMirror = seen()), [behind, partly, off, null]);
  assert.deepEqual(inMirror, [false, true, false]);
  assert.deepEqual(seen(), [true, true, false]);
  assert.equal(partly.count, 2);
  behind.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, -30));
  noteInstanceBounds(behind);
  draw(cam, [], { vars: [] }, () => (inMirror = seen()), [behind]);
  assert.equal(inMirror[0], true);
});

test('an error while a mirror is prepared or drawn leaves the next picture complete', () => {
  const cam = new PerspectiveCamera(60, 1, 0.1, 300);
  const car = instances();
  const matrices = car.instanceMatrix.array.slice();
  const colours = car.instanceColor.array.slice();
  const lamp = instances();
  lamp.setMatrixAt(1, new Matrix4().makeTranslation(0, 0, 90));
  lamp.count = 1;
  lamp.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 90));
  const broken = instances();
  const draw = mirrorBatches();
  const whole = () => {
    assert.deepEqual([car.visible, car.count, lamp.visible], [true, 3, true]);
    assert.deepEqual(car.instanceMatrix.array, matrices);
    assert.deepEqual(car.instanceColor.array, colours);
  };
  broken.getMatrixAt = () => {
    throw new Error('selection');
  };
  let drawn = 0;
  assert.throws(() => draw(cam, [car, broken], { vars: [] }, () => drawn++, [lamp]), /selection/);
  assert.equal(drawn, 0);
  whole();
  assert.throws(() => draw(cam, [car], { vars: [] }, () => drawn++, [lamp, broken]), /selection/);
  assert.equal(drawn, 0);
  whole();
  const fail = () => {
    assert.equal(car.count, 1);
    assert.equal(lamp.visible, false);
    throw new Error('drawing');
  };
  assert.throws(() => draw(cam, [car], { vars: [] }, fail, [lamp]), /drawing/);
  whole();
  draw(cam, [car], { vars: [] }, () => assert.equal(car.count, 1), [lamp]);
  whole();
});

test('signals and birds that moved since the last mirror are found again at their new place', () => {
  const cam = new PerspectiveCamera(40, 2, 0.1, 400);
  const draw = mirrorBatches();
  const seenBy = (mesh, yaw, from = [0, 3, 0]) => {
    cam.position.set(...from);
    cam.rotation.y = yaw;
    let seen = null;
    draw(cam, [], { vars: [] }, () => (seen = mesh.visible), [mesh]);
    assert.equal(mesh.visible, true);
    return seen;
  };
  const junction = (z) => ({
    n: { x: 0, z },
    prev: {},
    first: null,
    parts: { round: [new Matrix4().makeTranslation(0, 3, z)] },
  });
  const round = new InstancedMesh(new BoxGeometry(0.3, 0.3, 0.3), new MeshBasicMaterial(), 2);
  const signals = [junction(-60), junction(560)];
  packSignals(signals, { round }, { x: 0, z: 0 }, 200);
  assert.deepEqual([seenBy(round, 0), seenBy(round, Math.PI)], [true, false]);
  packSignals(signals, { round }, { x: 0, z: 500 }, 200);
  assert.deepEqual([seenBy(round, 0, [0, 3, 500]), seenBy(round, Math.PI, [0, 3, 500])], [false, true]);

  const birds = makeBirds();
  birds.update(0, 0, 0, true);
  const above = (x, z) => {
    birds.mesh.updateMatrixWorld();
    cam.position.set(x, 28, z);
    return [0, 1, 2, 3, 4, 5, 6, 7].some((i) => seenBy(birds.mesh, (i * Math.PI) / 4, [x, 28, z]));
  };
  assert.equal(above(0, 0), true);
  birds.update(5000, 5000, 1, true);
  assert.equal(above(0, 0), false);
  assert.equal(above(5000, 5000), true);
});
