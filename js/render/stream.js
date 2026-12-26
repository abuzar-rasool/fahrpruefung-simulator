import { CITY_PICTURES } from './city-pictures.js';
import { CITY_TOWN, cityGraphUrl } from '../core/map.js';
import { cityDetails } from './city-details.js';
import { fixedFrustum, staticInstanceCells, instanceSource, showProps } from './visibility.js';
import * as THREE from 'three';
import { pictureTexture } from './pictures.js';
import { blendFacade, glazing, grainAtStreetLevel, loadPictures, paverPhoto, photoPending } from './surfaces.js';
import { facadeMaterial, facadePhotos } from './facade-material.js';
import { coverGround, loadCover, worldCover } from './ground-cover.js';
import { shellWindows } from './shell-windows.js';
import { cityGround, cutsNear, tunnelCuts } from './tunnel-ground.js';
import { bridgeSteps, pierFootings } from './bridges.js';
import { RIVER_ORDER } from './river.js';
import { waterMaterial } from './river-water.js';
import { GLOW_KINDS, LOD2_KINDS } from './lod2mesh.js';
import { ROAD_COLOURS, STREAM_TILE, graphRoads, roadIndex, signalHeads } from './stream-mesh.js';
import { ROAD_LAYERS } from './road-tiles.js';
import { roadSheets } from './road-sheets.js';
import { PROP_FIELDS, TREE_FIELDS } from './stream-detail.js';
import { LAMP_HEADS, propMaterials, propsLoad } from './props.js';
import { WIND, makeTrees, treeMaterials, treesBake, treesBuild, treesLight, treesUpdate } from './trees.js';
import { SIM } from '../core/state.js';
import { inSteps, rest } from './patient.js';
import { squareStream } from './square-stream.js';
import { keyOf, rectDistance, squareAt } from './squares.js';
import {
  asphaltTexture,
  curtainWallTile,
  displayWindows,
  grassTexture,
  hedgeTexture,
  officeGlowTile,
  pavingTexture,
  roadPaintTexture,
  roofTile,
  shopGlowTile,
  shopSigns,
  storefrontSigns,
  shopTile,
  signTexture,
  wireTexture,
} from './textures.js';

export const STREAM_LAYER = { detail: 2, mirror: 3, far: 4 };
export const STREAM_RANGE = {
  statics: 500,
  staticsDrop: 700,
  roads: 900,
  roadsDrop: 1200,
  mirrorSignals: 120,
  mirrorDetail: 56,
  detail: 350,
  build: 450,
  drop: 600,
  mirror: 600,
  far: 1300,
  farBuild: 1350,
  farDrop: 1500,
  signals: 400,
  poles: 340,
};

export const STREAM = {
  on: false,
  scene: null,
  group: null,
  tiles: new Map(),
  ready: [],
  jobs: new Map(),
  workers: [],
  busy: [],
  nextId: 1,
  mats: {},
  signals: null,
  heads: [],
  terrain: null,
  supports: [],
  at: { x: 0, z: 0 },
  stats: {
    uploads: 0,
    uploadMs: 0,
    maxUploadMs: 0,
    bytes: 0,
    built: 0,
    workerMs: 0,
    propsMs: 0,
    treesMs: 0,
    treeBuildMs: 0,
    bakeMs: 0,
  },
  opts: null,
  cover: null,
  city: null,
  statics: new Map(),
  squares: null,
  sheets: null,
  sheetsDirty: false,
};

function lambert(o) {
  return new THREE.MeshLambertMaterial(Object.assign({ side: THREE.DoubleSide }, o || {}));
}

function pbr(options, simple = false) {
  const {
    normalMap = null,
    normalScale = null,
    roughness = 0.86,
    metalness = 0,
    envMapIntensity = 0.3,
    ...o
  } = options;
  if (simple) return lambert(o);
  return new THREE.MeshStandardMaterial(
    Object.assign(
      { side: THREE.DoubleSide },
      { roughness, metalness, envMapIntensity },
      normalMap && { normalMap, normalScale },
      o,
    ),
  );
}

