import { crashFrame, crashSceneInit, headThrow, practiseCrash } from './crash-scene.js';
import { cabinBeforeRiver } from './river-water.js';
import { mirrorBatches } from './mirror-batches.js';
import { mirrorPace, mirrorRound } from './mirror-pace.js';
import { facadesReady } from './facade-material.js';
import { placeWalls } from './places.js';
import { surfaceSharpness, surfacesReady } from './surfaces.js';
import { makeIntroLine, makeLaneGuide, makeReverseGuide } from './lane-guide.js';
import { makeTestMark } from './test-mark.js';
import { reachTrees } from './trees.js';
import { mirrorStrip, sideMirror } from './mirror-strip.js';
import { turnGazeStep } from './turn-gaze.js';
import { driverView } from './driver-view.js';
import { adapterName, detectGraphicsTier, warmStandIns, trafficVisibility } from './visibility.js';
import {
  FULL,
  QUALITY_KEY,
  levelToRemember,
  pictureLadder,
  pixelRatioAt,
  rememberedLevel,
  shadowTurn,
  treeReach,
} from './quality.js';
import { graphicsClock, pictureWork } from './graphics-clock.js';
import { stillPicture } from './still.js';
import { drawnInShares, impatient, inSteps, measuring, patientPipelines, rest, wholeShaders } from './patient.js';
import * as THREE from 'three';
import { loadCrowd, residents, warmCrowd } from './crowd.js';
import { STREET } from './street-parts.js';
import { shopList, stationList, streetPull } from '../core/streetlife.js';
import { setStreetProps, setStreetPull } from './walkers.js';
import { setDeliveryPull } from '../sim/street-events.js';
import { CLEAR_DAY, illuminanceToScene, skyOutput } from './light.js';
import { TAU, mulberry32, smooth01 } from '../core/util.js';
import { SIM } from '../core/state.js';
import { makeSkyline } from './skyline.js';
import { makeBirds } from './birds.js';
import { streetLook } from './tone.js';
import { driverNow, frameLead, leadPose } from './motion.js';
import { headTurn, ownLean } from './car-lean.js';
import { TR } from '../sim/traffic.js';
import { W3, VR, buildWorld, updateSignals, vehInit, vehSync } from './world.js';
import { findKerbObstacles, sceneryBake, sceneryUpdate } from './scenery.js';
import { envCityPatch, envFrame, envInit, envMirror, envShared, envStreamLamps } from './env.js';
import { heightAt } from '../core/levels.js';
import { roadProfiles, junctionHeight } from './road-height.js';
import { MAP, cityGraphUrl, locate, realTown } from '../core/map.js';
import { LOOKS } from './lod2mesh.js';
import {
  STREAM,
  STREAM_RANGE,
  onePicture,
  streamAdoptObjects,
  streamIdle,
  streamInit,
  streamMapGrew,
  streamSquares,
  streamUpdate,
  warmTiles,
} from './stream.js';
import { mapRoads } from './stream-mesh.js';
import { cabinFrame, calmCabin } from './cabin-light.js';
import { buildCockpit, dashDraw } from './cockpit.js';
import { CAR, P } from '../sim/player.js';
import { HT } from '../input/headtrack.js';
import { $ } from '../ui/dom.js';
import { busEmit, busOn } from '../core/events.js';
import { ATTRACT, attractCamera, attractCar, attractStart, attractStop } from './attract.js';

export { ATTRACT, attractJump } from './attract.js';

