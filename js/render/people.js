import * as THREE from 'three';
import { TAU, clamp, smooth01 } from '../core/util.js';

function shape() {
  const pos = [];
  const colors = [];
  const indices = [];
  const color = new THREE.Color();
  function section(rows, tint = 0xffffff, z = 0, sides = 10) {
    color.setHex(tint);
    for (const [j, [y, rx, rz, x = 0, light = 1]] of rows.entries()) {
      const start = pos.length / 3;
      for (let i = 0; i < sides; i++) {
        const angle = (i * TAU) / sides;
        pos.push(x + rx * Math.cos(angle), y, z + rz * Math.sin(angle));
        colors.push(color.r * light, color.g * light, color.b * light);
        if (!j) continue;
        const a = start + i;
        const b = start + ((i + 1) % sides);
        indices.push(a - sides, a, b, b, b - sides, a - sides);
      }
    }
  }
  function oval(hex, x, y, z, rx, ry, rz, n = 8) {
    section(
      [-1, -0.65, 0, 0.65, 1].map((f) => {
        const r = Math.sqrt(1 - f * f);
        return [y + f * ry, r * rx, r * rz, x, 0.83 + 0.17 * f];
      }),
      hex,
      z,
      n,
    );
  }
  function finish() {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }
  return { section, oval, finish };
}

const complexions = [0xe3be9f, 0xd8aa88, 0xc38e6c, 0x996348];
function head(style) {
  const { section, oval, finish } = shape();
  const skin = complexions[style];
  const hair = [0x5a402c, 0x8a6942, 0x2f231e, 0x221d1a][style];
  section(
    [
      [-0.115, 0.028, 0.033, 0.05, 0.58],
      [-0.089, 0.069, 0.061, 0.029, 0.72],
      [-0.035, 0.096, 0.079, 0.009],
      [0.043, 0.098, 0.081],
      [0.086, 0.08, 0.066],
      [0.12, 0, 0],
    ],
    skin,
    0,
    14,
  );
  oval(skin, 0.104, -0.026, 0, 0.016, 0.024, 0.015);
  oval(0x81473d, 0.098, -0.061, 0, 0.003, 0.004, 0.021);
  for (const s of [-1, 1]) {
    oval(skin, -0.005, -0.015, s * 0.079, 0.017, 0.028, 0.011);
    oval(0x37291f, 0.096, 0.002, s * 0.034, 0.004, 0.005, 0.009);
    oval(hair, 0.095, 0.018, s * 0.035, 0.005, 0.005, 0.02);
  }
  oval(hair, -0.068, 0.022, 0, 0.052, 0.094, 0.088, 12);
  oval(hair, -0.01, 0.078, 0, 0.114, 0.068, 0.094, 12);
  if (style === 1) {
    oval(hair, -0.096, -0.052, 0, 0.053, 0.144, 0.096);
    oval(hair, 0.04, 0.079, -0.061, 0.045, 0.06, 0.039);
  }
  if (style === 2) oval(hair, -0.111, 0.082, 0, 0.065, 0.065, 0.065);
  if (style === 3) {
    oval(0x293340, 0, 0.077, 0, 0.122, 0.076, 0.098, 12);
    oval(0x222836, 0.097, 0.055, 0, 0.087, 0.009, 0.086);
  }
  return finish();
}

export function peopleMeshes(add) {
  const cloth = new THREE.MeshLambertMaterial({ vertexColors: true });
  const part = (name, g, tint = true) => add(name, g.finish(), cloth, tint, name === 'limb' ? 512 : 160, true);
  for (let i = 0; i < 4; i++) add('face' + i, head(i), cloth, false, 80, true);
  const coat = shape();
  coat.section(
    [
      [-0.07, 0, 0],
      [-0.068, 0.131, 0.175, 0, 0.42],
      [-0.025, 0.124, 0.172, 0, 0.68],
      [-0.008, 0.133, 0.18],
      [0.036, 0.132, 0.18],
      [0.14, 0.112, 0.149, 0.006, 0.77],
      [0.31, 0.123, 0.173, 0.02],
      [0.4, 0.125, 0.193, 0.018],
      [0.465, 0.096, 0.185, 0.013],
      [0.508, 0.069, 0.087, 0.012, 0.63],
      [0.554, 0.079, 0.083, 0.012],
      [0.554, 0, 0],
    ],
    0xffffff,
    0,
    14,
  );
  coat.section(
    [
      [0, 0.005, 0.006, 0.135],
      [0.14, 0.005, 0.006, 0.119],
      [0.32, 0.005, 0.006, 0.144],
      [0.4, 0.005, 0.006, 0.144],
      [0.49, 0.005, 0.006, 0.097],
    ],
    0x787777,
  );
  part('coat', coat);
  const pack = shape();
  pack.section(
    [
      [0, 0, 0, -0.144],
      [0.02, 0.078, 0.134, -0.15],
      [0.21, 0.075, 0.133, -0.15],
      [0.33, 0.064, 0.121, -0.146],
      [0.38, 0, 0, -0.13],
    ],
    0x303641,
  );
  pack.oval(0x444b57, -0.21, 0.115, 0, 0.04, 0.087, 0.108);
  pack.oval(0xa7885d, -0.225, 0.253, 0, 0.004, 0.018, 0.027);
  for (const s of [-1, 1]) pack.oval(0x2d3136, 0.074, 0.263, s * 0.123, 0.044, 0.171, 0.02);
  part('pack', pack, false);
  const limb = shape();
  limb.section([
    [-1.09, 0, 0],
    [-1, 0.69, 0.68],
    [-0.92, 0.76, 0.73, 0, 0.72],
    [-0.84, 0.7, 0.72],
    [-0.72, 0.75, 0.78],
    [-0.37, 0.99, 0.95],
    [-0.1, 1, 1],
    [0.03, 0.91, 0.9],
    [0.13, 0, 0],
  ]);
  part('limb', limb);
  const hand = shape();
  hand.oval(0xffffff, 0, 0, 0, 0.038, 0.075, 0.027);
  part('hand', hand);
  const shoe = shape();
  shoe.section(
    [
      [-0.084, 0, 0, 0.051],
      [-0.082, 0.13, 0.054, 0.051],
      [-0.064, 0.135, 0.056, 0.051],
    ],
    0xbcbab4,
  );
  shoe.section(
    [
      [-0.064, 0.136, 0.057, 0.051],
      [-0.034, 0.128, 0.055, 0.048],
      [-0.006, 0.081, 0.052, 0.008],
      [0.043, 0, 0],
    ],
    0x23252a,
  );
  part('sneaker', shoe, false);
}