function loadNormal(href, repeat = 2) {
  const { texture: t, ready } = pictureTexture(href);
  photoPending(ready);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

function materials(opts, detailed) {
  const simple = !!opts.renderer?.userData?.lowEnd;
  const tex = {
    shop: shopTile(),
    roof: roofTile(),
    glass: curtainWallTile(),
  };
  const glow = {
    shop: shopGlowTile(),
    glass: officeGlowTile(),
  };
  if (detailed) {
    tex.shop = displayWindows(tex.shop, false);
    glow.shop = displayWindows(glow.shop, true);
  }
  const roofNorm = detailed && !simple ? loadNormal(CITY_PICTURES.roofNormal, 1.5) : null;
  const mats = {};
  for (const k of ['shop', 'roof', 'glass']) {
    tex[k].colorSpace = THREE.SRGBColorSpace;
    const extra =
      detailed && k === 'roof'
        ? { normalMap: roofNorm, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.76 }
        : k === 'shop'
          ? { roughness: 0.42 }
          : k === 'glass'
            ? { roughness: 0.2, metalness: 0.45, envMapIntensity: 1.1 }
            : { roughness: 0.86 };
    mats[k] = detailed
      ? pbr({ vertexColors: true, map: tex[k], ...extra }, simple)
      : lambert({ vertexColors: true, map: tex[k] });
    if (GLOW_KINDS[k]) {
      mats[k].userData.envWin = GLOW_KINDS[k];
      mats[k].userData.envWinMap = glow[k];
    }
  }
  mats.yardSign = lambert({ vertexColors: true, map: signTexture('PRÜFSTELLE') });
  const signs = shopSigns();
  signs.colorSpace = THREE.SRGBColorSpace;
  mats.sign = lambert({ vertexColors: true, map: signs });
  mats.sign.userData.envWin = 'sign';
  mats.sign.userData.envWinMap = signs;
  mats.plain = detailed ? pbr({ vertexColors: true, roughness: 0.9 }, simple) : lambert({ vertexColors: true });
  mats.wire = lambert({ vertexColors: true, map: wireTexture(), alphaTest: 0.45 });
  mats.hedge = lambert({ vertexColors: true, map: hedgeTexture() });
  const asphT = asphaltTexture();
  if (detailed) grainAtStreetLevel(mats.plain, asphT);
  const mark = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  mats.asph = lambert({ color: ROAD_COLOURS.asph, map: asphT });
  mats.zone = lambert({ color: ROAD_COLOURS.zone, map: asphT });
  mats.ab = lambert({ color: ROAD_COLOURS.ab, map: asphT });
  mats.walk = lambert({ color: ROAD_COLOURS.walk, map: pavingTexture() });
  mats.kerb = lambert({ color: ROAD_COLOURS.kerb });
  mats.kerbV = lambert({ color: ROAD_COLOURS.kerbV });
  mats.support = lambert({ color: 0xffffff });
  mats.white = lambert({ color: ROAD_COLOURS.white, map: roadPaintTexture(), ...mark });
  mats.shell = lambert({ vertexColors: true });
  mats.water = waterMaterial(opts.renderer, opts.shared);
  for (const [k, { wet }] of Object.entries(ROAD_LAYERS)) if (wet && mats[k]) mats[k].userData.envWet = 1;
  mats.walk.userData.envWet = 0.75;
  for (const m of Object.values(mats)) if (opts.patch) opts.patch(m);
  mats.lid = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const gpu = opts.renderer?.gpuSurfaces;
  if (opts.patch) shellWindows(mats.shell, gpu);
  const photos = detailed ? facadePhotos() : null;
  if (detailed && opts.patch) {
    glazing([mats.shop], gpu);
    if (gpu)
      photos.walls.ready.then(() => photos.walls.map.value && gpu.plaster(mats.plain, photos.walls.map.value, asphT));
  }
  mats.win = facadeMaterial({
    renderer: opts.renderer,
    patch: opts.patch,
    shared: opts.shared,
    photos,
    reach: STREAM_RANGE.detail,
  });
  if (gpu) gpu.towers(mats.glass, gpu.uniforms);
  for (const k of ['roof', 'glass']) blendFacade(mats[k], STREAM_RANGE.detail);
  return mats;
}

function terrainShape(roads, cuts, grass) {
  const size = 3600;
  grass.repeat.set(size / 6.43, size / 6.43);
  let geo;
  if (cuts.length) {
    const { pos, uv, idx } = cityGround(roads, cuts);
    grass.repeat.set(1, 1);
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
  } else geo = new THREE.PlaneGeometry(size, size, 1, 1);
  return geo;
}

function terrain(opts, roads, detailed) {
  const grass = grassTexture();
  const cuts = tunnelCuts(roads);
  const geo = terrainShape(roads, cuts, grass);
  const mesh = new THREE.Mesh(
    geo,
    lambert({ color: 0x6c725a, map: grass, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 }),
  );
  if (!cuts.length) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.06;
  }
  mesh.receiveShadow = true;
  mesh.userData.tileRepeat = cuts.length ? 0 : 6.43;
  if (detailed) {
    const img = new Image();
    img.onload = () => {
      const ctx = grass.image.getContext('2d');
      ctx.globalAlpha = 0.9;
      ctx.drawImage(img, 0, 0, grass.image.width, grass.image.height);
      ctx.globalAlpha = 0.62;
      ctx.globalCompositeOperation = 'color';
      ctx.fillStyle = '#6a8a3e';
      ctx.fillRect(0, 0, grass.image.width, grass.image.height);
      grass.colorSpace = THREE.SRGBColorSpace;
      grass.needsUpdate = true;
      mesh.material.color.setRGB(0.62, 0.66, 0.56);
    };
    img.src = CITY_PICTURES.grass;
  }
  mesh.renderOrder = 0.5;
  if (STREAM.cover) coverGround(mesh.material, STREAM.cover, paverPhoto(), opts.renderer);
  if (opts.patch) opts.patch(mesh.material);
  return mesh;
}

function signalMeshes(heads) {
  const count = Math.max(1, heads.length);
  const pole = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.06, 0.06, 3.4, 6).translate(0, 1.7, 0),
    lambert({ color: 0x3c4043 }),
    count,
  );
  const box = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.32, 0.95, 0.3).translate(0, 2.85, 0),
    lambert({ color: 0x24272a }),
    count,
  );
  for (const m of [pole, box]) {
    m.count = 0;
    m.visible = heads.length > 0;
    m.castShadow = true;
    m.frustumCulled = false;
  }
  return { pole, box };
}

async function startWorkers(opts, init) {
  const n = opts.workers || 2;
  for (let k = 0; k < n; k++) {
    const w = opts.makeWorker
      ? opts.makeWorker()
      : new Worker(new URL('./stream-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => onWorker(k, data);
    w.postMessage(init);
    STREAM.workers.push(w);
    STREAM.busy.push(0);
    await rest();
  }
}

const RETRY = { first: 2000, last: 60000 };
function onWorker(k, data) {
  if (data.type === 'ready') return;
  const job = STREAM.jobs.get(data.id);
  STREAM.jobs.delete(data.id);
  STREAM.busy[k]--;
  if (!job) return;
  const tile = STREAM.tiles.get(job.key);
  if (data.type === 'error') {
    if (tile) {
      tile.pending = false;
      tile.failed = data.message;
      tile.retryAt = performance.now() + Math.min(RETRY.last, RETRY.first * 2 ** tile.failures++);
    }
    return;
  }
  STREAM.stats.workerMs += data.result.ms;
  STREAM.ready.push({ key: job.key, result: data.result });
}

async function bridgeSupports(roads) {
  if (!roads.some((r) => r.sections || r.flat)) return;
  const groups = await inSteps(bridgeSteps(roads, roadIndex(roads, [], STREAM_TILE), STREAM_TILE));
  await rest();
  if (groups.size) {
    const boxes = [...groups.values()].flat();
    addFootings(boxes);
    const mesh = supportMesh(boxes, STREAM.mats.support);
    STREAM.fixed.push(staticInstanceCells(mesh, STREAM_RANGE.far));
    STREAM.group.add(mesh);
    freeze(mesh);
    STREAM.supports.push(mesh);
  }
}

function addFootings(boxes) {
  const below = pierFootings(boxes);
  if (!below.length) return;
  const mesh = supportMesh(below, STREAM.mats.support);
  mesh.name = 'pierFootings';
  mesh.renderOrder = RIVER_ORDER.bed;
  mesh.castShadow = false;
  STREAM.fixed.push(staticInstanceCells(mesh, STREAM_RANGE.detail));
  STREAM.group.add(mesh);
  freeze(mesh);
  STREAM.supports.push(mesh);
}

function supportMesh(boxes, material) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 0);
  const matrices = new Float32Array(boxes.length * 16);
  const colours = new Float32Array(boxes.length * 3);
  const colour = new THREE.Color();
  boxes.forEach(([x, y, z, angle, length, height, width, hex], i) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    matrices.set([c * length, 0, -s * length, 0, 0, height, 0, 0, s * width, 0, c * width, 0, x, y, z, 1], i * 16);
    colour.setHex(hex).toArray(colours, i * 3);
  });
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(colours, 3);
  mesh.count = boxes.length;
  mesh.name = 'bridgeSupports';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

