import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Object3D, PerspectiveCamera, Texture } from 'three';
import * as cockpitNodes from '../../js/render/gpu-cockpit.js';
import { sideMirror } from '../../js/render/side-mirror.js';
import { CAR } from '../../js/sim/player.js';

const AHEAD = -Math.PI / 2;

function rightMirror(renderer) {
  const car = new Object3D();
  const camera = new PerspectiveCamera(62);
  camera.layers.enable(1);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = AHEAD;
  camera.position.set(...CAR.eye);
  const pl = new Object3D();
  pl.position.set(2, 1.03, 0.99);
  car.add(camera, pl);
  const cam = new PerspectiveCamera(15, 1.61);
  const side = sideMirror(camera, { cam, pl, rt: { texture: new Texture() } }, renderer);
  return { camera, cam, side, panel: camera.children[0] };
}

test('the right mirror is in the corner of the window while the real one is out of sight, at every window size', () => {
  const { camera, cam, side, panel } = rightMirror();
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
    camera.rotation.y = AHEAD;
    assert.equal(side.show(true), true, w + ' x ' + h + ': looking ahead');
    const { x, y, z, w: tall } = panel.material.uniforms.rect.value;
    assert.ok(Math.abs((z * w) / (tall * h) - cam.aspect) < 1e-6);
    assert.ok(x - z / 2 > 0.6 && x + z / 2 < 1 && y - tall / 2 > -1, w + ' x ' + h + ': inside the right corner');
    camera.rotation.y = AHEAD - 1.07;
    assert.equal(side.show(true), false, w + ' x ' + h + ': the real mirror is in view');
    camera.rotation.y = AHEAD;
    assert.equal(side.show(false), false);
  }
});

test('on a touch screen the right mirror stands above the pedals', () => {
  const { camera, side, panel } = rightMirror();
  const page = fs.readFileSync(new URL('../../drive.html', import.meta.url), 'utf8');
  const size = (rule) => +page.match(rule)[1];
  const pedals = size(/#tPedals \{[^}]*bottom: (\d+)px/) + size(/#tGas \{ height: (\d+)px/);
  for (const [w, h] of [
    [844, 390],
    [1024, 768],
    [1180, 820],
    [1366, 1024],
  ]) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    side.resize(w, h);
    assert.equal(side.show(true, true), true, w + ' x ' + h);
    const { x, y, z, w: tall } = panel.material.uniforms.rect.value;
    const foot = ((1 - y + tall / 2) / 2) * h;
    const top = ((1 - y - tall / 2) / 2) * h;
    assert.ok(foot < h - pedals && foot > h - pedals - 40, w + ' x ' + h + ': just above the pedals');
    assert.ok(top > h * 0.25 && x + z / 2 < 1, w + ' x ' + h + ': below the messages');
  }
});

test('with WebGPU the right mirror is drawn with nodes and never shows itself', () => {
  const { camera, cam, side, panel } = rightMirror({ backend: { isWebGPUBackend: true }, cockpitNodes });
  side.resize(1440, 900);
  assert.equal(side.show(true), true);
  const { material, layers } = panel;
  assert.deepEqual(
    [material, material.vertexNode, material.fragmentNode].map((n) => n.isNode || n.isNodeMaterial),
    [true, true, true],
  );
  assert.deepEqual([material.depthWrite, material.depthTest], [false, false]);
  assert.deepEqual([layers.test(camera.layers), layers.test(cam.layers)], [true, false]);
});
