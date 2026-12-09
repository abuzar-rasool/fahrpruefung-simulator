import * as THREE from 'three';
import { illuminanceToScene } from './light.js';
import { listGrid, listNear } from '../core/grid.js';
import { hyp } from '../core/util.js';
import { barkTexture, leafAtlas } from './textures.js';
import { wallSeed } from './lod2mesh.js';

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

export function makeTrees() {
  return {
    list: [],
    vars: [],
    imp: null,
    near: 55,
    mid: 170,
    lastX: 1e9,
    lastZ: 1e9,
    t: 0,
    mats: null,
    impI: { list: null, vars: null, n: -1, m: null, c: null, cell: null, near: [] },
  };
}

export function windMaterial(mat, amp) {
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
          'float hw = max(0.0, position.y - 2.0) * ' + amp.toFixed(4) + ';',
          'transformed.x += sin(uWind * 1.3 + ph + position.y * 0.35) * hw + sin(uWind * 3.7 + ph * 2.0 + position.x) * hw * 0.35;',
          'transformed.z += cos(uWind * 1.1 + ph * 1.3 + position.y * 0.3) * hw * 0.7;',
        ].join('\n'),
      );
  };
  return mat;
}

export function treeMaterials(T) {
  if (!T.mats) {
    const leaf = windMaterial(
      new THREE.MeshLambertMaterial({
        map: leafAtlas(),
        alphaTest: 0.42,
        alphaToCoverage: true,
        side: THREE.DoubleSide,
        vertexColors: true,
      }),
      0.006,
    );
    const sway = leaf.onBeforeCompile;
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

export function treesBuild(scene, geo, T) {
  const d = new THREE.Object3D();
  const col = new THREE.Color();
  if (!geo.linde0_leaf) return false;
  const { leaf: leafMat, wood: woodMat } = treeMaterials(T);
  const counts = TREE_VARS.map(() => 0);
  for (const t of T.list) counts[t.v]++;
  T.vars = TREE_VARS.map((n, i) => {
    const N = Math.max(1, counts[i]);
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
    leaf.count = N;
    for (let k = 0; k < N; k++) leaf.setColorAt(k, col.setRGB(1, 1, 1));
    leaf.count = 0;
    const bb = geo[n + '_leaf'].boundingBox.clone().union(geo[n + '_wood'].boundingBox);
    return { name: n, leaf, wood, wood1, bb, S: Math.max(bb.max.y, bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 1.04 };
  });
  for (const t of T.list) {
    d.position.set(t.x, 0, t.z);
    d.rotation.set(0, t.ry, 0);
    t.crownWidth = 0.76 + 0.28 * wallSeed(t, 2, 4);
    d.scale.set(t.k * t.crownWidth, t.k, t.k * t.crownWidth);
    d.updateMatrix();
    t.m = new Float32Array(16);
    d.matrix.toArray(t.m);
    col.setHSL(t.hue, t.sat, t.lum);
    t.c = new Float32Array([col.r, col.g, col.b]);
  }
  const ig = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(T.list.length * 2), 2);
  ig.setAttribute('iCell', cell);
  const im = new THREE.MeshBasicMaterial({ alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
  im.userData.rt = true;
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
  const imp = new THREE.InstancedMesh(ig, im, T.list.length);
  imp.frustumCulled = false;
  imp.castShadow = false;
  imp.receiveShadow = false;
  imp.renderOrder = 2;
  scene.add(imp);
  for (let k = 0; k < T.list.length; k++) imp.setColorAt(k, col.setRGB(1, 1, 1));
  imp.count = 0;
  T.imp = imp;
  T.cell = cell;
  return true;
}

export function treesBake(renderer, T, geo) {
  if (!T.imp) return;
  const rt = new THREE.WebGLRenderTarget(2048, 2048, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
  });
  rt.texture.generateMipmaps = true;
  const sc = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  sc.add(new THREE.HemisphereLight(0xdfeaff, 0x5b5f4a, illuminanceToScene(30000)));
  const sun = new THREE.DirectionalLight(0xfff0dc, illuminanceToScene(50000));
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
    renderer.setRenderTarget(rt);
    renderer.render(sc, cam);
    sc.remove(grp);
  });
  rt.scissorTest = false;
  renderer.setRenderTarget(null);
  renderer.toneMapping = old.tm;
  renderer.setClearColor(old.cc, old.ca);
  renderer.autoClear = old.ac;
  T.imp.material.map = rt.texture;
  T.imp.material.needsUpdate = true;
  T.imp.material.userData.rt = true;
  T.rt = rt;
}

function treeImpostors(T) {
  const I = T.impI;
  if (I.list === T.list && I.vars === T.vars && I.n === T.list.length) return I;
  const n = T.list.length;
  I.list = T.list;
  I.vars = T.vars;
  I.n = n;
  I.m = new Float32Array(n * 16);
  I.c = new Float32Array(n * 3);
  I.cell = new Float32Array(n * 2);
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

export function treesUpdate(T, px, pz, force) {
  if (!T.imp || !T.vars.length) return;
  if (!force && hyp(px - T.lastX, pz - T.lastZ) < 8) return;
  T.lastX = px;
  T.lastZ = pz;
  const n2 = T.near * T.near;
  const m2 = T.mid * T.mid;
  const cnt = T.vars.map(() => [0, 0, 0]);
  const IA = T.imp.instanceMatrix.array;
  const IC = T.imp.instanceColor.array;
  const cell = T.cell.array;
  const ready = !!T.imp.material.map;
  let ni = 0;
  const meshTree = (t) => {
    const v = T.vars[t.v];
    const c = cnt[t.v];
    const dx = t.x - px;
    const dz = t.z - pz;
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
    for (const k of listNear(listGrid(T.list, 64), px, pz, T.mid, I.near)) {
      const t = T.list[k];
      const dx = t.x - px;
      const dz = t.z - pz;
      if (dx * dx + dz * dz >= m2) continue;
      flush(k);
      prev = k + 1;
      meshTree(t);
    }
    flush(T.list.length);
  }
  T.vars.forEach((v, i) => {
    const c = cnt[i];
    v.leaf.count = c[0];
    v.wood.count = c[1];
    v.wood1.count = c[2];
    for (const m of [v.leaf, v.wood, v.wood1]) {
      m.instanceMatrix.needsUpdate = true;
      m.visible = m.count > 0;
    }
    v.leaf.instanceColor.needsUpdate = true;
  });
  T.imp.count = ni;
  T.imp.instanceMatrix.needsUpdate = true;
  T.imp.instanceColor.needsUpdate = true;
  T.cell.needsUpdate = true;
  T.imp.visible = ni > 0;
}