function poleMesh(poles, sample) {
  const mesh = new THREE.InstancedMesh(sample.geometry.clone(), sample.material, poles.length);
  const d = new THREE.Object3D();
  poles.forEach((p, i) => {
    d.position.set(p.x, p.y || 0, p.z);
    d.scale.set(p.r || 1, p.h, p.r || 1);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  mesh.name = 'signPoles';
  return mesh;
}

export async function loadFronts(base, { fronts, frontages }) {
  if (!fronts) return frontages;
  try {
    const res = await fetch(base + fronts.file);
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()).fronts;
  } catch (err) {
    console.warn('House fronts unavailable', err);
    return undefined;
  }
}

async function loadPlaces(base, { oldPlaces }) {
  if (!oldPlaces) return null;
  const res = await fetch(base + oldPlaces.file).catch(() => null);
  return res?.ok ? (await res.json()).places : [];
}

async function loadShops(base, { storefronts, shopNames }) {
  if (!shopNames) return storefronts;
  const res = await fetch(base + shopNames.file).catch(() => null);
  return res?.ok ? (await res.json()).shops : [];
}

export async function streamInit(scene, opts) {
  streamDispose();
  STREAM.opts = opts;
  STREAM.scene = scene;
  const base = opts.base || cityGraphUrl(opts.graph?.id || CITY_TOWN).replace(/graph\.json$/, '');
  const graph = opts.graph || (await (await fetch(base + 'graph.json')).json());
  const index = opts.index || (await (await fetch(base + 'index.json')).json());
  const world = opts.world?.().manifest;
  const cover = world ? world.cover && worldCover(world.cover, opts.world) : loadCover(base, index.cover);
  const fronts = world?.fronts ? null : loadFronts(base, index);
  const [shops, oldPlaces] = await Promise.all([loadShops(base, index), loadPlaces(base, index)]);
  const { roads, nodes } = opts.roads || graphRoads(graph);
  STREAM.group = new THREE.Group();
  STREAM.group.name = 'stream';
  STREAM.group.matrixAutoUpdate = false;
  scene.add(STREAM.group);
  scene.matrixAutoUpdate = false;
  scene.updateMatrix();
  if (scene.matrixWorldAutoUpdate) {
    scene.matrixWorldAutoUpdate = false;
    const before = scene.onBeforeRender;
    scene.onBeforeRender = function (...args) {
      if (!picture.open || !picture.placed) updateWorld(scene, false);
      picture.placed = true;
      return before.apply(this, args);
    };
  }
  opts.setStorefronts?.(shops);
  const detailed = shops != null;
  if (detailed) await loadPictures();
  STREAM.mats = materials(opts, detailed);
  await rest();
  STREAM.fixed = opts.poles ? [staticInstanceCells(opts.poles, STREAM_RANGE.poles)] : [];
  await bridgeSupports(roads);
  await rest();
  const geo = propsLoad();
  await rest();
  STREAM.props = { geo, mats: propMaterials() };
  await rest();
  for (const m of new Set(Object.values(STREAM.props.mats))) if (opts.patch) opts.patch(m);
  let near = null;
  STREAM.trees = { T: makeTrees(detailed), dirty: false, at: -1e9, rt: null, count: 0 };
  if (detailed && opts.patch && !opts.renderer?.userData?.lowEnd) {
    const group = STREAM.group;
    const trees = STREAM.trees.T;
    const props = STREAM.props;
    near = import('./close-detail.js').then(({ treeDetail, streetPropDetail }) => {
      treeDetail(group, trees, opts.patch);
      streetPropDetail(group, props, opts.patch);
    });
  }
  for (const m of Object.values(treeMaterials(STREAM.trees.T))) if (opts.patch) opts.patch(m);
  STREAM.cover = await cover;
  await near;
  await rest();
  STREAM.terrain = terrain(opts, roads, detailed);
  STREAM.group.add(STREAM.terrain);
  await rest();
  STREAM.heads = opts.skipRoads ? [] : signalHeads(roads, nodes);
  STREAM.signals = signalMeshes(STREAM.heads);
  STREAM.group.add(STREAM.signals.pole, STREAM.signals.box);
  if (opts.camera) {
    opts.camera.layers.enable(STREAM_LAYER.detail);
    opts.camera.layers.enable(STREAM_LAYER.far);
  }
  for (const m of opts.mirrors || []) m.layers.enable(STREAM_LAYER.mirror);
  for (const light of opts.shadows || []) light.shadow.camera.layers.enable(STREAM_LAYER.detail);
  const have = index.buildings.tiles.map(([i, j]) => keyOf(i, j));
  const { frontages, forecourtTrees } = cityDetails(graph, index);
  await startWorkers(opts, {
    type: 'init',
    world: world && { base: new URL(world.base, location.href).href, keys: world.detail, revision: world.revision },
    base: new URL(base, location.href).href,
    have,
    storefronts: shops,
    oldPlaces,
    frontages: world?.fronts ? undefined : ((await fronts) ?? frontages),
    forecourtTrees,
    detailed,
    paved: !!STREAM.cover,
    trees: STREAM.cover?.cover.trees,
    roads,
    nodes,
    look: opts.look || {},
    site: graph.site ? { ...graph.site, start: graph.start || null } : null,
    worldLamps: opts.worldLamps || null,
    skipRoads: !!opts.skipRoads,
  });
  if (opts.renderer && !opts.renderer.isWebGPURenderer && opts.camera)
    precompile(opts.renderer, scene, opts.camera, opts.shadows || []);
  STREAM.on = true;
  return { roads: roads.length, nodes: nodes.length, signals: STREAM.heads.length };
}

function placeRoads(key, made, samples, parent) {
  const group = staticGroup(key, parent);
  const { roads } = STREAM.statics.get(key);
  for (const { name, geometry: geo, material, poles, boxes, order } of made) {
    const sample = samples.getObjectByName(name);
    const mesh = poles
      ? poleMesh(poles, sample)
      : boxes
        ? supportMesh(boxes, sample.material)
        : new THREE.Mesh(geo, material || sample.material);
    const geometry = mesh.geometry;
    if (material) mesh.userData.ownMaterial = true;
    if (order) Object.assign(mesh, { renderOrder: order, castShadow: false });
    geometry.userData.bytes = geometryBytes(geometry);
    STREAM.stats.staticBytes = (STREAM.stats.staticBytes || 0) + geometry.userData.bytes;
    if (geo) fixedFrustum(mesh, geometry.boundingBox);
    mesh.receiveShadow = sample.receiveShadow;
    if (material && sample.material.userData.envP) STREAM.opts?.patch?.(material);
    if (geo && !material && ROAD_LAYERS[name]) {
      mesh.name = name;
      mesh.userData.sheet = true;
      mesh.layers.disableAll();
    } else mesh.layers.set(STREAM_LAYER.far);
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    roads.push(mesh);
  }
  STREAM.sheetsDirty = true;
  freeze(group);
}

const forgetDrawn = (mesh) => mesh.dispatchEvent({ type: 'dispose' });

function dropRoads(key) {
  const st = STREAM.statics.get(key);
  if (!st) return;
  for (const mesh of st.roads) {
    const { geometry } = mesh;
    if (mesh.userData.ownMaterial) {
      mesh.material.map.dispose();
      mesh.material.dispose();
    }
    if (mesh.dispose) mesh.dispose();
    else forgetDrawn(mesh);
    STREAM.stats.staticBytes -= geometry.userData.bytes;
    geometry.dispose();
  }
  st.group.removeFromParent();
  STREAM.statics.delete(key);
  STREAM.sheetsDirty = true;
}

function layRoads() {
  if (!STREAM.sheetsDirty || !STREAM.city) return;
  STREAM.sheetsDirty = false;
  STREAM.sheets ??= roadSheets(STREAM.city, STREAM_LAYER.far);
  STREAM.sheets.show(
    [...STREAM.statics.values()]
      .filter(({ group }) => group.visible)
      .flatMap(({ roads }) => roads.filter((mesh) => mesh.userData.sheet)),
  );
}

export const streamMapGrew = () => STREAM.squares?.mapGrew();

export function streamSquares(builders, samples, eye) {
  for (const sample of samples.children) sample.layers.set(STREAM_LAYER.far);
  freeze(samples);
  STREAM.squares = squareStream({
    builders,
    range: STREAM_RANGE,
    place: (key, made) => placeRoads(key, made, samples, samples.parent),
    drop: dropRoads,
  });
  squaresArrive(eye);
}

function squaresArrive(eye, toward) {
  if (STREAM.squares?.arrive(eye, toward)) showSquares(eye);
}

function showSquares(eye) {
  for (const st of STREAM.statics.values())
    if (rectDistance(st.i, st.j, eye.x, eye.z) < STREAM_RANGE.statics) st.gpu = true;
}

function warmTriangle() {
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([0, -50, 0, 0.01, -50, 0, 0, -50, 0.01], 3));
  tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
  tri.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
  tri.setAttribute('envSeed', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  return tri;
}

export function warmTiles(at) {
  const one = THREE.DataUtils.toHalfFloat(1);
  const meshes = [...LOD2_KINDS, 'water', 'lid'].map((mat) => {
    const mesh = geometryOf(
      {
        mat,
        pos: new Float32Array([0, -50, 0, 0.01, -50, 0, 0, -50, 0.01]),
        nrm: new Int8Array([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0]),
        uv: new Float32Array(6),
        col: new Uint16Array(12).fill(one),
        seed: GLOW_KINDS[mat] ? new Float32Array(3) : null,
        style: mat === 'win' ? new Uint8Array(12) : null,
        idx: new Uint16Array([0, 1, 2]),
        sphere: [0, -50, 0, 1],
      },
      at.x,
      at.z,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.layers.enableAll();
    STREAM.group.add(mesh);
    mesh.updateMatrixWorld(true);
    return mesh;
  });
  return () => {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
  };
}

function precompile(renderer, scene, camera, lights) {
  const tri = warmTriangle();
  const instance = (m, coloured) => {
    const mesh = new THREE.InstancedMesh(tri, m, 1);
    if (coloured) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    return mesh;
  };
  const instanced = [...new Set(Object.values(STREAM.props.mats))].map((m) => instance(m, true));
  if (STREAM.supports.length) instanced.push(instance(STREAM.mats.support, true));
  const { leaf, wood } = treeMaterials(STREAM.trees.T);
  const trees = [instance(leaf, true), instance(wood, false)];
  const tri4 = tri.clone();
  tri4.setAttribute('color', new THREE.Float32BufferAttribute(new Array(12).fill(1), 4));
  const tiles = Object.values(STREAM.mats).flatMap((m) => [new THREE.Mesh(tri, m), new THREE.Mesh(tri4, m)]);
  const temp = [...tiles, ...instanced, ...trees].map((mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.position.copy(camera.position);
    mesh.layers.enableAll();
    scene.add(mesh);
    return mesh;
  });
  renderer.compile(scene, camera);
  shadowPass(renderer, scene, camera, lights, temp, tri);
  for (const m of temp) {
    scene.remove(m);
    if (m.isInstancedMesh) m.dispose();
  }
  tri.dispose();
  tri4.dispose();
}

const WARM_LAYER = 31;

function depthVariants(tri) {
  const map = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  map.needsUpdate = true;
  const mats = [THREE.FrontSide, THREE.DoubleSide].flatMap((side) =>
    [null, map].map((m) => new THREE.MeshLambertMaterial({ map: m, side })),
  );
  const meshes = [];
  for (let round = 0; round < 2; round++)
    for (const m of mats) {
      const coloured = new THREE.InstancedMesh(tri, m, 1);
      coloured.setColorAt(0, new THREE.Color(1, 1, 1));
      meshes.push(new THREE.Mesh(tri, m), new THREE.InstancedMesh(tri, m, 1), coloured);
    }
  const dispose = () => {
    for (const m of mats) m.dispose();
    map.dispose();
  };
  return { meshes, dispose };
}

function shadowPass(renderer, scene, camera, lights, temp, tri) {
  const casters = lights.filter((l) => l.castShadow && l.shadow);
  if (!renderer.shadowMap.enabled || !casters.length || camera.layers.isEnabled(WARM_LAYER)) return;
  const variants = depthVariants(tri);
  const all = [...temp, ...variants.meshes];
  for (const m of variants.meshes) {
    m.castShadow = true;
    m.frustumCulled = false;
    m.position.copy(camera.position);
    scene.add(m);
  }
  const keep = new Set(all);
  scene.traverse((o) => {
    if (o.isLight) for (let p = o; p; p = p.parent) keep.add(p);
  });
  const hidden = [];
  scene.traverse((o) => {
    if (o.visible && !keep.has(o) && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) {
      o.visible = false;
      hidden.push(o);
    }
  });
  const masks = casters.map((l) => l.shadow.camera.layers.mask);
  for (const l of casters) l.shadow.camera.layers.enable(WARM_LAYER);
  for (const m of all) m.layers.set(WARM_LAYER);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  casters.forEach((l, i) => (l.shadow.camera.layers.mask = masks[i]));
  for (const m of temp) m.layers.enableAll();
  for (const o of hidden) o.visible = true;
  for (const m of variants.meshes) {
    scene.remove(m);
    if (m.isInstancedMesh) m.dispose();
  }
  variants.dispose();
}

function cityGroup(parent) {
  if (!STREAM.city) {
    STREAM.city = new THREE.Group();
    STREAM.city.name = 'city';
    parent.add(STREAM.city);
    freeze(STREAM.city);
  }
  return STREAM.city;
}

function staticGroup(key, parent) {
  if (!STREAM.statics.has(key)) {
    const [i, j] = key.split(',').map(Number);
    const group = new THREE.Group();
    group.name = 'static_' + key;
    cityGroup(parent).add(group);
    STREAM.statics.set(key, { i, j, group, roads: [] });
  }
  return STREAM.statics.get(key).group;
}

const UPLOAD = { target: null, flat: null, cam: null };

function upload(renderer, meshes) {
  if (!renderer || renderer.isWebGPURenderer || !meshes.length) return;
  if (!UPLOAD.target) {
    UPLOAD.target = new THREE.RenderTarget(1, 1);
    UPLOAD.flat = new THREE.MeshBasicMaterial();
    UPLOAD.cam = new THREE.OrthographicCamera();
  }
  const temp = new THREE.Scene();
  temp.overrideMaterial = UPLOAD.flat;
  for (const o of meshes) {
    const proxy = new THREE.Mesh(o.geometry, UPLOAD.flat);
    proxy.frustumCulled = false;
    temp.add(proxy);
  }
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(UPLOAD.target);
  renderer.render(temp, UPLOAD.cam);
  renderer.setRenderTarget(before);
}

export function streamAdoptObjects(objects, parent) {
  for (const o of objects) {
    const key = squareAt(o.position.x, o.position.z);
    staticGroup(key, parent).add(o);
    const st = STREAM.statics.get(key);
    st.small = st.small || [];
    o.traverse((m) => m.isMesh && st.small.push(m));
    st.mirror = true;
  }
  for (const st of STREAM.statics.values()) freeze(st.group);
  return objects.length;
}

function dropArray() {
  this.array = new this.array.constructor(0);
}

function release(g) {
  for (const a of [g.index, ...Object.values(g.attributes)]) if (a) a.onUpload(dropArray);
}

function freeze(obj) {
  obj.matrixAutoUpdate = false;
  obj.updateMatrix();
  obj.updateMatrixWorld(true);
  obj.matrixWorldAutoUpdate = false;
  obj.userData.frozen = true;
}

const picture = { open: false, placed: false };
export function onePicture(draw) {
  Object.assign(picture, { open: true, placed: false });
  try {
    draw();
  } finally {
    picture.open = false;
  }
}

function updateWorld(o, force) {
  if (o.userData.frozen && !force) return;
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
    if (o.isCamera) o.matrixWorldInverse.copy(o.matrixWorld).invert();
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  for (const c of o.children) updateWorld(c, force);
}

function geometryOf(m, ox, oz) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  const packed = m.nrm instanceof Int8Array;
  g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, packed ? 4 : 3, packed));
  if (m.uv) g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  if (m.col) {
    const half = m.col instanceof Uint16Array;
    const native = half && STREAM.opts.renderer?.isWebGPURenderer;
    const Half = Reflect.get(globalThis, 'Float16Array');
    const values = native
      ? Half
        ? new Half(m.col.buffer, m.col.byteOffset, m.col.length)
        : Float32Array.from(m.col, THREE.DataUtils.fromHalfFloat)
      : m.col;
    const col = new THREE.BufferAttribute(values, half ? 4 : 3);
    if (half && !native) col.isFloat16BufferAttribute = true;
    g.setAttribute('color', col);
  }
  if (m.seed) g.setAttribute('envSeed', new THREE.BufferAttribute(m.seed, 1));
  if (m.style) g.setAttribute('style', new THREE.BufferAttribute(m.style, 4, true));
  g.setIndex(new THREE.BufferAttribute(m.idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(m.sphere[0], m.sphere[1], m.sphere[2]), m.sphere[3]);
  g.userData.bytes = geometryBytes(g);
  release(g);
  const mesh = new THREE.Mesh(g, STREAM.mats[m.mat]);
  if (m.bounds)
    fixedFrustum(
      mesh,
      new THREE.Box3(new THREE.Vector3().fromArray(m.bounds), new THREE.Vector3().fromArray(m.bounds, 3)),
    );
  mesh.position.set(ox, 0, oz);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}

