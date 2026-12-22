import * as THREE from 'three';
import { SKYLINE } from '../data/skyline.js';
import { mulberry32 } from '../core/util.js';
import { TOWER_COLOURS } from './lod2mesh.js';

const NEAR = 860;
const RIM = 1250;
const REACH = 16000;
const LAT = 110540;

export function skylineTowers([lat0, lon0, dx, dz]) {
  const kx = Math.cos((lat0 * Math.PI) / 180) * 111320;
  return SKYLINE.map(([lat, lon, height, hl, hw, angle, from], i) => ({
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

function windowsTexture(lit) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  const r = mulberry32(61);
  g.fillStyle = lit ? '#0b0f18' : '#ffffff';
  g.fillRect(0, 0, 64, 256);
  for (let y = 4; y < 256; y += 8)
    for (let x = 2; x < 64; x += 8) {
      const on = r() < 0.34;
      g.fillStyle = lit ? (on ? (r() < 0.75 ? '#ffd9a0' : '#cfe0ff') : '#0d121d') : on ? '#d3dadf' : '#e4e9ec';
      g.fillRect(x, y, 6, 4);
    }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function makeSkyline(geo) {
  const towers = skylineTowers(geo);
  const day = windowsTexture(false);
  const night = windowsTexture(true);
  const material = new THREE.MeshBasicMaterial({ map: day, fog: false });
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
    for (const tower of towers) {
      const seen = towerOnRim(tower, x, z);
      if (!seen) continue;
      place.position.set(seen.x, tower.from * seen.scale, seen.z);
      place.rotation.y = -tower.angle;
      place.scale.set(tower.hl * seen.scale, (tower.height - tower.from) * seen.scale, tower.hw * seen.scale);
      place.updateMatrix();
      mesh.setMatrixAt(n, place.matrix);
      const haze = dark ? 0 : 0.6 + 0.14 * Math.exp(-(seen.distance - NEAR) / 900);
      mesh.setColorAt(n++, dark ? colour.setScalar(0.75) : colour.setHex(tower.colour).lerp(air, haze));
    }
    mesh.count = n;
    mesh.visible = clear && n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  const dress = (isDark, horizon, seen = true) => {
    dark = isDark;
    air.copy(horizon);
    material.map = dark ? night : day;
    clear = seen;
    last = null;
  };
  return { mesh, at, dress };
}
