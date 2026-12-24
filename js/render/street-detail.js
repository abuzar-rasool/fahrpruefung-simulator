import * as THREE from 'three';

function appendGeometry(target, source) {
  const g = source.index ? source.toNonIndexed() : source;
  const pos = g.getAttribute('position');
  const norm = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    target.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    target.norm.push(norm.getX(i), norm.getY(i), norm.getZ(i));
  }
  g.dispose();
}

function visorGeometry(yCenter) {
  const segs = 12;
  const rOut = 0.146;
  const rIn = 0.136;
  const xBack = -0.138;
  const pos = [];
  const norm = [];
  const pushTri = (a, b, c, nx, ny, nz) => {
    for (const corner of [a, b, c]) {
      pos.push(corner[0], corner[1], corner[2]);
      norm.push(nx, ny, nz);
    }
  };
  const arcStart = -Math.PI * 0.62;
  const arcEnd = Math.PI * 0.62;
  const tipX = (t) => xBack - 0.12 - 0.11 * Math.cos(t * 0.72);
  for (let i = 0; i < segs; i++) {
    const a0 = arcStart + ((arcEnd - arcStart) * i) / segs;
    const a1 = arcStart + ((arcEnd - arcStart) * (i + 1)) / segs;
    const s0 = Math.sin(a0);
    const c0 = Math.cos(a0);
    const s1 = Math.sin(a1);
    const c1 = Math.cos(a1);
    const x0 = tipX(a0);
    const x1 = tipX(a1);
    const oB0 = [xBack, yCenter + c0 * rOut, s0 * rOut];
    const oB1 = [xBack, yCenter + c1 * rOut, s1 * rOut];
    const oF0 = [x0, yCenter + c0 * rOut, s0 * rOut];
    const oF1 = [x1, yCenter + c1 * rOut, s1 * rOut];
    const iB0 = [xBack, yCenter + c0 * rIn, s0 * rIn];
    const iB1 = [xBack, yCenter + c1 * rIn, s1 * rIn];
    const iF0 = [x0, yCenter + c0 * rIn, s0 * rIn];
    const iF1 = [x1, yCenter + c1 * rIn, s1 * rIn];
    const am = (a0 + a1) * 0.5;
    const cm = Math.cos(am);
    const sm = Math.sin(am);
    pushTri(oB0, oF0, oF1, 0, cm, sm);
    pushTri(oB0, oF1, oB1, 0, cm, sm);
    pushTri(iB0, iF1, iF0, 0, -cm, -sm);
    pushTri(iB0, iB1, iF1, 0, -cm, -sm);
    pushTri(oF0, iF0, iF1, -1, 0, 0);
    pushTri(oF0, iF1, oF1, -1, 0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  return g;
}

export function signalHousingGeometry() {
  const acc = { pos: [], norm: [] };
  appendGeometry(acc, new THREE.BoxGeometry(0.28, 0.96, 0.36));
  const rim = new THREE.BoxGeometry(0.022, 0.99, 0.39);
  rim.translate(-0.132, 0, 0);
  appendGeometry(acc, rim);
  for (const y of [0.3, 0, -0.3]) appendGeometry(acc, visorGeometry(y));
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(acc.norm, 3));
  merged.computeBoundingSphere();
  return merged;
}
