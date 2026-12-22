import * as cockpitNodes from '../../js/render/gpu-cockpit.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Texture } from 'three';
import { mirrorStrip, sideMirror } from '../../js/render/mirror-strip.js';
import { lookStep } from '../../js/input/look.js';
import { INPUT, inputLoadMap } from '../../js/input/controls.js';
import { CAR, P, playerReset } from '../../js/sim/player.js';

function reset() {
  inputLoadMap(null);
  INPUT.held.clear();
  INPUT.lookKeys = true;
  playerReset(0, 0, 0, 0);
  Object.assign(P, { lookYaw: 0, lookPitch: 0 });
}

test('a mirror tap updates the examiner once and keeps the view steady through the preview', () => {
  reset();
  INPUT.tap = 'mirror';
  assert.deepEqual(lookStep(1 / 60, null), ['mirror']);
  for (let i = 0; i < 36; i++) {
    assert.deepEqual(lookStep(1 / 60, null), []);
    assert.equal(P.lookKey, 'mirror');
    assert.equal(P.lookYaw, 0);
    assert.equal(P.lookPitch, 0);
  }
  for (let i = 0; i < 15; i++) lookStep(1 / 60, null);
  assert.equal(P.lookKey, null);
  INPUT.held.add('Touch:mirror');
  for (let i = 0; i < 65; i++) lookStep(1 / 60, null);
  assert.equal(P.lookKey, 'mirror');
  INPUT.held.clear();
  lookStep(1 / 60, null);
  assert.equal(P.lookKey, null);
});

test('a held shoulder check returns promptly and smoothly after release', () => {
  reset();
  for (const [key, side] of [
    ['KeyZ', 1],
    ['KeyX', -1],
  ]) {
    INPUT.held.add(key);
    for (let i = 0; i < 40; i++) lookStep(1 / 60, null);
    const yaw = P.lookYaw;
    assert.ok(yaw * side > 1.3);
    INPUT.held.clear();
    lookStep(1 / 60, null);
    assert.ok(Math.abs(P.lookYaw) < Math.abs(yaw));
    assert.ok(Math.abs(yaw - P.lookYaw) < 0.25);
    for (let i = 0; i < 18; i++) lookStep(1 / 60, null);
    assert.ok(Math.abs(P.lookYaw) < 0.05);
  }
});

function look(seconds, key = null) {
  let seen = [];
  for (let i = 0; i < seconds * 60; i++) {
    INPUT.held.clear();
    if (key) INPUT.held.add(key);
    seen = seen.concat(lookStep(1 / 60, null));
  }
  INPUT.held.clear();
  return seen;
}

test('in reverse one tap on the right shoulder key looks out of the rear window and stays there', () => {
  reset();
  P.gear = 'R';
  look(0.1, 'KeyX');
  const seen = look(2);
  assert.ok(P.lookYaw < -2.8, 'looks back: ' + P.lookYaw);
  assert.ok(seen.includes('shR'), 'the examiner sees the look for as long as it lasts');
  look(0.1, 'KeyM');
  assert.ok(P.lookYaw < -2.8, 'the mirrors can be checked on the way');
  look(0.1, 'KeyX');
  look(1);
  assert.ok(Math.abs(P.lookYaw) < 0.05, 'a second tap looks ahead again');
});

test('in reverse holding the key looks back only while it is held', () => {
  reset();
  P.gear = 'R';
  look(1.5, 'KeyX');
  assert.ok(P.lookYaw < -2.8);
  look(1);
  assert.ok(Math.abs(P.lookYaw) < 0.05);
});

test('leaving reverse or looking left ends the view to the back, and in a forward gear nothing changes', () => {
  for (const end of [() => (P.gear = 'D'), () => look(0.1, 'KeyZ')]) {
    reset();
    P.gear = 'R';
    look(0.1, 'KeyX');
    look(1);
    end();
    look(1.5);
    assert.ok(Math.abs(P.lookYaw) < 0.05);
  }
  reset();
  look(1, 'KeyX');
  assert.ok(P.lookYaw > -2 && P.lookYaw < -1.8, 'the normal shoulder check');
});

test('with head tracking or a gamepad stick, turning right in reverse looks out of the rear window', () => {
  reset();
  P.gear = 'R';
  P.padLook = -1.9;
  look(1.5);
  assert.ok(P.lookYaw < -2.8);
  P.padLook = null;
  const head = { on: true, face: true, yaw: -1.6, pitch: 0 };
  P.lookYaw = 0;
  for (let i = 0; i < 90; i++) lookStep(1 / 60, head);
  assert.ok(P.lookYaw < -2.8);
});

