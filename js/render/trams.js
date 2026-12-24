import * as THREE from 'three';
import { SIM } from '../core/state.js';
import { clamp } from '../core/util.js';
import { MAP, cityFacts } from '../core/map.js';
import { TRAM, crossPlaces, hasTracks, tramways } from '../core/tramways.js';
import { TR } from '../sim/traffic.js';
import { TRAMS } from '../sim/trams.js';
import { groundHeight, roadProfiles, trackHeight } from './road-height.js';
import { upload } from './visibility.js';

const LOOK = {
  paint: 0xe9ece8,
  skirt: 0x0b6f74,
  roof: 0xb9c0c2,
  dark: 0x1a2025,
  floor: 0x4a5257,
  bellows: 0x24282b,
  glass: 0x18242b,
  inside: 0xe8d9ae,
  steel: 0x8b9296,
  steelAtNight: 0x14171a,
};
const FINISH = { paint: { rough: 0.45, metal: 0.15 }, glass: { rough: 0.16, metal: 0.2 } };
const CAPACITY = { trams: 4, modules: 28, doors: 64, cubes: 44 };
const HALF = TRAM.wid / 2;
const END = TRAM.module / 2;
const BAND = { from: 1.12, to: 2.52 };
const DOOR = { width: 0.68, height: 2.05, base: 0.32, thick: 0.05 };
const SIDE = [
  [0.24, HALF - 0.07],
  [0.42, HALF - 0.01],
  [0.95, HALF],
  [BAND.from, HALF],
  [BAND.to, HALF - 0.02],
  [2.9, HALF - 0.09],
  [3.12, HALF - 0.32],
  [3.2, 0],
];
const MIDDLE = [
  [-END + 0.17, 1, 0],
  [END - 0.17, 1, 0],
];
const CAB = [
  [-END + 0.17, 1, 0],
  [END - 1.25, 1, 0],
  [END - 0.75, 0.97, 0.03],
  [END - 0.3, 0.87, 0.16],
  [END - 0.02, 0.7, 0.42],
];
const DRAWN = { modules: [], doors: null, cubes: null, spot: null, crosses: null, crossesOf: null };

