import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DT, SIM } from '../../js/core/state.js';
import { mulberry32, setRng } from '../../js/core/util.js';
import { ATTRACT, attractCamera, attractStart, shownCar } from '../../js/render/attract.js';
import { STREET } from '../../js/render/street-parts.js';

STREET.state.whole = true;
import { driveStep, startSimDrive } from '../../js/sim/drive.js';
import { P } from '../../js/sim/player.js';
import { realTown } from '../helpers/real-town.js';

const SECONDS = 150;
const between = mulberry32(9);
const SCREENS = {
  'a 60 Hz screen': () => 1000 / 60,
  'a 120 Hz screen': () => 1000 / 120,
  'uneven pictures': () => [8, 17, 17, 25, 33, 50][Math.floor(between() * 6)],
};

function menuDrive(next) {
  setRng(mulberry32(5));
  startSimDrive('demo', true);
  SIM.acc = 0;
  let now = performance.now();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  attractStart({ scene: new THREE.Scene(), camera });
  const seen = { stand: 0, speed: 0, change: 0, turning: 0, stopped: 0, shots: new Set(), outside: 0 };
  let last = null;
  for (let t = 0; t < SECONDS * 1000;) {
    const ms = next();
    t += ms;
    now += ms;
    SIM.acc += ms / 1000;
    for (let n = 0; SIM.acc >= DT && n < 4; n++, SIM.acc -= DT) driveStep(DT, {}, null);
    attractCamera(camera, now);
    camera.updateProjectionMatrix();
    const car = shownCar();
    const at = new THREE.Vector3(car.x, 0.8, car.z).project(camera);
    const eye = camera.position.clone();
    const shown = { eye, x: eye.x - car.x, z: eye.z - car.z, car: { x: car.x, z: car.z }, t: ATTRACT.t };
    if (last && shown.t >= last.t) {
      const dt = ms / 1000;
      shown.vx = (shown.x - last.x) / dt;
      shown.vz = (shown.z - last.z) / dt;
      seen.speed = Math.max(seen.speed, Math.hypot(shown.vx, shown.vz));
      if (last.vx != null)
        seen.change = Math.max(seen.change, Math.hypot(shown.vx - last.vx, shown.vz - last.vz) / Math.max(dt, DT));
      const drove = Math.hypot(car.x - last.car.x, car.z - last.car.z);
      if (P.v > 1 && shown.eye.distanceTo(last.eye) < 0.2 * drove) seen.stand++;
      if (Math.abs(P.yawRate) > 0.15) seen.turning++;
      if (P.v < 0.1) seen.stopped++;
    }
    if (Math.abs(at.x) > 1 || Math.abs(at.y) > 1) seen.outside++;
    seen.shots.add(ATTRACT.names[ATTRACT.shot]);
    last = shown;
  }
  SIM.acc = 0;
  return seen;
}

before(() => realTown('offenbach', 3));

for (const [screen, next] of Object.entries(SCREENS))
  test(`the menu camera follows the car evenly on ${screen}, through turns and stops`, () => {
    const seen = menuDrive(next);
    assert.ok(seen.shots.size >= 3 && seen.turning > 60 && seen.stopped > 60, JSON.stringify(seen));
    assert.equal(seen.stand, 0, 'the camera stood still while the car drove');
    assert.equal(seen.outside, 0, 'the car left the picture');
    assert.ok(seen.speed < 12, `the camera moved ${seen.speed.toFixed(1)} m/s against the car`);
    assert.ok(seen.change < 40, `the camera jerked with ${seen.change.toFixed(1)} m/s²`);
  });

function openMenu(settledAfter, gap = () => 1000 / 60) {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  let now = performance.now();
  let passed = 0;
  attractStart({ scene: new THREE.Scene(), camera }, true);
  while (ATTRACT.waiting && passed < 10) {
    const ms = gap(passed);
    now += ms;
    passed += ms / 1000;
    attractCamera(camera, now, () => passed >= settledAfter);
    if (ATTRACT.waiting) assert.equal(ATTRACT.fade, 1, 'the street shows before it runs evenly');
  }
  return passed;
}

test('after loading the street stays dark until the city is complete and the pictures come evenly, then it fades in', () => {
  const opens = openMenu(0.7);
  assert.ok(opens > 0.7 && opens < 1, `it opened after ${opens.toFixed(2)} s`);
  assert.equal(ATTRACT.shot, 0);
  assert.ok(ATTRACT.t < 0.1, 'the first shot starts from its beginning');
  const stops = openMenu(0.2, (passed) => (passed < 0.9 ? 60 : 1000 / 60));
  assert.ok(stops > 0.9 && stops < 1.2, `with slow pictures it opened after ${stops.toFixed(2)} s`);
});

test('a slow computer shows the street after three seconds at the latest', () => {
  const opens = openMenu(Infinity, () => 90);
  assert.ok(opens >= 3 && opens < 3.2, `it opened after ${opens.toFixed(2)} s`);
});

test('beside a standing car the camera only glides: one straight, slow and even movement per shot, without sway', () => {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  let now = performance.now();
  attractStart({ scene: new THREE.Scene(), camera });
  const glides = [];
  let last = null;
  for (let i = 0; i < 60 * 40; i++) {
    now += 1000 / 60;
    attractCamera(camera, now);
    const at = {
      t: ATTRACT.t,
      eye: camera.position.clone(),
      up: new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y,
    };
    assert.ok(Math.abs(at.up) < 1e-9, 'the horizon is tilted');
    if (last && at.t > last.t) glides.at(-1).push(at.eye.clone().sub(last.eye));
    else glides.push([]);
    last = at;
  }
  assert.ok(glides.length >= 3);
  for (const [first, ...steps] of glides) {
    assert.ok(first.length() * 60 < 0.3, `${(first.length() * 60).toFixed(2)} m/s is too fast`);
    for (const step of steps) assert.ok(step.distanceTo(first) < 1e-6, 'the camera swayed');
  }
});
