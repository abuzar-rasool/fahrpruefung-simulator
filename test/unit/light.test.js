import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { illuminanceToScene } from '../../js/render/light.js';
import { streetLit } from '../../js/render/gpu-light.js';
import { bakeCabinAO, pebbleRoughness } from '../../js/render/cabin-detail.js';
import { signalHousingGeometry } from '../../js/render/street-detail.js';
import { finishedPicture, richPicture } from '../../js/render/gpu-finish.js';

test('sRGB paint enters the linear working space exactly once', () => {
  assert.ok(Math.abs(new THREE.Color(0x808080).r - 0.2158605) < 0.000001);
  assert.equal(new THREE.Color(0.5, 0.5, 0.5).r, 0.5);
});

test('daylight is pre-exposed consistently without the legacy pi multiplier', () => {
  assert.equal(illuminanceToScene(65000), 6.5);
  assert.equal(illuminanceToScene(33000), 3.3);
  assert.equal(illuminanceToScene(0), 0);
});

test('a lamp producing eleven lux and eleven lux of sky use the same night adaptation', () => {
  const candela = 1100;
  const metres = 10;
  const adaptation = 10000;
  assert.equal(illuminanceToScene(candela, adaptation) / metres ** 2, illuminanceToScene(11, adaptation));
  assert.equal(illuminanceToScene(0.2, adaptation), 0.2);
  assert.equal(illuminanceToScene(9.4, 1000), 0.94);
});

test('street lamps never borrow the unlit shader of other street furniture', () => {
  const material = (userData, alphaTest = 0) => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, alphaTest });
    Object.assign(m.userData, userData);
    streetLit(m, 'lit', () => ({}));
    return m.customProgramCacheKey();
  };
  assert.equal(material({}), material({}));
  const looks = [material({}), material({ envGlow: 1 }), material({ envWet: 1 }), material({ envWin: 'sign' })];
  assert.equal(new Set(looks).size, looks.length);
});

test('cockpit pebble roughness map stays linear and varies smoothly across soft-touch surfaces', () => {
  const map = pebbleRoughness();
  assert.equal(map.colorSpace, '');
  const data = map.image.data;
  let low = 255;
  let high = 0;
  for (let i = 0; i < data.length; i += 4) {
    low = Math.min(low, data[i]);
    high = Math.max(high, data[i]);
  }
  assert.ok(low >= 190 && high <= 255 && high - low >= 25, `unexpected range ${low}..${high}`);
});

test('baked cabin ambient occlusion darkens lower dash crevices while keeping exterior paint untouched', () => {
  const cabin = new THREE.Group();
  const dashGeo = new THREE.BufferGeometry();
  dashGeo.setAttribute('position', new THREE.Float32BufferAttribute([2.35, 0.95, 0, 1.8, 1.15, 0], 3));
  const dash = new THREE.Mesh(dashGeo, new THREE.MeshStandardMaterial({ name: 'SoftTop' }));
  const hoodGeo = new THREE.BufferGeometry();
  hoodGeo.setAttribute('position', new THREE.Float32BufferAttribute([2.8, 0.85, 0], 3));
  const hood = new THREE.Mesh(hoodGeo, new THREE.MeshStandardMaterial({ name: 'BodyPaint' }));
  cabin.add(dash, hood);
  bakeCabinAO(cabin);
  const col = dash.geometry.getAttribute('color');
  assert.ok(col && dash.material.vertexColors);
  assert.ok(col.getX(0) < col.getX(1) - 0.2, `expected crevice ${col.getX(0)} darker than top ${col.getX(1)}`);
  assert.equal(hood.geometry.getAttribute('color'), undefined);
});

test('3D signal housing geometry extends curved sun visors forward in front of the lenses', () => {
  const geo = signalHousingGeometry();
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  assert.equal(pos.count, norm.count);
  assert.ok(pos.count > 400);
  let minX = Infinity;
  for (let i = 0; i < pos.count; i++) minX = Math.min(minX, pos.getX(i));
  assert.ok(minX < -0.32, `expected visors extending past -0.32, got ${minX}`);
  geo.dispose();
});

test('the scene keeps one drawing target at every quality step, so no shader is missing after a change', () => {
  let ratio = 1.5;
  const drawingSize = (size) => size.set(1280 * ratio, 800 * ratio);
  const finish = finishedPicture({ samples: 4, getDrawingBufferSize: drawingSize });
  const target = finish.fit();
  assert.deepEqual([target.width, target.height, target.samples], [1920, 1200, 4]);
  ratio = 0.75;
  assert.equal(finish.fit(), target);
  assert.deepEqual([target.width, target.height, target.samples], [960, 600, 4]);
  assert.notEqual(finish.rich, finish.plain);
});

test('the glow and sharpening switch off after the first quality step down', () => {
  assert.deepEqual([0, 1, 2, 6].map(richPicture), [true, true, false, false]);
});
