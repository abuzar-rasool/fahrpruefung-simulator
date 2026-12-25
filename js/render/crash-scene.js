import * as THREE from 'three';
import { clamp, mulberry32, smooth01 } from '../core/util.js';
import { ACC } from '../sim/accident.js';
import { engineHit } from '../sim/impact.js';
import { CAR } from '../sim/player.js';
import { knockFrame } from './knocks.js';
import { dentOwnCar, practiseWrecks, wrecksInit } from './wrecks.js';

const GRAVITY = 9.81;
const CHIPS = 90;
const DUST = 16;
const STEAM = 18;
const CHIP_COLOURS = [0x15171a, 0x202327, 0xc9d6dc, 0xdfe9ee, 0xaebdc6, 0x7d838a];
const CRACK_FROM = 6;
const BAG = { grow: 0.045, hold: 0.12, sink: 0.6, least: 0.28, falls: 0.13 };
const STEAM_LIFE = 1.7;
const SCREEN = { low: [2.235, 0.93, 0.79], high: [1.555, 1.49, 0.68], bulge: 0.09, across: 12 };

const S = { made: false, on: null, marks: 0, chips: [], dust: [], steam: [] };
const d = new THREE.Object3D();
const colour = new THREE.Color();
const facing = new THREE.Quaternion();
const point = new THREE.Vector3();

function softSpot() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d');
  const rng = mulberry32(11);
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const far = rng() * 30;
    const x = 64 + Math.cos(a) * far;
    const y = 64 + Math.sin(a) * far;
    const r = 14 + rng() * 18;
    const spot = g.createRadialGradient(x, y, 0, x, y, r);
    spot.addColorStop(0, 'rgba(255,255,255,0.2)');
    spot.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

