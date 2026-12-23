import * as THREE from 'three';

function workshop() {
  const pos = [];
  const colors = [];
  const indices = [];
  const normals = [];
  const cube = new THREE.BoxGeometry();
  const cylinders = new Map();
  const tint = new THREE.Color();
  const v = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const at = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const rot = new THREE.Quaternion();
  function stamp(shape, hex, x, y, z, w, h, d, q) {
    const start = pos.length / 3;
    const { position, normal } = shape.attributes;
    tint.setHex(hex);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).set(v.x * w, v.y * h, v.z * d);
      if (q) v.applyQuaternion(q);
      pos.push(v.x + x, v.y + y, v.z + z);
      v.fromBufferAttribute(normal, i);
      if (q) v.applyQuaternion(q);
      normals.push(v.x, v.y, v.z);
      colors.push(tint.r, tint.g, tint.b);
    }
    for (const i of shape.index.array) indices.push(i + start);
  }
  function box(hex, x, y, z, w, h, d, angle = 0) {
    stamp(cube, hex, x, y, z, w, h, d, angle ? rot.setFromAxisAngle(axis.set(1, 0, 0), angle) : null);
  }
  function bar(hex, r, a, b, n = 8) {
    if (!cylinders.has(n)) cylinders.set(n, new THREE.CylinderGeometry(1, 1, 1, n));
    axis.fromArray(b).sub(at.fromArray(a));
    const h = axis.length();
    at.addScaledVector(axis, 0.5);
    stamp(cylinders.get(n), hex, at.x, at.y, at.z, r, h, r, rot.setFromUnitVectors(up, axis.normalize()));
  }
  function arc(hex, r, x, y, z, rx, ry, a, b, n) {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: n + 1 }, (_, i) => {
        const t = a + ((b - a) * i) / n;
        return new THREE.Vector3(x + rx * Math.cos(t), y + ry * Math.sin(t), z);
      }),
      Math.abs(b - a - 2 * Math.PI) < 1e-5,
    );
    if (curve.closed) curve.points.pop();
    const tube = new THREE.TubeGeometry(curve, n, r, 6, curve.closed);
    stamp(tube, hex, 0, 0, 0, 1, 1, 1);
    tube.dispose();
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setIndex(indices.slice());
    for (const [name, data] of Object.entries({ position: pos, normal: normals, color: colors })) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, 3));
      data.length = 0;
    }
    indices.length = 0;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
  return { box, bar, arc, finish };
}
const steel = 0x9ca6ad;
const dark = 0x263336;
const rubber = 0x161a1c;
const white = 0xe3e6dc;
const amber = 0xe99624;
const pi = Math.PI;
function rack({ box, bar, arc, finish }) {
  for (const x of [-1, 0, 1]) {
    for (const sign of [-1, 1]) {
      const u = x + sign * 0.345;
      bar(steel, 0.028, [u, 0, 0], [u, 0.64, 0], 12);
      bar(dark, 0.076, [u, 0, 0], [u, 0.018, 0], 12);
      bar(steel, 0.043, [u, 0.018, 0], [u, 0.058, 0]);
      for (const i of [-1, 1]) bar(steel, 0.009, [u + i * 0.055, 0.018, 0], [u + i * 0.055, 0.028, 0], 6);
      for (const h of [0.48, 0.569]) bar(white, 0.029, [u, h, 0], [u, h + 0.026, 0]);
      bar(0x146565, 0.03, [u, 0.506, 0], [u, 0.569, 0]);
    }
    arc(steel, 0.028, x, 0.64, 0, 0.345, 0.2, 0, pi, 18);
    bar(steel, 0.019, [x - 0.345, 0.325, 0], [x + 0.345, 0.325, 0]);
    box(0x136971, x, 0.663, 0, 0.35, 0.2, 0.017);
    for (const z of [-0.01, 0.01]) {
      for (const s of [-1, 1]) arc(white, 0.006, x + s * 0.08, 0.636, z, 0.047, 0.047, 0, 2 * pi, 14);
      const a = [x - 0.08, 0.636, z];
      const b = [x - 0.024, 0.698, z];
      const c = [x, 0.636, z];
      const d = [x + 0.047, 0.695, z];
      for (const [u, v] of [
        [a, b],
        [a, c],
        [b, c],
        [b, d],
        [c, d],
        [
          [x + 0.03, 0.729, z],
          [x + 0.08, 0.636, z],
        ],
        [
          [x - 0.052, 0.708, z],
          [x - 0.011, 0.708, z],
        ],
      ])
        bar(white, 0.006, u, v, 5);
    }
  }
  return finish();
}
function bike({ box, bar, arc, finish }) {
  const frame = 0x268481;
  for (const x of [-0.52, 0.52]) {
    const hub = [x, 0.35, 0];
    arc(rubber, 0.024, ...hub, 0.326, 0.326, 0, 2 * pi, 36);
    arc(steel, 0.012, ...hub, 0.3, 0.3, 0, 2 * pi, 32);
    arc(dark, 0.016, ...hub, 0.37, 0.37, 0.5, 2.95, 18);
    bar(steel, 0.037, [x, 0.35, -0.068], [x, 0.35, 0.068]);
    for (let i = 0; i < 20; i++) {
      const t = (i * pi) / 10;
      bar(steel, 0.0025, [x, 0.35, i % 2 ? 0.035 : -0.035], [x + 0.3 * Math.cos(t), 0.35 + 0.3 * Math.sin(t), 0], 3);
    }
    box(amber, x + 0.21, 0.35, 0, 0.065, 0.024, 0.022);
  }
  const seat = [-0.174, 0.8, 0];
  const fork = [0.393, 0.84, 0];
  const crank = [0, 0.32, 0];
  bar(frame, 0.023, seat, crank);
  bar(frame, 0.031, crank, [0.42, 0.737, 0]);
  bar(frame, 0.019, seat, fork);
  bar(frame, 0.025, fork, [0.42, 0.737, 0]);
  for (const sd of [-1, 1]) {
    const rear = [-0.52, 0.35, 0.053 * sd];
    bar(frame, 0.012, rear, crank);
    bar(frame, 0.012, rear, seat);
    bar(frame, 0.015, [0.52, 0.35, sd * 0.058], [0.42, 0.737, 0]);
    bar(steel, 0.009, rear, [-0.63, 0.769, sd * 0.062]);
    bar(steel, 0.017, [0, 0.32, sd * 0.09], [0.114 * sd, 0.32 + 0.106 * sd, sd * 0.09]);
    box(rubber, 0.114 * sd, 0.32 + 0.106 * sd, sd * 0.146, 0.09, 0.025, 0.115);
    bar(steel, 0.016, [0.4, 1.02, 0], [0.324, 1.04, sd * 0.3]);
    bar(rubber, 0.022, [0.354, 1.033, sd * 0.18], [0.324, 1.04, sd * 0.3]);
  }
  bar(steel, 0.019, fork, [0.4, 1.02, 0]);
  bar(steel, 0.017, seat, [-0.209, 0.921, 0]);
  bar(0x673c29, 0.048, [-0.29, 0.934, 0], [-0.137, 0.934, 0], 12);
  box(0x673c29, -0.253, 0.928, 0, 0.12, 0.055, 0.148);
  arc(steel, 0.012, 0, 0.32, 0.08, 0.095, 0.095, 0, 2 * pi, 18);
  for (const s of [-1, 1]) bar(rubber, 0.006, [0, 0.32 + s * 0.095, 0.08], [-0.52, 0.35 + s * 0.036, 0.08]);
  box(dark, -0.552, 0.77, 0, 0.414, 0.025, 0.153);
  box(0xc52023, -0.767, 0.759, 0, 0.026, 0.046, 0.08);
  bar(white, 0.04, [0.45, 0.843, 0], [0.529, 0.843, 0]);
  return finish();
}
function bench({ box, bar, finish }) {
  for (const x of [-0.71, 0.71]) {
    for (const s of [-1, 1]) {
      box(dark, x, 0.022, s * 0.207, 0.14, 0.044, 0.133);
      bar(dark, 0.033, [x, 0.04, s * 0.207], [x, 0.413, s * 0.129]);
      bar(dark, 0.022, [x, 0.419, s * 0.153], [x, 0.653, s * 0.153]);
    }
    box(dark, x, 0.403, 0, 0.08, 0.058, 0.51);
    bar(dark, 0.025, [x, 0.653, -0.153], [x, 0.653, 0.153]);
    bar(dark, 0.033, [x, 0.394, -0.212], [x, 0.894, -0.319]);
  }
  const woods = [0x986039, 0xb57948, 0xa46c42, 0x966037, 0xb37846];
  for (let i = 0; i < 8; i++) {
    const back = i >= 5;
    const y = back ? 0.605 + (i - 5) * 0.119 : 0.459;
    const z = back ? -0.207 - (i - 5) * 0.026 : 0.203 - i * 0.102;
    box(woods[i % 5], 0, y, z, 1.9, back ? 0.102 : 0.05, back ? 0.046 : 0.089, back ? -0.214 : 0);
    for (const x of [-0.71, 0.71]) bar(steel, 0.009, [x, y, z], [x, y + (back ? 0 : 0.027), z + (back ? 0.026 : 0)], 6);
  }
  return finish();
}
function bin({ bar, box, finish }) {
  const ring = (color, r, y, h) => bar(color, r, [0, y, 0], [0, y + h, 0], 24);
  ring(dark, 0.21, 0, 0.09);
  ring(0x38494c, 0.24, 0.09, 0.64);
  for (let i = 0; i < 24; i++) {
    const x = 0.242 * Math.cos((i * pi) / 12);
    const z = 0.242 * Math.sin((i * pi) / 12);
    bar(0x667376, 0.01, [x, 0.145, z], [x, 0.68, z], 5);
  }
  ring(amber, 0.251, 0.69, 0.057);
  ring(rubber, 0.234, 0.747, 0.013);
  for (const s of [-1, 1]) box(dark, s * 0.21, 0.845, 0, 0.052, 0.21, 0.067);
  ring(dark, 0.266, 0.933, 0.043);
  ring(steel, 0.246, 0.976, 0.015);
  ring(dark, 0.098, 0.99, 0.009);
  return finish();
}
function bollard({ bar, finish }) {
  const ring = (color, r, y, h) => bar(color, r, [0, y, 0], [0, y + h, 0], 16);
  ring(dark, 0.103, 0, 0.029);
  ring(steel, 0.079, 0.029, 0.051);
  ring(dark, 0.064, 0.08, 0.785);
  ring(white, 0.065, 0.675, 0.046);
  ring(white, 0.065, 0.739, 0.046);
  ring(steel, 0.068, 0.855, 0.032);
  ring(dark, 0.056, 0.887, 0.014);
  return finish();
}
function stop({ bar, box, finish }) {
  const green = 0x116c42;
  const yellow = 0xffd12a;
  bar(dark, 0.072, [0, 0, 0], [0, 0.12, 0]);
  bar(steel, 0.038, [0, 0, 0], [0, 2.77, 0], 12);
  bar(green, 0.345, [0, 2.53, -0.05], [0, 2.53, 0.05], 36);
  bar(yellow, 0.303, [0, 2.53, -0.06], [0, 2.53, 0.06], 36);
  for (const s of [-1, 1]) box(green, s * 0.107, 2.53, 0, 0.061, 0.38, 0.13);
  box(green, 0, 2.53, 0, 0.21, 0.057, 0.13);
  box(dark, 0, 1.56, 0, 0.46, 0.79, 0.09);
  box(white, 0, 1.56, 0, 0.415, 0.74, 0.096);
  box(green, 0, 1.866, 0, 0.414, 0.105, 0.1);
  for (let i = 0; i < 14; i++) box(i % 4 ? steel : dark, 0, 1.77 - i * 0.041, 0, 0.365, 0.01, 0.102);
  return finish();
}
export function cycleModels() {
  const kit = workshop();
  const { box, bar, arc, finish } = kit;
  const crank = [-0.05, 0.3, 0];
  const saddle = [-0.215, 0.88, 0];
  const headTop = [0.392, 0.93, 0];
  const headLow = [0.436, 0.74, 0];
  bar(white, 0.019, crank, saddle, 12);
  bar(white, 0.021, crank, headLow, 12);
  bar(white, 0.017, [-0.2, 0.83, 0], headTop, 12);
  bar(white, 0.024, headTop, headLow, 12);
  for (const sd of [-1, 1]) {
    const rear = [-0.53, 0.34, sd * 0.055];
    bar(white, 0.0095, rear, [-0.07, 0.3, sd * 0.03]);
    bar(white, 0.0085, rear, [-0.2, 0.82, sd * 0.016]);
    bar(white, 0.013, [0.53, 0.34, sd * 0.05], [0.458, 0.64, sd * 0.045]);
    bar(white, 0.015, [0.458, 0.64, sd * 0.045], [0.434, 0.72, sd * 0.02]);
  }
  const frame = finish();
  for (const x of [-0.53, 0.53]) arc(dark, 0.017, x, 0.34, 0, 0.366, 0.366, x < 0 ? 0.55 : 0.5, 2.6, 16);
  bar(steel, 0.014, saddle, [-0.235, 0.95, 0]);
  bar(rubber, 0.045, [-0.33, 0.968, 0], [-0.13, 0.975, 0], 12);
  box(rubber, -0.3, 0.965, 0, 0.12, 0.05, 0.16);
  bar(steel, 0.014, headTop, [0.372, 1.05, 0]);
  for (const sd of [-1, 1]) {
    bar(steel, 0.011, [0.372, 1.05, 0], [0.385, 1.07, sd * 0.14]);
    bar(steel, 0.011, [0.385, 1.07, sd * 0.14], [0.325, 1.06, sd * 0.3]);
    bar(rubber, 0.017, [0.355, 1.065, sd * 0.2], [0.325, 1.06, sd * 0.31]);
    bar(steel, 0.006, [0.4, 1.045, sd * 0.13], [0.36, 1.035, sd * 0.26], 5);
    bar(steel, 0.006, [-0.53, 0.35, sd * 0.06], [-0.5, 0.72, sd * 0.065], 5);
    bar(steel, 0.006, [-0.72, 0.73, sd * 0.065], [-0.24, 0.73, sd * 0.065], 5);
  }
  for (let i = 0; i < 4; i++) bar(steel, 0.005, [-0.3 - i * 0.13, 0.73, -0.065], [-0.3 - i * 0.13, 0.73, 0.065], 5);
  for (const sd of [-1, 1]) bar(rubber, 0.005, [-0.05, 0.3 + sd * 0.085, 0.055], [-0.53, 0.34 + sd * 0.035, 0.055], 5);
  box(0xc52023, -0.735, 0.72, 0, 0.022, 0.045, 0.075);
  bar(white, 0.034, [0.44, 0.92, 0], [0.5, 0.92, 0], 12);
  const gear = finish();
  arc(rubber, 0.019, 0, 0, 0, 0.32, 0.32, 0, 2 * pi, 32);
  arc(steel, 0.01, 0, 0, 0, 0.297, 0.297, 0, 2 * pi, 28);
  bar(steel, 0.026, [0, 0, -0.05], [0, 0, 0.05], 10);
  for (let i = 0; i < 18; i++) {
    const t = (i * pi) / 9;
    bar(steel, 0.0022, [0, 0, i % 2 ? 0.03 : -0.03], [0.295 * Math.cos(t), 0.295 * Math.sin(t), 0], 3);
  }
  for (const t of [0.4, 3.55]) box(amber, 0.21 * Math.cos(t), 0.21 * Math.sin(t), 0, 0.05, 0.05, 0.014);
  const wheel = finish();
  arc(steel, 0.008, 0, 0, 0.055, 0.085, 0.085, 0, 2 * pi, 18);
  for (const sd of [-1, 1]) {
    bar(steel, 0.011, [0, 0, 0], [0, 0, sd * 0.085]);
    bar(steel, 0.011, [0, 0, sd * 0.085], [sd * 0.17, 0, sd * 0.085]);
    box(rubber, sd * 0.17, 0, sd * 0.13, 0.085, 0.022, 0.09);
  }
  return { frame, gear, wheel, pedals: finish() };
}
export function furnitureModels() {
  const kit = workshop();
  return {
    haltestelle: stop(kit),
    bikerack: rack(kit),
    bicycle: bike(kit),
    bench: bench(kit),
    bin: bin(kit),
    bollard: bollard(kit),
  };
}