function geometryBytes(g) {
  if (g.userData.bytes !== undefined) return g.userData.bytes;
  let n = g.index ? g.index.array.byteLength : 0;
  for (const a of Object.values(g.attributes)) n += a.array.byteLength;
  return n;
}

const NEVER_FAILED = { failed: null, failures: 0, retryAt: 0 };
function place(key, result) {
  const tile = STREAM.tiles.get(key);
  if (!tile) return 0;
  tile.pending = false;
  Object.assign(tile, NEVER_FAILED);
  tile.hasShell = true;
  if (result.detail) tile.hasDetail = true;
  let bytes = 0;
  if (result.detail && !tile.detail) {
    tile.detail = new THREE.Group();
    for (const m of result.meshes) {
      const mesh = geometryOf(m, result.ox, result.oz);
      if (m.labels?.length) {
        const map = storefrontSigns(m.labels);
        const mat = lambert({ vertexColors: true, map });
        mat.userData.envWin = 'sign';
        mat.userData.envWinMap = map;
        if (STREAM.opts.patch) STREAM.opts.patch(mat);
        mesh.material = mat;
        mesh.userData.storefronts = true;
      }
      mesh.castShadow = m.shadow;
      mesh.receiveShadow = m.mat !== 'lid';
      if (m.order) mesh.renderOrder = m.order;
      mesh.layers.set(STREAM_LAYER.detail);
      tile.detail.add(mesh);
      bytes += geometryBytes(mesh.geometry);
    }
    tile.props = result.props && Object.keys(result.props).length ? result.props : null;
    if (tile.props) STREAM.trees.dirty = true;
    tile.trees = result.trees && result.trees.length ? result.trees : null;
    if (tile.trees) STREAM.trees.dirty = true;
    tile.detail.visible = false;
    upload(STREAM.opts.renderer, tile.detail.children);
    tile.tris = result.tris;
    STREAM.group.add(tile.detail);
    freeze(tile.detail);
  }
  if (result.shell && !tile.shell) {
    tile.shell = geometryOf(result.shell, result.ox, result.oz);
    tile.shell.castShadow = false;
    tile.shell.receiveShadow = false;
    tile.shell.layers.disableAll();
    tile.shellTris = result.shellTris;
    STREAM.group.add(tile.shell);
    freeze(tile.shell);
    upload(STREAM.opts.renderer, [tile.shell]);
    bytes += geometryBytes(tile.shell.geometry);
  }
  tile.bytes += bytes;
  STREAM.stats.bytes += bytes;
  STREAM.stats.built++;
  return bytes;
}

