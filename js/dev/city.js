import * as THREE from 'three';
import { STREAM, streamIdle, streamInit, streamStats, streamUpdate } from '../render/stream.js';
import { graphRoads } from '../render/stream-mesh.js';
import { CLEAR_DAY, illuminanceToScene } from '../render/light.js';

const Q = new URLSearchParams(location.search);
const district = Q.get('district');
const BASE = new URL(
  district && /^[a-z0-9-]+$/.test(district) ? './generated/' + district + '/' : '../towns/offenbach/v1/',
  location.href,
).href;
const SPEED = (Number(Q.get('kmh')) || 60) / 3.6;
const EYE = [1.28 - 1.3, 1.24, -0.37];

const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = district ? 1.12 : CLEAR_DAY.exp;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe2f0);
scene.fog = new THREE.Fog(0xcfe2f0, 260, 1300);
const light = district ? { hS: 0xcfe2ff, hG: 0x8b8f72, skyLux: 33000, sunC: 0xffedd2, sunLux: 65000 } : CLEAR_DAY;
scene.add(new THREE.HemisphereLight(light.hS, light.hG, illuminanceToScene(light.skyLux)));
const sun = new THREE.DirectionalLight(light.sunC, illuminanceToScene(light.sunLux));
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -80, bottom: -80, right: 80, top: 80, near: 1, far: 420 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const SUN = district ? new THREE.Vector3(-120, 220, 90) : new THREE.Vector3(-100, 124, 70);
if (!district) {
  sun.shadow.radius = 2.5;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 dir;
      void main(){
        dir=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      }`,
      fragmentShader: `varying vec3 dir;
      void main(){
        vec3 n=normalize(dir);
        vec3 c=mix(vec3(.79,.87,.96),vec3(.17,.37,.71),pow(max(n.y,0.),.43));
        float sun=max(dot(n,normalize(vec3(-100.,124.,70.))),0.);
        gl_FragColor=vec4(c+vec3(1.,.89,.71)*(.22*pow(sun,19.)+.9*pow(sun,600.)),1.);
      }`,
    }),
  );
  sky.frustumCulled = false;
  scene.add(sky);
}

const camera = new THREE.PerspectiveCamera(62, 1, 0.07, 1500);
camera.rotation.order = 'YXZ';
camera.layers.enable(1);
scene.add(camera);

const mirrors = [
  { fov: 12.5, aspect: 0.25 / 0.064, w: 512, h: 128, yaw: 0, at: [0, 0.18, 0.55] },
  { fov: 15, aspect: 0.185 / 0.115, w: 512, h: 256, yaw: -0.16, at: [-0.99, -0.22, 0.75] },
  { fov: 15, aspect: 0.185 / 0.115, w: 512, h: 256, yaw: 0.16, at: [0.99, -0.22, 0.75] },
].map((m) => {
  const cam = new THREE.PerspectiveCamera(m.fov, m.aspect, 0.3, 420);
  cam.position.set(m.at[0], m.at[1], m.at[2]);
  cam.rotation.y = Math.PI + m.yaw;
  camera.add(cam);
  const rt = new THREE.WebGLRenderTarget(m.w, m.h, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  return { cam, rt };
});

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

function route(roads, nodes, start, total) {
  let best = 0;
  roads.forEach((r, k) => {
    const d = Math.hypot(r.pts[0].x - start[0], r.pts[0].z - start[1]);
    const b = Math.hypot(roads[best].pts[0].x - start[0], roads[best].pts[0].z - start[1]);
    if (!r.lot && !r.dead && r.kind !== 'motorway' && d < b) best = k;
  });
  const used = new Set();
  const pts = [];
  let r = roads[best];
  let fwd = true;
  let length = 0;
  for (let guard = 0; guard < 400 && length < total; guard++) {
    used.add(r.i);
    const line = fwd ? r.pts : r.pts.slice().reverse();
    for (const p of pts.length ? line.slice(1) : line) {
      if (pts.length) length += Math.hypot(p.x - pts[pts.length - 1].x, p.z - pts[pts.length - 1].z);
      pts.push(p);
    }
    const at = nodes[fwd ? r.b : r.a];
    const end = line[line.length - 1];
    const prev = line[line.length - 2];
    const dir = Math.atan2(end.z - prev.z, end.x - prev.x);
    const options = at.arms
      .filter((arm) => arm.r !== r.i)
      .map((arm) => {
        const o = roads[arm.r];
        const out = arm.end === 0;
        if (o.lot || o.dead || o.kind === 'motorway' || o.kind === 'ramp' || (o.oneway && !out)) return null;
        const q = out ? o.pts : o.pts.slice().reverse();
        const turn = Math.abs(
          Math.atan2(
            Math.sin(Math.atan2(q[1].z - q[0].z, q[1].x - q[0].x) - dir),
            Math.cos(Math.atan2(q[1].z - q[0].z, q[1].x - q[0].x) - dir),
          ),
        );
        return { o, out, cost: turn + (used.has(o.i) ? 3 : 0) };
      })
      .filter(Boolean)
      .sort((a, b) => a.cost - b.cost);
    if (!options.length) break;
    r = options[0].o;
    fwd = options[0].out;
  }
  const cum = [0];
  for (let k = 1; k < pts.length; k++)
    cum.push(cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  return { pts, cum, len: cum[cum.length - 1] };
}

function poseAt(path, s) {
  s = Math.max(0, Math.min(path.len - 0.01, s));
  let k = 1;
  while (k < path.cum.length - 1 && path.cum[k] < s) k++;
  const a = path.pts[k - 1];
  const b = path.pts[k];
  const L = path.cum[k] - path.cum[k - 1] || 1;
  const t = (s - path.cum[k - 1]) / L;
  const dx = (b.x - a.x) / L;
  const dz = (b.z - a.z) / L;
  return { x: a.x + (b.x - a.x) * t - dz * 1.7, z: a.z + (b.z - a.z) * t + dx * 1.7, h: Math.atan2(dz, dx) };
}

function setPose(p) {
  const c = Math.cos(p.h);
  const sn = Math.sin(p.h);
  camera.position.set(p.x + c * EYE[0] - sn * EYE[2], EYE[1], p.z + sn * EYE[0] + c * EYE[2]);
  camera.rotation.set(-0.02, -p.h - Math.PI / 2, 0);
  camera.updateMatrixWorld(true);
  const sx = Math.round(p.x / 8) * 8;
  const sz = Math.round(p.z / 8) * 8;
  sun.target.position.set(sx, 0, sz);
  sun.position.set(sx + SUN.x, SUN.y, sz + SUN.z);
  sun.target.updateMatrixWorld();
}

const info = renderer.info;
info.autoReset = false;
const gl = renderer.getContext();
const pixel = new Uint8Array(4);
let frameNo = 0;

function drawFrame(dt, sync) {
  const t0 = performance.now();
  streamUpdate(camera, dt);
  const t1 = performance.now();
  const calls = { mirror: [0, 0, 0], main: 0, mainTris: 0, mirrorTris: 0 };
  renderer.shadowMap.needsUpdate = true;
  mirrors.forEach((m, i) => {
    if (i === 0 || i === 1 + (frameNo & 1)) {
      info.reset();
      renderer.setRenderTarget(m.rt);
      renderer.render(scene, m.cam);
      calls.mirror[i] = info.render.calls;
      calls.mirrorTris += info.render.triangles;
    }
  });
  info.reset();
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  calls.main = info.render.calls;
  calls.mainTris = info.render.triangles;
  if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  frameNo++;
  return { ms: performance.now() - t0, updateMs: t1 - t0, ...calls };
}

const hud = document.getElementById('hud');
if (!district && !Q.has('stats') && !Q.has('bench')) hud.hidden = true;
function showHud(f) {
  const st = streamStats();
  hud.textContent =
    `main ${f.main} calls, ${(f.mainTris / 1e6).toFixed(2)} M tris; mirrors ${f.mirror.join('/')}\n` +
    `frame ${f.ms.toFixed(1)} ms (update ${f.updateMs.toFixed(1)}); tiles ${st.detail} near / ${st.shells} shells, ` +
    `${(st.bytes / 1e6).toFixed(0)} MB geometry, ${st.pending} jobs, ${st.queued} queued`;
}

async function waitIdle(pose, limit = 120000) {
  const t0 = performance.now();
  while (performance.now() - t0 < limit) {
    setPose(pose);
    drawFrame(1 / 60, false);
    if (streamIdle()) return true;
    await new Promise((r) => setTimeout(r, 30));
  }
  return false;
}

const q = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return (p) => +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2);
};

async function bench(path, from, frames) {
  await waitIdle(poseAt(path, from));
  const rows = [];
  const heap0 = performance.memory ? performance.memory.usedJSHeapSize : null;
  for (let f = 0; f < frames; f++) {
    setPose(poseAt(path, from + (SPEED * f) / 60));
    rows.push({ ...drawFrame(1 / 60, true), uploaded: STREAM.stats.lastUploadBytes || 0 });
  }
  const ms = q(rows.map((r) => r.ms));
  const main = rows.map((r) => r.main);
  const mirror = rows.flatMap((r) => r.mirror.filter(Boolean));
  const st = streamStats();
  return {
    frames,
    metres: Math.round((SPEED * frames) / 60),
    medianMs: ms(0.5),
    p95Ms: ms(0.95),
    p99Ms: ms(0.99),
    worstMs: +Math.max(...rows.map((r) => r.ms)).toFixed(2),
    worstUpdateMs: +Math.max(...rows.map((r) => r.updateMs)).toFixed(2),
    worstAt: (() => {
      const k = rows.reduce((b, r, i) => (r.ms > rows[b].ms ? i : b), 0);
      return { frame: k, metres: Math.round((SPEED * k) / 60), uploadedKB: Math.round(rows[k].uploaded / 1024) };
    })(),
    over25: rows.filter((r) => r.ms > 25).length,
    maxMainCalls: Math.max(...main),
    medianMainCalls: q(main)(0.5),
    maxMirrorCalls: Math.max(...mirror),
    maxMainTris: Math.max(...rows.map((r) => r.mainTris)),
    geometryMB: +(st.bytes / 1e6).toFixed(1),
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null,
    heapStartMB: heap0 ? +(heap0 / 1e6).toFixed(1) : null,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
    maxUploadMs: +st.maxUploadMs.toFixed(2),
    rebuildMs: [st.propsMs, st.treesMs, st.treeBuildMs, st.bakeMs].map((v) => +(v || 0).toFixed(1)),
    worstRow: (() => {
      const r = rows.reduce((b, q) => (q.ms > b.ms ? q : b), rows[0]);
      return { ms: +r.ms.toFixed(1), update: +r.updateMs.toFixed(1), main: r.main, mirror: r.mirror };
    })(),
    tiles: { near: st.detail, shells: st.shells },
  };
}

async function main() {
  const graph = await (await fetch(BASE + 'graph.json')).json();
  const index = await (await fetch(BASE + 'index.json')).json();
  if (district || !Q.has('bench')) {
    document.title = graph.en + ' · Glowlane';
    const credit = document.createElement('div');
    credit.id = 'credit';
    credit.textContent =
      (graph.en || 'Offenbach am Main') +
      ' · ' +
      (district ? index.attribution.join(' · ') : '© OpenStreetMap contributors · LoD2 HVBG Hessen');
    document.body.append(credit);
  }
  const records = graphRoads(graph);
  const path = route(records.roads, records.nodes, graph.start, 9000);
  const at = (Q.get('at') || '').split(',').map(Number);
  const fixed = at.length === 3 && at.every(Number.isFinite) ? { x: at[0], z: at[1], h: at[2] } : null;
  const s0 = Number(Q.get('s')) || 0;
  setPose(fixed || poseAt(path, s0));
  const setup = await streamInit(scene, {
    renderer,
    camera,
    mirrors: mirrors.map((m) => m.cam),
    shadows: [sun],
    base: BASE,
    graph,
    index,
    roads: records,
  });
  const CITY = {
    setup,
    path: { len: path.len },
    stats: streamStats,
    idle: streamIdle,
    STREAM,
    bench: null,
    done: false,
    ready: false,
    view: null,
  };
  window.CITY = CITY;
  if (Q.has('bench')) {
    const frames = Number(Q.get('frames')) || 3600;
    CITY.bench = await bench(path, s0, frames);
    CITY.done = true;
    return;
  }
  if (fixed || Q.has('s')) {
    CITY.ready = await waitIdle(fixed || poseAt(path, s0));
    const f = drawFrame(0, true);
    showHud(f);
    CITY.view = f;
    CITY.done = true;
    return;
  }
  let s = s0;
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    s = (s + SPEED * dt) % path.len;
    setPose(poseAt(path, s));
    showHud(drawFrame(dt, false));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

main().catch((err) => {
  hud.hidden = false;
  hud.textContent = 'error: ' + err.message;
  window.CITY = { error: String(err) };
});
