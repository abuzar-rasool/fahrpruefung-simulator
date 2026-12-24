import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  TREE_VARS,
  makeTrees,
  reachTrees,
  selectSpecimens,
  treesBake,
  treesBuild,
  treesLight,
  treesUpdate,
} from '../../js/render/trees.js';

function grove() {
  const scene = new THREE.Group();
  const geo = {};
  const shape = new THREE.BoxGeometry(8, 12, 8).translate(0, 6, 0);
  shape.computeBoundingBox();
  for (const n of TREE_VARS) for (const suffix of ['_leaf', '_wood', '_wood1']) geo[n + suffix] = shape;
  const T = makeTrees(true);
  T.mats = { leaf: new THREE.MeshLambertMaterial(), wood: new THREE.MeshLambertMaterial() };
  const build = (list) => {
    T.list = list;
    assert.ok(treesBuild(scene, geo, T));
    treesUpdate(T, 0, 0, false);
  };
  return { scene, geo, T, build };
}

const row = (x, v = 0) => ({ x, z: 2, k: 1.15, v, ry: 1.6, hue: 0.22, sat: 0.3, lum: 0.8 });

test('tree batches survive streaming, growth and unloading without leaving old trees visible', () => {
  const { scene, T, build } = grove();
  const tree = row(10);
  build([tree, row(230, 1)]);
  const leaf = T.vars[0].leaf;
  const other = T.vars[1].leaf;
  const imp = T.imp;
  const atlas = new THREE.Texture();
  imp.material.map = atlas;
  const matrix = tree.m;
  build([row(240, 1), tree, row(300)]);
  assert.equal(leaf, T.vars[0].leaf);
  assert.equal(imp, T.imp);
  assert.equal(tree.m, matrix);
  assert.equal(leaf.count, 1);
  assert.deepEqual(leaf.instanceMatrix.array.slice(0, 16), matrix);
  assert.equal(imp.count, 2);
  assert.equal(imp.instanceMatrix.array[12], 240);
  assert.equal(imp.instanceMatrix.array[28], 300);
  assert.equal(imp.instanceMatrix.updateRanges[0].count, 32);
  const n = Math.max(imp.instanceMatrix.count, leaf.instanceMatrix.count) + 1;
  build(Array.from({ length: n }, (_, i) => row(250 + i)));
  assert.equal(T.imp.count, n);
  assert.notEqual(imp, T.imp);
  assert.notEqual(leaf, T.vars[0].leaf);
  assert.equal(other, T.vars[1].leaf);
  assert.equal(T.imp.material.map, atlas);
  assert.equal(scene.children.length, TREE_VARS.length * 3 + 1);
  build([]);
  assert.ok(scene.children.every((m) => !m.visible && m.count === 0));
});

test('one atlas bake generates mipmaps after the last species and survives tree list changes', () => {
  const { T, geo, build } = grove();
  build([row(40)]);
  let target;
  const updates = [];
  const renderer = {
    getClearColor: (c) => c,
    getClearAlpha: () => 1,
    setClearColor() {},
    setRenderTarget(rt) {
      target = rt;
    },
    clear() {},
    render() {
      updates.push(target.texture.mipmapsAutoUpdate);
    },
  };
  treesBake(renderer, T, geo);
  const atlas = T.rt;
  build([row(100), row(400)]);
  treesBake(renderer, T, geo);
  assert.equal(T.rt, atlas);
  assert.deepEqual(
    updates,
    TREE_VARS.map((_, i) => i === TREE_VARS.length - 1),
  );
  assert.equal(target, null);
  updates.length = 0;
  T.rebake();
  assert.equal(updates.length, TREE_VARS.length, 'the leaf photo arrived late: every species is drawn again');
  assert.equal(T.rt, atlas);
  assert.equal(T.imp.material.map, atlas.texture);
});

test('distant trees follow the light of the hour, so they do not shine at night', () => {
  const { T, build } = grove();
  build([row(300)]);
  const sun = new THREE.DirectionalLight(0xfff0dc, 5);
  const hemi = new THREE.HemisphereLight(0xdfeaff, 0x5b5f4a, 3);
  const { color } = T.imp.material;
  treesLight(T, sun, hemi);
  for (const c of color.toArray()) assert.ok(Math.abs(c - 1) < 1e-6);
  sun.intensity = 0.2;
  sun.color.setHex(0x9fb4dd);
  hemi.intensity = 0.4;
  treesLight(T, sun, hemi);
  for (const c of color.toArray()) assert.ok(c > 0.01 && c < 0.25, `night tint ${c}`);
});

test('a tree from the air photo never takes the detailed model and leaves it to the mapped tree beside it', () => {
  const photo = { ...row(23), z: 23, plain: true };
  const mapped = { ...row(5), z: 5 };
  selectSpecimens([photo, mapped, { ...photo, x: 70 }]);
  assert.deepEqual([photo.specimen, mapped.specimen], [false, true]);
});

test('with half the reach a far tree becomes a flat picture at once, and none is lost', () => {
  const { T, build } = grove();
  build([row(10), row(120)]);
  T.imp.material.map = new THREE.Texture();
  const shown = () => {
    treesUpdate(T, 0, 0, false);
    return [T.vars[0].leaf.count, T.imp.count];
  };
  T.lastX = 1e9;
  assert.deepEqual(shown(), [2, 0]);
  reachTrees(T, 0.5);
  assert.deepEqual(shown(), [1, 1]);
  reachTrees(T, 1);
  assert.deepEqual(shown(), [2, 0]);
});
