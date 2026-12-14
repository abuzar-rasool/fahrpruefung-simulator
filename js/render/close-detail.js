import * as THREE from 'three';
import { streetAsset } from './street-assets.js';

import { bindFleetBody, fleetParts, preloadFleet } from './fleet.js';
const styles = ['plane-tree', 'european-beech', 'silver-birch', 'silver-birch', 'plane-tree', 'european-beech'];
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
  const mats = { paint, glass, trim, wheel: trim, head: lamp, tail: lamp };
  for (const mat of [paint, glass, trim]) patch(mat);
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
    fleet[key] = { bodies, axles, lamps };
  }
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
      if (!t.specimen || d2 > 92 * 92) return false;
      const item = entries.get(styles[t.v]);
      if (!item) return false;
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
  for (const name of new Set(styles)) {
    streetAsset(name)
      .then(({ scene }) => {
        const height = new THREE.Box3().setFromObject(scene).max.y;
        const parts = [];
        scene.traverse((o) => {
          if (!o.isMesh) return;
          patch(o.material);
          const mesh = new THREE.InstancedMesh(o.geometry, o.material, 36);
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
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
      })
      .catch((err) => console.warn('Tree unavailable', name, err));
  }
}
