import * as THREE from 'three';
import { streetAsset } from './street-assets.js';
import { NEAR_TREES } from './crown.js';
import { bindFleetBody, fleetParts, lensMap, preloadFleet, tailCentre } from './fleet.js';
import { MAP } from '../core/map.js';
import { STREET } from './street-parts.js';
import { inDetail } from './late-detail.js';
import { platesOf } from '../data/cities.js';
import { plateBatch, plateTexture } from './plates.js';

export async function trafficDetail(add, patch, fleet) {
  const paint = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    metalness: 0.32,
    roughness: 0.27,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.55,
  });
  const glass = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.51,
    roughness: 0.11,
    color: 0x566776,
    envMapIntensity: 1.65,
  });
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.18 });
  const lamp = new THREE.MeshBasicMaterial();
  const lens = new THREE.MeshBasicMaterial({ map: lensMap() });
  const plate = new THREE.MeshLambertMaterial({ map: plateTexture(platesOf(MAP.town, MAP.world?.graph)) });
  const mats = { paint, glass, trim, wheel: trim, head: lamp, tail: lens };
  for (const mat of [paint, glass, trim, plate]) patch(mat);
  const models = await preloadFleet();
  for (const [key, { levels, axles, lamps }] of Object.entries(models)) {
    const bodies = levels.map((_, i) => {
      const body = 'fleet_' + key + ['_near', '_mid', '_far'][i];
      const capacity = [40, 110, 340][i];
      const meshes = {};
      for (const [part, geometry] of fleetParts(levels, axles, i)) {
        const fixed = ['paint', 'glass', 'trim'].includes(part);
        const mesh = add(
          fixed ? body : body + '_' + part,
          geometry,
          mats[part],
          part === 'paint' || part === 'head' || part === 'tail',
          part === 'wheel' ? capacity * 4 : capacity,
          i !== 2 && (part === 'paint' || part === 'trim' || part === 'wheel'),
        );
        if (part !== 'wheel') meshes[part] = mesh;
      }
      return { ...bindFleetBody(meshes), wheel: i === 2 ? null : body + '_wheel' };
    });
    fleet[key] = { bodies, axles, lamps, tailAt: tailCentre(levels[0].find(([part]) => part === 'tail')[1]) };
  }
  return plateBatch(plate);
}

export function treeDetail(group, T, patch) {
  const entries = new Map();
  const matrix = new THREE.Matrix4();
  const transform = new THREE.Matrix4();
  const s = new THREE.Vector3();

  T.detail = {
    meshes: [],
    start() {
      for (const item of entries.values()) {
        item.used = 0;
        item.dirty = false;
      }
    },
    put(t, d2) {
      if (!t.specimen || d2 > (92 * T.reach) ** 2) return false;
      const item = entries.get(NEAR_TREES[t.v]);
      if (!inDetail(t, d2) || !item) return false;
      const k = item.used++;
      if (item.rows[k] === t) return true;
      item.rows[k] = t;
      item.dirty = true;
      const scale = T.vars[t.v].bb.max.y / item.height;
      transform.fromArray(t.m).scale(s.setScalar(scale));
      for (const { mesh, local } of item.parts) mesh.setMatrixAt(k, matrix.multiplyMatrices(transform, local));
      return true;
    },
    end() {
      for (const item of entries.values()) {
        item.rows.length = item.used;
        for (const { mesh } of item.parts) {
          if (!item.dirty && mesh.count === item.used) continue;
          mesh.count = item.used;
          mesh.visible = mesh.count > 0;
          if (item.dirty) {
            mesh.instanceMatrix.clearUpdateRanges();
            mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
            mesh.instanceMatrix.needsUpdate = true;
          }
          if (mesh.count) mesh.computeBoundingSphere();
        }
      }
    },
  };
  for (const name of new Set(NEAR_TREES)) {
    STREET.later(() =>
      streetAsset(name).then(({ scene }) => {
        const height = new THREE.Box3().setFromObject(scene).max.y;
        const parts = [];
        scene.traverse((o) => {
          if (!o.isMesh) return;
          patch(o.material);
          const mesh = new THREE.InstancedMesh(o.geometry, o.material, 36);
          mesh.count = 0;
          mesh.castShadow = mesh.receiveShadow = true;
          mesh.visible = false;
          mesh.name = name;
          group.add(mesh);
          T.detail.meshes.push(mesh);
          parts.push({ mesh, local: o.matrixWorld.clone() });
        });
        entries.set(name, { parts, height, used: 0, rows: [] });
        T.lastX = 1e9;
      }),
    );
  }
}

