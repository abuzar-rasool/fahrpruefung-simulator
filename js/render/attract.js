import * as THREE from 'three';
import { clamp, smooth01, wrapPi } from '../core/util.js';
import { MAP } from '../core/map.js';
import { P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';
import { frameLead, trafficPose } from './motion.js';
import { STREET } from './street-parts.js';
import { busEmit } from '../core/events.js';

export const ATTRACT = {
  on: false,
  still: false,
  shot: 0,
  t: 0,
  fade: 0,
  focus: { x: 0, z: 0 },
  names: [],
  seconds: 12,
  waiting: false,
};

const FADE_IN = 0.75;
const FADE_OUT = 0.45;
const LONGEST_WAIT = 3;
const EVEN_GAP = 0.04;
const EVEN_PICTURES = 6;
const pos = new THREE.Vector3();
const aim = new THREE.Vector3();
let reduced = null;
let fadeQuad = null;
let lastNow = 0;
let shots = [];
const wait = { seconds: 0, even: 0 };

const STILL = 0.62;
const glide = (share) => 0.25 + share / 2;
const mix = (a, b, u) => a + (b - a) * u;

function prefersStill() {
  if (reduced === null && typeof matchMedia === 'function') reduced = matchMedia('(prefers-reduced-motion: reduce)');
  return !!(reduced && reduced.matches);
}

const TELEPORT = 8;
const FOLLOW = 2.2;
const REACH = 10;
const rig = { x: 0, z: 0, angle: 0, spin: 0, seed: null };

export const shownCar = () => trafficPose(attractCar(), TR.time, frameLead());

function streetAngle(car, reach) {
  const e = P.loc?.e;
  if (!e?.poly) return car.h;
  const along = e.poly.project(car.x, car.z).s;
  const near = e.poly.at(along);
  const sign = near.dx * Math.cos(car.h) + near.dz * Math.sin(car.h) >= 0 ? 1 : -1;
  const s = along + (car.x - near.x) * near.dx + (car.z - near.z) * near.dz;
  const lat = (car.z - near.z) * near.dx - (car.x - near.x) * near.dz;
  const there = s + sign * reach;
  const c = e.poly.at(clamp(there, 0, e.poly.len));
  const over = there - clamp(there, 0, e.poly.len);
  const dx = c.x + c.dx * over - c.dz * lat - car.x;
  const dz = c.z + c.dz * over + c.dx * lat - car.z;
  const chord = Math.atan2(dz * Math.sign(reach), dx * Math.sign(reach));
  const off = wrapPi(car.h - chord);
  return chord + off * smooth01((Math.abs(off) - 0.2) / 0.3);
}

function placeRig(reach) {
  const car = shownCar();
  Object.assign(rig, { x: car.x, z: car.z, angle: streetAngle(car, reach), spin: 0, seed: MAP.seed });
}

function followCar(reach, dt) {
  const car = shownCar();
  const target = streetAngle(car, reach);
  const off = wrapPi(rig.angle - target);
  const push = (rig.spin + FOLLOW * off) * dt;
  const fade = Math.exp(-FOLLOW * dt);
  rig.angle = target + (off + push) * fade;
  rig.spin = (rig.spin - FOLLOW * push) * fade;
  rig.x = car.x;
  rig.z = car.z;
}

function besideCar(along, side, y, out) {
  const c = Math.cos(rig.angle);
  const s = Math.sin(rig.angle);
  return out.set(rig.x + c * along - s * side, y, rig.z + s * along + c * side);
}

function heroShot(hw, alt) {
  const side = alt ? -1.5 : -Math.min(3.8, hw);
  const lift = alt === 2 ? 2.4 : 0;
  return {
    name: 'hero',
    fov: 26,
    reach: -REACH,
    ahead: 0,
    pose(u, p, t) {
      besideCar(mix(-11.5, -8.5, u), mix(side, side + 0.5, u), mix(1.05, 1.55, u) + lift, p);
      besideCar(mix(-0.8, 0.6, u), 0, 0.74, t);
    },
  };
}

function craneShot(hw, alt) {
  const side = alt ? 1.4 : 0;
  return {
    name: 'crane',
    fov: 46,
    reach: -REACH,
    ahead: 14,
    pose(u, p, t) {
      besideCar(mix(-12, -9, u), mix(side - 3.2, side - 2.4, u), mix(2.4, 7.8, u), p);
      besideCar(mix(1.2, 2.4, u), side, 0.65, t);
    },
  };
}

function frontShot(hw, alt) {
  const side = alt ? -1.2 : -3.4;
  return {
    name: 'front',
    fov: 32,
    reach: REACH,
    ahead: 8,
    pose(u, p, t) {
      besideCar(mix(13, 9.5, u), mix(side, side + 0.8, u), mix(1.55, 1.0, u), p);
      besideCar(1.2, 0, 0.82, t);
    },
  };
}

function blockedAt(p) {
  if (p.y > 2.6) return false;
  for (const list of [TR.veh, TR.parked]) {
    if (!list) continue;
    for (const v of list) {
      if (v.type === 'ped' || v.ball) continue;
      const dx = p.x - v.x;
      const dz = p.z - v.z;
      const c = Math.cos(v.h || 0);
      const s = Math.sin(v.h || 0);
      const along = Math.abs(dx * c + dz * s);
      const side = Math.abs(-dx * s + dz * c);
      if (along < (v.len || 4.5) * 0.5 + 0.7 && side < (v.wid || 2) * 0.5 + 0.7) return true;
    }
  }
  return false;
}

function shotBlocked(shot) {
  const t = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i <= 6; i++) {
    shot.pose(i / 6, p, t);
    if (blockedAt(p)) return true;
  }
  return false;
}

