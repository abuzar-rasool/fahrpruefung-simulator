import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STREAM, STREAM_LAYER, streamSquares, updateTileLayers } from '../../js/render/stream.js';

test('mirrors include local plates, supports and sign poles until their square is retired', () => {
  const parent = new THREE.Group();
  const samples = new THREE.Group();
  parent.add(samples);
  for (const name of ['front', 'signPoles', 'bridgeSupports']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = name;
    samples.add(mesh);
  }
  const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });
  const geometry = new THREE.BoxGeometry();
  geometry.computeBoundingBox();
  const builder = {
    has: (key) => key === '0,0',
    *build() {
      yield;
      return [
        { name: 'front', material, geometry },
        { name: 'signPoles', poles: [{ x: 100, z: 110, h: 2.5 }] },
        { name: 'bridgeSupports', boxes: [[110, 1, 100, 0, 2, 2, 2, 0xffffff]], order: -2 },
      ];
    },
  };
  streamSquares([builder], samples, { x: 100, z: 100 });
  const st = STREAM.statics.get('0,0');
  assert.equal(st.roads.length, 3);
  const detail = new THREE.Group();
  const disposed = new Set();
  for (const obj of [geometry, material, material.map, ...st.roads.slice(1)])
    obj.addEventListener('dispose', () => disposed.add(obj));
  for (const [d, visible] of [
    [10, true],
    [210, false],
    [30, true],
  ]) {
    updateTileLayers({ detail, d }, st);
    assert.ok(st.roads.every((m) => m.layers.isEnabled(STREAM_LAYER.mirror) === visible));
  }
  const pole = new THREE.Matrix4();
  st.roads[1].getMatrixAt(0, pole);
  assert.deepEqual([st.roads[2].renderOrder, st.roads[2].castShadow], [-2, false], 'drawn before the street over it');
  assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(pole).toArray(), [100, 0, 110]);
  STREAM.squares.arrive({ x: 3000, z: 100 });
  assert.equal(STREAM.statics.size, 0);
  assert.equal(STREAM.stats.staticBytes, 0);
  assert.equal(disposed.size, 5);
});

test('the names of a square get the night light only when the other signs have it, so a drive by day needs no second program', () => {
  for (const night of [false, true]) {
    const samples = new THREE.Group();
    new THREE.Group().add(samples);
    const shared = new THREE.MeshBasicMaterial();
    if (night) shared.userData.envP = 'basic';
    const sample = new THREE.Mesh(new THREE.BoxGeometry(), shared);
    sample.name = 'front';
    samples.add(sample);
    const material = new THREE.MeshBasicMaterial({ map: new THREE.Texture() });
    const geometry = new THREE.BoxGeometry();
    geometry.computeBoundingBox();
    const builder = {
      has: (key) => key === '0,0',
      *build() {
        yield;
        return [{ name: 'front', material, geometry }];
      },
    };
    const lit = [];
    STREAM.opts = { patch: (m) => lit.push(m) };
    streamSquares([builder], samples, { x: 100, z: 100 });
    STREAM.opts = null;
    assert.deepEqual(lit, night ? [material] : []);
    STREAM.squares.arrive({ x: 3000, z: 100 });
  }
});