const RICH_PROPS = [
  ['stromkasten', 'utility-box', 28, 72, 1, true],
  ['parkbench', 'park-bench', 24, 68, 1, true],
  ['cafe', 'cafe-seating', 18, 65, 1, true],
  ['aframe', 'a-frame-chalkboard-sign', 24, 64, 1, false],
  ['scooter', 'electric-kick-scooter', 24, 58, 1, false],
  ['citybike', 'city-bicycle', 24, 60, 1, false],
];

export function streetPropDetail(group, props, patch) {
  const entries = new Map();
  const dummy = new THREE.Object3D();
  const matrix = new THREE.Matrix4();
  const lastEye = new THREE.Vector3(1e9, 0, 1e9);
  const lastForward = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const frustum = new THREE.Frustum();
  const proj = new THREE.Matrix4();
  const bound = new THREE.Sphere();
  let force = true;
  props.rich = {
    dirty() {
      force = true;
    },
    update(camera, eye) {
      if (!props.richLists || !entries.size) return;
      camera.getWorldDirection(forward);
      if (!force && lastEye.distanceToSquared(eye) < 9 && lastForward.dot(forward) > 0.998) return;
      force = false;
      lastEye.copy(eye);
      lastForward.copy(forward);
      proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(proj, camera.coordinateSystem);
      for (const [key, item] of entries) {
        const arrs = props.richLists[key];
        let used = 0;
        if (arrs) {
          const r2 = item.range * item.range;
          for (const arr of arrs) {
            for (let o = 0; o < arr.length && used < item.cap; o += 8) {
              const x = arr[o];
              const z = arr[o + 1];
              const dx = x - eye.x;
              const dz = z - eye.z;
              const d2 = dx * dx + dz * dz;
              if (d2 > r2 || !inDetail(arr, d2, o)) continue;
              bound.center.set(x, arr[o + 3] + 0.8, z);
              bound.radius = 2.2;
              if (!frustum.intersectsSphere(bound)) continue;
              dummy.position.set(x, arr[o + 3] - item.minY * item.scale, z);
              dummy.rotation.set(0, arr[o + 2], 0);
              dummy.scale.set(arr[o + 4] * item.scale, arr[o + 5] * item.scale, arr[o + 6] * item.scale);
              dummy.updateMatrix();
              const move = props.fallen?.get(arr)?.get(o);
              if (move) dummy.matrix.premultiply(move);
              for (const { mesh, local } of item.parts) {
                mesh.setMatrixAt(used, matrix.multiplyMatrices(dummy.matrix, local));
              }
              used++;
            }
          }
        }
        for (const { mesh } of item.parts) {
          mesh.count = used;
          mesh.visible = used > 0;
          if (used) {
            mesh.instanceMatrix.clearUpdateRanges();
            mesh.instanceMatrix.addUpdateRange(0, used * 16);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingSphere();
          }
        }
      }
    },
  };
  for (const [key, slug, cap, range, scale, castShadow] of RICH_PROPS) {
    STREET.later(() =>
      streetAsset(slug).then(({ scene }) => {
        scene.updateMatrixWorld(true);
        const minY = new THREE.Box3().setFromObject(scene).min.y;
        const parts = [];
        scene.traverse((o) => {
          if (!o.isMesh) return;
          patch(o.material);
          const mesh = new THREE.InstancedMesh(o.geometry, o.material, cap);
          mesh.count = 0;
          mesh.castShadow = castShadow;
          mesh.receiveShadow = true;
          mesh.visible = false;
          mesh.name = 'rich_' + key;
          group.add(mesh);
          parts.push({ mesh, local: o.matrixWorld.clone() });
        });
        entries.set(key, { parts, cap, range, scale, minY });
        force = true;
      }),
    );
  }
}