function pickShot(factory) {
  const hw = P.loc?.e?.hw || 3;
  for (const alt of [0, 1, 2]) {
    const shot = factory(hw, alt);
    placeRig(shot.reach);
    if (!shotBlocked(shot)) return Object.assign(shot, { alt });
  }
  return null;
}

function buildShots() {
  const free = [heroShot, frontShot, craneShot].map(pickShot).filter(Boolean);
  shots = free.length ? free : [craneShot(3, 0)];
  if (prefersStill()) shots = [shots.find((s) => s.name === 'hero') || shots[0]];
  ATTRACT.names = shots.map((s) => (s.alt ? s.name + '-alt' : s.name));
}

const shotNow = () => shots[Math.min(ATTRACT.shot, shots.length - 1)];

function cutTo(index) {
  ATTRACT.shot = index;
  placeRig(shotNow().reach);
}

function nextShot() {
  const { name } = shotNow();
  buildShots();
  cutTo((shots.findIndex((s) => s.name === name) + 1) % shots.length);
}

function elsewhere() {
  const { x, z } = shownCar();
  return rig.seed !== MAP.seed || Math.hypot(x - rig.x, z - rig.z) > TELEPORT;
}

function ensureFade(camera) {
  if (fadeQuad) return fadeQuad;
  fadeQuad = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 4),
    new THREE.MeshBasicMaterial({
      color: 0x05070a,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  fadeQuad.position.set(0, 0, -0.2);
  fadeQuad.renderOrder = 1000;
  fadeQuad.frustumCulled = false;
  fadeQuad.userData.envSkip = true;
  camera.add(fadeQuad);
  return fadeQuad;
}

function frameAspect(camera) {
  const k = camera.aspect >= 1.25 ? clamp((camera.aspect - 1.25) * 0.45, 0, 0.18) : 0;
  if (k > 0) camera.setViewOffset(camera.aspect, 1, -k * camera.aspect, 0, camera.aspect, 1);
  else camera.clearViewOffset();
}

export function attractJump(index) {
  if (!shots.length) buildShots();
  cutTo(((index % shots.length) + shots.length) % shots.length);
  ATTRACT.waiting = false;
  ATTRACT.t = ATTRACT.seconds * 0.55;
}

export function attractStart(view, waiting = false) {
  ATTRACT.on = true;
  ATTRACT.t = 0;
  ATTRACT.waiting = waiting;
  Object.assign(wait, { seconds: 0, even: 0 });
  ATTRACT.still = prefersStill();
  lastNow = performance.now();
  buildShots();
  cutTo(0);
  view.scene.add(view.camera);
  ensureFade(view.camera).visible = true;
}

export function attractStop(view) {
  ATTRACT.on = false;
  view.carGroup.add(view.camera);
  view.camera.position.set(0, 0, 0);
  view.camera.rotation.set(0, 0, 0);
  view.camera.clearViewOffset();
  view.camera.updateProjectionMatrix();
  view.carGroup.visible = true;
  if (fadeQuad) fadeQuad.visible = false;
}

function waitBehindTheCurtain(dt, settled) {
  if (!STREET.state.whole) return;
  wait.seconds += dt;
  wait.even = settled() && dt < EVEN_GAP ? wait.even + 1 : 0;
  ATTRACT.waiting = wait.even < EVEN_PICTURES && wait.seconds < LONGEST_WAIT;
  cutTo(ATTRACT.waiting && !ATTRACT.still ? (ATTRACT.shot + 1) % shots.length : 0);
  if (!ATTRACT.waiting) busEmit('streetShown');
}

export function attractCamera(camera, now, settled = () => true) {
  const dt = clamp((now - lastNow) / 1000, 0, 0.1);
  lastNow = now;
  if (elsewhere()) {
    buildShots();
    cutTo(Math.min(ATTRACT.shot, shots.length - 1));
  } else followCar(shotNow().reach, dt);
  ATTRACT.still = prefersStill();
  if (ATTRACT.waiting) waitBehindTheCurtain(dt, settled);
  else ATTRACT.t += dt;
  if (ATTRACT.still) ATTRACT.t = Math.min(ATTRACT.t, FADE_IN);
  else if (ATTRACT.t >= ATTRACT.seconds) {
    ATTRACT.t -= ATTRACT.seconds;
    nextShot();
  }
  const shot = shotNow();
  const time = ATTRACT.t;
  shot.pose(ATTRACT.still ? STILL : glide(time / ATTRACT.seconds), pos, aim);
  camera.position.copy(pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(aim);
  if (Math.abs(camera.fov - shot.fov) > 0.01) camera.fov = shot.fov;
  frameAspect(camera);
  camera.updateMatrixWorld(true);
  ATTRACT.focus.x = rig.x + Math.cos(rig.angle) * shot.ahead;
  ATTRACT.focus.z = rig.z + Math.sin(rig.angle) * shot.ahead;
  const fadeIn = 1 - smooth01(time / FADE_IN);
  const fadeOut = ATTRACT.still ? 0 : smooth01((time - (ATTRACT.seconds - FADE_OUT)) / FADE_OUT);
  ATTRACT.fade = Math.max(fadeIn, fadeOut);
  const quad = ensureFade(camera);
  quad.material.opacity = ATTRACT.fade;
  quad.visible = ATTRACT.fade > 0.003;
}

const hero = { type: 'car', id: -1, len: 4.3, wid: 1.82, _k: 'hatch', _c: 0x31649b, color: 0x31649b };
export function attractCar() {
  return Object.assign(hero, { x: P.x, z: P.z, h: P.h, e: P.e || P.loc?.e, v: P.v, ind: P.ind, brake: P.brake });
}