export function dropPart(tile, part) {
  const obj = tile[part];
  if (!obj) return;
  obj.traverse((o) => {
    if (o.userData.storefronts) {
      o.material.map.dispose();
      o.material.dispose();
    }
    if (o.geometry) {
      const bytes = geometryBytes(o.geometry);
      STREAM.stats.bytes -= bytes;
      tile.bytes -= bytes;
      forgetDrawn(o);
      o.geometry.dispose();
    }
  });
  STREAM.group.remove(obj);
  if (part === 'detail') tile.tris = 0;
  else tile.shellTris = 0;
  tile[part] = null;
}

function request(tile, detail) {
  const k = STREAM.busy.indexOf(Math.min(...STREAM.busy));
  const id = STREAM.nextId++;
  STREAM.jobs.set(id, { key: tile.key });
  STREAM.busy[k]++;
  tile.pending = true;
  STREAM.workers[k].postMessage({ type: 'tile', id, i: tile.i, j: tile.j, detail, skipShell: tile.hasShell });
}

export function streamUpdate(camera, dt, budgetMs = 2, budgetBytes = 3e6) {
  if (!STREAM.on) return;
  const t0 = performance.now();
  streamStep(camera, budgetMs, budgetBytes);
  STREAM.stats.updateMs = performance.now() - t0;
}

