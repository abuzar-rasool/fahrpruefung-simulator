import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CITIES, WORLDS, platesOf } from '../../js/data/cities.js';
import { PLATES, plateBatch, plateSpot, plateTexts } from '../../js/render/plates.js';

const MODELS = ['sedan', 'gt', 'hatch', 'estate', 'suv', 'van', 'vanp'];

function shown(eye, heading = 0) {
  const batch = plateBatch(new THREE.MeshBasicMaterial());
  const car = new THREE.Matrix4().makeRotationY(-heading).setPosition(100, 0, 50);
  batch.start();
  for (const model of MODELS) batch.put(car, model, 5, eye);
  batch.end();
  return batch.mesh;
}

function facing(mesh, quad, eye) {
  const { position, normal } = mesh.geometry.attributes;
  const corner = (i) => new THREE.Vector3().fromBufferAttribute(position, mesh.geometry.index.array[quad * 6 + i]);
  const [a, b, c] = [corner(0), corner(1), corner(2)];
  const turned = b.sub(a).cross(c.sub(a));
  const toEye = new THREE.Vector3(eye.x, 1, eye.z).sub(a);
  return {
    drawn: turned.dot(toEye) > 0,
    lit: new THREE.Vector3().fromBufferAttribute(normal, quad * 4).dot(toEye) > 0,
  };
}

test('a driver sees the plate on the side of the car that faces them', () => {
  for (const [eye, x] of [
    [{ x: 90, z: 50 }, -1],
    [{ x: 112, z: 53 }, 1],
  ]) {
    const mesh = shown(eye);
    assert.equal(mesh.visible, true);
    assert.equal(mesh.geometry.drawRange.count, MODELS.length * 6);
    MODELS.forEach((model, quad) => {
      assert.ok((mesh.geometry.attributes.position.getX(quad * 4) - 100) * x > 2, model);
      assert.deepEqual(facing(mesh, quad, eye), { drawn: true, lit: true }, model);
    });
  }
});

test('plates sit on the outside of the body at a real height', () => {
  for (const model of MODELS)
    for (const behind of [true, false]) {
      const [x, y] = plateSpot(model, behind);
      assert.ok(Math.abs(x) > 2.1 && Math.abs(x) < 2.17, model);
      assert.ok(y > 0.35 && y < 0.9, model);
    }
});

test('no plate can belong to a real car, because real numbers never begin with a zero', () => {
  const texts = CITIES.flatMap(({ plates }) => plateTexts(plates));
  assert.equal(texts.length, PLATES * CITIES.length);
  for (const [district, number] of texts) {
    assert.match(district, /^[A-ZÄÖÜ]{1,3}$/);
    assert.match(number, /^[A-Z]{2} 0\d\d$/);
  }
});

test('most cars carry the letters of their city, some those of the areas around it', () => {
  for (const { id, plates } of CITIES) {
    const letters = plateTexts(plates).map(([district]) => district);
    assert.ok(letters.filter((d) => d === plates[0]).length > PLATES / 2, id);
    assert.ok(new Set(letters).size > 2, id);
    assert.ok(
      letters.every((d) => plates.includes(d)),
      id,
    );
  }
  assert.deepEqual(new Set(plateTexts(['B']).map(([district]) => district)), new Set(['B']));
});

test('every city has its own letters first, all areas of one city the same, and a town from a number has some too', () => {
  for (const { id, plates } of [...CITIES, ...WORLDS]) {
    assert.ok(plates?.length, `${id} needs "plates" in js/data/cities.js`);
    for (const letters of plates) assert.match(letters, /^[A-ZÄÖÜ]{1,3}$/, id);
    assert.equal(new Set(plates).size, plates.length, id);
  }
  for (const { id, city, plates } of CITIES)
    assert.equal(plates[0], CITIES.find((other) => other.city === city).plates[0], id);
  assert.equal(platesOf('offenbach')[0], 'OF');
  assert.equal(platesOf('frankfurt-rebstock')[0], 'F');
  assert.ok(platesOf('auto').length);
});

test('on a joined map the letters follow the city of the start', () => {
  const letters = (id, city) => platesOf(id, { id, city })[0];
  assert.equal(letters('rhein-main', 'offenbach'), 'OF');
  assert.equal(letters('rhein-main', 'frankfurt'), 'F');
  assert.equal(letters('rhein-main'), 'F');
  assert.equal(letters('muenchen', 'muenchen'), 'M');
});
