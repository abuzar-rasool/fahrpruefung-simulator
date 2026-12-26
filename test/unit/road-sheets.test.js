import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { roadSheets, slots } from '../../js/render/road-sheets.js';
import { squareLayers } from '../../js/render/road-tiles.js';
import { GeomBatch } from '../../js/render/road-geom.js';

const material = new THREE.MeshLambertMaterial();

function road(name, i, fields = 1) {
  const batch = new GeomBatch();
  for (let k = 0; k < fields; k++) {
    const x = i * 256 + 10 + k * 4;
    batch.quad(batch.v(x, 0, 10), batch.v(x, 0, 12), batch.v(x + 2, 0, 12), batch.v(x + 2, 0, 10));
  }
  const square = squareLayers(`${i},0`, [[name, batch]]);
  square.collect();
  const mesh = new THREE.Mesh(square.made()[0].geometry, material);
  mesh.name = name;
  return mesh;
}

function trianglesOf(geometry, { start, count } = { start: 0, count: Infinity }) {
  const { index, attributes } = geometry;
  const rows = [];
  for (let i = start; i < Math.min(start + count, index.count); i += 3) {
    const ids = [0, 1, 2].map((k) => index.getX(i + k));
    if (new Set(ids).size < 3) continue;
    rows.push(
      ids
        .flatMap((id) =>
          Object.values(attributes).flatMap((a) => [...a.array.subarray(id * a.itemSize)].slice(0, a.itemSize)),
        )
        .join(),
    );
  }
  return rows.sort();
}

const drawn = ({ mesh }) => trianglesOf(mesh.geometry, mesh.geometry.drawRange);
const expected = (roads) => roads.flatMap(({ geometry }) => trianglesOf(geometry)).sort();

test('the joined road shows exactly the triangles of the squares in view while squares come and go', () => {
  const parent = new THREE.Group();
  const joined = roadSheets(parent, 4);
  const all = Array.from({ length: 9 }, (_, i) => road('asph', i, 1 + ((i * 5) % 7)));
  const walks = all.map((_, i) => road('walk', i, 2));
  for (const [from, to] of [
    [0, 4],
    [1, 5],
    [3, 7],
    [0, 9],
    [4, 6],
    [4, 8],
    [2, 8],
  ]) {
    joined.show([...all.slice(from, to), ...walks.slice(from, to)]);
    assert.deepEqual(drawn(joined.sheets.get('asph')), expected(all.slice(from, to)));
    assert.deepEqual(drawn(joined.sheets.get('walk')), expected(walks.slice(from, to)));
  }
  assert.equal(parent.children.length, 2);
  assert.ok(parent.children.every((mesh) => mesh.visible && !mesh.frustumCulled && mesh.layers.mask === 1 << 4));
  joined.show([]);
  assert.ok(parent.children.every((mesh) => !mesh.visible));
  joined.dispose();
  assert.equal(parent.children.length, 0);
});

test('a square that arrives sends only its own part to the graphics card', () => {
  const joined = roadSheets(new THREE.Group(), 4);
  const all = Array.from({ length: 6 }, (_, i) => road('asph', i, 3));
  joined.show(all.slice(0, 5));
  const { mesh } = joined.sheets.get('asph');
  const { geometry } = mesh;
  assert.equal(geometry.index.updateRanges.length, 0);
  joined.show(all.slice(1, 6));
  assert.equal(mesh.geometry, geometry);
  assert.deepEqual(geometry.attributes.position.updateRanges, [{ start: 0, count: 36 }]);
  assert.ok(geometry.index.updateRanges.every(({ count }) => count === 18));
});

test('a sign that a car knocks over also falls in the joined picture, and only its square is sent again', () => {
  const joined = roadSheets(new THREE.Group(), 4);
  const all = Array.from({ length: 3 }, (_, i) => road('front', i, 2));
  joined.show(all);
  const [, hit] = all;
  const { position } = hit.geometry.attributes;
  for (let i = 0; i < 4; i++) position.setXYZ(i, position.getX(i) + 1, 0.2, position.getZ(i));
  joined.moved(hit);
  const sheet = joined.sheets.get('front');
  assert.deepEqual(drawn(sheet), expected(all));
  assert.deepEqual(sheet.mesh.geometry.attributes.position.updateRanges, [{ start: 24, count: 24 }]);
  joined.show(all.slice(2));
  joined.moved(hit);
  assert.deepEqual(drawn(sheet), expected(all.slice(2)), 'a square out of range changes nothing');
});

test('the joined road takes the current material of its squares', () => {
  const joined = roadSheets(new THREE.Group(), 4);
  const square = road('asph', 0);
  joined.show([square]);
  square.material = new THREE.MeshStandardMaterial();
  joined.show([square]);
  assert.equal(joined.sheets.get('asph').mesh.material, square.material);
});

test('free room in a joined road grows together again', () => {
  const room = slots(100);
  const [a, b, c] = [30, 20, 10].map((n) => room.take(n));
  assert.deepEqual([a, b, c, room.take(50)], [0, 30, 50, -1]);
  room.give(b, 20);
  assert.equal(room.end(), 60);
  room.give(a, 30);
  assert.deepEqual(room.free, [
    { at: 0, n: 50 },
    { at: 60, n: 40 },
  ]);
  room.give(c, 10);
  assert.deepEqual([room.free, room.end()], [[{ at: 0, n: 100 }], 0]);
});