const cityViews = [];
const projection = new THREE.Matrix4();
const worldEye = new THREE.Vector3();
function selectFixed(camera, eye) {
  let n = 0;
  const add = (cam) => {
    cam.updateWorldMatrix(true, false);
    const view = (cityViews[n++] ??= new THREE.Frustum());
    view.setFromProjectionMatrix(
      projection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
    );
  };
  add(camera);
  for (const cam of STREAM.opts.mirrors || []) add(cam);
  cityViews.length = n;
  for (const select of STREAM.fixed) select(eye, cityViews);
}
const ahead = new THREE.Vector3();
export function showTileDetail(distance, wasVisible) {
  const threshold = STREAM_RANGE.detail + (wasVisible ? 48 : 0);
  return distance < threshold;
}
export function updateTileLayers(tile, statics = null) {
  const { detail, shell, d } = tile;
  const near = !!detail && showTileDetail(d, detail.visible);
  const mirrored = near && d < STREAM_RANGE.mirrorDetail + (detail.userData.mirrored ? 24 : 0);
  if (detail) {
    detail.visible = near;
    if (!!detail.userData.mirrored !== mirrored) {
      detail.userData.mirrored = mirrored;
      for (const mesh of detail.children) {
        if (mirrored) mesh.layers.enable(STREAM_LAYER.mirror);
        else mesh.layers.disable(STREAM_LAYER.mirror);
      }
    }
  }
  if (statics && !!statics.mirroredRoads !== mirrored) {
    statics.mirroredRoads = mirrored;
    for (const mesh of statics.roads || []) {
      if (mirrored) mesh.layers.enable(STREAM_LAYER.mirror);
      else mesh.layers.disable(STREAM_LAYER.mirror);
    }
  }
  if (shell) {
    shell.layers.disableAll();
    if (!near && d < STREAM_RANGE.far) shell.layers.enable(STREAM_LAYER.far);
    if (!mirrored && d < STREAM_RANGE.mirror) shell.layers.enable(STREAM_LAYER.mirror);
    shell.visible = shell.layers.mask !== 0;
  }
}
export function tilePriority(distance, forwardDistance, detail) {
  const approach = Math.min(distance, forwardDistance + 40);
  return detail ? approach : approach + 235;
}

function streamStep(camera, budgetMs, budgetBytes) {
  const p = camera.getWorldPosition(worldEye);
  selectFixed(camera, p);
  camera.getWorldDirection(ahead);
  const x = p.x + ahead.x * 135;
  const z = p.z + ahead.z * 135;
  STREAM.at = { x: p.x, z: p.z };
  squaresArrive(p, { x, z });
  const R = STREAM_RANGE;
  const reach = Math.ceil(R.farDrop / STREAM_TILE) + 1;
  const ci = Math.floor(p.x / STREAM_TILE);
  const cj = Math.floor(p.z / STREAM_TILE);
  const want = [];
  for (let i = ci - reach; i <= ci + reach; i++)
    for (let j = cj - reach; j <= cj + reach; j++) {
      const d = rectDistance(i, j, p.x, p.z);
      if (d > R.farBuild) continue;
      const key = keyOf(i, j);
      if (!STREAM.tiles.has(key))
        STREAM.tiles.set(key, {
          key,
          i,
          j,
          d,
          detail: null,
          shell: null,
          hasDetail: false,
          hasShell: false,
          pending: false,
          ...NEVER_FAILED,
          tris: 0,
          shellTris: 0,
          bytes: 0,
        });
    }
  for (const tile of STREAM.tiles.values()) {
    tile.d = rectDistance(tile.i, tile.j, p.x, p.z);
    if (tile.d > R.drop && tile.hasDetail) {
      dropPart(tile, 'detail');
      tile.hasDetail = false;
      if (tile.trees || tile.props) STREAM.trees.dirty = true;
      tile.trees = null;
      tile.props = null;
    }
    if (tile.d > R.farDrop) {
      if (tile.pending) continue;
      dropPart(tile, 'shell');
      STREAM.tiles.delete(tile.key);
      continue;
    }
    if (tile.pending || performance.now() < tile.retryAt) continue;
    const aheadDistance = rectDistance(tile.i, tile.j, x, z);
    if ((tile.d < R.build || aheadDistance < R.build) && !tile.hasDetail)
      want.push({ tile, detail: true, d: tilePriority(tile.d, aheadDistance, true) });
    else if (!tile.hasShell && tile.d < R.farBuild)
      want.push({ tile, detail: false, d: tilePriority(tile.d, aheadDistance, false) });
  }
  want.sort((a, b) => a.d - b.d);
  const slots = STREAM.workers.length * 2 - STREAM.jobs.size;
  for (const w of want.slice(0, Math.max(0, slots))) request(w.tile, w.detail);
  const uploaded = uploadSome(budgetMs, budgetBytes, !!STREAM.trees.first);
  for (const tile of STREAM.tiles.values()) {
    updateTileLayers(tile, STREAM.statics.get(tile.key));
  }
  followTerrain(p, uploaded > 0);
  WIND.value = performance.now() / 1000;
  const settled = !STREAM.jobs.size && !STREAM.ready.length;
  const nearReady =
    !STREAM.trees.first && [...STREAM.tiles.values()].every((t) => t.d >= 230 || t.hasDetail || t.failed);
  let didHeavy = uploaded > 0;
  if (
    !didHeavy &&
    STREAM.trees.dirty &&
    (settled || nearReady || (STREAM.trees.first && performance.now() - STREAM.trees.at > 1800))
  ) {
    STREAM.trees.first = true;
    STREAM.trees.dirty = false;
    STREAM.trees.at = performance.now();
    STREAM.trees.next = true;
    didHeavy = true;
    const t0 = performance.now();
    rebuildProps();
    STREAM.stats.propRebuilds = (STREAM.stats.propRebuilds || 0) + 1;
    STREAM.stats.propsMs = Math.max(STREAM.stats.propsMs || 0, performance.now() - t0);
  } else if (!didHeavy && STREAM.trees.next) {
    const { next } = STREAM.trees;
    STREAM.trees.next = false;
    didHeavy = true;
    if (next === 'bake') bakeTrees();
    else rebuildTrees();
    STREAM.stats.treeRebuilds = (STREAM.stats.treeRebuilds || 0) + 1;
  }
  showProps(STREAM.props, camera, p);
  STREAM.props.rich?.update(camera, p);
  treesLight(STREAM.trees.T, SIM.sun, SIM.hemi);
  treesUpdate(STREAM.trees.T, p.x, p.z, false, camera);
  if (SIGNAL_EVERY.n++ % 10 === 0) placeSignals(p);
  if (STREAM.squares?.step(p, { x, z }, budgetMs / 2, didHeavy)) showSquares(p);
  let nextStatic = null;
  let nextStaticD = Infinity;
  for (const st of STREAM.statics.values()) {
    const d = rectDistance(st.i, st.j, p.x, p.z);
    const show = d < STREAM_RANGE.statics;
    if (show && !st.gpu) {
      if (!didHeavy && d < nextStaticD) {
        nextStatic = st;
        nextStaticD = d;
      }
    } else if (st.gpu && d > STREAM_RANGE.staticsDrop) {
      st.gpu = false;
      for (const o of st.group.children) if (o.isMesh && o.geometry.userData.bytes !== undefined) o.geometry.dispose();
    }
    const visible = show && !!st.gpu;
    if (st.group.visible !== visible) STREAM.sheetsDirty = true;
    st.group.visible = visible;
    const mirror = d < STREAM_RANGE.mirrorSignals;
    if (st.small && mirror !== st.mirror) {
      st.mirror = mirror;
      for (const m of st.small) m.layers.set(mirror ? 0 : STREAM_LAYER.far);
    }
  }
  if (nextStatic) {
    nextStatic.gpu = true;
    nextStatic.group.visible = true;
    STREAM.sheetsDirty = true;
    STREAM.stats.staticUploads = (STREAM.stats.staticUploads || 0) + 1;
    upload(
      STREAM.opts.renderer,
      nextStatic.group.children.filter((o) => o.isMesh && !o.userData.sheet),
    );
  }
  layRoads();
}

