import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { illuminanceToScene } from '../../js/render/light.js';
import { streetLit } from '../../js/render/gpu-light.js';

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
