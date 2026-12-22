import { Color, Frustum, InstancedMesh, Matrix4, Mesh, Sphere, Vector3 } from 'three';

const sphere = new Sphere();
const transform = new Matrix4();

function range(name) {
  if (/bikerack|bicycle|bollard/.test(name)) return 70;
  if (/planter|wheeliebin|satdish|treeguard|bench|_bin/.test(name)) return 92;
  if (/balcony/.test(name)) return 110;
  if (/fence|hedge/.test(name)) return 165;
  return 340;
}

export function mirrorTurn(frame, count, relaxed) {
  if (!count || (relaxed && frame % 2)) return -1;
  return (relaxed ? frame / 2 : frame) % count;
}

export function instanceSource(mesh) {
  const geo = mesh.geometry;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const bounds = new Float32Array(mesh.count * 4);
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, transform);
    sphere.copy(geo.boundingSphere).applyMatrix4(transform);
    sphere.center.toArray(bounds, i * 4);
    bounds[i * 4 + 3] = sphere.radius;
  }
  return {
    mesh,
    bounds,
    matrices: mesh.instanceMatrix.array.slice(0, mesh.count * 16),
    colors: mesh.instanceColor.array.slice(0, mesh.count * 3),
    range: range(mesh.name),
  };
}

function upload(attribute, n) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, n * attribute.itemSize);
  attribute.needsUpdate = true;
}

export function selectInstances(source, frustum, eye) {
  const { mesh, bounds, matrices, colors, range } = source;
  const matrix = mesh.instanceMatrix.array;
  const rgb = mesh.instanceColor.array;
  let n = 0;
  for (let i = 0, j = 0; i < bounds.length; i += 4, j++) {
    const dx = bounds[i] - eye.x;
    const dz = bounds[i + 2] - eye.z;
    const d2 = dx * dx + dz * dz;
    const radius = bounds[i + 3];
    if (d2 > (range + radius) ** 2) continue;
    if (!mesh.castShadow || d2 > (38 + radius) ** 2) {
      sphere.center.fromArray(bounds, i);
      sphere.radius = radius + 6 + Math.sqrt(d2) * 0.07;
      if (!frustum.intersectsSphere(sphere)) continue;
    }
    for (let k = 0; k < 16; k++) matrix[n * 16 + k] = matrices[j * 16 + k];
    for (let k = 0; k < 3; k++) rgb[n * 3 + k] = colors[j * 3 + k];
    n++;
  }
  mesh.count = n;
  mesh.visible = !!n;
  if (n) {
    upload(mesh.instanceMatrix, n);
    upload(mesh.instanceColor, n);
    mesh.computeBoundingSphere();
  }
  return n;
}

const forward = new Vector3();
const frustum = new Frustum();
export function showProps(props, camera, eye) {
  if (!props.batches) return;
  camera.getWorldDirection(forward);
  const last = props.last;
  if (
    last &&
    last.eye.distanceToSquared(eye) < 16 &&
    last.forward.dot(forward) > 0.9985 &&
    last.projection.equals(camera.projectionMatrix)
  )
    return;
  const state = (props.last ??= { eye: new Vector3(), forward: new Vector3(), projection: new Matrix4() });
  state.eye.copy(eye);
  state.forward.copy(forward);
  state.projection.copy(camera.projectionMatrix);
  frustum.setFromProjectionMatrix(
    transform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    camera.coordinateSystem,
  );
  props.visible = 0;
  for (const batch of props.batches) props.visible += selectInstances(batch, frustum, eye);
}

const LOW_GPU_RE =
  /swiftshader|llvmpipe|software|intel.*(hd|uhd|gen-?(7|8|9|11)\b)|mali-g5|adreno\s*[45]|adreno\s*61|mesa/i;

export function adapterName(info) {
  return ['vendor', 'architecture', 'device', 'description']
    .map((key) => info?.[key])
    .filter(Boolean)
    .join(' ');
}