const SIGNAL_EVERY = { n: 0 };

function uploadSome(budgetMs, budgetBytes, throttle) {
  const t0 = performance.now();
  let bytes = 0;
  let count = 0;
  STREAM.ready.sort((a, b) => (STREAM.tiles.get(a.key)?.d ?? 1e9) - (STREAM.tiles.get(b.key)?.d ?? 1e9));
  while (STREAM.ready.length && performance.now() - t0 < budgetMs && bytes < budgetBytes) {
    const { key, result } = STREAM.ready.shift();
    bytes += place(key, result);
    STREAM.stats.uploads++;
    count++;
    if (throttle && result.meshes?.length) break;
  }
  const ms = performance.now() - t0;
  STREAM.stats.uploadMs += ms;
  STREAM.stats.maxUploadMs = Math.max(STREAM.stats.maxUploadMs, ms);
  STREAM.stats.lastUploadBytes = bytes;
  return count;
}

function rebuildProps() {
  const { geo, mats } = STREAM.props;
  const previous = new Map((STREAM.props.live || []).map((m) => [m.name, m]));
  const release = (m) => {
    STREAM.group.remove(m);
    m.dispose();
  };
  STREAM.props.live = [];
  STREAM.props.batches = [];
  STREAM.props.last = null;
  const lists = {};
  for (const tile of STREAM.tiles.values())
    if (tile.props) for (const [name, arr] of Object.entries(tile.props)) (lists[name] = lists[name] || []).push(arr);
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  let count = 0;
  for (const [name, arrs] of Object.entries(lists)) {
    const g = geo[name];
    const n = arrs.reduce((s, a) => s + a.length / PROP_FIELDS, 0);
    if (!g || !n) continue;
    const key = 'prop_' + name;
    let im = previous.get(key);
    previous.delete(key);
    if (im && im.instanceMatrix.count < n) {
      release(im);
      im = null;
    }
    if (!im) {
      im = new THREE.InstancedMesh(g, mats[name] || mats.base, Math.ceil(n * 1.25));
      im.name = key;
      im.castShadow = !/glass|lit|poster|satdish|balcony|wheeliebin|bollard|bicycle/.test(name);
      im.receiveShadow = true;
      im.layers.set(STREAM_LAYER.detail);
      STREAM.group.add(im);
      freeze(im);
    }
    im.count = n;
    let k = 0;
    for (const arr of arrs)
      for (let o = 0; o < arr.length; o += PROP_FIELDS, k++) {
        d.position.set(arr[o], arr[o + 3], arr[o + 1]);
        d.rotation.set(0, arr[o + 2], 0);
        d.scale.set(arr[o + 4], arr[o + 5], arr[o + 6]);
        d.updateMatrix();
        const move = STREAM.props.fallen?.get(arr)?.get(o);
        if (move) d.matrix.premultiply(move);
        im.setMatrixAt(k, d.matrix);
        im.setColorAt(k, col.setHex(arr[o + 7]));
      }
    STREAM.props.live.push(im);
    STREAM.props.batches.push(instanceSource(im));
    count += n;
  }
  for (const old of previous.values()) release(old);
  if (STREAM.opts.setLamps) {
    const lights = [];
    for (const { name, hy, hd, kind } of LAMP_HEADS)
      for (const a of lists[name] || [])
        for (let i = 0; i < a.length; i += PROP_FIELDS) {
          const ry = a[i + 2];
          lights.push({
            x: a[i] + Math.sin(ry) * hd,
            y: a[i + 3] + hy * a[i + 5],
            z: a[i + 1] + Math.cos(ry) * hd,
            kind,
          });
        }
    STREAM.opts.setLamps(lights);
  }
  STREAM.opts.setProps?.(lists, PROP_FIELDS);
  STREAM.props.richLists = lists;
  STREAM.props.rich?.dirty();
  STREAM.props.count = count;
}

