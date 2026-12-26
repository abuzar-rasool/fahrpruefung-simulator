import { foliage } from './atlas.js';
import * as THREE from 'three';
import { illuminanceToScene } from './light.js';
import { listGrid, listNear } from '../core/grid.js';
import { hyp } from '../core/util.js';
import { photoPending } from './surfaces.js';
import { barkTexture, leafAtlas } from './textures.js';
import { usualWidth } from './crown.js';

let treeNodes;

export function installTreeNodes(nodes) {
  treeNodes = nodes;
}

export const WIND = { value: 0 };
export const TREE_VARS = [
  'linde0',
  'linde1',
  'birke0',
  'birke1',
  'kastanie0',
  'kastanie1',
  'saeule0',
  'fichte0',
  'fichte1',
];

export function makeTrees(detailed = false) {
  return {
    detailed,
    list: [],
    vars: [],
    imp: null,
    near: 55,
    mid: 170,
    reach: 1,
    lastX: 1e9,
    lastZ: 1e9,
    t: 0,
    mats: null,
    impI: { list: null, vars: null, n: -1, m: null, c: null, cell: null, near: [] },
  };
}

export function windMaterial(mat, amp, normalized = false) {
  if (treeNodes) return treeNodes.sway(mat, amp, normalized);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = WIND;
    sh.vertexShader =
      'uniform float uWind;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          '#ifdef USE_INSTANCING',
          'float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;',
          '#else',
          'float ph = 0.0;',
          '#endif',
          (normalized ? 'float hw = smoothstep(-1.,1.,position.y) * ' : 'float hw = max(0.0, position.y - 2.0) * ') +
            amp.toFixed(4) +
            ';',
          'transformed.x += sin(uWind * 1.3 + ph + position.y * 0.35) * hw + sin(uWind * 3.7 + ph * 2.0 + position.x) * hw * 0.35;',
          'transformed.z += cos(uWind * 1.1 + ph * 1.3 + position.y * 0.3) * hw * 0.7;',
        ].join('\n'),
      );
  };
  return mat;
}