test('the strip reuses each mirror texture in driver order and preserves camera aspect at all sizes', () => {
  const camera = new PerspectiveCamera();
  camera.layers.enable(1);
  const mirrors = ['mirror', 'mirrorL', 'mirrorR'].map((key, i) => ({
    key,
    cam: new PerspectiveCamera(15, i ? 1.61 : 3.91),
    rt: { texture: new Texture() },
  }));
  const strip = mirrorStrip(camera, mirrors);
  const group = camera.children[0];
  assert.equal(group.visible, false);
  assert.equal(strip.show(true), true);
  assert.equal(strip.show(true), false);
  assert.deepEqual(
    group.children.map((m) => m.name),
    ['mirrorL', 'mirror', 'mirrorR'],
  );
  for (const [w, h] of [
    [1366, 768],
    [390, 844],
    [844, 390],
  ]) {
    strip.resize(w, h);
    let edge = -1;
    for (const panel of group.children) {
      const { map, rect } = panel.material.uniforms;
      const source = mirrors.find((m) => m.key === panel.name);
      assert.equal(map.value, source.rt.texture);
      assert.ok(panel.layers.test(camera.layers));
      assert.ok(!panel.layers.test(source.cam.layers));
      const { x, y, z, w: height } = rect.value;
      assert.ok(Math.abs((z * w) / (height * h) - source.cam.aspect) < 1e-6);
      assert.ok(x - z / 2 > edge && x + z / 2 < 1 && y - height / 2 > 0.25 && y + height / 2 < 0.7);
      edge = x + z / 2;
    }
  }
  strip.show(false);
  assert.equal(group.visible, false);
});

test('WebGPU mirror check panels use native vertex and fragment nodes and stay out of their own camera feeds', () => {
  const camera = new PerspectiveCamera();
  camera.layers.enable(1);
  const mirrors = ['mirror', 'mirrorL', 'mirrorR'].map((key, i) => ({
    key,
    cam: new PerspectiveCamera(15, i ? 1.61 : 3.91),
    rt: { texture: new Texture() },
  }));
  const strip = mirrorStrip(camera, mirrors, { backend: { isWebGPUBackend: true }, cockpitNodes });
  strip.resize(1440, 900);
  strip.show(true);
  const group = camera.getObjectByName('mirrorCheck');
  assert.equal(group.visible, true);
  assert.deepEqual(
    group.children.map((m) => m.name),
    ['mirrorL', 'mirror', 'mirrorR'],
  );
  for (const panel of group.children) {
    assert.equal(panel.material.isNodeMaterial, true);
    assert.equal(panel.material.fragmentNode.isNode, true);
    assert.equal(panel.material.vertexNode.isNode, true);
    assert.equal(panel.material.depthWrite, false);
    assert.equal(panel.material.depthTest, false);
    assert.ok(panel.layers.test(camera.layers));
    assert.ok(!panel.layers.test(mirrors[0].cam.layers));
  }
});

test('the right mirror is in the corner of the window while the real one is out of sight, at every window size', () => {
  const car = new Object3D();
  const camera = new PerspectiveCamera(62);
  camera.rotation.order = 'YXZ';
  camera.position.set(...CAR.eye);
  const pl = new Object3D();
  pl.position.set(2, 1.03, 0.99);
  car.add(camera, pl);
  const cam = new PerspectiveCamera(15, 1.61);
  const side = sideMirror(camera, { key: 'mirrorR', cam, pl, rt: { texture: new Texture() } });
  const panel = camera.children[0];
  assert.equal(panel.visible, false);
  for (const [w, h] of [
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1456, 793],
    [1920, 1080],
    [2560, 1080],
  ]) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    side.resize(w, h);
    camera.rotation.y = -Math.PI / 2;
    assert.equal(side.show(true), true, w + ' x ' + h + ': looking ahead');
    const { x, y, z, w: tall } = panel.material.uniforms.rect.value;
    assert.ok(Math.abs((z * w) / (tall * h) - cam.aspect) < 1e-6);
    assert.ok(x - z / 2 > 0.6 && x + z / 2 < 1 && y - tall / 2 > -1, w + ' x ' + h + ': inside the right corner');
    camera.rotation.y = -Math.PI / 2 - 1.07;
    assert.equal(side.show(true), false, w + ' x ' + h + ': the real mirror is in view');
    camera.rotation.y = -Math.PI / 2;
    assert.equal(side.show(false), false);
  }
});