function rebuildTrees() {
  const S = STREAM.trees;
  const T = S.T;
  const t0 = performance.now();
  const sources = [];
  for (const tile of STREAM.tiles.values()) if (tile.trees) sources.push(tile.trees);
  if (S.sources?.length === sources.length && sources.every((a, i) => S.sources[i] === a)) return;
  S.sources = sources;
  const cache = (S.decoded ??= new WeakMap());
  T.list = [];
  for (const a of sources) {
    let rows = cache.get(a);
    if (!rows) {
      rows = [];
      for (let k = 0; k < a.length; k += TREE_FIELDS)
        rows.push({
          x: a[k],
          z: a[k + 1],
          k: a[k + 2],
          v: a[k + 3],
          ry: a[k + 4],
          hue: a[k + 5],
          sat: a[k + 6],
          lum: a[k + 7],
          width: a[k + 8],
          plain: a[k + 9] === 1,
        });
      cache.set(a, rows);
    }
    for (const row of rows) T.list.push(row);
  }
  S.count = T.list.length;
  const tb = performance.now();
  if ((!T.list.length && !T.imp) || !treesBuild(STREAM.group, STREAM.props.geo, T)) return;
  STREAM.stats.treeBuildMs = Math.max(STREAM.stats.treeBuildMs || 0, performance.now() - tb);
  if (!S.rt && STREAM.opts.renderer) S.next = 'bake';
  STREAM.stats.treesMs = Math.max(STREAM.stats.treesMs || 0, performance.now() - t0);
}

function bakeTrees() {
  const from = performance.now();
  treesBake(STREAM.opts.renderer, STREAM.trees.T, STREAM.props.geo);
  STREAM.stats.bakeMs = performance.now() - from;
  STREAM.trees.rt = STREAM.trees.T.rt;
}

function followTerrain(p, busy) {
  const t = STREAM.terrain;
  STREAM.cover?.follow(p.x, p.z, busy);
  const cells = STREAM.opts.world?.().cells;
  if (cells && cells !== t.userData.cells) {
    t.userData.cells = cells;
    const cuts = cutsNear(cells, p);
    const old = t.userData.cuts || [];
    if (old.length !== cuts.length || cuts.some((c, i) => old[i] !== c)) {
      t.userData.cuts = cuts;
      t.geometry.dispose();
      t.geometry = terrainShape(
        cuts.map((c) => ({ pts: [{ x: c.p[0][0], z: c.p[0][1] }] })),
        cuts,
        t.material.map,
      );
      t.position.set(0, cuts.length ? 0 : -0.06, 0);
      t.rotation.x = cuts.length ? 0 : -Math.PI / 2;
      t.material.map.offset.set(0, 0);
      t.userData.tileRepeat = cuts.length ? 0 : 6.43;
    }
  }
  if (!t.userData.tileRepeat) return;
  const snap = 64;
  const x = Math.round(p.x / snap) * snap;
  const z = Math.round(p.z / snap) * snap;
  if (t.position.x === x && t.position.z === z) return;
  t.position.x = x;
  t.position.z = z;
  const rep = t.userData.tileRepeat;
  const map = t.material.map;
  map.offset.set((x / rep) % 1, (-z / rep) % 1);
}

const SIG_M = new THREE.Matrix4();
const SIG_Q = new THREE.Quaternion();
const SIG_P = new THREE.Vector3();
const SIG_UP = new THREE.Vector3(0, 1, 0);
const SIG_ONE = new THREE.Vector3(1, 1, 1);
function placeSignals(p) {
  const { pole, box } = STREAM.signals;
  let n = 0;
  for (const h of STREAM.heads) {
    if (Math.hypot(h.x - p.x, h.z - p.z) > STREAM_RANGE.signals) continue;
    SIG_Q.setFromAxisAngle(SIG_UP, -h.h);
    SIG_P.set(h.x, 0, h.z);
    SIG_M.compose(SIG_P, SIG_Q, SIG_ONE);
    pole.setMatrixAt(n, SIG_M);
    box.setMatrixAt(n, SIG_M);
    n++;
  }
  pole.count = box.count = n;
  pole.instanceMatrix.needsUpdate = box.instanceMatrix.needsUpdate = true;
}

export function streamIdle(shells = STREAM_RANGE.farBuild) {
  if (!STREAM.on) return true;
  if (
    shells === STREAM_RANGE.farBuild &&
    (STREAM.jobs.size ||
      STREAM.ready.length ||
      (STREAM.trees && (STREAM.trees.dirty || STREAM.trees.next)) ||
      STREAM.squares?.idle() === false)
  )
    return false;
  for (const tile of STREAM.tiles.values()) {
    if (tile.failed) continue;
    if (tile.d < Math.min(STREAM_RANGE.build, shells) && !tile.hasDetail) return false;
    if (tile.d < Math.min(shells, STREAM_RANGE.farBuild) && !tile.hasShell) return false;
  }
  return true;
}

export function streamStats() {
  let detail = 0;
  let shells = 0;
  let tris = 0;
  for (const t of STREAM.tiles.values()) {
    if (t.detail) detail++;
    if (t.shell) shells++;
    tris += t.tris + t.shellTris;
  }
  return {
    tiles: STREAM.tiles.size,
    detail,
    shells,
    tris,
    trees: STREAM.trees ? STREAM.trees.count : 0,
    props: STREAM.props ? STREAM.props.count || 0 : 0,
    ...STREAM.stats,
    pending: STREAM.jobs.size,
    queued: STREAM.ready.length,
  };
}

function streamDispose() {
  for (const w of STREAM.workers) w.terminate();
  STREAM.workers = [];
  STREAM.busy = [];
  STREAM.jobs.clear();
  STREAM.ready = [];
  if (STREAM.group) {
    STREAM.supports[0]?.geometry.dispose();
    for (const mesh of STREAM.supports) mesh.dispose();
    STREAM.supports.length = 0;
    STREAM.terrain?.geometry.dispose();
    for (const tile of STREAM.tiles.values()) {
      dropPart(tile, 'detail');
      dropPart(tile, 'shell');
    }
    STREAM.scene.remove(STREAM.group);
  }
  if (STREAM.squares) for (const key of STREAM.statics.keys()) dropRoads(key);
  for (const st of STREAM.statics.values()) {
    st.group.traverse((o) => {
      if (o.geometry && o.geometry.userData.bytes !== undefined) o.geometry.dispose();
    });
    if (st.group.parent) st.group.parent.remove(st.group);
  }
  STREAM.cover?.map.dispose();
  STREAM.cover = null;
  STREAM.fixed = [];
  STREAM.sheets?.dispose();
  STREAM.sheets = null;
  STREAM.sheetsDirty = false;
  STREAM.city?.removeFromParent();
  STREAM.city = null;
  STREAM.statics.clear();
  STREAM.squares = null;
  STREAM.tiles.clear();
  STREAM.group = null;
  STREAM.on = false;
  STREAM.stats = {
    uploads: 0,
    uploadMs: 0,
    maxUploadMs: 0,
    bytes: 0,
    built: 0,
    workerMs: 0,
    propsMs: 0,
    treesMs: 0,
    treeBuildMs: 0,
    bakeMs: 0,
  };
}
