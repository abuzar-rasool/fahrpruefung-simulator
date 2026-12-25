import * as THREE from 'three';
import { busOn } from '../core/events.js';
import { clamp } from '../core/util.js';
import { dentMesh } from './dents.js';

const WRECKS = new Map();
const matrix = new THREE.Matrix4();
const colour = new THREE.Color();
const SMALL = new Set(['glass', 'head', 'tail']);
const nowhere = new THREE.Matrix4().makeScale(0, 0, 0);
const OWN = { parts: [], shown: 0, body: null, gloss: null };
let busy = false;
let picture = 0;

function dented(geometry, dents, options) {
  const attributes = {};
  for (const [name, stored] of Object.entries(geometry.attributes)) {
    const a = stored.isInterleavedBufferAttribute ? stored.clone() : stored;
    attributes[name] = { array: a.array, itemSize: a.itemSize, normalized: a.normalized };
  }
  const mesh = dentMesh(attributes, geometry.index.array, dents, options);
  const made = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(mesh.attributes))
    made.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
  made.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  return made;
}

function wreckOf(body) {
  let wreck = WRECKS.get(body);
  if (!wreck) {
    wreck = { copies: new Map(), met: picture };
    WRECKS.set(body, wreck);
  }
  return wreck;
}

function bendCopy(wreck, body, source, part, scale) {
  const copy = wreck.copies.get(source);
  const geometry = dented(source.geometry, body.dents, { part, scale });
  if (copy) {
    copy.mesh.geometry.dispose();
    copy.mesh.geometry = geometry;
    copy.dents = body.dents.length;
    return;
  }
  const mesh = new THREE.InstancedMesh(geometry, source.material, source.instanceMatrix.count);
  mesh.name = 'wreck';
  mesh.count = 1;
  mesh.frustumCulled = false;
  mesh.castShadow = source.castShadow;
  mesh.receiveShadow = source.receiveShadow;
  mesh.renderOrder = source.renderOrder;
  mesh.layers.mask = source.layers.mask;
  mesh.setMatrixAt(0, nowhere);
  if (source.instanceColor) mesh.setColorAt(0, colour.setHex(0xffffff));
  source.parent.add(mesh);
  wreck.copies.set(source, { mesh, dents: body.dents.length });
}

export function wreckReady(body, parts, scale = 1) {
  if (!body?.dents.length || !parts.every(([source]) => source.geometry.index)) return false;
  const wreck = wreckOf(body);
  if (wreck.met === picture) return false;
  for (const [source, part] of parts) {
    if (wreck.copies.get(source)?.dents === body.dents.length) continue;
    if (busy && !SMALL.has(part)) break;
    busy = true;
    bendCopy(wreck, body, source, part, scale);
  }
  return parts.every(([source]) => wreck.copies.has(source));
}

export function drawWreck(body, source, at, hex) {
  const { mesh } = WRECKS.get(body).copies.get(source);
  mesh.setMatrixAt(0, matrix.copy(at));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor && hex != null) {
    mesh.setColorAt(0, colour.setHex(hex));
    mesh.instanceColor.needsUpdate = true;
  }
  mesh.updateMatrixWorld(true);
}

const BONNET = /^(BodyPaint|Paint)$/;
const DULL = { depth: 0.2, paint: { roughness: 1, metalness: 0, envMapIntensity: 0.2 } };
export function wrecksInit(cabin) {
  cabin.traverse((o) => {
    if (o.isMesh && BONNET.test(o.material.name)) OWN.parts.push({ mesh: o, whole: o.geometry });
  });
}

const CABIN = 1.3;
const PRACTICE = { cars: 4, dent: { x: 2.1, z: 0.2, nx: -1, nz: 0, depth: 0.3, width: 1.8 } };
const layoutOf = ({ geometry, material, castShadow }) =>
  [
    material.uuid,
    castShadow,
    ...Object.entries(geometry.attributes).map(([name, a]) => [
      name,
      a.array.constructor.name,
      a.itemSize,
      a.normalized,
    ]),
  ].join();
export async function practiseWrecks(cars, meshes, rest = () => null) {
  const { cars: rounds, dent } = PRACTICE;
  for (let i = 0; i < rounds && cars.length; i++) {
    const body = { dents: [dent, { ...dent, x: -dent.x, nx: 1 }].slice(0, 1 + (i % 2)) };
    for (const part of ['paint', 'trim', 'glass', 'head', 'tail']) {
      bendCopy(wreckOf(body), body, cars[i % cars.length][part], part, 1);
      await rest();
    }
  }
  const kinds = new Map(meshes.filter((m) => m.geometry.index).map((m) => [layoutOf(m), m]));
  const others = { dents: [{ ...dent, x: 99 }] };
  for (const mesh of kinds.values()) {
    bendCopy(wreckOf(others), others, mesh, 'head', 1);
    await rest();
  }
  busy = false;
  OWN.body = { dents: [dent] };
  dentOwnCar(OWN.body, CABIN);
  await rest();
  return () => {
    forget();
    dentOwnCar(null, CABIN);
  };
}

export function dentOwnCar(body, rearAxle) {
  const dents = body?.dents ?? [];
  const wait = busy || (body && OWN.body !== body);
  busy = false;
  picture++;
  OWN.body = body;
  if (dents.length === OWN.shown || wait) return;
  OWN.shown = dents.length;
  const moved = dents.map((d) => ({ ...d, x: d.x + rearAxle }));
  const worn = clamp(Math.max(0, ...dents.map((d) => d.depth)) / DULL.depth, 0, 1);
  const paints = new Set(OWN.parts.map(({ mesh }) => mesh.material));
  OWN.gloss ??= [...paints].map((m) => [m, Object.keys(DULL.paint).map((name) => [name, m[name]])]);
  for (const [paint, values] of OWN.gloss)
    for (const [name, value] of values) paint[name] = value + (DULL.paint[name] - value) * worn;
  if (!dents.length) OWN.gloss = null;
  for (const { mesh, whole } of OWN.parts) {
    if (mesh.geometry !== whole) mesh.geometry.dispose();
    mesh.geometry = moved.length ? dented(whole, moved, { sharp: true }) : whole;
  }
}

function forget() {
  for (const { copies } of WRECKS.values())
    for (const { mesh } of copies.values()) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
    }
  WRECKS.clear();
}
busOn('accidentOver', forget);