function crackedGlass() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  const rng = mulberry32(5);
  const cx = 330;
  const cy = 330;
  const rays = Array.from({ length: 23 }, (_, i) => {
    let a = ((i + rng() * 0.7) / 23) * Math.PI * 2;
    let x = cx;
    let y = cy;
    const line = [[x, y]];
    const length = 5 + Math.floor(rng() * 12);
    for (let k = 0; k < length; k++) {
      const step = 14 + k * 5 + rng() * 16;
      a += (rng() - 0.5) * 0.24;
      x += Math.cos(a) * step;
      y += Math.sin(a) * step;
      line.push([x, y]);
    }
    return line;
  });
  const stroke = (line, width, alpha) => {
    g.strokeStyle = `rgba(236,244,248,${alpha})`;
    g.lineWidth = width;
    g.beginPath();
    line.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  for (const line of rays) {
    stroke(line, 1.5, 0.55);
    stroke(
      line.map(([x, y]) => [x + 1.6, y + 1.6]),
      1,
      0.22,
    );
  }
  for (let ring = 1; ring < 7; ring++)
    rays.forEach((line, i) => {
      const next = rays[(i + 1) % rays.length];
      if (line[ring] && next[ring] && rng() < 1.05 - ring * 0.13) stroke([line[ring], next[ring]], 1, 0.42);
    });
  const haze = g.createRadialGradient(cx, cy, 0, cx, cy, 90);
  haze.addColorStop(0, 'rgba(240,246,250,0.6)');
  haze.addColorStop(0.35, 'rgba(240,246,250,0.18)');
  haze.addColorStop(1, 'rgba(240,246,250,0)');
  g.fillStyle = haze;
  g.fillRect(0, 0, 1024, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function windscreen() {
  const { low, high, bulge, across } = SCREEN;
  const g = new THREE.PlaneGeometry(1, 1, across, 6);
  const { position, uv } = g.attributes;
  for (let i = 0; i < position.count; i++) {
    const [u, v] = [uv.getX(i) * 2 - 1, uv.getY(i)];
    const at = (k) => low[k] + (high[k] - low[k]) * v;
    position.setXYZ(i, at(0) + bulge * (1 - u * u), at(1), at(2) * u);
  }
  g.computeVertexNormals();
  return g;
}

function cloth() {
  const g = new THREE.SphereGeometry(1, 56, 36);
  const at = g.attributes.position;
  const shade = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const rim = 1 - Math.abs(z);
    const pleat = Math.sin(Math.atan2(y, x) * 18) * rim * rim;
    const crease = Math.sin(x * 7 + Math.sin(y * 5) * 2) * Math.sin(y * 6 - x * 3);
    const fold = 1 + 0.012 * pleat + 0.01 * crease;
    at.setXYZ(i, x * fold, y * fold, z * (1 + 0.04 * crease));
    const seam = Math.abs(Math.hypot(x, y) - 0.62) < 0.02 ? 0.82 : 1;
    shade.fill(seam * (0.72 + 0.2 * Math.abs(z) + 0.05 * pleat + 0.06 * crease), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  return g;
}

function pool(scene, geometry, material, count, coloured) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.count = 0;
  if (coloured) for (let i = 0; i < count; i++) mesh.setColorAt(i, colour.setHex(0xffffff));
  scene.add(mesh);
  return mesh;
}

export function crashSceneInit(scene, cockpit, renderer) {
  const spot = softSpot();
  const cracks = crackedGlass();
  const soft = (hex) =>
    new THREE.MeshBasicMaterial({ map: spot, color: hex, transparent: true, depthWrite: false, opacity: 0 });
  S.chipMesh = pool(
    scene,
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    CHIPS,
    true,
  );
  S.dustMesh = pool(scene, new THREE.PlaneGeometry(1, 1), soft(0x9c958a), DUST);
  S.steamMesh = pool(scene, new THREE.PlaneGeometry(1, 1), soft(0xe9edf0), STEAM);
  S.glass = new THREE.Mesh(
    windscreen(),
    new THREE.MeshBasicMaterial({
      map: cracks,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      opacity: 0.85,
    }),
  );
  S.glass.renderOrder = 6;
  const bagShape = cloth();
  const fabric = new THREE.MeshLambertMaterial({ color: 0xb8b4aa, vertexColors: true });
  S.bag = new THREE.Mesh(bagShape, fabric);
  S.bag.userData.full = [0.31, 0.3, 0.17];
  S.bagTwo = new THREE.Mesh(bagShape, fabric);
  S.bagTwo.userData.full = [0.2, 0.25, 0.33];
  for (const o of [S.glass, S.bag, S.bagTwo]) {
    o.visible = false;
    o.layers.set(1);
    o.frustumCulled = false;
  }
  cockpit.spin.parent.add(S.bag);
  cockpit.group.add(S.glass, S.bagTwo);
  wrecksInit(cockpit.group);
  for (const t of [spot, cracks]) renderer.initTexture?.(t);
  S.made = true;
}

export async function practiseCrash(cars, meshes, draw, rest) {
  const pools = [S.chipMesh, S.dustMesh, S.steamMesh];
  const inside = [S.glass, S.bag, S.bagTwo];
  const forget = await practiseWrecks(cars, meshes, rest);
  d.scale.setScalar(0);
  d.updateMatrix();
  for (const mesh of pools) {
    mesh.setMatrixAt(0, d.matrix);
    show(mesh, 1);
  }
  for (const o of inside) {
    o.scale.setScalar(1e-4);
    o.visible = true;
  }
  try {
    await draw();
  } finally {
    forget();
    for (const o of [...pools, ...inside]) o.visible = false;
    S.glass.scale.setScalar(1);
  }
}

function throwChips(mark, hard) {
  const rng = mulberry32(Math.round(mark.x * 97 + mark.z * 31) >>> 0 || 1);
  const wanted = Math.round(clamp(mark.energy / 1400, 0, 60));
  const speed = 1.2 + Math.min(mark.closing, 22) * 0.28;
  for (let i = 0; i < wanted; i++) {
    const side = rng() < 0.5 ? -1 : 1;
    const a = (rng() < 0.5 ? -1 : 1) * (0.7 + rng() * 0.8);
    const go = speed * (0.35 + rng());
    const nx = mark.nx * side;
    const nz = mark.nz * side;
    const large = rng() < 0.14 * hard;
    const size = large ? 0.05 + rng() * 0.07 : 0.01 + rng() * 0.025;
    S.chips.push({
      t: mark.t + rng() * 0.03,
      x: mark.x + (rng() - 0.5) * 0.9 * Math.abs(mark.nz) + (rng() - 0.5) * 0.2,
      y: 0.3 + rng() * 0.4,
      z: mark.z + (rng() - 0.5) * 0.9 * Math.abs(mark.nx) + (rng() - 0.5) * 0.2,
      vx: (nx * Math.cos(a) - nz * Math.sin(a)) * go,
      vy: 0.4 + rng() * Math.min(speed * 0.5, 2.6),
      vz: (nz * Math.cos(a) + nx * Math.sin(a)) * go,
      size: [size * (1 + rng()), size * (large ? 0.12 : 0.5), size * (0.5 + rng())],
      turn: [rng() * 9 - 4, rng() * 9 - 4, rng() * 9 - 4],
      hex: large ? CHIP_COLOURS[Math.floor(rng() * 2)] : CHIP_COLOURS[Math.floor(rng() * CHIP_COLOURS.length)],
    });
  }
  if (S.chips.length > CHIPS) S.chips.splice(0, S.chips.length - CHIPS);
  for (let i = 0; i < Math.round(DUST * hard); i++) {
    const a = rng() * Math.PI * 2;
    S.dust.push({
      t: mark.t,
      x: mark.x,
      z: mark.z,
      y: 0.25 + rng() * 0.4,
      vx: Math.cos(a) * (0.5 + rng() * 1.4),
      vz: Math.sin(a) * (0.5 + rng() * 1.4),
      size: 0.5 + rng() * 0.7,
      hard,
    });
  }
  if (S.dust.length > DUST) S.dust.splice(0, S.dust.length - DUST);
}

function show(mesh, count) {
  mesh.count = count;
  mesh.visible = count > 0;
  if (!count) return;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

function drawChips(t, ground) {
  let n = 0;
  for (const c of S.chips) {
    const age = t - c.t;
    if (age < 0) continue;
    const down = (c.vy + Math.sqrt(c.vy * c.vy + 2 * GRAVITY * c.y)) / GRAVITY;
    const fly = Math.min(age, down);
    const roll = clamp(age - down, 0, 0.35);
    const along = fly + roll * 0.4 * (1 - roll / 0.7);
    d.position.set(
      c.x + c.vx * along,
      ground + Math.max(c.size[1] / 2 + 0.012, c.y + c.vy * fly - (GRAVITY * fly * fly) / 2),
      c.z + c.vz * along,
    );
    const still = 1 - roll / 0.35;
    d.rotation.set(c.turn[0] * fly * still, c.turn[1] * (fly + roll), c.turn[2] * fly * still);
    d.scale.set(...c.size);
    d.updateMatrix();
    S.chipMesh.setMatrixAt(n, d.matrix);
    S.chipMesh.setColorAt(n++, colour.setHex(c.hex));
  }
  show(S.chipMesh, n);
}

function drawPuffs(mesh, list, t, ground, of) {
  let n = 0;
  d.quaternion.copy(facing);
  for (const puff of list) {
    const age = t - puff.t;
    if (age < 0 || !of(puff, age)) continue;
    d.position.y += ground;
    d.updateMatrix();
    mesh.setMatrixAt(n++, d.matrix);
  }
  show(mesh, n);
}

const dustAt = (p, age) => {
  const slow = 1 - Math.exp(-age * 2.4);
  d.position.set(p.x + (p.vx * slow) / 2.4, p.y + age * 0.25, p.z + (p.vz * slow) / 2.4);
  d.scale.setScalar(p.size * (0.5 + 1.9 * slow));
  return age < 2.4;
};
const steamAt = (p, age) => {
  const share = (age % STEAM_LIFE) / STEAM_LIFE;
  const { body, along } = p;
  const c = Math.cos(body.h);
  const s = Math.sin(body.h);
  const sway = Math.sin(p.phase + share * 4) * 0.16 * share;
  d.position.set(
    body.x + c * along - s * (p.aside + sway),
    0.86 + share * 1.35,
    body.z + s * along + c * (p.aside + sway),
  );
  d.scale.setScalar((0.16 + share * 0.95) * Math.min(1, (1 - share) * 3));
  return true;
};

function startSteam(acc) {
  const rng = mulberry32(23);
  const hot = acc.bodies.filter((b) => b.car.type !== 'barrier' && b.dents.some(engineHit));
  if (!hot.length) return;
  for (let i = 0; i < STEAM; i++) {
    const body = hot[i % hot.length];
    const front = body.dents.find(engineHit);
    S.steam.push({
      body,
      t: 0.25 + (i / STEAM) * STEAM_LIFE,
      along: body.hl - 0.45 - front.depth - rng() * 0.35,
      aside: (rng() - 0.5) * 0.9,
      phase: rng() * 6,
    });
  }
}

function drawBag(mesh, age) {
  mesh.visible = age > 0;
  if (!mesh.visible) return;
  const open = smooth01(age / BAG.grow);
  const sink = 1 - (1 - BAG.least) * smooth01((age - BAG.hold) / BAG.sink);
  const [w, h, l] = mesh.userData.full;
  mesh.scale.set(w * open * (0.7 + sink * 0.3), h * open * (0.35 + sink * 0.65), l * open * sink);
  mesh.position.y -= BAG.falls * (1 - sink);
}

function clear() {
  S.on = null;
  S.marks = 0;
  S.chips.length = S.dust.length = S.steam.length = 0;
  for (const o of [S.chipMesh, S.dustMesh, S.steamMesh, S.glass, S.bag, S.bagTwo]) o.visible = false;
  dentOwnCar(null, CAR.cRear);
}

export function crashFrame(camera, ground, lead) {
  const acc = ACC.now;
  if (!acc) {
    if (S.on) clear();
    return;
  }
  if (!S.made || acc.dark) return;
  if (S.on !== acc) {
    if (S.on) clear();
    S.on = acc;
  }
  const t = acc.t + lead;
  while (S.marks < acc.marks.length) {
    const mark = acc.marks[S.marks++];
    throwChips(mark, clamp(mark.energy / 60000, 0, 1));
  }
  if (!S.steam.length && acc.bodies.some((b) => b.dents.length)) startSteam(acc);
  camera.getWorldQuaternion(facing);
  dentOwnCar(acc.own, CAR.cRear);
  knockFrame(acc, t);
  drawChips(t, ground);
  const age = S.dust.length ? t - S.dust[0].t : 0;
  S.dustMesh.material.opacity = 0.75 * (S.dust[0]?.hard ?? 0) * clamp(1 - age / 2.2, 0, 1);
  drawPuffs(S.dustMesh, S.dust, t, ground, dustAt);
  S.steamMesh.material.opacity = 0.42 * smooth01((t - 0.25) / 0.9);
  drawPuffs(S.steamMesh, S.steam, t, ground, steamAt);
  S.glass.visible = acc.change > CRACK_FROM;
  if (S.glass.visible) {
    const first = acc.own.dents[0];
    S.glass.scale.z = first && first.z > 0.1 ? -1 : 1;
  }
  const since = acc.airbag >= 0 ? t - acc.airbag : 0;
  S.bag.position.set(0, 0.01, 0.13);
  S.bagTwo.position.copy(point.set(1.72, 1.06, 0.4));
  drawBag(S.bag, since);
  drawBag(S.bagTwo, since);
}

const LEAN = { bag: 0.1, nod: 0.45 };
export function headThrow(camera, calm) {
  const acc = ACC.now;
  if (!acc || acc.dark || calm) return;
  const forward = acc.airbag >= 0 ? Math.min(acc.head.x, LEAN.bag) : acc.head.x;
  camera.position.x += forward;
  camera.position.z += acc.head.z * 0.7;
  camera.rotation.x -= acc.head.x * LEAN.nod;
  camera.rotation.z += acc.head.z * LEAN.nod;
}
