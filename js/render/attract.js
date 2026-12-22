import * as THREE from 'three';
import { clamp, smooth01 } from '../core/util.js';
import { MAP } from '../core/map.js';
import { P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';

export const ATTRACT = {
  on: false,
  still: false,
  shot: 0,
  t: 0,
  fade: 0,
  focus: { x: 0, z: 0 },
  names: [],
  seconds: 9,
};

const FADE_IN = 0.75;
const FADE_OUT = 0.45;
const pos = new THREE.Vector3();
const aim = new THREE.Vector3();
let reduced = null;
let fadeQuad = null;
let lastNow = 0;
let shots = [];
let anchorKey = '';
let opened = false;

const ease = (u) => u * 0.45 + smooth01(u) * 0.55;
const mix = (a, b, u) => a + (b - a) * u;

function prefersStill() {
  if (reduced === null && typeof matchMedia === 'function') reduced = matchMedia('(prefers-reduced-motion: reduce)');
  return !!(reduced && reduced.matches);
}

function roadFrame() {
  const loc = P.loc;
  const hx = Math.cos(P.h);
  const hz = Math.sin(P.h);
  if (!loc || !loc.e || !loc.e.poly) {
    const at = (a) => ({ x: P.x + hx * a + hz * 4, z: P.z + hz * a - hx * 4, tx: hx, tz: hz });
    return { at, carLat: 4, hw: 3, edge: null };
  }
  const e = loc.e;
  const here = e.poly.at(loc.s);
  const sign = here.dx * hx + here.dz * hz >= 0 ? 1 : -1;
  const at = (a) => {
    const s = loc.s + sign * a;
    const c = e.poly.at(clamp(s, 0, e.poly.len));
    const over = s < 0 ? s : s > e.poly.len ? s - e.poly.len : 0;
    return {
      x: c.x + c.dx * over,
      z: c.z + c.dz * over,
      tx: c.dx * sign,
      tz: c.dz * sign,
    };
  };
  const c0 = at(0);
  const carLat = (P.x - c0.x) * -c0.tz + (P.z - c0.z) * c0.tx;
  return { at, carLat, hw: e.hw || 3, edge: e };
}

function streetPoint(frame, a, lat, y, out) {
  const c = frame.at(a);
  return out.set(c.x - c.tz * lat, y, c.z + c.tx * lat);
}

function heroShot(frame, alt) {
  const lat = frame.carLat;
  const lane = alt ? lat - 1.5 : lat - Math.min(3.8, frame.hw);
  const lift = alt === 2 ? 2.4 : 0;
  return {
    name: 'hero',
    fov: 26,
    focus: () => P,
    pose(u, p, t) {
      streetPoint(frame, mix(-11.5, -8.5, u), mix(lane, lane + 0.5, u), mix(1.05, 1.55, u) + lift, p);
      streetPoint(frame, mix(-0.8, 0.6, u), lat, 0.74, t);
      return mix(-0.012, 0.004, u);
    },
  };
}

function craneShot(frame, alt) {
  const lat = frame.carLat + (alt ? 1.4 : 0);
  return {
    name: 'crane',
    fov: 46,
    focus: () => frame.at(14),
    pose(u, p, t) {
      const k = smooth01(u);
      streetPoint(frame, mix(-12, -9, u), mix(lat - 3.2, lat - 2.4, u), mix(2.4, 7.8, k), p);
      streetPoint(frame, mix(1.2, 2.4, u), lat, 0.65, t);
      return mix(0.022, 0.004, u);
    },
  };
}

function frontShot(frame, alt) {
  const lat = frame.carLat;
  const lane = alt ? lat - 1.2 : lat - 3.4;
  return {
    name: 'front',
    fov: 32,
    focus: () => frame.at(8),
    pose(u, p, t) {
      streetPoint(frame, mix(13, 9.5, u), mix(lane, lane + 0.8, u), mix(1.55, 1.0, u), p);
      streetPoint(frame, 1.2, lat, 0.82, t);
      return mix(0.01, -0.006, u);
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

function pickShot(factory, frame) {
  for (const alt of [0, 1, 2]) {
    const shot = factory(frame, alt);
    if (shot && !shotBlocked(shot)) return Object.assign(shot, { alt, make: factory });
  }
  return null;
}

const MOVING = 0.5;
function buildShots() {
  const frame = roadFrame();
  const kinds = [heroShot, frontShot, craneShot];
  const free = kinds.map((f) => pickShot(f, frame)).filter(Boolean);
  shots = free.length ? free : [craneShot(frame, 0)];
  if (prefersStill()) shots = [shots.find((s) => s.name === 'hero') || shots[0]];
  ATTRACT.names = shots.map((s) => (s.alt ? s.name + '-alt' : s.name));
  anchorKey = poseKey();
}

function followShots() {
  const frame = roadFrame();
  shots = shots.map((s) => Object.assign(s.make(frame, s.alt) || s, { alt: s.alt, make: s.make }));
  anchorKey = poseKey();
}

const poseKey = () => [P.x, P.z, P.h, MAP.seed].map((v) => Math.round((v || 0) * 10)).join(',');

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
  ATTRACT.shot = ((index % shots.length) + shots.length) % shots.length;
  ATTRACT.t = ATTRACT.seconds * 0.55;
}

export function attractStart(view) {
  ATTRACT.on = true;
  ATTRACT.shot = 0;
  ATTRACT.t = opened ? 0 : FADE_IN;
  opened = true;
  ATTRACT.still = prefersStill();
  lastNow = performance.now();
  buildShots();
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

export function attractCamera(camera, now) {
  const dt = clamp((now - lastNow) / 1000, 0, 0.1);
  lastNow = now;
  if (poseKey() !== anchorKey) {
    if (P.v > MOVING && shots.every((s) => s.make)) followShots();
    else buildShots();
  }
  ATTRACT.still = prefersStill();
  ATTRACT.t += dt;
  if (ATTRACT.still) ATTRACT.t = Math.min(ATTRACT.t, FADE_IN);
  else if (ATTRACT.t >= ATTRACT.seconds) {
    ATTRACT.t -= ATTRACT.seconds;
    ATTRACT.shot = (ATTRACT.shot + 1) % shots.length;
    if (ATTRACT.shot === 0) buildShots();
  }
  const shot = shots[Math.min(ATTRACT.shot, shots.length - 1)];
  const time = ATTRACT.t;
  const u = ATTRACT.still ? 0.62 : ease(time / ATTRACT.seconds);
  const roll = shot.pose(u, pos, aim);
  const clock = now / 1000;
  if (!ATTRACT.still) {
    pos.x += Math.sin(clock * 0.53) * 0.035 + Math.sin(clock * 1.31) * 0.012;
    pos.y += Math.sin(clock * 0.71 + 1.3) * 0.025;
    pos.z += Math.cos(clock * 0.43 + 0.4) * 0.035;
    aim.y += Math.sin(clock * 0.37) * 0.03;
  }
  camera.position.copy(pos);
  camera.up.set(0, 1, 0);
  camera.lookAt(aim);
  if (!ATTRACT.still) camera.rotateZ(roll + Math.sin(clock * 0.29) * 0.004);
  if (Math.abs(camera.fov - shot.fov) > 0.01) camera.fov = shot.fov;
  frameAspect(camera);
  camera.updateMatrixWorld(true);
  const f = shot.focus();
  ATTRACT.focus.x = f.x;
  ATTRACT.focus.z = f.z;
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
