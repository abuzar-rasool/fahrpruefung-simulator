import * as THREE from 'three';
import { clamp, hyp, smooth01 } from '../core/util.js';
import { MAP } from '../core/map.js';
import { P } from '../sim/player.js';
import { TR } from '../sim/traffic.js';
import { VR } from './world.js';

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
const HERO_PAINT = 0x2c4d78;
const JUNCTION_TYPES = /^(light|prio|rvl|roundabout)$/;
const pos = new THREE.Vector3();
const aim = new THREE.Vector3();
const placer = new THREE.Object3D();
const paint = new THREE.Color();
let reduced = null;
let fadeQuad = null;
let lastNow = 0;
let shots = [];
let anchorKey = '';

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

function nearestJunction(frame) {
  let best = null;
  let bestD = Infinity;
  let light = null;
  let lightD = Infinity;
  for (const n of MAP.nodeList || []) {
    if (!JUNCTION_TYPES.test(n.type) || !n.arms || n.arms.length < 3) continue;
    const d = hyp(n.x - P.x, n.z - P.z);
    if (d < 22 || d > 230) continue;
    if (d < bestD) {
      best = n;
      bestD = d;
    }
    if (n.type === 'light' && d < lightD) {
      light = n;
      lightD = d;
    }
  }
  const n = light && lightD < bestD * 1.6 ? light : best;
  if (!n) return null;
  const toCar = { x: P.x - n.x, z: P.z - n.z };
  let arm = n.arms.find((a) => a.e === frame.edge);
  if (!arm)
    arm = n.arms.reduce((p, a) => (a.d.x * toCar.x + a.d.z * toCar.z > p.d.x * toCar.x + p.d.z * toCar.z ? a : p));
  return { n, arm, hw: arm.e.hw || 3 };
}

function heroShot(frame, alt) {
  const lat = frame.carLat;
  const lane = alt ? lat - 2.6 : -(frame.hw - 0.8);
  const lift = alt === 2 ? 2.4 : 0;
  return {
    name: 'hero',
    fov: 26,
    focus: () => P,
    pose(u, p, t) {
      streetPoint(frame, mix(-19.5, -12.5, u), mix(lane, lane + 0.5, u), mix(0.62, 0.95, u) + lift, p);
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
      streetPoint(frame, mix(-19, -12, u), mix(lat - 3.2, lat - 2.4, u), mix(1.05, 13.5, k), p);
      streetPoint(frame, mix(42, 54, u), mix(lat - 1.5, lat - 2.5, u), mix(3.4, 0.4, k), t);
      return mix(0.022, 0.004, u);
    },
  };
}

function junctionShot(frame, alt) {
  const j = nearestJunction(frame);
  if (!j) return null;
  const { n, arm } = j;
  const hw = j.hw * (alt ? -1 : 1);
  const vx = -arm.d.x;
  const vz = -arm.d.z;
  const rx = -vz;
  const rz = vx;
  return {
    name: 'junction',
    fov: 42,
    focus: () => n,
    pose(u, p, t) {
      const back = mix(30, 21, u);
      const side = mix(-0.15, -0.55, u) * hw;
      p.set(n.x - vx * back + rx * side, mix(3.1, 4.3, smooth01(u)), n.z - vz * back + rz * side);
      t.set(n.x + vx * 6 + rx * 2.5, 2.2, n.z + vz * 6 + rz * 2.5);
      return mix(-0.01, 0.012, u);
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
      streetPoint(frame, mix(21, 12.5, u), mix(lane, lane + 0.8, u), mix(1.55, 1.0, u), p);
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
  const kinds = P.v > MOVING ? [heroShot, frontShot, craneShot] : [heroShot, craneShot, junctionShot, frontShot];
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
  const k = camera.aspect >= 1.25 ? clamp((camera.aspect - 1.25) * 0.25, 0, 0.1) : 0;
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
  ATTRACT.t = 0;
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
    if (P.v > MOVING && shots.every((s) => s.make && s.name !== 'junction')) followShots();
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

function putPart(key, ox, oy, oz, ry, rz, hex) {
  const parts = VR.parts && VR.parts[key];
  if (!parts) return;
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  placer.position.set(P.x + c * ox - s * oz, oy, P.z + s * ox + c * oz);
  placer.rotation.set(0, -P.h + ry, rz);
  placer.scale.set(1, 1, 1);
  placer.updateMatrix();
  for (const part of parts) {
    const m = part.m;
    if (m.count >= m.instanceMatrix.count) continue;
    m.setMatrixAt(m.count, placer.matrix);
    if (part.paint) m.setColorAt(m.count, paint.setHex(hex == null ? 0xffffff : hex));
    m.count++;
  }
}

function putLamp(l, hex) {
  const lamp = VR.lamp;
  if (!lamp || lamp.count >= lamp.instanceMatrix.count) return;
  const c = Math.cos(P.h);
  const s = Math.sin(P.h);
  placer.position.set(P.x + c * l[1] - s * l[3], l[2], P.z + s * l[1] + c * l[3]);
  placer.rotation.set(0, -P.h + (l[7] || 0), l[8] || 0);
  placer.scale.set(l[4], l[5], l[6]);
  placer.updateMatrix();
  lamp.setMatrixAt(lamp.count, placer.matrix);
  lamp.setColorAt(lamp.count, paint.setHex(hex));
  lamp.count++;
}

const LAMP_HEX = { head: 0xfff2d0, tail: 0x7a100a, cbl: 0x2c0907, indF: 0x6a4500, indR: 0x6a4500, indS: 0x3a2a12 };

export function attractCar() {
  if (!VR.tr || !VR.meta || !VR.meta.hatch) return;
  const meta = VR.meta.hatch;
  putPart('hatch', 0, 0, 0, 0, 0, HERO_PAINT);
  for (const w of meta.wheels || []) putPart('wheel', w[0], w[1], w[2], w[2] < 0 ? Math.PI : 0, 0, null);
  if (meta.roof) putPart('fsign', meta.roof[0], meta.roof[1] + 0.08, 0, 0, 0, null);
  for (const l of meta.lamps || []) putLamp(l, LAMP_HEX[l[0]] || 0x6a4500);
  for (const m of [...(VR.parts.hatch || []), ...(VR.parts.wheel || []), ...(VR.parts.fsign || [])]) {
    m.m.instanceMatrix.needsUpdate = true;
    if (m.m.instanceColor) m.m.instanceColor.needsUpdate = true;
  }
  if (VR.lamp) {
    VR.lamp.instanceMatrix.needsUpdate = true;
    if (VR.lamp.instanceColor) VR.lamp.instanceColor.needsUpdate = true;
  }
}