export let renderer;
export let scene;
export let camera;
export let carGroup;
export let cockpit;
let laneGuide;
let introLine;
let testMark;
let reverseGuide;
let native = false;
let pipelines = impatient;
let drawShare = null;
let mirrorsReady = true;
let lowEnd = false;
const CROWD = { low: { near: 11, range: 75, capacity: 70 }, full: { near: 15, range: 130, capacity: 190 } };
const CROWD_CUT = { low: { ...CROWD.low, range: 60 }, full: { ...CROWD.full, range: 75 } };
const TRAFFIC_CUT = { moving: 320, parked: 150 };
const PROPS_CUT = 0.6;
function gpuName(r) {
  if (r?.isWebGPURenderer) return r.adapterName || '';
  try {
    const gl = r && r.getContext ? r.getContext() : null;
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
  } catch (e) {
    return '';
  }
}
function pickTier(rendererName = '') {
  const nav = typeof navigator !== 'undefined' ? navigator : {};
  return detectGraphicsTier({
    opt: SIM.opt?.gfx || 'auto',
    cores: nav.hardwareConcurrency || 8,
    memory: Reflect.get(nav, 'deviceMemory') || 8,
    rendererName,
  });
}
async function webgpuName() {
  try {
    const adapter = await Reflect.get(navigator, 'gpu').requestAdapter({ powerPreference: 'high-performance' });
    return adapterName(adapter?.info);
  } catch (e) {
    return '';
  }
}
export let noGraphics = '';
async function createRenderer() {
  const canvas = $('view');
  const query = new URLSearchParams(location.search);
  const preLow = pickTier() === 'low';
  if (query.get('webgpu') !== '0' && query.get('gpu') !== 'webgl' && Reflect.get(navigator, 'gpu')) {
    const target = canvas.cloneNode(false);
    let gpu;
    try {
      const [chip, { WebGPURenderer }, env, trees, surfaces, cockpitNodes, tone, facades, light, finish] =
        await Promise.all([
          webgpuName(),
          import('three/webgpu'),
          import('./gpu-env.js'),
          import('./gpu-trees.js'),
          import('./gpu-surfaces.js'),
          import('./gpu-cockpit.js'),
          import('./gpu-tone.js'),
          import('./gpu-facades.js'),
          import('./gpu-light.js'),
          import('./gpu-finish.js'),
        ]);
      gpu = new WebGPURenderer({
        canvas: target,
        antialias: pickTier(chip) !== 'low' && query.get('aa') !== '0',
        alpha: false,
        powerPreference: 'high-performance',
      });
      await gpu.init();
      if (!gpu.backend.isWebGPUBackend) throw new Error('No WebGPU device');
      gpu.adapterName = chip;
      gpu.gpuEnv = env;
      gpu.gpuTone = tone.streetTone;
      gpu.gpuSurfaces = { ...surfaces, ...facades, streetLit: light.streetLit };
      gpu.finishedPicture = finish.finishedPicture;
      gpu.richPicture = finish.richPicture;
      gpu.capabilities = gpu.backend.capabilities;
      gpu.cockpitNodes = cockpitNodes;
      const deviceLost = gpu.onDeviceLost.bind(gpu);
      gpu.onDeviceLost = (info) => {
        deviceLost(info);
        busEmit('webglLost');
      };
      trees.enableTreeNodes();
      target.dataset.renderer = 'webgpu';
      canvas.replaceWith(target);
      native = true;
      return gpu;
    } catch (err) {
      gpu?.dispose().catch(() => {});
      console.warn('WebGPU unavailable', err);
    }
  }
  canvas.dataset.renderer = 'webgl';
  canvas.addEventListener('webglcontextlost', () => busEmit('webglLost'));
  noGraphics = 'graphics';
  canvas.addEventListener('webglcontextcreationerror', (ev) => {
    if (/blocked/i.test(Reflect.get(ev, 'statusMessage'))) noGraphics = 'graphics_blocked';
  });
  const webgl = new THREE.WebGLRenderer({
    canvas,
    antialias: !preLow && query.get('aa') !== '0',
    powerPreference: 'high-performance',
  });
  noGraphics = '';
  return webgl;
}
export async function init3D() {
  renderer = await createRenderer();
  if (native) {
    pipelines = patientPipelines(renderer.backend);
    wholeShaders(renderer._nodes, menuIsUsed);
    drawShare = drawnInShares(renderer);
  }
  graphicsSetting = SIM.opt.gfx;
  lowEnd = pickTier(gpuName(renderer)) === 'low';
  renderer.userData = { ...(renderer.userData || {}), lowEnd };
  if (lowEnd) {
    surfaceSharpness(2);
    STREAM_RANGE.detail = 250;
    STREAM_RANGE.build = 340;
    STREAM_RANGE.drop = 480;
    STREAM_RANGE.mirror = 420;
    STREAM_RANGE.far = 920;
    STREAM_RANGE.farBuild = 980;
    STREAM_RANGE.farDrop = 1120;
    STREAM_RANGE.statics = 340;
    STREAM_RANGE.staticsDrop = 480;
    STREAM_RANGE.roads = 700;
    STREAM_RANGE.roadsDrop = 1000;
    STREAM_RANGE.poles = 220;
  }
  renderer.setPixelRatio(sharpest());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const look = (SIM.look = (location.search.match(/look=(\w+)/) || [])[1] || 'v2');
  const v2 = look !== 'v1';
  if (v2) {
    streetLook(renderer);
    renderer.toneMappingExposure = CLEAR_DAY.exp;
  }
  scene = new THREE.Scene();
  introLine = makeIntroLine(scene, renderer);
  testMark = makeTestMark(scene, renderer);
  laneGuide = makeLaneGuide(scene, renderer);
  reverseGuide = makeReverseGuide(scene, renderer);
  scene.background = new THREE.Color(0xcfe2f0);
  scene.fog = new THREE.Fog(0xcfe2f0, lowEnd ? 210 : 260, lowEnd ? 980 : 1300);
  SIM.hemi = v2
    ? new THREE.HemisphereLight(CLEAR_DAY.hS, CLEAR_DAY.hG, illuminanceToScene(CLEAR_DAY.skyLux))
    : new THREE.HemisphereLight(0xcfe2ff, 0x8b8f72, illuminanceToScene(30000));
  scene.add(SIM.hemi);
  const sun = v2
    ? new THREE.DirectionalLight(CLEAR_DAY.sunC, illuminanceToScene(CLEAR_DAY.sunLux))
    : new THREE.DirectionalLight(0xfff1dc, illuminanceToScene(60000));
  sun.castShadow = true;
  const shadowSize = lowEnd ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  if (native) sun.shadow.autoUpdate = false;
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = lowEnd ? -65 : -80;
  sc.right = sc.top = lowEnd ? 65 : 80;
  sc.near = 1;
  sc.far = 420;
  sun.shadow.bias = -0.0006;
  if (v2) {
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = lowEnd ? 1.5 : 2.5;
  }
  scene.add(sun, sun.target);
  SIM.sun = sun;
  SIM.sky = new THREE.Mesh(
    new THREE.SphereGeometry(1420, 24, 12),
    native
      ? new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, color: 0x91b3da })
      : new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
          vertexShader:
            'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float h = clamp(n.y, 0.0, 1.0); vec3 c = mix(vec3(0.812, 0.886, 0.941), vec3(0.27, 0.52, 0.86), pow(h, 0.5)); float s = max(dot(n, normalize(vec3(-0.5, 0.62, 0.35))), 0.0); c += vec3(1.0, 0.93, 0.78) * (pow(s, 700.0) * 2.0 + pow(s, 24.0) * 0.22);
           ${skyOutput}
         }`,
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
        color: new THREE.Color(0x9fb7c6),
        vertexColors: true,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    hm.userData.keep = true;
    SIM.sky.add(hm);
  }
  if (MAP.info?.city) {
    SIM.sky.children[0].scale.y = 0.55;
    SIM.skyline = makeSkyline(realTown());
    SIM.sky.add(SIM.skyline.mesh);
  }
  SIM.sky.renderOrder = 1;
  scene.add(SIM.sky);
  SIM.birds = makeBirds();
  scene.add(SIM.birds.mesh);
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
  vehInit(scene, envCityPatch, false, renderer.gpuEnv);
  if (MAP.info?.city) {
    const { near, capacity } = CROWD[lowEnd ? 'low' : 'full'];
    STREET.later(
      (onPerson) => loadCrowd(scene, envCityPatch, { reach: near, capacity, shadow: !lowEnd, onPerson }),
      residents.length + 1,
    );
  }
  carGroup = new THREE.Group();
  scene.add(carGroup);
  cockpit = buildCockpit(carGroup, renderer);
  calmCabin(carGroup, SIM.sun, native && renderer.cockpitNodes);
  crashSceneInit(scene, cockpit, renderer);
  {
    const seen = new Set();
    scene.traverse((o) => {
      for (const m of [].concat(o.material || [])) {
        if (seen.has(m) || m.isShaderMaterial) continue;
        seen.add(m);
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
  cockpit.strip = mirrorStrip(camera, cockpit.mirrors, renderer);
  cockpit.side = sideMirror(camera, cockpit.mirrors[2], renderer);
  sceneryBake(renderer);
  const size = () => {
    ladder = menuLadder = null;
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    standing.redraw();
    camera.aspect = window.innerWidth / window.innerHeight;
    cockpit.strip.resize(window.innerWidth, window.innerHeight);
    cockpit.side.resize(window.innerWidth, window.innerHeight);
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', size);
  size();
  work = pictureWork(graphicsClock(renderer));
  busOn('driveStart', () => ladder?.forgetSlow());
  envInit();
  openLadder();
  driven = ladder.level;
  applyLevel(driven);
  if (MAP.info.big) SIM.cityStream = cityStream();
  if (MAP.info.city) cabinBeforeRiver(carGroup);
}
function lightShadowTarget(light) {
  const sh = light.shadow;
  if (sh.map) {
    if (sh.map.depthTexture) sh.map.depthTexture.dispose();
    sh.map.dispose();
  }
  sh.map = new THREE.WebGLRenderTarget(sh.mapSize.x, sh.mapSize.y, { format: THREE.RedFormat });
  const depth = new THREE.DepthTexture(sh.mapSize.x, sh.mapSize.y, THREE.UnsignedIntType);
  depth.name = light.name + '.shadowMap';
  depth.format = THREE.DepthFormat;
  depth.compareFunction = renderer.state.buffers.depth.getReversed()
    ? THREE.GreaterEqualCompare
    : THREE.LessEqualCompare;
  depth.minFilter = THREE.LinearFilter;
  depth.magFilter = THREE.LinearFilter;
  sh.map.depthTexture = depth;
  sh.camera.updateProjectionMatrix();
}

function cityStream() {
  if (!native) lightShadowTarget(SIM.sun);
  const sc = SIM.sun.shadow.camera;
  sc.left = sc.bottom = -64;
  sc.right = sc.top = 64;
  sc.updateProjectionMatrix();
  const ready = streamInit(scene, {
    renderer,
    camera,
    mirrors: cockpit.mirrors.map((m) => m.cam),
    shadows: [SIM.sun],
    base: cityGraphUrl(MAP.town).replace(/graph\.json$/, ''),
    graph: realTown(),
    world: MAP.world ? () => MAP.world : null,
    roads: MAP.world ? { roads: [], nodes: [] } : mapRoads(MAP),
    skipRoads: true,
    worldLamps: MAP.world ? [] : W3.lamps || [],
    poles: W3.cityPoles,
    look: { ...(LOOKS[MAP.style] || LOOKS.vorstadt), walls: null, roofs: null },
    patch: envCityPatch,
    shared: envShared,
    setLamps: envStreamLamps,
    setProps: setStreetProps,
    setStorefronts: (storefronts) => {
      if (MAP.world) {
        const refresh = () => {
          setStreetPull(MAP.world.walk);
          setDeliveryPull(MAP.world.delivery);
        };
        busOn('worldChange', refresh);
        refresh();
        return;
      }
      const shops = shopList(storefronts);
      setStreetPull(streetPull(MAP, [...shops, ...stationList(realTown()?.places)]));
      setDeliveryPull(streetPull(MAP, shops));
    },
  });
  streamSquares(W3.squares, W3.roadSamples, P);
  if (MAP.world) busOn('worldChange', streamMapGrew);
  if (W3.sigGroup && !W3.sigGroup.userData.instanced) {
    streamAdoptObjects([...W3.sigGroup.children], scene);
    scene.remove(W3.sigGroup);
  }
  return ready;
}
export async function cityReady(limit = 90000, near = false) {
  if (!SIM.cityStream) return true;
  await SIM.cityStream;
  const t0 = performance.now();
  while (performance.now() - t0 < limit) {
    streamUpdate(camera.parent ? cameraAt() : camera, 0, 8, 2e7);
    const { first, dirty, next } = STREAM.trees ?? {};
    const idle = streamIdle(near ? STREAM_RANGE.detail : undefined) && !next && (first || !dirty);
    await new Promise((r) => setTimeout(r, idle ? 0 : 25));
    if (idle) return true;
  }
  return false;
}
async function treesReady() {
  const from = performance.now();
  do {
    streamUpdate(cameraAt(), 0, 8, 2e7);
    await rest();
  } while ((STREAM.trees?.dirty || STREAM.trees?.next) && performance.now() - from < TREES_MS);
}
export const ownRoad = { x: 0, y: 0, z: 0, h: 0, pitch: 0, c: 1, s: 0 };
export function standOnRoad(lead) {
  const { x, z, h } = leadPose(P, lead);
  const c = Math.cos(h);
  const s = Math.sin(h);
  const ox = x - c * CAR.cRear;
  const oz = z - s * CAR.cRear;
  let y = 0;
  let pitch = 0;
  const profiles = roadProfiles(MAP);
  if (profiles) {
    const loc = P.loc || locate(P.x, P.z, P.level || 0, P.e, P.h);
    let ground = null;
    if (P.jx?.node) ground = (gx, gz) => junctionHeight(P.jx.node.arms, profiles, gx, gz);
    else if (loc && loc.dist <= loc.e.hw + loc.e.sw + 3 && profiles.has(loc.e))
      ground = (gx, gz) => heightAt(profiles.get(loc.e), loc.e.poly.project(gx, gz).s);
    if (ground) {
      y = ground(ox, oz);
      if (y) pitch = Math.atan2(ground(ox + c * 2.6, oz + s * 2.6) - y, 2.6);
    }
  }
  return Object.assign(ownRoad, { x: ox, y, z: oz, h, pitch, c, s });
}
function placePlayer() {
  const lead = frameLead();
  const { x, y, z, h, pitch } = standOnRoad(lead);
  const lean = ownLean(P.ride.body, lead, calmView());
  carGroup.position.set(x, y + lean.heave - lean.pitch * CAR.cRear, z);
  carGroup.rotation.set(-lean.roll, -h, pitch + lean.pitch, 'YZX');
}
function cameraAt() {
  placePlayer();
  carGroup.updateMatrixWorld(true);
  return camera;
}
function programsReady(materials, onReady) {
  const total = materials.size;
  return new Promise((ok) => {
    const check = () => {
      for (const material of materials) {
        const program = renderer.properties.get(material).currentProgram;
        if (!program || program.isReady()) materials.delete(material);
      }
      onReady(total - materials.size);
      if (materials.size) setTimeout(check, 10);
      else ok(total);
    };
    check();
  });
}
let compiling = null;
async function compileView(target, eye, onProgress = null) {
  while (compiling) await compiling;
  SIM.sun.shadow.needsUpdate = true;
  renderer.setRenderTarget(target);
  const compiled = renderer.compileAsync(scene, eye, null, onProgress);
  renderer.setRenderTarget(null);
  const free = () => (compiling = null);
  compiling = compiled.then(free, free);
  await compiled;
}
function drawOnePoint() {
  const [mirrorView] = cockpit.mirrors;
  try {
    if (mirrorView) {
      renderer.setRenderTarget(mirrorView.rt);
      renderer.render(scene, mirrorView.cam);
      renderer.setRenderTarget(null);
    }
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.shadowMap.needsUpdate = true;
  }
}
const fleetCars = () => Object.values(VR.fleet ?? {}).flatMap(({ bodies }) => bodies?.slice(0, 1) ?? []);
async function picturesReady() {
  const walls = MAP.world ? placeWalls() : null;
  await Promise.all([surfacesReady(), facadesReady()]);
  if (walls) renderer.initTexture(walls);
}
function compileMirror() {
  const [mirror] = cockpit.mirrors;
  if (!mirror) return null;
  mirrorsReady = false;
  return compileView(mirror.rt, mirror.cam)
    .catch(() => {})
    .then(() => (mirrorsReady = true));
}
export const completeStreet = () =>
  STREET.finish(async () => {
    if (!MAP.info?.city) return;
    if (native) {
      const clear = warmStandIns(STREAM.group);
      try {
        await warmCrowd(async () => {
          await compileView(sceneTarget(), camera);
          compileMirror();
        });
      } finally {
        clear();
      }
      return;
    }
    await programsReady(renderer.compile(scene, camera), () => {});
    await warmCrowd(drawOnePoint);
  });
const WARM_STEPS = 12;
const COMPILE_STEPS = 8;
const SHARES = 4;
const TREES_MS = 2000;
async function warmNative(onStep) {
  const start = performance.now();
  const tiles = cityReady(90000, true);
  await VR.fleetReady;
  await Promise.all([tiles, picturesReady()]);
  const filesReady = performance.now() - start;
  let told = 0;
  const upTo = (step) => {
    while (told < step) onStep(++told, WARM_STEPS);
  };
  upTo(1);
  const cool = SIM.cityStream ? warmTiles(camera.getWorldPosition(CAMERA_AT)) : null;
  await inSteps(measuring(scene));
  const clear = warmStandIns(scene);
  let mirror;
  try {
    await compileView(sceneTarget(), camera, ({ loaded, total }) =>
      upTo(1 + Math.floor((COMPILE_STEPS * loaded) / total)),
    );
    upTo(1 + COMPILE_STEPS);
    mirror = compileMirror();
  } finally {
    clear();
    cool?.();
  }
  await mirror;
  if (SIM.cityStream) await treesReady();
  const driverView = async () => {
    dashDraw(cockpit.dash, false);
    await pause();
    for (const part of [...cockpit.mirrors, 'windscreen']) {
      const shares = menuIsUsed() ? SHARES : 1;
      for (let share = 0; share < shares; share++) {
        await pipelines.drawUntilReady(() => {
          SIM.sun.shadow.needsUpdate = true;
          drawShare(share, shares, () => render(SIM.state === 'street', undefined, part));
        });
        await pause();
      }
    }
  };
  await practiseCrash(fleetCars(), VR.list ?? [], driverView, pause);
  upTo(WARM_STEPS - 1);
  if (sceneTarget())
    for (const kind of ['plain', 'day', 'night']) {
      await pipelines.drawUntilReady(() => drawMain(kind));
      await pause();
    }
  upTo(WARM_STEPS);
  return filesReady;
}
export async function warmUp(onStep) {
  if (native && MAP.info?.city) {
    STREET.first(warmNative, WARM_STEPS);
    STREET.start();
    return null;
  }
  if (native) {
    const filesReady = await warmNative(onStep);
    STREET.start();
    return filesReady;
  }
  const tiles = cityReady(90000, true);
  await VR.fleetReady;
  const main = renderer.compile(scene, camera);
  const count = main.size;
  const total = count * 3;
  await programsReady(main, (ready) => onStep(ready, total));
  const [mirrorView] = cockpit.mirrors;
  if (mirrorView) {
    renderer.setRenderTarget(mirrorView.rt);
    const mirror = renderer.compile(scene, mirrorView.cam);
    renderer.setRenderTarget(null);
    await programsReady(mirror, (ready) => onStep(count + ready, total));
  }
  const compiled = performance.now();
  await tiles;
  await picturesReady();
  const filesReady = performance.now() - compiled;
  STREET.start();
  if (MAP.info?.city) drawOnePoint();
  await practiseCrash(fleetCars(), VR.list ?? [], () => {
    renderer.shadowMap.needsUpdate = true;
    drawOnePoint();
  });
  render(SIM.state === 'street');
  onStep(total, total);
  return filesReady;
}
const onTouch = () => document.documentElement.classList.contains('touch');
const drawMirror = mirrorBatches();
const mirrorTurns = mirrorPace();
const mirrorFrustum = new THREE.Frustum();
const localViewProjection = new THREE.Matrix4();

const menuShown = () => SIM.state === 'menu' || (SIM.state === 'onboard' && !!SIM.obStage);
let streetShown = false;
function streetSettled() {
  if (!mirrorsReady || !streamIdle()) return false;
  findKerbObstacles();
  return true;
}
function attractMode(now) {
  const view = { scene, camera, carGroup };
  const wanted = menuShown();
  if (wanted && !ATTRACT.on) {
    attractStart(view, !streetShown);
    streetShown = true;
  }
  if (!wanted && ATTRACT.on) {
    attractStop(view);
    for (const m of cockpit.mirrors) m.inView = false;
    sceneryUpdate(P.x, P.z, true);
  }
  if (wanted) attractCamera(camera, now, streetSettled);
  return wanted;
}
const turnGaze = { yaw: 0, fov: 0, last: 0 };
const reducedMotionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const reducedMotion = () => !!reducedMotionQuery?.matches;
const calmView = () => SIM.opt.carMotion === false || reducedMotion();

const BACK_VIEW = { eye: new THREE.Vector3(0.4, 1.36, 0), fov: 62 };
function driverCamera(now) {
  const { lookYaw, lookPitch, wheel } = driverNow();
  const lean = HT.on && HT.face;
  const o = SIM.opt;
  const dt = turnGaze.last ? Math.min(0.1, (now - turnGaze.last) / 1000) : 1 / 60;
  turnGaze.last = now;
  const gaze = turnGazeStep(
    turnGaze,
    {
      enabled: o.turnLook !== false && SIM.state === 'drive',
      reducedMotion: reducedMotion(),
      headTracking: lean,
      manualLook: !!(P.lookKey || P.apLook || P.padLook != null || Math.abs(lookYaw) > 0.15),
      reversing: P.gear === 'R' || P.sv < -0.05,
      sv: P.sv,
      yawRate: P.yawRate,
      curvature: P.steeringCurvature,
    },
    dt,
  );
  const own = driverView(o, camera.aspect);
  const sR = smooth01((-lookYaw - 1.25) / 0.55);
  const sL = smooth01((lookYaw - 1.15) / 0.45);
  const sBack = smooth01((-lookYaw - 1.9) / 0.8);
  const seated = 1 - smooth01((Math.abs(lookYaw) - 1.07) / 0.38);
  const leanK = 1 - 0.7 * Math.max(sR, sL);
  SIM.shPose = sR || sL ? (sR > sL ? -sR : sL) : 0;
  camera.position.set(
    CAR.eye[0] + own.seatX * seated + (lean ? HT.leanF * leanK : 0) + sR * 0.12 + sL * 0.11,
    CAR.eye[1] + own.seatH * seated + sR * 0.06 + sL * 0.015,
    CAR.eye[2] - (lean ? HT.leanX * leanK : 0) + sR * 0.28 - sL * 0.1,
  );
  camera.position.lerp(BACK_VIEW.eye, sBack);
  {
    const ahead = own.fov + (reducedMotion() ? 0 : sR * 6 + sL * 4) + gaze.fov;
    const f = ahead + (BACK_VIEW.fov - ahead) * sBack;
    if (Math.abs(camera.fov - f) > 0.01) {
      camera.fov = f;
      camera.updateProjectionMatrix();
    }
  }
  if (SIM.aim !== false) {
    SIM.aim = false;
    carGroup.updateMatrixWorld(true);
    const w = carGroup.localToWorld(new THREE.Vector3(CAR.eye[0] + own.seatX, CAR.eye[1] + own.seatH, CAR.eye[2]));
    for (const m of cockpit.mirrors) {
      m.pl.lookAt(w);
      m.hs.lookAt(w);
    }
  }
  const mirLean = lean && Math.abs(HT.leanX) > 0.02 ? Math.sign(HT.leanX) * (Math.abs(HT.leanX) - 0.02) * 0.3 : 0;
  for (const m of cockpit.mirrors) m.cam.rotation.y = Math.PI / 2 + m.yaw + mirLean;
  camera.rotation.y = -Math.PI / 2 + lookYaw + gaze.yaw;
  const steady = headTurn(ownLean(P.ride.body, frameLead(), calmView()), lookYaw + gaze.yaw, calmView());
  camera.rotation.x = lookPitch + steady.x - 0.07 * Math.max(0, 1 - Math.abs(lookYaw)) - 0.1 * sR - 0.05 * sL;
  camera.rotation.z = steady.z;
  headThrow(camera, calmView());
  cockpit.spin.rotation.z = -wheel;
}
function centreOn(fx, fz) {
  sceneryUpdate(fx, fz);
  SIM.sky.position.set(fx, 0, fz);
  SIM.skyline?.at(fx, fz);
  SIM.birds.update(fx, fz, TR.time + frameLead(), !SIM.env?.dark && !SIM.env?.rain);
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
    const sc = SIM.sun.shadow.camera;
    const tex = (sc.right - sc.left) / SIM.sun.shadow.mapSize.x;
    const a = Math.round((fx * sn.u.x + fz * sn.u.z) / tex) * tex;
    const b = Math.round((fx * sn.v.x + fz * sn.v.z) / tex) * tex;
    const c = fx * D.x + fz * D.z;
    const tx = sn.u.x * a + sn.v.x * b + D.x * c;
    const ty = sn.u.y * a + sn.v.y * b + D.y * c;
    const tz = sn.u.z * a + sn.v.z * b + D.z * c;
    SIM.sun.target.position.set(tx, ty, tz);
    SIM.sun.position.set(tx + so.x, ty + so.y, tz + so.z);
  }
}
let level = FULL;
let driven = FULL;
let ladder = null;
let menuLadder = null;
let work = null;
let noted = null;
let stored = null;
let graphicsSetting;
let heldBack = 0;
const standing = stillPicture();
const sharpest = () => Math.min(window.devicePixelRatio || 1, lowEnd ? 1 : 1.5);
const deviceKey = () =>
  [
    native ? 'webgpu' : 'webgl',
    gpuName(renderer),
    lowEnd ? 'low' : 'standard',
    `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio || 1}`,
  ].join('|');
const ladderSteps = () => ({ graphics: 6, script: lowEnd ? 2 : 3, gfx: graphicsSetting });
function openLadder() {
  let saved = null;
  try {
    stored = localStorage.getItem(QUALITY_KEY);
    saved = rememberedLevel(stored, deviceKey(), Date.now(), ladderSteps());
  } catch (e) {}
  noted = saved;
  if (!saved) stored = null;
  ladder = pictureLadder({ ...ladderSteps(), current: driven, start: saved, remembered: !!saved });
}
function remember(settled) {
  if (!settled || settled === noted) return;
  noted = settled;
  const lowered = settled.graphics > 0 || settled.script > 0 || settled.hold;
  try {
    if (lowered) {
      const text = levelToRemember(settled, deviceKey(), Date.now(), graphicsSetting, stored);
      if (text !== stored) localStorage.setItem(QUALITY_KEY, text);
      stored = text;
    } else if (stored) {
      localStorage.removeItem(QUALITY_KEY);
      stored = null;
    }
  } catch (e) {}
}
function applyLevel(next) {
  level = next;
  const ratio = pixelRatioAt(level.graphics, sharpest(), lowEnd ? 0.65 : 0.75);
  if (Math.abs(ratio - renderer.getPixelRatio()) > 0.001) renderer.setPixelRatio(ratio);
  heldBack = level.script + (lowEnd ? 1 : 0);
  if (STREAM.props) STREAM.props.reach = heldBack >= 3 ? PROPS_CUT : 1;
  if (STREAM.trees) reachTrees(STREAM.trees.T, treeReach(level, lowEnd));
}
export const behindThePlacePicture = () =>
  !STREET.state.whole && document.documentElement.classList.contains('street-coming');
const menuIsUsed = () => behindThePlacePicture() && !document.documentElement.classList.contains('booting');
const pause = () => (menuIsUsed() ? rest() : null);
export function drawFrame(now, startedAt) {
  if (behindThePlacePicture()) return;
  if (!standing.due(SIM.state, now, !$('settings').hidden)) return;
  const driving = SIM.state === 'drive';
  const side = driving ? 'drive' : menuShown() ? 'menu' : 'other';
  const spent = work.of(side);
  if (document.hidden || side === 'other') {
    render();
    return;
  }
  if (driving && !ladder) openLadder();
  if (!driving) menuLadder ??= pictureLadder({ graphics: 6, script: 0, current: { ...driven, script: 0 } });
  const steps = driving ? ladder : menuLadder;
  const due = steps.tick(now, spent);
  if (!due) return;
  if (driving) {
    driven = ladder.level;
    applyLevel(driven);
    remember(ladder.settled(now));
  } else applyLevel({ ...menuLadder.level, script: driven.script });
  work.measure(() => render(false, now), startedAt);
}
const tenths = (ms) => (ms == null ? null : Math.round(ms * 10) / 10);
export function pictureReport() {
  const usual = ladder?.usual;
  return {
    renderer: native ? 'webgpu' : 'webgl',
    webgpuOffered: !!Reflect.get(navigator, 'gpu'),
    chip: gpuName(renderer),
    slowSeconds: (ladder?.slow.ms ?? 0) / 1000,
    slowSide: ladder?.slow.side ?? null,
    picture: {
      picture_low: lowEnd,
      picture_graphics_step: driven.graphics,
      picture_script_step: driven.script,
      picture_half_rate: driven.hold,
      picture_changes: usual?.changes ?? 0,
      picture_script_ms: tenths(usual?.script),
      picture_graphics_ms: tenths(usual?.graphics),
    },
  };
}
function shadowDue() {
  const base =
    MAP.info?.city && ['drive', 'accident'].includes(SIM.state) && SIM.shadowEvery === 1 ? 2 : (SIM.shadowEvery ?? 1);
  if (base <= 0) return false;
  return SIM.frame % shadowTurn(base, level, lowEnd) === 0;
}
const SIGNAL_MARGIN = 200;
const CAMERA_AT = new THREE.Vector3();
const trafficView = trafficVisibility();
const mirrorExtras = () => [SIM.birds.mesh, ...Object.values(W3.sigLenses ?? {})];
export const render = (street = false, shownAt = performance.now(), driverPart = '') =>
  onePicture(() => drawPicture(street, shownAt, driverPart));
let finish = null;
const SUN_DIR = new THREE.Vector3();
const SUN_POS = new THREE.Vector3();
const CAM_FWD = new THREE.Vector3();
function updateSunGlare() {
  const aspect = Math.max(0.5, camera.aspect || 1.6);
  if (SIM.env?.fog || !SIM.sunOff) {
    finish.sunScreen.value.set(0.5, 0.2, 0, aspect);
    return;
  }
  SUN_DIR.copy(SIM.sunOff).normalize();
  camera.getWorldDirection(CAM_FWD);
  const facing = CAM_FWD.dot(SUN_DIR);
  if (facing <= 0.2) {
    finish.sunScreen.value.set(0.5, 0.2, 0, aspect);
    return;
  }
  camera.getWorldPosition(SUN_POS).addScaledVector(SUN_DIR, 200).project(camera);
  const u = SUN_POS.x * 0.5 + 0.5;
  const v = 0.5 - SUN_POS.y * 0.5;
  const intensity = Math.min(1, ((facing - 0.2) / 0.8) ** 1.6) * (SIM.cond?.weather === 'bewoelkt' ? 0.18 : 0.72);
  finish.sunScreen.value.set(u, v, intensity, aspect);
  finish.sunTint.value.set(SIM.sun.color.r, SIM.sun.color.g, SIM.sun.color.b);
}
const SIGNAL_GLOW = 1.38;
function sceneTarget() {
  if (!renderer.finishedPicture || lowEnd) return null;
  finish ??= renderer.finishedPicture(renderer);
  return finish.fit();
}
const finishFor = (graphics) =>
  !renderer.richPicture(graphics) ? 'plain' : SIM.env?.dark || SIM.env?.rain ? 'night' : 'day';
function drawMain(kind = null) {
  const target = sceneTarget();
  const look = target && (kind ?? finishFor(level.graphics));
  if (target) W3.sigLenses?.round?.material.color.setScalar(look === 'plain' ? 1 : SIGNAL_GLOW);
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  if (!target) return;
  renderer.setRenderTarget(null);
  if (look === 'night') finish.strength.value = SIM.env?.dark ? 0.34 : 0.24;
  if (look === 'day') updateSunGlare();
  finish[look].render();
}
function drawPicture(street, shownAt, driverPart) {
  placePlayer();
  const now = performance.now();
  const attract = street || (!driverPart && attractMode(shownAt));
  if (street) centreOn(camera.position.x, camera.position.z);
  else if (attract) centreOn(ATTRACT.focus.x, ATTRACT.focus.z);
  else {
    driverCamera(now);
    centreOn(P.x, P.z);
    cabinFrame(carGroup, SIM.sunOff);
  }
  if (STREAM.on) streamUpdate(camera, 0);
  if (!attract && SIM.frame % 3 === 0) dashDraw(cockpit.dash, (TR.time * 1.5) % 1 < 0.5);
  const signalReach = MAP.info?.city ? (lowEnd ? 300 : 420) : camera.far + SIGNAL_MARGIN;
  updateSignals(TR.time, camera.getWorldPosition(CAMERA_AT), signalReach);
  const cutTraffic = heldBack >= 2 && !attract;
  const visible = MAP.info?.city
    ? trafficView(camera, attract ? null : cockpit.mirrors, cutTraffic ? TRAFFIC_CUT : null)
    : null;
  vehSync(
    TR.time,
    street ? camera.position : P,
    visible,
    attract && !street ? attractCar() : null,
    frameLead(),
    (cutTraffic ? CROWD_CUT : CROWD)[lowEnd ? 'low' : 'full'],
  );
  envFrame();
  if (!attract) crashFrame(camera, carGroup.position.y, frameLead());
  carGroup.visible = !attract;
  introLine(!attract);
  testMark(!attract);
  laneGuide(!attract);
  reverseGuide(!attract);
  SIM.frame++;
  if (attract) {
    cockpit.side.show(false);
    (native ? SIM.sun.shadow : renderer.shadowMap).needsUpdate = shadowDue();
    renderer.setRenderTarget(null);
    pipelines.draw(() => drawMain());
    return;
  }
  camera.updateMatrix();
  localViewProjection.copy(camera.matrix).invert().premultiply(camera.projectionMatrix);
  mirrorFrustum.setFromProjectionMatrix(localViewProjection, camera.coordinateSystem);
  const mirror = cockpit.mirrors.includes(driverPart) ? driverPart : null;
  if (driverPart !== 'windscreen') drawMirrors(shownAt, mirror);
  if (mirror) return;
  (native ? SIM.sun.shadow : renderer.shadowMap).needsUpdate = shadowDue();
  renderer.setRenderTarget(null);
  pipelines.draw(() => drawMain());
}
function drawMirrors(shownAt, only = null) {
  const checking = P.lookKey === 'mirror' && SIM.state === 'drive';
  const opening = cockpit.strip.show(checking);
  const side = cockpit.side.show(!checking && !HT.on && !onTouch() && Math.abs(P.lookYaw) < 1.25);
  const city = MAP.info?.city;
  mirrorTurns.next(shownAt);
  mirrorRound(cockpit.mirrors, {
    renderer,
    glow: envMirror,
    pace: mirrorTurns,
    visible: (m, i) => (only ? m === only : checking || (side && i === 2) || mirrorFrustum.intersectsSphere(m.bounds)),
    due: (m, i) =>
      only ||
      opening ||
      P.lookAt === m.key ||
      P.lookTgt === m.key ||
      (city ? mirrorTurns.due(i, SIM.frame, heldBack >= 1) : i === 0 || i === 1 + (SIM.frame & 1)),
    draw(m) {
      const reflect = () => pipelines.draw(() => renderer.render(scene, m.cam));
      if (city && STREAM.on && VR.tr) drawMirror(m.cam, VR.list, STREAM.trees.T, reflect, mirrorExtras());
      else reflect();
    },
  });
}
