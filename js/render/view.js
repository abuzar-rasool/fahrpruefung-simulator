// The 3D view: renderer, scene, driver's camera and the per-frame draw (cockpit, mirrors, look direction).
// The 3D handles are created once in init3D() and only this file assigns them; everyone else reads them.
import { TAU, clamp, mulberry32, smooth01 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { TR } from '../sim/traffic.js';
import { buildWorld, updateSignals, vehInit, vehSync } from './world.js';
import { sceneryBake, sceneryUpdate } from './scenery.js';
import { envFrame, envInit, envMirror } from './env.js';
import { buildCockpit, dashDraw } from './cockpit.js';
import { CAR, P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';
import { $ } from '../ui/dom.js';

export let renderer, scene, camera, carGroup, cockpit;
export function init3D() {
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  // Filmic tone mapping: bright sunlit walls roll off softly instead of clipping to flat white
  const look = SIM.look = (location.search.match(/look=(\w+)/) || [])[1] || 'v2';
  const v2 = look !== 'v1'; if (v2) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12; }
  // Light colour grade: ACES leaves the town a little pastel; a touch more contrast and colour (done by the compositor, nearly free)
  if (v2) renderer.domElement.style.filter = 'contrast(1.07) saturate(1.12)';
  scene = new THREE.Scene(); scene.background = new THREE.Color(0xcfe2f0); scene.fog = new THREE.Fog(0xcfe2f0, 260, 1300);
  scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x8b8f72, v2 ? 1.05 : 0.95));
  const sun = new THREE.DirectionalLight(v2 ? 0xffedd2 : 0xfff1dc, v2 ? 2.05 : 1.9); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -80; sc.right = sc.top = 80; sc.near = 1; sc.far = 420; sun.shadow.bias = -0.0006; if (v2) { sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.03; }
  scene.add(sun, sun.target); SIM.sun = sun;
  // Sky dome with a sun, and a few flat clouds high up
  SIM.sky = new THREE.Mesh(new THREE.SphereGeometry(1420, 24, 12), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: v2
      // Deeper zenith, pale hazy horizon (matches the fog), warm glow and haze towards the sun
      // with soft cumulus clouds: noise on a plane above the town, thinning out towards the horizon
      ? 'varying vec3 d; float kH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }'
        + ' float kN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(kH(i), kH(i + vec2(1.0, 0.0)), f.x), mix(kH(i + vec2(0.0, 1.0)), kH(i + vec2(1.0, 1.0)), f.x), f.y); }'
        + ' float kF(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * kN(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return v; }'
        + ' void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0); vec3 sd = normalize(vec3(-0.5, 0.62, 0.35)); float s = max(dot(n, sd), 0.0);'
        + ' vec3 c = mix(vec3(0.812, 0.886, 0.941), vec3(0.42, 0.62, 0.88), smoothstep(0.0, 0.35, h)); c = mix(c, vec3(0.2, 0.42, 0.8), smoothstep(0.3, 1.0, h));'
        + ' c = mix(c, vec3(0.93, 0.91, 0.86), pow(s, 6.0) * 0.35 * (1.0 - h * 0.6)); c += vec3(1.0, 0.92, 0.75) * (pow(s, 900.0) * 3.0 + pow(s, 60.0) * 0.18 + pow(s, 12.0) * 0.06);'
        + ' if (n.y > 0.0) { vec2 p = n.xz / (n.y + 0.18) * 0.75 + vec2(4.0, 2.0); float f = kF(p), cov = smoothstep(0.44, 0.64, f), lit = kF(p * 1.9 + sd.xz * 0.35);'
        + ' vec3 cc = mix(vec3(0.68, 0.72, 0.79), vec3(1.0, 0.985, 0.96), clamp(0.6 + (f - lit) * 2.2 + s * 0.25, 0.0, 1.0));'
        + ' c = mix(c, cc, cov * smoothstep(0.01, 0.14, n.y) * 0.9); }'
        + ' gl_FragColor = vec4(c, 1.0); }'
      : 'varying vec3 d; void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0); vec3 c = mix(vec3(0.812, 0.886, 0.941), vec3(0.27, 0.52, 0.86), pow(h, 0.5)); float s = max(dot(n, normalize(vec3(-0.5, 0.62, 0.35))), 0.0); c += vec3(1.0, 0.93, 0.78) * (pow(s, 700.0) * 2.0 + pow(s, 24.0) * 0.22); gl_FragColor = vec4(c, 1.0); }' }));
  // Hazy hills on the horizon, travelling with the sky
  { const hp = [], hi = [], rr = mulberry32(11), N = 120; let h1 = 40;
    for (let i = 0; i <= N; i++) { const a = i / N * TAU; h1 = clamp(h1 + (rr() - 0.5) * 22, 14, 85); const hh = i === N ? hp[4] : h1; hp.push(Math.cos(a) * 1380, -8, Math.sin(a) * 1380, Math.cos(a) * 1380, hh, Math.sin(a) * 1380); if (i) { const k = (i - 1) * 2; hi.push(k, k + 1, k + 3, k, k + 3, k + 2); } }
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.setIndex(hi);
    const hm = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: 0x9fb7c6, side: THREE.DoubleSide, fog: false })); hm.userData.keep = true; SIM.sky.add(hm); }
  scene.add(SIM.sky);
  { const cc = document.createElement('canvas'); cc.width = cc.height = 256; const g = cc.getContext('2d'), r = mulberry32(5);
    for (let i = 0; i < 26; i++) { const x = 60 + r() * 136, y = 96 + r() * 64, q = 26 + r() * 40, gr = g.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
    const cm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }); SIM.cloudMat = cm;
    for (let i = 0; i < 46; i++) { const c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cm); c.rotation.x = Math.PI / 2; c.rotation.z = r() * 6; c.scale.set(380 + r() * 520, 260 + r() * 300, 1); c.position.set(-1800 + r() * 6600, 300 + r() * 160, -2600 + r() * 4200); scene.add(c); } }
  buildWorld(scene); vehInit(scene);
  carGroup = new THREE.Group(); scene.add(carGroup); cockpit = buildCockpit(carGroup, renderer);
  // Colours are authored as they should look on screen; convert them once for correct lighting
  { const seen = new Set(); scene.fog.color.convertSRGBToLinear();
    scene.traverse((o) => { for (const m of [].concat(o.material || [])) { if (seen.has(m) || m.isShaderMaterial) continue; seen.add(m); if (m.color && !m.vertexColors) m.color.convertSRGBToLinear(); if (m.map && !m.userData.rt) { m.map.encoding = THREE.sRGBEncoding; m.map.needsUpdate = true; } } }); }
  if (v2) {
    // Mirror images are already tone mapped when they are rendered: do not apply it a second time
    scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.map && m.map.isWebGLRenderTarget !== true && m.userData.rt && /MeshBasic/.test(m.type) && cockpit.mirrors.some((q) => q.rt.texture === m.map)) m.toneMapped = false; });
  }
  camera = new THREE.PerspectiveCamera(62, 1, 0.07, 1500); camera.rotation.order = 'YXZ'; camera.layers.enable(1); carGroup.add(camera);
  sceneryBake(renderer);
  const size = () => { renderer.setSize(window.innerWidth, window.innerHeight, false); camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); };
  window.addEventListener('resize', size); size();
  // Time of day and weather (js/env.js); the default sunny day leaves everything above as it is
  envInit();
}
export function render() {
  carGroup.position.set(P.x - Math.cos(P.h) * CAR.cRear, 0, P.z - Math.sin(P.h) * CAR.cRear); carGroup.rotation.y = -P.h;
  const lean = HT.on && HT.face, o = SIM.opt, ex = CAR.eye[0] + o.seatX, ey = CAR.eye[1] + o.seatH;
  // Shoulder check pose: in a real car you also twist the upper body. Looking right from the driver's seat the
  // passenger seat hides the blind spot, so the eye moves towards the car centre, a little forward and up, looks
  // slightly down and the field of view widens (side vision). Looking left the window is close: a smaller change.
  // Driven by the view angle only, so keys, Snap-Look, direct head tracking and the gamepad all get the same view.
  const sR = smooth01((-P.lookYaw - 1.35) / 0.5), sL = smooth01((P.lookYaw - 1.2) / 0.25); SIM.shPose = sR || sL ? (sR > sL ? -sR : sL) : 0;
  camera.position.set(ex + (lean ? HT.leanF : 0) + sR * 0.1 + sL * 0.05, ey + sR * 0.12, CAR.eye[2] - (lean ? HT.leanX : 0) + sR * 0.55 - sL * 0.04);
  { const f = o.fov + sR * 22 + sL * 10; if (Math.abs(camera.fov - f) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } }
  if (SIM.aim !== false) {
    // Seat moved: re-aim the mirror glass at the driver's eyes, as you would after adjusting the seat
    SIM.aim = false; carGroup.updateMatrixWorld(true); const w = carGroup.localToWorld(new THREE.Vector3(ex, ey, CAR.eye[2]));
    for (const m of cockpit.mirrors) { m.pl.lookAt(w); m.hs.lookAt(w); }
  }
  // A mirror shows a different part of the road when the head moves sideways
  for (const m of cockpit.mirrors) m.cam.rotation.y = Math.PI / 2 + m.yaw + (lean ? HT.leanX * 0.9 : 0);
  camera.rotation.y = -Math.PI / 2 + P.lookYaw; camera.rotation.x = P.lookPitch - 0.07 * Math.max(0, 1 - Math.abs(P.lookYaw)) - 0.2 * sR - 0.05 * sL;
  cockpit.spin.rotation.z = -P.wheel;
  sceneryUpdate(P.x, P.z);
  SIM.sky.position.set(P.x, 0, P.z);
  {
    // Shadow camera follows the car in whole shadow-map texels, so shadow edges do not crawl while driving
    // SIM.sunOff: where the light stands relative to the car (env.js moves it for evening and night)
    const so = SIM.sunOff || (SIM.sunOff = new THREE.Vector3(-100, 124, 70));
    if (!SIM.sunSnap || !SIM.sunSnap.o.equals(so)) SIM.sunSnap = { o: so.clone(), d: so.clone().normalize(), u: null, v: null };
    const sn = SIM.sunSnap, D = sn.d;
    if (!sn.u) { sn.u = new THREE.Vector3(0, 1, 0).cross(D).normalize(); sn.v = D.clone().cross(sn.u).normalize(); }
    const tex = 160 / 4096, a = Math.round((P.x * sn.u.x + P.z * sn.u.z) / tex) * tex, b = Math.round((P.x * sn.v.x + P.z * sn.v.z) / tex) * tex, c = P.x * D.x + P.z * D.z;
    const tx = sn.u.x * a + sn.v.x * b + D.x * c, ty = sn.u.y * a + sn.v.y * b + D.y * c, tz = sn.u.z * a + sn.v.z * b + D.z * c;
    SIM.sun.target.position.set(tx, ty, tz); SIM.sun.position.set(tx + so.x, ty + so.y, tz + so.z);
  }
  if (SIM.frame % 3 === 0) dashDraw(cockpit.dash, (TR.time * 1.5) % 1 < 0.5);
  updateSignals(TR.time); vehSync(TR.time);
  envFrame();
  // Interior mirror every frame, door mirrors on alternating frames
  SIM.frame++;
  const ms3 = cockpit.mirrors, list = [ms3[0], ms3[1 + (SIM.frame & 1)]];
  envMirror(true);
  for (const m of list) { renderer.setRenderTarget(m.rt); renderer.render(scene, m.cam); }
  envMirror(false);
  // Shadows are drawn once per frame, for the driver's view (mirrors reuse the last frame's map)
  renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(null); renderer.render(scene, camera);
}