function untilThePhoto() {
  const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function treeMaterials(T) {
  if (!T.mats) {
    const leaf = windMaterial(
      new THREE.MeshLambertMaterial({
        map: T.detailed ? untilThePhoto() : leafAtlas(),
        alphaTest: 0.42,
        alphaToCoverage: true,
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      0.006,
    );
    if (T.detailed)
      photoPending(
        foliage(leaf)
          .catch(() => (leaf.map = leafAtlas()))
          .then(() => T.rebake?.()),
      );
    const sway = leaf.onBeforeCompile;
    if (!treeNodes)
      leaf.onBeforeCompile = (sh) => {
        sway(sh);
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <normal_fragment_begin>',
            'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
          )
          .replace(
            '#include <lights_lambert_pars_fragment>',
            THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
              'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );\n\tvec3 irradiance = dotNL * directLight.color;',
              [
                'float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.3 ) / 1.3 );',
                'float through = pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 3.0 );',
                'vec3 irradiance = ( dotNL + through * 0.5 * vec3( 1.0, 1.0, 0.5 ) ) * directLight.color;',
              ].join('\n'),
            ),
          );
      };
    leaf.userData.rt = true;
    T.mats = { leaf, wood: new THREE.MeshLambertMaterial({ map: barkTexture(), vertexColors: true }) };
  }
  return T.mats;
}

export function selectSpecimens(trees) {
  const cells = new Map();
  for (const t of trees) {
    t.specimen = false;
    if (t.v >= 6 || t.plain) continue;
    const i = Math.floor(t.x / 46);
    const j = Math.floor(t.z / 46);
    const key = i + ',' + j;
    const d = (t.x - i * 46 - 23) ** 2 + (t.z - j * 46 - 23) ** 2;
    const old = cells.get(key);
    if (!old || d < old.d || (d === old.d && (t.x < old.t.x || (t.x === old.t.x && t.z < old.t.z))))
      cells.set(key, { t, d });
  }
  for (const { t } of cells.values()) t.specimen = true;
}
const treeCapacity = (n) => 2 ** Math.ceil(Math.log2(Math.max(16, n)));

export function treesBuild(scene, geo, T) {
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  if (!geo.linde0_leaf) return false;
  const { leaf: leafMat, wood: woodMat } = treeMaterials(T);
  const counts = TREE_VARS.map(() => 0);
  for (const t of T.list) counts[t.v]++;
  if (T.detailed) selectSpecimens(T.list);
  T.vars = TREE_VARS.map((n, i) => {
    const old = T.vars[i];
    if (old) {
      if (old.leaf.parent === scene && old.leaf.material === leafMat && old.leaf.instanceMatrix.count >= counts[i])
        return old;
      for (const mesh of [old.leaf, old.wood, old.wood1]) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    const N = treeCapacity(counts[i]);
    const mk = (g, m, cast) => {
      const im = new THREE.InstancedMesh(g, m, N);
      im.frustumCulled = false;
      im.castShadow = cast;
      im.receiveShadow = true;
      im.count = 0;
      scene.add(im);
      return im;
    };
    const leaf = mk(geo[n + '_leaf'], leafMat, true);
    leaf.renderOrder = 2;
    const wood = mk(geo[n + '_wood'], woodMat, true);
    const wood1 = mk(geo[n + '_wood1'], woodMat, true);
    leaf.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    const bb = geo[n + '_leaf'].boundingBox.clone().union(geo[n + '_wood'].boundingBox);
    return { name: n, leaf, wood, wood1, bb, S: Math.max(bb.max.y, bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 1.04 };
  });
  for (const t of T.list) {
    if (t.m) continue;
    d.position.set(t.x, 0, t.z);
    d.rotation.set(0, t.ry, 0);
    t.crownWidth = t.width || usualWidth(t.x, t.z);
    d.scale.set(t.k * t.crownWidth, t.k, t.k * t.crownWidth);
    d.updateMatrix();
    t.m = new Float32Array(16);
    d.matrix.toArray(t.m);
    col.setHSL(t.hue, t.sat, t.lum);
    t.c = new Float32Array([col.r, col.g, col.b]);
  }
  T.lastX = 1e9;
  const prev = T.imp;
  if (prev?.parent === scene && prev.instanceMatrix.count >= T.list.length) return true;
  if (prev) {
    prev.removeFromParent();
    prev.geometry.dispose();
    prev.dispose();
  }
  const capacity = treeCapacity(T.list.length);
  const ig = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  ig.setAttribute('iCell', cell);
  const im =
    prev?.material ?? new THREE.MeshBasicMaterial({ alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
  im.userData.rt = true;
  if (!treeNodes)
    im.onBeforeCompile = (sh) => {
      sh.vertexShader =
        'attribute vec2 iCell;\n' +
        sh.vertexShader
          .replace(
            '#include <uv_vertex>',
            '#include <uv_vertex>\nvMapUv = (uv * vec2(0.98, 0.98) + vec2(0.01, 0.0) + iCell) * 0.25;',
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
       vec2 toEye = cameraPosition.xz - (modelMatrix * instanceMatrix[3]).xz;
       vec2 right = vec2(toEye.y, -toEye.x) * inversesqrt(max(dot(toEye, toEye), 0.001));
       transformed.xz = right * position.x;`,
          );
    };
  const imp = new THREE.InstancedMesh(ig, im, capacity);
  imp.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  imp.frustumCulled = false;
  imp.castShadow = false;
  imp.receiveShadow = false;
  imp.renderOrder = 2;
  scene.add(imp);
  imp.count = 0;
  T.imp = imp;
  T.cell = cell;
  return true;
}

const BAKE = { sky: 0xdfeaff, ground: 0x5b5f4a, skyLux: 30000, sun: 0xfff0dc, sunLux: 50000 };
const SUN_ON_CROWN = 0.45;
const crownLight = (sky, ground, skyI, sun, sunI) =>
  sky
    .clone()
    .add(ground)
    .multiplyScalar(skyI / 2)
    .add(sun.clone().multiplyScalar(sunI * SUN_ON_CROWN));
const baked = crownLight(
  new THREE.Color(BAKE.sky),
  new THREE.Color(BAKE.ground),
  illuminanceToScene(BAKE.skyLux),
  new THREE.Color(BAKE.sun),
  illuminanceToScene(BAKE.sunLux),
);

export function treesLight(T, sun, hemi) {
  if (!T.imp || !sun || !hemi) return;
  const now = crownLight(hemi.color, hemi.groundColor, hemi.intensity, sun.color, sun.intensity);
  T.imp.material.color.setRGB(now.r / baked.r, now.g / baked.g, now.b / baked.b);
}

export function treesBake(renderer, T, geo) {
  if (!T.imp || T.rt) return;
  T.rt = new THREE.RenderTarget(2048, 2048, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });
  T.rt.texture.generateMipmaps = true;
  T.rebake = () => drawImpostors(renderer, T, geo);
  T.rebake();
  T.imp.material.map = T.rt.texture;
  treeNodes?.impostor(T.imp.material);
  T.imp.material.needsUpdate = true;
  T.imp.material.userData.rt = true;
}

function drawImpostors(renderer, T, geo) {
  const rt = T.rt;
  const sc = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  sc.add(new THREE.HemisphereLight(BAKE.sky, BAKE.ground, illuminanceToScene(BAKE.skyLux)));
  const sun = new THREE.DirectionalLight(BAKE.sun, illuminanceToScene(BAKE.sunLux));
  sun.position.set(-40, 60, 50);
  sc.add(sun);
  const old = {
    tm: renderer.toneMapping,
    cc: renderer.getClearColor(new THREE.Color()),
    ca: renderer.getClearAlpha(),
    ac: renderer.autoClear,
  };
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x3e5628, 0);
  renderer.clear();
  renderer.autoClear = false;
  T.vars.forEach((v, i) => {
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(geo[v.name + '_wood'], T.mats.wood), new THREE.Mesh(geo[v.name + '_leaf'], T.mats.leaf));
    sc.add(grp);
    const S = v.S;
    const cx = (i % 4) * 512;
    const cy = Math.floor(i / 4) * 512;
    cam.left = -S / 2;
    cam.right = S / 2;
    cam.bottom = 0;
    cam.top = S;
    cam.position.set(0, 0, 80);
    cam.lookAt(0, 0, 0);
    cam.position.y = 0;
    cam.updateProjectionMatrix();
    rt.viewport.set(cx, cy, 512, 512);
    rt.scissor.set(cx, cy, 512, 512);
    rt.scissorTest = true;
    rt.texture.mipmapsAutoUpdate = i === T.vars.length - 1;
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
    sc.remove(grp);
  });
  rt.scissorTest = false;
  renderer.setRenderTarget(null);
  renderer.toneMapping = old.tm;
  renderer.setClearColor(old.cc, old.ca);
  renderer.autoClear = old.ac;
}

function treeImpostors(T) {
  const I = T.impI;
  if (I.list === T.list && I.vars === T.vars && I.n === T.list.length) return I;
  const n = T.list.length;
  I.list = T.list;
  I.vars = T.vars;
  I.n = n;
  if (!I.m || I.m.length < n * 16) {
    const capacity = T.imp.instanceMatrix.count;
    I.m = new Float32Array(capacity * 16);
    I.c = new Float32Array(capacity * 3);
    I.cell = new Float32Array(capacity * 2);
  }
  T.list.forEach((t, k) => {
    const s = T.vars[t.v].S * t.k;
    const o = k * 16;
    I.m[o] = s * t.crownWidth;
    I.m[o + 5] = s;
    I.m[o + 10] = s * t.crownWidth;
    I.m[o + 12] = t.m[12];
    I.m[o + 14] = t.m[14];
    I.m[o + 15] = 1;
    I.c.set(t.c, k * 3);
    I.cell[k * 2] = t.v % 4;
    I.cell[k * 2 + 1] = Math.floor(t.v / 4);
  });
  return I;
}

const treeView = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
const crown = new THREE.Sphere();
const aim = new THREE.Vector3();
function uploadInstances(attr, count) {
  if (!count) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, count * attr.itemSize);
  attr.needsUpdate = true;
}
export function reachTrees(T, reach) {
  if (T.reach === reach) return;
  T.reach = reach;
  T.lastX = 1e9;
}

export function treesUpdate(T, px, pz, force, camera) {
  if (!T.imp || !T.vars.length) return;
  if (camera) camera.getWorldDirection(aim);
  if (
    !force &&
    hyp(px - T.lastX, pz - T.lastZ) < 8 &&
    (!camera || (T.aim?.dot(aim) > 0.995 && T.projection.equals(camera.projectionMatrix)))
  )
    return;
  if (camera) {
    (T.aim ??= new THREE.Vector3()).copy(aim);
    (T.projection ??= new THREE.Matrix4()).copy(camera.projectionMatrix);
    treeView.setFromProjectionMatrix(
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
    );
  }
  T.lastX = px;
  T.lastZ = pz;
  const mid = T.mid * T.reach;
  const n2 = (T.near * T.reach) ** 2;
  const m2 = mid * mid;
  const cnt = T.vars.map(() => [0, 0, 0]);
  const IA = T.imp.instanceMatrix.array;
  const IC = T.imp.instanceColor.array;
  const cell = T.cell.array;
  const ready = !!T.imp.material.map;
  let ni = 0;
  T.detail?.start();
  const meshTree = (t) => {
    const v = T.vars[t.v];
    const c = cnt[t.v];
    const dx = t.x - px;
    const dz = t.z - pz;
    if (T.detail?.put(t, dx * dx + dz * dz)) return;
    const k = c[0]++;
    v.leaf.instanceMatrix.array.set(t.m, k * 16);
    v.leaf.instanceColor.array.set(t.c, k * 3);
    if (dx * dx + dz * dz < n2) v.wood.instanceMatrix.array.set(t.m, c[1]++ * 16);
    else v.wood1.instanceMatrix.array.set(t.m, c[2]++ * 16);
  };
  if (!ready) for (const t of T.list) meshTree(t);
  else {
    const I = treeImpostors(T);
    let prev = 0;
    const flush = (end) => {
      if (end <= prev) return;
      IA.set(I.m.subarray(prev * 16, end * 16), ni * 16);
      IC.set(I.c.subarray(prev * 3, end * 3), ni * 3);
      cell.set(I.cell.subarray(prev * 2, end * 2), ni * 2);
      ni += end - prev;
    };
    for (const k of listNear(listGrid(T.list, 64), px, pz, mid, I.near)) {
      const t = T.list[k];
      const dx = t.x - px;
      const dz = t.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= m2) continue;
      if (camera && d2 > 65 * 65) {
        const size = T.vars[t.v].S * t.k;
        crown.center.set(t.x, size / 2, t.z);
        crown.radius = size * 0.8 + 9 + Math.sqrt(d2) * 0.12;
        if (!treeView.intersectsSphere(crown)) continue;
      }
      flush(k);
      prev = k + 1;
      meshTree(t);
    }
    flush(T.list.length);
  }
  T.detail?.end();
  T.vars.forEach((v, i) => {
    const c = cnt[i];
    v.leaf.count = c[0];
    v.wood.count = c[1];
    v.wood1.count = c[2];
    for (const m of [v.leaf, v.wood, v.wood1]) {
      uploadInstances(m.instanceMatrix, m.count);
      m.visible = m.count > 0;
    }
    uploadInstances(v.leaf.instanceColor, v.leaf.count);
  });
  T.imp.count = ni;
  uploadInstances(T.imp.instanceMatrix, ni);
  uploadInstances(T.imp.instanceColor, ni);
  uploadInstances(T.cell, ni);
  T.imp.visible = ni > 0;
}
