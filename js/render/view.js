import * as THREE from 'three';
import { lightUnits } from './light.js';
import { TAU, mulberry32, smooth01 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { TR } from '../sim/traffic.js';
import { buildWorld, updateSignals, vehInit, vehSync } from './world.js';
import { sceneryBake, sceneryUpdate } from './scenery.js';
import { envFrame, envInit, envMirror } from './env.js';
import { buildCockpit, dashDraw } from './cockpit.js';
import { CAR, P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';
import { $ } from '../ui/dom.js';
import { busEmit } from '../core/events.js';

export let renderer;
export let scene;
export let camera;
export let carGroup;
export let cockpit;
export function init3D() {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
  renderer.domElement.addEventListener('webglcontextlost', () => busEmit('webglLost'));
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const look = (SIM.look = (location.search.match(/look=(\w+)/) || [])[1] || 'v2');
  const v2 = look !== 'v1';
  if (v2) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
  }
  if (v2) renderer.domElement.style.filter = 'contrast(1.025) saturate(1.02)';
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xcfe2f0);
  scene.fog = new THREE.Fog(0xcfe2f0, 260, 1300);
  scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x8b8f72, lightUnits(v2 ? 1.05 : 0.95)));
  const sun = new THREE.DirectionalLight(v2 ? 0xffedd2 : 0xfff1dc, lightUnits(v2 ? 2.05 : 1.9));
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -80;
  sc.right = sc.top = 80;
  sc.near = 1;
  sc.far = 420;
  sun.shadow.bias = -0.0006;
  if (v2) {
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
  }
  scene.add(sun, sun.target);
  SIM.sun = sun;
  SIM.sky = new THREE.Mesh(
    new THREE.SphereGeometry(1420, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader:
        'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: v2
        ? 'varying vec3 d; float kH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }' +
          ' float kN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kH(i), kH(i + vec2(1.0, 0.0)), f.x), mix(kH(i + vec2(0.0, 1.0)), kH(i + vec2(1.0, 1.0)), f.x), f.y); }' +
          ' float kF(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * kN(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }' +
          ' void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0); vec3 sd = normalize(vec3(-0.5, 0.62, 0.35)); float s = max(dot(n, sd), 0.0);' +
          ' vec3 c = mix(vec3(0.812, 0.886, 0.941), vec3(0.42, 0.62, 0.88), smoothstep(0.0, 0.35, h)); c = mix(c, vec3(0.2, 0.42, 0.8), smoothstep(0.3, 1.0, h));' +
          ' c = mix(c, vec3(0.93, 0.91, 0.86), pow(s, 6.0) * 0.35 * (1.0 - h * 0.6)); c += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 60.0) * 0.18 + pow(s, 12.0) * 0.06);' +
          ' if (n.y > 0.0) { vec2 p = n.xz / (n.y + 0.18) * 0.75 + vec2(4.0, 2.0); float f = kF(p), cov = smoothstep(0.44, 0.64, f), lit = kF(p * 1.9 + sd.xz * 0.35);' +
          ' vec3 cc = mix(vec3(0.68, 0.72, 0.79), vec3(1.0, 0.985, 0.96), clamp(0.6 + (f - lit) * 2.2 + s * 0.25, 0.0, 1.0));' +
          ' c = mix(c, cc, cov * smoothstep(0.01, 0.14, n.y) * 0.9); }' +
          ' gl_FragColor = vec4(c, 1.0); }'
        : 'varying vec3 d; void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0); vec3 c = mix(vec3(0.812, 0.886, 0.941), vec3(0.27, 0.52, 0.86), pow(h, 0.5)); float s = max(dot(n, normalize(vec3(-0.5, 0.62, 0.35))), 0.0); c += vec3(1.0, 0.93, 0.78) * (pow(s, 700.0) * 2.0 + pow(s, 24.0) * 0.22); gl_FragColor = vec4(c, 1.0); }',
    }),
  );
  {
    const hp = [];
    const hi = [];
    const colors = [];
    const segments = 360;
    for (let layer = 0; layer < 3; layer++) {
      const radius = 1380 - layer * 42;
      const offset = hp.length / 3;
      for (let sample = 0; sample <= segments; sample++) {
        const angle = ((sample % segments) * TAU) / segments;
        const ridge =
          63 -
          layer * 16 +
          22 * Math.sin(angle * 3 + layer * 2.5) +
          9 * Math.sin(angle * 7 - layer) +
          4 * Math.cos(angle * 16 + layer);
        const trees = layer === 2 ? 2.5 * Math.sin(angle * 79) + 1.4 * Math.cos(angle * 103) : 0;
        const east = Math.cos(angle) * radius;
        const north = Math.sin(angle) * radius;
        hp.push(east, -8, north, east, ridge + trees, north);
        const tone = 1.13 - layer * 0.16 + 0.035 * Math.sin(angle * 7 - layer);
        colors.push(tone * 0.85, tone * 0.94, tone, tone * 0.94, tone, tone * 0.98);
        if (sample) {
          const index = offset + (sample - 1) * 2;
          hi.push(index, index + 1, index + 3, index, index + 3, index + 2);
        }
      }
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
    hg.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    hg.setIndex(hi);
    const hm = new THREE.Mesh(
      hg,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x9fb7c6).convertSRGBToLinear(),
        vertexColors: true,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    hm.userData.keep = true;
    SIM.sky.add(hm);
  }
  scene.add(SIM.sky);
  if (!v2) {
    const cc = document.createElement('canvas');
    cc.width = cc.height = 256;
    const g = cc.getContext('2d');
    const r = mulberry32(5);
    for (let i = 0; i < 26; i++) {
      const x = 60 + r() * 136;
      const y = 96 + r() * 64;
      const q = 26 + r() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, q);
      gr.addColorStop(0, 'rgba(255,255,255,0.55)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
    }
    const cm = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(cc),
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    });
    SIM.cloudMat = cm;
    for (let i = 0; i < 46; i++) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cm);
      c.rotation.x = Math.PI / 2;
      c.rotation.z = r() * 6;
      c.scale.set(380 + r() * 520, 260 + r() * 300, 1);
      c.position.set(-1800 + r() * 6600, 300 + r() * 160, -2600 + r() * 4200);
      scene.add(c);
    }
  }
  buildWorld(scene);
  vehInit(scene);
  carGroup = new THREE.Group();
  scene.add(carGroup);
  cockpit = buildCockpit(carGroup, renderer);
  {
    const seen = new Set();
    scene.fog.color.convertSRGBToLinear();
    scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m) || m.isShaderMaterial) continue;
        seen.add(m);
        if (m.color && !m.vertexColors) m.color.convertSRGBToLinear();
        if (m.map && !m.userData.rt) {
          m.map.colorSpace = THREE.SRGBColorSpace;
          m.map.needsUpdate = true;
        }
      }
    });
  }
  if (v2) {
    scene.traverse((o) => {
      for (const m of [].concat(o.material || []))
        if (
          m.map &&
          m.map.isWebGLRenderTarget !== true &&
          m.userData.rt &&
          /MeshBasic/.test(m.type) &&
          cockpit.mirrors.some((q) => q.rt.texture === m.map)
        )
          m.toneMapped = false;
    });
  }
  camera = new THREE.PerspectiveCamera(62, 1, 0.07, 1500);
  camera.rotation.order = 'YXZ';
  camera.layers.enable(1);
  carGroup.add(camera);
  sceneryBake(renderer);
  const size = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', size);
  size();
  envInit();
}
export function render() {
  carGroup.position.set(P.x - Math.cos(P.h) * CAR.cRear, 0, P.z - Math.sin(P.h) * CAR.cRear);
  carGroup.rotation.y = -P.h;
  const lean = HT.on && HT.face;
  const o = SIM.opt;
  const ex = CAR.eye[0] + o.seatX;
  const ey = CAR.eye[1] + o.seatH;
  const sR = smooth01((-P.lookYaw - 1.35) / 0.5);
  const sL = smooth01((P.lookYaw - 1.2) / 0.25);
  SIM.shPose = sR || sL ? (sR > sL ? -sR : sL) : 0;
  camera.position.set(
    ex + (lean ? HT.leanF : 0) + sR * 0.1 + sL * 0.05,
    ey + sR * 0.12,
    CAR.eye[2] - (lean ? HT.leanX : 0) + sR * 0.55 - sL * 0.04,
  );
  {
    const f = o.fov + sR * 22 + sL * 10;
    if (Math.abs(camera.fov - f) > 0.01) {
      camera.fov = f;
      camera.updateProjectionMatrix();
    }
  }
  if (SIM.aim !== false) {
    SIM.aim = false;
    carGroup.updateMatrixWorld(true);
    const w = carGroup.localToWorld(new THREE.Vector3(ex, ey, CAR.eye[2]));
    for (const m of cockpit.mirrors) {
      m.pl.lookAt(w);
      m.hs.lookAt(w);
    }
  }
  for (const m of cockpit.mirrors) m.cam.rotation.y = Math.PI / 2 + m.yaw + (lean ? HT.leanX * 0.9 : 0);
  camera.rotation.y = -Math.PI / 2 + P.lookYaw;
  camera.rotation.x = P.lookPitch - 0.07 * Math.max(0, 1 - Math.abs(P.lookYaw)) - 0.2 * sR - 0.05 * sL;
  cockpit.spin.rotation.z = -P.wheel;
  sceneryUpdate(P.x, P.z);
  SIM.sky.position.set(P.x, 0, P.z);
  {
    const so = SIM.sunOff || (SIM.sunOff = new THREE.Vector3(-100, 124, 70));
    if (!SIM.sunSnap || !SIM.sunSnap.o.equals(so))
      SIM.sunSnap = { o: so.clone(), d: so.clone().normalize(), u: null, v: null };
    const sn = SIM.sunSnap;
    const D = sn.d;
    if (!sn.u) {
      sn.u = new THREE.Vector3(0, 1, 0).cross(D).normalize();
      sn.v = D.clone().cross(sn.u).normalize();
    }
    const tex = 160 / 4096;
    const a = Math.round((P.x * sn.u.x + P.z * sn.u.z) / tex) * tex;
    const b = Math.round((P.x * sn.v.x + P.z * sn.v.z) / tex) * tex;
    const c = P.x * D.x + P.z * D.z;
    const tx = sn.u.x * a + sn.v.x * b + D.x * c;
    const ty = sn.u.y * a + sn.v.y * b + D.y * c;
    const tz = sn.u.z * a + sn.v.z * b + D.z * c;
    SIM.sun.target.position.set(tx, ty, tz);
    SIM.sun.position.set(tx + so.x, ty + so.y, tz + so.z);
  }
  if (SIM.frame % 3 === 0) dashDraw(cockpit.dash, (TR.time * 1.5) % 1 < 0.5);
  updateSignals(TR.time);
  vehSync(TR.time);
  envFrame();
  SIM.frame++;
  const ms3 = cockpit.mirrors;
  const list = [ms3[0], ms3[1 + (SIM.frame & 1)]];
  envMirror(true);
  for (const m of list) {
    renderer.setRenderTarget(m.rt);
    renderer.render(scene, m.cam);
  }
  envMirror(false);
  renderer.shadowMap.needsUpdate = true;
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
}
