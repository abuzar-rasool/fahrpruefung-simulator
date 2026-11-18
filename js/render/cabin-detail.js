import * as THREE from 'three';
import { TAU } from '../core/util.js';

export function upholsteryWeave() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  const height = (x, y) => {
    const u = (x * TAU) / 8;
    const v = (y * TAU) / 8;
    const over = Math.cos(u / 2) * Math.cos(v / 2);
    return (1 + over) * Math.cos(u) * 0.5 + (1 - over) * Math.cos(v) * 0.5;
  };
  const normal = new THREE.Vector3();
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      normal.set(height(x - 1, y) - height(x + 1, y), height(x, y - 1) - height(x, y + 1), 2).normalize();
      const i = 4 * (y * size + x);
      pixels[i] = (normal.x + 1) * 127.5;
      pixels[i + 1] = (normal.y + 1) * 127.5;
      pixels[i + 2] = (normal.z + 1) * 127.5;
      pixels[i + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function wheelLacing() {
  const count = 144;
  const thread = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 6, 4),
    new THREE.MeshStandardMaterial({ color: 0x777068, roughness: 0.9 }),
    count,
  );
  const stitch = new THREE.Object3D();
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const axis = new THREE.Vector3(1, 0, 0);
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count;
    const b = a + (TAU / count) * 0.72;
    from.set(0.1735 * Math.cos(a), 0.1735 * Math.sin(a), 0.0151);
    to.set(0.1768 * Math.cos(b), 0.1768 * Math.sin(b), 0.018);
    stitch.position.lerpVectors(from, to, 0.5);
    const direction = to.sub(from);
    stitch.scale.set(direction.length() / 2, 0.00068, 0.00068);
    stitch.quaternion.setFromUnitVectors(axis, direction.normalize());
    stitch.updateMatrix();
    thread.setMatrixAt(i, stitch.matrix);
  }
  return thread;
}

export function demisterVents() {
  const pos = [];
  const colors = [];
  const indices = [];
  const lip = new THREE.Color(0x47494a).convertSRGBToLinear();
  const recess = new THREE.Color(0x17191a).convertSRGBToLinear();
  const blend = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  const point = (forward, across, lift, tint) => {
    const cluster = 1 - blend(0.17, 0.26, Math.abs(across - 0.37));
    const edge = blend(0.68, 0.8, Math.abs(across));
    const far = 2.24 - 0.063 * (across / 0.8) ** 2;
    const t = (forward - 2.12 - edge * 0.03) / (far - 2.12);
    const top = THREE.MathUtils.lerp(0.985 - 0.053 * cluster, 0.958 - 0.014 * cluster, t);
    pos.push(forward, top - 0.02 * edge + lift, -across);
    colors.push(tint.r, tint.g, tint.b);
    return pos.length / 3 - 1;
  };
  const strip = (center, halfSpan, near, far, lift, tint) => {
    for (let i = 0; i <= 24; i++) {
      const t = i / 12 - 1;
      const across = center + t * halfSpan;
      const sweep = 2.171 - 0.048 * across ** 2;
      const end = 1 - 0.68 * Math.abs(t) ** 10;
      const a = point(sweep + near * end, across, lift, tint);
      point(sweep + far * end, across, lift, tint);
      if (i) indices.push(a - 2, a - 1, a + 1, a - 2, a + 1, a);
    }
  };
  for (const center of [-0.36, 0.36]) {
    strip(center, 0.27, -0.019, 0.019, 0.003, lip);
    strip(center, 0.266, -0.016, 0.016, 0.0036, recess);
    for (const offset of [-0.006, 0.006]) strip(center, 0.261, offset, offset + 0.0018, 0.005, lip);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const vents = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }));
  vents.receiveShadow = true;
  return vents;
}
