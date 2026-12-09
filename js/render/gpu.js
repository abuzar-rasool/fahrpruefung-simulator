import * as THREE from 'three';
import { SIM } from '../core/state.js';

export const GPU = {
  mode: (location.search.match(/[?&]gpu=(webgpu|webgl2)\b/) || [])[1] || null,
  renderer: null,
  G: null,
  T: null,
};

export async function gpuStart(canvas) {
  const [G, T] = await Promise.all([import('three/webgpu'), import('three/tsl')]);
  GPU.G = G;
  GPU.T = T;
  const r = new G.WebGPURenderer({ canvas, antialias: true, forceWebGL: GPU.mode === 'webgl2' });
  await r.init();
  r.extensions = { has: () => true, get: () => true };
  r.capabilities = { getMaxAnisotropy: () => r.getMaxAnisotropy() };
  Object.defineProperty(r.shadowMap, 'needsUpdate', {
    set(on) {
      if (on && SIM.sun) SIM.sun.shadow.needsUpdate = true;
    },
    get: () => false,
  });
  GPU.renderer = r;
  SIM.gpu = { mode: GPU.mode, backend: r.backend.isWebGPUBackend ? 'webgpu' : 'webgl2' };
  return r;
}

function gpuSky() {
  const { G, T } = GPU;
  const v3 = () => T.uniform(new THREE.Vector3());
  const u = {
    uZen: v3(),
    uHor: v3(),
    uSun: v3(),
    uGlow: v3(),
    uDisk: T.uniform(0),
    uStars: T.uniform(0),
    uMoon: T.uniform(0),
    uCloud: T.uniform(0),
    uCloudC: v3(),
    uFogC: v3(),
    uFogK: T.uniform(0),
    uT: T.uniform(0),
  };
  const n = T.positionLocal.normalize();
  const h = T.clamp(n.y, 0, 1);
  const s = T.max(T.dot(n, u.uSun), 0);
  const glow = s
    .pow(6)
    .mul(0.45)
    .add(s.pow(2).mul(0.12))
    .mul(T.float(1).sub(h.mul(0.75)))
    .add(s.pow(60).mul(0.25));
  const c = T.mix(u.uHor, u.uZen, T.smoothstep(0, 0.62, h).pow(0.75))
    .add(u.uGlow.mul(glow))
    .add(T.vec3(1, 0.9, 0.72).mul(s.pow(900).mul(u.uDisk)));
  const haze = T.max(
    u.uFogK,
    T.float(1)
      .sub(T.smoothstep(0, 0.1, n.y))
      .mul(0.85),
  );
  const m = new G.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  m.colorNode = T.sRGBTransferEOTF(T.mix(T.max(c, 0), u.uFogC, haze));
  m.uniforms = u;
  return m;
}

function gpuMirror(mirror) {
  const { G, T } = GPU;
  const m = new G.MeshBasicNodeMaterial();
  const uv = GPU.renderer.backend.isWebGPUBackend ? T.uv().flipY() : T.uv();
  m.colorNode = T.texture(mirror.rt.texture, uv).rgb.mul(T.vec3(0.89, 0.92, 0.93));
  mirror.pl.material = m;
}

export function gpuScene(scene, cockpit) {
  SIM.sun.shadow.autoUpdate = false;
  const day = gpuSky();
  const u = day.uniforms;
  u.uZen.value.set(0.27, 0.52, 0.86);
  u.uHor.value.set(0.812, 0.886, 0.941);
  u.uSun.value.set(-100, 124, 70).normalize();
  u.uGlow.value.set(1, 0.87, 0.66).multiplyScalar(0.3);
  u.uDisk.value = 1;
  u.uFogC.value.set(0.812, 0.886, 0.941);
  SIM.sky.material = day;
  for (const mirror of cockpit.mirrors) gpuMirror(mirror);
}

export function gpuEnv(env) {
  const sky = gpuSky();
  for (const [k, v] of Object.entries(env.skyMat.uniforms)) {
    if (v.value && v.value.copy) sky.uniforms[k].value.copy(v.value);
    else sky.uniforms[k].value = v.value;
  }
  if (SIM.sky.material === env.skyMat) SIM.sky.material = sky;
  env.skyMat = sky;
}

export function gpuHideShaders(scene) {
  scene.traverse((o) => {
    for (const m of [].concat(o.material || [])) if (m.isShaderMaterial) m.visible = false;
  });
}