export function articulate(v, put, time, distance = v.distance) {
  const style = ['pedA', 'pedB', 'pedC', 'pedD'].indexOf(v._pk);
  const k = v.child ? 0.68 : 0.93 + (v.id % 11) * 0.012;
  const speed = clamp(v.v / k, 0, 2.4);
  const moving = smooth01(speed / 0.85);
  const stride = 1.36 + 0.1 * (v.id % 3);
  const phase = ((distance ?? time * v.v) / (stride * k) + v.id * 0.317) % 1;
  const wave = Math.cos(phase * TAU) * moving;
  const hip = 0.918 - 0.058 * wave * wave;
  const swivel = 0.1 * wave;
  const z = 0.025 * Math.sin(phase * TAU) * moving;
  const jacket = v.color;
  const body = (name, x, y, d, w, h, b, color, angle = 0, turn = 0) =>
    put(name, v, x * k, y * k, (z + d) * k, w * k, h * k, b * k, color, turn, angle);
  const glance =
    v.glance ??
    (v.state === 'wait' || v.state === 'kerb' ? Math.sin(time * 2.7 + v.id) * 0.95 : 0.1 * Math.sin(time * 1.6 + v.id));
  body('coat', 0, hip, 0, 1, 1, 1, jacket, -0.04 * moving, swivel);
  body('face' + style, 0.042, hip + 0.645, 0, 1, 1, 1, null, 0, glance);
  if (v.id % 3 === 0) body('pack', 0.005, hip + 0.077, 0, 1, 1, 1, null, -0.04 * moving, swivel);
  for (const side of [-1, 1]) {
    const u = (phase + (side === 1 ? 0 : 0.5)) % 1;
    const swing = Math.max(0, 2 * u - 1);
    const fx = (u < 0.5 ? 0.25 - u : smooth01(swing) * 0.5 - 0.25) * stride * moving;
    const fy = 0.084 + Math.sin(swing * Math.PI) * 0.115 * moving;
    const dy = hip - fy;
    const bend = Math.acos(Math.min(1, Math.hypot(dy, fx) / 0.86));
    const a = Math.atan2(fx, dy) + bend;
    const kneeX = Math.sin(a) * 0.43;
    const kneeY = hip - Math.cos(a) * 0.43;
    const shin = Math.atan2(fx - kneeX, kneeY - fy);
    const legZ = side * 0.088;
    body('limb', 0, hip, legZ, 0.092, 0.43, 0.087, v._tc, a);
    body('limb', kneeX, kneeY, legZ, 0.074, Math.hypot(fx - kneeX, kneeY - fy), 0.068, v._tc, shin);
    body('sneaker', fx, fy, legZ, 1, 1, 1, null, -0.28 * Math.sin(swing * TAU) * moving);
    const arm = -side * wave * 0.31 - 0.12;
    const elbow = arm + 0.2 + 0.2 * moving;
    const shoulderX = 0.02 + side * swivel * 0.2;
    const shoulderY = hip + 0.423;
    const ex = shoulderX + 0.317 * Math.sin(arm);
    const ey = shoulderY - 0.317 * Math.cos(arm);
    body('limb', shoulderX, shoulderY, side * 0.198, 0.067, 0.317, 0.067, jacket, arm);
    body('limb', ex, ey, side * 0.202, 0.059, 0.255, 0.055, jacket, elbow);
    body('hand', ex + 0.31 * Math.sin(elbow), ey - 0.31 * Math.cos(elbow), side * 0.201, 1, 1, 1, complexions[style]);
  }
}
