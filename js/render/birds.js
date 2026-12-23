import * as THREE from 'three';
import { TAU } from '../core/util.js';
import { noteInstanceBounds } from './mirror-batches.js';

const FLOCK = 14;
const RING = 34;
const HEIGHT = 27;
const LEASH = 170;

export function birdAt(i, time, out = {}) {
  const lag = i * 0.21 + (i % 3) * 0.05;
  const turn = time * 0.24 - lag;
  const ring = RING + 7 * Math.sin(turn * 0.7 + i) + (i % 4) * 1.7;
  const beat = time * (8.5 + (i % 5) * 0.5) + i * 1.9;
  const glide = Math.sin(time * 0.5 + i * 0.8) > 0.45;
  out.x = Math.cos(turn) * ring;
  out.y = HEIGHT + 3.5 * Math.sin(turn * 1.3) + (i % 5) * 0.8;
  out.z = Math.sin(turn) * ring;
  out.heading = turn + TAU / 4;
  out.wing = glide ? 0.25 : Math.sin(beat);
  return out;
}

function birdShape() {
  const geometry = new THREE.BufferGeometry();
  const wing = (side) => [0.13, 0, 0, -0.12, 0, 0, -0.1, 0.2, side * 0.44];
  const body = [0.24, 0, 0, -0.26, 0, 0.05, -0.26, 0, -0.05];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...wing(1), ...wing(-1), ...body], 3));
  return geometry;
}

export function makeBirds() {
  const material = new THREE.MeshBasicMaterial({ color: 0x23262b, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(birdShape(), material, FLOCK);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  mesh.userData.envSkip = true;
  const place = new THREE.Object3D();
  const bird = {};
  let home = null;
  let last = null;
  const update = (x, z, time, out) => {
    mesh.visible = out;
    if (!out || time === last) return;
    last = time;
    if (!home || Math.hypot(home.x - x, home.z - z) > LEASH) {
      const ahead = home && Math.hypot(home.x - x, home.z - z) < LEASH * 2;
      home = ahead ? { x: 2 * x - home.x, z: 2 * z - home.z } : { x: x + 70, z: z + 40 };
    }
    for (let i = 0; i < FLOCK; i++) {
      birdAt(i, time, bird);
      place.position.set(home.x + bird.x, bird.y, home.z + bird.z);
      place.rotation.y = -bird.heading;
      place.scale.set(1, bird.wing, 1);
      place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    noteInstanceBounds(mesh);
  };
  return { mesh, update };
}