function builder() {
  const pos = [];
  const color = [];
  const uv = [];
  const idx = [];
  const tone = new THREE.Color();
  const quad = (a, b, c, d, hex, isGlass = false) => {
    const at = pos.length / 3;
    tone.setHex(hex);
    for (const p of [a, b, c, d]) {
      pos.push(p[0], p[1], p[2]);
      color.push(tone.r, tone.g, tone.b);
      uv.push(isGlass ? 0.75 : 0.25, 0.5);
    }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  const box = (x, y, z, w, h, d, hex) => {
    const [a, b] = [x - w / 2, x + w / 2];
    const [c, e] = [y - h / 2, y + h / 2];
    const [f, g] = [z - d / 2, z + d / 2];
    quad([a, c, g], [b, c, g], [b, e, g], [a, e, g], hex);
    quad([b, c, f], [a, c, f], [a, e, f], [b, e, f], hex);
    quad([b, c, g], [b, c, f], [b, e, f], [b, e, g], hex);
    quad([a, c, f], [a, c, g], [a, e, g], [a, e, f], hex);
    quad([a, e, g], [b, e, g], [b, e, f], [a, e, f], hex);
    quad([a, c, f], [b, c, f], [b, c, g], [a, c, g], hex);
  };
  const geometry = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  return { quad, box, geometry };
}

const LOWER = 1.0;
function point(station, profile, side) {
  const [x, narrow, rake] = station;
  const [y, z] = profile;
  const slant = y > LOWER ? rake * ((y - LOWER) / 2.2) * 2.6 : 0;
  return [x - slant, y, z * narrow * side];
}
function shell(body, stations) {
  for (let i = 1; i < stations.length; i++)
    for (let k = 1; k < SIDE.length; k++)
      for (const side of [1, -1]) {
        const [a, b] = side > 0 ? [stations[i - 1], stations[i]] : [stations[i], stations[i - 1]];
        const corners = [
          point(a, SIDE[k - 1], side),
          point(b, SIDE[k - 1], side),
          point(b, SIDE[k], side),
          point(a, SIDE[k], side),
        ];
        const low = SIDE[k - 1][0];
        if (low === BAND.from) body.quad(...corners, LOOK.glass, true);
        else body.quad(...corners, low < 0.9 ? LOOK.skirt : low > 2.85 ? LOOK.roof : LOOK.paint);
      }
}
function capEnd(body, station, forward) {
  for (let k = 1; k < SIDE.length; k++) {
    const pick = (row, side) => point(station, row, side);
    const s = forward ? 1 : -1;
    const corners = [pick(SIDE[k - 1], s), pick(SIDE[k - 1], -s), pick(SIDE[k], -s), pick(SIDE[k], s)];
    const low = SIDE[k - 1][0];
    const front = low === BAND.from ? LOOK.glass : low < 0.9 ? LOOK.skirt : LOOK.paint;
    body.quad(...corners, forward ? front : LOOK.bellows);
  }
}
function moduleModel(cab, doors) {
  const body = builder();
  const stations = cab ? CAB : MIDDLE;
  shell(body, stations);
  capEnd(body, stations[0], false);
  capEnd(body, stations.at(-1), cab);
  const front = stations.at(-1)[0];
  body.box((front - END) / 2 + 0.2, 0.31, 0, front + END - 0.8, 0.12, HALF * 1.8, LOOK.floor);
  body.box(-END + 0.05, 1.62, 0, 0.32, 2.5, HALF * 1.72, LOOK.bellows);
  if (!cab) body.box(END - 0.05, 1.62, 0, 0.32, 2.5, HALF * 1.72, LOOK.bellows);
  for (const x of doors ? [] : [-0.95, 0.95]) {
    for (const z of [-0.72, 0.72]) body.box(x, 0.3, z, 0.6, 0.6, 0.14, LOOK.dark);
  }
  if (cab) for (const z of [-0.72, 0.72]) body.box(1.7, 0.27, z, 0.54, 0.54, 0.14, LOOK.dark);
  const pillars = doors ? [-2.1, -0.75, 0.75, 1.75] : [-1.9, -0.6, 0.6, 1.9];
  for (const side of [1, -1]) {
    for (const x of pillars)
      if (!cab || x < 1.8)
        body.box(x, (BAND.from + BAND.to) / 2, side * (HALF - 0.008), 0.07, BAND.to - BAND.from, 0.02, LOOK.dark);
    if (doors)
      body.quad(
        ...[
          [-DOOR.width, DOOR.base],
          [DOOR.width, DOOR.base],
          [DOOR.width, DOOR.base + DOOR.height],
          [-DOOR.width, DOOR.base + DOOR.height],
        ].map(([x, y]) => [x * side, y, side * (HALF + 0.006)]),
        LOOK.inside,
        true,
      );
    body.box(cab ? -0.9 : 0, 3.24, side * 0.45, cab ? 2.6 : 3.6, 0.16, 0.6, LOOK.roof);
  }
  return body.geometry();
}

const instanced = (geometry, material, cap, shadow, tinted = false) => {
  const mesh = new THREE.InstancedMesh(geometry, material, cap);
  mesh.frustumCulled = false;
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  if (tinted) for (let i = 0; i < cap; i++) mesh.setColorAt(i, new THREE.Color(0xffffff));
  mesh.count = 0;
  return mesh;
};
const kindOf = (m, count) => (m.k === 0 || m.k === count - 1 ? 0 : m.k % 2 ? 2 : 1);

const SALTIRE = { long: 1.2, wide: 0.17, tip: 0.3, high: 2.5, white: 0xf2f2ee, red: 0xc1121c };
const SALTIRES = 64;
function saltires(room) {
  const board = builder();
  board.box(0, 0, 0, 0.03, SALTIRE.wide, SALTIRE.long, SALTIRE.white);
  for (const end of [1, -1])
    board.box(0, 0, (end * (SALTIRE.long - SALTIRE.tip)) / 2, 0.036, SALTIRE.wide + 0.004, SALTIRE.tip, SALTIRE.red);
  const post = builder();
  post.box(0.06, SALTIRE.high / 2, 0, 0.07, SALTIRE.high, 0.07, LOOK.steel);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  return [board, post].map((part, i) => {
    const mesh = new THREE.InstancedMesh(part.geometry(), material, i ? room : room * 2);
    mesh.frustumCulled = false;
    return mesh;
  });
}
function putUpCrosses(M) {
  if (!DRAWN.crosses || DRAWN.crossesOf === M.edgeList) return;
  DRAWN.crossesOf = M.edgeList;
  const [boards, posts] = DRAWN.crosses;
  const places = crossPlaces(M, tramways(M, cityFacts())).slice(0, posts.instanceMatrix.count);
  const spot = new THREE.Object3D();
  spot.rotation.order = 'YXZ';
  places.forEach((p, i) => {
    const y = groundHeight(M, roadProfiles(M), p.x, p.z);
    for (const side of [0, 1]) {
      spot.position.set(p.x, y + SALTIRE.high, p.z);
      spot.rotation.set(side ? Math.PI / 4 : -Math.PI / 4, -p.h, 0);
      spot.updateMatrix();
      boards.setMatrixAt(i * 2 + side, spot.matrix);
    }
    spot.position.y = y;
    spot.rotation.set(0, -p.h, 0);
    spot.updateMatrix();
    posts.setMatrixAt(i, spot.matrix);
  });
  for (const mesh of DRAWN.crosses) {
    mesh.count = places.length * (mesh === boards ? 2 : 1);
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
  }
}

function finishMap(texels) {
  const map = new THREE.DataTexture(new Uint8Array(texels.flatMap((rgb) => [...rgb, 255])), texels.length, 1);
  map.needsUpdate = true;
  return map;
}
function tramSkin() {
  const byte = (v) => Math.round(v * 255);
  const surface = finishMap([FINISH.paint, FINISH.glass].map(({ rough, metal }) => [0, byte(rough), byte(metal)]));
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 1,
    roughness: 1,
    metalnessMap: surface,
    roughnessMap: surface,
    emissive: 0xffdfa0,
    emissiveIntensity: 0,
    emissiveMap: finishMap([
      [0, 0, 0],
      [255, 255, 255],
    ]),
  });
}

