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

export function pebbleRoughness() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  const cell = (x, y) => {
    const u = ((x % size) + size) % size;
    const v = ((y % size) + size) % size;
    const n = Math.sin(u * 12.9898 + v * 78.233) * 43758.5453;
    return n - Math.floor(n);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fine = cell(x, y);
      const broad =
        (cell(x >> 1, y >> 1) +
          cell((x + 2) >> 1, y >> 1) +
          cell(x >> 1, (y + 2) >> 1) +
          cell((x + 2) >> 1, (y + 2) >> 1)) *
        0.25;
      const g = Math.round(196 + fine * 30 + broad * 24);
      const i = 4 * (y * size + x);
      pixels[i] = pixels[i + 1] = pixels[i + 2] = g;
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

export function bakeCabinAO(root) {
  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();
  const toCabin = new THREE.Matrix4();
  const pt = new THREE.Vector3();
  const step = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b);
  const skip = /Paint|Glass|Frit|Screen|Lens|Hands|Skin|Cuff|Sleeve/i;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry || !o.material || Array.isArray(o.material)) return;
    if (o.material.transparent || skip.test(o.name) || skip.test(o.material.name || '')) return;
    const pos = o.geometry.getAttribute('position');
    if (!pos) return;
    toCabin.multiplyMatrices(invRoot, o.matrixWorld);
    const existing = o.geometry.getAttribute('color');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      pt.fromBufferAttribute(pos, i).applyMatrix4(toCabin);
      const glassCrevice = 1 - 0.34 * step(2.1, 2.38, pt.x) * (1 - step(0.95, 1.12, pt.y));
      const footwell = 0.62 + 0.38 * step(0.62, 0.94, pt.y);
      const corner = 1 - 0.22 * step(0.58, 0.78, Math.abs(pt.z)) * (1 - step(0.92, 1.14, pt.y));
      const hood =
        1 -
        0.2 *
          (1 - step(0.06, 0.24, Math.abs(pt.z + 0.37))) *
          step(1.72, 1.94, pt.x) *
          (1 - step(1.98, 2.12, pt.x)) *
          (1 - step(1.0, 1.12, pt.y));
      const ao = THREE.MathUtils.clamp(glassCrevice * footwell * corner * hood, 0.48, 1);
      if (existing) {
        col[i * 3] = existing.getX(i) * ao;
        col[i * 3 + 1] = existing.getY(i) * ao;
        col[i * 3 + 2] = existing.getZ(i) * ao;
      } else {
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
      }
    }
    o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    o.material.vertexColors = true;
    o.material.needsUpdate = true;
  });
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
  const lip = new THREE.Color(0x47494a);
  const recess = new THREE.Color(0x17191a);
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

export function wheelControls() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  const finish = ctx.createLinearGradient(0, 0, 0, 80);
  finish.addColorStop(0, '#5c6266');
  finish.addColorStop(0.12, '#363a3e');
  finish.addColorStop(0.8, '#24272a');
  finish.addColorStop(1, '#161819');
  ctx.fillStyle = finish;
  ctx.fillRect(0, 0, 256, 80);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 19px Arial';
  for (const [i, text] of ['RES', '+', 'VOL', '+', 'SET', '−', '‹  ›', '−'].entries()) {
    ctx.fillStyle = '#d2d7d9';
    ctx.fillText(text, 32 + (i % 4) * 64, i < 4 ? 23 : 59);
  }
  for (const x of [0, 128]) {
    ctx.fillStyle = '#141617';
    ctx.fillRect(x + 5, 40, 118, 2);
    ctx.fillRect(x + 67, 4, 2, 72);
    ctx.fillStyle = '#515558';
    ctx.fillRect(x + 5, 42, 118, 1);
  }

  const pos = [];
  const uv = [];
  const indices = [];
  for (const side of [-1, 1]) {
    const first = pos.length / 3;
    const outline = new THREE.Shape();
    outline.absellipse(0, 0, 1, 1, 0, TAU, false, 0);
    const ring = outline.getPoints(12).slice(0, -1);
    const vertex = (x, y, depth) => {
      pos.push(side * 0.105 + x * 0.029, -0.001 + y * 0.018, depth);
      uv.push((side < 0 ? 0.25 : 0.75) + x * 0.248, 0.5 + y * 0.49);
    };
    vertex(0, 0, 0.0075);
    for (const [scale, depth] of [
      [0.94, 0.0065],
      [1, 0.004],
      [1, -0.002],
    ]) {
      for (const p of ring)
        vertex(Math.sign(p.x) * Math.abs(p.x) ** 0.38 * scale, Math.sign(p.y) * Math.abs(p.y) ** 0.38 * scale, depth);
    }
    for (let i = 0; i < ring.length; i++) {
      const a = first + 1 + i;
      const b = first + 1 + ((i + 1) % ring.length);
      indices.push(first, a, b);
      for (let j = 0; j < 2; j++) {
        const offset = j * ring.length;
        indices.push(
          a + offset,
          a + offset + ring.length,
          b + offset,
          b + offset,
          a + offset + ring.length,
          b + offset + ring.length,
        );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(canvas), roughness: 0.56 });
  const controls = new THREE.Mesh(geometry, material);
  controls.receiveShadow = true;
  return controls;
}

export function wheelHubRing() {
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.056, 0.0032, 10, 32),
    new THREE.MeshStandardMaterial({ color: 0xcbd1d8, metalness: 0.88, roughness: 0.22, envMapIntensity: 1.35 }),
  );
  ring.position.set(0, -0.004, 0.021);
  ring.receiveShadow = true;
  return ring;
}

export function sunBand() {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(6, 12, 18, 0.42)');
  grad.addColorStop(0.45, 'rgba(8, 16, 24, 0.16)');
  grad.addColorStop(0.85, 'rgba(8, 16, 24, 0)');
  grad.addColorStop(1, 'rgba(8, 16, 24, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.BufferGeometry();
  const w = 0.82;
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([1.63, 1.56, -w, 1.63, 1.56, w, 1.79, 1.43, w, 1.79, 1.43, -w], 3),
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
  );
  mesh.renderOrder = 3;
  return mesh;
}