export function detectGraphicsTier({ opt = 'auto', cores = 8, memory = 8, rendererName = '' } = {}) {
  if (opt === 'low') return 'low';
  if (opt === 'high') return 'standard';
  if (cores && cores <= 4) return 'low';
  if (memory && memory <= 4) return 'low';
  if (rendererName && LOW_GPU_RE.test(rendererName)) return 'low';
  return 'standard';
}

const WORTHWHILE = 0.93;
const RETRY = { first: 20000, most: 160000 };
export function frameBudget() {
  let start = 0;
  let frames = 0;
  let pressure = 0;
  let previous = 0;
  let trial = null;
  let blockedUntil = 0;
  let patience = RETRY.first;
  let raised = null;
  let ceiling = Infinity;
  let ceilingUntil = 0;
  let climbPause = RETRY.first;
  return (now, ratio, max, minRatio = 0.85) => {
    const gap = now - previous;
    previous = now;
    if (!start || gap > 350 || now - start > 2500) {
      pressure = 0;
      start = now;
      frames = 0;
      const from = trial?.from ?? ratio;
      trial = null;
      return Math.min(max, from);
    }
    frames++;
    if (now - start < 1200) return ratio;
    const ms = (now - start) / frames;
    frames = 0;
    start = now;
    if (trial) {
      const { from, before } = trial;
      if (ms > 22 && ratio > minRatio) return minRatio;
      trial = null;
      if (ms > 22 && ms > before * WORTHWHILE) {
        pressure = 0;
        blockedUntil = now + patience;
        patience = Math.min(RETRY.most, patience * 2);
        return Math.min(max, from);
      }
    }
    pressure = ms > 22 ? Math.max(1, pressure + 1) : ms < 17.5 ? Math.min(-1, pressure - 1) : 0;
    if (pressure >= 2 && ratio > minRatio && now >= blockedUntil) {
      pressure = 0;
      if (raised && now - raised.at < 12000) {
        ceiling = raised.from;
        ceilingUntil = now + climbPause;
        climbPause = Math.min(RETRY.most, climbPause * 2);
        raised = null;
        return Math.max(minRatio, Math.min(ratio, ceiling));
      }
      trial = { from: ratio, before: ms };
      return Math.max(minRatio, ratio - 0.2);
    }
    if (now >= ceilingUntil) ceiling = Infinity;
    if (pressure <= -8 && ratio < Math.min(max, ceiling)) {
      pressure = 0;
      raised = { from: ratio, at: now };
      return Math.min(max, ratio + 0.1);
    }
    return ratio;
  };
}

export function qualityPressure() {
  let start = 0;
  let frames = 0;
  let streak = 0;
  let previous = 0;
  let level = 0;
  return (now) => {
    const gap = now - previous;
    previous = now;
    if (!start || gap > 350 || now - start > 2500) {
      streak = 0;
      start = now;
      frames = 0;
      return level;
    }
    frames++;
    if (now - start < 1500) return level;
    const ms = (now - start) / frames;
    frames = 0;
    start = now;
    streak = ms > 24 ? Math.max(1, streak + 1) : ms < 17.5 ? Math.min(-1, streak - 1) : 0;
    if (streak >= 2 && level < 2) {
      streak = 0;
      level++;
    } else if (streak <= -6 && level > 0) {
      streak = 0;
      level--;
    }
    return level;
  };
}

function standIn(mesh) {
  let twin;
  if (mesh.isInstancedMesh) {
    twin = new InstancedMesh(mesh.geometry, mesh.material, mesh.instanceMatrix.count);
    if (mesh.instanceColor) twin.setColorAt(0, new Color(1, 1, 1));
    twin.setMatrixAt(0, new Matrix4().makeScale(0, 0, 0));
    twin.count = 1;
  } else {
    twin = new Mesh(mesh.geometry, mesh.material);
    twin.scale.setScalar(0);
  }
  twin.name = 'warm';
  twin.castShadow = mesh.castShadow;
  twin.receiveShadow = mesh.receiveShadow;
  twin.renderOrder = mesh.renderOrder;
  twin.layers.mask = mesh.layers.mask;
  twin.frustumCulled = false;
  return twin;
}

