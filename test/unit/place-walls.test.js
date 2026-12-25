import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { W3, localScenery } from '../../js/render/world.js';

const drawing = new Proxy({}, { get: () => () => {}, set: () => true });

test('special places of all cells share one wall picture, and it stays when a cell is left', (t) => {
  let loads = 0;
  let dropped = 0;
  const wall = { width: 2, height: 2 };
  t.mock.method(THREE.ImageLoader.prototype, 'loadAsync', async () => {
    loads++;
    return wall;
  });
  t.mock.method(THREE.Texture.prototype, 'dispose', function () {
    if (this.image === wall) dropped++;
  });
  globalThis.document = { createElement: () => ({ getContext: () => drawing }) };
  t.after(() => delete globalThis.document);
  W3.booms = [];
  const scene = new THREE.Scene();
  const show = localScenery(scene, new THREE.Texture());
  const cell = (x) => ({ local: { places: [{ kind: 'museum', name: 'Museum', x, z: 0 }] } });
  const near = cell(0);
  const far = cell(900);
  const visit = (...cells) => show({ edgeList: [], world: { cells: new Map(cells.map((c, k) => [k, c])) } });
  visit(near);
  visit(near, far);
  assert.equal(scene.children.length, 2);
  visit(far);
  visit(near, far);
  assert.equal(scene.children.length, 2);
  assert.equal(loads, 1);
  assert.equal(dropped, 0);
});