export function tramInit(scene) {
  Object.assign(DRAWN, { modules: [], doors: null, crosses: null, crossesOf: null });
  const net = tramways(MAP, cityFacts());
  if (!hasTracks(MAP, net)) return;
  const crosses = MAP.world ? SALTIRES : crossPlaces(MAP, net).length;
  if (crosses) scene.add(...(DRAWN.crosses = saltires(crosses)));
  putUpCrosses(MAP);
  const skin = tramSkin();
  DRAWN.skin = skin;
  DRAWN.modules = [
    [true, true],
    [false, true],
    [false, false],
  ].map(([cab, doors]) => instanced(moduleModel(cab, doors), skin, CAPACITY.modules, true));
  const leaf = builder();
  leaf.box(0, 0, 0, DOOR.width - 0.02, DOOR.height, DOOR.thick, LOOK.paint);
  leaf.box(0, 0.18, 0, DOOR.width - 0.2, DOOR.height - 0.62, DOOR.thick + 0.012, LOOK.glass);
  DRAWN.doors = instanced(leaf.geometry(), skin, CAPACITY.doors, false);
  const plain = new THREE.MeshBasicMaterial({ toneMapped: false });
  DRAWN.cubes = instanced(new THREE.BoxGeometry(), plain, CAPACITY.cubes, false, true);
  DRAWN.spot = new THREE.Object3D();
  DRAWN.color = new THREE.Color();
  scene.add(...meshes());
}
const meshes = () => [...DRAWN.modules, DRAWN.doors, DRAWN.cubes];