export function warmStandIns(scene) {
  const kinds = new Map();
  scene.traverse((mesh) => {
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.isSkinnedMesh || mesh.morphTargetInfluences?.length)
      return;
    const size = mesh.isInstancedMesh ? mesh.instanceMatrix.count : 0;
    const kind = `${mesh.material.uuid}|${size}|${!!mesh.instanceColor}|${Object.keys(mesh.geometry.attributes)}`;
    if (!kinds.has(kind)) kinds.set(kind, mesh);
  });
  const twins = [...kinds.values()].map(standIn);
  if (twins.length) scene.add(...twins);
  for (const twin of twins) twin.updateMatrixWorld(true);
  return () => {
    scene.remove(...twins);
    for (const twin of twins) if (twin.isInstancedMesh) twin.dispose();
  };
}

export function trafficVisibility() {
  const views = [];
  const bounds = new Sphere();
  let active = 0;
  function add(camera) {
    camera.updateWorldMatrix(true, false);
    const view = (views[active++] ??= new Frustum());
    view.setFromProjectionMatrix(
      transform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
    );
  }
  function visible(vehicle, height, d2) {
    if (d2 < 42 * 42) return true;
    bounds.center.set(vehicle.x, height + 1.4, vehicle.z);
    bounds.radius = Math.max(2, (vehicle.len || 5) * 0.5 + 2);
    for (let i = 0; i < active; i++) if (views[i].intersectsSphere(bounds)) return true;
    return false;
  }
  return (camera, mirrors) => {
    active = 0;
    add(camera);
    if (mirrors) for (const m of mirrors) add(m.cam);
    return visible;
  };
}

export function staticInstanceCells(mesh, range, size = 80) {
  const groups = new Map();
  const geometry = mesh.geometry;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, transform);
    sphere.copy(geometry.boundingSphere).applyMatrix4(transform);
    const { x, z } = sphere.center;
    const key = Math.floor(x / size) + ',' + Math.floor(z / size);
    let cell = groups.get(key);
    if (!cell) {
      cell = { bound: new Sphere(), indices: [], active: false };
      groups.set(key, cell);
    }
    cell.bound.union(sphere);
    cell.indices.push(i);
  }
  const matrix = mesh.instanceMatrix;
  const color = mesh.instanceColor;
  function pack(attribute, indices) {
    const n = attribute.itemSize;
    const data = new Float32Array(indices.length * n);
    for (let i = 0; i < indices.length; i++) {
      const start = n * indices[i];
      for (let j = 0; j < n; j++) data[n * i + j] = attribute.array[start + j];
    }
    return data;
  }
  const cells = Array.from(groups.values(), ({ bound, indices }) => ({
    bound,
    matrices: pack(matrix, indices),
    colors: color && pack(color, indices),
    active: false,
  }));
  mesh.count = 0;
  mesh.visible = false;
  mesh.boundingSphere = new Sphere();
  return (eye, views) => {
    let changed = false;
    for (const cell of cells) {
      const { center, radius } = cell.bound;
      const d2 = (center.x - eye.x) ** 2 + (center.z - eye.z) ** 2;
      const active =
        d2 <= (range + radius) ** 2 &&
        ((mesh.castShadow && d2 < (150 + radius) ** 2) || views.some((f) => f.intersectsSphere(cell.bound)));
      if (active !== cell.active) {
        changed = true;
        cell.active = active;
      }
    }
    if (!changed) return;
    let n = 0;
    mesh.boundingSphere.makeEmpty();
    for (const cell of cells)
      if (cell.active) {
        matrix.array.set(cell.matrices, n * 16);
        if (color) color.array.set(cell.colors, n * 3);
        mesh.boundingSphere.union(cell.bound);
        n += cell.matrices.length / 16;
      }
    mesh.count = n;
    mesh.visible = !!n;
    if (n) {
      upload(matrix, n);
      if (color) upload(color, n);
    }
  };
}

export function fixedFrustum(mesh, box) {
  mesh.intersectsFrustum = (view) => view.intersectsBox(box);
}
