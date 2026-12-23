import { Frustum, Matrix4, Sphere } from 'three';

export function noteInstanceBounds(mesh) {
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const matrix = new Matrix4();
  const bounds = (mesh.userData.instanceBounds ??= []);
  bounds.length = mesh.count;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    (bounds[i] ??= new Sphere()).copy(g.boundingSphere).applyMatrix4(matrix);
  }
}

export function mirrorBatches() {
  const view = new Frustum();
  const matrix = new Matrix4();
  const bound = new Sphere();
  const groups = new WeakMap();
  const live = [];
  const saved = new WeakMap();
  const changed = new Set();
  function batch(mesh) {
    if (!mesh.visible || !mesh.count) return;
    const attr = mesh.instanceMatrix;
    let group = groups.get(attr);
    if (!group) {
      group = { members: [], indices: new Uint32Array(attr.count), count: 0 };
      groups.set(attr, group);
    }
    if (!group.members.length) {
      live.push(group);
      group.count = group.total = mesh.count;
    }
    group.members.push(mesh);
  }
  function hideUnseen(mesh, hidden) {
    if (!mesh?.visible) return;
    if (!mesh.userData.instanceBounds) noteInstanceBounds(mesh);
    for (const sphere of mesh.userData.instanceBounds) if (view.intersectsSphere(sphere)) return;
    mesh.visible = false;
    hidden.push(mesh);
  }
  function restrict(attr, indices, count) {
    if (!attr) return;
    const a = attr.array;
    const n = attr.itemSize;
    let backup = saved.get(attr);
    if (!backup) {
      backup = new Float32Array(a.length);
      saved.set(attr, backup);
    }
    backup.set(a.subarray(0, count * n));
    changed.add(attr);
    for (let i = 0; i < count; i++) {
      const j = indices[i];
      if (i !== j) a.copyWithin(i * n, j * n, (j + 1) * n);
    }
    mark(attr, count);
  }
  function mark(attr, count) {
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, count * attr.itemSize);
    attr.needsUpdate = true;
  }
  function restore(attr, count, total) {
    if (!changed.delete(attr)) return;
    attr.array.set(saved.get(attr).subarray(0, count * attr.itemSize));
    mark(attr, total);
  }
  function select(group) {
    const mesh = group.members.find((m) => !m.userData.source) || group.members[0];
    const { total } = group;
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    let n = 0;
    for (let i = 0; i < total; i++) {
      mesh.getMatrixAt(i, matrix);
      bound.copy(g.boundingSphere).applyMatrix4(matrix);
      bound.radius += 0.35;
      if (view.intersectsSphere(bound)) group.indices[n++] = i;
    }
    group.count = n;
    if (n === total) return;
    const repack = n > 0 && group.indices[n - 1] !== n - 1;
    if (repack) restrict(mesh.instanceMatrix, group.indices, n);
    for (const m of group.members) {
      if (repack) restrict(m.instanceColor, group.indices, n);
      m.visible = !!n;
      m.count = n;
    }
  }
  function reset(group) {
    const { count, total, members } = group;
    if (count !== total) {
      restore(members[0].instanceMatrix, count, total);
      for (const m of members) {
        restore(m.instanceColor, count, total);
        m.visible = true;
        m.count = total;
      }
    }
    members.length = 0;
  }
  return (cam, traffic, trees, render, extras = []) => {
    cam.updateWorldMatrix(true, false);
    view.setFromProjectionMatrix(
      matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    );
    const hidden = [];
    try {
      for (const m of traffic) batch(m);
      for (const v of trees.vars) {
        batch(v.leaf);
        batch(v.wood);
        batch(v.wood1);
      }
      if (trees.detail) for (const mesh of trees.detail.meshes) batch(mesh);
      for (const group of live) select(group);
      for (const mesh of extras) hideUnseen(mesh, hidden);
      render();
    } finally {
      for (const group of live) reset(group);
      live.length = 0;
      for (const mesh of hidden) mesh.visible = true;
    }
  };
}
