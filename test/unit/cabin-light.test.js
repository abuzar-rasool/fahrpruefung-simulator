import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CABIN, POINTS, STRETCH, cabinFrame, cabinShader, calmCabin } from '../../js/render/cabin-light.js';

const standard = () => ({
  uniforms: {},
  vertexShader: THREE.ShaderLib.standard.vertexShader,
  fragmentShader: THREE.ShaderLib.standard.fragmentShader,
});

test('the dashboard reads the shade along the road and no longer at one point', () => {
  const shader = standard();
  cabinShader(shader);
  assert.match(shader.fragmentShader, /receiveShadow \) \? cabinLight\(\) : 1\.0/);
  assert.doesNotMatch(shader.fragmentShader, /getShadow\( directionalShadowMap/);
  assert.match(shader.vertexShader, /vCabinAt = \(directionalShadowMatrix/);
  assert.equal(shader.uniforms.cabinAt, CABIN.cabinAt);
});

test('at 50 km/h the shade of a tree needs half a second to cover the dashboard', () => {
  const car = new THREE.Group();
  car.position.set(100, 0, 40);
  car.rotation.y = -Math.PI / 2;
  cabinFrame(car, new THREE.Vector3(0, 10, 0));
  const { cabinAt, cabinStep } = CABIN;
  assert.ok(Math.abs(cabinStep.value.length() * (POINTS - 1) - STRETCH) < 1e-9);
  assert.ok(STRETCH / (50 / 3.6) > 0.5);
  assert.ok(cabinStep.value.z > 0 && Math.abs(cabinStep.value.x) < 1e-9);
  assert.ok(cabinAt.value.z > 41 && cabinAt.value.y > 3);
});

test('the paint outside keeps its sharp shade', () => {
  const car = new THREE.Group();
  const part = (name) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ name }));
    car.add(mesh);
    return mesh.material;
  };
  const [dash, paint] = [part('SoftTop'), part('Paint')];
  assert.equal(calmCabin(car, null, null), 1);
  assert.notEqual(dash.customProgramCacheKey(), paint.customProgramCacheKey());
});
