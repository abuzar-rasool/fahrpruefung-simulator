import * as THREE from 'three';
import { SKYLINE } from '../data/skyline.js';
import { mulberry32 } from '../core/util.js';
import { TOWER_COLOURS } from './lod2mesh.js';

const NEAR = 860;
const RIM = 1250;
const REACH = 16000;
const LAT = 110540;

export function skylineTowers([lat0, lon0, dx, dz], list = SKYLINE) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  return list.map(([lat, lon, height, hl, hw, angle, from], i) => ({
    x: (lon - lon0) * kx + dx,
    z: -(lat - lat0) * LAT + dz,
    height,
    from,
    hl,
    hw,
    angle,
    colour: TOWER_COLOURS[i % TOWER_COLOURS.length],
  }));
}

export function towerOnRim(tower, x, z) {
  const dx = tower.x - x;
  const dz = tower.z - z;
  const distance = Math.hypot(dx, dz);
  if (distance < NEAR || distance > REACH) return null;
  const scale = Math.min(1, RIM / distance);
  return { x: dx * scale, z: dz * scale, scale, distance };
}

export function skylineHaze(distance) {
  return 0.3 + 0.34 * (1 - Math.exp(-Math.max(0, distance - NEAR) / 3200));
}

function facadeCanvas(paint) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  paint(canvas.getContext('2d'), mulberry32(61));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function eachPane(g, colour) {
  for (let y = 4; y < 256; y += 8)
    for (let x = 1; x < 64; x += 8) {
      g.fillStyle = colour();
      g.fillRect(x, y, 6, 6);
    }
}

function glassFront(g, r) {
  g.fillStyle = '#f4f5f4';
  g.fillRect(0, 0, 64, 256);
  eachPane(g, () => ['#8a9dab', '#9db0bd', '#7b8d9b', '#b4c4ce'][Math.floor(r() * 4)]);
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, 'rgba(255,255,255,0.3)');
  sky.addColorStop(1, 'rgba(40,52,64,0.3)');
  g.fillStyle = sky;
  g.fillRect(0, 0, 64, 256);
}

function litOffices(g, r) {
  g.fillStyle = '#0b0f18';
  g.fillRect(0, 0, 64, 256);
  eachPane(g, () => (r() < 0.34 ? (r() < 0.75 ? '#ffc47a' : '#cfe0ff') : '#0d121d'));
}

function clearAir(g) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 256);
}

export function makeSkyline({ geo, skyline, houses }) {
  const towers = skylineTowers(geo, houses?.skyline ?? skyline);
  const day = facadeCanvas(clearAir);
  const night = facadeCanvas(litOffices);
  const material = new THREE.MeshLambertMaterial({
    map: facadeCanvas(glassFront),
    emissive: 0xffffff,
    emissiveMap: day,
    fog: false,
  });
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1, 2).translate(0, 0.5, 0), material, towers.length);
  mesh.name = 'skyline';
  mesh.frustumCulled = false;
  mesh.userData.envSkip = true;
  const place = new THREE.Object3D();
  const colour = new THREE.Color();
  const air = new THREE.Color(0xcfe2f0);
  let dark = false;
  let clear = true;
  let last = null;
  const at = (x, z) => {
    if (last && Math.hypot(last.x - x, last.z - z) < 4) return;
    last = { x, z };
    let n = 0;
    let haze = 0;
    for (const tower of towers) {
      const seen = towerOnRim(tower, x, z);
      if (!seen) continue;
      place.position.set(seen.x, tower.from * seen.scale, seen.z);
      place.rotation.y = -tower.angle;
      place.scale.set(tower.hl * seen.scale, (tower.height - tower.from) * seen.scale, tower.hw * seen.scale);
      place.updateMatrix();
      mesh.setMatrixAt(n, place.matrix);
      const veil = skylineHaze(seen.distance);
      haze += veil;
      mesh.setColorAt(n++, colour.setHex(tower.colour).multiplyScalar(1 - veil));
    }
    if (dark) material.emissive.setScalar(0.75);
    else material.emissive.copy(air).multiplyScalar(haze / Math.max(1, n));
    mesh.count = n;
    mesh.visible = clear && n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const dress = (isDark, horizon, seen = true) => {
    dark = isDark;
    air.copy(horizon);
    material.emissiveMap = dark ? night : day;
    clear = seen;
    last = null;
  };
  return { mesh, at, dress };
}
