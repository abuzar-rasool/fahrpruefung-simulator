import * as THREE from 'three';

export function transitDetails(add, letters) {
  const box = new THREE.BoxGeometry();
  const color = new THREE.Color();
  const gray = 0x788791;
  const seal = 0x111921;
  const chrome = 0xd1dadf;
  const stripe = 0x087576;
  const pos = [];
  const normals = [];
  const colors = [];
  const indices = [];
  function part(hex, x, y, z, w, h, d, tilt = 0) {
    const start = pos.length / 3;
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    const { position, normal } = box.attributes;
    color.setHex(hex);
    for (let i = 0; i < position.count; i++) {
      const py = position.getY(i) * h;
      const pz = position.getZ(i) * d;
      const ny = normal.getY(i);
      const nz = normal.getZ(i);
      pos.push(x + position.getX(i) * w, y + c * py - s * pz, z + s * py + c * pz);
      normals.push(normal.getX(i), c * ny - s * nz, s * ny + c * nz);
      colors.push(color.r, color.g, color.b);
    }
    for (const index of box.index.array) indices.push(index + start);
  }
  function finish(key) {
    const g = new THREE.BufferGeometry();
    g.setIndex(indices.slice());
    for (const [name, data] of Object.entries({ position: pos, normal: normals, color: colors })) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, 3));
      data.length = 0;
    }
    indices.length = 0;
    add(key, g, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.22, roughness: 0.37 }), false, 4);
  }
  for (const side of [-1, 1]) {
    for (const x of [-5.45, -3.6, -2, -0.05, 1.42, 2.83, 4.14, 5.48])
      part(seal, x, 1.87, side * 1.23, 0.06, 1.58, 0.026);
    part(seal, 0, 2.66, side * 1.25, 11.23, 0.055, 0.018);
    part(stripe, 0, 2.75, side * 1.25, 11.23, 0.115, 0.016);
    for (const [x, w] of [
      [-5.3, 0.75],
      [-1.28, 1.45],
      [1.92, 0.91],
      [3.95, 0.47],
    ]) {
      part(stripe, x, 0.66, side * 1.25, w, 0.42, 0.012);
      part(gray, x, 0.93, side * 1.25, w, 0.024, 0.016);
    }
    part(seal, 5.736, 1.85, side * 1.139, 0.017, 1.6, 0.068);
    part(gray, 5.768, 1.18, side * 0.52, 0.028, 0.027, 0.82, -0.22);
    part(seal, 5.775, 1.27, side * 0.47, 0.026, 0.034, 0.94, -0.07);
    part(seal, 5.785, 0.73, side * 0.87, 0.014, 0.256, 0.5);
    for (const z of [0.775, 0.96]) {
      part(gray, 5.795, 0.734, side * z, 0.014, 0.145, 0.156);
      part(chrome, 5.804, 0.751, side * z, 0.013, 0.083, 0.114);
    }
    part(chrome, 5.81, 0.62, side * 0.87, 0.01, 0.022, 0.44);
    part(seal, 5.81, 0.43, side * 0.93, 0.02, 0.08, 0.18);
    part(chrome, 5.826, 0.43, side * 0.93, 0.016, 0.05, 0.11);
  }
  part(seal, 5.74, 1.08, 0, 0.032, 0.076, 2.32);
  part(stripe, 5.755, 0.948, 0, 0.022, 0.158, 2.32);
  part(seal, 5.769, 0.703, 0, 0.024, 0.27, 1.19);
  for (let i = 0; i < 5; i++) part(gray, 5.784, 0.605 + i * 0.049, 0, 0.012, 0.015, 1.12);
  part(chrome, 5.8, 0.723, 0, 0.02, 0.107, 0.107, Math.PI / 4);
  part(stripe, 5.817, 0.723, 0, 0.019, 0.077, 0.077, Math.PI / 4);
  part(seal, 4.8, 1.47, 1.293, 1.12, 2.32, 0.02);
  part(0x465059, 4.8, 0.418, 1.318, 1.03, 0.12, 0.035);
  part(0xffc539, 4.8, 0.48, 1.338, 1.03, 0.035, 0.015);
  for (const x of [4.38, 5.22]) part(0xffc539, x, 1.48, 1.32, 0.036, 1.76, 0.032);
  finish('busFittings');
  part(seal, 0, 0, 0, 0.55, 2.29, 0.038);
  part(0x243849, 0, 0.03, 0.022, 0.47, 2.05, 0.016);
  part(gray, 0, -0.395, 0.032, 0.49, 0.024, 0.01);
  finish('busDoor');
  box.dispose();

  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0a1014';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#ffbc45';
  g.font = 'bold 102px monospace';
  g.fillText('  1  Stadtmitte', 32, 107, 930);
  g.fillStyle = '#17160da6';
  for (let x = 0; x < 1024; x += 6) g.fillRect(x, 0, 1.5, 138);
  for (let y = 0; y < 138; y += 6) g.fillRect(0, y, 1024, 1.5);
  g.fillStyle = '#dddeda';
  g.fillRect(0, 144, 512, 112);
  g.fillStyle = '#16357d';
  g.fillRect(0, 144, 48, 112);
  g.fillStyle = 'white';
  g.font = 'bold 33px Arial';
  g.fillText('D', 12, 244);
  g.fillStyle = '#14191b';
  g.font = 'bold 86px Arial';
  g.fillText(letters + ' · GL 217', 61, 231, 439);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const geo = new THREE.BufferGeometry();
  const uv = [];
  function decal(x, y, w, h, u, v0, v1) {
    const i = pos.length / 3;
    pos.push(x, y - h / 2, w / 2, x, y - h / 2, -w / 2, x, y + h / 2, -w / 2, x, y + h / 2, w / 2);
    uv.push(0, v0, u, v0, u, v1, 0, v1);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  decal(5.777, 2.51, 1.88, 0.25, 1, 0.46, 1);
  decal(5.817, 0.435, 0.52, 0.113, 0.5, 0, 0.435);
  decal(-5.826, 0.49, -0.52, 0.113, 0.5, 0, 0.435);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  add('busDisplay', geo, new THREE.MeshBasicMaterial({ map: texture }), false, 2);
}
