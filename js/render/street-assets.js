import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { windMaterial } from './trees.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const files = import.meta.glob('../../assets/street/*.glb', { query: '?url', import: 'default', eager: true });
const cache = new Map();
export function streetAsset(id) {
  if (!cache.has(id)) {
    const file = files['../../assets/street/' + id + '.glb'];
    cache.set(
      id,
      loader.loadAsync(file).then((data) => {
        const seen = new Set();
        data.scene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = o.receiveShadow = true;
          const m = o.material;
          if (seen.has(m)) return;
          seen.add(m);
          if (/leaves|foliage/.test(m.name)) {
            m.alphaToCoverage = true;
            windMaterial(m, 0.006, true);
          }
        });
        return data;
      }),
    );
  }
  return cache.get(id);
}