function put(mesh, base, x, y, z, w = 1, h = 1, d = 1, turn = 0, tilt = 0) {
  const { spot } = DRAWN;
  if (mesh.count >= mesh.instanceMatrix.count) return -1;
  const c = Math.cos(base.h);
  const s = Math.sin(base.h);
  spot.position.set(base.x + c * x - s * z, base.y + y, base.z + s * x + c * z);
  spot.rotation.set(0, -base.h + turn, tilt);
  spot.scale.set(w, h, d);
  spot.updateMatrix();
  mesh.setMatrixAt(mesh.count, spot.matrix);
  return mesh.count++;
}
function cube(hex, ...place) {
  const i = put(DRAWN.cubes, ...place);
  if (i >= 0) DRAWN.cubes.setColorAt(i, DRAWN.color.setHex(hex));
}
function pantograph(base) {
  const steel = SIM.env?.dark ? LOOK.steelAtNight : LOOK.steel;
  cube(steel, base, 0.35, 3.75, 0, 1.25, 0.05, 0.06, 0, 0.72);
  cube(steel, base, 0.35, 4.5, 0, 1.25, 0.04, 0.05, 0, -0.62);
  cube(steel, base, -0.15, 4.9, 0, 0.09, 0.05, 1.5);
}
function drawTram(M, t, lead) {
  const last = t.count - 1;
  for (const m of t.mods) {
    const cos = Math.cos(m.h);
    const sin = Math.sin(m.h);
    const base = { x: m.x + cos * t.v * lead, z: m.z + sin * t.v * lead, h: m.h };
    base.y = trackHeight(M, base.x, base.z, cos, sin);
    const kind = kindOf(m, t.count);
    const back = m.k === last ? Math.PI : 0;
    put(DRAWN.modules[kind], base, 0, 0, 0, 1, 1, 1, back);
    if (kind < 2)
      for (const side of [1, -1]) {
        const open = side > 0 ? t.doors * (DOOR.width - 0.04) : 0;
        const y = DOOR.base + DOOR.height / 2;
        const z = side * (HALF + 0.03 + (open ? 0.05 : 0));
        for (const way of [1, -1]) put(DRAWN.doors, base, way * (DOOR.width / 2 + open), y, z);
      }
    if (m.k === 1) pantograph(base);
    const nose = CAB.at(-1);
    for (const side of [1, -1]) {
      const z = side * HALF * nose[1] * 0.72;
      if (m.k === 0) cube(0xfff2d0, base, nose[0] + 0.01, 0.78, z, 0.04, 0.12, 0.34);
      if (m.k === last) cube(m.brake ? 0xff2a1a : 0x7a100a, base, -nose[0] - 0.01, 0.78, z, 0.04, 0.12, 0.3);
    }
    if (m.k === 0) cube(0xffb52a, base, nose[0] - nose[2] * 1.75, 2.72, 0, 0.12, 0.16, 1.1);
  }
}

export function tramSync(M, lead) {
  if (!DRAWN.doors) return;
  putUpCrosses(M);
  const all = meshes();
  for (const mesh of all) mesh.count = 0;
  const trams = TR.trams.length ? TRAMS.list.slice(0, CAPACITY.trams) : [];
  const env = SIM.env || {};
  DRAWN.skin.emissiveIntensity = env.dark ? 0.3 : env.rain || env.fog ? 0.12 : 0;
  for (const t of trams) drawTram(M, t, clamp(lead, 0, 1 / 60));
  for (const mesh of all) {
    mesh.visible = mesh.count > 0;
    if (!mesh.count) continue;
    upload(mesh.instanceMatrix, mesh.count);
    if (mesh.instanceColor) upload(mesh.instanceColor, mesh.count);
  }
}
